//! One statement of the console, on one database: its arguments read in mongosh's terms, the row limit added
//! where none was given, the driver's call.

use mongodb::options::{Hint, IndexOptions, ReturnDocument, UpdateModifications};
use mongodb::Collection;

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

/// Why a statement didn't run: ypacapy wouldn't send it (an argument it can't pass, in mongosh's terms), or the
/// server's error
#[derive(Debug)]
pub(super) enum ExecErr {
    Usage(String),
    Mongo(MError),
}

impl From<String> for ExecErr {
    fn from(e: String) -> Self {
        ExecErr::Usage(e)
    }
}

impl From<MError> for ExecErr {
    fn from(e: MError) -> Self {
        ExecErr::Mongo(e)
    }
}

/// One statement on one collection: where it runs, how it was written, and the run's limits
struct On<'a> {
    db: &'a Database,
    client: &'a Client,
    cmd: &'a Command,
    a: Args<'a>,
    /// the collection's name, and the collection
    name: &'a str,
    coll: Collection<Document>,
    row_limit: usize,
    offset: u64,
    max_time: Duration,
}

impl On<'_> {
    /// Only these may follow the call: Capy doesn't run the rest
    fn chain_only(&self, allowed: &[&str]) -> Result<(), String> {
        match self.cmd.chain.iter().find(|c| !allowed.contains(&c.name.as_str())) {
            Some(c) => Err(format!("Capy doesn't run .{}() after {}()", c.name, self.a.method)),
            None => Ok(()),
        }
    }
    fn unknown(&self) -> ExecErr {
        ExecErr::Usage(format!("Capy doesn't know db.{}.{}()", self.name, self.a.method))
    }
}

/// One statement, on one database. `row_limit` is added to a find or aggregate without a limit of its own;
/// `offset` (the console's Next) skips that many more documents first, only where the row limit was added.
pub(super) async fn exec(db: &Database, client: &Client, cmd: &Command, row_limit: usize, offset: u64, max_time: Duration) -> Result<Out, ExecErr> {
    let a = Args { method: &cmd.call.name, args: &cmd.call.args };
    let Target::Coll(name) = &cmd.target else {
        return exec_db(db, client, cmd, &a).await;
    };
    let on = On { db, client, cmd, a, name, coll: db.collection::<Document>(name), row_limit, offset, max_time };
    match cmd.method {
        Method::Find => find(&on).await,
        Method::Aggregate => aggregate(&on).await,
        Method::Read(r) => read(&on, r).await,
        Method::Write(w) => write(&on, w).await,
        Method::Modify(m) => find_and_modify(&on, m).await,
        Method::Ddl(d) => ddl(&on, d).await,
        Method::BulkWrite => Err(ExecErr::Usage("Capy can't run bulkWrite() yet. Run each write on its own.".into())),
        // the parse reads db's own calls on a collection as Unknown
        Method::Db(_) | Method::Unknown => Err(on.unknown()),
    }
}

/// find(), with its chain: the row limit added when it has none; .count() and .explain() in its place
async fn find(on: &On<'_>) -> Result<Out, ExecErr> {
    let (a, cmd) = (&on.a, on.cmd);
    let mut f = Find { filter: a.doc(0, "the filter")?, projection: a.opt_doc(1, "the projection")?, ..Default::default() };
    on.chain_only(&["sort", "limit", "skip", "project", "projection", "hint", "maxTimeMS", "toArray", "pretty", "count", "explain"])?;
    for c in &cmd.chain {
        let ca = Args { method: &c.name, args: &c.args };
        match c.name.as_str() {
            "sort" => f.sort = Some(ca.need_doc(0, "the sort")?),
            "limit" => f.limit = Some(ca.int(0)?),
            "skip" => f.skip = Some(ca.int(0)?.max(0) as u64),
            "project" | "projection" => f.projection = Some(ca.need_doc(0, "the projection")?),
            "hint" => f.hint = Some(hint_of(c.args.first(), "hint()")?),
            "maxTimeMS" => f.max_time = Some(max_time_ms(c.args.first(), "maxTimeMS()", on.max_time)?),
            // toArray() and pretty() change nothing here; count() and explain() are read below
            _ => {}
        }
    }
    if cmd.chain.iter().any(|c| c.name == "count") {
        let mut count = on.coll.count_documents(f.filter).max_time(f.max_time.unwrap_or(on.max_time));
        if let Some(h) = f.hint {
            count = count.hint(h);
        }
        let n = count.await?;
        return Ok(Out::docs(vec![doc! { "count": n as i64 }], false, vec![format!("{} match", plural_docs(n))]));
    }
    if let Some(c) = cmd.chain.iter().find(|c| c.name == "explain") {
        return explain(on.db, f.command(on.name), c).await;
    }
    let row_limit = on.row_limit;
    let added = f.limit.is_none_or(|l| l == 0) && row_limit > 0;
    if added {
        f.limit = Some(row_limit as i64);
        // a page past the first: the find's own skip, then the pages before this one
        if on.offset > 0 {
            f.skip = Some(f.skip.unwrap_or(0) + on.offset);
        }
    }
    // limit(0) is Mongo's no limit; any limit stays under the hard cap
    let cap = f.limit.filter(|&l| l != 0).map(|l| (l.unsigned_abs() as usize).min(HARD_CAP)).unwrap_or(HARD_CAP);
    let (docs, cut) = collect(f.on(&on.coll, on.max_time).await?, cap).await?;
    let mut msgs = vec![format!("{} returned{}", plural_docs(docs.len() as u64), if cut { ", more were left unread" } else { "" })];
    if added {
        msgs.push(format!("The find had no limit, so Capy tacked on .limit({row_limit})."));
    }
    Ok(Out { limit: added.then_some(row_limit), ..Out::docs(docs, cut, msgs) })
}

