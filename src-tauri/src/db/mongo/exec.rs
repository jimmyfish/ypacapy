//! One statement of the console, on one database: its arguments read in mongosh's terms, the row limit added
//! where none was given, the driver's call.

use mongodb::options::{Hint, IndexOptions, ReturnDocument, UpdateModifications};

use super::find::Find;
use super::shell::{self, Command, DbCall, Ddl, Method, Modify, MongoGuard, Read, Target, Write};
use super::*;
use crate::db::kinds::{Class, OpGuard};

/// What one statement gave back
#[derive(Debug)]
pub(super) struct Out {
    pub(super) docs: Option<(Vec<Document>, bool)>,
    pub(super) messages: Vec<String>,
    pub(super) affected: Option<u64>,
    /// the row limit ypacapy added
    pub(super) limit: Option<usize>,
    /// a collection, index or database was created or dropped: the tree reloads
    pub(super) ddl: bool,
}

impl Out {
    fn docs(docs: Vec<Document>, truncated: bool, messages: Vec<String>) -> Self {
        Out { docs: Some((docs, truncated)), messages, affected: None, limit: None, ddl: false }
    }
    fn write(msg: String, n: u64, result: Document) -> Self {
        Out { docs: Some((vec![result], false)), messages: vec![msg], affected: Some(n), limit: None, ddl: false }
    }
    fn ddl(msg: String, result: Document) -> Self {
        Out { docs: Some((vec![result], false)), messages: vec![msg], affected: None, limit: None, ddl: true }
    }
}

pub(super) fn plural_docs(n: u64) -> String {
    format!("{n} document{}", if n == 1 { "" } else { "s" })
}

/// The arguments of a call, read by position, with errors in mongosh's terms
struct Args<'a> {
    method: &'a str,
    args: &'a [Bson],
}

impl Args<'_> {
    fn doc(&self, i: usize, what: &str) -> Result<Document, String> {
        match self.args.get(i) {
            None | Some(Bson::Null) => Ok(Document::new()),
            Some(Bson::Document(d)) => Ok(d.clone()),
            Some(_) => Err(format!("{}() takes {what} as an object, {{ … }}", self.method)),
        }
    }
    fn opt_doc(&self, i: usize, what: &str) -> Result<Option<Document>, String> {
        match self.args.get(i) {
            None | Some(Bson::Null) => Ok(None),
            _ => self.doc(i, what).map(Some),
        }
    }
    fn need_doc(&self, i: usize, what: &str) -> Result<Document, String> {
        match self.args.get(i) {
            Some(Bson::Document(d)) => Ok(d.clone()),
            _ => Err(format!("{}() needs {what}, {{ … }}", self.method)),
        }
    }
    fn string(&self, i: usize, what: &str) -> Result<String, String> {
        match self.args.get(i) {
            Some(Bson::String(s)) => Ok(s.clone()),
            _ => Err(format!("{}() needs {what} in quotes", self.method)),
        }
    }
    fn int(&self, i: usize) -> Result<i64, String> {
        match self.args.get(i) {
            Some(Bson::Int32(n)) => Ok(*n as i64),
            Some(Bson::Int64(n)) => Ok(*n),
            Some(Bson::Double(n)) if n.fract() == 0.0 => Ok(*n as i64),
            _ => Err(format!("{}() needs a whole number", self.method)),
        }
    }
    /// Argument `i` is options and Capy passes none of them: one given is an error, never dropped quietly
    fn no_opts(&self, i: usize) -> Result<(), String> {
        take_opts(&self.opt_doc(i, "its options")?, &[], self.method)?;
        self.none_after(i + 1)
    }
    fn none_after(&self, n: usize) -> Result<(), String> {
        if self.args.len() > n {
            return Err(format!("{}() takes at most {n} argument{}; Capy doesn't pass the rest", self.method, if n == 1 { "" } else { "s" }));
        }
        Ok(())
    }
}

/// update's second argument: an update document or a pipeline
fn modifications(a: &Args, i: usize) -> Result<UpdateModifications, String> {
    match a.args.get(i) {
        Some(Bson::Document(d)) => Ok(UpdateModifications::Document(d.clone())),
        Some(Bson::Array(p)) => p
            .iter()
            .map(|s| s.as_document().cloned().ok_or_else(|| "An update pipeline holds stages, { … }".to_string()))
            .collect::<Result<Vec<_>, _>>()
            .map(UpdateModifications::Pipeline),
        _ => Err(format!("{}() needs the update, {{ $set: {{ … }} }}", a.method)),
    }
}

