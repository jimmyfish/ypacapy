//! The console's run: the guard, each PartiQL statement in turn with ExecuteStatement, the row limit as DynamoDB's
//! Limit (items read per page) on the one select that takes it, NextTokens kept per text and page, capacity summed,
//! a scan said to be one (with the index that would make it a Query), Cancel and the timeout as stopping the wait.

use aws_sdk_dynamodb::types::{AttributeValue, ConsumedCapacity, ReturnConsumedCapacity};

use super::super::{Capacity, ScanNote};
use super::super::run_log::Outcome;
use super::super::sql_run::{self, Failed, Gathered, Ran};
use super::errors::{words, Said};
use super::partiql::{self, Target, Verb};
use super::*;

/// Pages read again to reach one whose NextToken wasn't kept, at most
const WALK_PAGES: u64 = 50;

/// What a run keeps beside its result sets: the capacity it used, the last scan, whether a page follows, and the
/// statement now running (its table, verb and shape), for its error's words
#[derive(Default, Clone)]
pub(super) struct Own {
    read: f64,
    write: f64,
    /// DynamoDB answered at least one statement, so the capacity is known
    used: bool,
    scan: Option<ScanNote>,
    more: bool,
    region: Option<String>,
    table: Option<String>,
    verb: Option<Verb>,
    shape: Option<Arc<Shape>>,
}

/// One ExecuteStatement's answer (or a page's, with the pages read to reach it in its units)
struct Answer {
    items: Vec<HashMap<String, AttributeValue>>,
    next: Option<String>,
    read: f64,
    write: f64,
}

/// The read and write units of a statement's ConsumedCapacity. ExecuteStatement gives the total only: a read's
/// counts as read units, a write's as write units.
fn units(c: Option<&ConsumedCapacity>, reads: bool) -> (f64, f64) {
    let Some(c) = c else { return (0.0, 0.0) };
    match (c.read_capacity_units(), c.write_capacity_units()) {
        (None, None) if reads => (c.capacity_units().unwrap_or(0.0), 0.0),
        (None, None) => (0.0, c.capacity_units().unwrap_or(0.0)),
        (r, w) => (r.unwrap_or(0.0), w.unwrap_or(0.0)),
    }
}

/// 12.5 as "12.5", 1.0 as "1"
pub(super) fn units_text(v: f64) -> String {
    let s = format!("{v:.2}");
    s.trim_end_matches('0').trim_end_matches('.').to_string()
}

/// One statement: `limit` items read at most, from `token`, consistent when `strong` (reads only)
async fn send(o: &DyOpen, sql: &str, limit: Option<usize>, token: Option<String>, strong: bool, reads: bool) -> Result<Answer, DErr> {
    let mut r = o
        .client
        .execute_statement()
        .statement(sql)
        .return_consumed_capacity(ReturnConsumedCapacity::Total)
        .set_next_token(token)
        .set_limit(limit.map(|l| l.clamp(1, i32::MAX as usize) as i32));
    if reads && strong {
        r = r.consistent_read(true);
    }
    let out = r.send().await.map_err(from_sdk)?;
    let (read, write) = units(out.consumed_capacity(), reads);
    Ok(Answer { items: out.items().to_vec(), next: out.next_token().map(String::from), read, write })
}

/// The paged select's page at `offset`, from the NextToken kept for it; one that wasn't kept is reached by reading
/// the pages before it again. Also: the page's number, and whether it had to walk there.
async fn read_page(o: &DyOpen, sql: &str, size: usize, offset: u64, strong: bool) -> Result<(Answer, u64, bool), DErr> {
    let key = |at: u64| (sql.to_string(), size, at);
    let page_no = offset / size as u64 + 1;
    let mut walked_units = 0.0;
    let (token, walked) = if offset == 0 {
        (None, false)
    } else if let Some(t) = o.page_token(&key(offset)) {
        (Some(t), false)
    } else {
        if page_no - 1 > WALK_PAGES {
            return Err(DErr::Other(format!("ypacapy no longer has DynamoDB's LastEvaluatedKey for page {page_no}. Run the query again from the first page.")));
        }
        // page by page from the start, keeping each token
        let (mut t, mut at) = (None, 0);
        while at < offset {
            let a = send(o, sql, Some(size), t.take(), strong, true).await?;
            walked_units += a.read;
            at += size as u64;
            match a.next {
                Some(n) => {
                    o.keep_page(key(at), n.clone());
                    t = Some(n);
                }
                None => return Err(DErr::Other("There are no more pages: the items changed since the last one.".into())),
            }
        }
        (t, true)
    };
    let mut a = send(o, sql, Some(size), token, strong, true).await?;
    if let Some(n) = &a.next {
        o.keep_page(key(offset + size as u64), n.clone());
    }
    a.read += walked_units;
    Ok((a, page_no, walked))
}

