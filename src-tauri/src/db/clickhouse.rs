//! ClickHouse, over its HTTP interface (8123, or 8443 with TLS): a REST engine's client (rest::RestClient: opened,
//! kept, tested and pinged as Elasticsearch and Qdrant are), the database picked per request. The same rule as the other engines: ypacapy only runs catalog reads and limited reads on
//! its own.
//! - every statement is one request, in the format JSONCompactEachRowWithProgress (set as default_format, so a
//!   FORMAT clause of the person's own still wins): progress lines while it reads, the columns, then the rows.
//!   64-bit integers and decimals come quoted, so every digit is kept.
//! - a run's statements go one by one in one HTTP session (SET and temporary tables carry over); the first
//!   error stops the run. ClickHouse has no transactions: what ran before stays.
//! - the row limit is ClickHouse's own `limit` and `offset` settings, which cap only the query's result, so the
//!   text goes as written
//! - Cancel and the statement timeout: the request is dropped and `KILL QUERY` sent for its query id from a
//!   second request; the timeout also goes to the server as max_execution_time
//! - the tree reads system.tables, whose total_rows is the rows in the table's parts (metadata, never a count)

use std::sync::atomic::{AtomicU64, Ordering};

use reqwest::Method;
use serde_json::Value;

use super::outcome::ProgressEvent;
use super::rest::{cell, num, Http, RestClient, Sign};
use super::sql_run::{self, Failed, Fault, Ran, RunErr, ServerErr};
use super::*;

mod ddl;

/// The format every request asks for, unless the text names its own
const FORMAT: &str = "JSONCompactEachRowWithProgress";

pub struct CHOpen {
    /// http(s)://host:port, signed in with the user (default when empty) and password
    http: Http<CHOpen>,
    /// the connection's Database field: where it starts, not a limit
    database: String,
    /// "ClickHouse 25.8.33.6"
    pub server: String,
}

/// One statement's answer, read to the end (or to the row cap)
#[derive(Default, Debug)]
pub(super) struct Answer {
    /// None: the statement returned no result (INSERT, CREATE, ALTER …)
    pub(super) set: Option<ResultSet>,
    /// rows and bytes ClickHouse read, from the last progress line
    pub(super) read: Option<ReadStats>,
    /// rows the statement wrote (X-ClickHouse-Summary)
    pub(super) written: u64,
    /// the text named a format of its own: the body as text, one line per row
    pub(super) own_format: Option<String>,
}

/// ClickHouse's own words for an error: "Code: 60. DB::Exception: …", and its code
#[derive(Debug)]
pub(super) struct ChServer {
    pub(super) code: u32,
    pub(super) text: String,
}

/// What went wrong: ClickHouse's own words, or the transport's
pub(super) type ChErr = Fault<ChServer>;

/// Only ever the server's: ChErr is it with a lost connection and an error on the way
impl ServerErr for ChServer {
    fn text(&self) -> String {
        self.text.clone()
    }
    fn said(&self) -> Vec<String> {
        vec![self.text.clone()]
    }
}

impl ChErr {
    fn from_http(e: &reqwest::Error) -> ChErr {
        if rest::lost(e) {
            ChErr::Lost(rest::err_text(e))
        } else {
            ChErr::Other(rest::err_text(e))
        }
    }
    fn server(code: u32, text: String) -> ChErr {
        ChErr::Server(ChServer { code, text })
    }
}

/// The tree's and a table's reads say what went wrong in the error's line
impl From<ChErr> for String {
    fn from(e: ChErr) -> String {
        e.text()
    }
}

/// A catalog read on a table or column older servers don't have (UNKNOWN_IDENTIFIER, UNKNOWN_TABLE): none. Any other
/// error is the read's.
fn unless_missing(r: Result<TextRows, ChErr>) -> Result<TextRows, String> {
    match r {
        Err(ChErr::Server(ChServer { code: 47 | 60, .. })) => Ok(vec![]),
        r => Ok(r?),
    }
}

