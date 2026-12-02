# Graph Report - ypacapy  (2026-12-02)

## Corpus Check
- 102 files · ~446,859 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 41 file(s) not represented in the graph (top: .css 36, (none) 4, .lock 1)
- WARNING: 41 of 185 files seen (22%) have no supported extractor and are missing from this graph entirely. It may look complete while representing only part of the codebase.

## Summary
- 2014 nodes · 5270 edges · 99 communities (75 shown, 24 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 177 edges (avg confidence: 0.78)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `65056622`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- mongo_shell.rs
- RawExec
- Ask.tsx
- diagramTab.ts
- Home.tsx
- Picker.tsx
- connect
- Modals.tsx
- package.json
- with
- redis_cli.rs
- build-window.mjs
- console.rs
- QueryPane.tsx
- AboutModal.tsx
- redis.rs
- guard.rs
- exec
- updater.ts
- ypacapy
- cache.yml
- CodeEditor.tsx
- tauri.conf.json
- ConsoleLog
- mongo.js
- Log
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
- save_connection
- verify
- ypacapy
- ResultSet
- save_settings
- EngineIcon.tsx
- Beat
- <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does
- Flag
- ResultGrid.tsx
- What to test where
- DbState
- redis.sh
- App.tsx
- lib.rs
- check
- classify
- paths.rs
- [0.1.1] - 2026-11-20
- .redis
- DiagramPane.tsx
- State
- types.ts
- catalog
- TODO: Windows build (.msi / NSIS .exe)
- Changelog
- Phase 1: usable build
- Got
- DocCards.tsx
- [0.1.4] - 2026-11-30
- [Unreleased]
- kinds
- [0.1.2] - 2026-11-25
- AGENTS.md
- themes.ts
- ConsoleHistory.tsx
- db.rs

## God Nodes (most connected - your core abstractions)
1. `State` - 60 edges
2. `useStore` - 55 edges
3. `icoC()` - 42 edges
4. `react` - 33 edges
5. `useCurrent()` - 29 edges
6. `ResultGrid()` - 29 edges
7. `DiagramPane()` - 29 edges
8. `errText()` - 29 edges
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

## Communities (99 total, 24 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.08
Nodes (37): log(), nothing_is_sent_without_an_app(), scope(), sent(), start(), client_options(), code_name(), coll_text() (+29 more)

### Community 1 - "mongo_shell.rs"
Cohesion: 0.09
Nodes (35): command_kind(), date(), describe(), err(), errors_point_at_the_place(), guard_kinds(), int(), kind() (+27 more)

### Community 3 - "Ask.tsx"
Cohesion: 0.06
Nodes (60): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+52 more)

### Community 4 - "diagramTab.ts"
Cohesion: 0.17
Nodes (15): DiagramModel, diagramModel(), tableKey(), withMoves(), diagramCanSave(), diagramChanged(), diagramLayoutOf(), diagramModelOf() (+7 more)

### Community 5 - "Home.tsx"
Cohesion: 0.07
Nodes (33): lucide-react, react, ConnTile(), Box, BoxMenu(), EngineIcon(), EnumEditor(), GroupSelect() (+25 more)

### Community 6 - "Picker.tsx"
Cohesion: 0.22
Nodes (12): ColorPicker(), ENGINE_LABELS, EnginePicker(), ENGINES, Picker(), PickerOption, CONN_COLOR_COUNT, CONN_COLORS (+4 more)

### Community 7 - "connect"
Cohesion: 0.15
Nodes (15): again(), against_a_server(), client(), connect(), db_of(), err_text(), group(), heartbeat() (+7 more)

### Community 8 - "Modals.tsx"
Cohesion: 0.06
Nodes (55): ALL_KINDS, AppearancePane(), CONN_TABS, ConnectModal(), ConnQueriesPane(), ConnSecurityPane(), ConnTab, connUrl() (+47 more)

