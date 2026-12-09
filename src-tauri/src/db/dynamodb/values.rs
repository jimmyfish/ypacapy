//! Items as the grid's text, with no I/O. Items don't share attributes: a column is any attribute the page's items
//! carry, its type the DynamoDB tags they carry it with, and a cell an item doesn't have is absent, not NULL.
//! - S as is, N the number text DynamoDB sent, BOOL true or false, NULL is None, B as hex (as other engines' bytes)
//! - M and L as JSON: N inside as a JSON number when it is one exactly, else its text; B inside as base64
//! - SS a JSON array of strings, NS of numbers, BS of base64 strings

use std::collections::HashMap;

use aws_sdk_dynamodb::types::AttributeValue;
use base64::Engine as _;
use serde_json::{Map, Number, Value};

use super::super::{hex, ColMeta, ResultSet};

/// Digits an f64 keeps exactly: a number with more goes into JSON as its text
const EXACT_DIGITS: usize = 15;

fn b64(b: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(b)
}

/// A number DynamoDB sent, in JSON: a number when JSON keeps it exactly, else the text as sent
fn number(n: &str) -> Value {
    if let Ok(i) = n.parse::<i64>() {
        return Value::Number(i.into());
    }
    if let Ok(u) = n.parse::<u64>() {
        return Value::Number(u.into());
    }
    let mantissa = n.trim_start_matches(['-', '+']).split(['e', 'E']).next().unwrap_or("");
    let digits: String = mantissa.chars().filter(char::is_ascii_digit).collect();
    let significant = digits.trim_start_matches('0').trim_end_matches('0').len();
    match n.parse::<Number>() {
        Ok(x) if significant <= EXACT_DIGITS => Value::Number(x),
        _ => Value::String(n.to_string()),
    }
}

/// A value inside a map or a list, as JSON
fn json(v: &AttributeValue) -> Value {
    match v {
        AttributeValue::S(s) => Value::String(s.clone()),
        AttributeValue::N(n) => number(n),
        AttributeValue::Bool(b) => Value::Bool(*b),
        AttributeValue::Null(_) => Value::Null,
        AttributeValue::B(b) => Value::String(b64(b.as_ref())),
        AttributeValue::M(m) => Value::Object(m.iter().map(|(k, v)| (k.clone(), json(v))).collect::<Map<_, _>>()),
        AttributeValue::L(l) => Value::Array(l.iter().map(json).collect()),
        AttributeValue::Ss(s) => Value::Array(s.iter().cloned().map(Value::String).collect()),
        AttributeValue::Ns(n) => Value::Array(n.iter().map(|x| number(x)).collect()),
        AttributeValue::Bs(b) => Value::Array(b.iter().map(|x| Value::String(b64(x.as_ref()))).collect()),
        _ => Value::Null,
    }
}

/// One attribute's cell: its text (None for NULL) and its DynamoDB type tag
pub fn cell(v: &AttributeValue) -> (Option<String>, &'static str) {
    match v {
        AttributeValue::S(s) => (Some(s.clone()), "S"),
        AttributeValue::N(n) => (Some(n.clone()), "N"),
        AttributeValue::Bool(b) => (Some(b.to_string()), "BOOL"),
        AttributeValue::Null(_) => (None, "NULL"),
        AttributeValue::B(b) => (Some(format!("0x{}", hex(b.as_ref()))), "B"),
        AttributeValue::M(_) => (Some(json(v).to_string()), "M"),
        AttributeValue::L(_) => (Some(json(v).to_string()), "L"),
        AttributeValue::Ss(_) => (Some(json(v).to_string()), "SS"),
        AttributeValue::Ns(_) => (Some(json(v).to_string()), "NS"),
        AttributeValue::Bs(_) => (Some(json(v).to_string()), "BS"),
        // a type newer than this SDK: nothing to show for it
        _ => (None, "?"),
    }
}

/// A column's type: the tags its items carry, each once, in the order first seen ("S, NULL")
pub fn join_types(tags: &[&str]) -> String {
    let mut seen: Vec<&str> = vec![];
    for t in tags {
        if !seen.contains(t) {
            seen.push(t);
        }
    }
    seen.join(", ")
}

/// A page of items as a result set. Columns: the select's list when it names attributes, else the table's keys
/// (`keys`: name and "partition" or "sort") then every other attribute in the order the items first carry it
/// (within an item, by name). `missing` marks each cell an item doesn't have.
pub fn to_set(items: &[HashMap<String, AttributeValue>], keys: &[(String, &'static str)], select: Option<&[String]>) -> ResultSet {
    let mut names: Vec<String> = match select {
        Some(list) if !list.is_empty() => list.to_vec(),
        _ => {
            let mut names: Vec<String> = keys.iter().map(|(k, _)| k.clone()).collect();
            for item in items {
                let mut own: Vec<&String> = item.keys().filter(|k| !names.contains(k)).collect();
                own.sort();
                names.extend(own.into_iter().cloned());
            }
            names
        }
    };
    let mut seen = std::collections::HashSet::new();
    names.retain(|n| seen.insert(n.clone()));
    let mut rows = Vec::with_capacity(items.len());
    let mut missing = Vec::with_capacity(items.len());
    let mut tags: Vec<Vec<&'static str>> = vec![vec![]; names.len()];
    for item in items {
        let mut row = Vec::with_capacity(names.len());
        let mut gone = Vec::with_capacity(names.len());
        for (c, name) in names.iter().enumerate() {
            match item.get(name) {
                Some(v) => {
                    let (text, tag) = cell(v);
                    tags[c].push(tag);
                    row.push(text);
                    gone.push(false);
                }
                None => {
                    row.push(None);
                    gone.push(true);
                }
            }
        }
        rows.push(row);
        missing.push(gone);
    }
    let columns = names
        .iter()
        .zip(&tags)
        .map(|(name, t)| {
            let col = ColMeta::new(name.clone(), join_types(t));
            match keys.iter().find(|(k, _)| k == name) {
                Some((_, key)) => col.keyed(key),
                None => col,
            }
        })
        .collect();
    ResultSet { columns, rows, missing: Some(missing), ..Default::default() }
}
