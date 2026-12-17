//! A find as the console and the collection tab send it, and as mongosh writes it

use mongodb::action;
use mongodb::options::Hint;
use mongodb::Collection;

use super::*;

/// find(filter, projection).sort(sort).skip(skip).limit(limit).hint(hint)
#[derive(Default)]
pub(super) struct Find {
    pub filter: Document,
    pub projection: Option<Document>,
    pub sort: Option<Document>,
    pub skip: Option<u64>,
    /// as written: a negative limit is one batch, sent as its size
    pub limit: Option<i64>,
    pub hint: Option<Hint>,
    /// the find's own maxTimeMS, under the statement timeout; None: the statement timeout
    pub max_time: Option<Duration>,
}

impl Find {
    /// The driver's find, stopped on the server at its own maxTimeMS, else at `max_time`
    pub fn on(self, coll: &Collection<Document>, max_time: Duration) -> action::Find<'_, Document> {
        let mut f = coll.find(self.filter).max_time(self.max_time.unwrap_or(max_time));
        if let Some(p) = self.projection {
            f = f.projection(p);
        }
        if let Some(s) = self.sort {
            f = f.sort(s);
        }
        if let Some(s) = self.skip {
            f = f.skip(s);
        }
        if let Some(l) = self.limit {
            f = f.limit(l.abs());
        }
        if let Some(h) = self.hint {
            f = f.hint(h);
        }
        f
    }

    /// The find command explain() reads the plan of: the filter, projection, sort, skip, limit, hint and maxTimeMS
    pub fn command(&self, coll: &str) -> Document {
        let mut find = doc! { "find": coll, "filter": self.filter.clone() };
        if let Some(p) = &self.projection {
            find.insert("projection", p.clone());
        }
        if let Some(s) = &self.sort {
            find.insert("sort", s.clone());
        }
        if let Some(s) = self.skip {
            find.insert("skip", s as i64);
        }
        // a negative limit is one batch of its size: the find command takes only a positive limit
        if let Some(l) = self.limit {
            find.insert("limit", l.abs());
            if l < 0 {
                find.insert("singleBatch", true);
            }
        }
        match &self.hint {
            Some(Hint::Name(n)) => {
                find.insert("hint", n.clone());
            }
            Some(Hint::Keys(k)) => {
                find.insert("hint", k.clone());
            }
            _ => {}
        }
        if let Some(t) = self.max_time {
            find.insert("maxTimeMS", t.as_millis() as i64);
        }
        find
    }

    /// mongosh's words for it, for the console history: db.orders.find({ status: "paid" }).sort({ at: -1 }).limit(50)
    pub fn text(&self, coll: &str) -> String {
        let mut t = format!("{}.find({}", coll_text(coll), shell(&Bson::Document(self.filter.clone())));
        if let Some(p) = &self.projection {
            t += &format!(", {}", shell(&Bson::Document(p.clone())));
        }
        t.push(')');
        if let Some(s) = &self.sort {
            t += &format!(".sort({})", shell(&Bson::Document(s.clone())));
        }
        if let Some(s) = self.skip {
            t += &format!(".skip({s})");
        }
        if let Some(l) = self.limit {
            t += &format!(".limit({l})");
        }
        match &self.hint {
            Some(Hint::Name(n)) => t += &format!(".hint({})", shell(&Bson::String(n.clone()))),
            Some(Hint::Keys(k)) => t += &format!(".hint({})", shell(&Bson::Document(k.clone()))),
            _ => {}
        }
        t
    }
}
