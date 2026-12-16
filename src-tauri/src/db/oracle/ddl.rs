//! Show DDL on Oracle (T28), as DBMS_METADATA writes it: Oracle's own text (upper case, quoted names), with the session
//! transforms set so it leaves out storage, tablespace and segment clauses. A table comes with its indexes (the ones no
//! constraint makes) and its comments; a schema's script puts the foreign keys after every table. Catalog reads only,
//! never a row.
//!
//! Every read of one Show DDL goes on one session (the transforms are that session's), in one trip to a blocking
//! thread, each call bounded by READ_WAIT like any catalog read. Each kind of object comes in one query; when
//! DBMS_METADATA fails on one object of it (ORA-31603: no rights) the query fails as a whole, so its objects are then
//! read one by one and the one it fails on becomes a comment.

use super::*;
use crate::db::ddl::{one, Script};

const SOURCE: &str = "As DBMS_METADATA gives it, without storage and tablespace clauses.";

/// Rows per fetch: each row is a DBMS_METADATA call, and a fetch of them has READ_WAIT to come back
const FETCH: u32 = 10;

/// What a schema's script holds, by all_objects' type, in the order it runs (foreign keys go after the tables)
const PARTS: [(&str, &str); 9] = [
    ("SEQUENCE", "Sequences"),
    ("TYPE", "Types"),
    ("TABLE", "Tables"),
    ("VIEW", "Views"),
    ("MATERIALIZED VIEW", "Materialized views"),
    ("FUNCTION", "Functions"),
    ("PROCEDURE", "Procedures"),
    ("PACKAGE", "Packages"),
    ("TRIGGER", "Triggers"),
];

/// The objects one Show DDL covers, from all_objects: grp (its type), typ (DBMS_METADATA's name for it), nam, own and
/// srt (types and views in the order they were made, so one on another comes after it; the rest by name). Left out:
/// the recycle bin, generated and secondary objects, identity columns' sequences, materialized view logs and the
/// tables the tree doesn't list (OWN_TABLES). `{which}` narrows it.
fn objects_list(which: &str) -> String {
    format!(
        "select x.object_type grp, replace(x.object_type, ' ', '_') typ, x.object_name nam, x.owner own, \
         case when x.object_type in ('TYPE', 'VIEW', 'MATERIALIZED VIEW') then to_char(x.created, 'yyyymmddhh24miss') end srt \
         from all_objects x where x.owner = :1 and {which} and x.generated = 'N' and x.secondary = 'N' \
         and x.object_name not like 'BIN$%' and x.object_name not like 'ISEQ$$%' \
         and x.object_name not like 'MLOG$\\_%' escape '\\' and x.object_name not like 'RUPD$\\_%' escape '\\' \
         and (x.object_type <> 'TABLE' or exists (select 1 from all_tables t where t.owner = x.owner and t.table_name = x.object_name and {OWN_TABLES}))"
    )
}

/// The indexes no constraint makes (a primary key's or unique key's comes with its table), by table; `{which}` narrows
/// it to one table
fn indexes_list(which: &str) -> String {
    format!(
        "select i.table_name grp, 'INDEX' typ, i.index_name nam, i.owner own, i.table_name srt from all_indexes i \
         where i.table_owner = :1{which} and i.index_type not in ('LOB', 'IOT - TOP') and i.index_name not like 'BIN$%' \
         and not exists (select 1 from all_constraints k where k.owner = i.table_owner and k.table_name = i.table_name \
         and k.index_owner = i.owner and k.index_name = i.index_name)"
    )
}

/// The tables and views that have a comment, on themselves or a column (DBMS_METADATA says ORA-31608 for one without)
fn comments_list(which: &str) -> String {
    format!(
        "select c.table_name grp, 'COMMENT' typ, c.table_name nam, c.owner own, null srt from all_tab_comments c \
         where c.owner = :1{which} and c.table_name not like 'BIN$%' and (c.comments is not null or exists \
         (select 1 from all_col_comments cc where cc.owner = c.owner and cc.table_name = c.table_name and cc.comments is not null))"
    )
}