/// Options ypacapy passes on (the rest are an error, never dropped quietly)
fn take_opts(opts: &Option<Document>, known: &[&str], method: &str) -> Result<Document, String> {
    let d = opts.clone().unwrap_or_default();
    if let Some(k) = d.keys().find(|k| !known.contains(&k.as_str())) {
        return Err(format!("Capy doesn't pass the option {k} to {method}() yet"));
    }
    Ok(d)
}

/// A hint as mongosh takes it: the index's name, or its keys
fn hint_of(v: Option<&Bson>, what: &str) -> Result<Hint, String> {
    match v {
        Some(Bson::String(s)) => Ok(Hint::Name(s.clone())),
        Some(Bson::Document(d)) => Ok(Hint::Keys(d.clone())),
        _ => Err(format!("{what} takes an index name or its keys")),
    }
}

/// maxTimeMS as asked, kept under the statement timeout (`cap`): the server stops at whichever comes first. None
/// or 0 (no limit, to MongoDB) leaves the statement timeout.
fn max_time_ms(v: Option<&Bson>, what: &str, cap: Duration) -> Result<Duration, String> {
    let ms = match v {
        None => 0,
        Some(Bson::Int32(n)) if *n >= 0 => *n as u64,
        Some(Bson::Int64(n)) if *n >= 0 => *n as u64,
        Some(Bson::Double(n)) if *n >= 0.0 && n.fract() == 0.0 => *n as u64,
        _ => return Err(format!("{what} takes a whole number of milliseconds")),
    };
    Ok(if ms == 0 { cap } else { Duration::from_millis(ms).min(cap) })
}

fn is_true(d: &Document, k: &str) -> bool {
    d.get_bool(k).unwrap_or(false)
}

pub(super) async fn collect(mut cursor: mongodb::Cursor<Document>, cap: usize) -> Result<(Vec<Document>, bool), MError> {
    let mut out = vec![];
    while let Some(d) = cursor.try_next().await? {
        if out.len() >= cap {
            return Ok((out, true));
        }
        out.push(d);
    }
    Ok((out, false))
}

/// A validated call ready to send to the driver
pub(super) enum Plan {
    Find {
        coll: String,
        find: Find,
        cap: usize,
        added: Option<usize>,
        max_time: Duration,
    },
    Count {
        coll: String,
        filter: Document,
        hint: Option<Hint>,
        max_time: Duration,
    },
    Explain {
        command: Document,
        verbosity: String,
    },
    Aggregate {
        coll: String,
        stages: Vec<Document>,
        allow_disk_use: bool,
        comment: Option<Bson>,
        hint: Option<Hint>,
        max_time: Duration,
        cap: usize,
        writes_target: Option<String>,
        added: Option<usize>,
    },
    FindOne {
        coll: String,
        filter: Document,
        projection: Option<Document>,
        max_time: Duration,
    },
    EstimatedCount {
        coll: String,
        max_time: Duration,
    },
    Distinct {
        coll: String,
        field: String,
        filter: Document,
        max_time: Duration,
    },
    GetIndexes {
        coll: String,
    },
    CollStats {
        coll: String,
    },
    InsertOne {
        coll: String,
        doc: Document,
    },
    InsertMany {
        coll: String,
        docs: Vec<Document>,
    },
    Update {
        coll: String,
        many: bool,
        filter: Document,
        mods: UpdateModifications,
        upsert: bool,
        array_filters: Option<Vec<Document>>,
    },
    ReplaceOne {
        coll: String,
        filter: Document,
        repl: Document,
        upsert: bool,
    },
    Delete {
        coll: String,
        many: bool,
        filter: Document,
    },
    FindOneAndDelete {
        coll: String,
        filter: Document,
        sort: Option<Document>,
        projection: Option<Document>,
        max_time: Duration,
    },
    FindOneAndReplace {
        coll: String,
        filter: Document,
        repl: Document,
        upsert: bool,
        ret: ReturnDocument,
        sort: Option<Document>,
        projection: Option<Document>,
        max_time: Duration,
    },
    FindOneAndUpdate {
        coll: String,
        filter: Document,
        mods: UpdateModifications,
        upsert: bool,
        ret: ReturnDocument,
        sort: Option<Document>,
        projection: Option<Document>,
        max_time: Duration,
    },
    DropColl {
        coll: String,
    },
    CreateIndex {
        coll: String,
        keys: Document,
        /// boxed: the driver's options are by far the biggest thing a plan can hold
        opts: Option<Box<IndexOptions>>,
        max_time: Duration,
    },
    DropIndexByName {
        coll: String,
        name: String,
    },
    DropIndexByKeys {
        coll: String,
        keys: Document,
    },
    RenameColl {
        coll: String,
        to: String,
        drop_target: bool,
    },
    RunCommand {
        command: Document,
        admin: bool,
        ddl: bool,
    },
    ListCollections,
    CreateCollection {
        name: String,
        command: Document,
    },
    DropDatabase,
    DbStats,
    GetDbName,
}