/// ClickHouse's error text as a ChErr; the native port answers HTTP with a pointer to 8123
fn server_err(body: &str) -> ChErr {
    let text = body.trim();
    if text.starts_with("Port ") && text.contains("clickhouse-client") {
        return ChErr::Other(NATIVE_PORT.into());
    }
    let text =
        serde_json::from_str::<Value>(text).ok().and_then(|v| v.get("exception").and_then(Value::as_str).map(String::from)).unwrap_or_else(|| text.to_string());
    ChErr::server(code_of(&text).unwrap_or(0), text)
}

pub(super) const NATIVE_PORT: &str = "Port 9000 is ClickHouse's native protocol. ypacapy talks HTTP: 8123, or 8443 with TLS.";

/// "Code: 241. DB::Exception: …" → 241
fn code_of(text: &str) -> Option<u32> {
    let rest = text.split("Code: ").nth(1)?;
    rest.split(|c: char| !c.is_ascii_digit()).next()?.parse().ok()
}

/// The message without its "Code: n. DB::Exception: " head and its "(NAME) (version …)" tail
pub(super) fn bare(text: &str) -> String {
    let mut s = text.trim();
    if let Some(i) = s.find("DB::Exception: ") {
        s = &s[i + "DB::Exception: ".len()..];
    }
    if let Some(i) = s.rfind(" (version ") {
        s = &s[..i];
    }
    // the error's name, in capitals, closes it: (UNKNOWN_TABLE)
    if s.ends_with(')') {
        if let Some(i) = s.rfind(" (") {
            if s[i + 2..s.len() - 1].chars().all(|c| c.is_ascii_uppercase() || c == '_') {
                s = &s[..i];
            }
        }
    }
    s.trim().trim_end_matches('.').to_string()
}

/// The error's title: its first clause
pub(super) fn title_of(text: &str) -> String {
    let b = bare(text);
    let first = b.split(": ").next().unwrap_or(&b);
    capitalise(first.trim_end_matches('.'))
}

/// A fresh id for a run's session and its queries
fn fresh_id() -> String {
    static N: AtomicU64 = AtomicU64::new(0);
    let mut b = [0u8; 8];
    let _ = getrandom::fill(&mut b);
    format!("ypacapy-{}-{}", hex(&b), N.fetch_add(1, Ordering::Relaxed))
}

/// One request's settings beyond the text
#[derive(Default, Clone)]
pub(super) struct Opts<'a> {
    pub(super) database: &'a str,
    pub(super) query_id: Option<&'a str>,
    pub(super) session: Option<&'a str>,
    /// the `limit` and `offset` settings: the row limit, on the query's result only
    pub(super) limit: Option<(usize, u64)>,
    pub(super) timeout_s: u64,
    /// query parameters ({db:String} in the text)
    pub(super) params: &'a [(&'a str, &'a str)],
}

impl CHOpen {
    fn request(&self, sql: &str, o: &Opts<'_>) -> reqwest::RequestBuilder {
        let mut q: Vec<(String, String)> = vec![
            ("default_format".into(), FORMAT.into()),
            ("output_format_json_quote_64bit_integers".into(), "1".into()),
            ("output_format_json_quote_decimals".into(), "1".into()),
            // NaN and ±Inf as "nan", "inf", "-inf": without it they come back as null
            ("output_format_json_quote_denormals".into(), "1".into()),
            ("send_progress_in_http_headers".into(), "0".into()),
            ("cancel_http_readonly_queries_on_client_close".into(), "1".into()),
        ];
        let db = Some(o.database).filter(|d| !d.is_empty()).unwrap_or(&self.database);
        if !db.is_empty() {
            q.push(("database".into(), db.into()));
        }
        if let Some(id) = o.query_id {
            q.push(("query_id".into(), id.into()));
        }
        if let Some(s) = o.session {
            q.push(("session_id".into(), s.into()));
            q.push(("session_timeout".into(), "600".into()));
        }
        if let Some((n, off)) = o.limit {
            q.push(("limit".into(), n.to_string()));
            if off > 0 {
                q.push(("offset".into(), off.to_string()));
            }
        }
        if o.timeout_s > 0 {
            q.push(("max_execution_time".into(), o.timeout_s.to_string()));
        }
        for (k, v) in o.params {
            q.push((format!("param_{k}"), (*v).into()));
        }
        // the settings as a query string, encoded as a URL's would be
        let mut url = reqwest::Url::parse("http://settings/").expect("a fixed URL parses");
        url.query_pairs_mut().extend_pairs(&q);
        self.http.call(Method::POST, &format!("?{}", url.query().unwrap_or_default())).body(sql.to_string())
    }

