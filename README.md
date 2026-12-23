<div align="center">

<img src="app-icon.png" alt="ypacapy icon: a capybara in glasses holding a database cylinder with a magnifier" width="128" height="128" />

# ypacapy

A local database client for macOS, Windows and Linux, on a small Rust core (Tauri v2).

[![Latest release](https://img.shields.io/github/v/release/jimmyfish/ypacapy?style=for-the-badge&logo=github&label=release&color=1abc9c)](https://github.com/jimmyfish/ypacapy/releases/latest)
[![Build](https://img.shields.io/github/actions/workflow/status/jimmyfish/ypacapy/release.yml?style=for-the-badge&logo=githubactions&logoColor=white&label=build)](https://github.com/jimmyfish/ypacapy/actions/workflows/release.yml)
[![Downloads](https://img.shields.io/github/downloads/jimmyfish/ypacapy/total?style=for-the-badge&logo=apple&logoColor=white&color=34495e)](https://github.com/jimmyfish/ypacapy/releases)

[**Download**](https://github.com/jimmyfish/ypacapy/releases/latest) · [Engines](#engines) · [Write guard](#write-guard) · [Shortcuts](#shortcuts) · [Hack on it](#hack-on-it) · [Changelog](CHANGELOG.md)

<br />

<img src="docs/assets/ypacapy-window.svg" alt="Three stacked ypacapy windows: at the back, a revenue-by-city query with its results; in the middle, the orders table in the dark theme with a WHERE filter; in front, Home with connections grouped into Production, Staging and Local" width="100%" />

</div>

## <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Install

Everything's on the [latest release](https://github.com/jimmyfish/ypacapy/releases/latest).

**macOS.** Get the `.dmg` (Apple Silicon or Intel) and drag ypacapy into Applications. The app is ad-hoc signed, so clear the quarantine flag once:

```sh
xattr -cr /Applications/ypacapy.app
```

Windows and Linux builds are paused for now: 0.1.7 to 0.1.9 are macOS only, so take those from [0.1.6](https://github.com/jimmyfish/ypacapy/releases/tag/v0.1.6).

**Windows** (x64 or Arm64). Run `ypacapy_<version>_x64-setup.exe` (or `_arm64-setup.exe`). It isn't code-signed, so SmartScreen will stop it the first time: click **More info**, then **Run anyway**. It installs for your user only, no admin needed, and fetches WebView2 if Windows doesn't have it already. Passwords go in Credential Manager.

**Linux** (x86_64). Take the `.deb` (Debian, Ubuntu), the `.rpm` (Fedora, openSUSE) or the `.AppImage` (anything else):

```sh
sudo apt install ./ypacapy_<version>_amd64.deb
sudo dnf install ./ypacapy-<version>-1.x86_64.rpm
chmod +x ypacapy_<version>_amd64.AppImage && ./ypacapy_<version>_amd64.AppImage
```

Saved passwords need a Secret Service keyring running: GNOME Keyring, KWallet or KeePassXC (with Secret Service on).

It updates itself after that, on every platform.

DuckDB comes as a separate driver (about 20 MB), downloaded from the same release the first time you open a DuckDB connection and checked against the update key. Settings > Drivers shows it, updates it and removes it.

## <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> On every connection

- **Never `count(*)` on its own.** Row counts are the engine's own estimates. ypacapy runs only catalog lookups and limited reads by itself; everything else is a query you typed.
- **Console history** (`⌘J`) shows every statement sent, yours and ypacapy's own.
- **Cancel stops the query on the server**, not just in the app. So does the statement timeout. (Cassandra and DynamoDB can't: they have no cancel, so ypacapy stops waiting. On Supabase's Transaction pooler, cancelling closes the connection instead.)
- **Write guard** asks before writes, per connection: a confirm, or your passphrase / Touch ID. [More](#write-guard)
- **Local only.** No account, no sync, no telemetry. Passwords in the system keyring: the macOS Keychain, Windows Credential Manager or the Secret Service on Linux.
- **SSH tunnel.** Reach a database behind a jump host: a key file, a password or your SSH agent, Hosts from `~/.ssh/config`, or paste your `ssh -L` command. Host keys go through `~/.ssh/known_hosts`, and a changed one stops the connection before anything is sent.
- **Import from the clipboard.** Copy a `.env`, a YAML config, Infisical rows or JSON, or a URL, and press `⌘V` on Home. One connection fills the dialog; several open a list to pick from.
- **Export and import connections.** Export… on Home writes the connections you tick to a `.ypacapy` file. Passwords stay out unless you lock them in with a passphrase for that file only (Argon2id, AES-256-GCM), which ypacapy doesn't keep. Import lists what the file holds first and never replaces a connection already on Home.

## <img src="docs/assets/icons/folder-tree.svg" width="24" height="24" align="top" alt="" /> Engines

| Engine | What stands out |
| --- | --- |
| **PostgreSQL, MySQL/MariaDB, SQLite** | Grid edits save in one transaction and roll back if any row's `UPDATE`/`DELETE` hits more or fewer than one row. Errors show `LINE n:` with a caret, like `psql`. |
| **Supabase** | Picks Session pooler, Transaction pooler or Direct from the host. On the Transaction pooler, statements aren't cached and the tab's schema rides along as `set local search_path`. A missing table after `set search_path` offers `schema.table`. Supabase's own schemas fold into one group. SSL is Require from the start. |
| **SQL Server** | Cancel uses a TDS attention signal: no second connection, no `KILL` permission. `GO 5` works. Errors read as SSMS prints them, line counted from the top of your script. |
| **Oracle** | Service name, SID, Easy Connect or a pasted TNS descriptor (kept as written), TCPS and SYSDBA/SYSOPER. The row limit goes in as `fetch first n rows only`; scripts split at `/`, and `DBMS_OUTPUT` shows in Messages. Cancel sends `alter system cancel sql` from a second session. Oracle's own schemas fold into one group. |
| **CockroachDB** | A `40001` retry error offers Run again; writes are never re-run on their own. Cancel sends `CANCEL QUERIES`. |
| **ClickHouse** | Live read progress (rows read of rows expected). Row limit goes in as a setting, so it works on queries a SQL parser can't read. `UInt64`/`Int128` keep every digit. |
| **DuckDB** | Extensions are never downloaded on their own. The guard asks about `COPY … TO`, `EXPORT DATABASE`, `INSTALL` and `LOAD`. A write-lock error names the program and PID holding it. |
| **Cassandra / ScyllaDB** | Pages by paging state, not offset. `ALLOW FILTERING` is offered on the error, never added for you. Reaches nodes behind Docker or a tunnel through the one host you gave. |
| **DynamoDB** | PartiQL, with an AWS profile (SSO and assume-role included) or keys, on AWS or DynamoDB Local / LocalStack. A select that would scan says so and offers `Query <index> instead`, never switching on its own. Grid edits save as one transaction, conditioned on the item as it was read. Each run shows the RCU/WCU it consumed. |
| **MongoDB** | mongosh text is parsed, never run as JavaScript. Each query box is checked before anything is sent. Pager uses the collection's estimate; count only on click. |
| **Redis** | `SCAN`, never `KEYS`; typing `KEYS` asks first and offers `SCAN`. A folder's menu deletes every key under its prefix, in batches you can stop. String edits use `SET … KEEPTTL`. `WRONGTYPE` offers the command for the key's real type. |
| **Elasticsearch / OpenSearch** | Console takes Kibana Dev Tools syntax. Daily indices fold into one row. Pages past 10,000 hits with `search_after`. |
| **Qdrant** | A pasted vector's length is checked against the collection before sending. Delete and snapshot open a console with the request written, never sent on a click. |

ER diagrams (pick tables, save the layout, export PNG / Mermaid / DBML / drawio) on PostgreSQL, CockroachDB, Supabase, MySQL/MariaDB, SQLite, SQL Server, Oracle and DuckDB.

DDL for a table, view, routine, schema or whole database, read from the catalog (Copy, Save as .sql, Open in a console) on PostgreSQL, Supabase, CockroachDB, MySQL/MariaDB, SQLite, SQL Server, Oracle, DuckDB, ClickHouse and Cassandra. Table and schema sizes from the catalog, only when you ask, on PostgreSQL, Supabase, MySQL/MariaDB, SQL Server, Oracle, ClickHouse, DynamoDB and MongoDB; SQLite and DuckDB show the file's size.

EXPLAIN plans as a tree with each step's cost, rows and share (`⇧⌘E`; Run with ANALYZE rolls writes back) on PostgreSQL, Supabase, CockroachDB, MySQL/MariaDB, SQLite and DuckDB. Query variables (`:name`, `${name}`) ask for their values before Run, and enum columns get their labels in autocomplete. Typos, unknown tables and unknown columns are underlined before you run, judged only from what's already loaded.

Follow a foreign key to the row it points at (`⌥↓`), and import a CSV into a table in one transaction, checked row by row first, on PostgreSQL, Supabase, CockroachDB, MySQL/MariaDB, SQLite, DuckDB, SQL Server and Oracle. Schema compare between two connections of the same engine writes the script that makes one match the other, and never runs it, on every engine with DDL.

## <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> Write guard

| Level | Before a protected statement |
| --- | --- |
| **None** | It runs. |
| **Low** | Confirm. |
| **Strict** | App passphrase, or Touch ID (macOS) if the connection allows it. |

- SQL is classified from the parsed statement (`sqlparser`), never a regex, including CTEs, `EXPLAIN ANALYZE` and multi-statement runs. Unparseable text asks.
- Non-SQL engines are classified by method, command or endpoint. Unknown writes ask.
- Lowering a Strict connection needs the passphrase too.
- **Warnings** at every level: a query that can return more than 100 rows, and `UPDATE` without `WHERE`.

## <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts

| Key | Action |
| --- | --- |
| `⌘↵` / `⇧⌘↵` | Run statement at cursor (or click the play beside its line number) / whole editor |
| `⌘T` / `⌘W` | New / close tab |
| `⇧⌘W` | Close the connection in front |
| `⌘P` / `⇧⌘P` | Quick open a table, view or tab / run an action |
| `⇧⌘E` | Explain the statement at cursor |
| `⌥↓` | Follow the picked cell's foreign key |
| `⌘S` | Save query, grid edits or diagram layout |
| `⌘/` | Toggle comment |
| `⌘J` | Console history |
| `⌥⌘A` | Running queries / Task manager |
| `⌘\` | Toggle sidebar |
| `⌘,` | Settings |
| `⌘V` on Home | Import connections from the clipboard |

On Windows and Linux it's `Ctrl` where macOS uses `⌘`, and the app says so.

## <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?

- The data folder holds `settings.toml`, `connections.toml` (no passwords) and `ypacapy.db` (history, saved queries, tabs, diagrams). It's `~/.config/ypacapy/` on macOS and Linux (`$XDG_CONFIG_HOME/ypacapy` if that's set) and `%APPDATA%\ypacapy` on Windows. The DuckDB driver goes in `~/Library/Application Support/ypacapy/drivers` on macOS.
- Passwords and the passphrase hash go in the system keyring under service `ypacapy`: the macOS login Keychain (not synced to iCloud), Windows Credential Manager (this PC only) or the Secret Service on Linux. Nothing secret is written to a file, except passwords you put in an exported `.ypacapy` file, locked with that file's passphrase.

Dev builds (`bun tauri dev`) use the same folder and keyring service as the app. To keep them apart, put `CONFIG_DIR=/some/folder` in a `.env` at the repo root (or in the environment): dev then uses that folder and keyring service `ypacapy_dev`. Release builds ignore `CONFIG_DIR`.

## <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it

Needs [Rust](https://rustup.rs), [Bun](https://bun.sh) and [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/) for your OS: the Xcode Command Line Tools on macOS, the MSVC build tools and WebView2 on Windows, `libwebkit2gtk-4.1-dev` and friends on Linux (the list is in `.github/workflows/check.yml`).

```sh
bun install
bun tauri dev        # hot reload (Vite on http://localhost:1420)
bun tauri build      # this OS's bundles (.dmg, setup .exe, .deb/.rpm/.AppImage)
bun run typecheck
```

- Tests: `cargo test` in `src-tauri`. `cargo test -- --ignored` adds tests that need the keyring or live servers (`YPACAPY_TEST_MONGO`, `YPACAPY_TEST_REDIS`, `YPACAPY_TEST_CRDB`, `YPACAPY_TEST_MARIA`, `YPACAPY_TEST_CH` + `YPACAPY_TEST_CH_PASSWORD`, `YPACAPY_TEST_CASS` + `YPACAPY_TEST_CASS_PASSWORD`, `YPACAPY_TEST_MSSQL` + `YPACAPY_TEST_MSSQL_PW`, `YPACAPY_TEST_ORACLE` (+ `YPACAPY_TEST_ORACLE_NOPRIV` for the cancel tests), `YPACAPY_TEST_DYNAMO` for DynamoDB Local (default `http://localhost:8000`); run SQL Server with `--test-threads=1`). `cargo test` also rewrites `src/bindings/`; commit it with the Rust change, CI fails when they differ. Frontend tests: `bun test`.
- DuckDB runs in a driver of its own: building it, running dev against it and how it ships are in [drivers/duckdb/README.md](drivers/duckdb/README.md).
- Seed data for each engine: [dev/seed/README.md](dev/seed/README.md).
- Agents start at [AGENTS.md](AGENTS.md).

<details>
<summary><b>Where things live</b></summary>

```
src-tauri/src/db.rs           SQL pools, catalog reads, run_query, cancel, heartbeat
src-tauri/src/db/             per-engine drivers (crdb, supabase, mssql, oracle, duckdb, clickhouse, cassandra, dynamodb, mongo, redis, elastic, qdrant), ERD, edits, history
src-tauri/src/db/mongo/shell.rs   mongosh text parsed into driver calls
src-tauri/src/db/redis/cli.rs     redis-cli parsing and command kinds
src-tauri/src/db/rest/req.rs      Dev Tools / Qdrant request parsing (kinds in elastic/guard.rs, qdrant/guard.rs)
vendor/tiberius               tiberius 0.13 with ypacapy's patches; see YPACAPY-PATCH.md
vendor/oracledb               oracledb with ypacapy's Breaker patch (Cancel); see YPACAPY-PATCH.md
src-tauri/src/guard.rs        write guard; guard/ holds the SQL Server, Oracle, ClickHouse, Cassandra, DuckDB and DynamoDB parts
src-tauri/src/auth.rs         passphrase and Touch ID
src-tauri/src/console.rs      console history
src-tauri/src/conns.rs        connections.toml; conns/ holds the engines, the model, the file, the commands and Export/Import (transfer.rs)
src-tauri/src/store.rs        ypacapy.db
src-tauri/src/keychain.rs     Keychain, Credential Manager, Secret Service
src-tauri/src/clipboard.rs    clipboard read for Import from clipboard
src-tauri/src/settings.rs     settings.toml
src/store.ts, src/store/      app state (zustand)
src/types.ts, src/types/      shared types: wire shapes, app state, guard vocabulary
src/bindings/                 TypeScript of the Rust types, written by `cargo test` (ts-rs); don't edit by hand
src/lib/engine/               one module per engine: its facts, fields and URL forms (registry.ts lists them)
src/lib/                      SQL/mongosh/redis-cli helpers, autocomplete, grid edits, ERD layout, themes, updater
src/components/               UI; each Foo.tsx has its Foo.css next to it; settings/ holds the Settings panes
site/                         GitHub Pages site
```

</details>

Bugs, ideas and PRs welcome.