fn chain_only(cmd: &Command, method: &str, allowed: &[&str]) -> Result<(), String> {
    match cmd.chain.iter().find(|c| !allowed.contains(&c.name.as_str())) {
        Some(c) => Err(format!("Capy doesn't run .{}() after {method}()", c.name)),
        None => Ok(()),
    }
}

fn explain_verbosity(c: &shell::Call) -> Result<String, String> {
    match c.args.first() {
        None => Ok("queryPlanner".to_string()),
        Some(Bson::String(s)) if ["queryPlanner", "executionStats", "allPlansExecution"].contains(&s.as_str()) => Ok(s.clone()),
        Some(Bson::Boolean(true)) => Ok("allPlansExecution".into()),
        Some(Bson::Boolean(false)) => Ok("queryPlanner".into()),
        _ => Err("explain() takes queryPlanner, executionStats or allPlansExecution".into()),
    }
}

/// Validate a statement synchronously into a `Plan` ready for `exec()`. `row_limit` is added to a find or aggregate
/// without a limit of its own; `offset` (the console's Next) skips that many more documents first, only where the row
/// limit was added.
pub(super) fn plan(cmd: &Command, row_limit: usize, offset: u64, max_time: Duration) -> Result<Plan, String> {
    let a = Args { method: &cmd.call.name, args: &cmd.call.args };
    let Target::Coll(name) = &cmd.target else {
        return plan_db(cmd, &a);
    };
    let coll = name.clone();
    match cmd.method {
        Method::Find => plan_find(cmd, &a, coll, row_limit, offset, max_time),
        Method::Aggregate => plan_aggregate(cmd, &a, coll, row_limit, offset, max_time),
        Method::Read(r) => plan_read(&a, coll, r, max_time),
        Method::Write(w) => plan_write(&a, coll, w),
        Method::Modify(m) => plan_modify(&a, coll, m, max_time),
        Method::Ddl(d) => plan_ddl(&a, coll, d, max_time),
        Method::BulkWrite => Err("Capy can't run bulkWrite() yet. Run each write on its own.".into()),
        // the parse reads db's own calls on a collection as Unknown
        Method::Db(_) | Method::Unknown => Err(format!("Capy doesn't know db.{name}.{}()", a.method)),
    }
}

fn plan_find(cmd: &Command, a: &Args<'_>, coll: String, row_limit: usize, offset: u64, max_time: Duration) -> Result<Plan, String> {
    let mut f = Find { filter: a.doc(0, "the filter")?, projection: a.opt_doc(1, "the projection")?, ..Default::default() };
    chain_only(cmd, a.method, &["sort", "limit", "skip", "project", "projection", "hint", "maxTimeMS", "toArray", "pretty", "count", "explain"])?;
    for c in &cmd.chain {
        let ca = Args { method: &c.name, args: &c.args };
        match c.name.as_str() {
            "sort" => f.sort = Some(ca.need_doc(0, "the sort")?),
            "limit" => f.limit = Some(ca.int(0)?),
            "skip" => f.skip = Some(ca.int(0)?.max(0) as u64),
            "project" | "projection" => f.projection = Some(ca.need_doc(0, "the projection")?),
            "hint" => f.hint = Some(hint_of(c.args.first(), "hint()")?),
            "maxTimeMS" => f.max_time = Some(max_time_ms(c.args.first(), "maxTimeMS()", max_time)?),
            // toArray() and pretty() change nothing here; count() and explain() are read below
            _ => {}
        }
    }
    if cmd.chain.iter().any(|c| c.name == "count") {
        return Ok(Plan::Count { coll, filter: f.filter, hint: f.hint, max_time: f.max_time.unwrap_or(max_time) });
    }
    if let Some(c) = cmd.chain.iter().find(|c| c.name == "explain") {
        return Ok(Plan::Explain { command: f.command(&coll), verbosity: explain_verbosity(c)? });
    }
    let added = f.limit.is_none_or(|l| l == 0) && row_limit > 0;
    if added {
        f.limit = Some(row_limit as i64);
        // a page past the first: the find's own skip, then the pages before this one
        if offset > 0 {
            f.skip = Some(f.skip.unwrap_or(0) + offset);
        }
    }
    // limit(0) is Mongo's no limit; any limit stays under the hard cap
    let cap = f.limit.filter(|&l| l != 0).map(|l| (l.unsigned_abs() as usize).min(HARD_CAP)).unwrap_or(HARD_CAP);
    Ok(Plan::Find { coll, find: f, cap, added: added.then_some(row_limit), max_time })
}