### Community 9 - "package.json"
Cohesion: 0.05
Nodes (53): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-process@^2, @tauri-apps/plugin-updater@^2 (+45 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (40): outputs, runs-on, steps, GITHUB_TOKEN, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, jobs, create-release (+32 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.08
Nodes (32): classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W, Kind (+24 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 13 - "console.rs"
Cohesion: 0.10
Nodes (14): a_dropped_call_waits_for_stopped(), APP, binds_trail_as_a_comment(), Ctx, Entry, in_flight(), init(), on() (+6 more)

### Community 14 - "QueryPane.tsx"
Cohesion: 0.09
Nodes (39): Box(), CollectionPane(), EmptyRow(), CtxSelect(), Elapsed(), ErrorState(), QueryContext(), QueryPane() (+31 more)

### Community 15 - "AboutModal.tsx"
Cohesion: 0.16
Nodes (20): @tauri-apps/plugin-opener@^2, @tauri-apps/plugin-opener, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line() (+12 more)

### Community 16 - "redis.rs"
Cohesion: 0.09
Nodes (37): count(), capitalise(), arg_text(), b(), c(), cell(), col(), console_history_masks_passwords() (+29 more)

### Community 17 - "guard.rs"
Cohesion: 0.06
Nodes (19): ALTER, available(), BIG_LIMIT, classify_stmt(), CREATE, DELETE, DROP, GRANT (+11 more)

### Community 18 - "exec"
Cohesion: 0.19
Nodes (12): Args, canonical(), collect(), exec(), exec_db(), explain(), is_true(), modifications() (+4 more)

### Community 19 - "updater.ts"
Cohesion: 0.14
Nodes (15): DEV_BUILD, DevBuild, Notes(), UpdateChip(), checkForUpdate(), hasPendingUpdate(), installUpdate(), message() (+7 more)

### Community 20 - "ypacapy"
Cohesion: 0.18
Nodes (9): <img src="docs/assets/icons/ban.svg" width="24" height="24" align="top" alt="" /> Never on the wishlist, <img src="docs/assets/icons/circle-help.svg" width="24" height="24" align="top" alt="" /> Why another database client?, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Get it, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> The write guard, <img src="docs/assets/icons/users.svg" width="24" height="24" align="top" alt="" /> Come soak with us (+1 more)

### Community 21 - "cache.yml"
Cohesion: 0.08
Nodes (24): jobs, macos, runs-on, steps, strategy, target, name, on (+16 more)

### Community 22 - "CodeEditor.tsx"
Cohesion: 0.06
Nodes (54): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, highlightJson() (+46 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "Log"
Cohesion: 0.20
Nodes (5): Log, ok(), ping(), ping_answers(), unpark()

### Community 27 - "erd.rs"
Cohesion: 0.19
Nodes (24): add_uniques(), among(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of(), kind_of() (+16 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.13
Nodes (15): check_passphrase(), clear_passphrase(), derive(), get(), get_string(), has_passphrase(), hex(), ITERATIONS (+7 more)

### Community 30 - "Sidebar.tsx"
Cohesion: 0.12
Nodes (36): ConnWork(), DiagramPane(), Picker(), EmptyState(), Keys(), Obj(), QueryChip(), isJson() (+28 more)

### Community 31 - "DbState"
Cohesion: 0.15
Nodes (23): cancel_query(), check_schema(), col(), ColumnBrief, err_text(), host_of(), load_schema(), open_connection() (+15 more)

### Community 32 - "fonts.rs"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 33 - "store.ts"
Cohesion: 0.10
Nodes (20): flushWorkspace(), keptDiagrams(), KeptKey, KeptQuery, KeptTable, lastWritten, newQuery(), readWorkspace() (+12 more)

### Community 34 - "run_log.rs"
Cohesion: 0.14
Nodes (15): Started, docs_set(), Collected, End, Cancelled, Done, Failed, entries() (+7 more)

### Community 35 - "store.rs"
Cohesion: 0.23
Nodes (12): clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace(), LocalStore (+4 more)

### Community 36 - "diagram.ts"
Cohesion: 0.10
Nodes (34): anchorY(), BODY_PAD, Box, boxSize(), Cardinality, cardinality(), DiagramColumn, DiagramDetail (+26 more)

### Community 38 - "Engine"
Cohesion: 0.29
Nodes (6): Engine, Mongo, Mysql, Postgres, Redis, Sqlite

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.08
Nodes (37): clean_group(), Conn, conn(), ConnFile, copy_name(), copy_names_skip_taken_ones(), group_is_trimmed_and_blank_is_none(), keep_history_overrides_settings_only_when_set() (+29 more)

### Community 41 - "Pool"
Cohesion: 0.12
Nodes (29): Applied, Done, Failed, Miss, TimedOut, apply(), conn(), connect() (+21 more)

### Community 42 - "@tauri-apps/api"
Cohesion: 0.40
Nodes (4): @tauri-apps/api@^2.0.0, @tauri-apps/api, FontList, systemFonts()

### Community 47 - "save_connection"
Cohesion: 0.31
Nodes (14): ConnLock, delete_connection(), duplicate_connection(), find(), new_id(), now_ms(), save_connection(), set_group() (+6 more)

### Community 48 - "verify"
Cohesion: 0.12
Nodes (19): Approval, Confirm, Passphrase, TouchId, approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner() (+11 more)

### Community 51 - "ResultSet"
Cohesion: 0.29
Nodes (3): Cells, ColMeta, ResultSet

### Community 52 - "save_settings"
Cohesion: 0.22
Nodes (7): config_dir(), write_atomic(), load_settings(), read_file(), save_settings(), SettingsState, strip_nulls()

### Community 53 - "EngineIcon.tsx"
Cohesion: 0.44
Nodes (9): fill(), GLYPHS, ld(), Mongo(), Mysql(), Postgres(), Redis(), Sqlite() (+1 more)

### Community 54 - "Beat"
Cohesion: 0.39
Nodes (4): Beat, beat_pool!, heartbeat(), start_heartbeat()

### Community 55 - "<img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> The SQL console, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Results, tables and editing, <img src="docs/assets/icons/folder-tree.svg" width="20" height="20" align="top" alt="" /> Connections and the schema tree, <img src="docs/assets/icons/history.svg" width="20" height="20" align="top" alt="" /> History and saved queries, <img src="docs/assets/icons/key-round.svg" width="20" height="20" align="top" alt="" /> Redis, <img src="docs/assets/icons/leaf.svg" width="20" height="20" align="top" alt="" /> MongoDB, <img src="docs/assets/icons/network.svg" width="20" height="20" align="top" alt="" /> ER diagrams, <img src="docs/assets/icons/palette.svg" width="20" height="20" align="top" alt="" /> Make it yours (+1 more)

### Community 56 - "Flag"
Cohesion: 0.29
Nodes (5): Flag, Cancel, Err, Ping, Write

### Community 57 - "ResultGrid.tsx"
Cohesion: 0.06
Nodes (51): useEditTarget(), AnyFormat, Cell(), CellEditor(), ColKey, DocsActions(), GridRow, jsonHtml() (+43 more)

### Community 58 - "What to test where"
Cohesion: 0.17
Nodes (11): Dummy data for live testing, ER diagrams, Load it, MongoDB (`capy`), Redis, Result grid and editing, Schema tree and connections, SQL console (+3 more)

### Community 59 - "DbState"
Cohesion: 0.16
Nodes (16): Affected, apply_edits(), apply_edits_in(), close_connection(), DbState, EditOutcome, EditRequest, guard_ask() (+8 more)

### Community 61 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 62 - "App.tsx"
Cohesion: 0.13
Nodes (18): react-dom, App(), AppStrip(), SIDEBAR_DEFAULT, stack(), useTypeTokens(), LABEL, LinkBar() (+10 more)

### Community 63 - "lib.rs"
Cohesion: 0.13
Nodes (9): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run(), set_dev_dock_icon() (+1 more)

### Community 65 - "check"
Cohesion: 0.27
Nodes (8): Ask, check(), check_sql(), Classified, Warning, BigLimit, UpdateAll, warnings()

### Community 66 - "classify"
Cohesion: 0.25
Nodes (13): big_limits_warn_above_100(), classify(), classify_tokens(), console_history_splits_statements(), dialect(), fallback_tokenizer(), is_query(), row_limit_target() (+5 more)

### Community 67 - "paths.rs"
Cohesion: 0.24
Nodes (5): APP_DIR, base64(), config_path(), decode_base64(), write_binary_file()

### Community 70 - "[0.1.1] - 2026-11-20"
Cohesion: 0.50
Nodes (4): [0.1.1] - 2026-11-20, Added, Changed, Fixed

### Community 71 - ".redis"
Cohesion: 0.21
Nodes (14): DbState, KeyInfo, KeyPage, KeyRequest, lost(), open_info(), redis_key(), redis_key_in() (+6 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.10
Nodes (14): blobBase64(), BoxItem, clampZoom(), CODE, CodeDialog(), DETAILS, fileName(), ImageDialog() (+6 more)

### Community 73 - "State"
Cohesion: 0.05
Nodes (5): Edits, State, Approval, Settings, TableOrder

### Community 74 - "types.ts"
Cohesion: 0.10
Nodes (25): KeyFolder, Ask, CollInfo, ColumnBrief, DEFAULT_LEVEL, ErdColumn, ErdKey, HistoryEntry (+17 more)

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "Changelog"
Cohesion: 0.22
Nodes (9): [0.0.1] - 2026-11-18, [0.1.0] - 2026-11-19, [0.1.3] - 2026-11-26, Added, Added, Added, Changed, Changed (+1 more)

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 79 - "Got"
Cohesion: 0.33
Nodes (6): Got, Cancelled, Done, Failed, NoConn, Refused

### Community 80 - "DocCards.tsx"
Cohesion: 0.07
Nodes (70): DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit, EMPTY (+62 more)

### Community 81 - "[0.1.4] - 2026-11-30"
Cohesion: 0.50
Nodes (4): [0.1.4] - 2026-11-30, Added, Changed, Fixed

### Community 88 - "[Unreleased]"
Cohesion: 0.50
Nodes (4): Changed, Fixed, [Unreleased], Tab

### Community 90 - "kinds"
Cohesion: 0.50
Nodes (4): kinds(), reads_never_ask(), strings_and_comments_do_not_count(), writes_and_ddl()

### Community 94 - "[0.1.2] - 2026-11-25"
Cohesion: 0.50
Nodes (4): [0.1.2] - 2026-11-25, Added, Changed, Fixed

### Community 95 - "AGENTS.md"
Cohesion: 0.50
Nodes (3): AGENTS.md, Project knowledge: read the graphify graph first, Styles: one CSS file per component

### Community 96 - "themes.ts"
Cohesion: 0.17
Nodes (21): useTheme(), alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME, FAMILIES, findScheme() (+13 more)

### Community 97 - "ConsoleHistory.tsx"
Cohesion: 0.13
Nodes (14): ConsoleHistory(), keep(), kept(), NONE, Stmt(), ConsoleEntry, listenConsole(), useConsoleLog (+6 more)

### Community 102 - "db.rs"
Cohesion: 0.05
Nodes (15): BEAT_WAIT, HARD_CAP, Link, impl_affected!, impl_cells!, impl_raw!, mysql_default(), mysql_defaults_read_as_sql() (+7 more)

## Knowledge Gaps
- **52 isolated node(s):** `Cancelled`, `Done`, `Failed`, `Refused`, `Db` (+47 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 607 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **24 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Tab` connect `[Unreleased]` to `store.ts`, `types.ts`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **What connects `Cancelled`, `Done`, `Failed` to the rest of the system?**
  _52 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.08269230769230769 - nodes in this community are weakly interconnected._
- **Why does `Changelog` connect `Changelog` to `[0.1.1] - 2026-11-20`, `[0.1.4] - 2026-11-30`, `ypacapy`, `[Unreleased]`, `[0.1.2] - 2026-11-25`?**
  _High betweenness centrality (0.036) - this node is a cross-community bridge._
- **Should `mongo_shell.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.08509615384615385 - nodes in this community are weakly interconnected._
- **Should `Ask.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.05630252100840336 - nodes in this community are weakly interconnected._
- **Should `Home.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06826923076923076 - nodes in this community are weakly interconnected._