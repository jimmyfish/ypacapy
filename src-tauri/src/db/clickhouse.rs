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

use serde_json::Value;

use super::rest::{Http, RestClient, Sign};
use super::sql_run::Ran;
use super::*;
use crate::guard::Classified;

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

/// What went wrong: ClickHouse's own words ("Code: 60. DB::Exception: …"), or the transport's
#[derive(Debug)]
pub(super) enum ChErr {
    Server { code: u32, text: String },
    /// the request didn't get an answer: the server is gone
    Lost(String),
    Other(String),
}

impl ChErr {
    pub(super) fn text(&self) -> String {
        match self {
            ChErr::Server { text, .. } | ChErr::Lost(text) | ChErr::Other(text) => text.clone(),
        }
    }
    fn from_http(e: &reqwest::Error) -> ChErr {
        if rest::lost(e) {
            ChErr::Lost(rest::err_text(e))
        } else {
            ChErr::Other(rest::err_text(e))
        }
    }
}

/// ClickHouse's error text as a ChErr; the native port answers HTTP with a pointer to 8123
fn server_err(body: &str) -> ChErr {
    let text = body.trim();
    if text.starts_with("Port ") && text.contains("clickhouse-client") {
        return ChErr::Other(NATIVE_PORT.into());
    }
    let text = serde_json::from_str::<Value>(text).ok().and_then(|v| v.get("exception").and_then(Value::as_str).map(String::from)).unwrap_or_else(|| text.to_string());
    ChErr::Server { code: code_of(&text).unwrap_or(0), text }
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
        self.http.request("POST", &format!("?{}", url.query().unwrap_or_default())).body(sql.to_string())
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
            while let Some(nl) = buf.iter().position(|b| *b == b'\n') {
                let line: Vec<u8> = buf.drain(..=nl).collect();
                if take_line(&line, &mut a, &mut set, cap, &mut progress)? {
                    a.set = set;
                    return Ok(a);
                }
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
    pub(super) async fn rows(&self, sql: &str, params: &[(&str, &str)]) -> Result<Rows, ChErr> {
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

pub(super) type Rows = Vec<Vec<Option<String>>>;

/// A JSON number or a quoted one
fn num(v: &Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))
}

/// One cell as the grid shows it: strings as they are, numbers as ClickHouse wrote them, arrays, maps and
/// tuples as compact JSON
fn cell(v: &Value) -> Option<String> {
    match v {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        v => Some(v.to_string()),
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
        let (read, total, bytes) = (p.get("read_rows").and_then(num).unwrap_or(0), p.get("total_rows_to_read").and_then(num).unwrap_or(0), p.get("read_bytes").and_then(num).unwrap_or(0));
        a.read = Some(ReadStats { rows: read, bytes });
        progress(read, total, bytes);
    } else if let Some(m) = v.get("meta").and_then(Value::as_array) {
        let columns = m.iter().map(|c| ColMeta::new(c.get("name").and_then(Value::as_str).unwrap_or(""), c.get("type").and_then(Value::as_str).unwrap_or(""))).collect();
        *set = Some(ResultSet { columns, ..Default::default() });
    } else if let Some(r) = v.get("row").and_then(Value::as_array) {
        let s = set.get_or_insert_with(ResultSet::default);
        if s.rows.len() >= cap {
            s.truncated = true;
            return Ok(true);
        }
        s.rows.push(r.iter().map(cell).collect());
    } else if let Some(e) = v.get("exception").and_then(Value::as_str) {
        return Err(ChErr::Server { code: code_of(e).unwrap_or(0), text: e.to_string() });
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
        ChErr::Server { code: 516, text } => format!("{} Check the user and password.", bare(text)),
        ChErr::Server { text, .. } => bare(text),
        ChErr::Lost(t) | ChErr::Other(t) => t.clone(),
    }
}

impl RestClient for CHOpen {
    const ENGINES: &'static [Engine] = &[Engine::Clickhouse];
    fn cache(state: &DbState) -> &tokio::sync::Mutex<HashMap<String, Arc<Self>>> {
        &state.clickhouse
    }
    /// The client, signed in with HTTP basic auth, and the server's version: reading it is the sign-in check
    async fn connect(conn: &Conn, secret: Option<String>) -> Result<Self, String> {
        let tls = conn.tls.unwrap_or(crate::conns::TlsMode::Off) != crate::conns::TlsMode::Off;
        let user = rest::trimmed(&conn.user).unwrap_or_else(|| "default".into());
        let http = Http::new(conn, rest::address(conn, if tls { 8443 } else { 8123 }), Sign::Basic(user, secret.filter(|p| !p.is_empty())))?;
        let mut open = CHOpen { http, database: rest::trimmed(&conn.database).unwrap_or_default(), server: "ClickHouse".into() };
        open.server = version(&open).await.map_err(|e| connect_err(&e))?;
        Ok(open)
    }
    fn http(&self) -> &Http<Self> {
        &self.http
    }
    const PING: (&'static str, &'static str) = ("GET", "ping");
    /// The version connect read
    async fn tested(&self) -> Result<(String, Option<String>), String> {
        Ok((self.server.clone(), None))
    }
}

/// The databases, as the tree's schemas: the person's first, then system and the information schemas
pub async fn open_info(state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
    let o = rest::open::<CHOpen>(state, conn).await?;
    let rows = o
        .rows("select name from system.databases order by name in ('system', 'INFORMATION_SCHEMA', 'information_schema'), name", &[])
        .await
        .map_err(|e| e.text())?;
    let dbs: Vec<String> = rows.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect();
    // the database picked in the query line, else the connection's own, else the user's default
    let cur = match Some(database.trim()).filter(|d| !d.is_empty()).map(String::from).or_else(|| rest::trimmed(&conn.database)) {
        Some(d) => d,
        None => o.rows("select currentDatabase()", &[]).await.map_err(|e| e.text())?.first().map(|r| col(r, 0)).unwrap_or_else(|| "default".into()),
    };
    Ok(OpenInfo { server: o.server.clone(), databases: dbs.clone(), database: cur.clone(), schemas: dbs, default_schema: cur })
}

// ---------- catalog ----------

/// One database of the tree: tables and views with total_rows (the rows in the table's parts), and the
/// person's own SQL functions
pub async fn schema_objects(state: &DbState, conn: &Conn, db: &str) -> Result<SchemaObjects, String> {
    let o = rest::open::<CHOpen>(state, conn).await?;
    let rows = o
        .rows("select name, engine, toString(total_rows) from system.tables where database = {db:String} and not is_temporary order by name", &[("db", db)])
        .await
        .map_err(|e| e.text())?;
    let tables = rows
        .into_iter()
        .map(|r| {
            let kind = match col(&r, 1).as_str() {
                "View" | "LiveView" | "WindowView" => "view",
                "MaterializedView" => "matview",
                "Dictionary" => "dictionary",
                _ => "table",
            };
            TreeTable { name: col(&r, 0), kind: kind.into(), estimate: if kind == "table" { r.get(2).cloned().flatten().and_then(|v| v.parse().ok()) } else { None } }
        })
        .collect();
    let functions = o.rows("select name from system.functions where origin = 'SQLUserDefined' order by name", &[]).await.map(|r| r.into_iter().filter_map(|x| x.into_iter().next().flatten()).collect()).unwrap_or_default();
    Ok(SchemaObjects { tables, functions, procedures: None })
}

pub async fn table_columns(state: &DbState, conn: &Conn, db: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
    let o = rest::open::<CHOpen>(state, conn).await?;
    let rows = o
        .rows("select name, type, toString(is_in_primary_key) from system.columns where database = {db:String} and table = {t:String} order by position", &[("db", db), ("t", table)])
        .await
        .map_err(|e| e.text())?;
    Ok(rows.iter().map(|r| ColumnBrief { name: col(r, 0), ty: col(r, 1), primary: truthy(&col(r, 2)) }).collect())
}

/// A table's columns (the primary key from its ORDER BY), its sorting key and data skipping indexes. ClickHouse
/// has no foreign keys.
pub async fn table_info(state: &DbState, conn: &Conn, db: &str, table: &str) -> Result<TableInfo, String> {
    let o = rest::open::<CHOpen>(state, conn).await?;
    let p = [("db", db), ("t", table)];
    let cols = o
        .rows(
            "select name, type, default_kind, default_expression, toString(is_in_primary_key) from system.columns \
             where database = {db:String} and table = {t:String} order by position",
            &p,
        )
        .await
        .map_err(|e| e.text())?;
    let columns = cols
        .iter()
        .map(|r| {
            let ty = col(r, 1);
            let default = match (col(r, 2).as_str(), col(r, 3)) {
                (_, e) if e.is_empty() => None,
                ("DEFAULT", e) => Some(e),
                (k, e) => Some(format!("{k} {e}")),
            };
            TableColumn { name: col(r, 0), nullable: ty.starts_with("Nullable("), ty, default, primary: truthy(&col(r, 4)), references: None, mysql: None }
        })
        .collect();
    let mut indexes = vec![];
    let keys = o.rows("select engine, sorting_key, primary_key from system.tables where database = {db:String} and name = {t:String}", &p).await.map_err(|e| e.text())?;
    if let Some(k) = keys.first() {
        if !col(k, 2).is_empty() {
            indexes.push(TableIndex { name: "PRIMARY KEY".into(), columns: col(k, 2), method: col(k, 0), unique: false, primary: true });
        }
        if !col(k, 1).is_empty() && col(k, 1) != col(k, 2) {
            indexes.push(TableIndex { name: "ORDER BY".into(), columns: col(k, 1), method: col(k, 0), unique: false, primary: false });
        }
    }
    let skips = o.rows("select name, expr, type from system.data_skipping_indices where database = {db:String} and table = {t:String} order by name", &p).await.unwrap_or_default();
    indexes.extend(skips.iter().map(|r| TableIndex { name: col(r, 0), columns: col(r, 1), method: col(r, 2), unique: false, primary: false }));
    Ok(TableInfo { columns, indexes, foreign_keys: vec![] })
}

// ---------- the console's run ----------

/// `run:progress`: rows ClickHouse has read for a run, of the rows it expects to read, and bytes
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress<'a> {
    run_id: &'a str,
    read: u64,
    total: u64,
    bytes: u64,
}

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

