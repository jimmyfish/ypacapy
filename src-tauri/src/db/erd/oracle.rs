//! The ER diagram's catalog reads on Oracle, from all_constraints, all_cons_columns, all_tab_columns and all_indexes.
//! Like PostgreSQL and SQL Server, it brings the tables of other schemas (users) a key links to a picked table, in
//! either direction. Binds are :1 for the schema and :2 … for the picked tables, by name, so each list is bound once.

use super::*;
use crate::db::oracle::{is_pk, OrOpen, OWN_TABLES, TYPE_OF};

/// A foreign key (k) and the key it references (r)
const KEY_FROM: &str = "from all_constraints k join all_constraints r on r.owner = k.r_owner and r.constraint_name = k.r_constraint_name";

/// Which tables of the schema reference which (referencing, referenced)
pub(in crate::db) async fn links(open: &OrOpen, s: &str) -> Result<Vec<[String; 2]>, String> {
    let rows = open
        .rows(&format!("select distinct k.table_name, r.table_name {KEY_FROM} where k.constraint_type = 'R' and k.owner = :1 and r.owner = :1 and k.table_name not like 'BIN$%'"), &[s])
        .await?;
    Ok(pairs(&rows))
}

/// Oracle: like PostgreSQL, the picked tables and the tables of other schemas their keys reach, either way
pub(in crate::db) async fn diagram(open: &OrOpen, s: &str, picked: Option<&[String]>) -> Result<SchemaDiagram, String> {
    let binds = with_names(s, picked);
    // keys that leave a picked table, or reach one from another schema
    let key_where = format!(
        "k.constraint_type = 'R' and k.table_name not like 'BIN$%' and ((k.owner = :1 and {}) or (r.owner = :1 and k.owner <> :1 and {}))",
        among(Marks::Colon, "k.table_name", picked, 2),
        among(Marks::Colon, "r.table_name", picked, 2)
    );
    let keys = format!(
        "select k.constraint_name, k.owner, k.table_name, r.owner, r.table_name, kc.column_name, rc.column_name {KEY_FROM} \
         join all_cons_columns kc on kc.owner = k.owner and kc.constraint_name = k.constraint_name \
         join all_cons_columns rc on rc.owner = r.owner and rc.constraint_name = r.constraint_name and rc.position = kc.position \
         where {key_where} order by 2, 3, 1, kc.position"
    );
    let cols = format!(
        "select c.owner, c.table_name, 'table', c.column_name, {TYPE_OF}, case when c.nullable = 'Y' then 'true' else 'false' end, {} \
         from all_tab_columns c join all_tables t on t.owner = c.owner and t.table_name = c.table_name \
         where {} and ((c.owner = :1 and {}) \
           or (c.owner <> :1 and ((c.owner, c.table_name) in (select r.owner, r.table_name {KEY_FROM} where {key_where}) \
                               or (c.owner, c.table_name) in (select k.owner, k.table_name {KEY_FROM} where {key_where})))) \
         order by 1, 2, c.column_id",
        is_pk("c"),
        OWN_TABLES,
        among(Marks::Colon, "c.table_name", picked, 2)
    );
    // unique keys of the referencing tables only: they alone decide a key's cardinality. A unique constraint has a
    // unique index, so the indexes cover both; a function-based one names no plain columns and is left out.
    let uniques = format!(
        "select i.table_owner, i.table_name, i.index_name, ic.column_name \
         from all_indexes i join all_ind_columns ic on ic.index_owner = i.owner and ic.index_name = i.index_name \
         where i.uniqueness = 'UNIQUE' and i.index_type not like 'FUNCTION%' \
         and not exists (select 1 from all_constraints p where p.constraint_type = 'P' and p.owner = i.table_owner \
           and p.table_name = i.table_name and p.index_owner = i.owner and p.index_name = i.index_name) \
         and (i.table_owner, i.table_name) in (select k.owner, k.table_name {KEY_FROM} where {key_where}) \
         order by 1, 2, 3, ic.column_position"
    );
    // the three on one session, in one trip
    let [keys, cols, uniques]: [Rows; 3] =
        open.rows_many(&[(keys.as_str(), binds.as_slice()), (cols.as_str(), binds.as_slice()), (uniques.as_str(), binds.as_slice())]).await?.try_into().map_err(|_| "Oracle's catalog didn't answer all three reads.".to_string())?;
    let mut tables = tables_of(&cols);
    add_uniques(&mut tables, &uniques);
    Ok(SchemaDiagram { tables, keys: keys_of(&keys) })
}
