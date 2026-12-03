# Graph Report - ypacapy  (2026-12-03)

## Corpus Check
- 109 files · ~505,787 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 44 file(s) not represented in the graph (top: .css 39, (none) 4, .lock 1)
- WARNING: 44 of 214 files seen (21%) have no supported extractor and are missing from this graph entirely. It may look complete while representing only part of the codebase.

## Summary
- 2203 nodes · 5848 edges · 105 communities (81 shown, 24 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 204 edges (avg confidence: 0.77)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `bf9b82fe`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- mongo_shell.rs
- RawExec
- Ask.tsx
- ConnStatus.tsx
- Home.tsx
- Picker.tsx
- run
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
- TaskManager.tsx
- Engine
- default.json
- conns.rs
- Pool
- Modals.tsx
- devDependencies
- diagramTab.ts
- Conn
- verify
- ypacapy
- ResultSet
- save_settings
- EngineIcon.tsx
- Dummy data for live testing
- <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does
- CollectionPane.tsx
- ResultGrid.tsx
- What to test where
- DbState
- UpdatesPane
- redis.sh
- catalog
- Beat
- scripts
- check
- classify
- paths.rs
- elastic.sh
- Changelog
- .redis
- DiagramPane.tsx
- State
- types.ts
- [0.1.3] - 2026-11-26
- TODO: Windows build (.msi / NSIS .exe)
- [0.1.4] - 2026-11-30
- Phase 1: usable build
- ConsoleLog
- DocCards.tsx
- [0.1.2] - 2026-11-25
- AGENTS.md
- themes.ts
- App.tsx
- SslMode
- LegacyGuard
- MongoTls
- db.rs
- SecurityLevel

## God Nodes (most connected - your core abstractions)
1. `State` - 62 edges
2. `useStore` - 57 edges
3. `icoC()` - 45 edges
4. `react` - 34 edges
5. `useCurrent()` - 32 edges
6. `ResultGrid()` - 31 edges
7. `errText()` - 31 edges
8. `EmptyState()` - 31 edges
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
- `path()` --calls--> `config_dir()`  [INFERRED]
  src-tauri/src/conns.rs → src-tauri/src/paths.rs

## Import Cycles
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 1-file cycle: `src-tauri/src/db/redis.rs -> src-tauri/src/db/redis.rs`

## Communities (105 total, 24 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.06
Nodes (55): count(), log(), start(), Args, canonical(), client_options(), code_name(), coll_text() (+47 more)

### Community 1 - "mongo_shell.rs"
Cohesion: 0.06
Nodes (44): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run(), set_dev_dock_icon() (+36 more)

### Community 3 - "Ask.tsx"
Cohesion: 0.06
Nodes (60): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+52 more)

### Community 4 - "ConnStatus.tsx"
Cohesion: 0.27
Nodes (9): LABEL, LinkBar(), LinkNote(), Mark(), SideLink(), TabLink(), useLink(), where() (+1 more)

### Community 5 - "Home.tsx"
Cohesion: 0.08
Nodes (31): react, EnumEditor(), GroupSelect(), address(), dropAttr(), DropKey, ENGINE_WORDS, GroupRename() (+23 more)

### Community 6 - "Picker.tsx"
Cohesion: 0.20
Nodes (14): AppStrip(), ConnTile(), EngineIcon(), ColorPicker(), ENGINE_LABELS, EnginePicker(), ENGINES, Picker() (+6 more)

### Community 7 - "run"
Cohesion: 0.18
Nodes (9): against_a_server(), heartbeat(), open_one(), ROpen, run(), Step, Cancelled, Done (+1 more)

### Community 8 - "elastic.rs"
Cohesion: 0.06
Nodes (80): Auth, Basic, Key, None, base_url(), buckets(), cat_table(), cat_u64() (+72 more)

