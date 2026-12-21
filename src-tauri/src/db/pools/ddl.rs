//! DDL (T28) on the sqlx engines, from the catalog only. PostgreSQL has no SHOW CREATE TABLE, so a table is rebuilt
//! from pg_attribute, pg_constraint and pg_index (views and functions as the server's pg_get_* give them);
//! CockroachDB, MySQL and MariaDB say it themselves (crdb_internal.create_statements, SHOW CREATE); SQLite keeps each
//! statement as it was written.

use futures_util::StreamExt;

use super::*;
use crate::db::ddl::{one, strip_auto_increment, strip_definer, with_semicolon, Ddl, DdlTarget, Script};

/// A schema's or table's DDL on a sqlx pool
pub(in crate::db) async fn sqlx_ddl(state: &DbState, conn: &Conn, database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
    check_schema(conn, schema)?;
    let open = state.open::<Open>(conn, database).await?;
    match &open.pool {
        Pool::Pg(_) if conn.engine == Engine::Cockroach => crdb_ddl(&open.pool, conn, database, schema, target).await,
        Pool::Pg(p) => pg_ddl(p, conn, database, schema, target).await,
        Pool::My(_) => my_ddl(&open.pool, conn, schema, target).await,
        Pool::Lite(_) => lite_ddl(&open.pool, conn, schema, target).await,
    }
}

const REBUILT: &str = "Rebuilt from the catalog.";
const FK_NOTE: (&str, &str) = ("Foreign keys", "Foreign keys come after every table, so this runs top to bottom on an empty database.");

fn fail(e: sqlx::Error) -> String {
    err_text(&e)
}

fn opt(r: &[Option<String>], i: usize) -> Option<String> {
    r.get(i).cloned().flatten()
}

fn gone(s: &str, name: &str) -> String {
    format!("{s}.{name} isn't there any more. Refresh the schema.")
}

async fn cat(pool: &Pool, sql: &str, binds: &[&str]) -> Result<TextRows, String> {
    catalog(pool, sql, binds).await.map_err(fail)
}

/// The database the head names: the one asked for, or the server's current one when the pool opened its default
async fn db_name(pool: &Pool, conn: &Conn, database: &str) -> Result<String, String> {
    Ok(match pool_db(conn, database)? {
        "" => first(&raw_rows(pool, "select current_database()::text").await.map_err(fail)?),
        d => d.to_string(),
    })
}

/// A script from its parts. `note`: a head line that goes in only when the part it explains has statements.
fn script(mut head: Vec<String>, note: Option<(&str, &str)>, parts: &[(&str, Vec<String>)], source: &str) -> Ddl {
    if let Some((label, line)) = note {
        if parts.iter().any(|(l, s)| *l == label && !s.is_empty()) {
            head.push(line.into());
        }
    }
    let mut out = Script::new(&head);
    for (label, stmts) in parts {
        out.part(label, stmts);
    }
    out.finish(source)
}

/// The database head's schemas: "schemas public, audit", or how many when there are more than 4
fn schemas_said(names: &[String]) -> String {
    match names.len() {
        0 => "no schemas".into(),
        1 => format!("schema {}", names[0]),
        n if n > 4 => format!("{n} schemas"),
        _ => format!("schemas {}", names.join(", ")),
    }
}

/// `create schema` for each schema of a database script; public is there on every new database already
fn schema_stmts(rows: &TextRows) -> Vec<String> {
    rows.iter().map(|r| if col(r, 0) == "public" { "create schema if not exists public;".into() } else { format!("create schema {};", col(r, 1)) }).collect()
}

// ---------- PostgreSQL and Supabase ----------

/// The lock and statement timeouts as sizes use them; search_path pg_catalog only, so format_type, pg_get_viewdef,
/// pg_get_indexdef and pg_get_constraintdef write every name with its schema (public.orders), not as the session sees it
const PG_SET: &str = "set local lock_timeout = '2s'; set local statement_timeout = '15s'; set local search_path = pg_catalog";
const PG_TABLE_SRC: &str = "Rebuilt from the catalog: columns, keys, checks, indexes and comments.";
/// The schemas a whole-database read covers, bound as one JSON list
const PG_IN_JSON: &str = "n.nspname in (select json_array_elements_text($1::json))";

/// The schemas Supabase makes and manages, left out of a whole-database script (the tree folds the same list into its
/// Supabase group: src/lib/engine/supabase.ts)
const SUPABASE_SCHEMAS: &[&str] = &[
    "auth",
    "extensions",
    "graphql",
    "graphql_public",
    "pgbouncer",
    "realtime",
    "storage",
    "vault",
    "supabase_functions",
    "supabase_migrations",
    "net",
    "cron",
    "pgsodium",
    "pgsodium_masks",
    "_realtime",
    "_analytics",
];

