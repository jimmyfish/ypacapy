//! Cells as the grid shows them: every digit of decimals and varints, times in UTC, collections and UDTs as JSON.

use chrono::{DateTime, NaiveDate, TimeDelta};
use scylla::response::query_result::QueryResult;
use scylla::value::{CqlValue, Row as CqlRow};
use serde_json::Value;

use super::*;

/// A two's complement big-endian integer, in decimal
pub(super) fn big_int(be: &[u8]) -> String {
    if be.is_empty() {
        return "0".into();
    }
    let neg = be[0] & 0x80 != 0;
    let mut mag: Vec<u8> = be.to_vec();
    if neg {
        for b in mag.iter_mut() {
            *b = !*b;
        }
        for b in mag.iter_mut().rev() {
            let (n, carry) = b.overflowing_add(1);
            *b = n;
            if !carry {
                break;
            }
        }
    }
    let mut digits = vec![];
    while mag.iter().any(|b| *b != 0) {
        let mut rem = 0u32;
        for b in mag.iter_mut() {
            let cur = (rem << 8) | *b as u32;
            *b = (cur / 10) as u8;
            rem = cur % 10;
        }
        digits.push(b'0' + rem as u8);
    }
    if digits.is_empty() {
        digits.push(b'0');
    }
    if neg {
        digits.push(b'-');
    }
    digits.reverse();
    String::from_utf8(digits).unwrap_or_default()
}

/// unscaled × 10^-scale, every digit kept: 2490 at scale 2 → 24.90
pub(super) fn decimal(be: &[u8], scale: i32) -> String {
    let n = big_int(be);
    let (sign, digits) = match n.strip_prefix('-') {
        Some(d) => ("-", d.to_string()),
        None => ("", n),
    };
    if scale <= 0 {
        let zeros = if digits == "0" { String::new() } else { "0".repeat((-scale) as usize) };
        return format!("{sign}{digits}{zeros}");
    }
    let scale = scale as usize;
    let digits = if digits.len() <= scale { format!("{}{digits}", "0".repeat(scale + 1 - digits.len())) } else { digits };
    let (int, frac) = digits.split_at(digits.len() - scale);
    format!("{sign}{int}.{frac}")
}

/// 1y2mo3d4h5m6s7ms, as Cassandra writes a duration
pub(super) fn duration(months: i32, days: i32, nanos: i64) -> String {
    let neg = months < 0 || days < 0 || nanos < 0;
    let (months, days, mut nanos) = (months.unsigned_abs() as u64, days.unsigned_abs() as u64, nanos.unsigned_abs());
    let mut out = String::new();
    let mut put = |n: u64, unit: &str| {
        if n > 0 {
            out.push_str(&format!("{n}{unit}"));
        }
    };
    put(months / 12, "y");
    put(months % 12, "mo");
    put(days, "d");
    for (size, unit) in [(3_600_000_000_000u64, "h"), (60_000_000_000, "m"), (1_000_000_000, "s"), (1_000_000, "ms"), (1_000, "us"), (1, "ns")] {
        put(nanos / size, unit);
        nanos %= size;
    }
    if out.is_empty() {
        out.push_str("0s");
    }
    if neg {
        format!("-{out}")
    } else {
        out
    }
}

/// 2026-12-05 07:08:31.204Z
pub(super) fn timestamp(ms: i64) -> String {
    DateTime::from_timestamp_millis(ms).map(|t| t.format("%Y-%m-%d %H:%M:%S%.3fZ").to_string()).unwrap_or_else(|| ms.to_string())
}

/// Days centred on 2^31 = 1970-01-01
pub(super) fn date(d: u32) -> String {
    let days = d as i64 - (1i64 << 31);
    NaiveDate::from_ymd_opt(1970, 1, 1)
        .and_then(|e| e.checked_add_signed(TimeDelta::try_days(days)?))
        .map(|x| x.format("%Y-%m-%d").to_string())
        .unwrap_or_else(|| days.to_string())
}

/// Nanoseconds since midnight: 07:08:31.204000000
pub(super) fn time(ns: i64) -> String {
    let s = ns / 1_000_000_000;
    format!("{:02}:{:02}:{:02}.{:09}", s / 3600, (s / 60) % 60, s % 60, ns % 1_000_000_000)
}

