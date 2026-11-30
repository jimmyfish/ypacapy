# Graph Report - ypacapy  (2026-11-30)

## Corpus Check
- 95 files · ~445,391 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 39 file(s) not represented in the graph (top: .css 34, (none) 4, .lock 1)
- WARNING: 39 of 176 files seen (22%) have no supported extractor and are missing from this graph entirely. It may look complete while representing only part of the codebase.

## Summary
- 1942 nodes · 5205 edges · 83 communities (76 shown, 7 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 171 edges (avg confidence: 0.75)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `071c10a2`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- mongo_shell.rs
- RawExec
- Ask.tsx
- QueryPane.tsx
- TabsBar.tsx
- Picker.tsx
- themes.ts
- Modals.tsx
- devDependencies
- with
- redis_cli.rs
- build-window.mjs
- check_kinds
- Pool
- AboutModal.tsx
- redis.rs
- guard.rs
- types.ts
- console.rs
- ypacapy
- cache.yml
- SqlEditor.tsx
- tauri.conf.json
- sql.ts
- mongo.js
- UpdateChip.tsx
- erd.rs
- compilerOptions
- keychain.rs
- useStore
- DbState
- fonts.rs
- store.ts
- App.tsx
- store.rs
- TaskManager.tsx
- redis_key_info_in
- Engine
- default.json
- conns.rs
- execute
- UpdateChip.tsx
- package.json
- Log
- Changelog
- verify
- ypacapy
- EngineIcon.tsx
- save_settings
- Sidebar.tsx
- CollectionPane.tsx
- <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does
- README.md
- ResultGrid.tsx
- What to test where
- run_query
- Approval
- redis.sh
- SslMode
- start_heartbeat
- start
- kinds
- classify
- @tauri-apps/api
- scripts
- count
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
- ConsoleLog
- db.rs

## God Nodes (most connected - your core abstractions)
1. `State` - 60 edges
2. `useStore` - 55 edges
3. `icoC()` - 39 edges
4. `run()` - 34 edges
5. `react` - 30 edges
6. `DiagramPane()` - 29 edges
7. `errText()` - 29 edges
8. `useCurrent()` - 29 edges
9. `run()` - 28 edges
10. `EmptyState()` - 28 edges

## Surprising Connections (you probably didn't know these)
- `Styles: one CSS file per component` --references--> `App()`  [INFERRED]
  CLAUDE.md → src/App.tsx
- `save_settings()` --references--> `strict`  [INFERRED]
  src-tauri/src/settings.rs → tsconfig.json
- `path()` --calls--> `config_dir()`  [INFERRED]
  src-tauri/src/conns.rs → src-tauri/src/paths.rs
- `store()` --calls--> `write_atomic()`  [INFERRED]
  src-tauri/src/conns.rs → src-tauri/src/paths.rs
- `save_query()` --calls--> `now_ms()`  [INFERRED]
  src-tauri/src/store.rs → src-tauri/src/conns.rs

## Import Cycles
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`

## Communities (83 total, 7 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.06
Nodes (51): Args, canonical(), client_options(), code_name(), coll_text(), collect(), collections(), CollInfo (+43 more)

### Community 1 - "mongo_shell.rs"
Cohesion: 0.06
Nodes (42): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), SETTINGS, command_kind() (+34 more)

### Community 3 - "Ask.tsx"
Cohesion: 0.06
Nodes (63): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+55 more)

### Community 4 - "QueryPane.tsx"
Cohesion: 0.08
Nodes (41): CtxSelect(), Elapsed(), QueryContext(), QueryPane(), QueryResults(), RunMeta(), useEditTarget(), GridEdit (+33 more)

### Community 5 - "TabsBar.tsx"
Cohesion: 0.10
Nodes (21): react, GroupSelect(), address(), dropAttr(), DropKey, ENGINE_WORDS, GroupRename(), haystack() (+13 more)

### Community 6 - "Picker.tsx"
Cohesion: 0.21
Nodes (15): AppStrip(), ConnTile(), EngineIcon(), ColorPicker(), ENGINE_LABELS, EnginePicker(), ENGINES, Picker() (+7 more)

### Community 7 - "themes.ts"
Cohesion: 0.17
Nodes (20): alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME, FAMILIES, findScheme(), fit() (+12 more)

### Community 8 - "Modals.tsx"
Cohesion: 0.07
Nodes (48): ALL_KINDS, AppearancePane(), CONN_TABS, ConnectModal(), ConnQueriesPane(), ConnSecurityPane(), ConnTab, connUrl() (+40 more)

### Community 9 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, @tauri-apps/cli@^2.0.0, @types/react@^18.3.11, @types/react-dom@^18.3.1, typescript@^5.6.3, vite@^5.4.10, @vitejs/plugin-react@^4.3.2, @tauri-apps/cli (+7 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (40): outputs, runs-on, steps, GITHUB_TOKEN, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, jobs, create-release (+32 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.08
Nodes (34): query(), is_final(), classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final() (+26 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 13 - "check_kinds"
Cohesion: 0.22
Nodes (11): Ask, big_limits_warn_above_100(), check(), check_sql(), Classified, update_without_where_warns(), warned(), Warning (+3 more)

### Community 14 - "Pool"
Cohesion: 0.21
Nodes (17): conn(), connect(), first(), Open, open(), Pool, Lite, My (+9 more)

### Community 15 - "AboutModal.tsx"
Cohesion: 0.34
Nodes (13): AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line(), Notes(), Str() (+5 more)

### Community 16 - "redis.rs"
Cohesion: 0.11
Nodes (31): arg_text(), b(), c(), cell(), col(), console_history_masks_passwords(), entries(), escaped() (+23 more)

### Community 17 - "guard.rs"
Cohesion: 0.06
Nodes (19): ALTER, available(), BIG_LIMIT, classify_stmt(), CREATE, DELETE, DROP, GRANT (+11 more)

### Community 18 - "types.ts"
Cohesion: 0.12
Nodes (24): KeyFolder, Ask, CollInfo, ColumnBrief, DEFAULT_LEVEL, ErdColumn, ErdKey, HistoryEntry (+16 more)

### Community 19 - "console.rs"
Cohesion: 0.13
Nodes (12): again(), APP, binds_trail_as_a_comment(), Ctx, Entry, init(), nothing_is_sent_without_an_app(), scope() (+4 more)

### Community 20 - "ypacapy"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/ban.svg" width="24" height="24" align="top" alt="" /> Never on the wishlist, <img src="docs/assets/icons/circle-help.svg" width="24" height="24" align="top" alt="" /> Why another database client?, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Get it, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> The write guard, <img src="docs/assets/icons/users.svg" width="24" height="24" align="top" alt="" /> Come soak with us (+1 more)

### Community 21 - "cache.yml"
Cohesion: 0.08
Nodes (24): jobs, macos, runs-on, steps, strategy, target, name, on (+16 more)

### Community 22 - "SqlEditor.tsx"
Cohesion: 0.13
Nodes (22): Base, CLAUSE, completeContext(), Ctx, findSchema(), findTable(), isName(), Item (+14 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 24 - "sql.ts"
Cohesion: 0.15
Nodes (16): highlightJson(), highlightPlain(), tokens(), DIALECT, ENGINE_LABEL, ENGINE_NAME, esc(), highlightInline() (+8 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "UpdateChip.tsx"
Cohesion: 0.17
Nodes (13): DEV_BUILD, DevBuild, checkForUpdate(), hasPendingUpdate(), installUpdate(), message(), NOTE_PREFIX, noteLines() (+5 more)

### Community 27 - "erd.rs"
Cohesion: 0.20
Nodes (23): add_uniques(), among(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of(), kind_of() (+15 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.13
Nodes (17): set_passphrase(), check_passphrase(), clear_passphrase(), delete(), derive(), get(), get_string(), has_passphrase() (+9 more)

### Community 30 - "useStore"
Cohesion: 0.16
Nodes (20): beatOn(), LABEL, LinkBar(), LinkNote(), Mark(), SideLink(), TabLink(), useLink() (+12 more)

### Community 31 - "DbState"
Cohesion: 0.15
Nodes (28): find(), apply_edits(), apply_edits_in(), cancel_query(), check_schema(), close_connection(), col(), ColumnBrief (+20 more)

### Community 32 - "fonts.rs"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 33 - "store.ts"
Cohesion: 0.09
Nodes (22): flushWorkspace(), keptDiagrams(), KeptKey, KeptQuery, KeptTable, lastWritten, newQuery(), readWorkspace() (+14 more)

### Community 34 - "App.tsx"
Cohesion: 0.08
Nodes (19): App(), SIDEBAR_DEFAULT, stack(), useTheme(), useTypeTokens(), clock(), ConsoleHistory(), keep() (+11 more)

### Community 35 - "store.rs"
Cohesion: 0.21
Nodes (12): clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace(), LocalStore (+4 more)

### Community 36 - "TaskManager.tsx"
Cohesion: 0.19
Nodes (17): zustand@^4.5.5, zustand, goTo(), isWrite(), mmss(), note(), RunItem, RunsChip() (+9 more)

### Community 37 - "redis_key_info_in"
Cohesion: 0.21
Nodes (14): DbState, KeyInfo, KeyPage, KeyRequest, lost(), open_info(), redis_key(), redis_key_in() (+6 more)

### Community 38 - "Engine"
Cohesion: 0.29
Nodes (6): Engine, Mongo, Mysql, Postgres, Redis, Sqlite

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.15
Nodes (31): clean_group(), Conn, conn(), ConnFile, ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection() (+23 more)

### Community 41 - "execute"
Cohesion: 0.11
Nodes (25): on(), Applied, Done, Failed, Miss, TimedOut, apply(), catalog() (+17 more)

### Community 42 - "UpdateChip.tsx"
Cohesion: 0.15
Nodes (10): @tauri-apps/plugin-opener@^2, @tauri-apps/plugin-opener, releaseLink(), UpdatesPane(), Notes(), UpdateChip(), mb(), releaseDate() (+2 more)

### Community 43 - "package.json"
Cohesion: 0.15
Nodes (16): dependencies, lucide-react@1.75.0, react@^18.3.1, sql-formatter@15.9.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-process@^2, @tauri-apps/plugin-updater@^2, name (+8 more)

### Community 44 - "Log"
Cohesion: 0.16
Nodes (6): Flag, Cancel, Err, Ping, Write, Log

### Community 47 - "Changelog"
Cohesion: 0.17
Nodes (12): [0.0.1] - 2026-11-18, [0.1.2] - 2026-11-25, [0.1.4] - 2026-11-30, Added, Added, Added, Changed, Changed (+4 more)

### Community 48 - "verify"
Cohesion: 0.14
Nodes (17): Approval, Confirm, Passphrase, TouchId, approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner() (+9 more)

### Community 51 - "EngineIcon.tsx"
Cohesion: 0.44
Nodes (9): fill(), GLYPHS, ld(), Mongo(), Mysql(), Postgres(), Redis(), Sqlite() (+1 more)

### Community 52 - "save_settings"
Cohesion: 0.14
Nodes (13): run(), APP_DIR, base64(), config_dir(), config_path(), decode_base64(), write_atomic(), write_binary_file() (+5 more)

### Community 53 - "Sidebar.tsx"
Cohesion: 0.11
Nodes (34): ConnWork(), EmptyState(), Keys(), QueryChip(), ico, isJson(), JsonLine(), KeyPane() (+26 more)

### Community 54 - "CollectionPane.tsx"
Cohesion: 0.17
Nodes (18): Box(), CollectionPane(), Picker(), EmptyRow(), Obj(), ErrorState(), RefreshBtn(), RunGroup() (+10 more)

### Community 55 - "<img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> The SQL console, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Results, tables and editing, <img src="docs/assets/icons/folder-tree.svg" width="20" height="20" align="top" alt="" /> Connections and the schema tree, <img src="docs/assets/icons/history.svg" width="20" height="20" align="top" alt="" /> History and saved queries, <img src="docs/assets/icons/key-round.svg" width="20" height="20" align="top" alt="" /> Redis, <img src="docs/assets/icons/leaf.svg" width="20" height="20" align="top" alt="" /> MongoDB, <img src="docs/assets/icons/network.svg" width="20" height="20" align="top" alt="" /> ER diagrams, <img src="docs/assets/icons/palette.svg" width="20" height="20" align="top" alt="" /> Make it yours (+1 more)

### Community 56 - "README.md"
Cohesion: 0.22
Nodes (5): AGENTS.md, Project knowledge: read the graphify graph first, Styles: one CSS file per component, Dummy data for live testing, Load it

### Community 57 - "ResultGrid.tsx"
Cohesion: 0.06
Nodes (33): react-dom@^18.3.1, react-dom, AnyFormat, Cell(), CellEditor(), CellMenu(), ColKey, EnumEditor() (+25 more)

### Community 58 - "What to test where"
Cohesion: 0.22
Nodes (9): ER diagrams, MongoDB (`capy`), Redis, Result grid and editing, Schema tree and connections, SQL console, Table tabs and column editor, What to test where (+1 more)

### Community 59 - "run_query"
Cohesion: 0.13
Nodes (10): Cells, ColMeta, ResultSet, run_query(), RunOutcome, Ask, Cancelled, Done (+2 more)

### Community 61 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 62 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 63 - "start_heartbeat"
Cohesion: 0.43
Nodes (4): Beat, beat_pool!, heartbeat(), start_heartbeat()

### Community 64 - "start"
Cohesion: 0.16
Nodes (20): log(), start(), Started, log_beat(), against_a_server(), client(), connect(), db_of() (+12 more)

### Community 65 - "kinds"
Cohesion: 0.50
Nodes (4): kinds(), reads_never_ask(), strings_and_comments_do_not_count(), writes_and_ddl()

### Community 66 - "classify"
Cohesion: 0.32
Nodes (11): classify(), classify_tokens(), console_history_splits_and_names(), dialect(), fallback_tokenizer(), is_query(), row_limit_target(), split() (+3 more)

### Community 67 - "@tauri-apps/api"
Cohesion: 0.40
Nodes (4): @tauri-apps/api@^2.0.0, @tauri-apps/api, FontList, systemFonts()

### Community 68 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, tauri, typecheck

### Community 69 - "count"
Cohesion: 0.40
Nodes (3): count(), ShortReply, String

### Community 70 - "[0.1.1] - 2026-11-20"
Cohesion: 0.50
Nodes (4): [0.1.1] - 2026-11-20, Added, Changed, Fixed

### Community 71 - "LegacyGuard"
Cohesion: 0.50
Nodes (4): LegacyGuard, Confirm, Run, Verify

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.06
Nodes (67): blobBase64(), Box, BoxItem, BoxMenu(), clampZoom(), CODE, CodeDialog(), DETAILS (+59 more)

### Community 73 - "State"
Cohesion: 0.05
Nodes (3): Edits, State, Saved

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
Nodes (70): DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit, EMPTY (+62 more)

### Community 102 - "db.rs"
Cohesion: 0.05
Nodes (21): Affected, BEAT_WAIT, capitalise(), HARD_CAP, host_of(), Link, impl_affected!, impl_cells! (+13 more)

## Knowledge Gaps
- **49 isolated node(s):** `ypacapy`, `Postgres`, `Mysql`, `Sqlite`, `Mongo` (+44 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 585 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `State` connect `State` to `store.ts`, `Ask.tsx`, `TaskManager.tsx`, `Modals.tsx`, `DocCards.tsx`, `types.ts`, `Approval`, `useStore`?**
  _High betweenness centrality (0.028) - this node is a cross-community bridge._
- **Are the 8 inferred relationships involving `run()` (e.g. with `.ms()` and `capitalise()`) actually correct?**
  _`run()` has 8 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ypacapy`, `Postgres`, `Mysql` to the rest of the system?**
  _49 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.05811027224891329 - nodes in this community are weakly interconnected._
- **Why does `App()` connect `App.tsx` to `Ask.tsx`, `TabsBar.tsx`, `Picker.tsx`, `Sidebar.tsx`, `README.md`, `useStore`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._
- **Should `mongo_shell.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.059921710328214396 - nodes in this community are weakly interconnected._
- **Why does `Styles: one CSS file per component` connect `README.md` to `App.tsx`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._