/// Not made by an extension (pg_depend's 'e'): CREATE EXTENSION makes it again
fn not_ext(class: &str, oid: &str) -> String {
    format!("not exists (select 1 from pg_depend e where e.classid = '{class}'::regclass and e.objid = {oid} and e.deptype = 'e')")
}

async fn read(c: &mut sqlx::PgConnection, sql: &str, binds: &[&str]) -> Result<TextRows, String> {
    pg_read(c, sql, binds).await.map_err(fail)
}

/// PostgreSQL and Supabase: everything in one transaction, timed out like sizes (SET LOCAL: Supabase's Transaction
/// pooler hands the session on after it)
async fn pg_ddl(p: &PgPool, conn: &Conn, database: &str, s: &str, target: &DdlTarget) -> Result<Ddl, String> {
    let mut tx = console::sent("begin").run(p.begin(), console::ok, err_text).await.map_err(fail)?;
    console::sent(PG_SET).run(tx.run(PG_SET), console::ok, err_text).await.map_err(fail)?;
    let db = match pool_db(conn, database)? {
        "" => first(&read(&mut tx, "select current_database()::text", &[]).await?),
        d => d.to_string(),
    };
    let ddl = match target {
        DdlTarget::Table { name } | DdlTarget::View { name } => {
            let cat = pg_tables(&mut tx, "n.nspname = $1 and c.relname = $2", &[s, name]).await?;
            let rel = cat.rels.first().ok_or_else(|| gone(s, name))?;
            let mut stmts = pg_relation(&cat, rel, true);
            stmts[0] = format!("-- {} / {db} / {s}.{name}\n{}", conn.name, stmts[0]);
            one(&stmts, if matches!(col(rel, 3).as_str(), "v" | "m") { "As pg_get_viewdef gives it." } else { PG_TABLE_SRC })
        }
        DdlTarget::Routine { name } => {
            let sql = "select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace \
                       where n.nspname = $1 and p.proname = $2 and p.prokind in ('f', 'p') order by p.oid";
            let mut stmts: Vec<String> = first_col(read(&mut tx, sql, &[s, name]).await?).iter().map(|d| with_semicolon(d)).collect();
            let Some(head) = stmts.first_mut() else { return Err(gone(s, name)) };
            *head = format!("-- {} / {db} / {s}.{name}\n{head}", conn.name);
            one(&stmts, "As pg_get_functiondef gives it.")
        }
        DdlTarget::Schema => {
            let parts = pg_parts(&mut tx, "n.nspname = $1", s).await?;
            script(vec![format!("{} / {db} / {s}", conn.name)], Some(FK_NOTE), &parts, REBUILT)
        }
        DdlTarget::Database => {
            let rows = read(
                &mut tx,
                &format!(
                    "select n.nspname::text, quote_ident(n.nspname) from pg_namespace n \
                     where n.nspname !~ '^pg_' and n.nspname <> 'information_schema' and {} order by n.nspname",
                    not_ext("pg_namespace", "n.oid")
                ),
                &[],
            )
            .await?;
            let supabase = conn.engine == Engine::Supabase;
            let rows: TextRows = rows.into_iter().filter(|r| !(supabase && SUPABASE_SCHEMAS.contains(&col(r, 0).as_str()))).collect();
            let names: Vec<String> = rows.iter().map(|r| col(r, 0)).collect();
            let mut parts = vec![("Schemas", schema_stmts(&rows))];
            parts.extend(pg_parts(&mut tx, PG_IN_JSON, &serde_json::to_string(&names).unwrap_or_default()).await?);
            script(vec![format!("{} / {db}, {}", conn.name, schemas_said(&names))], Some(FK_NOTE), &parts, REBUILT)
        }
    };
    console::sent("commit").run(tx.commit(), console::ok, err_text).await.map_err(fail)?;
    Ok(ddl)
}

/// Tables, views and materialized views with their columns, constraints and indexes, as text rows:
/// rels: oid, relname, qualified name, relkind, relpersistence, view text, partition key, partition bound, parents
///   (the partitioned table, or INHERITS'), foreign server and options, comment
/// cols: relid, attnum, name, type, not null, default (or generation expression), identity, generated, owns its
///   sequence, collation, comment, local (not only inherited)
/// cons: relid, name, contype, definition, raw name, key count, first key's attnum
/// idx: relid, definition
#[derive(Default)]
struct PgCat {
    rels: TextRows,
    cols: TextRows,
    cons: TextRows,
    idx: TextRows,
}

