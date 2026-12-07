//! The ER diagram's catalog reads on SQL Server, from sys.foreign_keys, sys.columns and sys.indexes. Like
//! PostgreSQL, it brings the tables of other schemas a key links to a picked table, in either direction.

use super::*;

/// Which tables of the schema reference which (referencing, referenced)
pub(in crate::db) async fn links(open: &mssql::SOpen, s: &str) -> Result<Vec<[String; 2]>, String> {
    let rows = mssql::catalog(
        open,
        "select distinct p.name, r.name from sys.foreign_keys fk join sys.objects p on p.object_id = fk.parent_object_id \
         join sys.objects r on r.object_id = fk.referenced_object_id where p.schema_id = schema_id(@P1) and r.schema_id = schema_id(@P1)",
        &[s],
    )
    .await?;
    Ok(rows.iter().map(|r| [col(r, 0), col(r, 1)]).collect())
}

/// SQL Server: like PostgreSQL, the picked tables and the tables of other schemas their keys reach, either way
pub(in crate::db) async fn diagram(open: &mssql::SOpen, s: &str, picked: Option<&[String]>) -> Result<SchemaDiagram, String> {
    let binds = with_names(s, picked);
    const KEY_FROM: &str = "from sys.foreign_keys fk join sys.objects p on p.object_id = fk.parent_object_id join sys.objects r on r.object_id = fk.referenced_object_id";
    let key_where = format!(
        "((p.schema_id = schema_id(@P1) and {}) or (r.schema_id = schema_id(@P1) and p.schema_id <> schema_id(@P1) and {}))",
        among(Engine::Mssql, "p.name", picked, 2),
        among(Engine::Mssql, "r.name", picked, 2)
    );
    let keys = mssql::catalog(
        open,
        &format!(
            "select fk.name, schema_name(p.schema_id), p.name, schema_name(r.schema_id), r.name, pc.name, rc.name {KEY_FROM} \
             join sys.foreign_key_columns fc on fc.constraint_object_id = fk.object_id \
             join sys.columns pc on pc.object_id = fc.parent_object_id and pc.column_id = fc.parent_column_id \
             join sys.columns rc on rc.object_id = fc.referenced_object_id and rc.column_id = fc.referenced_column_id \
             where {key_where} order by 2, 3, 1, fc.constraint_column_id"
        ),
        &binds,
    )
    .await?;
    let cols = mssql::catalog(
        open,
        &format!(
            "select schema_name(o.schema_id), o.name, 'table', c.name, {}, case when c.is_nullable = 1 then 'true' else 'false' end, {} \
             from sys.objects o join sys.columns c on c.object_id = o.object_id join sys.types t on t.user_type_id = c.user_type_id \
             where o.type = 'U' and ((o.schema_id = schema_id(@P1) and {}) \
               or (o.schema_id <> schema_id(@P1) and (o.object_id in (select fk.referenced_object_id {KEY_FROM} where {key_where}) \
                                                     or o.object_id in (select fk.parent_object_id {KEY_FROM} where {key_where})))) \
             order by 1, 2, c.column_id",
            mssql::TYPE_OF,
            mssql::is_pk("c"),
            among(Engine::Mssql, "o.name", picked, 2)
        ),
        &binds,
    )
    .await?;
    // unique keys of the referencing tables only: they alone decide a key's cardinality
    let uniques = mssql::catalog(
        open,
        &format!(
            "select schema_name(o.schema_id), o.name, i.name, c.name from sys.indexes i join sys.objects o on o.object_id = i.object_id \
             join sys.index_columns ic on ic.object_id = i.object_id and ic.index_id = i.index_id and ic.is_included_column = 0 \
             join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id \
             where i.is_unique = 1 and i.is_primary_key = 0 and i.has_filter = 0 \
             and o.object_id in (select fk.parent_object_id {KEY_FROM} where {key_where}) \
             order by 1, 2, 3, ic.key_ordinal"
        ),
        &binds,
    )
    .await?;
    let mut tables = tables_of(&cols);
    add_uniques(&mut tables, &uniques);
    Ok(SchemaDiagram { tables, keys: keys_of(&keys) })
}
