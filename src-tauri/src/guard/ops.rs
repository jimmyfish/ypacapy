//! The guard's kinds of write, one framework for every engine: SQL's statement kinds (guard::Kind) and the kinds of
//! the engines whose guard reads a list of items rather than SQL statements: Redis's commands, Elasticsearch's and
//! Qdrant's requests, MongoDB's calls. Each engine's kinds are a fieldless enum with one row per kind (its name,
//! whether it deletes or overwrites, whether the tree is stale after it), declared together by `write_kinds!` so a row
//! can't drift from its variant. The engine's guard Vocab (guard::spec), and what the shared run (step_run) asks
//! about, come from those rows.
//!
//! Reached from the engines as `crate::db::kinds` (db.rs re-exports this module), where the item engines' runs use it.

use super::Target;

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
pub(crate) struct Row {
    pub name: &'static str,
    pub is_final: bool,
    pub ddl: bool,
}

impl Row {
    /// A kind that neither deletes nor changes the tree
    pub const fn of(name: &'static str) -> Self {
        Row { name, is_final: false, ddl: false }
    }
    /// It deletes or overwrites
    pub const fn final_(self) -> Self {
        Row { is_final: true, ..self }
    }
    /// The tree is stale after it
    pub const fn ddl(self) -> Self {
        Row { ddl: true, ..self }
    }
}

/// An engine's kinds of write: a fieldless enum whose ROWS hold one row per variant, in the enum's order (What to
/// protect's). Declared with `write_kinds!`, which writes the enum, its rows and `at` from one list.
pub(crate) trait WriteKind: Copy + Ord + Send + Sync + 'static {
    const ROWS: &'static [Row];
    /// The ask lists its ops in the rows' order (Redis); otherwise in the order they come
    const SORTS_OPS: bool = false;
    /// `self as usize`: the index of its row
    fn at(self) -> usize;

    /// What the ask shows and a connection's What to protect stores
    fn name(self) -> &'static str {
        Self::ROWS[self.at()].name
    }
    /// It deletes or overwrites: the ask says it cannot be undone
    fn is_final(self) -> bool {
        Self::ROWS[self.at()].is_final
    }
    /// The tree is stale after it
    fn is_ddl(self) -> bool {
        Self::ROWS[self.at()].ddl
    }
    /// Whether the kinds asked about (`asked`, with `ops`, the ops behind them) delete or overwrite. By kind; Redis
    /// decides by command. Text nobody can read says nothing either way.
    fn any_final(asked: &[Self], _ops: &[String]) -> bool {
        asked.iter().any(|k| k.is_final())
    }
}

/// Declares an engine's kinds of write: the enum, one variant per row in What to protect's order, and its WriteKind
/// impl. Anything after the enum goes into that impl (`const SORTS_OPS: bool = true;`, an `any_final` of its own).
///
/// ```ignore
/// write_kinds! {
///     /// What the guard asks about
///     pub enum EsKind {
///         Index => Row::of("index"),
///         Update => Row::of("update").final_(),
///     }
/// }
/// ```
macro_rules! write_kinds {
    (
        $(#[$meta:meta])*
        $vis:vis enum $name:ident { $($(#[$vmeta:meta])* $variant:ident => $row:expr),+ $(,)? }
        $($extra:tt)*
    ) => {
        $(#[$meta])*
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
        $vis enum $name {
            $($(#[$vmeta])* $variant),+
        }

        impl $crate::guard::ops::WriteKind for $name {
            const ROWS: &'static [$crate::guard::ops::Row] = &[$($row),+];
            fn at(self) -> usize {
                self as usize
            }
            $($extra)*
        }
    };
}
pub(crate) use write_kinds;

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
    items
        .into_iter()
        .filter_map(|(item, class)| if let Class::Write(k) = class { G::target(item, *k).map(|t| (G::label(item, *k), t)) } else { None })
        .collect()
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

/// A list's ops, and whether any item is unknown (the tests' way in; a run classifies once)
#[cfg(test)]
pub(crate) fn ops_of<G: OpGuard>(items: &[G::Item]) -> (Ops<G::Kind>, bool) {
    let classes: Vec<Class<G::Kind>> = items.iter().map(G::classify).collect();
    let unknown = classes.contains(&Class::Unknown);
    (ops_by::<G>(items.iter().zip(&classes)), unknown)
}

/// The ops as the ask names them: (kind's name, what asks). The guard carries the kinds themselves; the tests compare
/// by name.
#[cfg(test)]
pub(crate) fn named<K: WriteKind>(ops: Ops<K>) -> Vec<(&'static str, String)> {
    ops.into_iter().map(|(k, op)| (k.name(), op)).collect()
}