/// A value inside a collection, a UDT or a tuple, as JSON: text and the types JSON has no word for as strings
fn json(v: &CqlValue) -> Value {
    match v {
        CqlValue::Boolean(b) => Value::Bool(*b),
        CqlValue::Int(n) => (*n).into(),
        CqlValue::BigInt(n) => (*n).into(),
        CqlValue::SmallInt(n) => (*n).into(),
        CqlValue::TinyInt(n) => (*n).into(),
        CqlValue::Counter(c) => c.0.into(),
        CqlValue::Double(f) => serde_json::Number::from_f64(*f).map(Value::Number).unwrap_or_else(|| Value::String(f.to_string())),
        // the f32's own shortest text (0.1, not 0.10000000149011612); NaN and ±Inf as strings
        CqlValue::Float(f) => f.to_string().parse::<serde_json::Number>().map(Value::Number).unwrap_or_else(|_| Value::String(f.to_string())),
        CqlValue::List(xs) | CqlValue::Set(xs) | CqlValue::Vector(xs) => Value::Array(xs.iter().map(json).collect()),
        CqlValue::Tuple(xs) => Value::Array(xs.iter().map(|x| x.as_ref().map(json).unwrap_or(Value::Null)).collect()),
        CqlValue::Map(pairs) => {
            // keys that read as text make an object; others (a map<int, …>, a frozen key) pairs
            let keys: Option<Vec<String>> = pairs.iter().map(|(k, _)| key_text(k)).collect();
            match keys {
                Some(keys) => Value::Object(keys.into_iter().zip(pairs).map(|(k, (_, v))| (k, json(v))).collect()),
                None => Value::Array(pairs.iter().map(|(k, v)| Value::Array(vec![json(k), json(v)])).collect()),
            }
        }
        CqlValue::UserDefinedType { fields, .. } => {
            Value::Object(fields.iter().map(|(k, v)| (k.clone(), v.as_ref().map(json).unwrap_or(Value::Null))).collect())
        }
        CqlValue::Empty => Value::Null,
        v => Value::String(cell(v)),
    }
}

/// A map key as an object's key: text, numbers, uuids and the like; None for collections
fn key_text(k: &CqlValue) -> Option<String> {
    match k {
        CqlValue::List(_) | CqlValue::Set(_) | CqlValue::Map(_) | CqlValue::Tuple(_) | CqlValue::UserDefinedType { .. } | CqlValue::Vector(_) => None,
        k => Some(cell(k)),
    }
}

/// One cell as the grid shows it: text as it is, every digit of decimals and varints, times in UTC, collections and
/// UDTs as compact JSON
pub(super) fn cell(v: &CqlValue) -> String {
    match v {
        CqlValue::Ascii(s) | CqlValue::Text(s) => s.clone(),
        CqlValue::Boolean(b) => b.to_string(),
        CqlValue::Blob(b) => format!("0x{}", hex(b)),
        CqlValue::Counter(c) => c.0.to_string(),
        CqlValue::Decimal(d) => {
            let (be, scale) = d.as_signed_be_bytes_slice_and_exponent();
            decimal(be, scale)
        }
        CqlValue::Varint(n) => big_int(n.as_signed_bytes_be_slice()),
        CqlValue::Date(d) => date(d.0),
        CqlValue::Time(t) => time(t.0),
        CqlValue::Timestamp(t) => timestamp(t.0),
        CqlValue::Duration(d) => duration(d.months, d.days, d.nanoseconds),
        CqlValue::Double(f) => f.to_string(),
        CqlValue::Float(f) => f.to_string(),
        CqlValue::Int(n) => n.to_string(),
        CqlValue::BigInt(n) => n.to_string(),
        CqlValue::SmallInt(n) => n.to_string(),
        CqlValue::TinyInt(n) => n.to_string(),
        CqlValue::Inet(a) => a.to_string(),
        CqlValue::Uuid(u) => u.to_string(),
        CqlValue::Timeuuid(u) => u.to_string(),
        CqlValue::Empty => String::new(),
        v @ (CqlValue::List(_) | CqlValue::Set(_) | CqlValue::Map(_) | CqlValue::Tuple(_) | CqlValue::UserDefinedType { .. } | CqlValue::Vector(_)) => {
            json(v).to_string()
        }
        v => format!("{v:?}"),
    }
}

/// A result's rows as text, and its columns (name, CQL type)
pub(super) fn rows_of(r: QueryResult) -> Result<Option<(Vec<ColMeta>, TextRows)>, CErr> {
    let r = match r.into_rows_result() {
        Ok(r) => r,
        Err(scylla::errors::IntoRowsResultError::ResultNotRows(_)) => return Ok(None),
        Err(e) => return Err(CErr::Other(e.to_string())),
    };
    let columns = r.column_specs().iter().map(|c| ColMeta::new(c.name(), c.typ().to_string())).collect();
    let mut rows = vec![];
    for row in r.rows::<CqlRow>().map_err(|e| CErr::Other(e.to_string()))? {
        let row = row.map_err(|e| CErr::Other(e.to_string()))?;
        rows.push(row.columns.iter().map(|v| v.as_ref().map(cell)).collect());
    }
    Ok(Some((columns, rows)))
}