/// Every foreign key of the schema, by table
const FKS_LIST: &str = "select k.table_name grp, 'REF_CONSTRAINT' typ, k.constraint_name nam, k.owner own, k.table_name srt from all_constraints k \
     where k.owner = :1 and k.constraint_type = 'R' and k.table_name not like 'BIN$%'";

/// DBMS_METADATA's settings for this session: a terminator on each statement, line breaks, the schema in each name,
/// no storage, tablespace or segment clauses. `refs`: a table's foreign keys inside it (one table alone) or not (a
/// schema's script puts them after every table).
fn transforms(refs: bool) -> String {
    let set = [
        ("SQLTERMINATOR", true),
        ("PRETTY", true),
        ("SEGMENT_ATTRIBUTES", false),
        ("STORAGE", false),
        ("TABLESPACE", false),
        ("EMIT_SCHEMA", true),
        ("REF_CONSTRAINTS", refs),
    ]
    .iter()
    .map(|(p, v)| format!("dbms_metadata.set_transform_param(dbms_metadata.session_transform, '{p}', {v});"))
    .collect::<Vec<_>>()
    .join(" ");
    format!("begin {set} end;")
}

/// DBMS_METADATA's settings as a new session has them
const RESET: &str = "begin dbms_metadata.set_transform_param(dbms_metadata.session_transform, 'DEFAULT', true); end;";

/// DBMS_METADATA's text without the blank lines and spaces around it; otherwise as Oracle gives it
fn tidy(t: &str) -> String {
    t.trim().lines().map(str::trim_end).collect::<Vec<_>>().join("\n")
}

/// One object's DDL: what it goes with (its type, or its table), its name, and its text (None: DBMS_METADATA has
/// none for it)
struct Got {
    grp: String,
    name: String,
    text: Option<String>,
}

/// A call made on the DDL's session: when it started, what it sent, how long it took, and its rows or its error
type Logged = (console::Started, String, f64, Result<String, String>);

/// The DDL's session on its blocking thread, and the calls made on it, for the console history once it's back
struct Reader<'a> {
    s: &'a Leased,
    log: Vec<Logged>,
}

