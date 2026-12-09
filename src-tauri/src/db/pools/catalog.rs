//! The tree's schema objects and a table's columns, indexes and foreign keys, read from each sqlx engine's catalog

use super::*;

/// One schema of the tree on a sqlx pool
pub(in crate::db) async fn sqlx_schema_objects(state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<SchemaObjects, String> {
    check_schema(conn, schema)?;
    let open = state.open::<Open>(conn, database).await?;
    schema_objects(&open, schema).await
}

pub(in crate::db) async fn schema_objects(open: &Open, s: &str) -> Result<SchemaObjects, String> {
    let (pool, d) = (&open.pool, open.dialect);
    let tables = match d.tables {
        Tables::Bound(sql) => catalog(pool, sql, &[s]).await,
        Tables::Written(sql) => catalog(pool, &sql.replace("{s}", &quote_ident(d.engine, s)), &[]).await,
    };
    let functions = match d.routines {
        Some(sql) => catalog(pool, sql, &[s]).await,
        None => Ok(vec![]),
    };
    let tables = tables
        .map_err(|e| err_text(&e))?
        .into_iter()
        .map(|r| {
            let kind = match r.get(1).cloned().flatten().unwrap_or_default().as_str() {
                "v" | "VIEW" | "SYSTEM VIEW" | "view" => "view",
                "m" | "materialized view" => "matview",
                "f" => "foreign",
                _ => "table",
            };
            TreeTable {
                name: r.first().cloned().flatten().unwrap_or_default(),
                kind: kind.into(),
                estimate: if kind == "table" || kind == "matview" { r.get(2).cloned().flatten().and_then(|v| v.parse().ok()) } else { None },
            }
        })
        .collect();
    let functions = functions.map_err(|e| err_text(&e))?.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect();
    Ok(SchemaObjects { tables, functions, ..Default::default() })
}

/// The query line on PostgreSQL and CockroachDB: the server's databases (the connection's own when it is limited to
/// one), the database's schemas, where it starts
pub(in crate::db) async fn pg_places(open: &Open, conn: &Conn) -> Result<OpenInfo, sqlx::Error> {
    let pool = &open.pool;
    let databases = catalog(pool, "select datname::text from pg_database where datallowconn and not datistemplate order by datname", &[]).await?;
    let cur = raw_rows(pool, "select current_database()::text, coalesce(current_schema()::text, 'public')").await?;
    let def = cur.first().and_then(|r| r.get(1).cloned().flatten()).unwrap_or_else(|| "public".into());
    let cur = first(&cur);
    // crdb_internal is CockroachDB's own internals, like pg_catalog
    let schemas = catalog(
        pool,
        "select nspname::text from pg_namespace where nspname !~ '^pg_' and nspname not in ('information_schema', 'crdb_internal') order by nspname",
        &[],
    )
    .await?;
    Ok(OpenInfo {
        server: open.server.clone(),
        databases: match pinned(conn) {
            Some(db) => vec![db.to_string()],
            None => databases.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect(),
        },
        database: cur,
        schemas: schemas.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect(),
        default_schema: def,
    })
}

/// The query line on MySQL: its databases are the schemas; a connection limited to one database has that one only
pub(in crate::db) async fn my_places(open: &Open, conn: &Conn) -> Result<OpenInfo, sqlx::Error> {
    if let Some(db) = pinned(conn) {
        let db = db.to_string();
        return Ok(OpenInfo { server: open.server.clone(), databases: vec![db.clone()], database: db.clone(), schemas: vec![db.clone()], default_schema: db });
    }
    let pool = &open.pool;
    let dbs: Vec<String> = catalog(pool, "select cast(SCHEMA_NAME as char) from information_schema.SCHEMATA order by SCHEMA_NAME", &[])
        .await?
        .into_iter()
        .filter_map(|r| r.into_iter().next().flatten())
        .collect();
    let cur = first(&raw_rows(pool, "select cast(coalesce(database(), '') as char)").await?);
    Ok(OpenInfo { server: open.server.clone(), databases: dbs.clone(), database: cur.clone(), schemas: dbs, default_schema: cur })
}

/// A MySQL default as SQL, the way the column editor shows and sends it. MariaDB's COLUMN_DEFAULT is SQL already
/// ('pending', NULL, current_timestamp()). MySQL's is the bare value: an expression when EXTRA says
/// DEFAULT_GENERATED, a literal otherwise, quoted unless the column is a number.
pub(in crate::db) fn mysql_default(raw: Option<String>, data_type: &str, extra: &str, mariadb: bool) -> Option<String> {
    let v = raw?;
    if mariadb {
        return (v != "NULL").then_some(v);
    }
    if extra.to_lowercase().contains("default_generated") {
        let l = v.to_lowercase();
        let bare = l.starts_with("current_timestamp") || l.starts_with("now(") || l.starts_with("localtime") || l.starts_with("current_date") || l.starts_with("current_time");
        return Some(if bare || v.starts_with('(') { v } else { format!("({v})") });
    }
    let numeric = matches!(data_type.to_lowercase().as_str(), "tinyint" | "smallint" | "mediumint" | "int" | "integer" | "bigint" | "decimal" | "numeric" | "float" | "double" | "real" | "bit" | "year");
    if numeric || v.starts_with("b'") {
        return Some(v);
    }
    Some(format!("'{}'", v.replace('\\', "\\\\").replace('\'', "''")))
}

/// Autocomplete's columns on a sqlx pool
pub(in crate::db) async fn sqlx_table_columns(state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
    check_schema(conn, schema)?;
    let open = state.open::<Open>(conn, database).await?;
    let rows = catalog(&open.pool, open.dialect.columns, &[schema, table]).await.map_err(|e| err_text(&e))?;
    Ok(rows.iter().map(|r| ColumnBrief { name: col(r, 0), ty: col(r, 1), primary: truthy(&col(r, 2)) }).collect())
}

/// A table's columns, indexes and foreign keys on a sqlx pool
pub(in crate::db) async fn sqlx_table_info(state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
    check_schema(conn, schema)?;
    let open = state.open::<Open>(conn, database).await?;
    table_catalog(&open, schema, table).await
}

pub(in crate::db) async fn table_catalog(open: &Open, s: &str, t: &str) -> Result<TableInfo, String> {
    (open.dialect.info)(&open.pool, s, t).await.map_err(|e| err_text(&e))
}

/// A list of names the catalog wrote as JSON (an array, in order): exact whatever the names hold
fn names_of(json: &str) -> Vec<String> {
    serde_json::from_str(json).unwrap_or_default()
}

/// PostgreSQL and CockroachDB: from pg_attribute, pg_index and pg_constraint. An index's columns are its key
/// expressions (pg_get_indexdef), a key's its column names, each list read as a JSON array.
pub(in crate::db) async fn pg_info(pool: &Pool, s: &str, t: &str) -> Result<TableInfo, sqlx::Error> {
    const REL: &str = "(quote_ident($1) || '.' || quote_ident($2))::regclass";
    let cols = catalog(
        pool,
        &format!(
            "select a.attname::text, format_type(a.atttypid, a.atttypmod), (not a.attnotnull)::text, pg_get_expr(d.adbin, d.adrelid) \
             from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum \
             where a.attrelid = {REL} and a.attnum > 0 and not a.attisdropped order by a.attnum"
        ),
        &[s, t],
    )
    .await?;
    let idx = catalog(
        pool,
        &format!(
            "select ic.relname::text, \
             array_to_json(array(select pg_get_indexdef(i.indexrelid, k, true) || case when i.indoption[k - 1] & 1 = 1 then ' desc' else '' end \
               from generate_series(1, i.indnatts) k order by k))::text, \
             am.amname::text, i.indisunique::text, i.indisprimary::text \
             from pg_index i join pg_class ic on ic.oid = i.indexrelid join pg_am am on am.oid = ic.relam \
             where i.indrelid = {REL} order by i.indisprimary desc, ic.relname"
        ),
        &[s, t],
    )
    .await?;
    let fks = catalog(
        pool,
        &format!(
            "select con.conname::text, \
             array_to_json(array(select a.attname::text from unnest(con.conkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = con.conrelid and a.attnum = u.n order by u.o))::text, \
             con.confrelid::regclass::text || '.' || array_to_string(array(select a.attname::text from unnest(con.confkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = u.n order by u.o), ', '), \
             case con.confdeltype when 'a' then 'no action' when 'r' then 'restrict' when 'c' then 'cascade' when 'n' then 'set null' when 'd' then 'set default' else '' end \
             from pg_constraint con where con.contype = 'f' and con.conrelid = {REL} order by con.conname"
        ),
        &[s, t],
    )
    .await?;
    Ok(build_info(
        cols.iter().map(|r| (col(r, 0), col(r, 1), truthy(&col(r, 2)), r.get(3).cloned().flatten(), None)).collect(),
        idx.iter().map(|r| TableIndex::new(col(r, 0), names_of(&col(r, 1)), col(r, 2), truthy(&col(r, 3)), truthy(&col(r, 4)))).collect(),
        fks.iter().map(|r| TableKey::new(col(r, 0), names_of(&col(r, 1)), col(r, 2), col(r, 3))).collect(),
    ))
}

/// MySQL and MariaDB (`mariadb`: the server is MariaDB): from information_schema, one row per column of an index or a
/// key, grouped here
pub(in crate::db) async fn my_info(pool: &Pool, s: &str, t: &str, mariadb: bool) -> Result<TableInfo, sqlx::Error> {
    let cols = catalog(
        pool,
        "select cast(COLUMN_NAME as char), cast(COLUMN_TYPE as char), cast(IS_NULLABLE as char), cast(COLUMN_DEFAULT as char), \
         cast(DATA_TYPE as char), cast(EXTRA as char), cast(COLUMN_COMMENT as char), cast(CHARACTER_SET_NAME as char), cast(COLLATION_NAME as char) \
         from information_schema.COLUMNS where TABLE_SCHEMA = ? and TABLE_NAME = ? order by ORDINAL_POSITION",
        &[s, t],
    )
    .await?;
    let idx = catalog(
        pool,
        "select cast(INDEX_NAME as char), cast(INDEX_TYPE as char), cast(NON_UNIQUE as char), cast(COLUMN_NAME as char) \
         from information_schema.STATISTICS where TABLE_SCHEMA = ? and TABLE_NAME = ? \
         order by INDEX_NAME = 'PRIMARY' desc, INDEX_NAME, SEQ_IN_INDEX",
        &[s, t],
    )
    .await?;
    let fks = catalog(
        pool,
        "select cast(k.CONSTRAINT_NAME as char), cast(k.REFERENCED_TABLE_NAME as char), cast(lower(r.DELETE_RULE) as char), \
         cast(k.COLUMN_NAME as char), cast(k.REFERENCED_COLUMN_NAME as char) \
         from information_schema.KEY_COLUMN_USAGE k join information_schema.REFERENTIAL_CONSTRAINTS r \
         on r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA and r.CONSTRAINT_NAME = k.CONSTRAINT_NAME and r.TABLE_NAME = k.TABLE_NAME \
         where k.TABLE_SCHEMA = ? and k.TABLE_NAME = ? and k.REFERENCED_TABLE_NAME is not null \
         order by k.CONSTRAINT_NAME, k.ORDINAL_POSITION",
        &[s, t],
    )
    .await?;
    let columns = cols
        .iter()
        .map(|r| {
            let extra = col(r, 5);
            let default = mysql_default(r.get(3).cloned().flatten(), &col(r, 4), &extra, mariadb);
            let my = MysqlCol { extra: extra.to_lowercase(), comment: col(r, 6), charset: r.get(7).cloned().flatten(), collation: r.get(8).cloned().flatten() };
            (col(r, 0), col(r, 1), col(r, 2) == "YES", default, Some(my))
        })
        .collect();
    let indexes = grouped(&idx, 3, 3).into_iter().map(|(h, c)| TableIndex::new(col(h, 0), c, col(h, 1).to_lowercase(), col(h, 2) == "0", col(h, 0) == "PRIMARY")).collect();
    let keys = grouped(&fks, 3, 3)
        .into_iter()
        .map(|(h, c)| {
            let to: Vec<String> = fks.iter().filter(|r| col(r, 0) == col(h, 0)).map(|r| col(r, 4)).collect();
            TableKey::new(col(h, 0), c, format!("{}.{}", col(h, 1), to.join(", ")), col(h, 2))
        })
        .collect();
    Ok(build_info(columns, indexes, keys))
}

/// SQLite: from its pragmas, one per index for the index's columns. A rowid primary key has no index of its own: it
/// is listed like the others.
pub(in crate::db) async fn lite_info(pool: &Pool, s: &str, t: &str) -> Result<TableInfo, sqlx::Error> {
    let cols = catalog(pool, "select name, type, \"notnull\", dflt_value, pk from pragma_table_info(?2, ?1) order by cid", &[s, t]).await?;
    let list = catalog(pool, "select name, \"unique\", origin from pragma_index_list(?2, ?1) order by name", &[s, t]).await?;
    let mut idx = vec![];
    for r in &list {
        let name = col(r, 0);
        let c = catalog(pool, "select name from pragma_index_info(?2, ?1) order by seqno", &[s, &name]).await?;
        idx.push(TableIndex::new(name, c.iter().map(|r| col(r, 0)).collect(), "btree", truthy(&col(r, 1)), col(r, 2) == "pk"));
    }
    let pk: Vec<String> = {
        let mut p: Vec<(i64, String)> = cols.iter().filter_map(|r| col(r, 4).parse::<i64>().ok().filter(|n| *n > 0).map(|n| (n, col(r, 0)))).collect();
        p.sort();
        p.into_iter().map(|(_, n)| n).collect()
    };
    if !pk.is_empty() && !idx.iter().any(|i| i.primary) {
        idx.insert(0, TableIndex::new("primary key", pk, "rowid", true, true));
    }
    let fk_rows = catalog(pool, "select id, \"table\", on_delete, \"from\", \"to\" from pragma_foreign_key_list(?2, ?1) order by id, seq", &[s, t]).await?;
    let fks = grouped(&fk_rows, 1, 3)
        .into_iter()
        .map(|(h, from)| {
            let to: Vec<String> = fk_rows.iter().filter(|r| col(r, 0) == col(h, 0)).map(|r| col(r, 4)).collect();
            let first = fk_rows.iter().find(|r| col(r, 0) == col(h, 0));
            let (table, on_delete) = first.map(|r| (col(r, 1), col(r, 2).to_lowercase())).unwrap_or_default();
            TableKey::new(format!("fk_{}", col(h, 0)), from, format!("{table}.{}", to.join(", ")), on_delete)
        })
        .collect();
    Ok(build_info(cols.iter().map(|r| (col(r, 0), col(r, 1).to_lowercase(), col(r, 2) == "0", r.get(3).cloned().flatten(), None)).collect(), idx, fks))
}
