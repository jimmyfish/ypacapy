//! Show DDL on SQL Server (T28). SQL Server has no SHOW CREATE, so a table is rebuilt from sys.* the way SSMS's
//! Script as does it: columns, keys, checks, foreign keys, then its other indexes (no storage options, no grants, no
//! extended properties). A view, function, procedure or trigger is its text as sys.sql_modules keeps it, each followed
//! by GO: CREATE VIEW and CREATE PROCEDURE must start a batch, and the console splits at GO lines. Catalog reads
//! only, never a row.

use super::*;
use crate::db::ddl::{one, Script};

const TABLE_SOURCE: &str = "Rebuilt from the catalog: columns, keys, checks, indexes.";
const MODULE_SOURCE: &str = "As SQL Server keeps it in sys.sql_modules.";
const SCRIPT_SOURCE: &str = "Rebuilt from the catalog.";

/// Schemas every database has already: a script doesn't create them
const BUILT_IN: [&str; 4] = ["dbo", "guest", "sys", "INFORMATION_SCHEMA"];

/// What sys.objects calls the modules a schema's script holds, by part, in the order they run
const MODULE_PARTS: [(&str, &[&str]); 4] = [("Views", &["V"]), ("Functions", &["FN", "IF", "TF"]), ("Procedures", &["P"]), ("Triggers", &["TR"])];

/// A name in brackets, a `]` in it doubled
fn q(name: &str) -> String {
    format!("[{}]", name.replace(']', "]]"))
}

/// SQL Server keeps a check's or computed column's text in parentheses already: "([qty]>(0))"
fn paren(def: &str) -> String {
    if def.starts_with('(') && def.ends_with(')') {
        def.to_string()
    } else {
        format!("({def})")
    }
}

/// Which objects a read covers: a condition on an object id column (`{id}` in it), and its binds
struct Scope<'a> {
    cond: &'static str,
    binds: Vec<&'a str>,
}

impl<'a> Scope<'a> {
    fn object(schema: &'a str, name: &'a str) -> Self {
        Scope { cond: "{id} = object_id(quotename(@P1) + '.' + quotename(@P2))", binds: vec![schema, name] }
    }
    fn schema(schema: &'a str) -> Self {
        Scope { cond: "{id} in (select object_id from sys.objects where schema_id = schema_id(@P1))", binds: vec![schema] }
    }
    /// every schema but SQL Server's own
    fn database() -> Self {
        Scope {
            cond: "{id} in (select object_id from sys.objects where is_ms_shipped = 0 and schema_name(schema_id) not in ('sys', 'INFORMATION_SCHEMA'))",
            binds: vec![],
        }
    }
    fn on(&self, id: &str) -> String {
        self.cond.replace("{id}", id)
    }
}

/// One table as the catalog describes it, ready to write out
struct Table {
    id: String,
    schema: String,
    name: String,
    /// its columns' lines, then its primary key, unique and check constraints'
    lines: Vec<String>,
    /// "constraint [fk] foreign key (…) references [s].[t] (…) on delete cascade", without the table
    fks: Vec<String>,
    /// its other indexes' create statements
    indexes: Vec<String>,
}

impl Table {
    fn full(&self) -> String {
        format!("{}.{}", q(&self.schema), q(&self.name))
    }

    /// create table, its foreign keys inside when `fks` (one table alone), then its indexes
    fn create(&self, fks: bool) -> String {
        let mut lines = self.lines.clone();
        if fks {
            lines.extend(self.fks.iter().map(|f| format!("    {f}")));
        }
        let mut out = format!("create table {} (\n{}\n);", self.full(), lines.join(",\n"));
        for i in &self.indexes {
            out.push('\n');
            out.push_str(i);
        }
        out
    }

    /// Its foreign keys as alter table statements, for a script that makes every table first
    fn alters(&self) -> Vec<String> {
        self.fks.iter().map(|f| format!("alter table {} add {f};", self.full())).collect()
    }
}