/// The select read with a scan: its target's partition key (the table's, or the index's it names) isn't given with
/// = or IN. The note names what the where filters on besides the keys, and the first index whose partition key the
/// where does give, with the statement on it. None: a Query, or an index the shape doesn't know.
pub(crate) fn scan_of(stmt: &str, t: &Target, s: &Shape) -> Option<ScanNote> {
    let (pk, sk) = match &t.index {
        Some(i) => {
            let ix = s.index(i)?;
            (ix.partition.clone(), ix.sort.clone())
        }
        None => (s.partition.0.clone(), s.sort.as_ref().map(|x| x.0.clone())),
    };
    if t.eq.contains(&pk) {
        return None;
    }
    let filtered = t.filtered.iter().filter(|a| **a != pk && Some(*a) != sk.as_ref()).cloned().collect();
    let index = match &t.index {
        Some(_) => None,
        None => s.indexes.iter().find(|i| t.eq.contains(&i.partition) && i.status.as_deref().is_none_or(|st| st == "Active")),
    };
    Some(ScanNote {
        table: t.table.clone(),
        filtered,
        read_full: false,
        limit: None,
        index: index.map(|i| i.name.clone()),
        command: index.map(|i| partiql::with_index(stmt, &t.table, &i.name)),
    })
}

/// Where a page stands: page 2 from page 1's key, the walk back to it, the end of the table. `page`: its number and
/// whether it was walked to; None: not paged.
fn page_words(page: Option<(u64, bool)>, more: bool, table: &str) -> Option<String> {
    let end = if more { String::new() } else { format!(" DynamoDB sent none back this time: that's the end of {table}.") };
    match page {
        None if more => Some("DynamoDB answers 1 MB of items at a time, and there's more. Run this select on its own to page through it.".into()),
        None | Some((1, _)) => None,
        Some((n, false)) => Some(format!("Page {n}, from page {}'s LastEvaluatedKey.{end}", n - 1)),
        Some((n, true)) => Some(format!("Page {n}: ypacapy no longer had page {}'s LastEvaluatedKey, so it read pages 1 to {} again to reach it.{end}", n - 1, n - 1)),
    }
}

/// The console's run: the guard, each statement in turn, the row limit as the paged select's Limit, NextTokens, the
/// capacity, Cancel and the timeout as stopping the wait, history
pub(in crate::db) async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let strong = req.strong.or(conn.strong_reads).unwrap_or(false);
    let mut run = SqlRun::new(req, Engine::Dynamodb, &conn, cx);
    let stmts = partiql::statements(&run.text);
    // the console's row limit, or a table tab's page: one select reads one page by NextToken
    let paged = sql_run::adds_limit(run.rows.adds(), &run.c, run.row_limit);
    if let Some(ask) = run.ask(paged).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let row_limit = run.row_limit;
    let open = cx.db.open::<DyOpen>(&conn, "");
    let run_on = async |o: &DyOpen, r: &SqlRun<'_>, token, g: &mut Gathered<Own>| run_on(o, r, &stmts, paged, strong, token, g).await;
    let mut kept: Option<Own> = None;
    // a next page only while DynamoDB gave back a NextToken for one
    let then = |_: &Ran<Failed<DErr>>, g: &mut Gathered<Own>| {
        kept = Some(g.own.clone());
        Finish { limit: paged.then_some(row_limit), more: paged.then_some(g.own.more), ..Default::default() }
    };
    let word = |e: &DErr, own: &Own| match e {
        DErr::Server(d) => words(d, &Said { conn: &conn, region: own.region.as_deref(), table: own.table.as_deref(), verb: own.verb, shape: own.shape.as_deref() }),
        _ => RunError::default(),
    };
    let mut out = run.execute(None, Gathered::new(vec![]), open, run_on, then, word).await;
    if let (RunOutcome::Done(d), Some(own)) = (&mut out, kept) {
        if own.used {
            d.capacity = Some(Capacity { read: own.read, write: own.write });
        }
        d.scan = own.scan;
    }
    Ok(out)
}