    /// One statement, read to its end or to `cap` rows. `progress` hears each progress line: rows read, of the
    /// rows ClickHouse expects to read, and bytes.
    pub(super) async fn send(&self, sql: &str, o: &Opts<'_>, cap: usize, mut progress: impl FnMut(u64, u64, u64)) -> Result<Answer, ChErr> {
        let mut resp = self.request(sql, o).send().await.map_err(|e| ChErr::from_http(&e))?;
        let status = resp.status();
        let header = |k: &str| resp.headers().get(k).and_then(|v| v.to_str().ok()).map(String::from);
        let format = header("X-ClickHouse-Format");
        let summary = header("X-ClickHouse-Summary");
        let written = summary.as_deref().and_then(|s| serde_json::from_str::<Value>(s).ok()).and_then(|v| v.get("written_rows").and_then(num)).unwrap_or(0);
        if !status.is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(server_err(&body));
        }
        let mut a = Answer { written, ..Default::default() };
        // a FORMAT of the person's own: the body as text
        if format.as_deref().is_some_and(|f| f != FORMAT) {
            let f = format.unwrap_or_default();
            let mut set = ResultSet { columns: vec![ColMeta::new(f.clone(), "text")], ..Default::default() };
            let (mut buf, mut lines) = (Vec::new(), 0);
            while let Some(chunk) = resp.chunk().await.map_err(|e| ChErr::from_http(&e))? {
                lines += chunk.iter().filter(|b| **b == b'\n').count();
                buf.extend_from_slice(&chunk);
                if lines > cap {
                    set.truncated = true;
                    break;
                }
            }
            let text = String::from_utf8_lossy(&buf);
            if let Some(e) = trailing_exception(&text).filter(|_| !set.truncated) {
                return Err(server_err(e));
            }
            for l in text.lines().take(cap) {
                set.rows.push(vec![Some(l.to_string())]);
            }
            a.own_format = Some(f);
            a.set = Some(set);
            return Ok(a);
        }
        let mut buf: Vec<u8> = Vec::new();
        let mut set: Option<ResultSet> = None;
        loop {
            // whole lines from what has come so far
            let mut pos = 0;
            while let Some(rel) = buf[pos..].iter().position(|b| *b == b'\n') {
                let line = &buf[pos..pos + rel];
                pos += rel + 1;
                if take_line(line, &mut a, &mut set, cap, &mut progress)? {
                    a.set = set;
                    return Ok(a);
                }
            }
            if pos > 0 {
                buf.drain(..pos);
            }
            match resp.chunk().await.map_err(|e| ChErr::from_http(&e))? {
                Some(chunk) => buf.extend_from_slice(&chunk),
                None => break,
            }
        }
        if !buf.iter().all(u8::is_ascii_whitespace) {
            take_line(&buf, &mut a, &mut set, cap, &mut progress)?;
        }
        a.set = set;
        Ok(a)
    }

    /// A catalog read: rows as text, no progress, nothing capped
    pub(super) async fn rows(&self, sql: &str, params: &[(&str, &str)]) -> Result<TextRows, ChErr> {
        let o = Opts { params, timeout_s: 30, ..Default::default() };
        let a = console::sent(console::with_params(sql, params))
            .run(self.send(sql, &o, usize::MAX, |_, _, _| {}), |a| console::count(a.set.as_ref().map_or(0, |s| s.rows.len()), "row"), ChErr::text)
            .await?;
        Ok(a.set.map(|s| s.rows).unwrap_or_default())
    }

    /// KILL QUERY for a run's query, from a second request, as a Cancel line in the console history; true when
    /// ClickHouse answered
    pub(super) async fn kill(&self, query_id: &str) -> bool {
        // ids are ypacapy's own (fresh_id): letters, digits and dashes only
        if !query_id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return false;
        }
        let sql = format!("kill query where query_id = '{query_id}' sync");
        let o = Opts { timeout_s: 10, ..Default::default() };
        let call = async { matches!(tokio::time::timeout(Duration::from_secs(10), self.send(&sql, &o, 100, |_, _, _| {})).await, Ok(Ok(_))) };
        console::again("Cancel", console::sent(&sql).flag(Flag::Cancel).run_with(call, |l, ok| if *ok { l } else { l.err("No answer") })).await
    }
}

