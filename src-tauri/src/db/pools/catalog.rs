//! The tree's schema objects and a table's columns, indexes and foreign keys, read from each sqlx engine's catalog

use super::*;

/// One schema of the tree on a sqlx pool
pub(in crate::db) async fn sqlx_schema_objects(state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<SchemaObjects, String> {
    check_schema(conn, schema)?;
    let open = state.get(conn, database).await.map_err(|e| err_text(&e))?;
    schema_objects(&open.pool, schema).await
}

/// A schema's functions and procedures, by name (PostgreSQL and CockroachDB)
pub(in crate::db) const PG_ROUTINES: &str = "select distinct p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname::text = $1 order by 1";

pub(in crate::db) async fn schema_objects(pool: &Pool, s: &str) -> Result<SchemaObjects, String> {
    let (tables, functions) = match pool.kind() {
        Sqlx::Postgres => (
            catalog(
                pool,
                "select c.relname::text, c.relkind::text, case when c.reltuples < 0 then null else c.reltuples::bigint::text end \
                 from pg_class c join pg_namespace n on n.oid = c.relnamespace \
                 where n.nspname::text = $1 and c.relkind in ('r', 'p', 'v', 'm', 'f') and not c.relispartition order by c.relname",
                &[s],
            )
            .await,
            catalog(pool, PG_ROUTINES, &[s]).await,
        ),
        Sqlx::Cockroach => (catalog(pool, crdb::TABLES, &[s]).await, catalog(pool, PG_ROUTINES, &[s]).await),
        Sqlx::Mysql => (
            catalog(
                pool,
                "select cast(TABLE_NAME as char), cast(TABLE_TYPE as char), cast(TABLE_ROWS as char) from information_schema.TABLES where TABLE_SCHEMA = ? order by TABLE_NAME",
                &[s],
            )
            .await,
            catalog(pool, "select cast(ROUTINE_NAME as char) from information_schema.ROUTINES where ROUTINE_SCHEMA = ? order by ROUTINE_NAME", &[s]).await,
        ),
        Sqlx::Sqlite => (
            catalog(
                pool,
                &format!("select name, type, null from {}.sqlite_master where type in ('table', 'view') and name not like 'sqlite\\_%' escape '\\' order by name", quote_ident(Engine::Sqlite, s)),
                &[],
            )
            .await,
            Ok(vec![]),
        ),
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
    Ok(SchemaObjects { tables, functions, procedures: None })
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
    let open = state.get(conn, database).await.map_err(|e| err_text(&e))?;
    let (s, t) = (schema, table);
    let rows = match open.pool.kind() {
        Sqlx::Postgres | Sqlx::Cockroach => {
            catalog(
                &open.pool,
                "select a.attname::text, format_type(a.atttypid, a.atttypmod), \
                 exists(select 1 from pg_index i where i.indrelid = a.attrelid and i.indisprimary and a.attnum = any(i.indkey))::text \
                 from pg_attribute a \
                 where a.attrelid = (quote_ident($1) || '.' || quote_ident($2))::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum",
                &[s, t],
            )
            .await
        }
        Sqlx::Mysql => {
            catalog(
                &open.pool,
                "select cast(COLUMN_NAME as char), cast(COLUMN_TYPE as char), cast(COLUMN_KEY = 'PRI' as char) \
                 from information_schema.COLUMNS where TABLE_SCHEMA = ? and TABLE_NAME = ? order by ORDINAL_POSITION",
                &[s, t],
            )
            .await
        }
        Sqlx::Sqlite => catalog(&open.pool, "select name, lower(type), cast(pk > 0 as text) from pragma_table_info(?, ?) order by cid", &[t, s]).await,
    }
    .map_err(|e| err_text(&e))?;
    Ok(rows.iter().map(|r| ColumnBrief { name: col(r, 0), ty: col(r, 1), primary: truthy(&col(r, 2)) }).collect())
}

/// A table's columns, indexes and foreign keys on a sqlx pool
pub(in crate::db) async fn sqlx_table_info(state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
    check_schema(conn, schema)?;
    let open = state.get(conn, database).await.map_err(|e| err_text(&e))?;
    table_catalog(&open.pool, schema, table, open.server.starts_with("MariaDB")).await
}

pub(in crate::db) async fn table_catalog(pool: &Pool, s: &str, t: &str, mariadb: bool) -> Result<TableInfo, String> {
    let r = async {
        Ok::<_, sqlx::Error>(match pool.kind() {
            Sqlx::Postgres | Sqlx::Cockroach => {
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
                         array_to_string(array(select pg_get_indexdef(i.indexrelid, k, true) || case when i.indoption[k - 1] & 1 = 1 then ' desc' else '' end \
                           from generate_series(1, i.indnatts) k order by k), ', '), \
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
                         array_to_string(array(select a.attname::text from unnest(con.conkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = con.conrelid and a.attnum = u.n order by u.o), ', '), \
                         con.confrelid::regclass::text || '.' || array_to_string(array(select a.attname::text from unnest(con.confkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = con.confrelid and a.attnum = u.n order by u.o), ', '), \
                         case con.confdeltype when 'a' then 'no action' when 'r' then 'restrict' when 'c' then 'cascade' when 'n' then 'set null' when 'd' then 'set default' else '' end \
                         from pg_constraint con where con.contype = 'f' and con.conrelid = {REL} order by con.conname"
                    ),
                    &[s, t],
                )
                .await?;
                (cols.iter().map(|r| (col(r, 0), col(r, 1), truthy(&col(r, 2)), r.get(3).cloned().flatten(), None)).collect::<Vec<_>>(), idx.iter().map(|r| (col(r, 0), col(r, 1), col(r, 2), truthy(&col(r, 3)), truthy(&col(r, 4)))).collect::<Vec<_>>(), fks.iter().map(|r| (col(r, 0), col(r, 1), col(r, 2), col(r, 3))).collect::<Vec<_>>())
            }
            Sqlx::Mysql => {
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
                    "select cast(INDEX_NAME as char), cast(group_concat(COLUMN_NAME order by SEQ_IN_INDEX separator ', ') as char), cast(INDEX_TYPE as char), cast(NON_UNIQUE as char) \
                     from information_schema.STATISTICS where TABLE_SCHEMA = ? and TABLE_NAME = ? group by INDEX_NAME, INDEX_TYPE, NON_UNIQUE \
                     order by INDEX_NAME = 'PRIMARY' desc, INDEX_NAME",
                    &[s, t],
                )
                .await?;
                let fks = catalog(
                    pool,
                    "select cast(k.CONSTRAINT_NAME as char), cast(group_concat(k.COLUMN_NAME order by k.ORDINAL_POSITION separator ', ') as char), \
                     cast(concat(k.REFERENCED_TABLE_NAME, '.', group_concat(k.REFERENCED_COLUMN_NAME order by k.ORDINAL_POSITION separator ', ')) as char), cast(lower(r.DELETE_RULE) as char) \
                     from information_schema.KEY_COLUMN_USAGE k join information_schema.REFERENTIAL_CONSTRAINTS r \
                     on r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA and r.CONSTRAINT_NAME = k.CONSTRAINT_NAME and r.TABLE_NAME = k.TABLE_NAME \
                     where k.TABLE_SCHEMA = ? and k.TABLE_NAME = ? and k.REFERENCED_TABLE_NAME is not null \
                     group by k.CONSTRAINT_NAME, k.REFERENCED_TABLE_NAME, r.DELETE_RULE order by 1",
                    &[s, t],
                )
                .await?;
                (
                    cols.iter()
                        .map(|r| {
                            let extra = col(r, 5);
                            let default = mysql_default(r.get(3).cloned().flatten(), &col(r, 4), &extra, mariadb);
                            let my = MysqlCol { extra: extra.to_lowercase(), comment: col(r, 6), charset: r.get(7).cloned().flatten(), collation: r.get(8).cloned().flatten() };
                            (col(r, 0), col(r, 1), col(r, 2) == "YES", default, Some(my))
                        })
                        .collect(),
                    idx.iter().map(|r| (col(r, 0), col(r, 1), col(r, 2).to_lowercase(), col(r, 3) == "0", col(r, 0) == "PRIMARY")).collect(),
                    fks.iter().map(|r| (col(r, 0), col(r, 1), col(r, 2), col(r, 3))).collect(),
                )
            }
            Sqlx::Sqlite => {
                let cols = catalog(pool, "select name, type, \"notnull\", dflt_value, pk from pragma_table_info(?, ?) order by cid", &[t, s]).await?;
                let list = catalog(pool, "select name, \"unique\", origin from pragma_index_list(?, ?) order by name", &[t, s]).await?;
                let mut idx = vec![];
                for r in &list {
                    let name = col(r, 0);
                    let c = catalog(pool, "select group_concat(name, ', ') from (select name from pragma_index_info(?, ?) order by seqno)", &[&name, s]).await?;
                    idx.push((name, first(&c), "btree".to_string(), truthy(&col(r, 1)), col(r, 2) == "pk"));
                }
                // a rowid primary key has no index of its own: list it like the others
                let pk: Vec<String> = {
                    let mut p: Vec<(i64, String)> = cols.iter().filter_map(|r| col(r, 4).parse::<i64>().ok().filter(|n| *n > 0).map(|n| (n, col(r, 0)))).collect();
                    p.sort();
                    p.into_iter().map(|(_, n)| n).collect()
                };
                if !pk.is_empty() && !idx.iter().any(|i| i.4) {
                    idx.insert(0, ("primary key".into(), pk.join(", "), "rowid".into(), true, true));
                }
                let fk_rows = catalog(pool, "select id, \"from\", \"table\", \"to\", on_delete from pragma_foreign_key_list(?, ?) order by id, seq", &[t, s]).await?;
                let mut fks: Vec<(String, String, String, String)> = vec![];
                for r in &fk_rows {
                    let id = col(r, 0);
                    match fks.iter_mut().find(|f| f.0 == format!("fk_{id}")) {
                        Some(f) => {
                            f.1 = format!("{}, {}", f.1, col(r, 1));
                            f.2 = format!("{}, {}", f.2, col(r, 3));
                        }
                        None => fks.push((format!("fk_{id}"), col(r, 1), format!("{}.{}", col(r, 2), col(r, 3)), col(r, 4).to_lowercase())),
                    }
                }
                (cols.iter().map(|r| (col(r, 0), col(r, 1).to_lowercase(), col(r, 2) == "0", r.get(3).cloned().flatten(), None)).collect(), idx, fks)
            }
        })
    }
    .await;
    let (cols, idx, fks) = r.map_err(|e| err_text(&e))?;
    Ok(build_info(cols, idx, fks))
}
