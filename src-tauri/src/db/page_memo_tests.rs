//! PageMemo, the paging tokens Cassandra and DynamoDB keep (both had their own copy): up to KEPT_PAGES, the oldest
//! going first; a token kept again stays where it was; and walk_to, which reaches a page whose token wasn't kept by
//! reading pages again, fetching only the ones it has no token for.
//!
//! The token here is the offset of the page it fetches, so a read can tell where it was sent from.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex as StdMutex;

use super::*;

const WORDS: Words = Words { token: "the test's token", things: "rows", from: |n| format!("page {n}'s token"), lost: |n| format!("page {n}'s token") };

/// A query of `total` rows in pages of 10: each read is counted, and where it started recorded
struct Pages {
    total: u64,
    reads: AtomicUsize,
    from: StdMutex<Vec<u64>>,
}

impl Pages {
    fn of(total: u64) -> Self {
        Pages { total, reads: AtomicUsize::new(0), from: StdMutex::new(vec![]) }
    }
    fn reads(&self) -> usize {
        self.reads.load(Ordering::SeqCst)
    }
    /// One page from a token (None: the start): the next page's token, None past the last row
    async fn read(&self, t: Option<u64>) -> Result<(Option<u64>, u64), String> {
        self.reads.fetch_add(1, Ordering::SeqCst);
        let start = t.unwrap_or(0);
        self.from.lock().unwrap().push(start);
        let next = start + 10;
        Ok(((next < self.total).then_some(next), start))
    }
}

async fn walk(memo: &PageMemo<&'static str, u64>, pages: &Pages, offset: u64) -> Result<(Option<u64>, Vec<u64>), String> {
    memo.walk_to(&"q", 10, offset, &WORDS, |m| m, |t| pages.read(t)).await
}

// ---------- keeping ----------

#[test]
fn keeps_up_to_its_cap_and_evicts_the_oldest_first() {
    let memo: PageMemo<&str, u64> = PageMemo::default();
    for at in 0..KEPT_PAGES as u64 {
        memo.keep(&"q", at, at);
    }
    assert_eq!(memo.get(&"q", 0), Some(0), "at the cap, nothing goes");
    memo.keep(&"q", KEPT_PAGES as u64, 1);
    assert_eq!(memo.get(&"q", 0), None, "one past the cap: the first kept goes");
    assert_eq!(memo.get(&"q", 1), Some(1));
    assert_eq!(memo.get(&"q", KEPT_PAGES as u64), Some(1));
    memo.keep(&"q", KEPT_PAGES as u64 + 1, 2);
    assert_eq!(memo.get(&"q", 1), None, "then the next oldest");
    assert_eq!(memo.get(&"q", 2), Some(2));
}

#[test]
fn a_token_kept_again_takes_the_new_value_and_keeps_its_place() {
    let memo: PageMemo<&str, u64> = PageMemo::default();
    memo.keep(&"q", 0, 100);
    for at in 1..KEPT_PAGES as u64 {
        memo.keep(&"q", at, at);
    }
    // kept again: the new token, and no second place in the order
    memo.keep(&"q", 0, 200);
    assert_eq!(memo.get(&"q", 0), Some(200));
    assert_eq!(memo.get(&"q", KEPT_PAGES as u64 - 1), Some(KEPT_PAGES as u64 - 1), "nothing evicted: still 400 kept");
    memo.keep(&"q", KEPT_PAGES as u64, 0);
    assert_eq!(memo.get(&"q", 0), None, "it was still the oldest");
    assert_eq!(memo.get(&"q", 1), Some(1));
}

#[test]
fn places_are_apart() {
    let memo: PageMemo<(String, usize), u64> = PageMemo::default();
    memo.keep(&("select a".into(), 10), 10, 1);
    assert_eq!(memo.get(&("select a".into(), 10), 10), Some(1));
    assert_eq!(memo.get(&("select a".into(), 20), 10), None, "another page size");
    assert_eq!(memo.get(&("select b".into(), 10), 10), None, "another text");
    assert_eq!(memo.get(&("select a".into(), 10), 20), None, "another offset");
}

// ---------- walk_to ----------

#[tokio::test]
async fn the_first_page_and_a_kept_one_read_nothing_first() {
    let (memo, pages) = (PageMemo::default(), Pages::of(1000));
    assert_eq!(walk(&memo, &pages, 0).await.unwrap(), (None, vec![]));
    memo.keep(&"q", 30, 30);
    assert_eq!(walk(&memo, &pages, 30).await.unwrap(), (Some(30), vec![]));
    assert_eq!(pages.reads(), 0);
}

#[tokio::test]
async fn nothing_kept_reads_each_page_before_it_once_and_keeps_their_tokens() {
    let (memo, pages) = (PageMemo::default(), Pages::of(1000));
    let (t, walked) = walk(&memo, &pages, 40).await.unwrap();
    assert_eq!(t, Some(40));
    assert_eq!(walked, [0, 10, 20, 30]);
    assert_eq!(pages.reads(), 4, "pages 1 to 4, each once");
    for at in [10, 20, 30, 40] {
        assert_eq!(memo.get(&"q", at), Some(at), "the token for {at} kept on the way");
    }
    // there now: no read
    assert_eq!(walk(&memo, &pages, 40).await.unwrap(), (Some(40), vec![]));
    assert_eq!(pages.reads(), 4);
}

#[tokio::test]
async fn too_far_to_walk_and_rows_that_changed_are_errors() {
    let (memo, pages) = (PageMemo::default(), Pages::of(1000));
    let page = WALK_PAGES + 2;
    let e = walk(&memo, &pages, (page - 1) * 10).await.unwrap_err();
    assert_eq!(e, format!("ypacapy no longer has the test's token for page {page}. Run the query again from the first page."));
    assert_eq!(pages.reads(), 0, "refused before reading anything");
    // WALK_PAGES before it is still walked
    assert!(walk(&memo, &pages, WALK_PAGES * 10).await.is_ok());
    // the rows ran out on the way
    let (memo, pages) = (PageMemo::default(), Pages::of(25));
    assert_eq!(walk(&memo, &pages, 50).await.unwrap_err(), "There are no more pages: the rows changed since the last one.");
}

#[test]
fn pages_count_from_one() {
    assert_eq!(page_no(10, 0), 1);
    assert_eq!(page_no(10, 10), 2);
    assert_eq!(page_no(25, 100), 5);
}

#[test]
fn a_later_page_names_the_token_it_came_from() {
    assert_eq!(WORDS.later(2, false), "Page 2, from page 1's token.");
    assert_eq!(WORDS.later(4, true), "Page 4: ypacapy no longer had page 3's token, so it read pages 1 to 3 again to reach it.");
}