/// The error ClickHouse wrote after the rows it had sent, in a format of the person's own: from the last line that
/// starts "Code: n. DB::Exception:" to the end
fn trailing_exception(text: &str) -> Option<&str> {
    let at = if text.starts_with("Code: ") { Some(0) } else { None };
    let at = text.rfind("\nCode: ").map(|i| i + 1).or(at)?;
    Some(&text[at..]).filter(|e| e.contains("DB::Exception:"))
}

/// One line of the answer; true when the row cap was reached and reading stops
fn take_line(line: &[u8], a: &mut Answer, set: &mut Option<ResultSet>, cap: usize, progress: &mut impl FnMut(u64, u64, u64)) -> Result<bool, ChErr> {
    let text = String::from_utf8_lossy(line);
    let text = text.trim();
    if text.is_empty() {
        return Ok(false);
    }
    let Ok(v) = serde_json::from_str::<Value>(text) else {
        // an error ClickHouse wrote into the middle of the body in its own words
        return Err(server_err(text));
    };
    if let Some(p) = v.get("progress") {
        let (read, total, bytes) = (
            p.get("read_rows").and_then(num).unwrap_or(0),
            p.get("total_rows_to_read").and_then(num).unwrap_or(0),
            p.get("read_bytes").and_then(num).unwrap_or(0),
        );
        a.read = Some(ReadStats { rows: read, bytes });
        progress(read, total, bytes);
    } else if let Some(m) = v.get("meta").and_then(Value::as_array) {
        let columns =
            m.iter().map(|c| ColMeta::new(c.get("name").and_then(Value::as_str).unwrap_or(""), c.get("type").and_then(Value::as_str).unwrap_or(""))).collect();
        *set = Some(ResultSet { columns, ..Default::default() });
    } else if let Some(r) = v.get("row").and_then(Value::as_array) {
        let s = set.get_or_insert_with(ResultSet::default);
        if s.rows.len() >= cap {
            s.truncated = true;
            return Ok(true);
        }
        s.rows.push(r.iter().map(cell).collect());
    } else if let Some(e) = v.get("exception").and_then(Value::as_str) {
        return Err(ChErr::server(code_of(e).unwrap_or(0), e.to_string()));
    }
    // totals, extremes, rows_before_limit_at_least: not shown
    Ok(false)
}

/// "ClickHouse 25.8.33.6"
async fn version(o: &CHOpen) -> Result<String, ChErr> {
    let rows = o.rows("select version()", &[]).await?;
    Ok(format!("ClickHouse {}", rows.first().map(|r| col(r, 0)).unwrap_or_default()))
}

