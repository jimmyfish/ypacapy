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
    let tables_fut = async {
        match d.tables {
            Tables::Bound(sql) => catalog(pool, sql, &[s]).await,
            Tables::Written(sql) => catalog(pool, &sql.replace("{s}", &quote_ident(d.engine, s)), &[]).await,
        }
    };
    let functions_fut = async {
        match d.routines {
            Some(sql) => catalog(pool, sql, &[s]).await,
            None => Ok(vec![]),
        }
    };
    let (tables, functions) = tokio::try_join!(tables_fut, functions_fut).map_err(|e| err_text(&e))?;
    let tables = tables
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
    let functions = first_col(functions);
    Ok(SchemaObjects { tables, functions, ..Default::default() })
}

/// The query line on PostgreSQL and CockroachDB: the server's databases (the connection's own when it is limited to
/// one), the database's schemas, where it starts
pub(in crate::db) async fn pg_places(open: &Open, conn: &Conn) -> Result<OpenInfo, sqlx::Error> {
    let pool = &open.pool;
    // crdb_internal is CockroachDB's own internals, like pg_catalog
    let (databases, cur, schemas) = tokio::try_join!(
        catalog(pool, "select datname::text from pg_database where datallowconn and not datistemplate order by datname", &[]),
        raw_rows(pool, "select current_database()::text, coalesce(current_schema()::text, 'public')"),
        catalog(
            pool,
            "select nspname::text from pg_namespace where nspname !~ '^pg_' and nspname not in ('information_schema', 'crdb_internal') order by nspname",
            &[],
        ),
    )?;
    let def = cur.first().and_then(|r| r.get(1).cloned().flatten()).unwrap_or_else(|| "public".into());
    let cur = first(&cur);
    Ok(OpenInfo {
        server: open.server.clone(),
        databases: match pinned(conn) {
            Some(db) => vec![db.to_string()],
            None => first_col(databases),
        },
        database: cur,
        schemas: first_col(schemas),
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
    let dbs = first_col(catalog(pool, "select cast(SCHEMA_NAME as char) from information_schema.SCHEMATA order by SCHEMA_NAME", &[]).await?);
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
        let bare = l.starts_with("current_timestamp")
            || l.starts_with("now(")
            || l.starts_with("localtime")
            || l.starts_with("current_date")
            || l.starts_with("current_time");
        return Some(if bare || v.starts_with('(') { v } else { format!("({v})") });
    }
    let numeric = matches!(
        data_type.to_lowercase().as_str(),
        "tinyint" | "smallint" | "mediumint" | "int" | "integer" | "bigint" | "decimal" | "numeric" | "float" | "double" | "real" | "bit" | "year"
    );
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
    Ok(rows
        .iter()
        .map(|r| {
            let ty = col(r, 1);
            // PostgreSQL's labels come as a 4th column (JSON); MySQL's are in the type itself
            let enum_values = match r.get(3).cloned().flatten() {
                Some(json) => Some(names_of(&json)).filter(|v| !v.is_empty()),
                None => enum_labels(&ty),
            };
            ColumnBrief { name: col(r, 0), ty, primary: truthy(&col(r, 2)), enum_values }
        })
        .collect())
}

/// An enum type's labels, in order: MySQL's enum('a','b'), DuckDB's ENUM('a', 'b'), a quote in a label doubled.
/// None for any other type.
pub(in crate::db) fn enum_labels(ty: &str) -> Option<Vec<String>> {
    let t = ty.trim();
    if !t.get(..5)?.eq_ignore_ascii_case("enum(") || !t.ends_with(')') {
        return None;
    }
    let mut chars = t[5..t.len() - 1].trim().chars().peekable();
    let mut out = vec![];
    loop {
        if chars.next()? != '\'' {
            return None;
        }
        let mut label = String::new();
        loop {
            match chars.next()? {
                '\'' if chars.peek() == Some(&'\'') => {
                    chars.next();
                    label.push('\'');
                }
                '\'' => break,
                c => label.push(c),
            }
        }
        out.push(label);
        while chars.peek() == Some(&' ') {
            chars.next();
        }
        match chars.next() {
            None => break,
            Some(',') => {
                while chars.peek() == Some(&' ') {
                    chars.next();
                }
            }
            Some(_) => return None,
        }
    }
    Some(out)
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
    let cols_sql = format!(
        "select a.attname::text, format_type(a.atttypid, a.atttypmod), (not a.attnotnull)::text, pg_get_expr(d.adbin, d.adrelid), \
         (a.attidentity::text <> '')::text \
         from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum \
         where a.attrelid = {REL} and a.attnum > 0 and not a.attisdropped order by a.attnum"
    );
    let idx_sql = format!(
        "select ic.relname::text, \
         array_to_json(array(select pg_get_indexdef(i.indexrelid, k, true) || case when i.indoption[k - 1] & 1 = 1 then ' desc' else '' end \
           from generate_series(1, i.indnatts) k order by k))::text, \
         am.amname::text, i.indisunique::text, i.indisprimary::text \
         from pg_index i join pg_class ic on ic.oid = i.indexrelid join pg_am am on am.oid = ic.relam \
         where i.indrelid = {REL} order by i.indisprimary desc, ic.relname"
    );
    let fks_sql = format!(
        "select con.conname::text, \
         array_to_json(array(select a.attname::text from unnest(con.conkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = con.conrelid and a.attnum = u.n order by u.o))::text, \
         con.confrelid::regclass::text || '.' || array_to_string(array(select a.attname::text from unnest(con.confkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = u.n order by u.o), ', '), \
         case con.confdeltype when 'a' then 'no action' when 'r' then 'restrict' when 'c' then 'cascade' when 'n' then 'set null' when 'd' then 'set default' else '' end, \
         rn.nspname::text, rc.relname::text, \
         array_to_json(array(select a.attname::text from unnest(con.confkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = u.n order by u.o))::text \
         from pg_constraint con join pg_class rc on rc.oid = con.confrelid join pg_namespace rn on rn.oid = rc.relnamespace \
         where con.contype = 'f' and con.conrelid = {REL} order by con.conname"
    );
    let binds = [s, t];
    let (cols, idx, fks) = tokio::try_join!(
        catalog(pool, &cols_sql, &binds),
        catalog(pool, &idx_sql, &binds),
        catalog(pool, &fks_sql, &binds),
    )?;
    let mut info = build_info(
        cols.iter().map(|r| (col(r, 0), col(r, 1), truthy(&col(r, 2)), r.get(3).cloned().flatten(), None)).collect(),
        idx.iter().map(|r| TableIndex::new(col(r, 0), names_of(&col(r, 1)), col(r, 2), truthy(&col(r, 3)), truthy(&col(r, 4)))).collect(),
        fks.iter()
            .map(|r| {
                TableKey::new(
                    col(r, 0),
                    names_of(&col(r, 1)),
                    col(r, 2),
                    col(r, 3),
                    FkTarget { schema: col(r, 4), table: col(r, 5), columns: names_of(&col(r, 6)) },
                )
            })
            .collect(),
    );
    for (c, r) in info.columns.iter_mut().zip(&cols) {
        c.identity = truthy(&col(r, 4));
    }
    Ok(info)
}

/// MySQL and MariaDB (`mariadb`: the server is MariaDB): from information_schema, one row per column of an index or a
/// key, grouped here
pub(in crate::db) async fn my_info(pool: &Pool, s: &str, t: &str, mariadb: bool) -> Result<TableInfo, sqlx::Error> {
    let binds = [s, t];
    let (cols, idx, fks) = tokio::try_join!(
        catalog(
            pool,
            "select cast(COLUMN_NAME as char), cast(COLUMN_TYPE as char), cast(IS_NULLABLE as char), cast(COLUMN_DEFAULT as char), \
             cast(DATA_TYPE as char), cast(EXTRA as char), cast(COLUMN_COMMENT as char), cast(CHARACTER_SET_NAME as char), cast(COLLATION_NAME as char), \
             cast((select t.ENGINE from information_schema.TABLES t where t.TABLE_SCHEMA = c.TABLE_SCHEMA and t.TABLE_NAME = c.TABLE_NAME) as char) \
             from information_schema.COLUMNS c where TABLE_SCHEMA = ? and TABLE_NAME = ? order by ORDINAL_POSITION",
            &binds,
        ),
        catalog(
            pool,
            "select cast(INDEX_NAME as char), cast(INDEX_TYPE as char), cast(NON_UNIQUE as char), cast(COLUMN_NAME as char) \
             from information_schema.STATISTICS where TABLE_SCHEMA = ? and TABLE_NAME = ? \
             order by INDEX_NAME = 'PRIMARY' desc, INDEX_NAME, SEQ_IN_INDEX",
            &binds,
        ),
        catalog(
            pool,
            "select cast(k.CONSTRAINT_NAME as char), cast(k.REFERENCED_TABLE_NAME as char), cast(lower(r.DELETE_RULE) as char), \
             cast(k.COLUMN_NAME as char), cast(k.REFERENCED_COLUMN_NAME as char), cast(k.REFERENCED_TABLE_SCHEMA as char) \
             from information_schema.KEY_COLUMN_USAGE k join information_schema.REFERENTIAL_CONSTRAINTS r \
             on r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA and r.CONSTRAINT_NAME = k.CONSTRAINT_NAME and r.TABLE_NAME = k.TABLE_NAME \
             where k.TABLE_SCHEMA = ? and k.TABLE_NAME = ? and k.REFERENCED_TABLE_NAME is not null \
             order by k.CONSTRAINT_NAME, k.ORDINAL_POSITION",
            &binds,
        ),
    )?;
    let columns = cols
        .iter()
        .map(|r| {
            let extra = col(r, 5);
            let default = mysql_default(r.get(3).cloned().flatten(), &col(r, 4), &extra, mariadb);
            let my = MysqlCol { extra: extra.to_lowercase(), comment: col(r, 6), charset: r.get(7).cloned().flatten(), collation: r.get(8).cloned().flatten() };
            (col(r, 0), col(r, 1), col(r, 2) == "YES", default, Some(my))
        })
        .collect();
    let indexes = grouped(&idx, 3, 3)
        .into_iter()
        .map(|(h, c)| TableIndex::new(col(h, 0), c, col(h, 1).to_lowercase(), col(h, 2) == "0", col(h, 0) == "PRIMARY"))
        .collect();
    let keys = grouped(&fks, 3, 3)
        .into_iter()
        .map(|(h, c)| {
            let rows: Vec<_> = fks.iter().filter(|r| col(r, 0) == col(h, 0)).collect();
            let to: Vec<String> = rows.iter().map(|r| col(r, 4)).collect();
            let target = FkTarget { schema: col(rows[0], 5), table: col(h, 1), columns: to.clone() };
            TableKey::new(col(h, 0), c, format!("{}.{}", col(h, 1), to.join(", ")), col(h, 2), target)
        })
        .collect();
    // the table's storage engine rides on every column row: MyISAM and the like can't roll back (CSV import says so)
    let no_rollback = cols.first().and_then(|r| r.get(9).cloned().flatten()).is_some_and(|e| !crate::db::explain::transactional(&e));
    Ok(TableInfo { no_rollback, ..build_info(columns, indexes, keys) })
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
    let mut fks = vec![];
    for (h, from) in grouped(&fk_rows, 1, 3) {
        let mut to: Vec<String> = fk_rows.iter().filter(|r| col(r, 0) == col(h, 0)).map(|r| col(r, 4)).collect();
        let first = fk_rows.iter().find(|r| col(r, 0) == col(h, 0));
        let (table, on_delete) = first.map(|r| (col(r, 1), col(r, 2).to_lowercase())).unwrap_or_default();
        // `references parent` with no column list: "to" is null, the key is the parent's primary key
        if to.iter().all(|c| c.is_empty()) {
            let p = catalog(pool, "select name from pragma_table_info(?2, ?1) where pk > 0 order by pk", &[s, &table]).await?;
            to = p.iter().map(|r| col(r, 0)).collect();
        }
        let target = FkTarget { schema: s.to_string(), table: table.clone(), columns: to.clone() };
        fks.push(TableKey::new(format!("fk_{}", col(h, 0)), from, format!("{table}.{}", to.join(", ")), on_delete, target));
    }
    Ok(build_info(cols.iter().map(|r| (col(r, 0), col(r, 1).to_lowercase(), col(r, 2) == "0", r.get(3).cloned().flatten(), None)).collect(), idx, fks))
}

/// Sizes on disk on a sqlx pool (T27), from the catalog only. CockroachDB's go by ranges, not relations: none here.
pub(in crate::db) async fn sqlx_sizes(state: &DbState, conn: &Conn, database: &str, schema: &str, table: Option<&str>) -> Result<Sizes, String> {
    if conn.engine == Engine::Cockroach {
        return Err("CockroachDB doesn't report sizes here.".into());
    }
    check_schema(conn, schema)?;
    let open = state.open::<Open>(conn, database).await?;
    let sizes = match &open.pool {
        Pool::Pg(p) => pg_sizes(p, schema, table).await,
        Pool::My(_) => my_sizes(&open.pool, schema, table).await,
        Pool::Lite(_) if table.is_some() => return Err("SQLite sizes cover the whole file only.".into()),
        Pool::Lite(_) => lite_sizes(&open.pool, schema).await,
    };
    Ok(sizes.map_err(|e| err_text(&e))?.biggest_first())
}

/// Bytes the catalog gave as text; 0 when it gave none
fn bytes(r: &[Option<String>], i: usize) -> i64 {
    col(r, i).parse().unwrap_or(0)
}

/// A catalog read on one connection (a transaction's), in the console history like `catalog`
pub(in crate::db) async fn pg_read(c: &mut sqlx::PgConnection, sql: &str, binds: &[&str]) -> Result<TextRows, sqlx::Error> {
    let fetch = async {
        let mut q = sqlx::query(sql);
        for b in binds {
            q = q.bind(b.to_string());
        }
        Ok::<_, sqlx::Error>(q.fetch_all(&mut *c).await?.iter().map(|r| r.cells()).collect::<Vec<_>>())
    };
    console::sent(console::with_binds(sql, binds, Marks::Dollar)).run(fetch, rows_text, err_text).await
}

/// PostgreSQL and Supabase: pg_relation_size and friends, in one transaction. They take an AccessShareLock, which
/// can wait behind an ALTER or a VACUUM FULL: the lock timeout gives up after 2s, the statement timeout after 15s.
/// SET LOCAL, so it lasts only for the transaction (Supabase's Transaction pooler hands the session on after it).
async fn pg_sizes(p: &PgPool, s: &str, t: Option<&str>) -> Result<Sizes, sqlx::Error> {
    const SET: &str = "set local lock_timeout = '2s'; set local statement_timeout = '15s'";
    let mut tx = console::sent("begin").run(p.begin(), console::ok, err_text).await?;
    console::sent(SET).run(tx.run(SET), console::ok, err_text).await?;
    let one = if t.is_some() { " and c.relname = $2" } else { "" };
    let rows = pg_read(
        &mut tx,
        &format!(
            "select c.relname::text, pg_relation_size(c.oid)::text, pg_indexes_size(c.oid)::text, pg_total_relation_size(c.oid)::text \
             from pg_class c join pg_namespace n on n.oid = c.relnamespace \
             where n.nspname = $1 and c.relkind in ('r', 'm', 'p'){one}"
        ),
        &[Some(s), t].into_iter().flatten().collect::<Vec<_>>(),
    )
    .await?;
    let tables = rows
        .iter()
        .map(|r| {
            let (data, indexes) = (bytes(r, 1), bytes(r, 2));
            // what's left of the total is the TOAST table and its index
            TableSize::new(col(r, 0), data, Some(indexes), Some((bytes(r, 3) - data - indexes).max(0)))
        })
        .collect();
    let (indexes, database) = match t {
        Some(t) => {
            let rows = pg_read(
                &mut tx,
                "select ic.relname::text, pg_relation_size(i.indexrelid)::text \
                 from pg_index i join pg_class ic on ic.oid = i.indexrelid join pg_class c on c.oid = i.indrelid \
                 join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relname = $2",
                &[s, t],
            )
            .await?;
            (rows.iter().map(|r| IndexSize { name: col(r, 0), bytes: bytes(r, 1) }).collect(), None)
        }
        None => (vec![], Some(bytes(&pg_read(&mut tx, "select pg_database_size(current_database())::text", &[]).await?.concat(), 0))),
    };
    console::sent("commit").run(tx.commit(), console::ok, err_text).await?;
    Ok(Sizes { tables, indexes, database, other_label: Some("TOAST".into()) })
}

/// MySQL and MariaDB: information_schema.TABLES's lengths (the server's own estimates, kept a while). A table's
/// indexes come from mysql.innodb_index_stats, which needs a grant: without it the list stays empty.
async fn my_sizes(pool: &Pool, s: &str, t: Option<&str>) -> Result<Sizes, sqlx::Error> {
    let one = if t.is_some() { " and TABLE_NAME = ?" } else { "" };
    let rows = catalog(
        pool,
        &format!(
            "select cast(TABLE_NAME as char), cast(coalesce(DATA_LENGTH, 0) as char), cast(coalesce(INDEX_LENGTH, 0) as char) \
             from information_schema.TABLES where TABLE_SCHEMA = ? and TABLE_TYPE in ('BASE TABLE', 'SYSTEM VERSIONED'){one}"
        ),
        &[Some(s), t].into_iter().flatten().collect::<Vec<_>>(),
    )
    .await?;
    let tables: Vec<TableSize> = rows.iter().map(|r| TableSize::new(col(r, 0), bytes(r, 1), Some(bytes(r, 2)), None)).collect();
    let (indexes, database) = match t {
        Some(t) => {
            let rows = catalog(
                pool,
                "select cast(index_name as char), cast(sum(stat_value) * @@innodb_page_size as char) from mysql.innodb_index_stats \
                 where database_name = ? and table_name = ? and stat_name = 'size' group by index_name",
                &[s, t],
            )
            .await
            .unwrap_or_default();
            (rows.iter().map(|r| IndexSize { name: col(r, 0), bytes: bytes(r, 1) }).collect(), None)
        }
        // a MySQL database is the schema
        None => (vec![], Some(tables.iter().map(|t| t.total).sum())),
    };
    Ok(Sizes { tables, indexes, database, other_label: None })
}

/// SQLite: the whole file (the attached database `s`), pages × page size; no split per table
async fn lite_sizes(pool: &Pool, s: &str) -> Result<Sizes, sqlx::Error> {
    let rows = catalog(pool, "select cast(c.page_count * z.page_size as text) from pragma_page_count(?1) c, pragma_page_size(?1) z", &[s]).await?;
    Ok(Sizes { database: Some(bytes(&rows.concat(), 0)), ..Default::default() })
}