async fn pg_tables(c: &mut sqlx::PgConnection, cond: &str, binds: &[&str]) -> Result<PgCat, String> {
    let rels = read(
        c,
        &format!(
            "select c.oid::text, c.relname::text, quote_ident(n.nspname) || '.' || quote_ident(c.relname), c.relkind::text, c.relpersistence::text, \
             case when c.relkind in ('v', 'm') then pg_get_viewdef(c.oid, true) end, \
             case when c.relkind = 'p' then pg_get_partkeydef(c.oid) end, \
             case when c.relispartition then pg_get_expr(c.relpartbound, c.oid) end, \
             (select string_agg(quote_ident(pn.nspname) || '.' || quote_ident(pc.relname), ', ' order by i.inhseqno) \
               from pg_inherits i join pg_class pc on pc.oid = i.inhparent join pg_namespace pn on pn.oid = pc.relnamespace where i.inhrelid = c.oid), \
             (select 'server ' || quote_ident(fs.srvname) || coalesce(' options (' || (select string_agg(quote_ident(split_part(o, '=', 1)) || ' ' || \
               quote_literal(substr(o, strpos(o, '=') + 1)), ', ') from unnest(ft.ftoptions) o) || ')', '') \
               from pg_foreign_table ft join pg_foreign_server fs on fs.oid = ft.ftserver where ft.ftrelid = c.oid), \
             obj_description(c.oid, 'pg_class') \
             from pg_class c join pg_namespace n on n.oid = c.relnamespace \
             where {cond} and c.relkind in ('r', 'p', 'f', 'v', 'm') and {} order by c.oid",
            not_ext("pg_class", "c.oid")
        ),
        binds,
    )
    .await?;
    if rels.is_empty() {
        return Ok(PgCat::default());
    }
    let cols = read(
        c,
        &format!(
            "select a.attrelid::text, a.attnum::text, quote_ident(a.attname), format_type(a.atttypid, a.atttypmod), a.attnotnull::text, \
             pg_get_expr(d.adbin, d.adrelid), a.attidentity::text, a.attgenerated::text, \
             exists (select 1 from pg_depend s join pg_class sc on sc.oid = s.objid where s.classid = 'pg_class'::regclass \
               and s.refobjid = a.attrelid and s.refobjsubid = a.attnum and s.deptype = 'a' and sc.relkind = 'S')::text, \
             case when a.attcollation <> 0 and a.attcollation <> t.typcollation then \
               (select case when cn.nspname = 'pg_catalog' then '' else quote_ident(cn.nspname) || '.' end || quote_ident(co.collname) \
                from pg_collation co join pg_namespace cn on cn.oid = co.collnamespace where co.oid = a.attcollation) end, \
             col_description(a.attrelid, a.attnum), a.attislocal::text \
             from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace \
             join pg_type t on t.oid = a.atttypid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum \
             where {cond} and c.relkind in ('r', 'p', 'f', 'v', 'm') and a.attnum > 0 and not a.attisdropped order by a.attrelid, a.attnum"
        ),
        binds,
    )
    .await?;
    // conislocal: a partition's copies of its parent's keys and checks come with `partition of`
    let cons = read(
        c,
        &format!(
            "select con.conrelid::text, quote_ident(con.conname), con.contype::text, pg_get_constraintdef(con.oid, true), con.conname::text, \
             array_length(con.conkey, 1)::text, con.conkey[1]::text \
             from pg_constraint con join pg_class c on c.oid = con.conrelid join pg_namespace n on n.oid = c.relnamespace \
             where {cond} and con.contype in ('p', 'u', 'c', 'x', 'f') and con.conislocal \
             order by c.oid, position(con.contype::text in 'pucxf'), con.conname"
        ),
        binds,
    )
    .await?;
    // an index backing a key comes with its constraint; a partition's copy of its parent's index with the parent's
    let idx = read(
        c,
        &format!(
            "select i.indrelid::text, pg_get_indexdef(i.indexrelid) \
             from pg_index i join pg_class ic on ic.oid = i.indexrelid join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace \
             where {cond} and not exists (select 1 from pg_constraint k where k.conindid = i.indexrelid and k.conrelid = i.indrelid and k.contype in ('p', 'u', 'x')) \
             and not exists (select 1 from pg_inherits h where h.inhrelid = i.indexrelid) order by c.oid, ic.relname"
        ),
        binds,
    )
    .await?;
    Ok(PgCat { rels, cols, cons, idx })
}

/// One relation's statements: its create, its indexes, its comments. `fks`: the table alone keeps its foreign keys
/// inside; a schema's script puts them after every table.
fn pg_relation(cat: &PgCat, rel: &[Option<String>], fks: bool) -> Vec<String> {
    let (oid, q, kind) = (col(rel, 0), col(rel, 2), col(rel, 3));
    let cols: Vec<&Vec<Option<String>>> = cat.cols.iter().filter(|c| col(c, 0) == oid).collect();
    let mut out = vec![match kind.as_str() {
        "v" => with_semicolon(&format!("create view {q} as\n{}", col(rel, 5))),
        "m" => with_semicolon(&format!("create materialized view {q} as\n{}", col(rel, 5))),
        _ => pg_create(rel, &cols, &cat.cons.iter().filter(|c| col(c, 0) == oid).collect::<Vec<_>>(), fks),
    }];
    out.extend(cat.idx.iter().filter(|i| col(i, 0) == oid).map(|i| with_semicolon(&index_head(&col(i, 1)))));
    let what = match kind.as_str() {
        "v" => "view",
        "m" => "materialized view",
        "f" => "foreign table",
        _ => "table",
    };
    let lit = |s: String| format!("'{}'", s.replace('\'', "''"));
    if let Some(c) = opt(rel, 10) {
        out.push(format!("comment on {what} {q} is {};", lit(c)));
    }
    for c in &cols {
        if let Some(t) = opt(c, 10) {
            out.push(format!("comment on column {q}.{} is {};", col(c, 2), lit(t)));
        }
    }
    out
}