/// The tables `scope` covers, each with its columns, constraints, foreign keys and indexes: a handful of catalog
/// reads, whatever the number of tables
async fn tables(open: &SOpen, scope: &Scope<'_>) -> Result<Vec<Table>, String> {
    let b = &scope.binds;
    let list = catalog(
        open,
        &format!(
            "select t.object_id, schema_name(t.schema_id), t.name from sys.tables t where {} and t.is_ms_shipped = 0 order by 2, 3",
            scope.on("t.object_id")
        ),
        b,
    )
    .await?;
    let mut out: Vec<Table> =
        list.iter().map(|r| Table { id: col(r, 0), schema: col(r, 1), name: col(r, 2), lines: vec![], fks: vec![], indexes: vec![] }).collect();
    if out.is_empty() {
        return Ok(out);
    }
    let at: std::collections::HashMap<String, usize> = out.iter().enumerate().map(|(i, t)| (t.id.clone(), i)).collect();
    let of = |r: &[Option<String>]| at.get(&col(r, 0)).copied();

    // a user-defined type goes by its schema; the collation only when it isn't the database's
    let cols = catalog(
        open,
        &format!(
            "select c.object_id, c.name, case when t.is_user_defined = 1 then quotename(schema_name(t.schema_id)) + '.' + quotename(t.name) else {TYPE_OF} end, \
             c.is_nullable, c.is_identity, convert(nvarchar(40), ic.seed_value), convert(nvarchar(40), ic.increment_value), cc.definition, cc.is_persisted, \
             case when c.collation_name <> convert(sysname, databasepropertyex(db_name(), 'Collation')) then c.collation_name end, \
             dc.name, dc.definition, c.is_rowguidcol, c.is_sparse \
             from sys.columns c join sys.types t on t.user_type_id = c.user_type_id \
             left join sys.identity_columns ic on ic.object_id = c.object_id and ic.column_id = c.column_id \
             left join sys.computed_columns cc on cc.object_id = c.object_id and cc.column_id = c.column_id \
             left join sys.default_constraints dc on dc.object_id = c.default_object_id \
             where {} order by c.object_id, c.column_id",
            scope.on("c.object_id")
        ),
        b,
    )
    .await?;
    // the names line up within a table
    let mut width: std::collections::HashMap<String, usize> = Default::default();
    for r in &cols {
        let w = width.entry(col(r, 0)).or_default();
        *w = (*w).max(q(&col(r, 1)).chars().count());
    }
    for r in &cols {
        let Some(i) = of(r) else { continue };
        let on = |k: usize| col(r, k) == "1";
        let w = width.get(&col(r, 0)).copied().unwrap_or(0);
        let mut l = format!("    {:<w$} ", q(&col(r, 1)));
        if let Some(def) = r.get(7).cloned().flatten() {
            l.push_str(&format!("as {}", paren(&def)));
            if on(8) {
                l.push_str(" persisted");
                if !on(3) {
                    l.push_str(" not null");
                }
            }
        } else {
            l.push_str(&col(r, 2));
            if on(13) {
                l.push_str(" sparse");
            }
            if let Some(c) = r.get(9).cloned().flatten() {
                l.push_str(&format!(" collate {c}"));
            }
            if on(4) {
                l.push_str(&format!(" identity({}, {})", col(r, 5), col(r, 6)));
            }
            if on(12) {
                l.push_str(" rowguidcol");
            }
            l.push_str(if on(3) { " null" } else { " not null" });
            if let Some(d) = r.get(11).cloned().flatten() {
                l.push_str(&format!(" constraint {} default {d}", q(&col(r, 10))));
            }
        }
        out[i].lines.push(l);
    }

    // primary key first, then unique constraints, one row per key column
    let keys = catalog(
        open,
        &format!(
            "select kc.parent_object_id, kc.name, rtrim(kc.type), lower(i.type_desc), quotename(c.name) + case when ic.is_descending_key = 1 then ' desc' else ' asc' end \
             from sys.key_constraints kc join sys.indexes i on i.object_id = kc.parent_object_id and i.index_id = kc.unique_index_id \
             join sys.index_columns ic on ic.object_id = i.object_id and ic.index_id = i.index_id and ic.key_ordinal > 0 \
             join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id \
             where {} order by kc.parent_object_id, case rtrim(kc.type) when 'PK' then 0 else 1 end, kc.name, ic.key_ordinal",
            scope.on("kc.parent_object_id")
        ),
        b,
    )
    .await?;
    for (h, c) in grouped(&keys, 2, 4) {
        let Some(i) = of(h) else { continue };
        let kind = if col(h, 2) == "PK" { "primary key" } else { "unique" };
        out[i].lines.push(format!("    constraint {} {kind} {} ({})", q(&col(h, 1)), col(h, 3), c.join(", ")));
    }

    let checks = catalog(
        open,
        &format!("select parent_object_id, name, definition from sys.check_constraints where {} order by parent_object_id, name", scope.on("parent_object_id")),
        b,
    )
    .await?;
    for r in &checks {
        let Some(i) = of(r) else { continue };
        out[i].lines.push(format!("    constraint {} check {}", q(&col(r, 1)), paren(&col(r, 2))));
    }

    // one row per column pair, in key order; no action is SQL Server's default, so it isn't written
    let fks = catalog(
        open,
        &format!(
            "select fk.parent_object_id, fk.name, quotename(schema_name(r.schema_id)) + '.' + quotename(r.name), \
             case when fk.delete_referential_action = 0 then '' else ' on delete ' + lower(replace(fk.delete_referential_action_desc, '_', ' ')) end \
             + case when fk.update_referential_action = 0 then '' else ' on update ' + lower(replace(fk.update_referential_action_desc, '_', ' ')) end, \
             quotename(pc.name), quotename(rc.name) \
             from sys.foreign_keys fk join sys.objects r on r.object_id = fk.referenced_object_id \
             join sys.foreign_key_columns fc on fc.constraint_object_id = fk.object_id \
             join sys.columns pc on pc.object_id = fc.parent_object_id and pc.column_id = fc.parent_column_id \
             join sys.columns rc on rc.object_id = fc.referenced_object_id and rc.column_id = fc.referenced_column_id \
             where {} order by fk.parent_object_id, fk.name, fc.constraint_column_id",
            scope.on("fk.parent_object_id")
        ),
        b,
    )
    .await?;
    for ((h, from), (_, to)) in grouped(&fks, 2, 4).into_iter().zip(grouped(&fks, 2, 5)) {
        let Some(i) = of(h) else { continue };
        out[i].fks.push(format!("constraint {} foreign key ({}) references {} ({}){}", q(&col(h, 1)), from.join(", "), col(h, 2), to.join(", "), col(h, 3)));
    }

    // the indexes no constraint stands for; a clustered columnstore one has no column list
    let idx = catalog(
        open,
        &format!(
            "select i.object_id, i.name, i.type, lower(i.type_desc), i.is_unique, i.filter_definition, ic.is_included_column, \
             quotename(c.name) + case when ic.is_included_column = 1 or i.type in (5, 6) then '' when ic.is_descending_key = 1 then ' desc' else ' asc' end \
             from sys.indexes i left join (sys.index_columns ic join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id) \
             on ic.object_id = i.object_id and ic.index_id = i.index_id \
             where {} and i.type > 0 and i.is_primary_key = 0 and i.is_unique_constraint = 0 and i.is_hypothetical = 0 \
             order by i.object_id, i.name, ic.is_included_column, ic.key_ordinal, ic.index_column_id",
            scope.on("i.object_id")
        ),
        b,
    )
    .await?;
    let mut start = 0;
    while start < idx.len() {
        let h = &idx[start];
        let end = start + idx[start..].iter().take_while(|r| r[..2] == h[..2]).count();
        let rows = &idx[start..end];
        start = end;
        let Some(i) = of(h) else { continue };
        let on = format!("{}.{}", q(&out[i].schema), q(&out[i].name));
        let name = q(&col(h, 1));
        let cols = |inc: bool| -> Vec<String> { rows.iter().filter(|r| (col(r, 6) == "1") == inc).map(|r| col(r, 7)).filter(|c| !c.is_empty()).collect() };
        let filter = r_some(col(h, 5)).map(|f| format!(" where {f}")).unwrap_or_default();
        let stmt = match col(h, 2).as_str() {
            "1" | "2" => {
                let unique = if col(h, 4) == "1" { "unique " } else { "" };
                let include = cols(true);
                let include = if include.is_empty() { String::new() } else { format!(" include ({})", include.join(", ")) };
                format!("create {unique}{} index {name} on {on} ({}){include}{filter};", col(h, 3), cols(false).join(", "))
            }
            "5" => format!("create clustered columnstore index {name} on {on};"),
            "6" => {
                let all: Vec<String> = rows.iter().map(|r| col(r, 7)).filter(|c| !c.is_empty()).collect();
                format!("create nonclustered columnstore index {name} on {on} ({}){filter};", all.join(", "))
            }
            // xml, spatial, hash, json and vector indexes need more than these columns say
            _ => format!("-- {name}: {} index, not scripted", col(h, 3)),
        };
        out[i].indexes.push(stmt);
    }
    Ok(out)
}

