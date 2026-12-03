# Graph Report - ypacapy  (2026-12-03)

## Corpus Check
- 109 files · ~509,601 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 44 file(s) not represented in the graph (top: .css 39, (none) 4, .lock 1)
- WARNING: 44 of 214 files seen (21%) have no supported extractor and are missing from this graph entirely. It may look complete while representing only part of the codebase.

## Summary
- 2213 nodes · 5868 edges · 106 communities (82 shown, 24 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 205 edges (avg confidence: 0.78)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `bb550ccd`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- mongo_shell.rs
- RawExec
- Ask.tsx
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
- QueryPane.tsx
- AboutModal.tsx
- redis.rs
- guard.rs
- pages.yml
- updater.ts
- ypacapy
- cache.yml
- complete.ts
- tauri.conf.json
- diagram.ts
- mongo.js
- CodeEditor.tsx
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
- ConnectModal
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
- update
- redis.sh
- catalog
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
- [0.1.4] - 2026-11-30
- [0.1.2] - 2026-11-25
- kinds
- themes.ts
- App.tsx
- SslMode
- LegacyGuard
- db.rs
- SecurityLevel

## God Nodes (most connected - your core abstractions)
1. `State` - 62 edges
2. `useStore` - 57 edges
3. `icoC()` - 45 edges
4. `react` - 34 edges
5. `useCurrent()` - 32 edges
6. `EmptyState()` - 31 edges
7. `ResultGrid()` - 31 edges
8. `errText()` - 31 edges
9. `DocCards()` - 29 edges
10. `ico` - 29 edges

## Surprising Connections (you probably didn't know these)
- `Styles: one CSS file per component` --references--> `App()`  [INFERRED]
  CLAUDE.md → src/App.tsx
- `Fixed` --references--> `Tab`  [INFERRED]
  CHANGELOG.md → src/types.ts
- `save_settings()` --references--> `strict`  [INFERRED]
  src-tauri/src/settings.rs → tsconfig.json
- `DbState` --references--> `EOpen`  [INFERRED]
  src-tauri/src/db.rs → src-tauri/src/db/elastic.rs
- `open_sql()` --calls--> `err_text()`  [INFERRED]
  src-tauri/src/db/erd.rs → src-tauri/src/db/elastic.rs

## Import Cycles
- 1-file cycle: `src-tauri/src/db/redis.rs -> src-tauri/src/db/redis.rs`
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`

## Communities (106 total, 24 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.06
Nodes (47): on(), Args, canonical(), client_options(), code_name(), coll_text(), collect(), collections() (+39 more)

### Community 1 - "mongo_shell.rs"
Cohesion: 0.06
Nodes (47): rows_text(), ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run() (+39 more)

### Community 3 - "Ask.tsx"
Cohesion: 0.07
Nodes (56): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+48 more)

### Community 4 - "es_req.rs"
Cohesion: 0.14
Nodes (23): bulk_bodies_are_one_object_per_line(), comment(), is_final(), Kind, kind(), Read, Write, KINDS (+15 more)

### Community 5 - "Home.tsx"
Cohesion: 0.07
Nodes (27): lucide-react, react, EnumEditor(), GroupSelect(), address(), dropAttr(), DropKey, ENGINE_WORDS (+19 more)

### Community 6 - "TaskManager.tsx"
Cohesion: 0.09
Nodes (41): AppStrip(), ConnTile(), Elasticsearch(), EngineIcon(), fill(), GLYPHS, ld(), Mongo() (+33 more)

### Community 7 - "sent"
Cohesion: 0.16
Nodes (20): again(), log(), nothing_is_sent_without_an_app(), sent(), start(), stats(), against_a_server(), client() (+12 more)

### Community 8 - "elastic.rs"
Cohesion: 0.06
Nodes (62): Beat, Auth, Basic, Key, None, base_url(), buckets(), cat_table() (+54 more)

### Community 9 - "package.json"
Cohesion: 0.06
Nodes (41): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+33 more)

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
Nodes (15): a_dropped_call_waits_for_stopped(), APP, binds_trail_as_a_comment(), Ctx, Entry, in_flight(), init(), PARK (+7 more)

### Community 14 - "QueryPane.tsx"
Cohesion: 0.09
Nodes (33): highlightJson(), highlightPlain(), CtxSelect(), Elapsed(), QueryContext(), QueryPane(), SYNTAX, esRequestAt() (+25 more)

### Community 15 - "AboutModal.tsx"
Cohesion: 0.16
Nodes (22): @tauri-apps/plugin-opener, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line(), Notes() (+14 more)

### Community 16 - "redis.rs"
Cohesion: 0.11
Nodes (34): arg_text(), b(), c(), cell(), col(), console_history_masks_passwords(), entries(), escaped() (+26 more)

### Community 17 - "guard.rs"
Cohesion: 0.06
Nodes (20): ALTER, available(), BIG_LIMIT, classify_stmt(), CREATE, DELETE, DROP, GRANT (+12 more)

### Community 18 - "pages.yml"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 19 - "updater.ts"
Cohesion: 0.15
Nodes (13): DEV_BUILD, DevBuild, UpdateChip(), checkForUpdate(), hasPendingUpdate(), installUpdate(), message(), NOTE_PREFIX (+5 more)

### Community 20 - "ypacapy"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/ban.svg" width="24" height="24" align="top" alt="" /> Never on the wishlist, <img src="docs/assets/icons/circle-help.svg" width="24" height="24" align="top" alt="" /> Why another database client?, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Get it, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> The write guard, <img src="docs/assets/icons/users.svg" width="24" height="24" align="top" alt="" /> Come soak with us (+1 more)

### Community 21 - "cache.yml"
Cohesion: 0.08
Nodes (24): jobs, macos, runs-on, steps, strategy, target, name, on (+16 more)

### Community 22 - "complete.ts"
Cohesion: 0.14
Nodes (22): Stmt(), Base, CLAUSE, completeContext(), findSchema(), findTable(), isName(), MAX_ITEMS (+14 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 24 - "diagram.ts"
Cohesion: 0.11
Nodes (33): Box, anchorY(), BODY_PAD, Box, boxSize(), Cardinality, cardinality(), DiagramColumn (+25 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "CodeEditor.tsx"
Cohesion: 0.13
Nodes (18): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, Ctx (+10 more)

### Community 27 - "erd.rs"
Cohesion: 0.18
Nodes (25): col(), add_uniques(), among(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of() (+17 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.13
Nodes (16): check_passphrase(), clear_passphrase(), delete(), derive(), get(), get_string(), has_passphrase(), hex() (+8 more)

### Community 30 - "Sidebar.tsx"
Cohesion: 0.11
Nodes (41): ConnWork(), Picker(), EmptyState(), Keys(), QueryChip(), isJson(), JsonLine(), KeyPane() (+33 more)

### Community 31 - "DbState"
Cohesion: 0.16
Nodes (23): find(), cancel_query(), check_schema(), close_connection(), ColumnBrief, DbState, err_text(), load_schema() (+15 more)

### Community 32 - "fonts.rs"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 33 - "store.ts"
Cohesion: 0.08
Nodes (25): AskAlt, AskEffect, AskIcon, AskTone, esAfter, flushWorkspace(), keptDiagrams(), KeptKey (+17 more)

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
Cohesion: 0.12
Nodes (14): ConsoleHistory(), EntryCard(), keep(), kept(), LANG, lineSegs(), markErr(), NONE (+6 more)

### Community 38 - "Engine"
Cohesion: 0.20
Nodes (8): Engine, Elasticsearch, Mongo, Mysql, Opensearch, Postgres, Redis, Sqlite

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.15
Nodes (23): clean_group(), Conn, conn(), ConnFile, copy_name(), copy_names_skip_taken_ones(), group_is_trimmed_and_blank_is_none(), keep_history_overrides_settings_only_when_set() (+15 more)

### Community 41 - "Pool"
Cohesion: 0.12
Nodes (29): Applied, Done, Failed, Miss, TimedOut, apply(), conn(), connect() (+21 more)

### Community 42 - "Modals.tsx"
Cohesion: 0.06
Nodes (28): ALL_KINDS, CONN_TABS, ConnTab, ES_ALL, MONGO_ALL, MONGO_TLS, MONO_FONTS, MY_SSL (+20 more)

### Community 43 - "ConnectModal"
Cohesion: 0.13
Nodes (26): AppearancePane(), ConnectModal(), ConnQueriesPane(), ConnSecurityPane(), connUrl(), DataPane(), FontRow(), fromTri() (+18 more)

### Community 44 - "diagramTab.ts"
Cohesion: 0.16
Nodes (16): DiagramModel, diagramModel(), tableKey(), withMoves(), diagramCanSave(), diagramChanged(), diagramLayoutOf(), diagramModelOf() (+8 more)

### Community 47 - "SearchAuth"
Cohesion: 0.50
Nodes (4): SearchAuth, Basic, Key, None

### Community 48 - "disable_passphrase"
Cohesion: 0.22
Nodes (8): approve_default_lowering(), authenticate_owner(), disable_passphrase(), evaluate(), lock_protect(), reset_passphrase(), set_passphrase(), verify()

### Community 51 - "ResultSet"
Cohesion: 0.29
Nodes (3): Cells, ColMeta, ResultSet

### Community 52 - "save_settings"
Cohesion: 0.24
Nodes (7): config_dir(), write_atomic(), load_settings(), read_file(), save_settings(), SettingsState, strip_nulls()

### Community 53 - "Log"
Cohesion: 0.15
Nodes (9): Flag, Cancel, Err, Ping, Write, Log, ok(), ping() (+1 more)

### Community 54 - "AGENTS.md"
Cohesion: 0.20
Nodes (6): AGENTS.md, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component, Dummy data for live testing, Load it

### Community 55 - "<img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does"
Cohesion: 0.20
Nodes (10): <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> Elasticsearch and OpenSearch, <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> The SQL console, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Results, tables and editing, <img src="docs/assets/icons/folder-tree.svg" width="20" height="20" align="top" alt="" /> Connections and the schema tree, <img src="docs/assets/icons/history.svg" width="20" height="20" align="top" alt="" /> History and saved queries, <img src="docs/assets/icons/key-round.svg" width="20" height="20" align="top" alt="" /> Redis, <img src="docs/assets/icons/leaf.svg" width="20" height="20" align="top" alt="" /> MongoDB, <img src="docs/assets/icons/network.svg" width="20" height="20" align="top" alt="" /> ER diagrams (+2 more)

### Community 56 - "CollectionPane.tsx"
Cohesion: 0.16
Nodes (26): Box(), CollectionPane(), EmptyRow(), Obj(), IndexPane(), noQuery(), ErrorState(), QueryResults() (+18 more)

### Community 57 - "ResultGrid.tsx"
Cohesion: 0.06
Nodes (54): useEditTarget(), AnyFormat, Cell(), CellEditor(), ColKey, DocsActions(), GridEdit, GridRow (+46 more)

### Community 58 - "What to test where"
Cohesion: 0.20
Nodes (10): Elasticsearch and OpenSearch, ER diagrams, MongoDB (`capy`), Redis, Result grid and editing, Schema tree and connections, SQL console, Table tabs and column editor (+2 more)

### Community 59 - "DbState"
Cohesion: 0.16
Nodes (16): Affected, apply_edits(), apply_edits_in(), EditOutcome, EditRequest, guard_ask(), run_query(), run_query_in() (+8 more)

### Community 60 - "update"
Cohesion: 0.36
Nodes (11): ConnLock, delete_connection(), duplicate_connection(), new_id(), now_ms(), save_connection(), set_group(), set_level() (+3 more)

### Community 61 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 63 - "super"
Cohesion: 0.36
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 64 - "count"
Cohesion: 0.29
Nodes (4): count(), ShortReply, String, summary()

### Community 65 - "check"
Cohesion: 0.19
Nodes (11): Approval, Confirm, Passphrase, TouchId, approve_lowering(), Ask, authenticate(), check() (+3 more)

### Community 66 - "classify"
Cohesion: 0.32
Nodes (11): entries(), classify(), classify_tokens(), console_history_splits_statements(), dialect(), fallback_tokenizer(), is_query(), row_limit_target() (+3 more)

### Community 67 - "paths.rs"
Cohesion: 0.24
Nodes (5): APP_DIR, base64(), config_path(), decode_base64(), write_binary_file()

### Community 69 - "elastic.sh"
Cohesion: 0.83
Nodes (3): bulk(), es(), elastic.sh script

### Community 70 - "Changelog"
Cohesion: 0.15
Nodes (13): [0.0.1] - 2026-11-18, [0.1.0] - 2026-11-19, [0.1.1] - 2026-11-20, [0.1.3] - 2026-11-26, Added, Added, Added, Added (+5 more)

### Community 71 - "redis_scan_in"
Cohesion: 0.25
Nodes (12): DbState, KeyInfo, KeyPage, KeyRequest, redis_key(), redis_key_in(), redis_key_info(), redis_key_info_in() (+4 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.09
Nodes (19): blobBase64(), BoxItem, BoxMenu(), clampZoom(), CODE, CodeDialog(), DETAILS, DiagramPane() (+11 more)

### Community 73 - "State"
Cohesion: 0.04
Nodes (4): State, Approval, Settings, TableOrder

### Community 74 - "types.ts"
Cohesion: 0.08
Nodes (30): KeyFolder, Ask, CollInfo, ColumnBrief, DEFAULT_LEVEL, ErdColumn, ErdKey, ES_KINDS (+22 more)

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
Cohesion: 0.06
Nodes (68): DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit, EMPTY (+60 more)

### Community 88 - "[0.1.4] - 2026-11-30"
Cohesion: 0.50
Nodes (4): [0.1.4] - 2026-11-30, Added, Changed, Fixed

### Community 94 - "[0.1.2] - 2026-11-25"
Cohesion: 0.50
Nodes (4): [0.1.2] - 2026-11-25, Added, Changed, Fixed

### Community 95 - "kinds"
Cohesion: 0.50
Nodes (4): kinds(), reads_never_ask(), strings_and_comments_do_not_count(), writes_and_ddl()

### Community 96 - "themes.ts"
Cohesion: 0.17
Nodes (21): useTheme(), alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME, FAMILIES, findScheme() (+13 more)

### Community 97 - "App.tsx"
Cohesion: 0.11
Nodes (22): react-dom, App(), SIDEBAR_DEFAULT, stack(), useTypeTokens(), LABEL, LinkBar(), LinkNote() (+14 more)

### Community 98 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 100 - "LegacyGuard"
Cohesion: 0.50
Nodes (4): LegacyGuard, Confirm, Run, Verify

### Community 102 - "db.rs"
Cohesion: 0.05
Nodes (18): BEAT_WAIT, capitalise(), HARD_CAP, host_of(), Link, impl_affected!, impl_cells!, impl_raw! (+10 more)

### Community 103 - "SecurityLevel"
Cohesion: 0.50
Nodes (4): SecurityLevel, Low, None, Strict

## Knowledge Gaps
- **61 isolated node(s):** `ypacapy`, `None`, `Cancelled`, `Cancelled`, `Done` (+56 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 646 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **24 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `App()` connect `App.tsx` to `themes.ts`, `Ask.tsx`, `ConsoleHistory.tsx`, `TaskManager.tsx`, `Home.tsx`, `AGENTS.md`, `Sidebar.tsx`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **What connects `ypacapy`, `None`, `Cancelled` to the rest of the system?**
  _61 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.060083594566353184 - nodes in this community are weakly interconnected._
- **Why does `Styles: one CSS file per component` connect `AGENTS.md` to `App.tsx`?**
  _High betweenness centrality (0.022) - this node is a cross-community bridge._
- **Should `mongo_shell.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.057181942544459644 - nodes in this community are weakly interconnected._
- **Should `Ask.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07198748043818466 - nodes in this community are weakly interconnected._
- **Should `es_req.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.1354679802955665 - nodes in this community are weakly interconnected._