/// A table's create: its columns in a padded name column, then its constraints
fn pg_create(rel: &[Option<String>], cols: &[&Vec<Option<String>>], cons: &[&Vec<Option<String>>], fks: bool) -> String {
    let (name, q) = (col(rel, 1), col(rel, 2));
    let create = match (col(rel, 3).as_str(), col(rel, 4).as_str()) {
        ("f", _) => "create foreign table",
        (_, "u") => "create unlogged table",
        _ => "create table",
    };
    let by = opt(rel, 6).map(|k| format!(" partition by {k}")).unwrap_or_default();
    // a partition takes its columns, keys and indexes from its parent
    if let (Some(bound), Some(parent)) = (opt(rel, 7), opt(rel, 8)) {
        return format!("{create} {q} partition of {parent}\n    {bound}{by};");
    }
    // a single-column primary key with the name PostgreSQL gives it goes on its column
    let pk = cons.iter().find(|c| col(c, 2) == "p" && col(c, 4) == format!("{name}_pkey") && col(c, 5) == "1").map(|c| col(c, 6));
    let local: Vec<_> = cols.iter().filter(|c| col(c, 11) == "true").collect();
    let w = local.iter().map(|c| col(c, 2).chars().count()).max().unwrap_or(0);
    let mut lines: Vec<String> = local.iter().map(|c| pg_column(c, w, pk.as_deref() == Some(col(c, 1).as_str()))).collect();
    for c in cons {
        let ty = col(c, 2);
        if (ty == "p" && pk.is_some()) || (ty == "f" && !fks) {
            continue;
        }
        lines.push(format!("    constraint {} {}", col(c, 1), col(c, 3).replacen(" REFERENCES ", "\n        REFERENCES ", 1)));
    }
    let body = if lines.is_empty() { "()".to_string() } else { format!("(\n{}\n)", lines.join(",\n")) };
    let inherits = opt(rel, 8).map(|p| format!(" inherits ({p})")).unwrap_or_default();
    let server = opt(rel, 9).map(|s| format!(" {s}")).unwrap_or_default();
    format!("{create} {q} {body}{inherits}{by}{server};")
}

/// One column's line. A default that takes the next value of a sequence the column owns is a serial, the way people
/// write it (the sequence comes with it).
fn pg_column(c: &[Option<String>], w: usize, pk: bool) -> String {
    let (name, ty, default) = (col(c, 2), col(c, 3), opt(c, 5));
    let owns = col(c, 8) == "true" && default.as_deref().is_some_and(|d| d.starts_with("nextval("));
    let serial = match (ty.as_str(), owns) {
        ("smallint", true) => Some("smallserial"),
        ("integer", true) => Some("serial"),
        ("bigint", true) => Some("bigserial"),
        _ => None,
    };
    let mut l = format!("    {name:<w$} {}", serial.unwrap_or(&ty));
    if let Some(co) = opt(c, 9) {
        l += &format!(" collate {co}");
    }
    match col(c, 6).as_str() {
        "a" => l += " generated always as identity",
        "d" => l += " generated by default as identity",
        _ => {}
    }
    if pk {
        l += " primary key";
    } else if col(c, 4) == "true" {
        l += " not null";
    }
    match (col(c, 7).as_str(), default) {
        ("s", Some(e)) => l += &format!(" generated always as ({e}) stored"),
        ("v", Some(e)) => l += &format!(" generated always as ({e}) virtual"),
        (_, Some(d)) if serial.is_none() => l += &format!(" default {d}"),
        _ => {}
    }
    l
}

/// pg_get_indexdef's fixed head lowercased (`create [unique] index … on … using`), the rest as it gives it. A
/// partitioned table's index comes as ON ONLY: without ONLY it's made on the partitions too, as they were.
fn index_head(def: &str) -> String {
    let mut out = String::new();
    let mut rest = def;
    for kw in ["CREATE ", "UNIQUE ", "INDEX "] {
        if let Some(r) = rest.strip_prefix(kw) {
            out += &kw.to_lowercase();
            rest = r;
        }
    }
    if let Some(at) = rest.find(" ON ") {
        out += &rest[..at];
        out += " on ";
        rest = &rest[at + 4..];
        rest = rest.strip_prefix("ONLY ").unwrap_or(rest);
    }
    if let Some(at) = rest.find(" USING ") {
        out += &rest[..at];
        out += " using ";
        rest = &rest[at + 7..];
    }
    out + rest
}

