# Graph Report - ypacapy  (2026-12-02)

## Corpus Check
- 101 files · ~445,822 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 41 file(s) not represented in the graph (top: .css 36, (none) 4, .lock 1)
- WARNING: 41 of 184 files seen (22%) have no supported extractor and are missing from this graph entirely. It may look complete while representing only part of the codebase.

## Summary
- 2000 nodes · 5239 edges · 92 communities (70 shown, 22 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 173 edges (avg confidence: 0.77)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `2ec827a8`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- mongo_shell.rs
- RawExec
- Ask.tsx
- edit.ts
- Home.tsx
- TaskManager.tsx
- themes.ts
- Modals.tsx
- package.json
- with
- redis_cli.rs
- build-window.mjs
- warnings
- QueryPane.tsx
- AboutModal.tsx
- redis.rs
- guard.rs
- react-dom
- console.rs
- ypacapy
- cache.yml
- SqlEditor.tsx
- tauri.conf.json
- ConsoleHistory.tsx
- mongo.js
- UpdateChip.tsx
- erd.rs
- compilerOptions
- keychain.rs
- App.tsx
- .get
- fonts.rs
- types.ts
- ConnectModal
- store.rs
- diagram.ts
- Engine
- default.json
- conns.rs
- Pool
- catalog
- Changelog
- verify
- ypacapy
- ResultSet
- save_settings
- Sidebar.tsx
- sql.ts
- <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does
- README.md
- ResultGrid.tsx
- What to test where
- DbState
- redis.sh
- SslMode
- lib.rs
- check
- classify
- paths.rs
- [0.1.1] - 2026-11-20
- LegacyGuard
- DiagramPane.tsx
- State
- MongoTls
- SecurityLevel
- TODO: Windows build (.msi / NSIS .exe)
- [0.1.0] - 2026-11-19
- Phase 1: usable build
- [0.1.3] - 2026-11-26
- DocCards.tsx
- db.rs

## God Nodes (most connected - your core abstractions)
1. `State` - 60 edges
2. `useStore` - 55 edges
3. `icoC()` - 42 edges
4. `react` - 33 edges
5. `useCurrent()` - 29 edges
6. `ResultGrid()` - 29 edges
7. `errText()` - 29 edges
8. `DiagramPane()` - 29 edges
9. `run()` - 29 edges
10. `EmptyState()` - 28 edges

## Surprising Connections (you probably didn't know these)
- `Styles: one CSS file per component` --references--> `App()`  [INFERRED]
  CLAUDE.md → src/App.tsx
- `save_settings()` --references--> `strict`  [INFERRED]
  src-tauri/src/settings.rs → tsconfig.json
- `rows_text()` --references--> `R`  [INFERRED]
  src-tauri/src/db.rs → src-tauri/src/mongo_shell.rs
- `build()` --references--> `R`  [INFERRED]
  src-tauri/src/lib.rs → src-tauri/src/mongo_shell.rs
- `on_event()` --references--> `R`  [INFERRED]
  src-tauri/src/lib.rs → src-tauri/src/mongo_shell.rs

## Import Cycles
- 1-file cycle: `src-tauri/src/db/redis.rs -> src-tauri/src/db/redis.rs`
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`

## Communities (92 total, 22 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.06
Nodes (56): log(), nothing_is_sent_without_an_app(), on(), scope(), start(), Args, canonical(), client_options() (+48 more)

### Community 1 - "mongo_shell.rs"
Cohesion: 0.09
Nodes (35): command_kind(), date(), describe(), err(), errors_point_at_the_place(), guard_kinds(), int(), kind() (+27 more)

### Community 3 - "Ask.tsx"
Cohesion: 0.07
Nodes (61): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+53 more)

### Community 4 - "edit.ts"
Cohesion: 0.16
Nodes (17): kindOf(), AFTER_FROM, column(), editPlan(), ident(), isName(), kw(), literal() (+9 more)

### Community 5 - "Home.tsx"
Cohesion: 0.08
Nodes (26): lucide-react, react, EnumEditor(), GroupSelect(), address(), dropAttr(), DropKey, ENGINE_WORDS (+18 more)

### Community 6 - "TaskManager.tsx"
Cohesion: 0.09
Nodes (37): AppStrip(), ConnTile(), EngineIcon(), fill(), GLYPHS, ld(), Mongo(), Mysql() (+29 more)

### Community 7 - "themes.ts"
Cohesion: 0.17
Nodes (21): useTheme(), alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME, FAMILIES, findScheme() (+13 more)

### Community 8 - "Modals.tsx"
Cohesion: 0.05
Nodes (36): ALL_KINDS, CONN_TABS, ConnTab, MONGO_ALL, MONGO_TLS, MONO_FONTS, MY_SSL, PassphraseManager() (+28 more)

### Community 9 - "package.json"
Cohesion: 0.06
Nodes (40): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-process@^2 (+32 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (40): outputs, runs-on, steps, GITHUB_TOKEN, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, jobs, create-release (+32 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.08
Nodes (32): classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W, Kind (+24 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 13 - "warnings"
Cohesion: 0.38
Nodes (7): big_limits_warn_above_100(), update_without_where_warns(), warned(), Warning, BigLimit, UpdateAll, warnings()

### Community 14 - "QueryPane.tsx"
Cohesion: 0.10
Nodes (35): CtxSelect(), Elapsed(), ErrorState(), QueryContext(), QueryPane(), QueryResults(), RefreshBtn(), RunGroup() (+27 more)

### Community 15 - "AboutModal.tsx"
Cohesion: 0.18
Nodes (20): DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line() (+12 more)

### Community 16 - "redis.rs"
Cohesion: 0.06
Nodes (66): again(), count(), sent(), against_a_server(), arg_text(), b(), c(), cell() (+58 more)

### Community 17 - "guard.rs"
Cohesion: 0.06
Nodes (19): ALTER, available(), BIG_LIMIT, classify_stmt(), CREATE, DELETE, DROP, GRANT (+11 more)

### Community 18 - "react-dom"
Cohesion: 0.47
Nodes (3): react-dom, ghost(), installModalExit()

### Community 19 - "console.rs"
Cohesion: 0.05
Nodes (37): a_dropped_call_waits_for_stopped(), APP, binds_trail_as_a_comment(), Ctx, Entry, Flag, Cancel, Err (+29 more)

### Community 20 - "ypacapy"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/ban.svg" width="24" height="24" align="top" alt="" /> Never on the wishlist, <img src="docs/assets/icons/circle-help.svg" width="24" height="24" align="top" alt="" /> Why another database client?, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Get it, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> The write guard, <img src="docs/assets/icons/users.svg" width="24" height="24" align="top" alt="" /> Come soak with us (+1 more)

### Community 21 - "cache.yml"
Cohesion: 0.08
Nodes (24): jobs, macos, runs-on, steps, strategy, target, name, on (+16 more)

### Community 22 - "SqlEditor.tsx"
Cohesion: 0.13
Nodes (23): Base, CLAUSE, completeContext(), Ctx, findSchema(), findTable(), isName(), Item (+15 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 24 - "ConsoleHistory.tsx"
Cohesion: 0.12
Nodes (11): ConsoleHistory(), keep(), kept(), NONE, Stmt(), ConsoleEntry, ConsoleLog, listenConsole() (+3 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "UpdateChip.tsx"
Cohesion: 0.11
Nodes (16): @tauri-apps/plugin-opener@^2, @tauri-apps/plugin-opener, Notes(), UpdateChip(), checkForUpdate(), hasPendingUpdate(), installUpdate(), message() (+8 more)

### Community 27 - "erd.rs"
Cohesion: 0.19
Nodes (24): add_uniques(), among(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of(), kind_of() (+16 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.13
Nodes (16): check_passphrase(), clear_passphrase(), delete(), derive(), get(), get_string(), has_passphrase(), hex() (+8 more)

### Community 30 - "App.tsx"
Cohesion: 0.14
Nodes (18): App(), SIDEBAR_DEFAULT, stack(), useTypeTokens(), LABEL, LinkBar(), LinkNote(), Mark() (+10 more)

### Community 31 - ".get"
Cohesion: 0.17
Nodes (20): capitalise(), check_schema(), err_text(), host_of(), load_schema(), open_connection(), open_connection_in(), OpenInfo (+12 more)

### Community 32 - "fonts.rs"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 33 - "types.ts"
Cohesion: 0.07
Nodes (45): KeyFolder, AskSubject, flushWorkspace(), keptDiagrams(), KeptKey, KeptQuery, KeptTable, lastWritten (+37 more)

### Community 34 - "ConnectModal"
Cohesion: 0.14
Nodes (25): AppearancePane(), ConnectModal(), ConnQueriesPane(), ConnSecurityPane(), connUrl(), DataPane(), FontRow(), fromTri() (+17 more)

### Community 35 - "store.rs"
Cohesion: 0.22
Nodes (13): now_ms(), clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace() (+5 more)

### Community 36 - "diagram.ts"
Cohesion: 0.10
Nodes (35): Box, anchorY(), BODY_PAD, Box, boxSize(), Cardinality, cardinality(), DiagramColumn (+27 more)

### Community 38 - "Engine"
Cohesion: 0.29
Nodes (6): Engine, Mongo, Mysql, Postgres, Redis, Sqlite

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.16
Nodes (31): clean_group(), Conn, conn(), ConnFile, ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection() (+23 more)

### Community 41 - "Pool"
Cohesion: 0.12
Nodes (29): Applied, Done, Failed, Miss, TimedOut, apply(), conn(), connect() (+21 more)

### Community 42 - "catalog"
Cohesion: 0.25
Nodes (7): catalog(), col(), ColumnBrief, name(), table_columns(), table_columns_in(), truthy()

### Community 47 - "Changelog"
Cohesion: 0.17
Nodes (12): [0.0.1] - 2026-11-18, [0.1.2] - 2026-11-25, [0.1.4] - 2026-11-30, Added, Added, Added, Changed, Changed (+4 more)

### Community 48 - "verify"
Cohesion: 0.16
Nodes (11): approve_default_lowering(), authenticate_owner(), disable_passphrase(), evaluate(), GuardState, Inner, lock_protect(), reset_passphrase() (+3 more)

### Community 51 - "ResultSet"
Cohesion: 0.29
Nodes (3): Cells, ColMeta, ResultSet

### Community 52 - "save_settings"
Cohesion: 0.21
Nodes (8): config_dir(), config_path(), write_atomic(), load_settings(), read_file(), save_settings(), SettingsState, strip_nulls()

### Community 53 - "Sidebar.tsx"
Cohesion: 0.11
Nodes (38): ConnWork(), CollectionPane(), Picker(), EmptyRow(), EmptyState(), Keys(), Obj(), QueryChip() (+30 more)

### Community 54 - "sql.ts"
Cohesion: 0.14
Nodes (15): highlightJson(), highlightPlain(), DIALECT, ENGINE_LABEL, ENGINE_NAME, esc(), highlightInline(), highlightSql() (+7 more)

### Community 55 - "<img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> The SQL console, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Results, tables and editing, <img src="docs/assets/icons/folder-tree.svg" width="20" height="20" align="top" alt="" /> Connections and the schema tree, <img src="docs/assets/icons/history.svg" width="20" height="20" align="top" alt="" /> History and saved queries, <img src="docs/assets/icons/key-round.svg" width="20" height="20" align="top" alt="" /> Redis, <img src="docs/assets/icons/leaf.svg" width="20" height="20" align="top" alt="" /> MongoDB, <img src="docs/assets/icons/network.svg" width="20" height="20" align="top" alt="" /> ER diagrams, <img src="docs/assets/icons/palette.svg" width="20" height="20" align="top" alt="" /> Make it yours (+1 more)

### Community 56 - "README.md"
Cohesion: 0.22
Nodes (5): AGENTS.md, Project knowledge: read the graphify graph first, Styles: one CSS file per component, Dummy data for live testing, Load it

### Community 57 - "ResultGrid.tsx"
Cohesion: 0.07
Nodes (37): Box(), AnyFormat, Cell(), CellEditor(), CellMenu(), DocsActions(), GridRow, jsonHtml() (+29 more)

### Community 58 - "What to test where"
Cohesion: 0.22
Nodes (9): ER diagrams, MongoDB (`capy`), Redis, Result grid and editing, Schema tree and connections, SQL console, Table tabs and column editor, What to test where (+1 more)

### Community 59 - "DbState"
Cohesion: 0.13
Nodes (17): Affected, apply_edits(), apply_edits_in(), cancel_query(), close_connection(), DbState, EditOutcome, EditRequest (+9 more)

### Community 61 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 62 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 63 - "lib.rs"
Cohesion: 0.11
Nodes (12): Beat, beat_pool!, start_heartbeat(), ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW (+4 more)

### Community 65 - "check"
Cohesion: 0.29
Nodes (10): Approval, Confirm, Passphrase, TouchId, approve_lowering(), Ask, authenticate(), check() (+2 more)

### Community 66 - "classify"
Cohesion: 0.17
Nodes (16): Classified, classify(), classify_tokens(), console_history_splits_statements(), dialect(), fallback_tokenizer(), is_final(), is_query() (+8 more)

### Community 67 - "paths.rs"
Cohesion: 0.28
Nodes (4): APP_DIR, base64(), decode_base64(), write_binary_file()

### Community 70 - "[0.1.1] - 2026-11-20"
Cohesion: 0.50
Nodes (4): [0.1.1] - 2026-11-20, Added, Changed, Fixed

### Community 71 - "LegacyGuard"
Cohesion: 0.50
Nodes (4): LegacyGuard, Confirm, Run, Verify

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.08
Nodes (32): blobBase64(), BoxItem, BoxMenu(), clampZoom(), CODE, CodeDialog(), DETAILS, DiagramPane() (+24 more)

### Community 73 - "State"
Cohesion: 0.05
Nodes (5): Edits, State, Approval, Saved, TableOrder

### Community 74 - "MongoTls"
Cohesion: 0.50
Nodes (4): MongoTls, Insecure, Off, On

### Community 75 - "SecurityLevel"
Cohesion: 0.50
Nodes (4): SecurityLevel, Low, None, Strict

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "[0.1.0] - 2026-11-19"
Cohesion: 0.67
Nodes (3): [0.1.0] - 2026-11-19, Added, Changed

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 79 - "[0.1.3] - 2026-11-26"
Cohesion: 0.67
Nodes (3): [0.1.3] - 2026-11-26, Added, Changed

### Community 80 - "DocCards.tsx"
Cohesion: 0.06
Nodes (72): DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit, EMPTY (+64 more)

### Community 102 - "db.rs"
Cohesion: 0.05
Nodes (14): BEAT_WAIT, HARD_CAP, Link, impl_affected!, impl_cells!, impl_raw!, mysql_default(), mysql_defaults_read_as_sql() (+6 more)

## Knowledge Gaps
- **52 isolated node(s):** `ypacapy`, `Cancelled`, `Done`, `Failed`, `Refused` (+47 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 604 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **22 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `State` connect `State` to `types.ts`, `ConnectModal`, `Ask.tsx`, `AboutModal.tsx`, `DocCards.tsx`, `ResultGrid.tsx`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._
- **What connects `ypacapy`, `Cancelled`, `Done` to the rest of the system?**
  _52 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.057345360824742266 - nodes in this community are weakly interconnected._
- **Why does `SettingsState` connect `save_settings` to `mongo.rs`, `check`, `db.rs`, `conns.rs`, `warnings`, `redis.rs`, `DbState`?**
  _High betweenness centrality (0.019) - this node is a cross-community bridge._
- **Should `mongo_shell.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.08509615384615385 - nodes in this community are weakly interconnected._
- **Why does `App()` connect `App.tsx` to `Ask.tsx`, `Home.tsx`, `TaskManager.tsx`, `themes.ts`, `react-dom`, `Sidebar.tsx`, `README.md`, `ConsoleHistory.tsx`?**
  _High betweenness centrality (0.019) - this node is a cross-community bridge._
- **Should `Ask.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06527682843472317 - nodes in this community are weakly interconnected._