/// What the row limit does to a run: the `limit` setting on the one query without a limit of its own
pub(super) fn plan_limit(c: &Classified, add_limit: bool, offset: u64, row_limit: usize) -> (Option<(usize, u64)>, Vec<Note>) {
    let mut notes = vec![];
    if add_limit && c.limitable && row_limit > 0 {
        let text = if offset == 0 {
            format!("No limit of its own, so ypacapy asked ClickHouse for {row_limit} rows (the limit setting).")
        } else {
            format!("Page {}: ypacapy ran it again with offset {offset}, limit {row_limit}.", offset as usize / row_limit + 1)
        };
        notes.push(Note::new(NoteKind::Note, text));
        return (Some((row_limit, offset)), notes);
    }
    if add_limit && c.count == 1 && c.last_is_query && !c.limits.is_empty() {
        notes.push(Note::new(NoteKind::Note, "It has a limit of its own, so ypacapy sent it as written."));
    }
    (None, notes)
}

/// The run's error, in ClickHouse's words. Messages keeps the lines the run gave before it.
pub(super) fn run_error(e: &ChErr, conn: &Conn, ms: u64, before: &[Note], timeout_s: u64) -> RunOutcome {
    match e {
        ChErr::Lost(m) => RunOutcome::Error(RunError {
            title: format!("Lost the connection to {}", conn.name),
            message: m.clone(),
            hint: Some("The server stopped answering while the query ran. It may still finish there. A select leaves nothing behind.".into()),
            ms,
            recover: Some(Recover::Reconnect),
            ..Default::default()
        }),
        ChErr::Other(m) => RunOutcome::Error(RunError { title: "The query did not run".into(), message: m.clone(), ms, ..Default::default() }),
        ChErr::Server { code, text } => {
            let mut messages = before.to_vec();
            messages.push(Note::new(NoteKind::Err, text.clone()));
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
            RunOutcome::Error(RunError { title, says: Some(text.clone()), message: bare(text), hint, ms, messages, ..Default::default() })
        }
    }
}