/// A schema's (or the database's) parts in the order they run: types, sequences, tables with their indexes,
/// foreign keys, views, functions, triggers
async fn pg_parts(c: &mut sqlx::PgConnection, cond: &str, bind: &str) -> Result<Vec<(&'static str, Vec<String>)>, String> {
    let types = read(
        c,
        &format!(
            "select t.typtype::text, quote_ident(n.nspname) || '.' || quote_ident(t.typname), \
             (select string_agg(quote_literal(e.enumlabel), ', ' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid), \
             format_type(t.typbasetype, t.typtypmod), t.typnotnull::text, t.typdefault, \
             (select string_agg(' constraint ' || quote_ident(k.conname) || ' ' || pg_get_constraintdef(k.oid, true), '' order by k.conname) \
               from pg_constraint k where k.contypid = t.oid and k.contype = 'c'), \
             (select string_agg(quote_ident(a.attname) || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum) \
               from pg_attribute a where a.attrelid = t.typrelid and a.attnum > 0 and not a.attisdropped) \
             from pg_type t join pg_namespace n on n.oid = t.typnamespace \
             where {cond} and (t.typtype in ('e', 'd') or (t.typtype = 'c' and (select r.relkind from pg_class r where r.oid = t.typrelid) = 'c')) \
             and {} order by position(t.typtype::text in 'edc'), t.oid",
            not_ext("pg_type", "t.oid")
        ),
        &[bind],
    )
    .await?;
    let types = types
        .iter()
        .map(|r| match col(r, 0).as_str() {
            "e" => format!("create type {} as enum ({});", col(r, 1), col(r, 2)),
            "d" => {
                let not_null = if col(r, 4) == "true" { " not null" } else { "" };
                let default = opt(r, 5).map(|d| format!(" default {d}")).unwrap_or_default();
                format!("create domain {} as {}{not_null}{default}{};", col(r, 1), col(r, 3), col(r, 6))
            }
            _ => format!("create type {} as ({});", col(r, 1), col(r, 7)),
        })
        .collect();
    // a column's own sequence (serial, identity) comes with its table
    let seqs = read(
        c,
        &format!(
            "select quote_ident(n.nspname) || '.' || quote_ident(c.relname), format_type(s.seqtypid, null), s.seqincrement::text, \
             s.seqmin::text, s.seqmax::text, s.seqstart::text, s.seqcache::text, s.seqcycle::text \
             from pg_sequence s join pg_class c on c.oid = s.seqrelid join pg_namespace n on n.oid = c.relnamespace \
             where {cond} and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype in ('a', 'i', 'e')) \
             order by c.oid"
        ),
        &[bind],
    )
    .await?;
    let seqs = seqs
        .iter()
        .map(|r| {
            let cycle = if col(r, 7) == "true" { " cycle" } else { "" };
            format!(
                "create sequence {} as {} increment by {} minvalue {} maxvalue {} start with {} cache {}{cycle};",
                col(r, 0),
                col(r, 1),
                col(r, 2),
                col(r, 3),
                col(r, 4),
                col(r, 5),
                col(r, 6)
            )
        })
        .collect();
    let cat = pg_tables(c, cond, &[bind]).await?;
    let of = |kinds: &[&str]| -> Vec<&Vec<Option<String>>> { cat.rels.iter().filter(|r| kinds.contains(&col(r, 3).as_str())).collect() };
    let tables: Vec<String> = of(&["r", "p", "f"]).into_iter().map(|r| pg_relation(&cat, r, false).join("\n")).collect();
    let fks: Vec<String> = of(&["r", "p"])
        .into_iter()
        .flat_map(|r| {
            let (oid, q) = (col(r, 0), col(r, 2));
            cat.cons
                .iter()
                .filter(move |k| col(k, 0) == oid && col(k, 2) == "f")
                .map(move |k| format!("alter table {q} add constraint {}\n    {};", col(k, 1), col(k, 3)))
        })
        .collect();
    let views: Vec<String> = of(&["v"]).into_iter().chain(of(&["m"])).map(|r| pg_relation(&cat, r, false).join("\n")).collect();
    let functions = first_col(
        read(
            c,
            &format!(
                "select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace \
                 where {cond} and p.prokind in ('f', 'p') and {} order by p.proname, p.oid",
                not_ext("pg_proc", "p.oid")
            ),
            &[bind],
        )
        .await?,
    );
    // tgparentid: a partition's copy of its parent's trigger comes with `partition of`
    let triggers = first_col(
        read(
            c,
            &format!(
                "select pg_get_triggerdef(t.oid, true) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace \
                 where {cond} and not t.tgisinternal and t.tgparentid = 0 and {} order by c.oid, t.tgname",
                not_ext("pg_class", "c.oid")
            ),
            &[bind],
        )
        .await?,
    );
    Ok(vec![
        ("Types", types),
        ("Sequences", seqs),
        ("Tables", tables),
        ("Foreign keys", fks),
        ("Views", views),
        ("Functions", functions.iter().map(|f| with_semicolon(f)).collect()),
        ("Triggers", triggers.iter().map(|t| with_semicolon(t)).collect()),
    ])
}

