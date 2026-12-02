# Graph Report - ypacapy  (2026-12-02)

## Corpus Check
- 101 files · ~446,515 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 41 file(s) not represented in the graph (top: .css 36, (none) 4, .lock 1)
- WARNING: 41 of 184 files seen (22%) have no supported extractor and are missing from this graph entirely. It may look complete while representing only part of the codebase.

## Summary
- 2003 nodes · 5243 edges · 98 communities (73 shown, 25 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 174 edges (avg confidence: 0.78)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `406cb71f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- mongo_shell.rs
- RawExec
- Ask.tsx
- diagramTab.ts
- Home.tsx
- TaskManager.tsx
- sent
- Modals.tsx
- package.json
- with
- redis_cli.rs
- build-window.mjs
- Log
- QueryPane.tsx
- AboutModal.tsx
- redis.rs
- guard.rs
- react-dom
- execute
- ypacapy
- cache.yml
- SqlEditor.tsx
- tauri.conf.json
- ConsoleLog
- mongo.js
- time.ts
- erd.rs
- compilerOptions
- keychain.rs
- Sidebar.tsx
- DbState
- fonts.rs
- store.ts
- run_log.rs
- store.rs
- diagram.ts
- Engine
- default.json
- conns.rs
- Pool
- @tauri-apps/api
- [0.1.0] - 2026-11-19
- verify
- ypacapy
- ResultSet
- save_settings
- <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does
- README.md
- ResultGrid.tsx
- What to test where
- DbState
- redis.sh
- useStore
- lib.rs
- check_kinds
- classify
- paths.rs
- [0.1.1] - 2026-11-20
- .redis
- DiagramPane.tsx
- State
- types.ts
- TODO: Windows build (.msi / NSIS .exe)
- Changelog
- Phase 1: usable build
- CodeEditor.tsx
- DocCards.tsx
- [0.1.2] - 2026-11-25
- AGENTS.md
- themes.ts
- ConsoleHistory.tsx
- warnings
- SslMode
- LegacyGuard
- db.rs
- MongoTls
- SecurityLevel

## God Nodes (most connected - your core abstractions)
1. `State` - 60 edges
2. `useStore` - 55 edges
3. `icoC()` - 42 edges
4. `react` - 33 edges
5. `errText()` - 29 edges
6. `useCurrent()` - 29 edges
7. `ResultGrid()` - 29 edges
8. `DiagramPane()` - 29 edges
9. `run()` - 29 edges
10. `EmptyState()` - 28 edges

## Surprising Connections (you probably didn't know these)
- `Styles: one CSS file per component` --references--> `App()`  [INFERRED]
  CLAUDE.md → src/App.tsx
- `Fixed` --references--> `Tab`  [INFERRED]
  CHANGELOG.md → src/types.ts
- `save_settings()` --references--> `strict`  [INFERRED]
  src-tauri/src/settings.rs → tsconfig.json
- `rows_text()` --references--> `R`  [INFERRED]
  src-tauri/src/db.rs → src-tauri/src/mongo_shell.rs
- `DbState` --references--> `MOpen`  [INFERRED]
  src-tauri/src/db.rs → src-tauri/src/db/mongo.rs

## Import Cycles
- 1-file cycle: `src-tauri/src/db/redis.rs -> src-tauri/src/db/redis.rs`
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`

## Communities (98 total, 25 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.06
Nodes (48): Args, canonical(), client_options(), code_name(), coll_text(), collect(), collections(), CollInfo (+40 more)

### Community 1 - "mongo_shell.rs"
Cohesion: 0.09
Nodes (35): command_kind(), date(), describe(), err(), errors_point_at_the_place(), guard_kinds(), int(), kind() (+27 more)

### Community 3 - "Ask.tsx"
Cohesion: 0.06
Nodes (58): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+50 more)

### Community 4 - "diagramTab.ts"
Cohesion: 0.16
Nodes (15): DiagramLayout, DiagramModel, diagramModel(), tableKey(), withMoves(), diagramLayoutOf(), diagramModelOf(), diagramViews (+7 more)

