//! SQL Server's catalog: values as SSMS shows them, catalog reads on a pooled client, and the tree, columns and
//! table info read from sys.* views (metadata only, never a row count).

use super::*;

fn hex_upper(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02X}")).collect()
}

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
pub(super) async fn query_rows(c: &mut MsClient, sql: &str, binds: &[&str]) -> Result<Rows, TError> {
    let mut q = tiberius::Query::new(sql);
    for b in binds {
        q.bind(b.to_string());
    }
    let rows = q.query(c).await?.into_first_result().await?;
    Ok(rows.iter().map(row_cells).collect())
}

/// The console's view of a catalog statement: its binds after it, as @P1 = '…'
/// A catalog read on a pooled client: one console history entry
pub(in crate::db) async fn catalog(open: &SOpen, sql: &str, binds: &[&str]) -> Result<Rows, String> {
    let fetch = async {
        let mut l = open.lease().await?;
        let r = query_rows(l.client(), sql, binds).await;
        if let Err(e) = &r {
            l.keep = !is_lost(e);
        }
        r
    };
    console::sent(console::with_binds(sql, binds, console::Binds::AtP)).run(fetch, rows_text, ms_err).await.map_err(|e| ms_err(&e))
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

pub async fn schema_objects(state: &DbState, conn: &Conn, database: &str, s: &str) -> Result<SchemaObjects, String> {
    let open = state.mssql(conn, database).await.map_err(|e| connect_err(&e))?;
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
    let functions = catalog(&open, "select name from sys.objects where schema_id = schema_id(@P1) and type in ('FN', 'IF', 'TF', 'FS', 'FT') order by name", &[s]).await?;
    let names = |rows: Rows| rows.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect();
    Ok(SchemaObjects {
        tables: tables
            .iter()
            .map(|r| {
                let kind = col(r, 1);
                TreeTable { name: col(r, 0), estimate: if kind == "table" { r.get(2).cloned().flatten().and_then(|v| v.parse().ok()) } else { None }, kind }
            })
            .collect(),
        functions: names(functions),
        procedures: Some(names(procedures)),
    })
}

pub async fn table_columns(state: &DbState, conn: &Conn, database: &str, s: &str, t: &str) -> Result<Vec<ColumnBrief>, String> {
    let open = state.mssql(conn, database).await.map_err(|e| connect_err(&e))?;
    let rows = catalog(
        &open,
        &format!("select c.name, {TYPE_OF}, {} from sys.columns c join sys.types t on t.user_type_id = c.user_type_id where c.object_id = {OBJ} order by c.column_id", is_pk("c")),
        &[s, t],
    )
    .await?;
    Ok(rows.iter().map(|r| ColumnBrief { name: col(r, 0), ty: col(r, 1), primary: truthy(&col(r, 2)) }).collect())
}

/// "((0))" is how SQL Server keeps a default of 0: one pair of parentheses less reads as written
pub(super) fn default_sql(d: Option<String>) -> Option<String> {
    let d = d?;
    Some(match d.strip_prefix('(').and_then(|x| x.strip_suffix(')')) {
        Some(inner) if inner.starts_with('(') || inner.starts_with('\'') || inner.starts_with("N'") || inner.ends_with(')') => inner.to_string(),
        _ => d,
    })
}

/// `stuff((select ', ' + … for xml path('')…), 1, 2, '')`: a comma list that works back to SQL Server 2012
fn list_of(select: &str) -> String {
    format!("stuff(({select} for xml path(''), type).value('.', 'nvarchar(max)'), 1, 2, '')")
}

pub async fn table_info(state: &DbState, conn: &Conn, database: &str, s: &str, t: &str) -> Result<TableInfo, String> {
    let open = state.mssql(conn, database).await.map_err(|e| connect_err(&e))?;
    let cols = catalog(
        &open,
        &format!(
            "select c.name, {TYPE_OF}, case when c.is_nullable = 1 then 'true' else 'false' end, dc.definition \
             from sys.columns c join sys.types t on t.user_type_id = c.user_type_id \
             left join sys.default_constraints dc on dc.object_id = c.default_object_id \
             where c.object_id = {OBJ} order by c.column_id"
        ),
        &[s, t],
    )
    .await?;
    let idx_cols = list_of(
        "select ', ' + c.name + case when ic.is_descending_key = 1 then ' desc' else '' end from sys.index_columns ic \
         join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id \
         where ic.object_id = i.object_id and ic.index_id = i.index_id and ic.is_included_column = 0 order by ic.key_ordinal",
    );
    let idx = catalog(
        &open,
        &format!(
            "select i.name, {idx_cols}, lower(i.type_desc), case when i.is_unique = 1 then 'true' else 'false' end, \
             case when i.is_primary_key = 1 then 'true' else 'false' end \
             from sys.indexes i where i.object_id = {OBJ} and i.type > 0 order by i.is_primary_key desc, i.name"
        ),
        &[s, t],
    )
    .await?;
    let from_cols = list_of(
        "select ', ' + c.name from sys.foreign_key_columns fc join sys.columns c on c.object_id = fc.parent_object_id and c.column_id = fc.parent_column_id \
         where fc.constraint_object_id = fk.object_id order by fc.constraint_column_id",
    );
    let to_cols = list_of(
        "select ', ' + c.name from sys.foreign_key_columns fc join sys.columns c on c.object_id = fc.referenced_object_id and c.column_id = fc.referenced_column_id \
         where fc.constraint_object_id = fk.object_id order by fc.constraint_column_id",
    );
    let fks = catalog(
        &open,
        &format!(
            "select fk.name, {from_cols}, \
             case when r.schema_id = schema_id(@P1) then '' else schema_name(r.schema_id) + '.' end + r.name + '.' + {to_cols}, \
             lower(replace(fk.delete_referential_action_desc, '_', ' ')) \
             from sys.foreign_keys fk join sys.objects r on r.object_id = fk.referenced_object_id where fk.parent_object_id = {OBJ} order by fk.name"
        ),
        &[s, t],
    )
    .await?;
    Ok(build_info(
        cols.iter().map(|r| (col(r, 0), col(r, 1), truthy(&col(r, 2)), default_sql(r.get(3).cloned().flatten()), None)).collect(),
        idx.iter().map(|r| (col(r, 0), col(r, 1), col(r, 2), truthy(&col(r, 3)), truthy(&col(r, 4)))).collect(),
        fks.iter().map(|r| (col(r, 0), col(r, 1), col(r, 2), col(r, 3))).collect(),
    ))
}