// ---------- CockroachDB ----------

const CRDB_SRC: &str = "As SHOW CREATE gives it.";

/// CockroachDB: crdb_internal's create statements, the ones SHOW CREATE gives. Types and functions only where this
/// version has their tables.
async fn crdb_ddl(pool: &Pool, conn: &Conn, database: &str, s: &str, target: &DdlTarget) -> Result<Ddl, String> {
    let db = db_name(pool, conn, database).await?;
    let head = |name: &str, stmts: Vec<String>| -> Ddl {
        let mut stmts = stmts;
        stmts[0] = format!("-- {} / {db} / {s}.{name}\n{}", conn.name, stmts[0]);
        one(&stmts, CRDB_SRC)
    };
    let whole = match target {
        DdlTarget::Table { name } | DdlTarget::View { name } => {
            let rows = cat(
                pool,
                "select create_statement from crdb_internal.create_statements where database_name = current_database() and schema_name = $1 and descriptor_name = $2",
                &[s, name],
            )
            .await?;
            let create = rows.first().and_then(|r| opt(r, 0)).ok_or_else(|| gone(s, name))?;
            return Ok(head(name, vec![with_semicolon(&create)]));
        }
        DdlTarget::Routine { name } => {
            let rows = cat(
                pool,
                "select create_statement from crdb_internal.create_function_statements \
                 where database_name = current_database() and schema_name = $1 and function_name = $2 order by function_id",
                &[s, name],
            )
            .await?;
            let stmts: Vec<String> = first_col(rows).iter().map(|d| with_semicolon(d)).collect();
            if stmts.is_empty() {
                return Err(gone(s, name));
            }
            return Ok(head(name, stmts));
        }
        DdlTarget::Schema => false,
        DdlTarget::Database => true,
    };
    // the schemas covered, and (whole database) their create statements
    let (names, schemas) = if whole {
        let rows = cat(
            pool,
            "select nspname::text, quote_ident(nspname) from pg_namespace where nspname !~ '^pg_' and nspname not in ('information_schema', 'crdb_internal') order by nspname",
            &[],
        )
        .await?;
        (rows.iter().map(|r| col(r, 0)).collect::<Vec<_>>(), Some(schema_stmts(&rows)))
    } else {
        (vec![s.to_string()], None)
    };
    let (filter, binds): (&str, Vec<&str>) = if whole { ("", vec![]) } else { (" and schema_name = $1", vec![s]) };
    let ours = |r: &Vec<Option<String>>| names.contains(&col(r, 0));
    let has = first_col(
        cat(
            pool,
            "select table_name::text from information_schema.tables where table_schema = 'crdb_internal' \
             and table_name in ('create_type_statements', 'create_function_statements')",
            &[],
        )
        .await?,
    );
    let mut types = vec![];
    if has.iter().any(|t| t == "create_type_statements") {
        let rows = cat(pool, &format!("select schema_name, create_statement from crdb_internal.create_type_statements where database_name = current_database(){filter} order by descriptor_id"), &binds).await?;
        types = rows.iter().filter(|r| ours(r)).map(|r| with_semicolon(&col(r, 1))).collect();
    }
    let rows = cat(
        pool,
        &format!(
            "select schema_name, descriptor_type, create_statement, create_nofks, array_to_json(alter_statements)::text \
             from crdb_internal.create_statements where database_name = current_database(){filter} order by descriptor_id"
        ),
        &binds,
    )
    .await?;
    let rows: Vec<_> = rows.into_iter().filter(|r| ours(r)).collect();
    let of = |ty: &str, i: usize| -> Vec<String> { rows.iter().filter(|r| col(r, 1) == ty).map(|r| with_semicolon(&col(r, i))).collect() };
    let fks: Vec<String> = rows
        .iter()
        .filter(|r| col(r, 1) == "table")
        .flat_map(|r| serde_json::from_str::<Vec<String>>(&col(r, 4)).unwrap_or_default())
        .map(|a| with_semicolon(&a))
        .collect();
    let mut functions = vec![];
    if has.iter().any(|t| t == "create_function_statements") {
        let rows = cat(pool, &format!("select schema_name, create_statement from crdb_internal.create_function_statements where database_name = current_database(){filter} order by function_id"), &binds).await?;
        functions = rows.iter().filter(|r| ours(r)).map(|r| with_semicolon(&col(r, 1))).collect();
    }
    let mut parts = vec![];
    let head = match schemas {
        Some(stmts) => {
            parts.push(("Schemas", stmts));
            format!("{} / {db}, {}", conn.name, schemas_said(&names))
        }
        None => format!("{} / {db} / {s}", conn.name),
    };
    parts.extend([
        ("Types", types),
        ("Sequences", of("sequence", 2)),
        ("Tables", of("table", 3)),
        ("Foreign keys", fks),
        ("Views", of("view", 2)),
        ("Functions", functions),
    ]);
    Ok(script(vec![head], Some(FK_NOTE), &parts, CRDB_SRC))
}