fn plan_aggregate(cmd: &Command, a: &Args<'_>, coll: String, row_limit: usize, offset: u64, max_time: Duration) -> Result<Plan, String> {
    let mut stages: Vec<Document> = match a.args.first() {
        Some(Bson::Array(p)) => match p.iter().map(|s| s.as_document().cloned()).collect::<Option<Vec<_>>>() {
            Some(s) => s,
            None => return Err("A pipeline holds stages, { $match: … }".into()),
        },
        None => vec![],
        Some(_) => return Err("aggregate() takes the pipeline, [ { $match: … }, … ]".into()),
    };
    chain_only(cmd, a.method, &["toArray", "pretty", "explain"])?;
    let opts = a.opt_doc(1, "its options").and_then(|o| take_opts(&o, &["allowDiskUse", "maxTimeMS", "comment", "hint"], "aggregate"))?;
    let max_time = max_time_ms(opts.get("maxTimeMS"), "aggregate()'s maxTimeMS", max_time)?;
    let hint = opts.get("hint").map(|h| hint_of(Some(h), "aggregate()'s hint")).transpose()?;
    if let Some(c) = cmd.chain.iter().find(|c| c.name == "explain") {
        // the options as given: the plan is the one this aggregate would run with
        let mut command = doc! { "aggregate": coll.as_str(), "pipeline": stages, "cursor": {} };
        command.extend(opts);
        return Ok(Plan::Explain { command, verbosity: explain_verbosity(c)? });
    }
    let pipeline: Vec<Bson> = stages.iter().cloned().map(Bson::Document).collect();
    let writes = shell::writes_out(&pipeline);
    let writes_target = writes.then(|| {
        pipeline
            .iter()
            .filter_map(Bson::as_document)
            .find_map(|d| d.get("$out").or_else(|| d.get("$merge")).cloned())
            .map(|t| match t {
                Bson::String(s) => s,
                Bson::Document(d) => d
                    .get("into")
                    .or_else(|| d.get("coll"))
                    .map(|x| match x {
                        Bson::String(s) => s.clone(),
                        other => shell(other),
                    })
                    .unwrap_or_default(),
                other => shell(&other),
            })
            .unwrap_or_default()
    });
    let added = !writes && row_limit > 0 && !stages.iter().any(|s| s.contains_key("$limit"));
    if added {
        if offset > 0 {
            stages.push(doc! { "$skip": offset as i64 });
        }
        stages.push(doc! { "$limit": row_limit as i64 });
    }
    let allow_disk_use = is_true(&opts, "allowDiskUse");
    let comment = opts.get("comment").cloned();
    Ok(Plan::Aggregate {
        coll,
        stages,
        allow_disk_use,
        comment,
        hint,
        max_time,
        cap: if added { row_limit } else { HARD_CAP },
        writes_target,
        added: added.then_some(row_limit),
    })
}

fn plan_read(a: &Args<'_>, coll: String, r: Read, max_time: Duration) -> Result<Plan, String> {
    a.no_opts(match r {
        Read::FindOne | Read::Distinct => 2,
        Read::CountDocuments => 1,
        Read::EstimatedDocumentCount | Read::GetIndexes | Read::Stats => 0,
    })?;
    Ok(match r {
        Read::FindOne => Plan::FindOne { coll, filter: a.doc(0, "the filter")?, projection: a.opt_doc(1, "the projection")?, max_time },
        Read::CountDocuments => Plan::Count { coll, filter: a.doc(0, "the filter")?, hint: None, max_time },
        Read::EstimatedDocumentCount => Plan::EstimatedCount { coll, max_time },
        Read::Distinct => Plan::Distinct { coll, field: a.string(0, "the field name")?, filter: a.doc(1, "the filter")?, max_time },
        Read::GetIndexes => Plan::GetIndexes { coll },
        Read::Stats => Plan::CollStats { coll },
    })
}

