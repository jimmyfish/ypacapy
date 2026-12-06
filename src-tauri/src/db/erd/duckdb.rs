//! The ER diagram's catalog reads on a DuckDB file, from duckdb_columns(), duckdb_tables() and duckdb_constraints().
//! As on SQLite, keys stay in the file: the picked tables and the keys they declare.

use super::*;

/// The picked tables of the schema (every one when none are picked), their columns, keys and unique constraints
pub(in crate::db) async fn diagram(open: &crate::db::duckdb::DkOpen, s: &str, picked: Option<&[String]>) -> Result<SchemaDiagram, String> {
    let binds = with_names(s, picked);
    let cols = open
        .rows(
            &format!(
                "select c.schema_name, c.table_name, 'r', c.column_name, lower(c.data_type), c.is_nullable::varchar, \
                 list_contains(coalesce(pk.cols, []), c.column_name)::varchar \
                 from duckdb_columns() c \
                 join duckdb_tables() t on t.database_name = c.database_name and t.schema_name = c.schema_name and t.table_name = c.table_name \
                 left join (select schema_name, table_name, constraint_column_names as cols from duckdb_constraints() \
                   where database_name = current_database() and constraint_type = 'PRIMARY KEY') pk \
                   on pk.schema_name = c.schema_name and pk.table_name = c.table_name \
                 where c.database_name = current_database() and c.schema_name = $1 and not t.temporary and {} \
                 order by c.table_name, c.column_index",
                among(Engine::Duckdb, "c.table_name", picked, 2)
            ),
            &binds,
        )
        .await?;
    let keys = open
        .rows(
            &format!(
                "select coalesce(constraint_name, table_name || '_fk_' || constraint_index), schema_name, table_name, schema_name, referenced_table, \
                 unnest(constraint_column_names), unnest(referenced_column_names) \
                 from duckdb_constraints() where database_name = current_database() and schema_name = $1 and constraint_type = 'FOREIGN KEY' and {} \
                 order by table_name, constraint_index",
                among(Engine::Duckdb, "table_name", picked, 2)
            ),
            &binds,
        )
        .await?;
    let uniques = open
        .rows(
            &format!(
                "select schema_name, table_name, constraint_index::varchar, unnest(constraint_column_names) \
                 from duckdb_constraints() where database_name = current_database() and schema_name = $1 and constraint_type = 'UNIQUE' and {} \
                 order by table_name, constraint_index",
                among(Engine::Duckdb, "table_name", picked, 2)
            ),
            &binds,
        )
        .await?;
    let mut tables = tables_of(&cols);
    add_uniques(&mut tables, &uniques);
    Ok(SchemaDiagram { tables, keys: keys_of(&keys) })
}

/// Which tables of the schema reference which (referencing, referenced)
pub(in crate::db) async fn links(open: &crate::db::duckdb::DkOpen, s: &str) -> Result<Vec<[String; 2]>, String> {
    let rows = open
        .rows(
            "select distinct table_name, referenced_table from duckdb_constraints() \
             where database_name = current_database() and schema_name = $1 and constraint_type = 'FOREIGN KEY'",
            &[s],
        )
        .await?;
    Ok(rows.iter().map(|r| [col(r, 0), col(r, 1)]).collect())
}