// ---------- MySQL and MariaDB ----------

/// One value of a SHOW CREATE's row (the statement's column: 1 for tables and views, 2 for routines and triggers);
/// None when the server gives NULL (a routine whose body the user can't read)
async fn my_show(pool: &Pool, sql: &str, i: usize) -> Result<Option<String>, sqlx::Error> {
    Ok(raw_rows(pool, sql).await?.first().and_then(|r| opt(r, i)))
}

/// MySQL's "doesn't exist" (a table or view, a routine) as the casual one; anything else as the server says it
fn my_err(e: sqlx::Error, s: &str, name: &str) -> String {
    match e.as_database_error().and_then(|d| d.try_downcast_ref::<MySqlDatabaseError>()).map(|d| d.number()) {
        Some(1146 | 1305) => gone(s, name),
        _ => err_text(&e),
    }
}

/// A function's or procedure's create (`ty`: FUNCTION or PROCEDURE), or a comment when its body can't be read
async fn my_routine(pool: &Pool, conn: &Conn, s: &str, ty: &str, name: &str) -> Result<String, String> {
    let q = |n: &str| quote_ident(conn.engine, n);
    let body = my_show(pool, &format!("SHOW CREATE {ty} {}.{}", q(s), q(name)), 2).await.map_err(|e| my_err(e, s, name))?;
    Ok(match body {
        Some(b) => with_semicolon(&strip_definer(&b)),
        None => format!("-- {name}: no rights to read its body"),
    })
}

/// MySQL and MariaDB: SHOW CREATE for each object, without AUTO_INCREMENT's next value and DEFINER. A schema is a
/// database here, so the whole database is the schema.
async fn my_ddl(pool: &Pool, conn: &Conn, s: &str, target: &DdlTarget) -> Result<Ddl, String> {
    let engine = conn.engine;
    let q = move |n: &str| quote_ident(engine, n);
    let head = |name: &str, mut stmts: Vec<String>, source: &str| -> Ddl {
        stmts[0] = format!("-- {} / {s}.{name}\n{}", conn.name, stmts[0]);
        one(&stmts, source)
    };
    match target {
        DdlTarget::Table { name } => {
            let create =
                my_show(pool, &format!("SHOW CREATE TABLE {}.{}", q(s), q(name)), 1).await.map_err(|e| my_err(e, s, name))?.ok_or_else(|| gone(s, name))?;
            Ok(head(name, vec![with_semicolon(&strip_auto_increment(&create))], "As SHOW CREATE TABLE gives it, without the next AUTO_INCREMENT value."))
        }
        DdlTarget::View { name } => {
            let create =
                my_show(pool, &format!("SHOW CREATE VIEW {}.{}", q(s), q(name)), 1).await.map_err(|e| my_err(e, s, name))?.ok_or_else(|| gone(s, name))?;
            Ok(head(name, vec![with_semicolon(&strip_definer(&create))], "As SHOW CREATE VIEW gives it, without its DEFINER."))
        }
        DdlTarget::Routine { name } => {
            // one name can be a function and a procedure both
            let kinds = first_col(
                cat(
                    pool,
                    "select cast(ROUTINE_TYPE as char) from information_schema.ROUTINES where ROUTINE_SCHEMA = ? and ROUTINE_NAME = ? order by ROUTINE_TYPE",
                    &[s, name],
                )
                .await?,
            );
            let mut stmts = vec![];
            for ty in &kinds {
                stmts.push(my_routine(pool, conn, s, ty, name).await?);
            }
            if stmts.is_empty() {
                return Err(gone(s, name));
            }
            Ok(head(name, stmts, "As SHOW CREATE gives it, without its DEFINER."))
        }
        DdlTarget::Schema | DdlTarget::Database => {
            let objects = cat(
                pool,
                "select cast(TABLE_NAME as char), cast(TABLE_TYPE as char) from information_schema.TABLES where TABLE_SCHEMA = ? order by TABLE_NAME",
                &[s],
            )
            .await?;
            let got: Vec<(bool, Option<String>)> = futures_util::stream::iter(objects)
                .map(|r| async move {
                    let name = col(&r, 0);
                    let is_view = col(&r, 1) == "VIEW";
                    let kind = if is_view { "VIEW" } else { "TABLE" };
                    let create = my_show(pool, &format!("SHOW CREATE {kind} {}.{}", q(s), q(&name)), 1).await.map_err(fail)?;
                    Ok::<_, String>((is_view, create.map(|c| with_semicolon(&if is_view { strip_definer(&c) } else { strip_auto_increment(&c) }))))
                })
                .buffered(4)
                .try_collect()
                .await?;
            let (mut tables, mut views) = (vec![], vec![]);
            for (is_view, stmt) in got {
                if is_view {
                    views.extend(stmt);
                } else {
                    tables.extend(stmt);
                }
            }
            // foreign keys stay inside their tables: with the checks off, the tables can come in any order
            if !tables.is_empty() {
                tables.insert(0, "SET FOREIGN_KEY_CHECKS = 0;".into());
                tables.push("SET FOREIGN_KEY_CHECKS = 1;".into());
            }
            let routines = cat(
                pool,
                "select cast(ROUTINE_NAME as char), cast(ROUTINE_TYPE as char) from information_schema.ROUTINES where ROUTINE_SCHEMA = ? order by ROUTINE_NAME",
                &[s],
            )
            .await?;
            let got: Vec<(String, String)> = futures_util::stream::iter(routines)
                .map(|r| async move {
                    let (name, ty) = (col(&r, 0), col(&r, 1));
                    let stmt = my_routine(pool, conn, s, &ty, &name).await?;
                    Ok::<_, String>((ty, stmt))
                })
                .buffered(4)
                .try_collect()
                .await?;
            let (mut functions, mut procedures) = (vec![], vec![]);
            for (ty, stmt) in got {
                if ty == "FUNCTION" {
                    functions.push(stmt)
                } else {
                    procedures.push(stmt)
                }
            }
            let names = first_col(
                cat(
                    pool,
                    "select cast(TRIGGER_NAME as char) from information_schema.TRIGGERS where TRIGGER_SCHEMA = ? order by EVENT_OBJECT_TABLE, ACTION_ORDER",
                    &[s],
                )
                .await?,
            );
            let got: Vec<Option<String>> = futures_util::stream::iter(names)
                .map(|name| async move {
                    let create = my_show(pool, &format!("SHOW CREATE TRIGGER {}.{}", q(s), q(&name)), 2).await.map_err(fail)?;
                    Ok::<_, String>(create.map(|c| with_semicolon(&strip_definer(&c))))
                })
                .buffered(4)
                .try_collect()
                .await?;
            let triggers: Vec<String> = got.into_iter().flatten().collect();
            let parts = [("Tables", tables), ("Views", views), ("Functions", functions), ("Procedures", procedures), ("Triggers", triggers)];
            Ok(script(
                vec![format!("{} / {s}", conn.name)],
                Some(("Tables", "Foreign key checks are off while it runs, so the tables can come in any order.")),
                &parts,
                "As SHOW CREATE gives each, without AUTO_INCREMENT values and DEFINERs.",
            ))
        }
    }
}

