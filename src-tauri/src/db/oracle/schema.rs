//! Oracle's catalog: the tree, a table's columns and its details, read from the ALL_ views (what the user can see,
//! no DBA views needed). Metadata only: the row estimate is all_tables.num_rows, never a count.

use super::*;

/// A column's type as Oracle writes it, from all_tab_columns c: NUMBER(14,2), NUMBER(10), NUMBER, VARCHAR2(120),
/// VARCHAR2(40 CHAR) where the column counts characters, CHAR(3), RAW(16), FLOAT(63). The date and time types come with
/// their precision already: TIMESTAMP(6) WITH TIME ZONE, INTERVAL DAY(2) TO SECOND(6).
pub(in crate::db) const TYPE_OF: &str = "case \
     when c.data_type in ('VARCHAR2', 'CHAR') then c.data_type || '(' || c.char_length || case when c.char_used = 'C' then ' CHAR' end || ')' \
     when c.data_type in ('NVARCHAR2', 'NCHAR') then c.data_type || '(' || c.char_length || ')' \
     when c.data_type in ('RAW', 'UROWID') then c.data_type || '(' || c.data_length || ')' \
     when c.data_type = 'NUMBER' and c.data_precision is null and c.data_scale = 0 then 'NUMBER(38)' \
     when c.data_type = 'NUMBER' and c.data_precision is null then 'NUMBER' \
     when c.data_type = 'NUMBER' and c.data_scale = 0 then 'NUMBER(' || c.data_precision || ')' \
     when c.data_type = 'NUMBER' then 'NUMBER(' || c.data_precision || ',' || c.data_scale || ')' \
     when c.data_type = 'FLOAT' and c.data_precision <> 126 then 'FLOAT(' || c.data_precision || ')' \
     else c.data_type end";

/// 'true' when column c is in its table's primary key
pub(in crate::db) fn is_pk(c: &str) -> String {
    format!(
        "case when exists (select 1 from all_constraints p join all_cons_columns pc on pc.owner = p.owner and pc.constraint_name = p.constraint_name \
         where p.owner = {c}.owner and p.table_name = {c}.table_name and p.constraint_type = 'P' and pc.column_name = {c}.column_name) then 'true' else 'false' end"
    )
}

/// The tables the tree lists, from all_tables t: not in the recycle bin (BIN$…), not an index's secondary table, a
/// nested table's storage or an index-organized table's overflow, and not a materialized view's own table (the
/// materialized view stands for it)
pub(in crate::db) const OWN_TABLES: &str = "t.dropped = 'NO' and t.table_name not like 'BIN$%' and t.secondary = 'N' and t.nested = 'NO' \
     and (t.iot_type is null or t.iot_type = 'IOT') \
     and not exists (select 1 from all_mviews m where m.owner = t.owner and m.mview_name = t.table_name)";

/// One schema (a user) of the tree, in one read: tables with all_tables.num_rows (None when never analyzed), views,
/// materialized views, then functions, procedures, packages and sequences (identity columns' own sequences, ISEQ$$_…,
/// are Oracle's, not the schema's)
pub async fn schema_objects(state: &DbState, conn: &Conn, schema: &str) -> Result<SchemaObjects, String> {
    let o = state.open::<OrOpen>(conn, "").await?;
    let rows = o
        .rows(
            &format!(
                "select t.table_name, 'table', t.num_rows from all_tables t where t.owner = :1 and {OWN_TABLES} \
                 union all select v.view_name, 'view', null from all_views v where v.owner = :1 \
                 union all select m.mview_name, 'matview', (select t.num_rows from all_tables t where t.owner = m.owner and t.table_name = m.mview_name) \
                 from all_mviews m where m.owner = :1 \
                 union all select object_name, object_type, null from all_objects where owner = :1 \
                 and object_type in ('FUNCTION', 'PROCEDURE', 'PACKAGE', 'SEQUENCE') and object_name not like 'ISEQ$$%' and object_name not like 'BIN$%' \
                 order by 1"
            ),
            &[schema],
        )
        .await?;
    let of = |kind: &str| -> Vec<String> { rows.iter().filter(|r| col(r, 1) == kind).map(|r| col(r, 0)).collect() };
    let tables = rows
        .iter()
        .filter(|r| matches!(col(r, 1).as_str(), "table" | "view" | "matview"))
        .map(|r| TreeTable { name: col(r, 0), kind: col(r, 1), estimate: r.get(2).cloned().flatten().and_then(|v| v.parse().ok()) })
        .collect();
    Ok(SchemaObjects { tables, functions: of("FUNCTION"), procedures: Some(of("PROCEDURE")), packages: Some(of("PACKAGE")), sequences: Some(of("SEQUENCE")) })
}

