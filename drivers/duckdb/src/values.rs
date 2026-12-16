//! DuckDB's answers as the grid's text: Arrow batches cell by cell, and each column's type as DuckDB names it.
//! HUGEINT and DECIMAL come as Arrow decimals, written with every digit; lists, structs and maps as Arrow writes
//! them ([a, b], {a: 1}); TIMESTAMP WITH TIME ZONE in UTC with its offset (+00:00).

use std::sync::Arc;

use ::duckdb::arrow::array::{Array, ArrayRef, TimestampMicrosecondArray, TimestampMillisecondArray, TimestampNanosecondArray, TimestampSecondArray};
use ::duckdb::arrow::datatypes::{DataType, TimeUnit};
use ::duckdb::arrow::record_batch::RecordBatch;
use ::duckdb::arrow::util::display::{ArrayFormatter, FormatOptions};
use ::duckdb::core::{LogicalTypeHandle, LogicalTypeId};

/// A column's type as DuckDB writes it, lower case: integer, decimal(18,2), varchar[], struct(a integer, b varchar).
/// A type with an alias (JSON) goes by the alias.
pub(crate) fn type_name(t: &LogicalTypeHandle) -> String {
    use LogicalTypeId as T;
    if let Some(a) = t.get_alias().filter(|a| !a.is_empty()) {
        return a.to_lowercase();
    }
    let fields =
        |t: &LogicalTypeHandle| (0..t.num_children()).map(|i| format!("{} {}", t.child_name(i), type_name(&t.child(i)))).collect::<Vec<_>>().join(", ");
    let id = t.id();
    match id {
        T::Boolean => "boolean".into(),
        T::Tinyint => "tinyint".into(),
        T::Smallint => "smallint".into(),
        T::Integer => "integer".into(),
        T::Bigint => "bigint".into(),
        T::UTinyint => "utinyint".into(),
        T::USmallint => "usmallint".into(),
        T::UInteger => "uinteger".into(),
        T::UBigint => "ubigint".into(),
        T::Hugeint => "hugeint".into(),
        T::UHugeint => "uhugeint".into(),
        T::Float => "float".into(),
        T::Double => "double".into(),
        T::Decimal => format!("decimal({},{})", t.decimal_width(), t.decimal_scale()),
        T::Varchar => "varchar".into(),
        T::Blob => "blob".into(),
        T::Date => "date".into(),
        T::Time => "time".into(),
        T::TimeNs => "time_ns".into(),
        T::TimeTZ => "time with time zone".into(),
        T::Timestamp => "timestamp".into(),
        T::TimestampS => "timestamp_s".into(),
        T::TimestampMs => "timestamp_ms".into(),
        T::TimestampNs => "timestamp_ns".into(),
        T::TimestampTZ => "timestamp with time zone".into(),
        T::Interval => "interval".into(),
        T::Uuid => "uuid".into(),
        T::Enum => "enum".into(),
        T::Bit => "bit".into(),
        T::Bignum => "bignum".into(),
        T::List | T::Array => format!("{}[]", type_name(&t.child(0))),
        T::Struct => format!("struct({})", fields(t)),
        T::Union => format!("union({})", fields(t)),
        T::Map => format!("map({}, {})", type_name(&t.child(0)), type_name(&t.child(1))),
        T::SqlNull => "null".into(),
        T::Geometry => "geometry".into(),
        T::Variant => "variant".into(),
        other => format!("{other:?}").to_lowercase(),
    }
}

/// How cells are written: timestamps without the T, fractions only when there are some, offsets as +00:00
fn options() -> FormatOptions<'static> {
    FormatOptions::default().with_timestamp_format(Some("%Y-%m-%d %H:%M:%S%.f")).with_timestamp_tz_format(Some("%Y-%m-%d %H:%M:%S%.f%:z"))
}

/// A timestamp with a time zone, labelled +00:00. DuckDB sends TIMESTAMP WITH TIME ZONE as UTC instants named "UTC",
/// a name Arrow's formatter can't read without a time zone database; the instants are the same under the offset.
fn utc(a: &ArrayRef) -> ArrayRef {
    let DataType::Timestamp(unit, Some(_)) = a.data_type() else { return a.clone() };
    let any = a.as_any();
    let out: Option<ArrayRef> = match unit {
        TimeUnit::Second => any.downcast_ref::<TimestampSecondArray>().map(|x| Arc::new(x.clone().with_timezone("+00:00")) as ArrayRef),
        TimeUnit::Millisecond => any.downcast_ref::<TimestampMillisecondArray>().map(|x| Arc::new(x.clone().with_timezone("+00:00")) as ArrayRef),
        TimeUnit::Microsecond => any.downcast_ref::<TimestampMicrosecondArray>().map(|x| Arc::new(x.clone().with_timezone("+00:00")) as ArrayRef),
        TimeUnit::Nanosecond => any.downcast_ref::<TimestampNanosecondArray>().map(|x| Arc::new(x.clone().with_timezone("+00:00")) as ArrayRef),
    };
    out.unwrap_or_else(|| a.clone())
}

/// Up to `room` rows of the batch, appended to `rows`; a NULL is None
pub(crate) fn rows_into(b: &RecordBatch, room: usize, rows: &mut Vec<Vec<Option<String>>>) {
    let opts = options();
    let cols: Vec<ArrayRef> = b.columns().iter().map(utc).collect();
    let fmts: Vec<Option<ArrayFormatter<'_>>> = cols.iter().map(|a| ArrayFormatter::try_new(a.as_ref(), &opts).ok()).collect();
    for r in 0..b.num_rows().min(room) {
        rows.push(
            cols.iter()
                .zip(&fmts)
                .map(|(a, f)| {
                    if a.is_null(r) {
                        return None;
                    }
                    Some(match f {
                        Some(f) => f.value(r).to_string(),
                        // a type Arrow can't write: its name, so the cell says what it holds
                        None => format!("({})", a.data_type()),
                    })
                })
                .collect(),
        );
    }
}
