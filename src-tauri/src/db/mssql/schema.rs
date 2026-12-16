//! SQL Server's catalog: values as SSMS shows them, catalog reads on a pooled client, and the tree, columns and
//! table info read from sys.* views (metadata only, never a row count).

use super::*;

/// A value as text, the way SSMS shows it: bit as 1 or 0, binary as 0x…, uniqueidentifier in capitals,
/// datetime with milliseconds, datetime2 and time with the fraction they have
pub(super) fn cell(d: &ColumnData<'static>) -> Option<String> {
    Some(match d {
        ColumnData::U8(v) => v.as_ref()?.to_string(),
        ColumnData::I16(v) => v.as_ref()?.to_string(),
        ColumnData::I32(v) => v.as_ref()?.to_string(),
        ColumnData::I64(v) => v.as_ref()?.to_string(),
        ColumnData::F32(v) => v.as_ref()?.to_string(),
        ColumnData::F64(v) => v.as_ref()?.to_string(),
        ColumnData::Bit(v) => (if (*v)? { "1" } else { "0" }).to_string(),
        ColumnData::String(v) => v.as_ref()?.to_string(),
        ColumnData::Guid(v) => v.as_ref()?.to_string().to_uppercase(),
        ColumnData::Binary(v) => format!("0x{}", hex_upper(v.as_ref()?)),
        ColumnData::Numeric(v) => v.as_ref()?.to_string(),
        ColumnData::Xml(v) => v.as_ref()?.to_string(),
        ColumnData::DateTime(_) => NaiveDateTime::from_sql(d).ok()??.format("%Y-%m-%d %H:%M:%S%.3f").to_string(),
        ColumnData::SmallDateTime(_) => NaiveDateTime::from_sql(d).ok()??.format("%Y-%m-%d %H:%M:%S").to_string(),
        ColumnData::DateTime2(_) => NaiveDateTime::from_sql(d).ok()??.format("%Y-%m-%d %H:%M:%S%.f").to_string(),
        ColumnData::Date(_) => NaiveDate::from_sql(d).ok()??.format("%Y-%m-%d").to_string(),
        ColumnData::Time(_) => NaiveTime::from_sql(d).ok()??.format("%H:%M:%S%.f").to_string(),
        ColumnData::DateTimeOffset(_) => DateTime::<FixedOffset>::from_sql(d).ok()??.format("%Y-%m-%d %H:%M:%S%.f %:z").to_string(),
    })
}

/// A result column's type, by T-SQL's name. The nullable kinds (intn, floatn, datetimen) don't say their size:
/// `refine` names them from the first value.
pub(super) fn type_name(t: ColumnType) -> String {
    match t {
        ColumnType::Null => "null",
        ColumnType::Bit | ColumnType::Bitn => "bit",
        ColumnType::Int1 => "tinyint",
        ColumnType::Int2 => "smallint",
        ColumnType::Int4 | ColumnType::Intn => "int",
        ColumnType::Int8 => "bigint",
        ColumnType::Float4 => "real",
        ColumnType::Float8 | ColumnType::Floatn => "float",
        ColumnType::Money => "money",
        ColumnType::Money4 => "smallmoney",
        ColumnType::Datetime | ColumnType::Datetimen => "datetime",
        ColumnType::Datetime4 => "smalldatetime",
        ColumnType::Daten => "date",
        ColumnType::Timen => "time",
        ColumnType::Datetime2 => "datetime2",
        ColumnType::DatetimeOffsetn => "datetimeoffset",
        ColumnType::Guid => "uniqueidentifier",
        ColumnType::Decimaln => "decimal",
        ColumnType::Numericn => "numeric",
        ColumnType::BigVarBin => "varbinary",
        ColumnType::BigBinary => "binary",
        ColumnType::BigVarChar => "varchar",
        ColumnType::BigChar => "char",
        ColumnType::NVarchar => "nvarchar",
        ColumnType::NChar => "nchar",
        ColumnType::Xml => "xml",
        ColumnType::Text => "text",
        ColumnType::NText => "ntext",
        ColumnType::Image => "image",
        ColumnType::SSVariant => "sql_variant",
        ColumnType::Udt => "udt",
    }
    .to_string()
}

