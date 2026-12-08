//! DynamoDB's grid saves, through edits.rs's save(): the grid's PartiQL statements (each conditioned on what the page
//! read) as one ExecuteTransaction, so they all land or none does. A cancelled transaction names the change that
//! failed it, by its statement's place in the request.

use aws_sdk_dynamodb::operation::execute_transaction::ExecuteTransactionError;
use aws_sdk_dynamodb::types::{ParameterizedStatement, ReturnConsumedCapacity};

use super::super::edits::{save, timed, Applied, EditOutcome, EditRequest};
use super::super::Capacity;
use super::super::sql_run::{self, Failed};
use super::errors::{cancel_index, words, Said};
use super::run::units_text;
use super::*;

/// The most statements one ExecuteTransaction takes
const MAX_CHANGES: usize = 100;

/// The statements as one transaction, in the console history as one entry. Ok: Done, or the change a cancelled
/// transaction blames; Err: the transaction failed as a whole. `used`: the write units it took.
async fn transact(o: &DyOpen, stmts: &[String], used: &StdMutex<Option<f64>>) -> Result<Applied<DErr>, DErr> {
    let items = stmts
        .iter()
        .map(|s| ParameterizedStatement::builder().statement(s).build().map_err(|e| DErr::Other(e.to_string())))
        .collect::<Result<Vec<_>, _>>()?;
    let n = stmts.len();
    let call = o.client.execute_transaction().set_transact_statements(Some(items)).return_consumed_capacity(ReturnConsumedCapacity::Total).send();
    let text = stmts.iter().map(|s| format!("{s};")).collect::<Vec<_>>().join("\n");
    let r = console::sent(text)
        .run_with(call, |l, r| match r {
            Ok(_) => l.result(format!("{n} affected")).flag(Flag::Write),
            Err(e) => l.err(aws_sdk_dynamodb::error::DisplayErrorContext(e).to_string()),
        })
        .await;
    match r {
        Ok(out) => {
            let w: f64 = out.consumed_capacity().iter().map(|c| c.write_capacity_units().or(c.capacity_units()).unwrap_or(0.0)).sum();
            if let Ok(mut u) = used.lock() {
                *u = Some(w);
            }
            Ok(Applied::Done(n as u64))
        }
        Err(e) => {
            if let Some(ExecuteTransactionError::TransactionCanceledException(tc)) = e.as_service_error() {
                let reasons = tc.cancellation_reasons();
                let codes: Vec<Option<String>> = reasons.iter().map(|r| r.code().map(String::from)).collect();
                if let Some(index) = cancel_index(&codes) {
                    let r = &reasons[index];
                    let err = DErr::Server(DyDb::Service { code: r.code().unwrap_or_default().to_string(), message: r.message().unwrap_or_default().to_string() });
                    return Ok(Applied::Failed { index, err });
                }
            }
            Err(from_sdk(e))
        }
    }
}

/// The grid's changes in one transaction: a change whose condition no longer holds (the item changed since the page
/// was read) cancels it all. The statement timeout stops waiting; DynamoDB settles the transaction either way.
pub(in crate::db) async fn apply_edits(mut req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    if req.statements.len() > MAX_CHANGES {
        return Err(format!("Save at most {MAX_CHANGES} changes at a time."));
    }
    let approval = req.approval.take();
    let req = &req;
    let used = StdMutex::new(None::<f64>);
    let used_at = &used;
    let apply = |_database: String, timeout_s: u64| async move {
        let open = cx.db.open::<DyOpen>(conn, "").await.map_err(Failed::Connect)?;
        let out = timed(timeout_s, transact(&open, &req.statements, used_at), || {}).await;
        Ok::<_, Failed<DErr>>(out.map(|a| (a, open.server.clone()))?)
    };
    let region = trimmed(&conn.region);
    let failed = |e: &DErr, _stmt: &str, ms: u64| {
        let said = Said { conn, region: region.as_deref(), table: Some(req.table.as_str()), verb: None, shape: None };
        RunOutcome::Error(sql_run::error_of(e, conn, ms, &[], |e| match e {
            DErr::Server(d) => words(d, &said),
            _ => RunError::default(),
        }))
    };
    let mut out = save(req, approval, conn, cx, apply, failed).await?;
    if let (RunOutcome::Done(d), Some(w)) = (&mut out.outcome, used.lock().ok().and_then(|u| *u)) {
        d.capacity = Some(Capacity { read: 0.0, write: w });
        d.messages.push(Note::new(NoteKind::Note, format!("One transaction, for {} write units.", units_text(w))));
    }
    Ok(out)
}