/// Signing in or testing: what to try for the port and the certificate
fn connect_err(e: &ChErr) -> String {
    match e {
        ChErr::Server(ChServer { code: 516, text }) => format!("{} Check the user and password.", bare(text)),
        ChErr::Server(ChServer { text, .. }) => bare(text),
        ChErr::Lost(t) | ChErr::Other(t) => t.clone(),
        ChErr::Stopped(_) => e.text(),
    }
}

impl RestClient for CHOpen {
    const ENGINES: &'static [Engine] = &[Engine::Clickhouse];
    /// The client, signed in with HTTP basic auth, and the server's version: reading it is the sign-in check
    async fn connect(conn: &Conn, secret: Option<String>) -> Result<Self, OpenErr> {
        let tls = conn.tls_mode() != crate::conns::TlsMode::Off;
        let user = trimmed(&conn.user).unwrap_or_else(|| "default".into());
        let http = Http::new(
            conn,
            rest::address(conn, if tls { 8443 } else { Engine::Clickhouse.default_port() }),
            Sign::Basic(user, secret.filter(|p| !p.is_empty())),
        )
        .await
        .map_err(OpenErr::refused)?;
        let mut open = CHOpen { http, database: trimmed(&conn.database).unwrap_or_default(), server: "ClickHouse".into() };
        open.server = version(&open).await.map_err(|e| OpenErr::new(connect_err(&e), matches!(e, ChErr::Lost(_))))?;
        Ok(open)
    }
    fn http(&self) -> &Http<Self> {
        &self.http
    }
    fn served(&self) -> &str {
        &self.server
    }
    const PING: (Method, &'static str) = (Method::GET, "ping");
    /// The version connect read
    async fn tested(&self) -> Result<(String, Option<String>), String> {
        Ok((self.server.clone(), None))
    }
}

/// The databases, as the tree's schemas: the person's first, then system and the information schemas
pub(super) async fn open_info(state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
    let o = state.open::<CHOpen>(conn, "").await?;
    let rows = o.rows("select name from system.databases order by name in ('system', 'INFORMATION_SCHEMA', 'information_schema'), name", &[]).await?;
    let dbs = first_col(rows);
    // the database picked in the query line, else the connection's own, else the user's default
    let cur = match Some(database.trim()).filter(|d| !d.is_empty()).map(String::from).or_else(|| trimmed(&conn.database)) {
        Some(d) => d,
        None => o.rows("select currentDatabase()", &[]).await?.first().map(|r| col(r, 0)).unwrap_or_else(|| "default".into()),
    };
    Ok(OpenInfo { server: o.server.clone(), databases: dbs.clone(), database: cur.clone(), schemas: dbs, default_schema: cur })
}

// ---------- catalog ----------

/// One database of the tree: tables and views with total_rows (the rows in the table's parts), and the
/// person's own SQL functions
pub(super) async fn schema_objects(state: &DbState, conn: &Conn, db: &str) -> Result<SchemaObjects, String> {
    let o = state.open::<CHOpen>(conn, "").await?;
    let rows = o
        .rows("select name, engine, toString(total_rows) from system.tables where database = {db:String} and not is_temporary order by name", &[("db", db)])
        .await?;
    let tables = rows
        .into_iter()
        .map(|r| {
            let kind = match col(&r, 1).as_str() {
                "View" | "LiveView" | "WindowView" => "view",
                "MaterializedView" => "matview",
                "Dictionary" => "dictionary",
                _ => "table",
            };
            TreeTable {
                name: col(&r, 0),
                kind: kind.into(),
                estimate: if kind == "table" { r.get(2).cloned().flatten().and_then(|v| v.parse().ok()) } else { None },
            }
        })
        .collect();
    // origin came in ClickHouse 22.x: before it, no UDFs to list
    let functions = first_col(unless_missing(o.rows("select name from system.functions where origin = 'SQLUserDefined' order by name", &[]).await)?);
    Ok(SchemaObjects { tables, functions, ..Default::default() })
}

pub(super) async fn table_columns(state: &DbState, conn: &Conn, db: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
    let o = state.open::<CHOpen>(conn, "").await?;
    let rows = o
        .rows(
            "select name, type, toString(is_in_primary_key) from system.columns where database = {db:String} and table = {t:String} order by position",
            &[("db", db), ("t", table)],
        )
        .await?;
    Ok(rows.iter().map(|r| ColumnBrief { name: col(r, 0), ty: col(r, 1), primary: truthy(&col(r, 2)), enum_values: None }).collect())
}

/// A sorting or primary key's expressions, as system.tables writes them ("kind, id"): split at the top level only,
/// so a call's own commas stay in it
fn key_exprs(key: &str) -> Vec<String> {
    let (mut out, mut cur, mut depth) = (vec![], String::new(), 0i32);
    for ch in key.chars() {
        match ch {
            '(' | '[' => depth += 1,
            ')' | ']' => depth -= 1,
            ',' if depth == 0 => {
                out.push(cur.trim().to_string());
                cur.clear();
                continue;
            }
            _ => {}
        }
        cur.push(ch);
    }
    if !cur.trim().is_empty() {
        out.push(cur.trim().to_string());
    }
    out
}

/// A table's columns (the primary key from its ORDER BY), its sorting key and data skipping indexes. ClickHouse
/// has no foreign keys.
pub(super) async fn table_info(state: &DbState, conn: &Conn, db: &str, table: &str) -> Result<TableInfo, String> {
    let o = state.open::<CHOpen>(conn, "").await?;
    let p = [("db", db), ("t", table)];
    let cols = o
        .rows(
            "select name, type, default_kind, default_expression, toString(is_in_primary_key) from system.columns \
             where database = {db:String} and table = {t:String} order by position",
            &p,
        )
        .await?;
    let columns = cols
        .iter()
        .map(|r| {
            let ty = col(r, 1);
            let default = match (col(r, 2).as_str(), col(r, 3)) {
                (_, e) if e.is_empty() => None,
                ("DEFAULT", e) => Some(e),
                (k, e) => Some(format!("{k} {e}")),
            };
            TableColumn {
                name: col(r, 0),
                nullable: ty.starts_with("Nullable("),
                ty,
                default,
                primary: truthy(&col(r, 4)),
                references: None,
                mysql: None,
                identity: false,
            }
        })
        .collect();
    let mut indexes = vec![];
    let keys = o.rows("select engine, sorting_key, primary_key from system.tables where database = {db:String} and name = {t:String}", &p).await?;
    if let Some(k) = keys.first() {
        if !col(k, 2).is_empty() {
            indexes.push(TableIndex::new("PRIMARY KEY", key_exprs(&col(k, 2)), col(k, 0), false, true));
        }
        if !col(k, 1).is_empty() && col(k, 1) != col(k, 2) {
            indexes.push(TableIndex::new("ORDER BY", key_exprs(&col(k, 1)), col(k, 0), false, false));
        }
    }
    // system.data_skipping_indices came in ClickHouse 21.x: before it, none to list
    let skips = unless_missing(
        o.rows("select name, expr, type from system.data_skipping_indices where database = {db:String} and table = {t:String} order by name", &p).await,
    )?;
    indexes.extend(skips.iter().map(|r| TableIndex::new(col(r, 0), vec![col(r, 1)], col(r, 2), false, false)));
    Ok(TableInfo { columns, indexes, foreign_keys: vec![], kind: None, no_rollback: false })
}

/// Sizes (T27): bytes_on_disk of the active parts in system.parts, per table (metadata, nothing read). Skipping
/// indexes live inside the parts, so there's no split: indexes and other stay None. A table with no parts takes 0.
pub(super) async fn sizes(state: &DbState, conn: &Conn, db: &str, table: Option<&str>) -> Result<Sizes, String> {
    let o = state.open::<CHOpen>(conn, "").await?;
    let bytes = |r: &[Option<String>], i: usize| col(r, i).parse::<i64>().unwrap_or(0);
    if let Some(t) = table {
        let rows = o
            .rows(
                "select toString(sum(bytes_on_disk)) from system.parts where active and database = {db:String} and table = {t:String}",
                &[("db", db), ("t", t)],
            )
            .await?;
        let data = rows.first().map_or(0, |r| bytes(r, 0));
        return Ok(Sizes { tables: vec![TableSize::new(t, data, None, None)], ..Default::default() }.biggest_first());
    }
    let rows =
        o.rows("select table, toString(sum(bytes_on_disk)) from system.parts where active and database = {db:String} group by table", &[("db", db)]).await?;
    let tables: Vec<TableSize> = rows.iter().map(|r| TableSize::new(col(r, 0), bytes(r, 1), None, None)).collect();
    // the database is its tables: every part belongs to one
    let database = Some(tables.iter().map(|t| t.total).sum());
    Ok(Sizes { tables, database, ..Default::default() }.biggest_first())
}

// ---------- the console's run ----------

/// "Read 182,340,112 rows, 2.2 GB": how much a statement read, for Messages
pub(super) fn read_words(r: ReadStats) -> String {
    format!("Read {} rows, {}", console::thousands(r.rows), size(r.bytes))
}

/// 712 B, 12.4 MB: 1024-based, one decimal from MB up while below 100, as the window's bytes() (lib/cells.ts)
pub(super) fn size(b: u64) -> String {
    const U: [&str; 4] = ["KB", "MB", "GB", "TB"];
    if b < 1024 {
        return format!("{b} B");
    }
    let mut v = b as f64 / 1024.0;
    let mut i = 0;
    while v >= 1024.0 && i < U.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if v >= 100.0 || i == 0 {
        format!("{} {}", v.round(), U[i])
    } else {
        format!("{v:.1} {}", U[i])
    }
}

/// The server's error in ClickHouse's words, with what to try
fn words(e: &ChServer, timeout_s: u64) -> RunError {
    let ChServer { code, text } = e;
    let (title, hint) = match code {
        159 => (
            format!("Stopped at the {timeout_s} s statement timeout"),
            Some("ypacapy sends the timeout as max_execution_time, so ClickHouse stops the query itself. Raise it in this connection's Options, or read less.".into()),
        ),
        241 => (
            "Not enough memory for this query".into(),
            Some("ClickHouse stopped it at this user's memory cap. Narrow the date range, or let the group by spill to disk: end the query with settings max_bytes_before_external_group_by = '4G'.".into()),
        ),
        164 => (title_of(text), Some("This user is read only, so ClickHouse refuses writes and setting changes.".into())),
        _ => (title_of(text), None),
    };
    RunError { title, says: Some(text.clone()), message: bare(text), hint, ..Default::default() }
}

/// What a run gathered; its own part is the rows and bytes the statements read, summed
type Gathered = sql_run::Gathered<Option<ReadStats>>;

/// The console's run: the guard, each statement in turn in one session, the row limit as settings, progress,
/// KILL QUERY on Cancel and the timeout, history.
pub(super) async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let run = SqlRun::new(req, Engine::Clickhouse, &conn, cx)?;
    // the row limit: the `limit` setting on the one query without a limit of its own
    let first = format!("No limit of its own, so ypacapy asked ClickHouse for {} rows (the limit setting).", run.row_limit);
    let (limit, notes) = (run.limit(), run.limit_notes("limit", Some(first)));
    let timeout_s = run.timeout_s;
    let run_on = async |o: &CHOpen, r: &SqlRun<'_>, token, g: &mut Gathered| run_on(o, r, token, g).await;
    let then = |_: &Ran<Failed<ChErr>>, g: &mut Gathered| Finish { limit, read: g.own.take(), ..Default::default() };
    let word = |s: &ChServer, _: &Option<ReadStats>| words(s, timeout_s);
    run.execute(None, Gathered::new(notes), "", run_on, then, word).await
}