/// aggregate(): the row limit added as a last $limit when it has none and doesn't write ($out, $merge)
async fn aggregate(on: &On<'_>) -> Result<Out, ExecErr> {
    let (a, name, row_limit) = (&on.a, on.name, on.row_limit);
    let mut stages: Vec<Document> = match a.args.first() {
        Some(Bson::Array(p)) => match p.iter().map(|s| s.as_document().cloned()).collect::<Option<Vec<_>>>() {
            Some(s) => s,
            None => return Err(ExecErr::Usage("A pipeline holds stages, { $match: … }".into())),
        },
        None => vec![],
        Some(_) => return Err(ExecErr::Usage("aggregate() takes the pipeline, [ { $match: … }, … ]".into())),
    };
    on.chain_only(&["toArray", "pretty", "explain"])?;
    let opts = a.opt_doc(1, "its options").and_then(|o| take_opts(&o, &["allowDiskUse", "maxTimeMS", "comment", "hint"], "aggregate"))?;
    let max_time = max_time_ms(opts.get("maxTimeMS"), "aggregate()'s maxTimeMS", on.max_time)?;
    let hint = opts.get("hint").map(|h| hint_of(Some(h), "aggregate()'s hint")).transpose()?;
    if let Some(c) = on.cmd.chain.iter().find(|c| c.name == "explain") {
        // the options as given: the plan is the one this aggregate would run with
        let mut command = doc! { "aggregate": name, "pipeline": stages.clone(), "cursor": {} };
        command.extend(opts);
        return explain(on.db, command, c).await;
    }
    let pipeline: Vec<Bson> = stages.iter().cloned().map(Bson::Document).collect();
    let writes = shell::writes_out(&pipeline);
    let added = !writes && row_limit > 0 && !stages.iter().any(|s| s.contains_key("$limit"));
    if added {
        if on.offset > 0 {
            stages.push(doc! { "$skip": on.offset as i64 });
        }
        stages.push(doc! { "$limit": row_limit as i64 });
    }
    let mut ag = on.coll.aggregate(stages).max_time(max_time);
    if is_true(&opts, "allowDiskUse") {
        ag = ag.allow_disk_use(true);
    }
    if let Some(c) = opts.get("comment") {
        ag = ag.comment(c.clone());
    }
    if let Some(h) = hint {
        ag = ag.hint(h);
    }
    let (docs, cut) = collect(ag.await?, if added { row_limit } else { HARD_CAP }).await?;
    if writes {
        let target = pipeline.iter().filter_map(Bson::as_document).find_map(|d| d.get("$out").or_else(|| d.get("$merge")).cloned()).map(|t| match t {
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
        });
        return Ok(Out { docs: None, messages: vec![format!("The pipeline wrote to {}", target.unwrap_or_default())], affected: None, limit: None, ddl: true });
    }
    let mut msgs = vec![format!("{} returned{}", plural_docs(docs.len() as u64), if cut { ", more were left unread" } else { "" })];
    if added {
        msgs.push(format!("The pipeline had no $limit, so Capy tacked {{ $limit: {row_limit} }} onto its end."));
    }
    Ok(Out { limit: added.then_some(row_limit), ..Out::docs(docs, cut, msgs) })
}