/// What a run gathered, kept outside its future so a stopped or failed run still has it
struct Gathered {
    col: Collected,
    notes: Vec<Note>,
    /// rows and bytes the statements read, summed
    read: Option<ReadStats>,
}

/// The console's run: the guard, each statement in turn in one session, the row limit as settings, progress,
/// KILL QUERY on Cancel and the timeout, history.
pub async fn run(req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
    let mut run = SqlRun::new(req, Engine::Clickhouse, &conn, state, settings, guard_state, store);
    let stmts = guard::split(&run.text, Engine::Clickhouse);
    if stmts.iter().all(|s| s.trim().is_empty()) {
        return Err("Nothing to run.".into());
    }
    let (limit, notes) = plan_limit(&run.c, run.add_limit, run.offset, run.row_limit);
    if let Some(ask) = run.ask(limit.is_some()).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let (token, running) = run.start();
    let mut g = Gathered { col: Collected::new(), notes, read: None };
    let open = rest::open::<CHOpen>(state, &conn).await;
    let ran = match &open {
        Ok(o) => run_on(o, &run, &stmts, limit, token, &mut g).await,
        Err(e) => Err(ChErr::Other(e.clone())),
    };
    drop(running);
    let timeout_s = run.timeout_s;
    let error = |e: &ChErr, ms: u64, before: &[Note]| match &open {
        Err(m) => RunOutcome::Error(RunError { title: format!("Couldn't connect to {}", conn.name), message: m.clone(), ms, ..Default::default() }),
        Ok(_) => run_error(e, &conn, ms, before, timeout_s),
    };
    let server = open.as_ref().map(|o| o.server.clone()).unwrap_or_else(|_| "ClickHouse".into());
    let f = Finish { notes: g.notes, limit: limit.map(|l| l.0), read: g.read, server, ..Default::default() };
    Ok(run.finish(None, ran, g.col, f, ChErr::text, error).await)
}

