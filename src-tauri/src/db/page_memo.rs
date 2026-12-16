//! The paging tokens a connection kept, for engines that page by a token the server gives back (Cassandra's paging
//! state, DynamoDB's NextToken) rather than by offset. A token is kept by its query's place (the text, the page size,
//! what else the engine keys it on) and the offset of the page it fetches. A page whose token wasn't kept (the app
//! restarted, or it was evicted) is reached by reading the pages before it again, one page at a time.

use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::hash::Hash;
use std::sync::Mutex;

/// Tokens kept per connection; past this the oldest go
const KEPT_PAGES: usize = 400;

/// Pages read again to reach one whose token wasn't kept, at most
const WALK_PAGES: u64 = 50;

/// The page at `offset` with pages of `size`, counted from 1
pub(super) fn page_no(size: usize, offset: u64) -> u64 {
    offset / size as u64 + 1
}

/// How an engine names what the walk back needs, for its errors ("Cassandra's paging state" and "rows"), and the token
/// a later page came from, for its note (`later`): `from(n)` names page n's token ("page 2's LastEvaluatedKey"),
/// `lost(n)` the same when it wasn't kept and the walk went back for it ("its paging state")
pub(super) struct Words {
    pub token: &'static str,
    pub things: &'static str,
    pub from: fn(u64) -> String,
    pub lost: fn(u64) -> String,
}

impl Words {
    /// A later page's note: "Page 3, from page 2's LastEvaluatedKey.", or when it was `walked` to, "Page 3: ypacapy no
    /// longer had …, so it read pages 1 to 2 again to reach it." Page `n` counts from 1, and is never the first.
    pub fn later(&self, n: u64, walked: bool) -> String {
        let before = n - 1;
        if walked {
            format!("Page {n}: ypacapy no longer had {}, so it read pages 1 to {before} again to reach it.", (self.lost)(before))
        } else {
            format!("Page {n}, from {}.", (self.from)(before))
        }
    }
}

/// The tokens a connection kept, by place and offset; past KEPT_PAGES the first kept go
pub(super) struct PageMemo<K, T> {
    kept: Mutex<Memo<K, T>>,
}

struct Memo<K, T> {
    tokens: HashMap<(K, u64), T>,
    order: VecDeque<(K, u64)>,
}

impl<K, T> Default for PageMemo<K, T> {
    fn default() -> Self {
        PageMemo { kept: Mutex::new(Memo { tokens: HashMap::new(), order: VecDeque::new() }) }
    }
}

impl<K: Eq + Hash + Clone, T: Clone> PageMemo<K, T> {
    /// The token kept for the page at `offset` of the query at `place`
    pub fn get(&self, place: &K, offset: u64) -> Option<T> {
        self.kept.lock().ok()?.tokens.get(&(place.clone(), offset)).cloned()
    }

    /// Keeps the token that fetches the page at `offset`
    pub fn keep(&self, place: &K, offset: u64, token: T) {
        let Ok(mut m) = self.kept.lock() else { return };
        let key = (place.clone(), offset);
        if m.tokens.insert(key.clone(), token).is_none() {
            m.order.push_back(key);
        }
        while m.order.len() > KEPT_PAGES {
            if let Some(old) = m.order.pop_front() {
                m.tokens.remove(&old);
            }
        }
    }

    /// Forgets every token, as an app restart does
    #[cfg(test)]
    pub fn clear(&self) {
        if let Ok(mut m) = self.kept.lock() {
            m.tokens.clear();
            m.order.clear();
        }
    }

    /// Where the page at `offset` starts: None for the first page, else the token kept for it, else one reached by
    /// reading the pages before it again (WALK_PAGES at most), keeping each token on the way. `read` reads one page
    /// from a token (None: the start) and gives the token of the page after it (None when there is none) and what
    /// the engine wants to know of the page. Also: those, one per page walked, none when it didn't walk. `fail`
    /// makes the engine's error of the words.
    pub async fn walk_to<A, E, F>(
        &self,
        place: &K,
        size: usize,
        offset: u64,
        words: &Words,
        fail: impl Fn(String) -> E,
        read: impl Fn(Option<T>) -> F,
    ) -> Result<(Option<T>, Vec<A>), E>
    where
        F: Future<Output = Result<(Option<T>, A), E>>,
    {
        if offset == 0 {
            return Ok((None, vec![]));
        }
        if let Some(t) = self.get(place, offset) {
            return Ok((Some(t), vec![]));
        }
        let page_no = page_no(size, offset);
        if page_no - 1 > WALK_PAGES {
            return Err(fail(format!("ypacapy no longer has {} for page {page_no}. Run the query again from the first page.", words.token)));
        }
        // page by page from the start, keeping each token
        let (mut t, mut at, mut walked) = (None, 0, vec![]);
        while at < offset {
            let (next, seen) = read(t.take()).await?;
            walked.push(seen);
            at += size as u64;
            match next {
                Some(next) => {
                    self.keep(place, at, next.clone());
                    t = Some(next);
                }
                None => return Err(fail(format!("There are no more pages: the {} changed since the last one.", words.things))),
            }
        }
        Ok((t, walked))
    }
}

#[cfg(test)]
#[path = "page_memo_tests.rs"]
mod page_memo_tests;