/// The other reads: findOne, the counts, distinct, getIndexes, stats
async fn read(on: &On<'_>, r: Read) -> Result<Out, ExecErr> {
    let (a, coll, max_time) = (&on.a, &on.coll, on.max_time);
    Ok(match r {
        Read::FindOne => {
            let (filter, projection) = (a.doc(0, "the filter")?, a.opt_doc(1, "the projection")?);
            let mut f = coll.find_one(filter).max_time(max_time);
            if let Some(p) = projection {
                f = f.projection(p);
            }
            let d = f.await?;
            let n = d.is_some() as u64;
            Out::docs(d.into_iter().collect(), false, vec![format!("{} returned", plural_docs(n))])
        }
        Read::CountDocuments => {
            let filter = a.doc(0, "the filter")?;
            let n = coll.count_documents(filter).max_time(max_time).await?;
            Out::docs(vec![doc! { "count": n as i64 }], false, vec![format!("{} match", plural_docs(n))])
        }
        Read::EstimatedDocumentCount => {
            let n = coll.estimated_document_count().max_time(max_time).await?;
            Out::docs(vec![doc! { "count": n as i64 }], false, vec![format!("About {}, from collection metadata", plural_docs(n))])
        }
        Read::Distinct => {
            let (field, filter) = (a.string(0, "the field name")?, a.doc(1, "the filter")?);
            let vals = coll.distinct(&field, filter).max_time(max_time).await?;
            let n = vals.len();
            Out::docs(
                vals.into_iter().map(|v| doc! { field.clone(): v }).collect(),
                false,
                vec![format!("{n} distinct value{}", if n == 1 { "" } else { "s" })],
            )
        }
        Read::GetIndexes => {
            let list: Vec<IndexModel> = coll.list_indexes().await?.try_collect().await?;
            let docs = list.into_iter().map(|m| {
                let mut d = doc! { "key": m.keys };
                if let Some(o) = m.options.and_then(|o| mongodb::bson::to_document(&o).ok()) {
                    d.extend(o);
                }
                d
            });
            let docs: Vec<Document> = docs.collect();
            let n = docs.len();
            Out::docs(docs, false, vec![format!("{n} index{}", if n == 1 { "" } else { "es" })])
        }
        Read::Stats => {
            let r = on.db.run_command(doc! { "collStats": on.name }).await?;
            Out::docs(vec![r], false, vec![])
        }
    })
}

/// The writes: inserts, updates, replaceOne, deletes
async fn write(on: &On<'_>, w: Write) -> Result<Out, ExecErr> {
    let (a, coll, name) = (&on.a, &on.coll, on.name);
    Ok(match w {
        Write::InsertOne => {
            let d = a.need_doc(0, "the document")?;
            let r = coll.insert_one(d).await?;
            Out::write(format!("Inserted 1 document into {name}"), 1, doc! { "acknowledged": true, "insertedId": r.inserted_id })
        }
        Write::InsertMany => {
            let docs = match a.args.first() {
                Some(Bson::Array(v)) => match v.iter().map(|x| x.as_document().cloned()).collect::<Option<Vec<_>>>() {
                    Some(d) => d,
                    None => return Err(ExecErr::Usage("insertMany() takes a list of documents, [ { … }, … ]".into())),
                },
                _ => return Err(ExecErr::Usage("insertMany() takes a list of documents, [ { … }, … ]".into())),
            };
            let r = coll.insert_many(docs).await?;
            let n = r.inserted_ids.len() as u64;
            let ids: Vec<Bson> = (0..r.inserted_ids.len()).filter_map(|i| r.inserted_ids.get(&i).cloned()).collect();
            Out::write(format!("Inserted {} into {name}", plural_docs(n)), n, doc! { "acknowledged": true, "insertedIds": ids })
        }
        Write::UpdateOne | Write::UpdateMany | Write::ReplaceOne => {
            let filter = a.need_doc(0, "the filter")?;
            let opts = a.opt_doc(2, "its options").and_then(|o| take_opts(&o, &["upsert", "arrayFilters"], a.method))?;
            let upsert = is_true(&opts, "upsert");
            let filters: Option<Vec<Document>> = opts.get_array("arrayFilters").ok().map(|v| v.iter().filter_map(|x| x.as_document().cloned()).collect());
            let r = if w == Write::ReplaceOne {
                let repl = a.need_doc(1, "the new document")?;
                coll.replace_one(filter, repl).upsert(upsert).await?
            } else {
                let m = modifications(a, 1)?;
                let mut u = if w == Write::UpdateOne { coll.update_one(filter, m) } else { coll.update_many(filter, m) };
                u = u.upsert(upsert);
                if let Some(f) = filters {
                    u = u.array_filters(f);
                }
                u.await?
            };
            let mut res = doc! { "acknowledged": true, "matchedCount": r.matched_count as i64, "modifiedCount": r.modified_count as i64 };
            let mut msg = format!("Matched {}, changed {} in {name}", r.matched_count, plural_docs(r.modified_count));
            if let Some(id) = r.upserted_id {
                res.insert("upsertedId", id);
                msg += ", inserted 1";
            }
            Out::write(msg, r.modified_count, res)
        }
        Write::DeleteOne | Write::DeleteMany => {
            let filter = a.need_doc(0, "the filter ({} deletes every document)")?;
            let r = if w == Write::DeleteOne { coll.delete_one(filter).await? } else { coll.delete_many(filter).await? };
            Out::write(
                format!("Deleted {} from {name}", plural_docs(r.deleted_count)),
                r.deleted_count,
                doc! { "acknowledged": true, "deletedCount": r.deleted_count as i64 },
            )
        }
    })
}

