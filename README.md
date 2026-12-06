<div align="center">

<img src="app-icon.svg" alt="ypacapy icon: a capybara with a yuzu, soaking in a database cylinder" width="128" height="128" />

# ypacapy

**A database client with the temperament of a capybara.**

Calm. Local. Unbothered. Sits in the hot spring with your databases and asks nothing of you.
PostgreSQL, MySQL/MariaDB, SQLite, SQL Server, CockroachDB, ClickHouse, DuckDB, Cassandra, MongoDB, Redis, Elasticsearch, OpenSearch and Qdrant, on a small Rust core.

<sub><i>Read it backwards. Still ypacapy. Still a capybara.</i></sub>

[![Latest release](https://img.shields.io/github/v/release/jimmyfish/ypacapy?style=for-the-badge&logo=github&label=release&color=1abc9c)](https://github.com/jimmyfish/ypacapy/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/jimmyfish/ypacapy/release.yml?style=for-the-badge&logo=githubactions&logoColor=white&label=build)](https://github.com/jimmyfish/ypacapy/actions/workflows/release.yml)
[![Downloads](https://img.shields.io/github/downloads/jimmyfish/ypacapy/total?style=for-the-badge&logo=apple&logoColor=white&color=34495e)](https://github.com/jimmyfish/ypacapy/releases)

[![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon%20%2B%20Intel-000000?style=flat-square&logo=apple&logoColor=white)](https://github.com/jimmyfish/ypacapy/releases/latest)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24c8db?style=flat-square&logo=tauri&logoColor=white)](https://v2.tauri.app)
[![Rust](https://img.shields.io/badge/Rust-core-b7410e?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![React](https://img.shields.io/badge/React-18-61dafb?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-supported-336791?style=flat-square&logo=postgresql&logoColor=white)](#what-it-does)
[![MySQL](https://img.shields.io/badge/MySQL%20%2F%20MariaDB-supported-00758f?style=flat-square&logo=mysql&logoColor=white)](#what-it-does)
[![SQLite](https://img.shields.io/badge/SQLite-supported-003b57?style=flat-square&logo=sqlite&logoColor=white)](#what-it-does)
[![SQL Server](https://img.shields.io/badge/SQL%20Server-supported-cc2927?style=flat-square)](#sql-server)
[![MongoDB](https://img.shields.io/badge/MongoDB-supported-47a248?style=flat-square&logo=mongodb&logoColor=white)](#mongodb)
[![Redis](https://img.shields.io/badge/Redis-supported-dc382d?style=flat-square&logo=redis&logoColor=white)](#redis)
[![Elasticsearch](https://img.shields.io/badge/Elasticsearch%20%2F%20OpenSearch-supported-e67e22?style=flat-square&logo=elasticsearch&logoColor=white)](#elasticsearch-and-opensearch)
[![CockroachDB](https://img.shields.io/badge/CockroachDB-supported-6933ff?style=flat-square)](#cockroachdb)
[![Qdrant](https://img.shields.io/badge/Qdrant-supported-9b59b6?style=flat-square)](#qdrant)
[![ClickHouse](https://img.shields.io/badge/ClickHouse-supported-f1c40f?style=flat-square&logo=clickhouse&logoColor=black)](#clickhouse)
[![DuckDB](https://img.shields.io/badge/DuckDB-supported-fff100?style=flat-square&logo=duckdb&logoColor=black)](#duckdb)
[![Cassandra](https://img.shields.io/badge/Cassandra%20%2F%20ScyllaDB-supported-1287b1?style=flat-square&logo=apachecassandra&logoColor=white)](#cassandra)
[![Telemetry](https://img.shields.io/badge/telemetry-none-2ecc71?style=flat-square)](#why-another-database-client)
[![count(*)](https://img.shields.io/badge/count(*)-never%20on%20its%20own-e67e22?style=flat-square)](#why-another-database-client)
[![Capybara](https://img.shields.io/badge/capybara-unbothered-9b59b6?style=flat-square)](#why-another-database-client)

[**Download**](https://github.com/jimmyfish/ypacapy/releases/latest) · [What it does](#what-it-does) · [ER diagrams](#er-diagrams) · [The write guard](#the-write-guard) · [Shortcuts](#shortcuts) · [Hack on it](#hack-on-it) · [Changelog](CHANGELOG.md)

<br />

<img src="docs/assets/ypacapy-window.svg" alt="Three stacked ypacapy windows: at the back, a revenue-by-city query with its results; in the middle, the orders table in the dark theme with a WHERE filter; in front, Home with connections grouped into Production, Staging and Local" width="100%" />

</div>

---

## <img src="docs/assets/icons/circle-help.svg" width="24" height="24" align="top" alt="" /> Why another database client?

Because you opened a database client to look at *one* table and it counted every row of a 400-million-row table to draw the sidebar, while your DBA watched. Not cute.

ypacapy goes the other way:

- <img src="docs/assets/icons/feather.svg" width="18" height="18" align="top" alt="" /> **Tiny.** Uses the webview macOS already ships instead of bundling a browser. The heavy lifting is Rust (`sqlx`, `sqlparser`, `tokio`, the official MongoDB driver and `redis-rs`).
- <img src="docs/assets/icons/hard-drive.svg" width="18" height="18" align="top" alt="" /> **Local. Like, actually local.** No account, no cloud sync, no telemetry. Settings and connections are TOML files in `~/.config/ypacapy`. Passwords live in the macOS Keychain.
- <img src="docs/assets/icons/zap.svg" width="18" height="18" align="top" alt="" /> **Quiet on your server.** ypacapy runs only catalog lookups and limited reads on its own. Row counts are planner estimates, never `count(*)`. Redis keys are read with `SCAN`, never `KEYS`. The only timer is the heartbeat (`select 1` every 30 s, and you can turn it off). Everything else is a query *you* typed, and the console history shows every statement it sends.
- <img src="docs/assets/icons/shield-check.svg" width="18" height="18" align="top" alt="" /> **Hard to fat-finger.** A per-connection write guard asks before `DELETE`, `DROP`, `deleteMany`, `FLUSHDB` and friends: a confirm, or your passphrase or Touch ID on the connections that matter.
- <img src="docs/assets/icons/users.svg" width="18" height="18" align="top" alt="" /> **A party of one.** No team plans, no shared workspaces, no presence avatars. Just you and a capybara in the onsen.

## <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Get it

1. Grab the `.dmg` for your Mac (Apple Silicon or Intel) from the [latest release](https://github.com/jimmyfish/ypacapy/releases/latest).
2. Drag ypacapy into Applications.
3. The app is ad-hoc signed (no Apple Developer ID), so macOS will side-eye it on first launch. Calm it down once with:

   ```sh
   xattr -cr /Applications/ypacapy.app
   ```

After that, the app updates itself. A little chip shows up in the title strip when a new version lands.

## <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does

### <img src="docs/assets/icons/folder-tree.svg" width="20" height="20" align="top" alt="" /> Connections and the schema tree

- **PostgreSQL, MySQL/MariaDB and SQLite**, one async driver family (`sqlx`). Column types come from each driver's own result metadata.
- **CockroachDB** on the PostgreSQL driver, with its own catalog reads, Cancel and retry error. See [CockroachDB](#cockroachdb) below.
- **ClickHouse** over its HTTP interface, with read progress, `KILL QUERY` for Cancel and a read-only grid. See [ClickHouse](#clickhouse) below.
- **DuckDB** files on this Mac, opened in-process, with grid edits, the column editor, ER diagrams, a progress estimate, an interrupt for Cancel and extensions only when asked. See [DuckDB](#duckdb) below.
- **Cassandra** (and ScyllaDB) over CQL's native protocol, with pages by paging state, keyspaces in the tree and a read-only grid. See [Cassandra](#cassandra) below.
- **SQL Server** (and Azure SQL) through its own TDS driver (`tiberius`), with the same tree, tabs, grid and console as the other SQL engines. See [SQL Server](#sql-server) below.
- **MongoDB, Redis, Elasticsearch, OpenSearch and Qdrant** too, each with its own sidebar, tabs and console. See [MongoDB](#mongodb), [Redis](#redis), [Elasticsearch and OpenSearch](#elasticsearch-and-opensearch) and [Qdrant](#qdrant) below.
- **Home** shows connections as coloured tiles, in named groups you can fold, rename or ungroup. Pin one to the top (Pin to top in its menu, or drag it onto Pinned) and it sits above every group while staying in its own. `⌘F` finds one, `Enter` opens it.
- **Per connection:** SSL mode (`disable` through `verify-full`, with a CA file), connect timeout, PostgreSQL `application_name`, and its own row limit, statement timeout, warnings, history and heartbeat. Test checks it before you save. Open Settings from a connection's tab and that connection's own Security and Queries come first, above the app-wide ones under Global.
- **Schema tree:** databases, schemas, tables, views, materialized views, foreign tables and functions. Each schema loads when you expand it and stays cached until Refresh. Pick the database and schema from the context picker.
- **Open tabs come back.** Each connection's tabs, including unsaved SQL, are restored the next time you open it. Pin a tab (right-click it) to keep it at the left of the row; pinned table tabs come back too, with their `WHERE` filter and order. Tabs take the connection's colour, so prod doesn't have to look like staging.
- **Tidy the tab row.** Drag a tab to move it (`Esc` puts it back). Right-click for Close other tabs, Close tabs to the right or Close tabs to the left. Pinned tabs stay open, and one ask covers any unsaved work.

### <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> The SQL console

- `⌘↵` runs the selection, or with nothing selected the statement the cursor is in (up to the next `;`). `⇧⌘↵` runs the whole editor. Several statements in one run? Fine.
- **Autocomplete** for tables, aliases and columns. It reuses the schema tree you already loaded and reads a table's columns once, the first time a statement names it. Keystrokes never hit the database.
- **Format** (via `sql-formatter`) and `⌘/` to comment lines. Both stay on the native undo stack, so `⌘Z` behaves.
- **Row limit** (100 by default) is added to a query that has no `LIMIT` of its own. When it can't be added, ypacapy keeps at most 10,000 rows of a result set. When it was added, Next and Previous page through the rest: the same query again with an offset, kept out of History.
- **Fold a pane away.** The chevron on the title line folds the editor, the one on the Results strip folds the results, or drag the divider to an edge. Drag it back, or click the chevron, and the pane comes back at its old size. A run opens folded results.
- **Cancel** and the statement timeout (30 s by default) stop the query on the server too (`pg_cancel_backend`, `KILL QUERY`), so nothing keeps grinding after you've given up on it.
- **Console history** (`⌘J`): a bar under every tab lists each statement sent to the connection, yours and ypacapy's own (table reads, saves, the schema tree, autocomplete, the heartbeat), with its result and time. Filter by who sent it, errors or text. A row opens to its outcome and the whole statement, coloured and numbered, with the error under it; open any one in a console. It's kept in memory until ypacapy quits, the last 1,000 per connection (Settings › Console history: `-1` keeps all, `0` turns it off), and Redis passwords are masked.
- **Task manager** (`⌥⌘A`) lists what ypacapy is running on every open connection, how long each has run, and a Stop for each one. A chip in the title strip counts the running queries. It reads only ypacapy's own tabs and never asks the server.
- **Errors read like your database's own client**, with `LINE n:` and a caret under the spot. Lost the connection? It says so and offers Reconnect.
- `CREATE`, `ALTER` or `DROP` reloads the schema tree by itself.

### <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Results, tables and editing

- **Result grid:** sort, frozen primary-key columns, typed cells (numbers, timestamps, booleans as True / False, coloured JSON, bytes), a cell inspector, and `⌘C`.
- **Export** rows as CSV, JSON, Markdown table or plain text.
- **Edit in place.** A result that reads one table plainly (no join, group, union or distinct), with its full primary key, can be edited. Type over a cell (a PostgreSQL enum picks from its values), `⌘⌫` a row, then `⌘S`. All changes go in one transaction, one `UPDATE` or `DELETE` per row keyed by the primary key. If any statement touches more or fewer than one row, the whole thing rolls back, and the row it stopped on turns red with the database's message.
- **Table tabs:** rows with a `WHERE` filter, `ORDER BY` from a click on a column head, and paging (pick the rows per page right in the pager), plus the table's columns, indexes and foreign keys from the catalog. Edit the columns in place (rename, type, nullable, default, add, drop), review the `ALTER` SQL, then apply it through the write guard.

### <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> SQL Server

- **Connect** with a host and port (1433), a named instance (`host\SQLEXPRESS`, found through SQL Browser when there's no port), or by pasting an ADO connection string. SQL login, Encrypt off, on, or on without checking the certificate (a local server's self-signed one), a CA file, an application name and read-only intent for an availability group's readable secondary. Azure SQL's redirect is followed. The Database field is where a session starts, not a limit: `USE` and the picker move to any database the login can open.
- **Schema tree:** databases (system ones last), schemas, then tables with row estimates from `sys.partitions`, views, procedures and functions. Never a `count(*)`.
- **T-SQL in the console.** `GO` splits a script into batches (`GO 5` runs one five times), and the first error stops the run. More than one result set from a run, or from one `EXEC`, shows as Result 1, Result 2, … Messages has the `PRINT` lines, `(n rows affected)`, and ypacapy's own notes in grey.
- **Row limit as `top`.** A select with no `top` or `offset` of its own gets `top (100)`. Next adds `offset … rows fetch next 100 rows only`, which SQL Server only takes after an `order by`, so a query without one stops at its first page and says why. An `EXEC` runs as written, keeping up to 10,000 rows of each result set.
- **Cancel** sends a TDS attention signal on the query's own connection: no second connection, no `KILL` permission. SQL Server stops the statement and rolls it back. If it doesn't answer within 5 s, ypacapy closes that connection. The statement timeout stops it the same way.
- **Errors** read as SSMS prints them (`Msg 208, Level 16, State 1, Line 2`), with the line counted from the top of your script, and the batch when there are several.
- **Edits, columns and diagrams** as on the other SQL engines: grid changes in one transaction with `xact_abort on`, column changes through `ALTER TABLE` and `sp_rename` (a column's default constraint is found and dropped first), and ER diagrams from `sys.foreign_keys`, across schemas.

### <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> CockroachDB

- **Connect** with a host and port (26257), a CockroachDB Cloud address, or a pasted `postgresql://` URL: port 26257, a `cockroachlabs.cloud` host or `cockroachdb://` picks CockroachDB. Sign in with a password, or with a client certificate and key on a self-hosted secure cluster. CockroachDB Cloud wants SSL mode Verify full; a local `--insecure` cluster wants Disable.
- **Same as PostgreSQL** for the tree, console, grid, edits, column editor and ER diagrams: CockroachDB speaks its wire protocol. `crdb_internal` stays out of the schema list, and a table without a primary key shows its hidden `rowid`. `int8` ids from `unique_rowid()` keep every digit.
- **Row estimates** come from `SHOW TABLES`, CockroachDB's table statistics. A table it hasn't collected statistics for yet shows none. Never a `count(*)`.
- **Cancel** and the statement timeout send `CANCEL QUERIES` for the run's session from a second connection (there's no `pg_cancel_backend`). Cancelling your own query needs no extra privilege.
- **Retry errors.** When another transaction wrote the same rows first, CockroachDB rolls yours back with `40001`. The error says so and offers Run again; ypacapy never re-runs a write on its own.
- **`SHOW` statements** (`show ranges from table orders`, `select … from [show jobs]`) run as written, with no row limit added. Column changes run without `BEGIN`/`COMMIT`, since CockroachDB won't take some schema changes inside a transaction.

### <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> ClickHouse

- **Connect** over ClickHouse's HTTP interface: a host and port (8123, or 8443 with TLS), a ClickHouse Cloud address, or a pasted `http(s)://user@host:8123/?database=db` URL (port 8123 or 8443, or a `clickhouse.cloud` host, picks ClickHouse). User defaults to `default`. TLS off, on, or on without checking the certificate, with a CA file. Point it at the native port (9000) and Test says so and offers 8123.
- **Databases are the tree's top level**, as on MySQL: tables with row counts from `system.tables` (marked `~`, never a `count(*)`), views, materialized views, dictionaries and SQL functions. Pick the database from the query line.
- **Read progress.** While a query runs, the result area shows rows read of the rows ClickHouse expects to read, with a bar, from the progress lines in its HTTP response. Once done, the meta line says how much it read (`read 182M rows`) and Messages has the rows and bytes.
- **Row limit as a setting.** A select with no `LIMIT` of its own gets ClickHouse's `limit` setting, so it works on queries ypacapy's parser can't read (`quantile(0.95)(x)`, `SETTINGS`, `LIMIT n BY`). `LIMIT n BY` caps each group, so it doesn't count as the query's own limit.
- **Every digit kept.** `UInt64`, `Int128`, `Decimal` and friends come over as text, so ids past 2^53 aren't rounded. Arrays, maps and tuples show as compact JSON.
- **Cancel** sends `KILL QUERY` for the query's own id on a second request. The statement timeout goes to ClickHouse as `max_execution_time`, so it stops the query itself; ypacapy kills it too if it doesn't answer 5 s later.
- **Sessions.** One run is one ClickHouse session, so a `SET` holds for the statements after it in the same run.
- **Read only in the grid.** ClickHouse changes rows by rewriting whole data parts, so table rows and columns are read only here. Write `ALTER TABLE … UPDATE` or `ALTER TABLE … ADD COLUMN` in a query if you mean it. No ER diagrams: ClickHouse has no foreign keys.
- **Errors** keep ClickHouse's code (`Code: 60`), with plain words for the common ones: memory cap (241), timeout (159) and a read-only user (164).

### <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> DuckDB

- **A file on this Mac.** Pick a `.duckdb` file, or paste a `duckdb:~/data/funnels.duckdb` URL. ypacapy opens it in-process with the bundled DuckDB (v2.0.1), so there's no server, password or network. A file that isn't there yet is made when you connect; Test never makes it. Point it at an SQLite file and Test says so and offers to switch.
- **Read only** opens the file with `access_mode=read_only`, so other programs that only read it can open it too. Read-write takes DuckDB's write lock: when another program holds it, the error names that program and its PID.
- **Extensions only when asked.** Parquet and JSON are built in. Anything else (`httpfs`, `spatial`) is never downloaded on its own: a query that needs one fails with DuckDB's error and offers Install. Turn on Extensions in the connection's Advanced tab to let DuckDB install the ones a query needs.
- **The tree** lists the file's schemas, main first, with tables (DuckDB's own row estimate, marked `~`), views and macros.
- **DuckDB's SQL as written**: `FROM`-first queries, `SUMMARIZE`, `DESCRIBE`, `PIVOT`, and files queried in place (`select * from 'events/*.parquet'`). A select with no `LIMIT` of its own gets the row limit. `HUGEINT` and `DECIMAL` keep every digit; lists, structs and maps show as DuckDB writes them; `TIMESTAMPTZ` in UTC.
- **Progress** while a statement runs is DuckDB's own estimate, in percent. Cancel and the statement timeout interrupt it, and DuckDB rolls back what the statement changed.
- **The write guard** asks about `COPY … TO` and `EXPORT DATABASE` (they write files on this Mac), `INSTALL` (it downloads an extension) and `LOAD` (it runs one inside ypacapy), each a kind of its own.
- **Grid edits** save in one transaction, keyed by the primary key, as on PostgreSQL. A file opened Read only stays read only in the grid and the column editor too.
- **The column editor** sends one `ALTER TABLE` per change, all in one transaction. DuckDB is pickier than PostgreSQL here, and the editor says so up front: a table with an index made by `CREATE INDEX` only takes new columns; a key's columns keep their type and can't be dropped, and neither can a column before one; a foreign key's columns keep their names.
- **ER diagrams** come from DuckDB's own catalog: tables, primary and unique keys, and the foreign keys the file declares.

### <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Cassandra

- **Connect** over CQL's native protocol (9042) with one or more nodes in Host (`10.0.0.5, 10.0.0.6:9043`), a role's user and password (or none), the keyspace the query line starts in, and a datacenter. An empty Datacenter is the one the first node that answers is in; one the cluster doesn't have says which it does have. Test says the version, cluster, datacenter and its nodes. TLS off, on, or on without checking the certificate, with a CA file and a client certificate. ScyllaDB speaks the same protocol and connects the same way.
- **Behind Docker, a port-forward or an SSH tunnel**, a node advertises an address you can't reach. With one node in Host, a node whose own address doesn't answer is reached through it.
- **Keyspaces are the tree's top level**: tables, materialized views, functions and aggregates. Cassandra's own keyspaces fold into System keyspaces at the end. No row counts (Cassandra has none to read without scanning) and no ER diagrams (no foreign keys).
- **Pages by paging state.** A select with no `LIMIT` of its own reads one page of the row limit, and Next page sends back the paging state Cassandra gave, not an offset. A table tab pages the same way. A page whose state ypacapy no longer has is reached by reading the pages before it again.
- **`ALLOW FILTERING` is yours to add.** A filter off the partition key fails with Cassandra's own error, and the error offers Add allow filtering and run. ypacapy never adds it on its own.
- **Consistency** is per connection (Local one unless its Options say otherwise). Unavailable, read and write timeouts say how many replicas answered of how many it needed.
- **Lightweight transactions** (`IF NOT EXISTS`, `IF …`) show `[applied]` and the row already there. Server warnings (tombstones, big batches) land in Messages. Writes say Done: Cassandra doesn't count rows.
- **Every digit kept.** `decimal` and `varint` come over as text; maps, sets, lists, tuples and user types show as compact JSON; timestamps in UTC.
- **Cancel only stops waiting.** CQL can't stop a request once it's sent, so Cancel and the statement timeout stop ypacapy waiting; a write may still land.
- **`USE ks`** in the console moves the rest of that run to ks. Each keyspace has its own driver session, so tabs on different keyspaces don't fight over one.
- **Read only in the grid.** An update is an upsert and a delete writes a tombstone, so an edit could bring a deleted row back. Write the `UPDATE` or `INSERT` in a query.

### <img src="docs/assets/icons/leaf.svg" width="20" height="20" align="top" alt="" /> MongoDB

- **Connect** with a host and port, a seed list, an SRV record (`mongodb+srv`), or by pasting a `mongodb://` URL. Auth database, TLS (CA file, or a client certificate for X.509), replica set, read preference and direct connection are all there.
- **Collections open on a query bar:** Filter takes mongosh values (`ObjectId()`, `ISODate()`, `/regex/`, unquoted keys), and Project, Sort, Skip and Limit wait under Options. Each box is checked before anything is sent, so a typo never reaches the server, and no sort is added you didn't ask for.
- **Documents as JSON or a table.** JSON comes first: a card per document, with objects and arrays folded until you open them. The table has one column per top-level field, typed by BSON, with how many documents have each field; a missing field is hatched, not shown as null. Copy and export as mongosh, Extended JSON, CSV or Markdown.
- **Edit in place.** Edit, duplicate or delete a document right on its card, or Add document (Example from fields fills in the fields the page shows). Each change is one `updateOne`, `insertOne` or `deleteOne` on the document's `_id`, and the write guard shows it before it runs.
- **The pager** reads `1 – 20 of ~N`: N is the collection's own estimate, never counted. With a filter, click count for one `countDocuments`.
- **Fields, Indexes and Info.** Fields lists the paths seen on the page (ypacapy never samples the collection). Info reads `$collStats` once when it opens: the server's document count, sizes, compression and each index's size.
- **mongosh console:** `find`, `aggregate`, `countDocuments`, `distinct`, the write methods, `createIndex`, `runCommand` and `.explain()`. The text is parsed, never run as JavaScript. A find or aggregate without a limit gets the row limit, and `maxTimeMS` stops a slow one on the server.

### <img src="docs/assets/icons/key-round.svg" width="20" height="20" align="top" alt="" /> Redis

- **Connect** with host, port, user (ACL) and database number, or paste a `redis://` or `rediss://` URL. TLS with a CA file or a client certificate.
- **Keys in the sidebar,** read with `SCAN` about 1,000 at a time, in folders on the key separator (`:` by default, per connection), with a type badge and a timer on keys that expire. Enter in the filter scans for matching keys.
- **Key tabs** open on the key's type, length and TTL over one page of its value: hash fields (`HSCAN`), list items, set members, sorted-set members by score, a stream's newest entries, or a string as text or pretty JSON.
- **Edit in the key tab.** Change a string's value (`SET … KEEPTTL`, so the expiry stays) or a hash's values and fields (`HSET`, `HDEL`). Click the expiry to set it or take it off (`EXPIRE`, `PERSIST`). Each write goes through the write guard.
- **redis-cli console:** one command per line, quoted as redis-cli quotes. Replies show as a table or as redis-cli prints them. A `WRONGTYPE` error offers the command that reads the key's real type.

### <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> Elasticsearch and OpenSearch

- **Connect** with a host and port, an Elastic Cloud ID, or by pasting an `http://` or `https://` URL. Sign in with a user and password, an API key, or nothing. TLS with a CA file or a client certificate, and a path prefix for a cluster behind a proxy. Test says which one answered, and offers to switch when an Elasticsearch connection reaches OpenSearch (or the other way round).
- **Indices in the sidebar,** with data streams and aliases, from one `_cat/indices`, `_data_stream` and `_alias` when the connection opens. Daily indices fold into one row (`logs-2026.12.*`). Health shows only when it isn't green. Hidden and system indices stay out until Show hidden. Counts are the index's own `docs.count`, never counted.
- **Index tabs open on a Query DSL box,** with sort, `_source` and size under Options. Each box is read before anything is sent. Documents show as JSON cards or a table, and the pager reads `1 – 20 of ~N`; with a query, click count for one `_count`. Past 10,000 documents, add a sort that ends on a field unique to each document, and ypacapy pages on with `search_after`. Mapping lists every field the index has, and Settings its shards, aliases and settings.
- **Dev Tools console:** requests as Kibana Dev Tools writes them (`GET orders/_search`, then the JSON body; `#` comments, `"""` strings, `_bulk` NDJSON). `⌘↵` sends the request at the cursor, `⇧⌘↵` all of them in order. Hits show as JSON, a table, or the whole response; an aggregation shows its buckets; `_cat` shows as a table or as text. When the server says "did you mean", the error offers the fix.

### <img src="docs/assets/icons/sparkles.svg" width="20" height="20" align="top" alt="" /> Qdrant

- **Connect** with a host and port (6333), a Qdrant Cloud address or a pasted URL, with an API key or none. TLS with a CA file or a client certificate. Test reads the version and the cluster's peers, so a wrong key fails there and not on the first click.
- **Collections in the sidebar,** with their status when it isn't green, `~points` from the collection's own count, and aliases with the collection each one points at. Create snapshot and Delete collection open a console with the request written out, never sent on a click.
- **Collection tabs browse points** with a filter in Qdrant's own JSON, the payload fields to show, and an order by an indexed field. Similar to finds points near one point's vector, and Vector takes a pasted one (its length is checked against the collection before anything is sent). ypacapy can't turn text into a vector: bring the vector, or a point that has one. Points show as cards or a table; vectors stay off until you ask, and a card reads its own with Read vectors. Info lists each vector's size, distance and storage, and Payload index lists the indexed fields. Ordering by a field without an index offers to create one.
- **Console:** requests as in Elasticsearch's Dev Tools (`POST collections/capy_capybaras/points/query`, then the JSON body), `PATCH` included. Points show as JSON cards or a table, anything else as the whole response.

### <img src="docs/assets/icons/network.svg" width="20" height="20" align="top" alt="" /> ER diagrams

- **Show diagram** on a schema, or on a table for that table and the tables it links to. PostgreSQL, CockroachDB, MySQL/MariaDB, SQLite and SQL Server.
- **You pick the tables.** A picker lists the schema's tables, with a filter, Select all, Unselect all and Add linked tables. Only the ticked tables are read, and only from the catalog: columns, keys and unique indexes, never a row. Views are left out, since they have no foreign keys.
- **Tables from other schemas** that a picked table links to are drawn too, with a dashed border (PostgreSQL and SQL Server in both directions; MySQL for the tables a picked table references).
- **Drag tables, pan, zoom.** Select a table to see the columns its keys link and the cardinality at each end (`1`, `*`, `0..1`). Double-click opens its rows. Switch between all columns, key columns or table names only.
- **Save keeps the layout.** Save (`⌘S`) stores the picked tables, where each one sits, the zoom and the column choice with the connection, so Show diagram brings it back as saved, after a restart too. Nothing is saved on its own: the toolbar says *Not saved* until you save, and closing asks first. Tables ticked later are placed to the right of the saved ones; a table altered since keeps its place.
- **Export** as a PNG (with or without the background) or JPG image, Mermaid `erDiagram` code, DBML for dbdiagram.io, or a diagrams.net `.drawio` file. Everything is written on your Mac; ypacapy never opens or sends anything to those sites.

### <img src="docs/assets/icons/history.svg" width="20" height="20" align="top" alt="" /> History and saved queries

- **History** belongs to the open connection: its last 2,000 runs, searchable, with time, rows and status. Clear empties only that connection's list. A connection can keep its runs out of History altogether (Settings, Keep query history).
- **Saved queries** live in folders. A tab tied to a saved query shows when it has drifted from the saved text.

### <img src="docs/assets/icons/palette.svg" width="20" height="20" align="top" alt="" /> Make it yours

- **Light or dark**, each with its own colour scheme: ypacapy Light / Dark, plus 34 more from the Ayu, Atom One, Xcode, Everforest, Gruvbox, Monokai, Dracula, Darcula and Solarized families.
- **Fonts:** pick the UI, table and code fonts from what's installed on your Mac, each with its own size.
- **Compact mode** for small screens and big result sets.
- **Connection heartbeat** (on by default): every 30 s, a `select 1` on idle PostgreSQL, MySQL and SQL Server connections, a `ping` on MongoDB, a `PING` on Redis and a `HEAD /` on Elasticsearch and OpenSearch and a `GET /healthz` on Qdrant, a `GET /ping` on ClickHouse and a `select release_version from system.local` on Cassandra, for servers or VPNs that drop idle sessions. Each connection can override it. With it on, the connection's tab and the sidebar show whether the server answers, and a connection that dropped is opened again on its own once it does.

## <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> The write guard

Every connection has a **security level**. Set it in the connection's Options or straight from the tabs bar.

| Level | Before a protected statement |
| --- | --- |
| **None** | It runs. Your local SQLite scratchpad doesn't need a bouncer. |
| **Low** | ypacapy asks you to confirm. |
| **Strict** | ypacapy asks for the app passphrase, or Touch ID if the connection allows it. |

**What to protect** picks the statement kinds a level cares about: `INSERT`, `UPDATE`, `DELETE`, `REPLACE` (MySQL), `EXEC` (SQL Server), `SET CLUSTER SETTING` (CockroachDB), `OPTIMIZE` and `SYSTEM` (ClickHouse), `ALTER`, `DROP`, `TRUNCATE`, `CREATE`, `GRANT`, `REVOKE`. `SELECT` never asks. On SQL Server, a batch that opens with a procedure's name (`sp_rename 'a', 'b'`, no `EXEC` needed there) asks as `EXEC`, `OUTPUT … INTO` a real table asks as `INSERT`, and `DENY` asks as `GRANT`. A write to a `#temp` table or a `@table` variable never asks, and the body of a `CREATE PROCEDURE`, `FUNCTION` or `TRIGGER` is read as the create it is, not as the statements inside it.

- **Cassandra:** CQL is read by its words, not parsed as SQL. A `BEGIN BATCH … APPLY BATCH` is one statement, and the guard asks about each statement inside it (a `DELETE` in a batch asks as `DELETE`).
- **ClickHouse:** `ALTER TABLE … DELETE WHERE` and `… UPDATE` are mutations and ask as `DELETE` and `UPDATE` besides `ALTER`. `DETACH` asks as `DROP`, `ATTACH` as `CREATE` and `EXCHANGE TABLES` as `ALTER`. `OPTIMIZE` and `SYSTEM` are kinds of their own. Queries the parser can't read still get checked by their leading words.
- **MongoDB:** kinds of write method (insert, update, delete, findAndModify, `$out` and `$merge` in an aggregate, drop, create, rename, users). The ask shows the method that will run. A `runCommand` ypacapy doesn't know asks too.
- **Elasticsearch and OpenSearch:** kinds of request by endpoint (index a document, update, delete, `_bulk`, `_reindex`, delete an index, create, settings, security, snapshots). A search or a `_count` never asks; a `POST`, `PUT` or `DELETE` ypacapy doesn't know asks too.
- **Qdrant:** kinds of request by endpoint (upsert points, write payload, delete points, delete a collection, create, settings and aliases, snapshots, cluster). Qdrant reads with `POST` too, so a query, scroll, count or search never asks; a `POST`, `PUT`, `PATCH` or `DELETE` ypacapy doesn't know asks too.
- **Redis:** commands grouped by what they write to (strings, hashes, lists, sets, sorted sets, streams, keys, expiry, flush, scripts, server), plus `KEYS`, which holds the server while it reads every key; its ask offers Use SCAN instead. A command ypacapy doesn't know asks too.
- When what runs deletes or overwrites data, the ask says it cannot be undone, in red, with the shredder on the button.

**Warnings** ask too, at every level, None included: a SQL query that can return more than 100 rows, and an `UPDATE` without `WHERE`. They're on by default (Settings › Security › Warnings) and each connection can follow that or pick On or Off. They're never behind the passphrase.

<details>
<summary><img src="docs/assets/icons/wrench.svg" width="18" height="18" align="top" alt="" /> <b>How it decides, and why it's hard to sneak past</b></summary>

<br />

- Statements are classified from the parsed SQL (`sqlparser`), never a regex. That includes statements hiding in CTEs and `EXPLAIN ANALYZE`, and every statement of a multi-statement run.
- If the dialect can't parse the text, the tokenizer splits it at top-level semicolons and the leading keywords decide. Text that can't even be tokenized counts as unreadable, so ypacapy asks.
- A Strict connection can stay unlocked for a window you choose after the passphrase. Unlocking one connection never unlocks another.
- **Lowering** a Strict connection (a lower level, fewer protected statements, allowing Touch ID, a longer window) needs the passphrase too.
- Strict needs a passphrase, set in Settings › Security. Disable the passphrase and Strict connections drop to Low, so they still ask about the same statements.
- **Forgot the passphrase?** The Mac's owner (Touch ID or the login password) can set a new one. The old one can't be shown: the Keychain holds only a salted PBKDF2 hash.

</details>

## <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts

Hands off the mouse.

| Key | What happens |
| --- | --- |
| `⌘T` | New query tab |
| `⌘W` | Close the tab |
| `⇧⌘W` | Close the window |
| `⌘↵` | Run the selection, or the statement at the cursor (in a table tab: re-read the rows) |
| `⇧⌘↵` | Run the whole editor |
| `⌘S` | Save the query, write the grid's pending edits, or save a diagram's layout |
| `⌘/` | Comment or uncomment the selected lines (`--` in SQL, `//` in MongoDB, `#` in Redis, Elasticsearch and Qdrant) |
| `⌘\` | Show or hide the sidebar |
| `⌘F` | Find a connection on Home |
| `⌘,` | Settings |
| `⌥⌘A` | Running queries, or the Task manager when nothing runs |
| `⌘J` | Show or hide the console history |
| `⌘C` | Copy the selected cell |
| `↵` / `F2` | Edit the selected cell (or just start typing) |
| `⌘⌫` | Delete or restore the selected row |
| `⌘` + arrow | Jump to the edge of the grid |
| `+` / `-` / `0` | Zoom a diagram in, out, or to actual size |

## <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?

On your Mac, in one folder you can find, back up and delete:

- **`~/.config/ypacapy/`** (on macOS too, not Application Support), created with mode `0700`:
  - `settings.toml`: your settings
  - `connections.toml`: every connection, minus the passwords
  - `ypacapy.db`: history, saved queries, and each connection's open tabs and saved diagrams (SQLite)
- **The macOS login Keychain**, service `ypacapy`: connection passwords and the passphrase hash. Items are marked not synchronizable, so iCloud Keychain never copies them off the Mac. Nothing secret is ever written to a file.

Files are written through a temp file and a rename, so a crash never leaves half a file. Settings › Data on this Mac › Show in Finder takes you there.

Dev builds (`bun tauri dev`) keep a separate workspace: `~/.config/ypacapy_dev/` and Keychain service `ypacapy_dev`. Nothing you do while hacking touches your real connections.

## <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it

You'll need macOS, [Rust](https://rustup.rs), [Bun](https://bun.sh) and the Xcode Command Line Tools.

```sh
bun install
bun tauri dev        # run the app with hot reload (Vite on http://localhost:1420)
bun tauri build      # build the release bundle (.app / .dmg)
bun run typecheck    # TypeScript check only
```

- Dev builds (`bun tauri dev`, `bun tauri build --debug`) never check for updates, so the GitHub release never replaces them. About shows their commit, branch and tag instead.
- `bun tauri dev` swaps the Dock icon for `src-tauri/icons/dev/icon.png` (the capy with a yellow DEV badge), so you can tell it from the installed app in the Dock and `⌘Tab`.
- New icon? `bunx tauri icon app-icon.svg` regenerates the lot, but not `src-tauri/icons/dev/icon.png`: update the dev icon yourself. Then `touch src-tauri/src/lib.rs` so `tauri dev` embeds it again.
- The window stack at the top is drawn, not screenshotted. `node docs/assets/build-window.mjs` redraws `docs/assets/ypacapy-window.svg` with fresh dummy data.
- Tests that need the outside world are `#[ignore]`d. Inside `src-tauri`, `cargo test` runs the unit tests and `cargo test -- --ignored` adds the Keychain test, the PostgreSQL tests (a local server on `localhost:5432` that lets `$USER` in; they only select and use session temp tables), the MongoDB and Redis tests (`YPACAPY_TEST_MONGO=localhost:27017`, `YPACAPY_TEST_REDIS=localhost:6379` by default), the CockroachDB test (`YPACAPY_TEST_CRDB=localhost:26257`, an `--insecure` single node; it makes the database `ypacapy_test`), and the SQL Server tests (`YPACAPY_TEST_MSSQL=localhost:1433` and sa's password in `YPACAPY_TEST_MSSQL_PW`; run them with `--test-threads=1`, and add `YPACAPY_TEST_MSSQL_SEED=1` to rebuild the seed database `capy` first).
- Need data to poke at? `dev/seed/` seeds a capybara sanctuary into each engine; see [dev/seed/README.md](dev/seed/README.md).
- Agents (and the humans steering them) start at [AGENTS.md](AGENTS.md), which explains the graphify knowledge graph in `graphify-out/`.

<details>
<summary><img src="docs/assets/icons/map.svg" width="18" height="18" align="top" alt="" /> <b>Where things live</b></summary>

<br />

```
src-tauri/src/db.rs        SQL connection pools, catalog reads, run_query, cancel, heartbeat
src-tauri/src/db/erd.rs    ER diagrams: the picked tables' columns, keys and links, from the catalog
src-tauri/src/db/erd/sqlserver.rs  the same reads on SQL Server, from sys.foreign_keys and sys.columns
src-tauri/src/db/run_log.rs   console history entries for a SQL run, from what each statement finished
src-tauri/src/db/pg_types.rs  names PostgreSQL enum, domain and extension types with one pg_type lookup
src-tauri/src/db/outcome.rs   what a run hands the app: RunOutcome and its Messages lines
src-tauri/src/db/edits.rs     saving grid edits and column changes on any SQL engine: guard, timeout, outcome, History
src-tauri/src/db/history.rs   a finished run's History row
src-tauri/src/db/mongo.rs  MongoDB: client, collection tab, console runs, $collStats Info
src-tauri/src/db/redis.rs  Redis: SCAN tree, key tabs, console runs, key Info
src-tauri/src/db/elastic.rs  Elasticsearch and OpenSearch: HTTP client, index tree, index tabs, console runs
src-tauri/src/db/qdrant.rs  Qdrant: REST client, collection tree, points, Info, console runs
src-tauri/src/db/clickhouse.rs  ClickHouse: HTTP client, streamed results and progress, KILL QUERY, catalog reads
src-tauri/src/db/cassandra.rs  Cassandra: scylla driver sessions per keyspace, paging states, TLS, address reach, catalog reads
src-tauri/src/db/mssql.rs  SQL Server: tiberius clients and pool, errors, heartbeat; mssql/ holds schema, run, edits
src-tauri/vendor/tiberius  tiberius 0.13 with ypacapy's patches (PRINT and row-count notes, attention); see YPACAPY-PATCH.md
src-tauri/src/mongo_shell.rs  mongosh text parsed into driver calls (never run as JavaScript)
src-tauri/src/redis_cli.rs    redis-cli line splitting and command kinds for the guard
src-tauri/src/es_req.rs       Dev Tools requests parsed into method, path and body, and their kinds for the guard
src-tauri/src/qd_req.rs       Qdrant requests' kinds for the guard, by endpoint
src-tauri/src/console.rs   console history: each statement sent, told to the window as it happens
src-tauri/src/guard.rs     write guard: statement classification, security levels, passphrase, Touch ID
src-tauri/src/guard/mssql.rs  the guard's SQL Server part: GO batches, EXEC, #temp tables, where top goes
src-tauri/src/guard/clickhouse.rs  the guard's ClickHouse part: OPTIMIZE, SYSTEM, mutations, the row limit by tokens
src-tauri/src/guard/cassandra.rs  the guard's Cassandra part: CQL by its words, statements inside a BATCH
src-tauri/src/conns.rs     connections.toml, security level changes, groups
src-tauri/src/store.rs     ypacapy.db: history, saved queries, open tabs, saved diagrams
src-tauri/src/keychain.rs  connection passwords and the passphrase hash in the macOS Keychain
src-tauri/src/settings.rs  settings.toml, and the parts Rust enforces (row limit, timeout, heartbeat)
src-tauri/src/fonts.rs     installed system fonts for Settings
src-tauri/src/paths.rs     ~/.config/ypacapy (ypacapy_dev in dev), atomic writes, export files (text and images)
src-tauri/src/migrate.rs   one-time move of WebKit data from the old bundle id (dev.ypacapy.app)
src/store.ts               app state (zustand)
src/types.ts               shared types, mirrored by the Rust structs
src/lib/                   SQL, mongosh and redis-cli helpers, connection URLs and SQL Server connection strings,
                           autocomplete, editor commands, grid edits, cell formats, BSON, MongoDB document edits,
                           ER diagram layout and exports, themes, updater
src/components/            UI: Home, Sidebar, QueryPane, CodeEditor, ResultGrid, TablePane,
                           CollectionPane, DocCards, KeyPane, DiagramPane, ConnStatus, Modals, ...
                           Each component's own CSS sits next to it (Foo.tsx + Foo.css)
site/                      the GitHub Pages site, static HTML and CSS (https://jimmyfish.github.io/ypacapy/)
.github/workflows/         release, Rust cache and Pages pipelines
```

</details>

<details>
<summary><img src="docs/assets/icons/rocket.svg" width="18" height="18" align="top" alt="" /> <b>Cutting a release</b></summary>

<br />

1. Bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`.
2. Move the `[Unreleased]` notes in [CHANGELOG.md](CHANGELOG.md) into a `## [x.y.z] - YYYY-MM-DD` section. Write bullets as `- **Lead.** detail`: the app shows each bold lead as one line of the release notes.
3. Commit, then tag and push: `git tag vx.y.z && git push origin vx.y.z`.
4. `.github/workflows/release.yml` creates a draft release with that CHANGELOG section as its notes, builds `aarch64-apple-darwin` and `x86_64-apple-darwin`, and uploads the bundles and `latest.json`.
5. Publish the draft by hand. Until then, installed copies keep seeing the previous release.

Fix release notes in CHANGELOG.md before tagging. Edits on the draft reach the release page but not `latest.json`, which is what the app reads.

The workflow needs two repository secrets: `TAURI_SIGNING_PRIVATE_KEY` (the contents of `~/.tauri/ypacapy.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. `.github/workflows/cache.yml` keeps a Rust dependency cache on `master` for release runs to restore.

</details>

## <img src="docs/assets/icons/ban.svg" width="24" height="24" align="top" alt="" /> Never on the wishlist

ypacapy is local by design. Like a capybara in a hot spring, it isn't going anywhere. It will never have:

- accounts, sign-in, or "invite your team"
- cloud sync, shared workspaces, or a "share link" for your connections
- telemetry, analytics, or "help us improve ypacapy" pings
- background queries that scan your tables to make a dashboard look busy

Your connection details, passwords and half-written `DELETE`s never leave your Mac.

## <img src="docs/assets/icons/users.svg" width="24" height="24" align="top" alt="" /> Come soak with us

Bug reports, ideas and pull requests are welcome. Every version's changes are in [CHANGELOG.md](CHANGELOG.md).

<div align="center">
<br />
<sub>Made with coffee, Rust, and a capybara that refuses to be rushed.</sub>
</div>