pub(super) fn refine(ty: &str, d: &ColumnData<'static>) -> Option<&'static str> {
    Some(match (ty, d) {
        ("int", ColumnData::U8(Some(_))) => "tinyint",
        ("int", ColumnData::I16(Some(_))) => "smallint",
        ("int", ColumnData::I64(Some(_))) => "bigint",
        ("float", ColumnData::F32(Some(_))) => "real",
        ("datetime", ColumnData::SmallDateTime(Some(_))) => "smalldatetime",
        _ => return None,
    })
}

pub(super) fn row_cells(r: &tiberius::Row) -> Vec<Option<String>> {
    r.cells().map(|(_, d)| cell(d)).collect()
}

/// Rows of a catalog query, every value as text; binds are @P1, @P2 …
pub(super) async fn query_rows(c: &mut MsClient, sql: &str, binds: &[&str]) -> Result<TextRows, TError> {
    let mut q = tiberius::Query::new(sql);
    for b in binds {
        q.bind(b.to_string());
    }
    let rows = q.query(c).await?.into_first_result().await?;
    Ok(rows.iter().map(row_cells).collect())
}

/// The console's view of a catalog statement: its binds after it, as @P1 = '…'
/// A catalog read on a pooled client: one console history entry
pub(in crate::db) async fn catalog(open: &SOpen, sql: &str, binds: &[&str]) -> Result<TextRows, String> {
    let fetch = async {
        let mut l = open.checkout().await.map_err(|e| checkout_text(e, open.wait))?;
        let r = query_rows(&mut l, sql, binds).await;
        if r.as_ref().is_err_and(is_lost) {
            l.spoil();
        }
        r.map_err(|e| ms_err(&e))
    };
    console::sent(console::with_binds(sql, binds, console::Marks::AtP)).run(fetch, rows_text, String::clone).await
}

/// A column's type as T-SQL writes it: nvarchar(50), varchar(max), decimal(12,2), datetime2(3)
pub(in crate::db) const TYPE_OF: &str = "case when t.name in ('varchar', 'char', 'varbinary', 'binary') \
       then t.name + '(' + case when c.max_length = -1 then 'max' else cast(c.max_length as varchar(10)) end + ')' \
     when t.name in ('nvarchar', 'nchar') \
       then t.name + '(' + case when c.max_length = -1 then 'max' else cast(c.max_length / 2 as varchar(10)) end + ')' \
     when t.name in ('decimal', 'numeric') then t.name + '(' + cast(c.precision as varchar(10)) + ',' + cast(c.scale as varchar(10)) + ')' \
     when t.name in ('datetime2', 'time', 'datetimeoffset') and c.scale <> 7 then t.name + '(' + cast(c.scale as varchar(10)) + ')' \
     else t.name end";

/// The object id of @P1.@P2
const OBJ: &str = "object_id(quotename(@P1) + '.' + quotename(@P2))";

pub(in crate::db) fn is_pk(c: &str) -> String {
    format!(
        "case when exists(select 1 from sys.index_columns ic join sys.indexes i on i.object_id = ic.object_id and i.index_id = ic.index_id \
         where i.is_primary_key = 1 and ic.object_id = {c}.object_id and ic.column_id = {c}.column_id) then 'true' else 'false' end"
    )
}

pub(super) async fn schema_objects(state: &DbState, conn: &Conn, database: &str, s: &str) -> Result<SchemaObjects, String> {
    let open = state.open::<SOpen>(conn, database).await?;
    // sys.partitions' row count is metadata: an estimate, like the other engines', nothing is counted
    let tables = catalog(
        &open,
        "select o.name, case o.type when 'V' then 'view' else 'table' end, \
         cast((select sum(p.rows) from sys.partitions p where p.object_id = o.object_id and p.index_id in (0, 1)) as nvarchar(20)) \
         from sys.objects o where o.schema_id = schema_id(@P1) and o.type in ('U', 'V') order by o.name",
        &[s],
    )
    .await?;
    let procedures = catalog(&open, "select name from sys.procedures where schema_id = schema_id(@P1) order by name", &[s]).await?;
    let functions =
        catalog(&open, "select name from sys.objects where schema_id = schema_id(@P1) and type in ('FN', 'IF', 'TF', 'FS', 'FT') order by name", &[s]).await?;
    Ok(SchemaObjects {
        tables: tables
            .iter()
            .map(|r| {
                let kind = col(r, 1);
                TreeTable { name: col(r, 0), estimate: if kind == "table" { r.get(2).cloned().flatten().and_then(|v| v.parse().ok()) } else { None }, kind }
            })
            .collect(),
        functions: first_col(functions),
        procedures: Some(first_col(procedures)),
        ..Default::default()
    })
}

pub(super) async fn table_columns(state: &DbState, conn: &Conn, database: &str, s: &str, t: &str) -> Result<Vec<ColumnBrief>, String> {
    let open = state.open::<SOpen>(conn, database).await?;
    let rows = catalog(
        &open,
        &format!("select c.name, {TYPE_OF}, {} from sys.columns c join sys.types t on t.user_type_id = c.user_type_id where c.object_id = {OBJ} order by c.column_id", is_pk("c")),
        &[s, t],
    )
    .await?;
    Ok(rows.iter().map(|r| ColumnBrief { name: col(r, 0), ty: col(r, 1), primary: truthy(&col(r, 2)), enum_values: None }).collect())
}

/// "((0))" is how SQL Server keeps a default of 0: one pair of parentheses less reads as written
pub(super) fn default_sql(d: Option<String>) -> Option<String> {
    let d = d?;
    Some(match d.strip_prefix('(').and_then(|x| x.strip_suffix(')')) {
        Some(inner) if inner.starts_with('(') || inner.starts_with('\'') || inner.starts_with("N'") || inner.ends_with(')') => inner.to_string(),
        _ => d,
    })
}

pub(super) async fn table_info(state: &DbState, conn: &Conn, database: &str, s: &str, t: &str) -> Result<TableInfo, String> {
    let open = state.open::<SOpen>(conn, database).await?;
    let cols = catalog(
        &open,
        &format!(
            "select c.name, {TYPE_OF}, case when c.is_nullable = 1 then 'true' else 'false' end, dc.definition, \
             case when c.is_identity = 1 then 'true' else 'false' end \
             from sys.columns c join sys.types t on t.user_type_id = c.user_type_id \
             left join sys.default_constraints dc on dc.object_id = c.default_object_id \
             where c.object_id = {OBJ} order by c.column_id"
        ),
        &[s, t],
    )
    .await?;
    // one row per key column, grouped below; an index with none (a columnstore's) still has its row
    let idx = catalog(
        &open,
        &format!(
            "select i.name, lower(i.type_desc), case when i.is_unique = 1 then 'true' else 'false' end, \
             case when i.is_primary_key = 1 then 'true' else 'false' end, c.name + case when ic.is_descending_key = 1 then ' desc' else '' end \
             from sys.indexes i left join (sys.index_columns ic join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id) \
             on ic.object_id = i.object_id and ic.index_id = i.index_id and ic.is_included_column = 0 \
             where i.object_id = {OBJ} and i.type > 0 order by i.is_primary_key desc, i.name, ic.key_ordinal"
        ),
        &[s, t],
    )
    .await?;
    // one row per column pair, in key order
    let fks = catalog(
        &open,
        &format!(
            "select fk.name, case when r.schema_id = schema_id(@P1) then '' else schema_name(r.schema_id) + '.' end + r.name, \
             lower(replace(fk.delete_referential_action_desc, '_', ' ')), pc.name, rc.name, schema_name(r.schema_id), r.name \
             from sys.foreign_keys fk join sys.objects r on r.object_id = fk.referenced_object_id \
             join sys.foreign_key_columns fc on fc.constraint_object_id = fk.object_id \
             join sys.columns pc on pc.object_id = fc.parent_object_id and pc.column_id = fc.parent_column_id \
             join sys.columns rc on rc.object_id = fc.referenced_object_id and rc.column_id = fc.referenced_column_id \
             where fk.parent_object_id = {OBJ} order by fk.name, fc.constraint_column_id"
        ),
        &[s, t],
    )
    .await?;
    let indexes = grouped(&idx, 4, 4)
        .into_iter()
        .map(|(h, c)| TableIndex::new(col(h, 0), c.into_iter().filter(|c| !c.is_empty()).collect(), col(h, 1), truthy(&col(h, 2)), truthy(&col(h, 3))))
        .collect();
    let keys = grouped(&fks, 3, 3)
        .into_iter()
        .map(|(h, c)| {
            let rows: Vec<_> = fks.iter().filter(|r| col(r, 0) == col(h, 0)).collect();
            let to: Vec<String> = rows.iter().map(|r| col(r, 4)).collect();
            let target = FkTarget { schema: col(rows[0], 5), table: col(rows[0], 6), columns: to.clone() };
            TableKey::new(col(h, 0), c, format!("{}.{}", col(h, 1), to.join(", ")), col(h, 2), target)
        })
        .collect();
    let mut info =
        build_info(cols.iter().map(|r| (col(r, 0), col(r, 1), truthy(&col(r, 2)), default_sql(r.get(3).cloned().flatten()), None)).collect(), indexes, keys);
    for (c, r) in info.columns.iter_mut().zip(&cols) {
        c.identity = truthy(&col(r, 4));
    }
    Ok(info)
}

/// Sizes on disk (T27): sys.dm_db_partition_stats' used pages × 8 KB, the heap or clustered index (index_id 0, 1) as
/// the data, every other index as indexes; LOB and row-overflow pages count with what they belong to. Catalog only;
/// without VIEW DATABASE STATE, SQL Server's error is the answer. A table: its indexes by name. A schema: its tables
/// and the database's files (sys.database_files, data and log, in 8 KB pages).
pub(super) async fn sizes(state: &DbState, conn: &Conn, database: &str, s: &str, table: Option<&str>) -> Result<Sizes, String> {
    let open = state.open::<SOpen>(conn, database).await?;
    let n = |r: &[Option<String>], i| col(r, i).parse::<i64>().unwrap_or(0);
    let Some(t) = table else {
        // a table without pages still has its row: the left join gives it one with nulls, which sum to 0
        let rows = catalog(
            &open,
            "select t.name, sum(case when ps.index_id in (0, 1) then ps.used_page_count else 0 end) * 8192, \
             sum(case when ps.index_id > 1 then ps.used_page_count else 0 end) * 8192 \
             from sys.tables t left join sys.dm_db_partition_stats ps on ps.object_id = t.object_id \
             where t.schema_id = schema_id(@P1) group by t.name",
            &[s],
        )
        .await?;
        let db = catalog(&open, "select sum(cast(size as bigint)) * 8192 from sys.database_files", &[]).await?;
        let tables = rows.iter().map(|r| TableSize::new(col(r, 0), n(r, 1), Some(n(r, 2)), None)).collect();
        return Ok(Sizes { tables, database: db.first().map(|r| n(r, 0)), ..Default::default() }.biggest_first());
    };
    let rows = catalog(
        &open,
        &format!(
            "select i.index_id, i.name, sum(ps.used_page_count) * 8192 from sys.dm_db_partition_stats ps \
             join sys.indexes i on i.object_id = ps.object_id and i.index_id = ps.index_id \
             where ps.object_id = {OBJ} group by i.index_id, i.name"
        ),
        &[s, t],
    )
    .await?;
    let (data, idx): (Vec<_>, Vec<_>) = rows.iter().partition(|r| n(r, 0) <= 1);
    let indexes: Vec<IndexSize> = idx.iter().map(|r| IndexSize { name: col(r, 1), bytes: n(r, 2) }).collect();
    let table = TableSize::new(t, data.iter().map(|r| n(r, 2)).sum(), Some(indexes.iter().map(|i| i.bytes).sum()), None);
    Ok(Sizes { tables: vec![table], indexes, ..Default::default() }.biggest_first())
}