fn r_some(s: String) -> Option<String> {
    Some(s).filter(|s| !s.is_empty())
}

/// One view's, function's, procedure's or trigger's text
struct Module {
    schema: String,
    name: String,
    /// "V", "FN", "IF", "TF", "P", "TR"
    kind: String,
    /// None: encrypted, or no VIEW DEFINITION on it
    definition: Option<String>,
}

impl Module {
    /// Its text and a GO line, or a comment when SQL Server won't give the text
    fn statement(&self) -> String {
        match &self.definition {
            Some(d) => format!("{}\nGO", d.trim_start_matches(['\r', '\n']).trim_end()),
            None => format!("-- {}.{}: encrypted or no rights to read it", self.schema, self.name),
        }
    }
}

/// The modules `scope` covers of these kinds, in the order they were made (a view on a view comes after it)
async fn modules(open: &SOpen, scope: &Scope<'_>, kinds: &[&str]) -> Result<Vec<Module>, String> {
    let kinds = kinds.iter().map(|k| format!("'{k}'")).collect::<Vec<_>>().join(", ");
    let rows = catalog(
        open,
        &format!(
            "select schema_name(o.schema_id), o.name, rtrim(o.type), m.definition from sys.objects o left join sys.sql_modules m on m.object_id = o.object_id \
             where {} and o.type in ({kinds}) and o.is_ms_shipped = 0 order by o.create_date, o.object_id",
            scope.on("o.object_id")
        ),
        &scope.binds,
    )
    .await?;
    Ok(rows.into_iter().map(|r| Module { schema: col(&r, 0), name: col(&r, 1), kind: col(&r, 2), definition: r.get(3).cloned().flatten() }).collect())
}

