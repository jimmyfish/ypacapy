//! The console's run on a REST engine, through the shared runner (step_run): each request as written, in order. The
//! engine says what is its own through Console: its guard's kinds, its error and reply words.

use crate::db::step_run::{self, Fault, Parsed, Shown, Steps};
use super::*;

/// One reply, as the console shows it
pub struct Reply {
    pub set: ResultSet,
    /// after the status in Messages: "8 hits in 3 ms (took)"
    pub line: String,
    /// more lines for Messages: the set's note, what a write did
    pub notes: Vec<String>,
    /// it changed the tree: a create, a drop, settings
    pub ddl: bool,
}

/// A request the server refused, in this engine's words. The run adds the hint that requests before it ran, or
/// that it was a 404, when the engine has none of its own.
pub struct Refused {
    pub title: String,
    pub hint: Option<String>,
    /// the request with the server's suggestion in place, and the word it put in (the button: Use <word> and run)
    pub fix: Option<(String, String)>,
}

/// One of the console's requests, its method read once
pub struct Call {
    pub method: Method,
    pub req: Req,
}

impl Call {
    /// es_req takes only method names, so one that isn't an HTTP method is refused, never sent as another
    pub fn of(req: Req) -> Result<Call, String> {
        let method = Method::from_bytes(req.method.as_bytes()).map_err(|_| format!("{} isn't an HTTP method", req.method))?;
        Ok(Call { method, req })
    }
}

/// What a REST engine brings to the shared console run: what its write guard asks about, and its words
pub trait Console: RestClient {
    /// what stands in for a database and a schema in the context bar: the server has none to pick
    fn stand_in(&self) -> String;
    fn kind(r: &Req) -> Kind;
    /// the run's kinds, each with the requests behind it as the ask shows them
    fn ops(reqs: &[Req]) -> es_req::Ops;
    /// a request's body type: JSON, unless the engine says otherwise (Elasticsearch's _bulk is NDJSON)
    fn body_type(_r: &Req) -> &'static str {
        JSON
    }
    /// sends one of the run's requests, as written
    fn send_req(&self, c: &Call, write: bool) -> impl Future<Output = Result<Resp, reqwest::Error>> + Send {
        self.http().send(c.method.clone(), &c.req.path, c.req.body.as_deref(), Self::body_type(&c.req), write)
    }
    /// the server's error: "400 parsing_exception: unknown query [x]", and its reason
    fn says(r: &Resp) -> Said;
    /// a reply in a few words for the console history: "8 hits", "completed"
    fn short(r: &Resp) -> String;
    /// the examples a parse error gives: Elasticsearch's, unless the engine has its own
    const EXAMPLES: &'static es_req::Examples = &es_req::ES_EXAMPLES;
    /// "Elasticsearch 8.15.1", "Qdrant 1.16.2"
    fn server(&self) -> String;
    /// "Elasticsearch", "OpenSearch", "Qdrant"
    fn product(&self) -> &'static str;
    /// "from orders (Elasticsearch 8.15.1, cluster c)"
    fn from(&self, conn: &Conn) -> String;
    /// what the history row names as the database
    fn history_db(&self) -> String;
    /// the server refused the request: reason is says' reason
    fn refused(&self, src: &str, reason: &str) -> Refused;
    fn reply(r: &Req, resp: &Resp, ms: u64) -> Reply;
    /// how many documents the last request wrote, when the server says
    fn affected(_resp: &Resp) -> Option<u64> {
        None
    }
}

/// A REST engine's part of the shared run: a request a 4xx or 5xx answered is the server's refusal
pub struct RestSteps<C>(PhantomData<C>);

impl<C: Console> Steps for RestSteps<C> {
    type Open = C;
    type Session = ();
    type Item = Call;
    type Reply = Resp;
    type Refusal = Resp;
    const NOUN: &'static str = "request";

    fn parse(sql: &str, conn: &Conn) -> Result<Parsed<Call>, Box<RunError>> {
        let title = "Capy couldn't make sense of the request";
        let reqs = es_req::parse_with(sql, C::EXAMPLES).map_err(|e| {
            let line = sql.lines().nth(e.line).unwrap_or("");
            let says = format!("{} at line {}\n{line}", e.message, e.line + 1);
            Box::new(RunError::unread(conn, title, Some(says), e.message, 0))
        })?;
        let ops = C::ops(&reqs);
        let items = reqs.into_iter().map(Call::of).collect::<Result<Vec<_>, _>>().map_err(|m| Box::new(RunError::unread(conn, title, None, m, 0)))?;
        Ok(Parsed { items, ops, unknown: false })
    }
    async fn open(state: &DbState, conn: &Conn) -> Result<Arc<C>, String> {
        Ok(state.open::<C>(conn, "").await?)
    }
    async fn session(_open: &C) -> Result<(), Fault<Resp>> {
        Ok(())
    }
    async fn send(open: &C, _session: &mut (), c: &Call) -> Result<Resp, Fault<Resp>> {
        match open.send_req(c, Self::wrote(c)).await {
            Ok(resp) if resp.ok() => Ok(resp),
            Ok(resp) => Err(Fault::Refused(resp)),
            Err(e) if lost(&e) => Err(Fault::Lost(err_text(&e))),
            Err(e) => Err(Fault::NoAnswer(err_text(&e))),
        }
    }
    fn wrote(c: &Call) -> bool {
        matches!(C::kind(&c.req), Kind::Write(_))
    }
    async fn refused(open: &C, sql: &str, c: &Call, resp: Resp, ran: Option<String>) -> RunError {
        let said = C::says(&resp);
        let Refused { title, hint, fix } = open.refused(sql, &said.reason);
        let hint = ran.or(hint).or_else(|| (resp.status == 404).then(|| format!("{} answered 404 to {}.", open.product(), c.req.head())));
        let recover = fix.map(|(command, word)| Recover::use_and_run(command, Some(&word)));
        RunError { title, says: Some(said.text.clone()), message: said.text, hint, recover, ..Default::default() }
    }
    fn shown(open: &C, conn: &Conn, c: &Call, resp: &Resp, ms: u64) -> Shown {
        let reply = C::reply(&c.req, resp, ms);
        let mut messages = vec![format!("{}: {}, {}, {}", c.req.head(), resp.line(), reply.line, open.from(conn))];
        messages.extend(reply.notes);
        Shown { set: reply.set, messages, ddl: reply.ddl }
    }
    fn affected(_c: &Call, resp: &Resp) -> Option<u64> {
        C::affected(resp)
    }
    fn server(open: &C) -> String {
        open.server()
    }
    fn history_db(open: &C) -> String {
        open.history_db()
    }
}

/// A console run on a REST engine. The engine's client opens only once the guard let the run through.
pub async fn run<C: Console>(req: RunRequest, conn: &Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    step_run::run::<RestSteps<C>>(req, conn, cx).await
}