/// Autocomplete's columns: name, type as Oracle writes it, in the primary key or not
pub async fn table_columns(state: &DbState, conn: &Conn, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
    let o = state.open::<OrOpen>(conn, "").await?;
    let rows = o
        .rows(
            &format!("select c.column_name, {TYPE_OF}, {} from all_tab_columns c where c.owner = :1 and c.table_name = :2 order by c.column_id", is_pk("c")),
            &[schema, table],
        )
        .await?;
    Ok(rows.iter().map(|r| ColumnBrief { name: col(r, 0), ty: col(r, 1), primary: truthy(&col(r, 2)), enum_values: None }).collect())
}

/// A column default as Oracle keeps it: the text as written, often with a line break after it
fn default_sql(d: Option<String>) -> Option<String> {
    d.map(|d| d.trim().to_string()).filter(|d| !d.is_empty())
}

/// What the name is, for the grid (a table without a primary key pages by ROWID; a view or a materialized view
/// doesn't): 'table', 'view' or 'matview', none when it's none of them. A materialized view has a table of the same
/// name, so it's asked first.
const KIND: &str = "select case \
     when exists (select 1 from all_mviews where owner = :1 and mview_name = :2) then 'matview' \
     when exists (select 1 from all_tables where owner = :1 and table_name = :2) then 'table' \
     when exists (select 1 from all_views where owner = :1 and view_name = :2) then 'view' end from dual";

/// A table's columns, its indexes (the primary key's first), its foreign keys, and what it is (table, view,
/// materialized view)
pub async fn table_info(state: &DbState, conn: &Conn, schema: &str, table: &str) -> Result<TableInfo, String> {
    let o = state.open::<OrOpen>(conn, "").await?;
    let p: &[&str] = &[schema, table];
    // data_default is a LONG: selected as it is, never in an expression
    let cols = format!(
        "select c.column_name, {TYPE_OF}, case when c.nullable = 'Y' then 'true' else 'false' end, c.data_default \
         from all_tab_columns c where c.owner = :1 and c.table_name = :2 order by c.column_id"
    );
    // one row per key column, grouped below; a LOB's index has no columns here and is left out
    let idx = "select i.index_name, lower(i.index_type), case when i.uniqueness = 'UNIQUE' then 'true' else 'false' end, \
         case when exists (select 1 from all_constraints k where k.owner = i.table_owner and k.table_name = i.table_name \
           and k.constraint_type = 'P' and k.index_owner = i.owner and k.index_name = i.index_name) then 'true' else 'false' end, \
         ic.column_name || case when ic.descend = 'DESC' then ' desc' end \
         from all_indexes i join all_ind_columns ic on ic.index_owner = i.owner and ic.index_name = i.index_name \
         where i.table_owner = :1 and i.table_name = :2 order by 4 desc, i.index_name, ic.column_position";
    // one row per column pair, in key order
    let fks = "select k.constraint_name, case when r.owner = :1 then '' else r.owner || '.' end || r.table_name, k.delete_rule, kc.column_name, rc.column_name, r.owner, r.table_name \
         from all_constraints k join all_constraints r on r.owner = k.r_owner and r.constraint_name = k.r_constraint_name \
         join all_cons_columns kc on kc.owner = k.owner and kc.constraint_name = k.constraint_name \
         join all_cons_columns rc on rc.owner = r.owner and rc.constraint_name = r.constraint_name and rc.position = kc.position \
         where k.owner = :1 and k.table_name = :2 and k.constraint_type = 'R' order by k.constraint_name, kc.position";
    // the four on one session, in one trip
    let [cols, idx, fks, kind]: [TextRows; 4] = o
        .rows_many(&[(cols.as_str(), p), (idx, p), (fks, p), (KIND, p)])
        .await?
        .try_into()
        .map_err(|_| "Oracle's catalog didn't answer all four reads.".to_string())?;
    let indexes = grouped(&idx, 4, 4).into_iter().map(|(h, c)| TableIndex::new(col(h, 0), c, col(h, 1), truthy(&col(h, 2)), truthy(&col(h, 3)))).collect();
    let keys = grouped(&fks, 3, 3)
        .into_iter()
        .map(|(h, c)| {
            let rows: Vec<_> = fks.iter().filter(|r| col(r, 0) == col(h, 0)).collect();
            let to: Vec<String> = rows.iter().map(|r| col(r, 4)).collect();
            let target = FkTarget { schema: col(rows[0], 5), table: col(rows[0], 6), columns: to.clone() };
            TableKey::new(col(h, 0), c, format!("{}({})", col(h, 1), to.join(", ")), col(h, 2), target)
        })
        .collect();
    let kind = Some(first(&kind)).filter(|k| !k.is_empty());
    Ok(TableInfo {
        kind,
        ..build_info(cols.iter().map(|r| (col(r, 0), col(r, 1), truthy(&col(r, 2)), default_sql(r.get(3).cloned().flatten()), None)).collect(), indexes, keys)
    })
}