impl Reader<'_> {
    fn call<T>(&mut self, text: String, f: impl FnOnce(&Connection) -> Result<T, OrErr>, ok: impl FnOnce(&T) -> String) -> Result<T, OrErr> {
        let t = console::start();
        let r = self.s.spoil_lost(f(&self.s.conn));
        self.log.push((t, text, t.ms(), r.as_ref().map(ok).map_err(|e| e.to_string())));
        r
    }

    fn exec(&mut self, block: &str) -> Result<(), OrErr> {
        self.call(block.to_string(), |c| c.execute(block, &[]).map(|_| ()).map_err(OrErr::from), console::ok)
    }

    /// A query's rows, every value as text (a CLOB's whole), FETCH rows a round trip. Binds are :1, :2 …
    fn rows(&mut self, sql: &str, params: &[String]) -> Result<TextRows, OrErr> {
        let shown: Vec<&str> = params.iter().map(String::as_str).collect();
        let text = console::with_binds(sql, &shown, console::Marks::Colon);
        let fetch = |c: &Connection| -> Result<TextRows, OrErr> {
            let names: Vec<String> = (1..=params.len()).map(|i| i.to_string()).collect();
            let binds: Vec<(&str, &dyn ToDbValue)> = names.iter().zip(params).map(|(n, v)| (n.as_str(), v as &dyn ToDbValue)).collect();
            let cursor = c.statement(sql)?.fetch_array_size(FETCH).build()?.query_named(&binds)?;
            let n = cursor.columns().len();
            let mut rows = vec![];
            for row in cursor {
                let row = row?;
                rows.push((0..n).map(|i| row.get::<Option<String>>(i)).collect::<Result<Vec<_>, _>>()?);
            }
            Ok(rows)
        };
        self.call(text, fetch, rows_text)
    }

    /// The DDL of every object `list` selects (grp, typ, nam, own, srt), in one query. `dependent`: what goes with each
    /// (its comments) rather than the object itself. When DBMS_METADATA fails on one, they're read one by one: one
    /// with no rights to it becomes a comment, one it has nothing for (ORA-31608) has none.
    fn ddl(&mut self, list: &str, params: &[String], dependent: bool) -> Result<Vec<Got>, OrErr> {
        let f = if dependent { "dbms_metadata.get_dependent_ddl" } else { "dbms_metadata.get_ddl" };
        match self.rows(&format!("select grp, nam, {f}(typ, nam, own) from ({list}) order by srt, nam"), params) {
            Ok(rows) => return Ok(rows.iter().map(|r| Got { grp: col(r, 0), name: col(r, 1), text: r.get(2).cloned().flatten().map(|t| tidy(&t)) }).collect()),
            // only Oracle's answer: a lost session or a timeout ends the read
            Err(e) if e.code().is_none() => return Err(e),
            Err(_) => {}
        }
        let each = format!("select {f}(:1, :2, :3) from dual");
        let mut out = vec![];
        for r in self.rows(&format!("select grp, nam, typ, own from ({list}) order by srt, nam"), params)? {
            let name = col(&r, 1);
            let text = match self.rows(&each, &[col(&r, 2), name.clone(), col(&r, 3)]) {
                Ok(rows) => Some(first(&rows)).filter(|t| !t.is_empty()).map(|t| tidy(&t)),
                Err(e) => match e.code() {
                    Some(31608) => None,
                    Some(31603) => Some(format!("-- {name}: no rights to read it")),
                    Some(_) => Some(format!("-- {name}: {}", e.to_string().lines().next().unwrap_or_default())),
                    None => return Err(e),
                },
            };
            out.push(Got { grp: col(&r, 0), name, text });
        }
        Ok(out)
    }
}

/// `job` on a session of its own with DBMS_METADATA's transforms set (`refs`: foreign keys inside a table), on a
/// blocking thread; the transforms are put back after, so the session goes back idle as it came. Every call is in the
/// console history.
async fn reading<T: Send + 'static>(o: &OrOpen, refs: bool, job: impl FnOnce(&mut Reader<'_>) -> Result<T, OrErr> + Send + 'static) -> Result<T, String> {
    let set = transforms(refs);
    let started = console::start();
    let s = match o.sessions.session().await {
        Ok(s) => s,
        Err(e) => {
            let e = e.into_text(|| o.sessions.busy(), |e| e.to_string());
            console::log(&started, set).err(e.clone()).send();
            return Err(e);
        }
    };
    let (out, log) = tokio::task::spawn_blocking(move || {
        let _calls = s.calls_within(Some(READ_WAIT));
        let mut r = Reader { s: &s, log: vec![] };
        let out = r.exec(&set).and_then(|()| job(&mut r));
        // one that won't take the defaults back closes rather than lend its settings to the next read or run
        if s.kept() && r.exec(RESET).is_err() {
            s.spoil();
        }
        (out, r.log)
    })
    .await
    .map_err(|e| joined(e).to_string())?;
    for (t, text, ms, r) in log {
        console::log(&t, text).took(ms).of(&r, String::clone, String::clone).send();
    }
    out.map_err(|e| e.to_string())
}

/// Each object's text, then what goes with it (its indexes, its comments), one blank line apart
fn with_extras(main: &Got, extras: &[&[Got]]) -> Option<String> {
    let mut parts: Vec<&str> = main.text.as_deref().into_iter().collect();
    for list in extras {
        parts.extend(list.iter().filter(|g| g.grp == main.name).filter_map(|g| g.text.as_deref()));
    }
    (!parts.is_empty()).then(|| parts.join("\n\n"))
}