/// findOneAndUpdate, findOneAndReplace, findOneAndDelete: the document before (or after) it changed
async fn find_and_modify(on: &On<'_>, m: Modify) -> Result<Out, ExecErr> {
    let (a, coll, max_time) = (&on.a, &on.coll, on.max_time);
    let filter = a.need_doc(0, "the filter")?;
    let at = if m == Modify::Delete { 1 } else { 2 };
    let opts = a.opt_doc(at, "its options").and_then(|o| take_opts(&o, &["upsert", "sort", "projection", "returnDocument", "returnNewDocument"], a.method))?;
    let after = opts.get_str("returnDocument").is_ok_and(|v| v == "after") || is_true(&opts, "returnNewDocument");
    let ret = if after { ReturnDocument::After } else { ReturnDocument::Before };
    let (sort, projection) = (opts.get_document("sort").ok().cloned(), opts.get_document("projection").ok().cloned());
    let (got, verb) = match m {
        Modify::Delete => {
            let mut f = coll.find_one_and_delete(filter).max_time(max_time);
            if let Some(s) = sort {
                f = f.sort(s);
            }
            if let Some(p) = projection {
                f = f.projection(p);
            }
            (f.await?, "Deleted")
        }
        Modify::Replace => {
            let repl = a.need_doc(1, "the new document")?;
            let mut f = coll.find_one_and_replace(filter, repl).max_time(max_time).upsert(is_true(&opts, "upsert")).return_document(ret);
            if let Some(s) = sort {
                f = f.sort(s);
            }
            if let Some(p) = projection {
                f = f.projection(p);
            }
            (f.await?, "Replaced")
        }
        Modify::Update => {
            let m = modifications(a, 1)?;
            let mut f = coll.find_one_and_update(filter, m).max_time(max_time).upsert(is_true(&opts, "upsert")).return_document(ret);
            if let Some(s) = sort {
                f = f.sort(s);
            }
            if let Some(p) = projection {
                f = f.projection(p);
            }
            (f.await?, "Updated")
        }
    };
    let n = got.is_some() as u64;
    Ok(Out {
        docs: Some((got.into_iter().collect(), false)),
        messages: vec![format!("{verb} {} in {}", plural_docs(n), on.name)],
        affected: Some(n),
        limit: None,
        ddl: false,
    })
}