fn plan_write(a: &Args<'_>, coll: String, w: Write) -> Result<Plan, String> {
    match w {
        Write::InsertOne | Write::InsertMany | Write::DeleteOne | Write::DeleteMany => a.no_opts(1)?,
        Write::UpdateOne | Write::UpdateMany | Write::ReplaceOne => a.none_after(3)?,
    }
    Ok(match w {
        Write::InsertOne => Plan::InsertOne { coll, doc: a.need_doc(0, "the document")? },
        Write::InsertMany => {
            let docs = match a.args.first() {
                Some(Bson::Array(v)) => match v.iter().map(|x| x.as_document().cloned()).collect::<Option<Vec<_>>>() {
                    Some(d) => d,
                    None => return Err("insertMany() takes a list of documents, [ { … }, … ]".into()),
                },
                _ => return Err("insertMany() takes a list of documents, [ { … }, … ]".into()),
            };
            Plan::InsertMany { coll, docs }
        }
        Write::UpdateOne | Write::UpdateMany | Write::ReplaceOne => {
            let filter = a.need_doc(0, "the filter")?;
            let opts = a.opt_doc(2, "its options").and_then(|o| take_opts(&o, &["upsert", "arrayFilters"], a.method))?;
            let upsert = is_true(&opts, "upsert");
            if w == Write::ReplaceOne {
                Plan::ReplaceOne { coll, filter, repl: a.need_doc(1, "the new document")?, upsert }
            } else {
                let mods = modifications(a, 1)?;
                let array_filters = opts.get_array("arrayFilters").ok().map(|v| v.iter().filter_map(|x| x.as_document().cloned()).collect());
                Plan::Update { coll, many: w == Write::UpdateMany, filter, mods, upsert, array_filters }
            }
        }
        Write::DeleteOne | Write::DeleteMany => {
            Plan::Delete { coll, many: w == Write::DeleteMany, filter: a.need_doc(0, "the filter ({} deletes every document)")? }
        }
    })
}

fn plan_modify(a: &Args<'_>, coll: String, m: Modify, max_time: Duration) -> Result<Plan, String> {
    let filter = a.need_doc(0, "the filter")?;
    let at = if m == Modify::Delete { 1 } else { 2 };
    a.none_after(at + 1)?;
    let opts = a.opt_doc(at, "its options").and_then(|o| take_opts(&o, &["upsert", "sort", "projection", "returnDocument", "returnNewDocument"], a.method))?;
    let after = opts.get_str("returnDocument").is_ok_and(|v| v == "after") || is_true(&opts, "returnNewDocument");
    let ret = if after { ReturnDocument::After } else { ReturnDocument::Before };
    let upsert = is_true(&opts, "upsert");
    let (sort, projection) = (opts.get_document("sort").ok().cloned(), opts.get_document("projection").ok().cloned());
    Ok(match m {
        Modify::Delete => Plan::FindOneAndDelete { coll, filter, sort, projection, max_time },
        Modify::Replace => Plan::FindOneAndReplace { coll, filter, repl: a.need_doc(1, "the new document")?, upsert, ret, sort, projection, max_time },
        Modify::Update => Plan::FindOneAndUpdate { coll, filter, mods: modifications(a, 1)?, upsert, ret, sort, projection, max_time },
    })
}

fn plan_ddl(a: &Args<'_>, coll: String, d: Ddl, max_time: Duration) -> Result<Plan, String> {
    Ok(match d {
        Ddl::Drop => {
            a.none_after(0)?;
            Plan::DropColl { coll }
        }
        Ddl::CreateIndex => {
            let keys = a.need_doc(0, "the keys, { field: 1 }")?;
            let opts: Option<IndexOptions> = match a.opt_doc(1, "its options")? {
                Some(o) => Some(mongodb::bson::from_document(o).map_err(|e| format!("createIndex() options: {e}"))?),
                None => None,
            };
            Plan::CreateIndex { coll, keys, opts: opts.map(Box::new), max_time }
        }
        Ddl::DropIndex => match a.args.first() {
            Some(Bson::String(s)) => Plan::DropIndexByName { coll, name: s.clone() },
            Some(Bson::Document(keys)) => Plan::DropIndexByKeys { coll, keys: keys.clone() },
            _ => return Err("dropIndex() takes the index name in quotes, or its keys".into()),
        },
        Ddl::RenameCollection => Plan::RenameColl { coll, to: a.string(0, "the new name")?, drop_target: matches!(a.args.get(1), Some(Bson::Boolean(true))) },
    })
}