/// Show DDL on Oracle: a table (with its indexes and comments), a view, a function, procedure or package (spec and
/// body), or a schema's script. A schema is a user, so there's no whole database.
pub(super) async fn ddl(state: &DbState, conn: &Conn, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
    let (types, name) = match target {
        DdlTarget::Table { name } => ("'TABLE', 'VIEW', 'MATERIALIZED VIEW'", name),
        DdlTarget::View { name } => ("'VIEW'", name),
        DdlTarget::Routine { name } => ("'FUNCTION', 'PROCEDURE', 'PACKAGE'", name),
        DdlTarget::Schema => return schema_ddl(state, conn, schema).await,
        DdlTarget::Database => return Err("On Oracle a schema is a user: Show DDL covers one at a time.".into()),
    };
    let o = state.open::<OrOpen>(conn, "").await?;
    let params = vec![schema.to_string(), name.clone()];
    let main = objects_list(&format!("x.object_name = :2 and x.object_type in ({types})"));
    let tabled = matches!(target, DdlTarget::Table { .. });
    let got = reading(&o, true, move |r| {
        let main = r.ddl(&main, &params, false)?;
        if main.is_empty() {
            return Ok(None);
        }
        // a view's comments come with it too; only a table has indexes
        let idx = if tabled { r.ddl(&indexes_list(" and i.table_name = :2"), &params, false)? } else { vec![] };
        let comments = if tabled || main.iter().any(|g| g.grp == "VIEW") { r.ddl(&comments_list(" and c.table_name = :2"), &params, true)? } else { vec![] };
        Ok(Some((main, idx, comments)))
    })
    .await?;
    let Some((main, idx, comments)) = got else { return Err(format!("{schema}.{name} isn't there, or you can't see it.")) };
    let head = format!("-- {} / {schema}.{name}", conn.name);
    let mut stmts: Vec<String> = main.iter().filter_map(|g| g.text.clone()).collect();
    stmts.extend(idx.into_iter().chain(comments).filter_map(|g| g.text));
    if let Some(f) = stmts.first_mut() {
        *f = format!("{head}\n{f}");
    }
    Ok(one(&stmts, SOURCE))
}

/// One schema (user) as one script: sequences, types, tables (with their indexes and comments), the foreign keys
/// after every table, views, materialized views, functions, procedures, packages, triggers
async fn schema_ddl(state: &DbState, conn: &Conn, schema: &str) -> Result<Ddl, String> {
    let o = state.open::<OrOpen>(conn, "").await?;
    let params = vec![schema.to_string()];
    let kinds = PARTS.iter().map(|(k, _)| format!("'{k}'")).collect::<Vec<_>>().join(", ");
    let main = objects_list(&format!("x.object_type in ({kinds})"));
    let (main, idx, comments, fks) = reading(&o, false, move |r| {
        let main = r.ddl(&main, &params, false)?;
        let idx = r.ddl(&indexes_list(""), &params, false)?;
        let comments = r.ddl(&comments_list(""), &params, true)?;
        let fks = r.ddl(FKS_LIST, &params, false)?;
        Ok((main, idx, comments, fks))
    })
    .await?;
    let tables: std::collections::HashSet<&str> = main.iter().filter(|g| g.grp == "TABLE").map(|g| g.name.as_str()).collect();
    // a foreign key of a table the script makes (not one of a materialized view's or a log's)
    let fks: Vec<String> = fks.into_iter().filter(|g| tables.contains(g.grp.as_str())).filter_map(|g| g.text).collect();
    let mut head = vec![format!("{} / {schema}", conn.name)];
    if !fks.is_empty() {
        head.push("Foreign keys come after every table, so this runs top to bottom on an empty database.".into());
    }
    let mut s = Script::new(&head);
    for (kind, label) in PARTS {
        let stmts: Vec<String> = main.iter().filter(|g| g.grp == kind).filter_map(|g| with_extras(g, &[&idx, &comments])).collect();
        s.part(label, &stmts);
        if kind == "TABLE" {
            s.part("Foreign keys", &fks);
        }
    }
    Ok(s.finish(SOURCE))
}
