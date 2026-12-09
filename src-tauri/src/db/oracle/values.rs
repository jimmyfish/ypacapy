//! Oracle's answers as the grid's text, cell by cell, and each column's type as Oracle spells it. NUMBER keeps every
//! digit (read as Oracle's own decimal, never through a float); DATE holds a time, so it shows one; TIMESTAMP shows its
//! fraction to the column's precision; RAW and BLOB as upper-case hex; CLOB, NCLOB and BLOB read up to 1 MB a cell.

use std::io::Read;

use oracledb::{DbType, JsonValue, Lob, Metadata, OracleIntervalDS, OracleIntervalYM, OracleNumber, OracleTimestamp, Row, Vector, VectorData};
use oracledb::{
    DB_TYPE_BFILE, DB_TYPE_BINARY_DOUBLE, DB_TYPE_BINARY_FLOAT, DB_TYPE_BINARY_INTEGER, DB_TYPE_BLOB, DB_TYPE_BOOLEAN, DB_TYPE_CLOB, DB_TYPE_CURSOR, DB_TYPE_DATE,
    DB_TYPE_INTERVAL_DS, DB_TYPE_INTERVAL_YM, DB_TYPE_JSON, DB_TYPE_LONG_RAW, DB_TYPE_NCLOB, DB_TYPE_NUMBER, DB_TYPE_OBJECT, DB_TYPE_RAW, DB_TYPE_ROWID, DB_TYPE_TIMESTAMP,
    DB_TYPE_TIMESTAMP_LTZ, DB_TYPE_TIMESTAMP_TZ, DB_TYPE_UNKNOWN, DB_TYPE_VECTOR,
};

/// What a cell reads of a CLOB, NCLOB or BLOB: 1 MB, the rest stays on the server
pub(super) const CELL_MAX: usize = 1 << 20;

/// A column's type as Oracle writes it in a create table, upper case: NUMBER(14,2), VARCHAR2(120), CHAR(3), DATE,
/// TIMESTAMP(6) WITH TIME ZONE, CLOB, RAW(16), ROWID. An object column goes by its type's name.
pub(super) fn type_name(m: &Metadata) -> String {
    let t = m.db_type();
    if t == DB_TYPE_OBJECT {
        match m.object_type() {
            Ok(Some(t)) => t.fqn(),
            _ => "OBJECT".into(),
        }
    } else if t == DB_TYPE_UNKNOWN {
        "UNKNOWN".into()
    } else {
        m.data_type()
    }
}

/// A CLOB, NCLOB or BLOB column: a cell reads up to CELL_MAX of it
pub(super) fn is_lob(m: &Metadata) -> bool {
    [DB_TYPE_CLOB, DB_TYPE_NCLOB, DB_TYPE_BLOB].contains(&m.db_type())
}

/// The hidden ROWID column a table tab's read starts with
pub(super) fn is_rowid(m: &Metadata) -> bool {
    m.db_type() == DB_TYPE_ROWID
}

/// Bytes as upper-case hex, the way Oracle shows RAW
pub(super) fn hex(b: &[u8]) -> String {
    const D: &[u8; 16] = b"0123456789ABCDEF";
    let mut s = String::with_capacity(b.len() * 2);
    for x in b {
        s.push(D[(x >> 4) as usize] as char);
        s.push(D[(x & 15) as usize] as char);
    }
    s
}

/// A DATE or TIMESTAMP: "2026-12-08 10:06:07", the fraction to `digits` places (TIMESTAMP(6): .418302), and " +00:00"
/// for one that comes as UTC (WITH TIME ZONE, WITH LOCAL TIME ZONE: the driver hands them over in UTC, without the
/// offset or region they were stored with)
pub(super) fn stamp(t: &OracleTimestamp, digits: u8) -> String {
    let mut s = format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}", t.year(), t.month(), t.day(), t.hour(), t.minute(), t.second());
    let digits = digits.min(9) as usize;
    if digits > 0 {
        let frac = format!("{:09}", t.nanoseconds());
        s.push('.');
        s.push_str(&frac[..digits]);
    }
    if t.is_utc() {
        s.push_str(" +00:00");
    }
    s
}

/// INTERVAL YEAR TO MONTH as Oracle prints it: +02-03
fn interval_ym(v: &OracleIntervalYM) -> String {
    let sign = if v.years() < 0 || v.months() < 0 { '-' } else { '+' };
    format!("{sign}{:02}-{:02}", v.years().unsigned_abs(), v.months().unsigned_abs())
}