### Community 5 - "Home.tsx"
Cohesion: 0.08
Nodes (30): lucide-react, react, react-dom, BoxMenu(), EngineIcon(), EnumEditor(), GroupSelect(), address() (+22 more)

### Community 6 - "TaskManager.tsx"
Cohesion: 0.11
Nodes (31): AppStrip(), ConnTile(), fill(), GLYPHS, ld(), Mongo(), Mysql(), Postgres() (+23 more)

### Community 7 - "sent"
Cohesion: 0.22
Nodes (10): again(), log(), nothing_is_sent_without_an_app(), sent(), start(), stats(), heartbeat(), open_one() (+2 more)

### Community 8 - "Modals.tsx"
Cohesion: 0.06
Nodes (52): LevelSelect(), ALL_KINDS, AppearancePane(), CONN_TABS, ConnectModal(), ConnQueriesPane(), ConnSecurityPane(), ConnTab (+44 more)

### Community 9 - "package.json"
Cohesion: 0.07
Nodes (37): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-process@^2, @tauri-apps/plugin-updater@^2 (+29 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (40): outputs, runs-on, steps, GITHUB_TOKEN, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, jobs, create-release (+32 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.09
Nodes (32): classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W, Kind (+24 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 13 - "Log"
Cohesion: 0.07
Nodes (25): a_dropped_call_waits_for_stopped(), APP, binds_trail_as_a_comment(), Ctx, Entry, Flag, Cancel, Err (+17 more)

### Community 14 - "QueryPane.tsx"
Cohesion: 0.07
Nodes (42): Box(), EmptyRow(), CtxSelect(), Elapsed(), ErrorState(), QueryContext(), QueryPane(), QueryResults() (+34 more)

### Community 15 - "AboutModal.tsx"
Cohesion: 0.09
Nodes (35): @tauri-apps/plugin-opener@^2, @tauri-apps/plugin-opener, DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql() (+27 more)

### Community 16 - "redis.rs"
Cohesion: 0.09
Nodes (37): count(), arg_text(), b(), c(), cell(), col(), console_history_masks_passwords(), entries() (+29 more)

### Community 17 - "guard.rs"
Cohesion: 0.06
Nodes (19): ALTER, available(), BIG_LIMIT, classify_stmt(), CREATE, DELETE, DROP, GRANT (+11 more)

### Community 19 - "execute"
Cohesion: 0.20
Nodes (11): Applied, Done, Failed, Miss, TimedOut, Exec, Cancelled, Done (+3 more)

### Community 20 - "ypacapy"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/ban.svg" width="24" height="24" align="top" alt="" /> Never on the wishlist, <img src="docs/assets/icons/circle-help.svg" width="24" height="24" align="top" alt="" /> Why another database client?, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Get it, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> The write guard, <img src="docs/assets/icons/users.svg" width="24" height="24" align="top" alt="" /> Come soak with us (+1 more)

### Community 21 - "cache.yml"
Cohesion: 0.08
Nodes (24): jobs, macos, runs-on, steps, strategy, target, name, on (+16 more)

### Community 22 - "SqlEditor.tsx"
Cohesion: 0.12
Nodes (24): Base, CLAUSE, completeContext(), Ctx, findSchema(), findTable(), isName(), Item (+16 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "time.ts"
Cohesion: 0.36
Nodes (7): PassphraseManager(), ago(), clock(), dayLabel(), startOfDay(), ttlLeft(), when()

### Community 27 - "erd.rs"
Cohesion: 0.19
Nodes (24): add_uniques(), among(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of(), kind_of() (+16 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.13
Nodes (16): check_passphrase(), clear_passphrase(), delete(), derive(), get(), get_string(), has_passphrase(), hex() (+8 more)

### Community 30 - "Sidebar.tsx"
Cohesion: 0.09
Nodes (41): ConnWork(), SIDEBAR_DEFAULT, CollectionPane(), Picker(), EmptyState(), Keys(), Obj(), QueryChip() (+33 more)

### Community 31 - "DbState"
Cohesion: 0.16
Nodes (22): apply_edits(), apply_edits_in(), cancel_query(), check_schema(), close_connection(), col(), ColumnBrief, DbState (+14 more)

### Community 32 - "fonts.rs"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 33 - "store.ts"
Cohesion: 0.08
Nodes (26): Fixed, RunItem, AskSubject, flushWorkspace(), keptDiagrams(), KeptKey, KeptQuery, KeptTable (+18 more)

### Community 34 - "run_log.rs"
Cohesion: 0.13
Nodes (15): Started, docs_set(), Collected, End, Cancelled, Done, Failed, entries() (+7 more)

### Community 35 - "store.rs"
Cohesion: 0.22
Nodes (13): now_ms(), clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace() (+5 more)

### Community 36 - "diagram.ts"
Cohesion: 0.12
Nodes (30): anchorY(), BODY_PAD, Box, boxSize(), Cardinality, cardinality(), DiagramColumn, DiagramDetail (+22 more)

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
Cohesion: 0.15
Nodes (22): apply(), catalog(), conn(), connect(), done(), first(), Open, open() (+14 more)

### Community 42 - "@tauri-apps/api"
Cohesion: 0.40
Nodes (4): @tauri-apps/api@^2.0.0, @tauri-apps/api, FontList, systemFonts()

### Community 47 - "[0.1.0] - 2026-11-19"
Cohesion: 0.67
Nodes (3): [0.1.0] - 2026-11-19, Added, Changed

### Community 48 - "verify"
Cohesion: 0.16
Nodes (11): approve_default_lowering(), authenticate_owner(), disable_passphrase(), evaluate(), GuardState, Inner, lock_protect(), reset_passphrase() (+3 more)

### Community 51 - "ResultSet"
Cohesion: 0.29
Nodes (3): Cells, ColMeta, ResultSet

### Community 52 - "save_settings"
Cohesion: 0.21
Nodes (8): config_dir(), config_path(), write_atomic(), load_settings(), read_file(), save_settings(), SettingsState, strip_nulls()

### Community 55 - "<img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> The SQL console, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Results, tables and editing, <img src="docs/assets/icons/folder-tree.svg" width="20" height="20" align="top" alt="" /> Connections and the schema tree, <img src="docs/assets/icons/history.svg" width="20" height="20" align="top" alt="" /> History and saved queries, <img src="docs/assets/icons/key-round.svg" width="20" height="20" align="top" alt="" /> Redis, <img src="docs/assets/icons/leaf.svg" width="20" height="20" align="top" alt="" /> MongoDB, <img src="docs/assets/icons/network.svg" width="20" height="20" align="top" alt="" /> ER diagrams, <img src="docs/assets/icons/palette.svg" width="20" height="20" align="top" alt="" /> Make it yours (+1 more)

### Community 57 - "ResultGrid.tsx"
Cohesion: 0.06
Nodes (56): @tauri-apps/plugin-dialog, useEditTarget(), AnyFormat, Cell(), CellEditor(), DocsActions(), GridEdit, GridRow (+48 more)

### Community 58 - "What to test where"
Cohesion: 0.22
Nodes (9): ER diagrams, MongoDB (`capy`), Redis, Result grid and editing, Schema tree and connections, SQL console, Table tabs and column editor, What to test where (+1 more)

### Community 59 - "DbState"
Cohesion: 0.13
Nodes (15): Affected, capitalise(), guard_ask(), host_of(), pg_position(), port_of(), run_error(), run_query() (+7 more)

### Community 61 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 62 - "useStore"
Cohesion: 0.15
Nodes (21): App(), stack(), useTypeTokens(), LABEL, LinkBar(), LinkNote(), Mark(), SideLink() (+13 more)

### Community 63 - "lib.rs"
Cohesion: 0.10
Nodes (13): Beat, beat_pool!, heartbeat(), start_heartbeat(), ABOUT, build(), CHECK_UPDATES, CLOSE_TAB (+5 more)

### Community 65 - "check_kinds"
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

### Community 71 - ".redis"
Cohesion: 0.15
Nodes (23): against_a_server(), client(), connect(), db_of(), DbState, err_text(), group(), KeyInfo (+15 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.11
Nodes (22): blobBase64(), Box, BoxItem, clampZoom(), CODE, CodeDialog(), DETAILS, DiagramPane() (+14 more)

### Community 73 - "State"
Cohesion: 0.05
Nodes (3): State, Approval, TableOrder

### Community 74 - "types.ts"
Cohesion: 0.11
Nodes (23): KeyFolder, Ask, CollInfo, ColumnBrief, DEFAULT_LEVEL, ErdColumn, ErdKey, HistoryEntry (+15 more)

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "Changelog"
Cohesion: 0.17
Nodes (12): [0.0.1] - 2026-11-18, [0.1.3] - 2026-11-26, [0.1.4] - 2026-11-30, Added, Added, Added, Changed, Changed (+4 more)

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 79 - "CodeEditor.tsx"
Cohesion: 0.16
Nodes (7): CodeEditor, Completer, ItemIcon(), Marked(), Props, shiftLines(), TYPE_ICON

### Community 80 - "DocCards.tsx"
Cohesion: 0.06
Nodes (70): DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit, EMPTY (+62 more)

### Community 94 - "[0.1.2] - 2026-11-25"
Cohesion: 0.50
Nodes (4): [0.1.2] - 2026-11-25, Added, Changed, Fixed

### Community 95 - "AGENTS.md"
Cohesion: 0.50
Nodes (3): AGENTS.md, Project knowledge: read the graphify graph first, Styles: one CSS file per component

### Community 96 - "themes.ts"
Cohesion: 0.15
Nodes (23): useTheme(), SchemeRow(), CONN_HEX_BY_ID, alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME (+15 more)

### Community 97 - "ConsoleHistory.tsx"
Cohesion: 0.14
Nodes (10): ConsoleHistory(), keep(), kept(), NONE, Stmt(), ConsoleEntry, listenConsole(), useConsoleLog (+2 more)

### Community 98 - "warnings"
Cohesion: 0.38
Nodes (7): big_limits_warn_above_100(), update_without_where_warns(), warned(), Warning, BigLimit, UpdateAll, warnings()

### Community 99 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 101 - "LegacyGuard"
Cohesion: 0.50
Nodes (4): LegacyGuard, Confirm, Run, Verify

### Community 102 - "db.rs"
Cohesion: 0.05
Nodes (17): BEAT_WAIT, HARD_CAP, Link, impl_affected!, impl_cells!, impl_raw!, mysql_default(), mysql_defaults_read_as_sql() (+9 more)

### Community 103 - "MongoTls"
Cohesion: 0.50
Nodes (4): MongoTls, Insecure, Off, On

### Community 104 - "SecurityLevel"
Cohesion: 0.50
Nodes (4): SecurityLevel, Low, None, Strict

## Knowledge Gaps
- **52 isolated node(s):** `Cancelled`, `Done`, `Failed`, `Refused`, `Db` (+47 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 605 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **25 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `State` connect `State` to `store.ts`, `ConsoleHistory.tsx`, `Ask.tsx`, `Modals.tsx`, `types.ts`, `ResultGrid.tsx`, `useStore`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._
- **What connects `Cancelled`, `Done`, `Failed` to the rest of the system?**
  _52 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.060867293625914316 - nodes in this community are weakly interconnected._
- **Why does `SettingsState` connect `save_settings` to `mongo.rs`, `check_kinds`, `warnings`, `db.rs`, `.redis`, `conns.rs`, `redis.rs`, `DbState`, `DbState`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `mongo_shell.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.08509615384615385 - nodes in this community are weakly interconnected._
- **Why does `react` connect `Home.tsx` to `ConsoleHistory.tsx`, `Ask.tsx`, `TaskManager.tsx`, `DiagramPane.tsx`, `package.json`, `Modals.tsx`, `QueryPane.tsx`, `CodeEditor.tsx`, `AboutModal.tsx`, `DocCards.tsx`, `react-dom`, `ResultGrid.tsx`, `Sidebar.tsx`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
- **Should `Ask.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06037000973709834 - nodes in this community are weakly interconnected._