fn plan_db(cmd: &Command, a: &Args<'_>) -> Result<Plan, String> {
    if !cmd.chain.is_empty() {
        return Err(format!("Capy doesn't run .{}() after db.{}()", cmd.chain[0].name, a.method));
    }
    let Method::Db(call) = cmd.method else { return Err(format!("Capy doesn't know db.{}()", a.method)) };
    Ok(match call {
        DbCall::RunCommand | DbCall::AdminCommand => Plan::RunCommand {
            command: a.need_doc(0, "the command")?,
            admin: call == DbCall::AdminCommand,
            ddl: matches!(MongoGuard::classify(cmd), Class::Write(k) if k.changes_tree()),
        },
        DbCall::GetCollectionNames => Plan::ListCollections,
        DbCall::CreateCollection => {
            let name = a.string(0, "the collection name")?;
            let mut command = doc! { "create": name.as_str() };
            if let Some(o) = a.opt_doc(1, "its options")? {
                command.extend(o);
            }
            Plan::CreateCollection { name, command }
        }
        DbCall::DropDatabase => Plan::DropDatabase,
        DbCall::Stats => Plan::DbStats,
        DbCall::GetName => Plan::GetDbName,
    })
}

/// Run a validated `Plan` against the driver.
pub(super) async fn exec(db: &Database, client: &Client, plan: Plan) -> Result<Out, MError> {
    Ok(match plan {
        Plan::Find { coll, find, cap, added, max_time } => {
            let c = db.collection::<Document>(&coll);
            let (docs, cut) = collect(find.on(&c, max_time).await?, cap).await?;
            let mut msgs = vec![format!("{} returned{}", plural_docs(docs.len() as u64), if cut { ", more were left unread" } else { "" })];
            if let Some(limit) = added {
                msgs.push(format!("The find had no limit, so Capy tacked on .limit({limit})."));
            }
            Out { limit: added, ..Out::docs(docs, cut, msgs) }
        }
        Plan::Count { coll, filter, hint, max_time } => {
            let c = db.collection::<Document>(&coll);
            let mut count = c.count_documents(filter).max_time(max_time);
            if let Some(h) = hint {
                count = count.hint(h);
            }
            let n = count.await?;
            Out::docs(vec![doc! { "count": n as i64 }], false, vec![format!("{} match", plural_docs(n))])
        }
        Plan::Explain { command, verbosity } => {
            let r = db.run_command(doc! { "explain": command, "verbosity": verbosity.as_str() }).await?;
            Out::docs(vec![r], false, vec![format!("The plan ({verbosity})")])
        }
        Plan::Aggregate { coll, stages, allow_disk_use, comment, hint, max_time, cap, writes_target, added } => {
            let c = db.collection::<Document>(&coll);
            let mut ag = c.aggregate(stages).max_time(max_time);
            if allow_disk_use {
                ag = ag.allow_disk_use(true);
            }
            if let Some(cm) = comment {
                ag = ag.comment(cm);
            }
            if let Some(h) = hint {
                ag = ag.hint(h);
            }
            let (docs, cut) = collect(ag.await?, cap).await?;
            if let Some(target) = writes_target {
                return Ok(Out { docs: None, messages: vec![format!("The pipeline wrote to {target}")], affected: None, limit: None, ddl: true });
            }
            let mut msgs = vec![format!("{} returned{}", plural_docs(docs.len() as u64), if cut { ", more were left unread" } else { "" })];
            if let Some(limit) = added {
                msgs.push(format!("The pipeline had no $limit, so Capy tacked {{ $limit: {limit} }} onto its end."));
            }
            Out { limit: added, ..Out::docs(docs, cut, msgs) }
        }
        Plan::FindOne { coll, filter, projection, max_time } => {
            let c = db.collection::<Document>(&coll);
            let mut f = c.find_one(filter).max_time(max_time);
            if let Some(p) = projection {
                f = f.projection(p);
            }
            let d = f.await?;
            let n = d.is_some() as u64;
            Out::docs(d.into_iter().collect(), false, vec![format!("{} returned", plural_docs(n))])
        }
        Plan::EstimatedCount { coll, max_time } => {
            let n = db.collection::<Document>(&coll).estimated_document_count().max_time(max_time).await?;
            Out::docs(vec![doc! { "count": n as i64 }], false, vec![format!("About {}, from collection metadata", plural_docs(n))])
        }
        Plan::Distinct { coll, field, filter, max_time } => {
            let vals = db.collection::<Document>(&coll).distinct(&field, filter).max_time(max_time).await?;
            let n = vals.len();
            Out::docs(
                vals.into_iter().map(|v| doc! { field.clone(): v }).collect(),
                false,
                vec![format!("{n} distinct value{}", if n == 1 { "" } else { "s" })],
            )
        }
        Plan::GetIndexes { coll } => {
            let list: Vec<IndexModel> = db.collection::<Document>(&coll).list_indexes().await?.try_collect().await?;
            let docs: Vec<Document> = list
                .into_iter()
                .map(|m| {
                    let mut d = doc! { "key": m.keys };
                    if let Some(o) = m.options.and_then(|o| mongodb::bson::to_document(&o).ok()) {
                        d.extend(o);
                    }
                    d
                })
                .collect();
            let n = docs.len();
            Out::docs(docs, false, vec![format!("{n} index{}", if n == 1 { "" } else { "es" })])
        }
        Plan::CollStats { coll } => Out::docs(vec![db.run_command(doc! { "collStats": coll }).await?], false, vec![]),
        Plan::InsertOne { coll, doc } => {
            let r = db.collection::<Document>(&coll).insert_one(doc).await?;
            Out::write(format!("Inserted 1 document into {coll}"), 1, doc! { "acknowledged": true, "insertedId": r.inserted_id })
        }
        Plan::InsertMany { coll, docs } => {
            let r = db.collection::<Document>(&coll).insert_many(docs).await?;
            let n = r.inserted_ids.len() as u64;
            let ids: Vec<Bson> = (0..r.inserted_ids.len()).filter_map(|i| r.inserted_ids.get(&i).cloned()).collect();
            Out::write(format!("Inserted {} into {coll}", plural_docs(n)), n, doc! { "acknowledged": true, "insertedIds": ids })
        }
        Plan::Update { coll, many, filter, mods, upsert, array_filters } => {
            let c = db.collection::<Document>(&coll);
            let mut u = if many { c.update_many(filter, mods) } else { c.update_one(filter, mods) }.upsert(upsert);
            if let Some(f) = array_filters {
                u = u.array_filters(f);
            }
            let r = u.await?;
            let mut res = doc! { "acknowledged": true, "matchedCount": r.matched_count as i64, "modifiedCount": r.modified_count as i64 };
            let mut msg = format!("Matched {}, changed {} in {coll}", r.matched_count, plural_docs(r.modified_count));
            if let Some(id) = r.upserted_id {
                res.insert("upsertedId", id);
                msg += ", inserted 1";
            }
            Out::write(msg, r.modified_count, res)
        }
        Plan::ReplaceOne { coll, filter, repl, upsert } => {
            let r = db.collection::<Document>(&coll).replace_one(filter, repl).upsert(upsert).await?;
            let mut res = doc! { "acknowledged": true, "matchedCount": r.matched_count as i64, "modifiedCount": r.modified_count as i64 };
            let mut msg = format!("Matched {}, changed {} in {coll}", r.matched_count, plural_docs(r.modified_count));
            if let Some(id) = r.upserted_id {
                res.insert("upsertedId", id);
                msg += ", inserted 1";
            }
            Out::write(msg, r.modified_count, res)
        }
        Plan::Delete { coll, many, filter } => {
            let c = db.collection::<Document>(&coll);
            let r = if many { c.delete_many(filter).await? } else { c.delete_one(filter).await? };
            Out::write(
                format!("Deleted {} from {coll}", plural_docs(r.deleted_count)),
                r.deleted_count,
                doc! { "acknowledged": true, "deletedCount": r.deleted_count as i64 },
            )
        }
        Plan::FindOneAndDelete { coll, filter, sort, projection, max_time } => {
            let c = db.collection::<Document>(&coll);
            let mut f = c.find_one_and_delete(filter).max_time(max_time);
            if let Some(s) = sort {
                f = f.sort(s);
            }
            if let Some(p) = projection {
                f = f.projection(p);
            }
            let got = f.await?;
            let n = got.is_some() as u64;
            Out {
                docs: Some((got.into_iter().collect(), false)),
                messages: vec![format!("Deleted {} in {coll}", plural_docs(n))],
                affected: Some(n),
                limit: None,
                ddl: false,
            }
        }
        Plan::FindOneAndReplace { coll, filter, repl, upsert, ret, sort, projection, max_time } => {
            let c = db.collection::<Document>(&coll);
            let mut f = c.find_one_and_replace(filter, repl).max_time(max_time).upsert(upsert).return_document(ret);
            if let Some(s) = sort {
                f = f.sort(s);
            }
            if let Some(p) = projection {
                f = f.projection(p);
            }
            let got = f.await?;
            let n = got.is_some() as u64;
            Out {
                docs: Some((got.into_iter().collect(), false)),
                messages: vec![format!("Replaced {} in {coll}", plural_docs(n))],
                affected: Some(n),
                limit: None,
                ddl: false,
            }
        }
        Plan::FindOneAndUpdate { coll, filter, mods, upsert, ret, sort, projection, max_time } => {
            let c = db.collection::<Document>(&coll);
            let mut f = c.find_one_and_update(filter, mods).max_time(max_time).upsert(upsert).return_document(ret);
            if let Some(s) = sort {
                f = f.sort(s);
            }
            if let Some(p) = projection {
                f = f.projection(p);
            }
            let got = f.await?;
            let n = got.is_some() as u64;
            Out {
                docs: Some((got.into_iter().collect(), false)),
                messages: vec![format!("Updated {} in {coll}", plural_docs(n))],
                affected: Some(n),
                limit: None,
                ddl: false,
            }
        }
        Plan::DropColl { coll } => {
            db.collection::<Document>(&coll).drop().await?;
            Out::ddl(format!("Dropped the collection {coll}"), doc! { "ok": 1 })
        }
        Plan::CreateIndex { coll, keys, opts, max_time } => {
            let r =
                db.collection::<Document>(&coll).create_index(IndexModel::builder().keys(keys).options(opts.map(|o| *o)).build()).max_time(max_time).await?;
            Out::ddl(format!("Created the index {} on {coll}", r.index_name), doc! { "ok": 1, "name": r.index_name })
        }
        Plan::DropIndexByName { coll, name } => {
            db.collection::<Document>(&coll).drop_index(name).await?;
            Out::ddl(format!("Dropped the index from {coll}"), doc! { "ok": 1 })
        }
        Plan::DropIndexByKeys { coll, keys } => {
            db.run_command(doc! { "dropIndexes": coll.as_str(), "index": keys }).await?;
            Out::ddl(format!("Dropped the index from {coll}"), doc! { "ok": 1 })
        }
        Plan::RenameColl { coll, to, drop_target } => {
            let dbn = db.name();
            client
                .database("admin")
                .run_command(doc! { "renameCollection": format!("{dbn}.{coll}"), "to": format!("{dbn}.{to}"), "dropTarget": drop_target })
                .await?;
            Out::ddl(format!("Renamed {coll} to {to}"), doc! { "ok": 1 })
        }
        Plan::RunCommand { command, admin, ddl } => {
            let target = if admin { client.database("admin") } else { db.clone() };
            let r = target.run_command(command).await?;
            Out { ddl, ..Out::docs(vec![r], false, vec![]) }
        }
        Plan::ListCollections => {
            let mut names = db.list_collection_names().await?;
            names.sort();
            let n = names.len();
            Out::docs(names.into_iter().map(|x| doc! { "name": x }).collect(), false, vec![format!("{n} collection{}", if n == 1 { "" } else { "s" })])
        }
        Plan::CreateCollection { name, command } => {
            db.run_command(command).await?;
            Out::ddl(format!("Created the collection {name}"), doc! { "ok": 1 })
        }
        Plan::DropDatabase => {
            db.drop().await?;
            Out::ddl(format!("Dropped the database {}", db.name()), doc! { "ok": 1 })
        }
        Plan::DbStats => Out::docs(vec![db.run_command(doc! { "dbStats": 1 }).await?], false, vec![]),
        Plan::GetDbName => Out::docs(vec![doc! { "name": db.name() }], false, vec![]),
    })
}