/// INTERVAL DAY TO SECOND as Oracle prints it: +05 04:03:02.000000, the fraction to `digits` places
fn interval_ds(v: &OracleIntervalDS, digits: u8) -> String {
    let neg = v.days() < 0 || v.hours() < 0 || v.minutes() < 0 || v.seconds() < 0 || v.nanoseconds() < 0;
    let mut s = format!("{}{:02} {:02}:{:02}:{:02}", if neg { '-' } else { '+' }, v.days().unsigned_abs(), v.hours().unsigned_abs(), v.minutes().unsigned_abs(), v.seconds().unsigned_abs());
    let digits = digits.min(9) as usize;
    if digits > 0 {
        let frac = format!("{:09}", v.nanoseconds().unsigned_abs());
        s.push('.');
        s.push_str(&frac[..digits]);
    }
    s
}

/// A BINARY_FLOAT or BINARY_DOUBLE as Oracle prints the odd ones: Inf, -Inf, Nan
fn float(v: f64, text: String) -> String {
    if v.is_nan() {
        "Nan".into()
    } else if v.is_infinite() {
        if v < 0.0 { "-Inf".into() } else { "Inf".into() }
    } else {
        text
    }
}

/// A vector's values in brackets: [1.5, 2, -3]
fn vector_data(d: &VectorData) -> String {
    let items: Vec<String> = match d {
        VectorData::Float32(v) => v.iter().map(|x| float(*x as f64, x.to_string())).collect(),
        VectorData::Float64(v) => v.iter().map(|x| float(*x, x.to_string())).collect(),
        VectorData::Int8(v) => v.iter().map(|x| x.to_string()).collect(),
        VectorData::Binary(v) => v.iter().map(|x| x.to_string()).collect(),
    };
    format!("[{}]", items.join(", "))
}

/// A VECTOR as Oracle writes one: dense [1, 2, 3]; sparse [dimensions, [indices], [values]]
fn vector(v: &Vector) -> String {
    match v {
        Vector::Dense(d) => vector_data(d),
        Vector::Sparse(s) => {
            let idx: Vec<String> = s.indices().iter().map(|i| i.to_string()).collect();
            format!("[{}, [{}], {}]", s.num_dimensions(), idx.join(", "), vector_data(s.values()))
        }
    }
}

/// A JSON value as JSON text. Oracle's own scalars (dates, intervals, RAW) go as strings; an object's keys sorted,
/// so a cell reads the same on every run.
pub(super) fn json(v: &JsonValue) -> String {
    let mut out = String::new();
    json_into(v, &mut out);
    out
}

fn json_str(s: &str, out: &mut String) {
    out.push_str(&serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into()));
}

fn json_into(v: &JsonValue, out: &mut String) {
    match v {
        JsonValue::Null => out.push_str("null"),
        JsonValue::Boolean(b) => out.push_str(if *b { "true" } else { "false" }),
        JsonValue::Number(n) => out.push_str(&n.to_string()),
        JsonValue::BinaryDouble(f) if f.is_finite() => out.push_str(&f.to_string()),
        JsonValue::BinaryFloat(f) if f.is_finite() => out.push_str(&f.to_string()),
        JsonValue::BinaryDouble(f) => json_str(&float(*f, f.to_string()), out),
        JsonValue::BinaryFloat(f) => json_str(&float(*f as f64, f.to_string()), out),
        JsonValue::String(s) => json_str(s, out),
        JsonValue::Timestamp(t) => json_str(&stamp(t, if t.nanoseconds() == 0 { 0 } else { 6 }), out),
        JsonValue::IntervalDS(i) => json_str(&interval_ds(i, 6), out),
        JsonValue::IntervalYM(i) => json_str(&interval_ym(i), out),
        JsonValue::Raw(b) | JsonValue::JsonId(b) => json_str(&hex(b), out),
        JsonValue::Vector(v) => out.push_str(&vector(v)),
        JsonValue::JsonArray(items) => {
            out.push('[');
            for (i, x) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                json_into(x, out);
            }
            out.push(']');
        }
        JsonValue::JsonObject(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            out.push('{');
            for (i, k) in keys.into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                json_str(k, out);
                out.push(':');
                json_into(&map[k], out);
            }
            out.push('}');
        }
    }
}

/// One read of a LOB: Ok(0) at its end. The driver's own error comes out of the io::Error it's wrapped in, so a LOB
/// that fails reads as Oracle's error; anything else (text that doesn't decode) ends the read where it is, as if cut.
fn read_some(l: &mut Lob, buf: &mut [u8]) -> Result<Option<usize>, oracledb::Error> {
    match l.read(buf) {
        Ok(n) => Ok(Some(n)),
        Err(e) => match e.into_inner().map(|b| b.downcast::<oracledb::Error>()) {
            Some(Ok(inner)) => Err(*inner),
            _ => Ok(None),
        },
    }
}

