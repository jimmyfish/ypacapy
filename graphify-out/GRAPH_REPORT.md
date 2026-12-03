# Graph Report - ypacapy  (2026-12-03)

## Corpus Check
- 109 files · ~516,135 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 44 file(s) not represented in the graph (top: .css 39, (none) 4, .lock 1)
- WARNING: 44 of 214 files seen (21%) have no supported extractor and are missing from this graph entirely. It may look complete while representing only part of the codebase.

## Summary
- 2215 nodes · 5876 edges · 112 communities (88 shown, 24 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 205 edges (avg confidence: 0.78)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `b62e1863`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- mongo_shell.rs
- RawExec
- ColumnEditor.tsx
- es_req.rs
- Home.tsx
- TaskManager.tsx
- sent
- elastic.rs
- package.json
- with
- redis_cli.rs
- build-window.mjs
- console.rs
- KeyPane.tsx
- AboutModal.tsx
- redis.rs
- guard.rs
- pages.yml
- updater.ts
- ypacapy
- cache.yml
- CodeEditor.tsx
- tauri.conf.json
- diagram.ts
- mongo.js
- AuthDialog.tsx
- erd.rs
- compilerOptions
- keychain.rs
- Sidebar.tsx
- DbState
- fonts.rs
- store.ts
- run_log.rs
- store.rs
- esreq.ts
- ConsoleHistory.tsx
- Engine
- default.json
- conns.rs
- Pool
- Modals.tsx
- Ask.tsx
- diagramTab.ts
- SearchAuth
- disable_passphrase
- ypacapy
- ResultSet
- save_settings
- Log
- AGENTS.md
- <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does
- CollectionPane.tsx
- ResultGrid.tsx
- What to test where
- DbState
- devDependencies
- redis.sh
- diagramExport.ts
- super
- count
- check
- classify
- paths.rs
- elastic.sh
- Changelog
- redis_scan_in
- DiagramPane.tsx
- State
- types.ts
- warnings
- TODO: Windows build (.msi / NSIS .exe)
- [Unreleased]
- Phase 1: usable build
- ConsoleLog
- DocCards.tsx
- UpdateChip.tsx
- [0.1.2] - 2026-11-25
- UpdateChip
- themes.ts
- main.tsx
- SslMode
- LegacyGuard
- db.rs
- SecurityLevel
- load
- scripts
- mongosh.ts
- rediscli.ts
- MongoTls
- [0.1.0] - 2026-11-19

## God Nodes (most connected - your core abstractions)
1. `State` - 62 edges
2. `useStore` - 57 edges
3. `icoC()` - 45 edges
4. `react` - 34 edges
5. `useCurrent()` - 32 edges
6. `EmptyState()` - 31 edges
7. `errText()` - 31 edges
8. `ResultGrid()` - 31 edges
9. `DiagramPane()` - 29 edges
10. `DocCards()` - 29 edges

## Surprising Connections (you probably didn't know these)
- `Styles: one CSS file per component` --references--> `App()`  [INFERRED]
  CLAUDE.md → src/App.tsx
- `Fixed` --references--> `Tab`  [INFERRED]
  CHANGELOG.md → src/types.ts
- `save_settings()` --references--> `strict`  [INFERRED]
  src-tauri/src/settings.rs → tsconfig.json
- `rows_text()` --references--> `R`  [INFERRED]
  src-tauri/src/db.rs → src-tauri/src/mongo_shell.rs
- `QueryResults()` --indirect_call--> `hitDoc()`  [INFERRED]
  src/components/QueryPane.tsx → src/lib/esreq.ts

## Import Cycles
- 1-file cycle: `src-tauri/src/db/redis.rs -> src-tauri/src/db/redis.rs`
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`

## Communities (112 total, 24 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.06
Nodes (51): Args, canonical(), client_options(), code_name(), coll_text(), collect(), CollInfo, conn() (+43 more)

### Community 1 - "mongo_shell.rs"
Cohesion: 0.06
Nodes (41): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run(), set_dev_dock_icon() (+33 more)

### Community 3 - "ColumnEditor.tsx"
Cohesion: 0.16
Nodes (27): AlterColumnsAsk(), ColumnEditor(), LABEL, plural(), tabWhere(), TYPES, alterStatements(), alterText() (+19 more)

### Community 4 - "es_req.rs"
Cohesion: 0.14
Nodes (23): bulk_bodies_are_one_object_per_line(), comment(), is_final(), Kind, kind(), Read, Write, KINDS (+15 more)

### Community 5 - "Home.tsx"
Cohesion: 0.08
Nodes (28): lucide-react, react, Box, BoxMenu(), DiagramPane(), GroupSelect(), address(), dropAttr() (+20 more)

### Community 6 - "TaskManager.tsx"
Cohesion: 0.08
Nodes (43): AppStrip(), ConnTile(), Elasticsearch(), EngineIcon(), fill(), GLYPHS, ld(), Mongo() (+35 more)

### Community 7 - "sent"
Cohesion: 0.15
Nodes (20): log(), nothing_is_sent_without_an_app(), sent(), start(), collections(), stats(), against_a_server(), client() (+12 more)

### Community 8 - "elastic.rs"
Cohesion: 0.07
Nodes (61): Beat, Auth, Basic, Key, None, base_url(), buckets(), cat_table() (+53 more)

### Community 9 - "package.json"
Cohesion: 0.11
Nodes (23): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+15 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (40): outputs, runs-on, steps, GITHUB_TOKEN, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, jobs, create-release (+32 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.09
Nodes (32): classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W, Kind (+24 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 13 - "console.rs"
Cohesion: 0.11
Nodes (16): a_dropped_call_waits_for_stopped(), again(), APP, binds_trail_as_a_comment(), Ctx, Entry, in_flight(), init() (+8 more)

### Community 14 - "KeyPane.tsx"
Cohesion: 0.09
Nodes (25): highlightJson(), highlightPlain(), isJson(), JsonLine(), KeyPane(), KeyTtl(), looksBinary(), minifyJson() (+17 more)

### Community 15 - "AboutModal.tsx"
Cohesion: 0.21
Nodes (18): DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line() (+10 more)

### Community 16 - "redis.rs"
Cohesion: 0.12
Nodes (33): arg_text(), b(), c(), cell(), col(), console_history_masks_passwords(), entries(), escaped() (+25 more)

### Community 17 - "guard.rs"
Cohesion: 0.06
Nodes (19): ALTER, available(), BIG_LIMIT, classify_stmt(), CREATE, DELETE, DROP, GRANT (+11 more)

### Community 18 - "pages.yml"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 19 - "updater.ts"
Cohesion: 0.33
Nodes (7): checkForUpdate(), hasPendingUpdate(), installUpdate(), message(), NOTE_PREFIX, REPO_URL, restartToUpdate()

### Community 20 - "ypacapy"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/ban.svg" width="24" height="24" align="top" alt="" /> Never on the wishlist, <img src="docs/assets/icons/circle-help.svg" width="24" height="24" align="top" alt="" /> Why another database client?, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Get it, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> The write guard, <img src="docs/assets/icons/users.svg" width="24" height="24" align="top" alt="" /> Come soak with us (+1 more)

### Community 21 - "cache.yml"
Cohesion: 0.08
Nodes (24): jobs, macos, runs-on, steps, strategy, target, name, on (+16 more)

### Community 22 - "CodeEditor.tsx"
Cohesion: 0.07
Nodes (41): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, Stmt() (+33 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 24 - "diagram.ts"
Cohesion: 0.12
Nodes (19): BODY_PAD, Box, boxSize(), Cardinality, DiagramColumn, DiagramDetail, DiagramEdge, DiagramRef (+11 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "AuthDialog.tsx"
Cohesion: 0.15
Nodes (11): AuthDialog(), Caps(), Err(), Head(), PASS, PassField(), PassKind, PassphraseDialog() (+3 more)

### Community 27 - "erd.rs"
Cohesion: 0.14
Nodes (28): catalog(), col(), err_text(), add_uniques(), among(), diagram(), ErdColumn, ErdKey (+20 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.13
Nodes (16): check_passphrase(), clear_passphrase(), delete(), derive(), get(), get_string(), has_passphrase(), hex() (+8 more)

### Community 30 - "Sidebar.tsx"
Cohesion: 0.10
Nodes (39): App(), SIDEBAR_DEFAULT, stack(), useTypeTokens(), LABEL, LinkBar(), LinkNote(), Mark() (+31 more)

### Community 31 - "DbState"
Cohesion: 0.17
Nodes (20): capitalise(), check_schema(), ColumnBrief, err_text(), host_of(), load_schema(), outside(), password_for() (+12 more)

### Community 32 - "fonts.rs"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 33 - "store.ts"
Cohesion: 0.08
Nodes (24): withLinked(), AskAlt, AskEffect, AskIcon, AskTone, esAfter, flushWorkspace(), keptDiagrams() (+16 more)

### Community 34 - "run_log.rs"
Cohesion: 0.13
Nodes (14): Started, docs_set(), Collected, End, Cancelled, Done, Failed, Finished (+6 more)

### Community 35 - "store.rs"
Cohesion: 0.23
Nodes (12): clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace(), LocalStore (+4 more)

### Community 36 - "esreq.ts"
Cohesion: 0.18
Nodes (21): bodyLine(), colType(), ES_EXT, ES_FORMATS, esc(), EsFormat, esWriteTitle(), flatten() (+13 more)

### Community 37 - "ConsoleHistory.tsx"
Cohesion: 0.10
Nodes (19): ConsoleHistory(), EntryCard(), keep(), kept(), LANG, lineSegs(), markErr(), NONE (+11 more)

### Community 38 - "Engine"
Cohesion: 0.20
Nodes (8): Engine, Elasticsearch, Mongo, Mysql, Opensearch, Postgres, Redis, Sqlite

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.19
Nodes (22): clean_group(), conn(), ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection(), duplicate_connection(), find() (+14 more)

### Community 41 - "Pool"
Cohesion: 0.12
Nodes (29): Applied, Done, Failed, Miss, TimedOut, apply(), conn(), connect() (+21 more)

### Community 42 - "Modals.tsx"
Cohesion: 0.06
Nodes (58): ALL_KINDS, AppearancePane(), CollInfoModal(), CONN_TABS, ConnectModal(), ConnQueriesPane(), ConnSecurityPane(), ConnTab (+50 more)

### Community 43 - "Ask.tsx"
Cohesion: 0.29
Nodes (16): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+8 more)

### Community 44 - "diagramTab.ts"
Cohesion: 0.14
Nodes (18): DiagramLayout, DiagramModel, diagramModel(), tableKey(), withMoves(), diagramCanSave(), diagramChanged(), diagramKey() (+10 more)

### Community 47 - "SearchAuth"
Cohesion: 0.50
Nodes (4): SearchAuth, Basic, Key, None

### Community 48 - "disable_passphrase"
Cohesion: 0.21
Nodes (11): approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner(), disable_passphrase(), evaluate(), lock_protect(), reset_passphrase() (+3 more)

### Community 51 - "ResultSet"
Cohesion: 0.29
Nodes (3): Cells, ColMeta, ResultSet

### Community 52 - "save_settings"
Cohesion: 0.20
Nodes (9): Conn, ConnFile, config_dir(), write_atomic(), load_settings(), read_file(), save_settings(), SettingsState (+1 more)

### Community 53 - "Log"
Cohesion: 0.14
Nodes (10): Flag, Cancel, Err, Ping, Write, Log, ok(), ping() (+2 more)

### Community 54 - "AGENTS.md"
Cohesion: 0.20
Nodes (6): AGENTS.md, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component, Dummy data for live testing, Load it

### Community 55 - "<img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does"
Cohesion: 0.20
Nodes (10): <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> Elasticsearch and OpenSearch, <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> The SQL console, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Results, tables and editing, <img src="docs/assets/icons/folder-tree.svg" width="20" height="20" align="top" alt="" /> Connections and the schema tree, <img src="docs/assets/icons/history.svg" width="20" height="20" align="top" alt="" /> History and saved queries, <img src="docs/assets/icons/key-round.svg" width="20" height="20" align="top" alt="" /> Redis, <img src="docs/assets/icons/leaf.svg" width="20" height="20" align="top" alt="" /> MongoDB, <img src="docs/assets/icons/network.svg" width="20" height="20" align="top" alt="" /> ER diagrams (+2 more)

### Community 56 - "CollectionPane.tsx"
Cohesion: 0.12
Nodes (38): ConnWork(), Box(), CollectionPane(), EmptyRow(), Obj(), IndexPane(), noQuery(), CtxSelect() (+30 more)

### Community 57 - "ResultGrid.tsx"
Cohesion: 0.06
Nodes (55): EnumEditor(), AnyFormat, Cell(), CellEditor(), CellMenu(), ColKey, DocsActions(), GridEdit (+47 more)

### Community 58 - "What to test where"
Cohesion: 0.20
Nodes (10): Elasticsearch and OpenSearch, ER diagrams, MongoDB (`capy`), Redis, Result grid and editing, Schema tree and connections, SQL console, Table tabs and column editor (+2 more)

### Community 59 - "DbState"
Cohesion: 0.12
Nodes (20): Affected, apply_edits(), apply_edits_in(), cancel_query(), close_connection(), DbState, EditOutcome, EditRequest (+12 more)

### Community 60 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, @tauri-apps/cli@^2.0.0, @types/react@^18.3.11, @types/react-dom@^18.3.1, typescript@^5.6.3, vite@^5.4.10, @vitejs/plugin-react@^4.3.2, @tauri-apps/cli (+7 more)

### Community 61 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 62 - "diagramExport.ts"
Cohesion: 0.29
Nodes (13): anchorY(), cardinality(), edgeGeometry(), visibleColumns(), DiagramPalette, diagramSvg(), mmId(), mmType() (+5 more)

### Community 63 - "super"
Cohesion: 0.36
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 64 - "count"
Cohesion: 0.33
Nodes (4): count(), ShortReply, String, summary()

### Community 65 - "check"
Cohesion: 0.21
Nodes (10): Approval, Confirm, Passphrase, TouchId, Ask, check(), check_kinds(), check_sql() (+2 more)

### Community 66 - "classify"
Cohesion: 0.17
Nodes (16): entries(), Classified, classify(), classify_tokens(), console_history_splits_statements(), dialect(), fallback_tokenizer(), is_query() (+8 more)

### Community 67 - "paths.rs"
Cohesion: 0.24
Nodes (5): APP_DIR, base64(), config_path(), decode_base64(), write_binary_file()

### Community 69 - "elastic.sh"
Cohesion: 0.83
Nodes (3): bulk(), es(), elastic.sh script

### Community 70 - "Changelog"
Cohesion: 0.14
Nodes (14): [0.0.1] - 2026-11-18, [0.1.1] - 2026-11-20, [0.1.3] - 2026-11-26, [0.1.4] - 2026-11-30, Added, Added, Added, Added (+6 more)

### Community 71 - "redis_scan_in"
Cohesion: 0.27
Nodes (13): DbState, KeyInfo, KeyPage, KeyRequest, open_info(), redis_key(), redis_key_in(), redis_key_info() (+5 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.09
Nodes (14): blobBase64(), BoxItem, clampZoom(), CODE, CodeDialog(), DETAILS, fileName(), ImageDialog() (+6 more)

### Community 73 - "State"
Cohesion: 0.04
Nodes (5): Edits, State, Approval, Settings, TableOrder

### Community 74 - "types.ts"
Cohesion: 0.07
Nodes (33): KeyFolder, Ask, CollInfo, ColumnBrief, DEFAULT_LEVEL, DiagramTab, ErdColumn, ErdKey (+25 more)

### Community 75 - "warnings"
Cohesion: 0.38
Nodes (7): big_limits_warn_above_100(), update_without_where_warns(), warned(), Warning, BigLimit, UpdateAll, warnings()

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "[Unreleased]"
Cohesion: 0.40
Nodes (5): Added, Changed, Fixed, [Unreleased], Tab

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 80 - "DocCards.tsx"
Cohesion: 0.07
Nodes (70): DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit, EMPTY (+62 more)

### Community 88 - "UpdateChip.tsx"
Cohesion: 0.20
Nodes (5): Notes(), Notes(), noteLines(), plain(), RELEASES_URL

### Community 94 - "[0.1.2] - 2026-11-25"
Cohesion: 0.50
Nodes (4): [0.1.2] - 2026-11-25, Added, Changed, Fixed

### Community 95 - "UpdateChip"
Cohesion: 0.36
Nodes (4): UpdateChip(), releaseDate(), UpdateState, Updates

### Community 96 - "themes.ts"
Cohesion: 0.17
Nodes (21): useTheme(), alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME, FAMILIES, findScheme() (+13 more)

### Community 98 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 100 - "LegacyGuard"
Cohesion: 0.50
Nodes (4): LegacyGuard, Confirm, Run, Verify

### Community 102 - "db.rs"
Cohesion: 0.05
Nodes (14): BEAT_WAIT, HARD_CAP, Link, impl_affected!, impl_cells!, impl_raw!, mysql_default(), mysql_defaults_read_as_sql() (+6 more)

### Community 103 - "SecurityLevel"
Cohesion: 0.50
Nodes (4): SecurityLevel, Low, None, Strict

### Community 106 - "load"
Cohesion: 0.38
Nodes (7): list_connections(), load(), old_guards_become_levels_never_weaker(), path(), store(), strict_to_low(), to_level()

### Community 107 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, tauri, typecheck

### Community 108 - "mongosh.ts"
Cohesion: 0.83
Nodes (3): esc(), highlightMongo(), runs()

### Community 109 - "rediscli.ts"
Cohesion: 0.83
Nodes (3): esc(), highlightRedis(), line()

### Community 110 - "MongoTls"
Cohesion: 0.50
Nodes (4): MongoTls, Insecure, Off, On

### Community 111 - "[0.1.0] - 2026-11-19"
Cohesion: 0.67
Nodes (3): [0.1.0] - 2026-11-19, Added, Changed

## Knowledge Gaps
- **61 isolated node(s):** `Cancelled`, `Done`, `Failed`, `Refused`, `Db` (+56 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 647 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **24 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `State` connect `State` to `store.ts`, `ColumnEditor.tsx`, `TaskManager.tsx`, `types.ts`, `Modals.tsx`, `ResultGrid.tsx`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **What connects `Cancelled`, `Done`, `Failed` to the rest of the system?**
  _61 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.05742821473158552 - nodes in this community are weakly interconnected._
- **Why does `SettingsState` connect `save_settings` to `mongo.rs`, `check`, `db.rs`, `redis_scan_in`, `elastic.rs`, `warnings`, `redis.rs`, `DbState`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._
- **Should `mongo_shell.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.06111111111111111 - nodes in this community are weakly interconnected._
- **Why does `App()` connect `Sidebar.tsx` to `themes.ts`, `main.tsx`, `ConsoleHistory.tsx`, `TaskManager.tsx`, `Home.tsx`, `Ask.tsx`, `AGENTS.md`, `CollectionPane.tsx`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **Should `es_req.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.1354679802955665 - nodes in this community are weakly interconnected._