### Community 9 - "package.json"
Cohesion: 0.11
Nodes (23): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+15 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (40): outputs, runs-on, steps, GITHUB_TOKEN, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, jobs, create-release (+32 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.07
Nodes (40): query(), moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data() (+32 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 13 - "console.rs"
Cohesion: 0.07
Nodes (29): a_dropped_call_waits_for_stopped(), again(), APP, binds_trail_as_a_comment(), Ctx, Entry, Flag, Cancel (+21 more)

### Community 14 - "QueryPane.tsx"
Cohesion: 0.12
Nodes (26): CtxSelect(), Elapsed(), QueryContext(), QueryPane(), QueryResults(), RunMeta(), SYNTAX, useEditTarget() (+18 more)

### Community 15 - "AboutModal.tsx"
Cohesion: 0.23
Nodes (15): DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line() (+7 more)

### Community 16 - "redis.rs"
Cohesion: 0.11
Nodes (28): arg_text(), b(), c(), cell(), col(), console_history_masks_passwords(), entries(), escaped() (+20 more)

### Community 17 - "guard.rs"
Cohesion: 0.06
Nodes (19): ALTER, available(), BIG_LIMIT, classify_stmt(), CREATE, DELETE, DROP, GRANT (+11 more)

### Community 18 - "pages.yml"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 19 - "updater.ts"
Cohesion: 0.17
Nodes (12): Notes(), Notes(), checkForUpdate(), hasPendingUpdate(), installUpdate(), message(), NOTE_PREFIX, noteLines() (+4 more)

### Community 20 - "ypacapy"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/ban.svg" width="24" height="24" align="top" alt="" /> Never on the wishlist, <img src="docs/assets/icons/circle-help.svg" width="24" height="24" align="top" alt="" /> Why another database client?, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Get it, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> The write guard, <img src="docs/assets/icons/users.svg" width="24" height="24" align="top" alt="" /> Come soak with us (+1 more)

### Community 21 - "cache.yml"
Cohesion: 0.08
Nodes (24): jobs, macos, runs-on, steps, strategy, target, name, on (+16 more)

### Community 22 - "complete.ts"
Cohesion: 0.08
Nodes (36): highlightJson(), highlightPlain(), Base, CLAUSE, completeContext(), Ctx, findSchema(), findTable() (+28 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 24 - "diagram.ts"
Cohesion: 0.12
Nodes (25): BODY_PAD, Box, boxSize(), Cardinality, DiagramColumn, DiagramDetail, DiagramEdge, DiagramLayout (+17 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "CodeEditor.tsx"
Cohesion: 0.14
Nodes (16): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, Kind (+8 more)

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
Cohesion: 0.12
Nodes (38): ConnWork(), Picker(), EmptyState(), Keys(), Obj(), QueryChip(), isJson(), JsonLine() (+30 more)

### Community 31 - "DbState"
Cohesion: 0.14
Nodes (25): capitalise(), check_schema(), ColumnBrief, err_text(), host_of(), load_schema(), open_connection(), open_connection_in() (+17 more)

### Community 32 - "fonts.rs"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 33 - "store.ts"
Cohesion: 0.09
Nodes (22): Changed, Fixed, [Unreleased], esAfter, flushWorkspace(), keptDiagrams(), KeptKey, KeptQuery (+14 more)

### Community 34 - "run_log.rs"
Cohesion: 0.15
Nodes (14): Started, Collected, End, Cancelled, Done, Failed, entries(), Finished (+6 more)

### Community 35 - "store.rs"
Cohesion: 0.21
Nodes (12): clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace(), LocalStore (+4 more)

### Community 36 - "esreq.ts"
Cohesion: 0.18
Nodes (21): bodyLine(), colType(), ES_EXT, ES_FORMATS, esc(), EsFormat, esWriteTitle(), flatten() (+13 more)

### Community 37 - "TaskManager.tsx"
Cohesion: 0.22
Nodes (15): goTo(), isWrite(), mmss(), note(), RunItem, RunsChip(), stop(), stoppingLine() (+7 more)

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
Nodes (28): Applied, Done, Failed, Miss, TimedOut, apply(), conn(), connect() (+20 more)

### Community 42 - "Modals.tsx"
Cohesion: 0.06
Nodes (55): ALL_KINDS, AppearancePane(), CONN_TABS, ConnectModal(), ConnQueriesPane(), ConnSecurityPane(), ConnTab, connUrl() (+47 more)

### Community 43 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, @tauri-apps/cli@^2.0.0, @types/react@^18.3.11, @types/react-dom@^18.3.1, typescript@^5.6.3, vite@^5.4.10, @vitejs/plugin-react@^4.3.2, @tauri-apps/cli (+7 more)

### Community 44 - "diagramTab.ts"
Cohesion: 0.17
Nodes (15): diagramModel(), tableKey(), withMoves(), diagramCanSave(), diagramChanged(), diagramLayoutOf(), diagramModelOf(), diagramViews (+7 more)

### Community 47 - "Conn"
Cohesion: 0.17
Nodes (13): Conn, ConnFile, list_connections(), load(), old_guards_become_levels_never_weaker(), path(), SearchAuth, Basic (+5 more)

### Community 48 - "verify"
Cohesion: 0.13
Nodes (18): Approval, Confirm, Passphrase, TouchId, approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner() (+10 more)

### Community 51 - "ResultSet"
Cohesion: 0.29
Nodes (3): Cells, ColMeta, ResultSet

### Community 52 - "save_settings"
Cohesion: 0.29
Nodes (7): config_dir(), write_atomic(), load_settings(), read_file(), save_settings(), SettingsState, strip_nulls()

### Community 53 - "EngineIcon.tsx"
Cohesion: 0.38
Nodes (11): Elasticsearch(), fill(), GLYPHS, ld(), Mongo(), Mysql(), Opensearch(), Postgres() (+3 more)

### Community 55 - "<img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> The SQL console, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Results, tables and editing, <img src="docs/assets/icons/folder-tree.svg" width="20" height="20" align="top" alt="" /> Connections and the schema tree, <img src="docs/assets/icons/history.svg" width="20" height="20" align="top" alt="" /> History and saved queries, <img src="docs/assets/icons/key-round.svg" width="20" height="20" align="top" alt="" /> Redis, <img src="docs/assets/icons/leaf.svg" width="20" height="20" align="top" alt="" /> MongoDB, <img src="docs/assets/icons/network.svg" width="20" height="20" align="top" alt="" /> ER diagrams, <img src="docs/assets/icons/palette.svg" width="20" height="20" align="top" alt="" /> Make it yours (+1 more)

### Community 56 - "CollectionPane.tsx"
Cohesion: 0.18
Nodes (19): Box(), CollectionPane(), EmptyRow(), IndexPane(), noQuery(), ErrorState(), RefreshBtn(), RunGroup() (+11 more)

### Community 57 - "ResultGrid.tsx"
Cohesion: 0.06
Nodes (53): AnyFormat, Cell(), CellEditor(), CellMenu(), ColKey, DocsActions(), GridEdit, GridRow (+45 more)

### Community 58 - "What to test where"
Cohesion: 0.20
Nodes (10): Elasticsearch and OpenSearch, ER diagrams, MongoDB (`capy`), Redis, Result grid and editing, Schema tree and connections, SQL console, Table tabs and column editor (+2 more)

### Community 59 - "DbState"
Cohesion: 0.13
Nodes (17): Affected, apply_edits(), apply_edits_in(), cancel_query(), close_connection(), DbState, EditOutcome, EditRequest (+9 more)

### Community 60 - "UpdatesPane"
Cohesion: 0.25
Nodes (7): releaseLink(), UpdatesPane(), UpdateChip(), mb(), releaseDate(), UpdateState, Updates

### Community 61 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 63 - "Beat"
Cohesion: 0.48
Nodes (3): Beat, beat_pool!, start_heartbeat()

### Community 64 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, tauri, typecheck

### Community 65 - "check"
Cohesion: 0.22
Nodes (11): Ask, big_limits_warn_above_100(), check(), check_sql(), Classified, update_without_where_warns(), warned(), Warning (+3 more)

### Community 66 - "classify"
Cohesion: 0.22
Nodes (14): classify(), classify_tokens(), console_history_splits_statements(), dialect(), fallback_tokenizer(), is_query(), kinds(), reads_never_ask() (+6 more)

### Community 67 - "paths.rs"
Cohesion: 0.24
Nodes (5): APP_DIR, base64(), config_path(), decode_base64(), write_binary_file()

### Community 69 - "elastic.sh"
Cohesion: 0.83
Nodes (3): bulk(), es(), elastic.sh script

### Community 70 - "Changelog"
Cohesion: 0.20
Nodes (10): [0.0.1] - 2026-11-18, [0.1.0] - 2026-11-19, [0.1.1] - 2026-11-20, Added, Added, Added, Changed, Changed (+2 more)

### Community 71 - ".redis"
Cohesion: 0.15
Nodes (23): client(), connect(), db_of(), DbState, err_text(), group(), KeyInfo, KeyPage (+15 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.09
Nodes (28): blobBase64(), Box, BoxItem, BoxMenu(), clampZoom(), CODE, CodeDialog(), DETAILS (+20 more)

### Community 73 - "State"
Cohesion: 0.04
Nodes (5): Edits, State, Approval, Settings, TableOrder

### Community 74 - "types.ts"
Cohesion: 0.07
Nodes (33): KeyFolder, Ask, CollInfo, ColumnBrief, DEFAULT_LEVEL, DiagramTab, ErdColumn, ErdKey (+25 more)

### Community 75 - "[0.1.3] - 2026-11-26"
Cohesion: 0.67
Nodes (3): [0.1.3] - 2026-11-26, Added, Changed

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "[0.1.4] - 2026-11-30"
Cohesion: 0.50
Nodes (4): [0.1.4] - 2026-11-30, Added, Changed, Fixed

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 80 - "DocCards.tsx"
Cohesion: 0.07
Nodes (70): DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit, EMPTY (+62 more)

### Community 94 - "[0.1.2] - 2026-11-25"
Cohesion: 0.50
Nodes (4): [0.1.2] - 2026-11-25, Added, Changed, Fixed

### Community 95 - "AGENTS.md"
Cohesion: 0.40
Nodes (4): AGENTS.md, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component

### Community 96 - "themes.ts"
Cohesion: 0.16
Nodes (22): useTheme(), CONN_HEX_BY_ID, alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME, FAMILIES (+14 more)

### Community 97 - "App.tsx"
Cohesion: 0.08
Nodes (18): react-dom, App(), SIDEBAR_DEFAULT, stack(), useTypeTokens(), ConsoleHistory(), keep(), kept() (+10 more)

### Community 98 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 100 - "LegacyGuard"
Cohesion: 0.50
Nodes (4): LegacyGuard, Confirm, Run, Verify

### Community 101 - "MongoTls"
Cohesion: 0.50
Nodes (4): MongoTls, Insecure, Off, On

### Community 102 - "db.rs"
Cohesion: 0.05
Nodes (14): BEAT_WAIT, HARD_CAP, Link, impl_affected!, impl_cells!, impl_raw!, mysql_default(), mysql_defaults_read_as_sql() (+6 more)

### Community 103 - "SecurityLevel"
Cohesion: 0.50
Nodes (4): SecurityLevel, Low, None, Strict

## Knowledge Gaps
- **61 isolated node(s):** `ypacapy`, `Postgres`, `Mysql`, `Sqlite`, `Mongo` (+56 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 643 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **24 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Tab` connect `store.ts` to `types.ts`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._
- **What connects `ypacapy`, `Postgres`, `Mysql` to the rest of the system?**
  _61 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.05890257558790594 - nodes in this community are weakly interconnected._
- **Why does `Changelog` connect `Changelog` to `store.ts`, `[0.1.3] - 2026-11-26`, `[0.1.4] - 2026-11-30`, `Dummy data for live testing`, `[0.1.2] - 2026-11-25`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._
- **Should `mongo_shell.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.057946069994262765 - nodes in this community are weakly interconnected._
- **Should `Ask.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.059319482083709726 - nodes in this community are weakly interconnected._
- **Should `Home.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.07644110275689223 - nodes in this community are weakly interconnected._