/// The statements in turn, in one session, each with its own query id: progress to the window, what each read to
/// Messages, KILL QUERY when Cancel or the timeout stops one
async fn run_on(o: &CHOpen, run: &SqlRun<'_>, stmts: &[String], limit: Option<(usize, u64)>, token: CancellationToken, g: &mut Gathered) -> Ran<ChErr> {
    let session = fresh_id();
    let last = stmts.len().saturating_sub(1);
    let cap = limit.map(|l| l.0).unwrap_or(HARD_CAP);
    let progress = |read, total, bytes| console::emit("run:progress", Progress { run_id: &run.run_id, read, total, bytes });
    // ClickHouse stops at max_execution_time itself; the wait here is the backstop when it doesn't answer
    let backstop = if run.timeout_s > 0 { run.timeout_s + 5 } else { 0 };
    g.col.mark = console::start();
    for (i, sql) in stmts.iter().enumerate() {
        let query_id = fresh_id();
        // the row limit is the last statement's: the query the person runs
        let opts = Opts { database: &run.database, query_id: Some(&query_id), session: Some(&session), limit: if i == last { limit } else { None }, timeout_s: run.timeout_s, params: &[] };
        let a = match race(o.send(sql, &opts, cap, &progress), &token, backstop).await {
            Ok(a) => a?,
            Err(timeout) => {
                // the request ends when this returns; KILL QUERY stops the query on the server meanwhile
                o.kill(&query_id).await;
                return Ok(Some(timeout));
            }
        };
        if let Some(r) = a.read.filter(|r| r.rows > 0) {
            g.notes.push(Note::new(NoteKind::Info, read_words(r)));
            let sum = g.read.get_or_insert_with(ReadStats::default);
            sum.rows += r.rows;
            sum.bytes += r.bytes;
        }
        if let Some(f) = &a.own_format {
            g.notes.push(Note::new(NoteKind::Note, format!("FORMAT {f} is the text's own, so the rows are its lines as ClickHouse wrote them.")));
        }
        match a.set {
            Some(set) => g.col.finish_set(set),
            None => {
                g.notes.push(Note::new(NoteKind::Info, if a.written > 0 { format!("{} written", console::count(a.written as usize, "row")) } else { "Ok.".into() }));
                g.col.finish(run_log::Outcome::Affected(a.written));
            }
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests;