// ---------- SQLite ----------

const LITE_SRC: &str = "As SQLite keeps it in sqlite_schema.";

/// SQLite: each object's statement as it was written, from the schema table (sqlite_master: its older name, which
/// every version still reads). One table comes with its indexes and triggers.
async fn lite_ddl(pool: &Pool, conn: &Conn, s: &str, target: &DdlTarget) -> Result<Ddl, String> {
    let from = format!("select type, name, sql from {}.sqlite_master where sql is not null and name not like 'sqlite_%'", quote_ident(conn.engine, s));
    let (name, rows) = match target {
        DdlTarget::Routine { .. } => return Err("SQLite has no functions or procedures.".into()),
        DdlTarget::Table { name } => (
            name,
            cat(pool, &format!("{from} and tbl_name = ?1 and type in ('table', 'index', 'trigger') order by case type when 'table' then 0 when 'index' then 1 else 2 end, rowid"), &[name]).await?,
        ),
        DdlTarget::View { name } => (name, cat(pool, &format!("{from} and type = 'view' and name = ?1"), &[name]).await?),
        DdlTarget::Schema | DdlTarget::Database => {
            let rows = cat(pool, &format!("{from} order by rowid"), &[]).await?;
            let of = |ty: &str| -> Vec<String> { rows.iter().filter(|r| col(r, 0) == ty).map(|r| with_semicolon(&col(r, 2))).collect() };
            let parts = [("Tables", of("table")), ("Indexes", of("index")), ("Views", of("view")), ("Triggers", of("trigger"))];
            return Ok(script(vec![format!("{} / {s}", conn.name)], None, &parts, LITE_SRC));
        }
    };
    if !rows.first().is_some_and(|r| col(r, 1) == *name) {
        return Err(gone(s, name));
    }
    let mut stmts: Vec<String> = rows.iter().map(|r| with_semicolon(&col(r, 2))).collect();
    stmts[0] = format!("-- {} / {s}.{name}\n{}", conn.name, stmts[0]);
    Ok(one(&stmts, LITE_SRC))
}
