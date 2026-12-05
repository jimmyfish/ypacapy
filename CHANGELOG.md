# Changelog

All notable changes to ypacapy are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **ClickHouse.** Connect over its HTTP interface with a host and port (8123, or 8443 with TLS), a ClickHouse Cloud address or a pasted `http(s)://` URL, with a user and password, TLS and a CA file; pointing it at the native port (9000) says so. The tree lists databases with tables (row counts from `system.tables`, marked `~`), views, materialized views, dictionaries and SQL functions. While a query runs, a bar shows rows read of the rows ClickHouse expects to read, and the meta line says how much it read. The row limit goes in as ClickHouse's `limit` setting, so it reaches queries the parser can't read; `LIMIT n BY` doesn't count as a limit of the query's own. `UInt64` and `Decimal` keep every digit. Cancel sends `KILL QUERY` for the query's id; the statement timeout goes as `max_execution_time`. One run is one session, so `SET` carries to the statements after it. The grid and column editor are read only, and there's no ER diagram (no foreign keys). The write guard asks about `OPTIMIZE` and `SYSTEM` as kinds of their own, and about `ALTER TABLE … DELETE` and `… UPDATE` as `DELETE` and `UPDATE`. `dev/seed/clickhouse.sql` seeds a test server.
- **CockroachDB.** Connect with a host and port (26257), a CockroachDB Cloud address or a pasted `postgresql://` URL (its port, a `cockroachlabs.cloud` host or `cockroachdb://` picks CockroachDB), with a password or a client certificate and key. It runs on the PostgreSQL driver, so the tree, console, grid, edits, column editor and ER diagrams work as on PostgreSQL. Tables get row estimates from `SHOW TABLES` (none before CockroachDB has collected statistics). Cancel and the statement timeout send `CANCEL QUERIES` for the run's session, since there's no `pg_cancel_backend`. A `40001` retry error says another transaction got to the rows first and offers Run again; ypacapy never re-runs a write on its own. `SHOW` statements run as written. The write guard asks about `UPSERT` and `IMPORT INTO` as `INSERT`, and about `SET CLUSTER SETTING` as a kind of its own.
- **Qdrant.** Connect with a host and port, a Qdrant Cloud address or a URL, with an API key or none. The sidebar lists collections with their status and `~points`, and aliases with their collection. A collection tab browses points page by page, with a filter in Qdrant's JSON, the payload fields to show and an order by an indexed field; Similar to searches near a point's vector and Vector near a pasted one, checked for length first. Points show as cards or a table, vectors only when asked for. Info shows each vector's size, distance and storage, and Payload index the indexed fields. The console takes Dev Tools-style requests, `PATCH` included. Writes go through the write guard by endpoint, since Qdrant reads with `POST` too. ypacapy doesn't embed text: search needs a point or a vector. `dev/seed/qdrant.sh` seeds a test server.
- **SQL Server.** Connect with a host and port, a named instance or an ADO connection string, with a SQL login, Encrypt (off, on, or on without checking the certificate), a CA file and read-only intent; Azure SQL's redirect is followed. The tree lists databases, schemas, tables with `sys.partitions` estimates, views, procedures and functions. The console runs T-SQL split at `GO`, shows every result set a run returns, and puts `PRINT` lines and row counts in Messages. The row limit goes in as `top (n)`, and Next pages with `offset … fetch` after the query's own `order by` (without one there's only the first page, and the pager says why). Cancel and the statement timeout send a TDS attention signal on the query's own connection, so they need no `KILL` permission. Errors read as SSMS prints them, with the script's line. The write guard asks about `EXEC`, and about a procedure called by name at the start of a batch, where T-SQL needs no `EXEC`. It counts `OUTPUT … INTO` a real table as `INSERT` and `DENY` as `GRANT`, leaves `#temp` tables and `@table` variables alone, and reads a `CREATE PROCEDURE` as one create. Grid edits, the column editor and ER diagrams work as on the other SQL engines. `dev/seed/mssql.sql` seeds a test server.
- **Elasticsearch and OpenSearch.** Connect with a host and port, an Elastic Cloud ID or a URL, signed in with a password, an API key or nothing. The sidebar lists indices, data streams and aliases (daily indices fold into one row, hidden ones wait for Show hidden, health shows only when it isn't green). An index tab has a Query DSL box with sort, `_source` and size, documents as JSON or a table, its mapping and its settings; past 10,000 documents a sorted search pages on with `search_after`. The console takes requests as Kibana Dev Tools writes them, and shows hits, aggregation buckets, `_cat` tables or the whole response. Writes go through the write guard by endpoint, and the ask says what they do ("It deletes the index orders and every document in it."). `dev/seed/elastic.sh` seeds a test cluster.
- **Fold the editor or the results away.** A chevron on the query's title line folds the editor up, and one on the Results strip folds the results down. Or drag the divider to the top or bottom: the pane dims, and letting go there folds it. Drag the divider back out, press an arrow key on it, or click the chevron to open the pane again, at the size it had. `Home` and `End` on the divider fold the editor or the results. One pane always stays open, a run that starts opens folded results, and the fold is kept with the tab, after a restart too.
- **Console history settings.** Settings > Console history sets how many statements each connection keeps: 1,000 by default, `-1` for all of them, `0` for none, which turns the log off. A lower number drops the oldest right away, and a full log says so above its rows, with Change. Rows open as many at once as you like, or one at a time, and Collapse all closes every open row. Data on this Mac lists console history as memory only.
- **More colour schemes.** Settings > Appearance now has every scheme voidHTTP ships: Everforest, Gruvbox, Monokai (Classic, Pro and its filters, SublimeText and more), Dracula, Darcula and Solarized join Ayu, Atom One and Xcode, 34 in all beside ypacapy Light and Dark. Each one recolours the whole app with its text fitted to stay readable, and connection colours keep their own hues.

### Changed

- **A failed run closes its connection.** A statement that fails inside a transaction (an explicit `begin`) used to hand the aborted transaction to the next run on PostgreSQL. ypacapy now closes that connection, so the next run starts clean.
- **`SHOW` counts as a query on every SQL engine.** A `SHOW` that comes back empty (MySQL's `SHOW TABLES` in an empty database, say) now says it returned no rows, not Done.

- **Console history rows open to a card.** On the left, the outcome (rows, written, Cancelled, or Failed with the HTTP status on Elasticsearch and OpenSearch), how long it took, when it was sent, where it came from and who sent it. On the right, the statement with line numbers and the editor's colours, its language, Copy and Open in a console. A failed row is tinted red, the card underlines the name the error complains about, and the message sits under the statement as "Postgres says" (or MySQL, MongoDB, and so on). Rows unfold and fold instead of jumping.

- **Dialogs join the asks' look.** Tables to draw, Export image, the Mermaid and DBML code and the Info dialogs share the passphrase ask's head: a badge, the title and one line. Export image picks its format and background from cards. Mermaid and DBML are coloured and numbered by line; Copy and Save as file still take plain text. A MongoDB collection's or Redis key's Info shows the connection's tile, its figures in tiles, on-disk size and each index's size as bars, and keeps its shape while it reads. Refresh spins while it reads instead of greying out.

- **Engines are listed by family.** The connection dialog's engine field opens a list grouped as SQL, Document, Key-value and Search, with a filter on top that knows other names too (`pg`, `mariadb`, `atlas`, `es`). The arrow keys walk it and `Enter` takes the first match.

- **New bundle identifier.** `io.github.jimmyfish.ypacapy` replaces `dev.ypacapy.app`, whose `.app` ending clashes with the macOS bundle extension. On first launch a release build moves the old WebKit data to the new name, so the console bar keeps its height and open state. Connections, settings and passwords never depended on it.

- **Dev builds wear a DEV badge.** `bun tauri dev` puts a yellow DEV badge on the Dock and `⌘Tab` icon, so a dev build and the installed app are easy to tell apart. Release builds keep the normal icon.

- **Quotes wrap a selection.** In a console (SQL, MongoDB or Redis) and the Redis value editor, typing `'`, `"` or `` ` `` with text selected puts the quote on both sides instead of replacing the text. The text inside stays selected, and one `⌘Z` undoes it.

### Fixed

- **A save's `BEGIN` or `COMMIT` stopped by the timeout now reads timed out.** In the console history it gets the same timed-out result as any other statement the statement timeout stops.
- **Tab and Shift+Tab on a selection wiped it.** In a console (SQL, MongoDB or Redis) and the Redis value editor they replaced the selected text with two spaces. Now `Tab` indents every selected line by two spaces and `Shift+Tab` outdents them, with the selection kept so you can press it again. `Shift+Tab` with nothing selected outdents the caret's line. One `⌘Z` undoes it.
- **`⌘/` in a MongoDB or Redis console wrote SQL comments.** It put `-- ` in front of the lines, which mongosh and redis-cli don't read as a comment. Now it's `//` in MongoDB and `#` in Redis. In the Redis value editor `⌘/` no longer touches the value.

## [0.1.4] - 2026-11-30

### Added

- **Console history.** A bar at the foot of the work area lists every statement ypacapy sends to the connection in front: what you typed, and what ypacapy sends on its own (table reads, saves, the schema tree, columns, autocomplete, diagrams, connecting, cancel, the heartbeat). Closed, it's one line with the count and the last statement. `⌘J` or the chevron opens the log, newest at the bottom. Each line has its time, who sent it, where it came from (`orders · Rows`, `Schema tree`), the statement, the result (`20 rows`, `3 affected`, `error`, `cancelled`) and how long it took. Click a line for the whole statement, the error if there was one, Copy and Open in a console. Show All, You or ypacapy, add the heartbeat with Pings, keep only Errors, or filter by text. Drag the top edge to resize it; the height is remembered. The log lives in memory only, the last 1,000 per connection, and is gone when ypacapy quits. It keeps counts, never result data, and Redis passwords (`AUTH`, `HELLO … AUTH`, `CONFIG SET requirepass`, `ACL SETUSER`, `MIGRATE … AUTH`) are masked before they get there.
- **Sort a table tab on the server.** Click a column head on a table tab's Rows to read the rows again with `order by` that column: ascending, then descending, then the table's own order. A new order starts from the first page. The tab's menu has Clear order by, Open as a query keeps the `order by`, and a pinned tab comes back with it. Query results still sort the rows on screen.
- **Pick enum values from a list.** Editing a PostgreSQL enum cell opens its values under the cell, in their declared order, with the current one checked. Type to narrow the list, use the arrows to move, and press Enter or click to set. Only a real value can be set, so a typo never reaches the server.
- **Dummy data for testing.** `dev/seed/` holds one capybara sanctuary for every engine (PostgreSQL, MySQL/MariaDB, SQLite, MongoDB, Redis). Each script is safe to re-run: it drops and rebuilds only its own objects.

### Changed

- **A failed save shows on its row.** The row whose change the database refused turns red and keeps your edits. The edit bar says Save failed, and clicking it goes to that row. With the row selected, the inspector gives the database's message, and Details shows its full text and the statement. This replaces the red box above the grid. The transaction is rolled back right away.
- **Connection heartbeat is on by default.** Every open connection gets its `select 1`, `ping` or `PING` every 30 s, so its tab and the sidebar always show whether the server answers. Turn it off in Settings > Queries, or per connection.
- **Booleans read as words.** True in bold green, False in bold red.
- **One toolbar line over the results.** The grid's pager, Columns, Copy and Export sit on the Rows or Results line instead of a line of their own. The pager shows the rows on screen (`1 – 100`) instead of a page number.
- **Refresh sits beside Run.** On a table or collection tab it reads the page on screen again, and in a console it runs the page on screen again after a paged run. Run still starts over from the first page.
- **No row-number column.** A number beside the rows read as a value (beside `id`, as the id). The inspector says which row is selected.

### Fixed

- **`false` looked like an empty cell.** It showed as a faint dash, easy to take for null or nothing. It now says False.
- **Enum columns showed their type as `?`.** A PostgreSQL enum, domain or extension type now shows its own name (`sanctuary.mood`), found with one `pg_type` lookup when such a column comes back.

## [0.1.3] - 2026-11-26

### Added

- **Task manager.** See what ypacapy is running on every open connection, and stop it. While nothing runs, the title strip shows an Activity button that opens the Task manager. Once a query has run for 0.8 s, a chip takes its place showing how many are running and how long the oldest has gone. Click the chip for a popover of the runs: each shows its connection, tab and query text, with Stop and Stop all. The Task manager dialog shows the same runs as a table. `⌥⌘A` opens the popover while something runs and the dialog when nothing does. Stop is the result pane's Cancel (`pg_cancel_backend`, `KILL QUERY`). Writes get a tag, and a note says what stopping does: PostgreSQL and MySQL roll back the statement they're on, and MongoDB may still finish the write. The list comes from ypacapy's own tabs, so nothing is asked of the server.
- **Pin connections on Home.** Pin to top in a card's menu puts the connection in Pinned, above every group. Unpin takes it back. Dragging a card onto Pinned pins it, and dragging it out unpins it. A pinned connection stays in its group (Open all, rename and ungroup still include it), and its card names that group. Duplicating a connection doesn't copy the pin.
- **Drag tabs to reorder them.** A pinned tab moves among the pinned ones, and the others move after them. The other tabs slide aside to show where it lands. The row scrolls when you hold the tab near an edge, and `Esc` puts the tab back.
- **Close several tabs at once.** A tab's right-click menu adds Close other tabs, Close tabs to the right and Close tabs to the left. Each is greyed out when there's nothing to close. Pinned tabs stay open. One ask covers every tab with unsaved changes among them.

### Changed

- **Empty states redesigned.** Panes, lists and dialogs with nothing to show share one look: a mark, a title, one line, and the way out as a button. The colour says why it's empty: nothing there yet, a read that came back empty, or a filter that found nothing (its chip clears the filter). The capy greets you when there are no connections or no tab open, and No tab open offers New query (`⌘T`).

## [0.1.2] - 2026-11-25

### Added

- **Edit a table's columns.** On a table tab's Columns view (PostgreSQL, MySQL/MariaDB, SQLite), click a cell to rename a column or change its type, nullable or default. The shredder marks a column to drop, and Add column adds one. Changed cells are green and a dropped column is red until you apply or discard. Your changes stay while you're on another tab, and closing the tab asks first. Review SQL (`⌘S`) shows the exact `ALTER` statements and warns about table rewrites, a column becoming `NOT NULL` (it fails if any row holds null), a new `NOT NULL` column with no default on PostgreSQL, and keys or indexes that go with a dropped column. Apply runs them through the write guard: on Strict it asks for the passphrase (or Touch ID) right there. PostgreSQL and SQLite run them in one transaction; MySQL gets one `ALTER`, which restates each changed column's charset, `auto_increment`, `ON UPDATE`, `INVISIBLE` and comment so it keeps them. If anything fails, nothing changes and your edits stay. The one exception is a MySQL `ALTER` stopped by the statement timeout: the server may still finish it, so refresh the columns to see where it ended up. SQLite can only rename, add and drop columns, so the other cells are locked there, and it won't drop a column that's a key or indexed. MySQL generated columns are locked, and MySQL won't drop a column while a foreign key uses it. Open in a console instead puts the SQL in a new query tab.
- **Edit Redis keys in their tab.** A string's Edit opens its value in a text box (pretty JSON when it's JSON) and Save writes `SET … KEEPTTL`, so the expiry stays. JSON that was compact goes back compact, and numbers are kept exactly as written. In a hash, double-click a value to change it, or press `⌘⌫` to mark a field for deletion. Save writes them with `HSET` and `HDEL`. Refresh or another page asks before it reads over unsaved hash changes. Click the expiry in the key's head to set it (`EXPIRE`, in seconds, minutes, hours or days) or remove it (`PERSIST`). Every write goes through the write guard, the ask shows the exact command, and the command lands in History. Values with raw bytes (shown as `\xHH`) and strings longer than the 1 MB read are locked.

### Changed

- **Dialogs ease in and out.** A dialog fades and rises in over a blurred backdrop, and fades out when it closes, however it closes. Reduce motion in macOS turns it off.
- **A single-column result hugs its column** (a count, a list of ids) instead of stretching across the pane.
- **MySQL defaults show as SQL** in a table's Columns view: `'pending'` instead of `pending`, and an expression in parentheses. A MariaDB column with no default says none instead of `NULL`.
- **Dev builds keep their own workspace.** `bun tauri dev` uses `~/.config/ypacapy_dev` and the Keychain service `ypacapy_dev`, so hacking on the app never touches your real connections or passphrase.

### Fixed

- **A string's JSON view no longer rounds big numbers.** It used to show `12345678901234567890` as `12345678901234567000`.
- **The editor's caret stays on its line.** WebKit drew it a little higher on every line further down. The caret is now drawn by the editor itself, the same height on every line.
- **The editor's focus ring shows over its lines.** The caret line's band used to cover it.

## [0.1.1] - 2026-11-20

### Added

- **Warnings per connection.** A SQL query that can return more than 100 rows (its own LIMIT, the row limit ypacapy adds, or nothing limiting it), and an `UPDATE` without `WHERE`, ask before they run. They ask at every security level, None included; at Strict the passphrase ask carries them. Settings › Security › Warnings sets them for every connection (on by default); a connection can follow that or pick On or Off. The warnings are not behind the passphrase, Strict included. Table tabs do not warn about size.
- **Keep query history per connection.** Use Settings, On or Off, so a production connection can keep its runs out of History.
- **Connection settings in Settings.** Opened from a connection tab, Settings starts with that connection's own Security (level, what it asks about, warnings) and Queries (row limit, timeout, history, heartbeat), above the app-wide ones under Global. Opened from Home, only Global shows.
- **Connection status.** With the heartbeat on (for the connection or in Settings; SQLite is never pinged), each connection tab in the title strip shows a green dot when the server answers, a red one when it doesn't, and a turning icon while it connects or reconnects. The foot of the sidebar says Connecting, Connected, Disconnected or Reconnecting.
- **Dropped connections come back on their own.** A connection that a run lost, or that stops answering the heartbeat, is opened again on a later heartbeat once the server answers. Each check waits up to 10 s. While it's down, a bar over the work area says since when and offers Reconnect. A run that lost the connection says so in its own results, with a note that the heartbeat keeps trying. Redis gets a fresh connection in place of one that stopped answering.
- **Edit MongoDB documents in place.** In a collection tab's JSON view each document has Edit, Duplicate, Copy and Delete. Edit changes values, field names and types, adds or removes fields, and undoes one change at a time; double-click a value to start. `_id` stays fixed. Update, Insert or Delete sends one `updateOne`, `insertOne` or `deleteOne` on the document's `_id` through the write guard, and the ask shows the exact command. Values that can't be written back yet (binary data that isn't a UUID, the deprecated types) are locked.
- **Add document.** Add document on a collection tab (also offered by an empty collection) opens a blank document at the top. Example from fields fills it with the fields seen on the page, each with an empty value of its type. Nothing is read from the server for it.
- **Rows per page on table and collection tabs.** A picker in the pager sets the page size for that tab (50 to 1,000, plus the row limit) and reads from the first page again. Settings stay as they are.
- **Pages in the console.** When ypacapy added the row limit to a query (SQL, or a MongoDB find or aggregate), Next and Previous read the next or previous page of the same query. Pages don't warn about size again and stay out of History. Without an `ORDER BY` (or a sort), a hint says rows can shift between pages.
- **Collection pager with a total.** It reads `1 – 20 of ~N`. With no filter, N is the estimate from the collection's metadata, never counted. With a filter, click count to run one `countDocuments` for it; the number stays until the filter changes. Refresh reads the page again.

### Changed

- **MongoDB documents open as JSON.** Collection tabs and console results show JSON first, as one card per document. Objects and arrays start folded and say their size, with a peek inside; click a line to open it, or Expand all on the card. Copy and Export work from the JSON view too.
- **Project, Sort, Skip and Limit fold under Options** in a collection's query bar, with a count of the ones set. A box with an error opens it. In a narrow window the buttons of the query bar, and of a Redis key tab, turn into icons.
- **Paging goes until an empty page.** Table, collection and console pages keep Next on until a page comes back empty, since nothing is counted. An empty page keeps the columns of the last page.
- **Settings › Updates redesigned.** The capy soaks in its onsen as in About, with the version, a status pill, one line of detail and the action under it, plus a progress bar while an update downloads.
- **Friendlier wording across the app.** One name per thing (Cancelled, Discard, Refresh, Pick tables, Engine, Open as a query, Use Global, Allow Touch ID, Unlock), no colon reveals or "X, not Y" lines, and engine-neutral messages where they fit. The copy is casual now, and messages where the app speaks for itself call it Capy ("Capy doesn't run JavaScript…"). The About tagline is now "A hot spring for your databases."
- **Settings keeps a minimum height,** so a short pane does not shrink the window.
- **New passphrase asks for Strict connections.** Lowering from Strict (tabs bar, Settings, the connection dialog) shows the level it leaves and the one it goes to and what that means for writes; Change shows what it unlocks. Both have a show/hide passphrase field, a Caps Lock hint, Touch ID when the connection allows it, and Abort beside the action. Picking None or Low on a locked Strict connection asks right there instead of needing Change first.
- **Lowering the default security level from Strict asks for the passphrase.** Settings › Security › Default security level for new connections now uses the same ask as lowering a connection.
- **Passphrase dialogs redesigned.** Set, Change, Reset and Disable passphrase share the same look: a badge, what the action does (Disable lists what turns off and what stays), show/hide on every field, a Caps Lock hint, "They match" / "They differ" while typing the new one twice, and Abort beside the action. While the app checks, the action (or Use Touch ID) shows a turning loader instead of only greying out.
- **Confirm, rename and write-guard asks redesigned.** They now look like the passphrase asks. A badge says what kind of ask it is: red when something goes for good, amber when something is lost or risky, blue when nothing is. Under the question is one line on why, and the action says what it does (Remove, Rename, Move, Run KEYS) instead of OK. Remove connection lists what goes and what stays. Closing a changed tab or discarding row edits shows the tab itself: a query's first line, a saved query's folder, a table's schema. The write guard puts the statements, and for a document edit the exact command, in one card, lists warnings as rows, and asks a Strict connection for the passphrase with Touch ID under it. Save and close and Use SCAN instead sit under an "or".

### Fixed

- **Closing a connection tab no longer waits.** Its pools close in the background, so a query still running or the MongoDB driver's shutdown doesn't hold the tab up. Opening it again gets a fresh pool.

## [0.1.0] - 2026-11-19

### Added

- **MongoDB.** Connect with a host and port, a seed list or an SRV record (`mongodb+srv`), or paste a `mongodb://` URL. Includes the auth database, TLS (with a CA file, or a client certificate for X.509 sign-in), replica set, read preference, direct connection and how often the driver checks the servers. The password stays in the macOS login keychain.
- **Collections open on a query bar.** Filter, Project and Sort take mongosh values over several lines (`ObjectId()`, `ISODate()`, `/regex/` and unquoted keys included), with Skip and Limit beside Run. Each box is read before anything is sent, so a typo never reaches the server. No sort is added that you did not ask for. Open in console turns the bar into a `db.<collection>.find(…)` query.
- **Documents as a table or as JSON.** The table has one column per top-level field, typed by BSON (`objectId`, `date`, `decimal128` …), and says how many documents have each field. A missing field is hatched, not shown as null. The JSON view prints the documents as mongosh does. Copy and export as mongosh, Extended JSON, CSV or Markdown.
- **Fields and Indexes.** Fields lists the dotted paths seen in the documents on the page; ypacapy does not sample the collection. Indexes shows keys, uniqueness and options (sparse, TTL, partial, hidden).
- **Collection Info.** From a collection's menu: the document count kept by the server, data and on-disk sizes, compression, each index's size, the collection type and its validator. Read once with `$collStats` when it opens, and again on Refresh.
- **mongosh console.** `db.orders.find({ … }).sort({ … }).limit(50)`, `aggregate`, `countDocuments`, `distinct`, the write methods, `createIndex`, `runCommand` and `.explain()`. The text is parsed, never run as JavaScript. A find or aggregate without a limit gets the row limit, and `maxTimeMS` stops a slow query on the server.
- **Write guard for MongoDB.** Low and Strict ask about kinds of write method (insert, update, delete, findAndModify, `$out`/`$merge` in an aggregate, drop, create, rename, users) and show the method that will run. A `runCommand` ypacapy does not know asks too.
- **Redis.** Connect with host, port, user (ACL) and a database number, or paste a `redis://` or `rediss://` URL. Includes TLS (with a CA file or a client certificate), the client name and a connect timeout. A connection shows its own database only, 0 unless it names another. The password stays in the macOS login keychain.
- **Keys in the sidebar.** Keys are read with `SCAN`, about 1,000 at a time and more only on Scan more; ypacapy never sends `KEYS` on its own. They sit in folders on the key separator (`:` by default, set per connection), with a type badge and a timer on keys that expire. The TTLs come with the scan, in the same pipeline as `TYPE`. Expiring only narrows the tree to keys with a TTL. Enter in the filter scans the database for keys that match.
- **Key tabs.** A key opens on its type, length and TTL over one page of its value: a hash's fields (`HSCAN`, with a pattern), a list's items, a set's members, a sorted set's members by score, a stream's newest entries, or a string as text or pretty JSON. Info reads its encoding, sampled memory and idle time when it opens.
- **redis-cli console.** One command per line, quoted as redis-cli quotes, `#` for comments. Replies show as a table (pairs for `HGETALL` and `WITHSCORES`, a column per field for stream entries, the fields of `INFO`) or as redis-cli prints them. A `WRONGTYPE` error offers the command that reads the key's real type. `SELECT`, transactions and subscriptions are not sent. Cancel and the command timeout stop the wait and open a fresh connection, since Redis cannot stop a command it started.
- **Write guard for Redis.** Low and Strict ask about commands, grouped by what they write to (strings, hashes, lists, sets, sorted sets, streams, keys, expiry, flush, scripts, server), plus `KEYS`, which holds the server while it reads every key. Its ask offers Use SCAN instead. A command ypacapy does not know asks too.
- **Asks say when something cannot be undone.** The write guard, Remove connection, Clear history and Delete saved query say so in red, with the shredder on the button, when what they do deletes or overwrites data.
- **ER diagrams.** Show diagram on a schema, or on a table for that table and the tables it links to (PostgreSQL, MySQL/MariaDB, SQLite). A picker chooses the tables to draw, with a filter, Select all, Unselect all and Add linked tables. Only the ticked tables are read, from the catalog only. Tables of other schemas that a picked table links to are drawn with a dashed border. Drag tables, pan and zoom; selecting a table marks its linked columns and the cardinality at each end. Ported from opengrip's diagram view (Apache-2.0).
- **Saved diagram layouts.** Save (`⌘S`) keeps a diagram's tables, box positions, zoom and column choice with the connection, so Show diagram reopens it as saved, also after a restart. Nothing is saved on its own: the toolbar shows Not saved or when it was last saved, and closing with changes asks (Cancel, Save and close, Close). Tables ticked after a save are placed to the right of the saved ones. A saved table that was altered keeps its place. Diagram tabs can't be pinned.
- **Diagram export.** PNG (filled or transparent background) or JPG, Mermaid `erDiagram` code, DBML for dbdiagram.io, and diagrams.net `.drawio` files. Files go through the save dialog. ypacapy never opens or sends anything to those sites.
- **Duplicate a connection.** From a connection's menu on Home. The copy is named `<name> copy`, sits in the same group and gets its own keychain item holding the same password, so it connects as it is.

### Changed

- **One menu per connection on Home.** Edit, Duplicate, Move to group and Remove now live behind a single ⋮ button on each card. Remove shows a shredder, since it deletes the connection, its keychain password and its history for good.
- **Lucide icons 1.75.0** (from 0.460.0), in the app and in the design preview. GitHub's mark, which Lucide no longer ships, is kept locally.

## [0.0.1] - 2026-11-18

First release.

### Added

- **PostgreSQL, MySQL/MariaDB and SQLite.** Connect with host, port, database and user, or open a SQLite file in place. Includes SSL modes (`disable` to `verify-full`, with a CA file), a connect timeout, the PostgreSQL `application_name` and a connection test.
- **Home with connection groups.** Connections show as coloured tiles in named groups you can fold, rename or ungroup. `⌘F` finds a connection.
- **Schema tree.** Databases, schemas, tables, views, materialized views, foreign tables and functions load on demand. Row counts are planner estimates, never `count(*)`.
- **SQL console.** `⌘↵` runs the selection or, with nothing selected, the statement at the cursor up to the next `;`. `⇧⌘↵` runs the whole editor. Run shows a play icon and its shortcut, and turns into a spinner while a query runs. Save sits before Run and reads "Saved" with a green check when nothing is unsaved. Also: autocomplete for tables, aliases and columns, Format, `⌘/` comment toggle, cancel, and a statement timeout that stops the query on the server.
- **Row limit.** The row limit from Settings is added to queries without a `LIMIT`. Results that cannot take a limit are capped at 10,000 rows.
- **Result grid.** Sorting, frozen key columns, typed cells (numbers, timestamps, booleans, JSON, bytes), a cell inspector, copy, and export as CSV, JSON, Markdown table or plain text.
- **Inline row editing.** Edit or delete rows of a single-table result that has its full primary key. `⌘S` writes all changes in one transaction. If any statement does not change exactly one row, nothing is kept.
- **Table view.** Rows with a `WHERE` filter and paging, plus columns, indexes and foreign keys.
- **Write guard with security levels.** Each connection has a level: None runs every statement, Low asks to confirm, Strict asks for the app passphrase or Touch ID. You pick the statement kinds each level asks about. The level shows in the tabs bar as a tinted pill: grey for None, orange for Low, red for Strict. Statements are classified from the parsed SQL, never by regex.
- **Unlock window.** A Strict connection can stay unlocked for a set time after the passphrase. Lowering a Strict connection needs the passphrase. A forgotten passphrase can be reset with Touch ID or the macOS login password.
- **Tabs restored after exit.** Each connection's open tabs, including unsaved SQL, come back when it is opened again. Tabs are coloured by connection.
- **Tabs bar.** Open a query tab with the `+` after the tabs or `⌘T`. With many tabs open, tabs shrink to a minimum width, then the row scrolls sideways (a mouse wheel works too) and fades at the edge where more tabs are hidden.
- **Pinned tabs.** Right-click a tab and choose Pin tab. A pinned tab moves to the left of the row and shows a pin where its close button was; click the pin to unpin it. Pinned tabs, table tabs included, come back after a restart and after you close and reopen the connection. A pinned tab can't be closed, with `⌘W` or otherwise, until you unpin it.
- **History and saved queries.** History is kept per connection: the last 2,000 runs, searchable and clearable. Saved queries are kept in folders.
- **Settings.** General, Appearance, Queries, Security, Data on this Mac and Updates. Includes the ypacapy Light/Dark themes, built-in colour schemes (including Xcode Light and Xcode Dark), compact mode, and UI, table and code fonts from the fonts installed on the Mac.
- **Connection heartbeat.** An optional `select 1` on idle PostgreSQL and MySQL connections, for servers that drop idle sessions. It is off by default and can be overridden per connection.
- **Local-only storage.** Settings and connections are kept in `~/.config/ypacapy`. Passwords and the passphrase hash are kept in the macOS login keychain, never in a file and never synced to iCloud.
- **In-app updates.** Signed updates from GitHub Releases, with release notes in the title-strip update chip and the About dialog. Check for Updates… is in the app menu.
- **About dialog.** Shows the version, the update state and, in dev builds, the git commit, branch and tag.
- **Release pipeline.** GitHub Actions builds Apple silicon and Intel bundles from a version tag into a draft release, with `latest.json` for the updater. The notes are taken from this file.

[Unreleased]: https://github.com/jimmyfish/ypacapy/compare/v0.1.4...HEAD
[0.1.4]: https://github.com/jimmyfish/ypacapy/releases/tag/v0.1.4
[0.1.3]: https://github.com/jimmyfish/ypacapy/releases/tag/v0.1.3
[0.1.2]: https://github.com/jimmyfish/ypacapy/releases/tag/v0.1.2
[0.1.1]: https://github.com/jimmyfish/ypacapy/releases/tag/v0.1.1
[0.1.0]: https://github.com/jimmyfish/ypacapy/releases/tag/v0.1.0
[0.0.1]: https://github.com/jimmyfish/ypacapy/releases/tag/v0.0.1
