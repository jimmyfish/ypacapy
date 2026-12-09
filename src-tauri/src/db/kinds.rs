//! The kinds of write of the engines whose guard reads a list of items rather than SQL statements: Redis's
//! commands, Elasticsearch's and Qdrant's requests, MongoDB's calls. Each engine's kinds are an enum with one row per
//! kind (its name, whether it deletes or overwrites, whether the tree is stale after it); the engine's guard Vocab,
//! and what the shared run (step_run) asks about, come from those rows, the way SQL's come from guard::NAMES.

use crate::guard::Target;
#[cfg(test)]
use crate::guard::Vocab;

/// What one item (a command, a request, a call) is, for the guard
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Class<K> {
    Read,
    Write(K),
    /// not on any list: nobody can say whether it writes, so it's asked about as unreadable
    Unknown,
    /// never sent; the reason
    Refused(&'static str),
}

/// One kind's row: what the ask shows and a connection's What to protect stores, whether it deletes or overwrites
/// (the ask says it cannot be undone), whether the tree is stale after it
#[derive(Debug, Clone, Copy)]
pub(crate) struct Row<K> {
    pub kind: K,
    pub name: &'static str,
    pub is_final: bool,
    pub ddl: bool,
}

impl<K: Copy> Row<K> {
    /// A kind that neither deletes nor changes the tree
    pub const fn of(kind: K, name: &'static str) -> Self {
        Row { kind, name, is_final: false, ddl: false }
    }
    /// It deletes or overwrites
    pub const fn final_(self) -> Self {
        Row { kind: self.kind, name: self.name, is_final: true, ddl: self.ddl }
    }
    /// The tree is stale after it
    pub const fn ddl(self) -> Self {
        Row { kind: self.kind, name: self.name, is_final: self.is_final, ddl: true }
    }
}

/// An engine's kinds of write: a fieldless enum whose ROWS list every variant, in the enum's order (What to protect's).
/// Its Vocab is made from the rows (names, any_final).
pub(crate) trait WriteKind: Copy + PartialEq + Send + Sync + 'static {
    const ROWS: &'static [Row<Self>];
    /// The ask lists its ops in the rows' order (Redis); otherwise in the order they come
    const SORTS_OPS: bool = false;
    /// `self as usize`: the index of its row
    fn at(self) -> usize;

    fn name(self) -> &'static str {
        Self::ROWS[self.at()].name
    }
    /// The tree is stale after it
    fn is_ddl(self) -> bool {
        Self::ROWS[self.at()].ddl
    }
}

/// A run's writes: (kind, what asks), as the ask shows them
pub(crate) type Ops<K> = Vec<(K, String)>;

/// How one engine's guard reads one item
pub(crate) trait OpGuard {
    type Item;
    type Kind: WriteKind;
    fn classify(item: &Self::Item) -> Class<Self::Kind>;
    /// How the ask names this write: DEL, _delete_by_query, DELETE customers
    fn label(item: &Self::Item, kind: Self::Kind) -> String;
    /// The item in an error's title: Capy won't send SELECT
    fn name(item: &Self::Item) -> String;
    /// What this write acts on, where the ask words it (the index a DELETE drops); None for most
    fn target(_item: &Self::Item, _kind: Self::Kind) -> Option<Target> {
        None
    }
}

/// The writes that name a target: (op as the guard labels it, target), for the ask's words
pub(crate) fn targets_by<'a, G: OpGuard>(items: impl IntoIterator<Item = (&'a G::Item, &'a Class<G::Kind>)>) -> Vec<(String, Target)>
where
    G::Item: 'a,
{
    items.into_iter().filter_map(|(item, class)| if let Class::Write(k) = class { G::target(item, *k).map(|t| (G::label(item, *k), t)) } else { None }).collect()
}

/// Each write's kind and its op as the guard labels it, each op once, in the order they come; in the rows' order when
/// the engine's kinds sort (a stable sort: ops of one kind keep theirs)
pub(crate) fn ops_by<'a, G: OpGuard>(items: impl IntoIterator<Item = (&'a G::Item, &'a Class<G::Kind>)>) -> Ops<G::Kind>
where
    G::Item: 'a,
{
    let mut ops: Ops<G::Kind> = vec![];
    for (item, class) in items {
        if let Class::Write(k) = class {
            let op = G::label(item, *k);
            if !ops.iter().any(|(_, o)| *o == op) {
                ops.push((*k, op));
            }
        }
    }
    if G::Kind::SORTS_OPS {
        ops.sort_by_key(|(k, _)| k.at());
    }
    ops
}

/// A list's ops, and whether any item is unknown (the tests' and one-off callers' way in; a run classifies once)
#[cfg(test)]
pub(crate) fn ops_of<G: OpGuard>(items: &[G::Item]) -> (Ops<G::Kind>, bool) {
    let classes: Vec<Class<G::Kind>> = items.iter().map(G::classify).collect();
    let unknown = classes.contains(&Class::Unknown);
    (ops_by::<G>(items.iter().zip(&classes)), unknown)
}

/// The ops as the guard takes them: (kind's name, what asks)
pub(crate) fn named<K: WriteKind>(ops: Ops<K>) -> Vec<(&'static str, String)> {
    ops.into_iter().map(|(k, op)| (k.name(), op)).collect()
}

// ---------- an engine's Vocab, from its rows ----------

/// Every kind's name, in the rows' order
pub(crate) const fn names<K: Copy, const N: usize>(rows: &[Row<K>]) -> [&'static str; N] {
    assert!(rows.len() == N, "one name per row");
    let mut out = [""; N];
    let mut i = 0;
    while i < N {
        out[i] = rows[i].name;
        i += 1;
    }
    out
}

/// Whether any kind asked about deletes or overwrites (Vocab::is_final, by kind)
pub(crate) fn any_final<K: Copy>(rows: &[Row<K>], asked: &[&str]) -> bool {
    asked.iter().any(|a| rows.iter().any(|r| r.name == *a && r.is_final))
}

/// Every row sits at its kind's index (WriteKind::at): the tests of each engine's kinds call this
#[cfg(test)]
pub(crate) fn rows_in_order<K: WriteKind>() {
    for (i, r) in K::ROWS.iter().enumerate() {
        assert_eq!(r.kind.at(), i, "{} is out of order", r.name);
    }
}

/// The Vocab's kinds list holds the rows' names (the tests of each engine's kinds call this)
#[cfg(test)]
pub(crate) fn vocab_matches<K: WriteKind>(v: &Vocab) {
    let names: Vec<&str> = K::ROWS.iter().map(|r| r.name).collect();
    assert_eq!(v.kinds, names.as_slice());
}