/// Show DDL on SQL Server: a table rebuilt from the catalog, a module's own text, or a schema's (the database's) script
pub(super) async fn ddl(state: &DbState, conn: &Conn, database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
    let open = state.open::<SOpen>(conn, database).await?;
    let db = match Some(database.trim()).filter(|d| !d.is_empty()).map(String::from).or_else(|| trimmed(&conn.database)) {
        Some(d) => d,
        None => first(&catalog(&open, "select db_name()", &[]).await?),
    };
    let head = |name: &str| format!("-- {} / {db} / {schema}.{name}", conn.name);
    let gone = |name: &str| format!("{schema}.{name} isn't there, or you can't see it.");
    let module = |m: Vec<Module>, name: &str| -> Result<Ddl, String> {
        let stmts: Vec<String> = m.iter().map(|m| format!("{}\n{}", head(name), m.statement())).collect();
        if stmts.is_empty() {
            return Err(gone(name));
        }
        Ok(one(&stmts, MODULE_SOURCE))
    };
    match target {
        DdlTarget::Table { name } => {
            let scope = Scope::object(schema, name);
            match tables(&open, &scope).await?.pop() {
                Some(t) => Ok(one(&[format!("{}\n{}", head(name), t.create(true))], TABLE_SOURCE)),
                // the tree lists views with the tables
                None => module(modules(&open, &scope, &["V"]).await?, name),
            }
        }
        DdlTarget::View { name } => module(modules(&open, &Scope::object(schema, name), &["V"]).await?, name),
        DdlTarget::Routine { name } => module(modules(&open, &Scope::object(schema, name), &["FN", "IF", "TF", "P"]).await?, name),
        DdlTarget::Schema => {
            let scope = Scope::schema(schema);
            script(&open, &scope, format!("{} / {db} / {schema}", conn.name), &[]).await
        }
        DdlTarget::Database => {
            let schemas = first_col(
                catalog(
                    &open,
                    "select name from sys.schemas where schema_id < 16384 and name not in ('sys', 'INFORMATION_SCHEMA', 'guest') order by name",
                    &[],
                )
                .await?,
            );
            let which = if schemas.len() > 4 { format!("{} schemas", schemas.len()) } else { format!("schemas {}", schemas.join(", ")) };
            let made: Vec<String> = schemas.iter().filter(|s| !BUILT_IN.contains(&s.as_str())).map(|s| format!("create schema {};\nGO", q(s))).collect();
            script(&open, &Scope::database(), format!("{} / {db}, {which}", conn.name), &made).await
        }
    }
}

/// A schema's or the database's script: its schemas (`made`), the tables with their indexes, the foreign keys after
/// every table, then views, functions, procedures and triggers
async fn script(open: &SOpen, scope: &Scope<'_>, title: String, made: &[String]) -> Result<Ddl, String> {
    let tables = tables(open, scope).await?;
    let mods = modules(open, scope, &["V", "FN", "IF", "TF", "P", "TR"]).await?;
    let fks: Vec<String> = tables.iter().flat_map(Table::alters).collect();
    let mut head = vec![title];
    if !fks.is_empty() {
        head.push("Foreign keys come after every table, so this runs top to bottom on an empty database.".into());
    }
    let mut s = Script::new(&head);
    s.part("Schemas", made);
    s.part("Tables", &tables.iter().map(|t| t.create(false)).collect::<Vec<_>>());
    s.part("Foreign keys", &fks);
    // the tables' statements don't end in GO: the first module starts a batch of its own
    let mut first = true;
    for (label, kinds) in MODULE_PARTS {
        let mut stmts: Vec<String> = mods.iter().filter(|m| kinds.contains(&m.kind.as_str())).map(Module::statement).collect();
        if let Some(f) = stmts.first_mut().filter(|_| first) {
            *f = format!("GO\n{f}");
            first = false;
        }
        s.part(label, &stmts);
    }
    Ok(s.finish(SCRIPT_SOURCE))
}
