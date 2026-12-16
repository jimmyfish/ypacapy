//! What a tab reads on its own (a tree, a page of hits or points, a key, a count, an Info): why it didn't come
//! (PageErr, which the tab shows in its own words), and the one way every such read runs (tab_read).

use std::future::Future;

use super::*;

#[cfg(test)]
#[path = "page_tests.rs"]
mod page_tests;

/// Why something a tab reads (a tree, a page of hits or points, a key, a count, an index's info) didn't come, as the
/// tab shows it
#[derive(Serialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PageErr {
    /// a box of the tab (Elasticsearch: query, sort, _source; Qdrant: filter, payload, order, point, vector)
    /// isn't what the server takes: read here, so nothing was sent. The title, and the whole message under it.
    Box { field: &'static str, title: String, message: String },
    /// the server took the request and refused a box's value (Qdrant: a vector of the wrong size)
    Rejected { field: &'static str, title: String, message: String },
    /// the server didn't answer, or the connection couldn't open
    Lost { message: String },
    /// the server wants an index on a field before it takes what a box asked (Qdrant: order_by on a field without a
    /// range index). The tab offers to make it: a write, behind the guard. The title and the hint, in the engine's
    /// words.
    NeedsIndex { field: String, title: String, hint: String, message: String },
    /// anything else the server said, or a read that can't be asked for
    Server { message: String },
}

/// A read while connecting: lost when the server didn't answer
impl From<PageErr> for OpenErr {
    fn from(e: PageErr) -> OpenErr {
        let lost = matches!(e, PageErr::Lost { .. });
        OpenErr::new(String::from(e), lost)
    }
}

impl PageErr {
    /// A box's text the server wouldn't take: "The filter isn't JSON", and what's wrong with it when there's more
    pub fn bad(field: &'static str, title: impl Into<String>, more: Option<String>) -> PageErr {
        let title = title.into();
        let message = match more {
            Some(m) => format!("{title}: {m}"),
            None => format!("{title}."),
        };
        PageErr::Box { field, title, message }
    }
    pub fn server(message: impl Into<String>) -> PageErr {
        PageErr::Server { message: message.into() }
    }
    pub fn lost(message: impl Into<String>) -> PageErr {
        PageErr::Lost { message: message.into() }
    }
    pub fn message(&self) -> &str {
        match self {
            PageErr::Box { message, .. }
            | PageErr::Rejected { message, .. }
            | PageErr::Lost { message }
            | PageErr::NeedsIndex { message, .. }
            | PageErr::Server { message } => message,
        }
    }
}

/// Where only words go (connecting, the tree), the error is its message
impl From<PageErr> for String {
    fn from(e: PageErr) -> String {
        e.message().to_string()
    }
}

/// A driver's error, as a tab's read words it (MongoDB's, Redis's): its words, and whether the connection is gone
pub(in crate::db) trait DriverErr {
    fn lost(&self) -> bool;
    fn text(&self) -> String;
}

/// A tab's read that failed on the driver: lost when the connection is gone, else the server's
pub(in crate::db) fn page_err<E: DriverErr>(e: E) -> PageErr {
    if e.lost() {
        PageErr::lost(e.text())
    } else {
        PageErr::server(e.text())
    }
}

/// One read a tab makes, in the console history as `what`: the connection (refused when its engine isn't one of
/// `K::ENGINES`), its open `K`, then `read` with both (read_on). A box the read needs is checked before this, so one
/// that's refused is refused before the client opens.
pub(in crate::db) async fn tab_read<K, T, F, Fut>(state: &DbState, id: &str, what: impl Into<String>, read: F) -> Result<T, PageErr>
where
    K: KeptClient,
    F: FnOnce(Arc<K>, Conn) -> Fut,
    Fut: Future<Output = Result<T, PageErr>>,
{
    console::scope(id, Who::App, what, async {
        let conn = conns::find(id).map_err(PageErr::server)?;
        if !K::ENGINES.contains(&conn.engine) {
            let names: Vec<&str> = K::ENGINES.iter().map(|e| e.label()).collect();
            return Err(PageErr::server(format!("This connection isn't {}", names.join(" or "))));
        }
        read_on::<K, _, _, _>(state, &conn, |open| read(open, conn.clone())).await
    })
    .await
}

/// A read on the connection's open `K` (a tab's, or the tree's, whose caller has the connection and the console's
/// label already). One that fails to open is lost to the read: opening is part of connecting. A lost read (or an open
/// nothing answered) drops the connection, once, for the heartbeat to open again.
pub(in crate::db) async fn read_on<K, T, F, Fut>(state: &DbState, conn: &Conn, read: F) -> Result<T, PageErr>
where
    K: Kept,
    F: FnOnce(Arc<K>) -> Fut,
    Fut: Future<Output = Result<T, PageErr>>,
{
    let (got, lost) = match state.open::<K>(conn, "").await {
        Ok(open) => {
            let got = read(open).await;
            let lost = matches!(got, Err(PageErr::Lost { .. }));
            (got, lost)
        }
        // nothing was kept: dropped only when nothing answered, as a run's open is
        Err(e) => (Err(PageErr::lost(e.message)), e.lost),
    };
    if lost {
        state.lose(conn);
    }
    got
}