/// The statements in turn. The paged one (the run's only statement, a select) reads the page at the run's offset;
/// every other select reads what DynamoDB answers in one call (1 MB at most).
async fn run_on(o: &DyOpen, run: &SqlRun<'_>, stmts: &[String], paged: bool, strong: bool, token: CancellationToken, g: &mut Gathered<Own>) -> Ran<Failed<DErr>> {
    g.own.region = Some(o.region.clone());
    g.col.mark = console::start();
    for sql in stmts {
        let target = partiql::target(sql);
        let verb = target.as_ref().map_or(Verb::Other, |t| t.verb);
        let reads = matches!(verb, Verb::Select | Verb::Exists);
        g.own.table = target.as_ref().map(|t| t.table.clone());
        g.own.verb = Some(verb);
        // the table's keys, for the heads, the scan check and the error's words; a role that may not describe it
        // still runs the statement
        let shape = match &target {
            Some(t) if !t.table.is_empty() => match race(o.shape(&t.table), &token, run.timeout_s).await {
                Ok(s) => s.ok(),
                Err(timeout) => return Ok(Some(timeout)),
            },
            _ => None,
        };
        g.own.shape = shape.clone();
        let index = target.as_ref().and_then(|t| t.index.clone());
        let global = match (&index, &shape) {
            (Some(i), Some(s)) => s.index(i).is_some_and(|x| x.global),
            _ => false,
        };
        // a global index can't be read strongly consistent: DynamoDB refuses it
        let strong = strong && !global;
        let t0 = Instant::now();
        let work = async {
            if paged && reads {
                read_page(o, sql, run.row_limit, run.rows.offset(), strong).await.map(|(a, n, w)| (a, Some((n, w))))
            } else {
                send(o, sql, None, None, strong, reads).await.map(|a| (a, None))
            }
        };
        let (a, page) = match race(work, &token, run.timeout_s).await {
            Ok(r) => r?,
            Err(timeout) => return Ok(Some(timeout)),
        };
        let ms = t0.elapsed().as_millis();
        g.own.read += a.read;
        g.own.write += a.write;
        g.own.used = true;
        let more = a.next.is_some();
        let consistent = if strong { "strongly" } else { "eventually" };
        let from = format!("from {} ({}), {consistent} consistent", run.conn.name, o.server);
        if !reads {
            let did = match verb {
                Verb::Insert => "Inserted 1 item",
                Verb::Update => "Updated 1 item",
                Verb::Delete => "Deleted 1 item",
                _ => "Done",
            };
            g.notes.push(Note::new(NoteKind::Note, format!("{did} in {ms} ms, {from}. Consumed {} WCU.", units_text(a.write))));
            g.col.finish(Outcome::Affected(1));
            continue;
        }
        let keys = shape.as_ref().map(|s| s.keys()).unwrap_or_default();
        let mut set = values::to_set(&a.items, &keys, partiql::projection(sql).as_deref());
        set.truncated = more;
        let n = a.items.len();
        let ru = units_text(a.read);
        let table = target.as_ref().map(|t| t.table.as_str()).unwrap_or("the table");
        g.notes.push(Note::new(
            NoteKind::Note,
            match &index {
                Some(i) => format!("{} in {ms} ms, from {} ({}), on the index {i}", console::count(n, "item"), run.conn.name, o.server),
                None => format!("{} in {ms} ms, {from}", console::count(n, "item")),
            },
        ));
        let scan = match (&target, &shape) {
            (Some(t), Some(s)) => Some(scan_of(sql, t, s)),
            _ => None,
        };
        let pages = page_words(page, more, table);
        match scan {
            // a Query
            Some(None) => {
                let s = shape.as_ref().expect("a Query has a shape");
                let mut text = match &index {
                    Some(i) => format!("A Query on {i}. Consumed {ru} RCU.{}", if global { " A global index is always read eventually consistent, whatever the query line says." } else { "" }),
                    None => format!("A Query: {} is the partition key, so DynamoDB read only the items under the one given. Consumed {ru} RCU.", s.partition.0),
                };
                if more && matches!(page, Some((1, _))) {
                    text.push_str(" Next page sends LastEvaluatedKey back and reads on.");
                }
                g.notes.push(Note::new(NoteKind::Note, text));
                g.notes.extend(pages.map(|p| Note::new(NoteKind::Note, p)));
            }
            Some(Some(mut note)) => {
                g.notes.push(Note::new(NoteKind::Info, format!("Count: {n}, ConsumedCapacity: {ru} RCU")));
                let first = match page {
                    Some((1, _)) if more => Some(format!("A scan. The row limit ({}) is how many items DynamoDB reads per page, not how many it returns, so a filtered page can come back short. Next page sends LastEvaluatedKey back and reads on.", run.row_limit)),
                    Some((1, _)) => Some(format!("A scan. DynamoDB read the whole of {table} in this one page.")),
                    Some(_) => None,
                    None => Some(format!("A scan: the where doesn't give {} with =, so DynamoDB read {table} item by item to find these.", shape.as_ref().map(|s| s.partition.0.as_str()).unwrap_or("the partition key"))),
                };
                g.notes.extend(first.or(pages).map(|p| Note::new(NoteKind::Note, p)));
                if let Some(ix) = &note.index {
                    let key = shape.as_ref().and_then(|s| s.index(ix)).map(|i| i.partition.clone()).unwrap_or_default();
                    g.notes.push(Note::new(NoteKind::Note, format!("{ix} has {key} as its key, so a Query on it reads only the items with that {key}.")));
                }
                note.read_full = more;
                note.limit = (paged && page.is_some()).then_some(run.row_limit as u32);
                g.own.scan = Some(note);
            }
            // the shape isn't known: no way to tell a Query from a scan
            None => {
                g.notes.push(Note::new(NoteKind::Note, format!("Consumed {ru} RCU.")));
                g.notes.extend(pages.map(|p| Note::new(NoteKind::Note, p)));
            }
        }
        if set.missing.as_ref().is_some_and(|m| m.iter().flatten().any(|x| *x)) {
            g.notes.push(Note::new(NoteKind::Note, "Not every item carries every attribute: an empty, hatched cell is one the item doesn't have. NULL is a value of its own."));
        }
        if paged && page.is_some() {
            g.own.more = more;
        }
        g.col.finish_set(set);
    }
    Ok(None)
}