/// What changes the tree: drop, createIndex, dropIndex, renameCollection
async fn ddl(on: &On<'_>, d: Ddl) -> Result<Out, ExecErr> {
    let (a, coll, name) = (&on.a, &on.coll, on.name);
    Ok(match d {
        Ddl::Drop => {
            a.none_after(0)?;
            coll.drop().await?;
            Out::ddl(format!("Dropped the collection {name}"), doc! { "ok": 1 })
        }
        Ddl::CreateIndex => {
            let keys = a.need_doc(0, "the keys, { field: 1 }")?;
            let opts: Option<IndexOptions> = match a.opt_doc(1, "its options")? {
                Some(o) => Some(mongodb::bson::from_document(o).map_err(|e| format!("createIndex() options: {e}"))?),
                None => None,
            };
            let r = coll.create_index(IndexModel::builder().keys(keys).options(opts).build()).max_time(on.max_time).await?;
            Out::ddl(format!("Created the index {} on {name}", r.index_name), doc! { "ok": 1, "name": r.index_name })
        }
        Ddl::DropIndex => {
            match a.args.first() {
                Some(Bson::String(s)) => coll.drop_index(s).await?,
                Some(Bson::Document(keys)) => {
                    on.db.run_command(doc! { "dropIndexes": name, "index": keys.clone() }).await?;
                }
                _ => return Err(ExecErr::Usage("dropIndex() takes the index name in quotes, or its keys".into())),
            }
            Out::ddl(format!("Dropped the index from {name}"), doc! { "ok": 1 })
        }
        Ddl::RenameCollection => {
            let to = a.string(0, "the new name")?;
            let drop_target = matches!(a.args.get(1), Some(Bson::Boolean(true)));
            let dbn = on.db.name();
            on.client
                .database("admin")
                .run_command(doc! { "renameCollection": format!("{dbn}.{name}"), "to": format!("{dbn}.{to}"), "dropTarget": drop_target })
                .await?;
            Out::ddl(format!("Renamed {name} to {to}"), doc! { "ok": 1 })
        }
    })
}

async fn exec_db(db: &Database, client: &Client, cmd: &Command, a: &Args<'_>) -> Result<Out, ExecErr> {
    if !cmd.chain.is_empty() {
        return Err(ExecErr::Usage(format!("Capy doesn't run .{}() after db.{}()", cmd.chain[0].name, a.method)));
    }
    let Method::Db(call) = cmd.method else { return Err(ExecErr::Usage(format!("Capy doesn't know db.{}()", a.method))) };
    Ok(match call {
        DbCall::RunCommand | DbCall::AdminCommand => {
            let c = a.need_doc(0, "the command")?;
            let target = if call == DbCall::AdminCommand { client.database("admin") } else { db.clone() };
            let ddl = matches!(MongoGuard::classify(cmd), Class::Write(k) if k.changes_tree());
            let r = target.run_command(c).await?;
            Out { ddl, ..Out::docs(vec![r], false, vec![]) }
        }
        DbCall::GetCollectionNames => {
            let mut names = db.list_collection_names().await?;
            names.sort();
            let n = names.len();
            Out::docs(names.into_iter().map(|x| doc! { "name": x }).collect(), false, vec![format!("{n} collection{}", if n == 1 { "" } else { "s" })])
        }
        DbCall::CreateCollection => {
            let name = a.string(0, "the collection name")?;
            let mut c = doc! { "create": name.clone() };
            if let Some(o) = a.opt_doc(1, "its options")? {
                c.extend(o);
            }
            db.run_command(c).await?;
            Out::ddl(format!("Created the collection {name}"), doc! { "ok": 1 })
        }
        DbCall::DropDatabase => {
            db.drop().await?;
            Out::ddl(format!("Dropped the database {}", db.name()), doc! { "ok": 1 })
        }
        DbCall::Stats => Out::docs(vec![db.run_command(doc! { "dbStats": 1 }).await?], false, vec![]),
        DbCall::GetName => Out::docs(vec![doc! { "name": db.name() }], false, vec![]),
    })
}

/// .explain(): the plan, never the run, unless executionStats or allPlansExecution is asked for by name
async fn explain(db: &Database, command: Document, c: &shell::Call) -> Result<Out, ExecErr> {
    let verbosity = match c.args.first() {
        None => "queryPlanner".to_string(),
        Some(Bson::String(s)) if ["queryPlanner", "executionStats", "allPlansExecution"].contains(&s.as_str()) => s.clone(),
        Some(Bson::Boolean(true)) => "allPlansExecution".into(),
        Some(Bson::Boolean(false)) => "queryPlanner".into(),
        _ => return Err(ExecErr::Usage("explain() takes queryPlanner, executionStats or allPlansExecution".into())),
    };
    let r = db.run_command(doc! { "explain": command, "verbosity": verbosity.clone() }).await?;
    Ok(Out::docs(vec![r], false, vec![format!("The plan ({verbosity})")]))
}