/// Up to CELL_MAX of a LOB: a CLOB or NCLOB as its text, a BLOB as hex. `cut`: there was more.
fn lob(mut l: Lob, text: bool, cut: &mut bool) -> Result<String, oracledb::Error> {
    // a CLOB's read counts characters and hands back UTF-8 (3 bytes each at most): a third of the buffer per call
    let mut buf = vec![0u8; 3 * 64 * 1024];
    let mut got: Vec<u8> = Vec::new();
    loop {
        let Some(n) = read_some(&mut l, &mut buf)? else {
            *cut = true;
            break;
        };
        if n == 0 {
            break;
        }
        got.extend_from_slice(&buf[..n]);
        if got.len() >= CELL_MAX {
            // more on the server, or exactly this much: one more read says which
            if got.len() > CELL_MAX || read_some(&mut l, &mut buf)? != Some(0) {
                *cut = true;
            }
            got.truncate(CELL_MAX);
            break;
        }
    }
    if !text {
        return Ok(hex(&got));
    }
    // cut at CELL_MAX: back to the last whole character
    if let Err(e) = std::str::from_utf8(&got) {
        got.truncate(e.valid_up_to());
    }
    Ok(String::from_utf8(got).unwrap_or_default())
}

/// One cell as the grid shows it; None for NULL. A LOB is read here (a round trip each): up to CELL_MAX, `cut` set
/// when there was more. A type ypacapy can't write shows its name in brackets, so the cell says what it holds.
pub(super) fn cell(row: &mut Row, i: usize, m: &Metadata, cut: &mut bool) -> Result<Option<String>, oracledb::Error> {
    let digits = m.scale().clamp(0, 9) as u8;
    let t = m.db_type();
    let is = |types: &[&DbType]| types.contains(&t);
    Ok(if is(&[DB_TYPE_NUMBER, DB_TYPE_BINARY_INTEGER]) {
        // to the digit: Oracle's own decimal, written out
        row.get::<Option<OracleNumber>>(i)?.map(|n| n.to_string())
    } else if t == DB_TYPE_BINARY_FLOAT {
        row.get::<Option<f32>>(i)?.map(|v| float(v as f64, v.to_string()))
    } else if t == DB_TYPE_BINARY_DOUBLE {
        row.get::<Option<f64>>(i)?.map(|v| float(v, v.to_string()))
    } else if t == DB_TYPE_DATE {
        row.get::<Option<OracleTimestamp>>(i)?.map(|t| stamp(&t, 0))
    } else if is(&[DB_TYPE_TIMESTAMP, DB_TYPE_TIMESTAMP_TZ, DB_TYPE_TIMESTAMP_LTZ]) {
        row.get::<Option<OracleTimestamp>>(i)?.map(|t| stamp(&t, digits))
    } else if t == DB_TYPE_INTERVAL_YM {
        row.get::<Option<OracleIntervalYM>>(i)?.map(|v| interval_ym(&v))
    } else if t == DB_TYPE_INTERVAL_DS {
        row.get::<Option<OracleIntervalDS>>(i)?.map(|v| interval_ds(&v, digits))
    } else if is(&[DB_TYPE_RAW, DB_TYPE_LONG_RAW]) {
        row.get::<Option<Vec<u8>>>(i)?.map(|b| hex(&b))
    } else if t == DB_TYPE_BOOLEAN {
        row.get::<Option<bool>>(i)?.map(|b| if b { "true".into() } else { "false".into() })
    } else if t == DB_TYPE_JSON {
        row.get::<Option<JsonValue>>(i)?.map(|v| json(&v))
    } else if t == DB_TYPE_VECTOR {
        row.get::<Option<Vector>>(i)?.map(|v| vector(&v))
    } else if is_lob(m) {
        match row.take::<Option<Lob>>(i)? {
            Some(l) => Some(lob(l, t != DB_TYPE_BLOB, cut)?),
            None => None,
        }
    } else if t == DB_TYPE_BFILE {
        // a file outside the database: its contents aren't read for the grid
        row.take::<Option<Lob>>(i)?.map(|_| "(BFILE)".into())
    } else if t == DB_TYPE_CURSOR {
        row.take::<Option<oracledb::Cursor>>(i)?.map(|_| "(CURSOR)".into())
    } else {
        // VARCHAR2, CHAR, their N kinds, LONG, ROWID, UROWID, XMLType; anything else that reads as text
        match row.get::<Option<String>>(i) {
            Ok(v) => v,
            Err(_) => Some(format!("({})", type_name(m))),
        }
    })
}

/// A row's cells, each as `cell` reads it
pub(super) fn row_cells(row: &mut Row, cols: &[Metadata], cut: &mut bool) -> Result<Vec<Option<String>>, oracledb::Error> {
    (0..cols.len()).map(|i| cell(row, i, &cols[i], cut)).collect()
}