/// Sizes on disk (T27), from the segments: TABLE (and its partitions) as the data, the table's indexes' INDEX
/// segments as indexes, its LOB segments and their LOB indexes as "LOBs". Catalog only. The signed-in user's own
/// schema reads the USER_ views; another's reads the DBA_ ones (segments, indexes and LOBs alike, so one privilege
/// covers all three), and Oracle's error is the answer when the user may not. A table with no segment yet (deferred
/// segment creation) takes no space and isn't listed in a schema. A table: its indexes by name. A schema: its tables
/// and the sum of all its segments.
pub async fn sizes(state: &DbState, conn: &Conn, schema: &str, table: Option<&str>) -> Result<Sizes, String> {
    let o = state.open::<OrOpen>(conn, "").await?;
    let own = schema == o.user;
    // the views, and the owner conditions the DBA_ views need (the USER_ ones are the user's already)
    let (v, so, io, lo) = if own { ("user", "", "", "") } else { ("dba", "s.owner = :1 and ", "i.owner = s.owner and ", "l.owner = s.owner and ") };
    let segs = format!(
        "select t, part, name, sum(bytes) from ( \
         select s.segment_name t, 'data' part, s.segment_name name, s.bytes from {v}_segments s \
         where {so}s.segment_type in ('TABLE', 'TABLE PARTITION', 'TABLE SUBPARTITION') \
         union all select i.table_name, 'index', i.index_name, s.bytes from {v}_segments s join {v}_indexes i on {io}i.index_name = s.segment_name \
         where {so}i.table_owner = :1 and s.segment_type in ('INDEX', 'INDEX PARTITION', 'INDEX SUBPARTITION') \
         union all select l.table_name, 'lob', l.segment_name, s.bytes from {v}_segments s join {v}_lobs l on {lo}s.segment_name in (l.segment_name, l.index_name) \
         where {so}s.segment_type in ('LOBSEGMENT', 'LOBINDEX', 'LOB PARTITION', 'LOB SUBPARTITION') \
         ) where t not like 'BIN$%'{} group by t, part, name",
        if table.is_some() { " and t = :2" } else { "" }
    );
    let n = |r: &[Option<String>], i| col(r, i).parse::<i64>().unwrap_or(0);
    let mut by: std::collections::BTreeMap<String, [i64; 3]> = Default::default();
    let mut indexes = vec![];
    let total = if own { "select sum(bytes) from user_segments" } else { "select sum(bytes) from dba_segments where owner = :1" };
    let (rows, database) = match table {
        Some(t) => {
            // the asked table has its row even with no segment yet
            by.insert(t.to_string(), [0; 3]);
            (o.rows(&segs, &[schema, t]).await?, None)
        }
        None => {
            let (s, p): (&[&str], &[&str]) = (&[schema], if own { &[] } else { &[schema] });
            let [rows, total]: [TextRows; 2] =
                o.rows_many(&[(segs.as_str(), s), (total, p)]).await?.try_into().map_err(|_| "Oracle's catalog didn't answer both reads.".to_string())?;
            (rows, total.first().map(|r| n(r, 0)))
        }
    };
    for r in &rows {
        let b = n(r, 3);
        let part = col(r, 1);
        by.entry(col(r, 0)).or_default()[match part.as_str() {
            "data" => 0,
            "index" => 1,
            _ => 2,
        }] += b;
        if table.is_some() && part == "index" {
            indexes.push(IndexSize { name: col(r, 2), bytes: b });
        }
    }
    let tables = by.into_iter().map(|(name, [d, i, l])| TableSize::new(name, d, Some(i), Some(l))).collect();
    Ok(Sizes { tables, indexes, database, other_label: Some("LOBs".into()) }.biggest_first())
}