/// ClickHouse: over its HTTP interface, so connecting, Test and the heartbeat are the REST engines'. The database is
/// the schema.
pub(in crate::db) struct Clickhouse;

impl EngineDriver for Clickhouse {
    type Open = CHOpen;
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        rest::test::<CHOpen>(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        schema_objects(state, conn, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        table_columns(state, conn, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        table_info(state, conn, schema, table).await
    }
    async fn sizes(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: Option<&str>) -> Result<Sizes, String> {
        sizes(state, conn, schema, table).await
    }
    async fn ddl(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
        ddl::ddl(state, conn, schema, target).await
    }
    /// ClickHouse rewrites whole data parts to change a row, so the grid stays read only: src/lib/caps.ts
    /// `readOnly` words it for the app, which never sends one.
    fn read_only(&self, conn: &Conn) -> String {
        driver::tables_read_only(conn)
    }
    fn lost_hint(&self, _conn: &Conn) -> String {
        "The server stopped answering while the query ran. It may still finish there. A select leaves nothing behind.".into()
    }
}

/// The statements in turn, in one session, each with its own query id: progress to the window, what each read to
/// Messages, KILL QUERY when Cancel or the timeout stops one
async fn run_on(o: &CHOpen, run: &SqlRun<'_>, token: CancellationToken, g: &mut Gathered) -> Ran<Failed<ChErr>> {
    let stmts = run.c.cut_texts(&run.text);
    let session = fresh_id();
    let last = stmts.len().saturating_sub(1);
    // the row limit and the offset of its page, when ypacapy adds it
    let limit = run.limit().map(|l| (l, run.rows.offset()));
    let cap = run.limit().unwrap_or(HARD_CAP);
    // `run:progress`: rows ClickHouse has read, of the rows it expects to read, and bytes
    let progress = |read, total, bytes| ProgressEvent { run_id: &run.run_id, read, total, bytes, percent: None }.emit();
    // ClickHouse stops at max_execution_time itself; the wait here is the backstop when it doesn't answer
    let backstop = if run.timeout_s > 0 { run.timeout_s + 5 } else { 0 };
    for (i, sql) in stmts.iter().enumerate() {
        let query_id = fresh_id();
        // the row limit is the last statement's: the query the person runs
        let opts = Opts {
            database: &run.database,
            query_id: Some(&query_id),
            session: Some(&session),
            limit: if i == last { limit } else { None },
            timeout_s: run.timeout_s,
            params: &[],
        };
        let a = match race(o.send(sql, &opts, cap, &progress), &token, backstop).await {
            Ok(a) => a?,
            Err(stop) => {
                // the request ends when this returns; KILL QUERY stops the query on the server meanwhile
                o.kill(&query_id).await;
                return Ok(Some(stop));
            }
        };
        if let Some(r) = a.read.filter(|r| r.rows > 0) {
            g.notes.push(Note::new(NoteKind::Info, read_words(r)));
            let sum = g.own.get_or_insert_with(ReadStats::default);
            sum.rows += r.rows;
            sum.bytes += r.bytes;
        }
        if let Some(f) = &a.own_format {
            g.notes.push(Note::new(NoteKind::Note, format!("FORMAT {f} is the text's own, so the rows are its lines as ClickHouse wrote them.")));
        }
        g.answer(match a.set {
            Some(set) => sql_run::Answer::Rows(set),
            None => {
                sql_run::Answer::Wrote(a.written, if a.written > 0 { format!("{} written", console::count(a.written as usize, "row")) } else { "Ok.".into() })
            }
        });
    }
    Ok(None)
}

#[cfg(test)]
mod tests;
