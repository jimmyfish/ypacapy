# Graph Report - ypacapy  (2026-12-06)

## Corpus Check
- 269 files · ~855,213 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 47 file(s) not represented in the graph (top: .css 41, (none) 4, .lock 1)

## Summary
- 6188 nodes · 15412 edges · 282 communities (197 shown, 85 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 863 edges (avg confidence: 0.76)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `e64cb098`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- State
- ColumnEditor.tsx
- column_data.rs
- exec
- App.tsx
- Numeric
- mssql/run.rs
- ColumnData
- with
- redis_cli.rs
- build-window.mjs
- Config
- ConsoleHistory.tsx
- db/clickhouse.rs
- run
- guard/mssql.rs
- pages.yml
- sql_variant.rs
- ypacapy
- cache.yml
- QueryPane.tsx
- tauri.conf.json
- token_col_metadata.rs
- mongo.js
- tds/time.rs
- erd.rs
- compilerOptions
- keychain.rs
- CodeEditor.tsx
- themes.ts
- Classified
- store.rs
- KeyPane.tsx
- save
- Console
- guard.rs
- Engine
- default.json
- conns.rs
- Tok
- SettingsModal.tsx
- classify
- devDependencies
- connection.rs
- QOpen
- tiberius
- db/cassandra.rs
- cassandra/tests.rs
- sql_read_bytes.rs
- Dummy data for live testing
- <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does
- header.rs
- error.rs
- What to test where
- ReceivedToken
- redis.sh
- net.rs
- qdrant.rs
- .into_sql
- crdb.rs
- es_req.rs
- paths.rs
- smol.rs
- elastic.sh
- [Unreleased]
- super
- DiagramPane.tsx
- mongo_shell.rs
- row.rs
- QueryStream
- TODO: Windows build (.msi / NSIS .exe)
- numeric.rs
- Phase 1: usable build
- native_tls_stream.rs
- DocCards.tsx
- jdbc.rs
- LoginMessage<'a>
- Sidebar.tsx
- pre_login.rs
- SslMode
- PageErr
- from_sql.rs
- tls.rs
- Log
- BaseMetaDataColumn
- MetaDataColumn
- bulk_load.rs
- Client<S>
- [0.1.0] - 2026-11-19
- ShortReply
- guard/clickhouse.rs
- sqlx_run
- SecurityLevel
- stream/command.rs
- elastic.rs
- esreq.ts
- token_tab_name.rs
- ColumnType
- LoginMessage
- values.rs
- BytesMutWithTypeInfo<'a>
- rustls_tls_stream.rs
- run_log.rs
- Context
- TypeInfo
- money.rs
- schema.rs
- token_info.rs
- token_row.rs
- Encode
- SqlReadBytes
- certs.rs
- Collation
- chrono.rs
- time/time.rs
- AboutModal.tsx
- AuthMethod
- src-tauri/src/lib.rs
- ExecuteResult
- TokenDone
- text.rs
- Row
- token_error.rs
- Conn
- rpc_request.rs
- TokenRow
- .finish
- PacketHeader
- crdb.rs
- qd_req.rs
- transaction_manager.rs
- codec/token.rs
- db/mssql.rs
- EngineIcon.tsx
- classify
- ConfigString
- DigitallySignedStruct
- token_env_change.rs
- .builder
- token_fed_auth_info.rs
- stream/token.rs
- ado_parser.rs
- token_login_ack.rs
- token_sspi.rs
- token_col_info.rs
- client.rs
- guard/cassandra.rs
- migrate.rs
- redis.rs
- type_info_tvp.rs
- decode_wire
- token_session_state.rs
- Poll
- decode.rs
- redis_key_in
- bufmut
- config.rs
- RpcProcId
- db.rs
- .new
- console.rs
- src/command.rs
- to_sql.rs
- Tiberius
- PageErr
- fonts.rs
- types.ts
- token_order.rs
- SqlBulkCopyOption
- AdoNetConfig
- SettingsState
- .build_rpc_params
- .server
- macros.rs
- src/query.rs
- mssql/tests.rs
- AGENTS.md
- .new
- YPACAPY-PATCH.md
- login.rs
- CErr
- [0.1.4] - 2026-11-30
- load
- TokenEnvChange
- Changelog
- TokenAltRow<'a>
- MetaDataColumn<'a>
- OptionFlag1
- ConsoleLog
- qdrant.sh
- dependencies
- catalog.rs
- SearchAuth
- updater.ts
- token_return_value.rs
- Step
- DbState
- EOpen
- nothing_is_sent_without_an_app
- pools.rs
- ParseError
- Consistency
- tiberius/src/lib.rs
- rest.rs
- redis.rs
- OptionFlag2
- ping
- UpdateChip
- Who
- scripts
- rediscli.ts
- Collation
- hostname_and_packet_size_setters_apply

## God Nodes (most connected - your core abstractions)
1. `ColumnData` - 147 edges
2. `DbState` - 121 edges
3. `ReceivedToken` - 79 edges
4. `test_round_trip()` - 76 edges
5. `SqlReadBytes` - 74 edges
6. `Config` - 73 edges
7. `State` - 70 edges
8. `useStore` - 69 edges
9. `Context` - 61 edges
10. `Encode` - 55 edges

## Surprising Connections (you probably didn't know these)
- `Fixed` --references--> `Tab`  [INFERRED]
  CHANGELOG.md → src/types.ts
- `Styles: one CSS file per component` --references--> `App()`  [INFERRED]
  CLAUDE.md → src/App.tsx
- `scan()` --references--> `module`  [INFERRED]
  src-tauri/src/guard/mssql.rs → tsconfig.json
- `save_settings()` --references--> `strict`  [INFERRED]
  src-tauri/src/settings.rs → tsconfig.json
- `close()` --references--> `DbState`  [INFERRED]
  src-tauri/src/db/rest.rs → src-tauri/src/db.rs

## Import Cycles
- 1-file cycle: `src-tauri/vendor/tiberius/src/client.rs -> src-tauri/vendor/tiberius/src/client.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/lib.rs -> src-tauri/vendor/tiberius/src/lib.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/command.rs -> src-tauri/vendor/tiberius/src/command.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/sql_read_bytes.rs -> src-tauri/vendor/tiberius/src/sql_read_bytes.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/numeric.rs -> src-tauri/vendor/tiberius/src/tds/numeric.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/to_sql.rs -> src-tauri/vendor/tiberius/src/to_sql.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs -> src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/auth.rs -> src-tauri/vendor/tiberius/src/client/auth.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/error.rs -> src-tauri/vendor/tiberius/src/error.rs`
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/config/ado_parser.rs -> src-tauri/vendor/tiberius/src/client/config/ado_parser.rs`
- 2-file cycle: `src/components/ConnFields.tsx -> src/components/SettingsModal.tsx -> src/components/ConnFields.tsx`
- 2-file cycle: `src/components/ResultExport.tsx -> src/components/ResultGrid.tsx -> src/components/ResultExport.tsx`
- 2-file cycle: `src/components/ResultCells.tsx -> src/components/ResultGrid.tsx -> src/components/ResultCells.tsx`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/result.rs -> src-tauri/vendor/tiberius/src/tds/stream/command.rs -> src-tauri/vendor/tiberius/src/result.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/config.rs -> src-tauri/vendor/tiberius/src/client/config/ado_net.rs -> src-tauri/vendor/tiberius/src/client/config.rs`

## Communities (282 total, 85 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.07
Nodes (37): canonical(), client_options(), code_name(), coll_text(), collections(), CollInfo, connect(), console_against_a_server() (+29 more)

### Community 3 - "ColumnEditor.tsx"
Cohesion: 0.05
Nodes (75): lucide-react, sql-formatter, Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk() (+67 more)

### Community 4 - "column_data.rs"
Cohesion: 0.04
Nodes (106): bigchar_encode_missing_collation_errors(), bigchar_too_long_errors(), bigchar_unrepresentable_character_errors(), binary_too_long_errors(), binary_with_varlen_bigbinary(), binary_with_varlen_bigvarbin(), bit_with_fixedlen_bit(), bit_with_varlen_bit() (+98 more)

### Community 5 - "exec"
Cohesion: 0.26
Nodes (9): Args, collect(), exec(), exec_db(), explain(), is_true(), modifications(), Out (+1 more)

### Community 6 - "App.tsx"
Cohesion: 0.04
Nodes (66): react, react-dom, AppStrip(), PASS, PassKind, UNLOCK_WINDOWS, WARNINGS, ConnTile() (+58 more)

### Community 7 - "Numeric"
Cohesion: 0.12
Nodes (18): DateTime2, datetime2_with_varlen_datetimen(), decode_udt_type_info(), decode_varlen_sized_precision_unsupported_errors(), encode_with_ti(), none_datetime2_with_varlen_datetimen(), none_numeric_with_varlen_money(), numeric_rescale_up_large_value_overflow_errors() (+10 more)

### Community 8 - "mssql/run.rs"
Cohesion: 0.10
Nodes (14): connect_err(), is_lost(), msg_head(), Batches, columns_of(), connect_failed(), NO_ORDER, NoNextPage (+6 more)

### Community 9 - "ColumnData"
Cohesion: 0.06
Nodes (18): Scalar, &'a str, &'a String, &'a [u8], &'a Uuid, &'a Vec<u8>, &'a XmlData, Cow<'a, str> (+10 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (40): outputs, runs-on, steps, GITHUB_TOKEN, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, jobs, create-release (+32 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.09
Nodes (32): classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W, Kind (+24 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 14 - "ConsoleHistory.tsx"
Cohesion: 0.11
Nodes (17): ConsoleHistory(), EntryCard(), Fold(), Hist, keep(), kept(), lineSegs(), markErr() (+9 more)

### Community 15 - "db/clickhouse.rs"
Cohesion: 0.06
Nodes (44): Answer, bare(), cell(), ChErr, Lost, Other, Server, CHOpen (+36 more)

### Community 16 - "run"
Cohesion: 0.18
Nodes (11): against_a_server(), client(), connect(), db_of(), err_text(), heartbeat(), open_one(), reads_the_database_number() (+3 more)

### Community 17 - "guard/mssql.rs"
Cohesion: 0.13
Nodes (20): keywords(), Batch, calls_procedure(), classify(), go_batches(), kinds(), local(), local_target() (+12 more)

### Community 18 - "pages.yml"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 19 - "sql_variant.rs"
Cohesion: 0.07
Nodes (63): check_data_len(), check_prop_bytes(), decode(), decode_bigint(), decode_bigvarchar_wrong_prop_bytes_errors(), decode_binary(), decode_binary_wrong_prop_bytes_errors(), decode_bit() (+55 more)

### Community 20 - "ypacapy"
Cohesion: 0.22
Nodes (9): <img src="docs/assets/icons/ban.svg" width="24" height="24" align="top" alt="" /> Never on the wishlist, <img src="docs/assets/icons/circle-help.svg" width="24" height="24" align="top" alt="" /> Why another database client?, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Get it, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> The write guard, <img src="docs/assets/icons/users.svg" width="24" height="24" align="top" alt="" /> Come soak with us (+1 more)

### Community 21 - "cache.yml"
Cohesion: 0.08
Nodes (24): jobs, macos, runs-on, steps, strategy, target, name, on (+16 more)

### Community 22 - "QueryPane.tsx"
Cohesion: 0.06
Nodes (57): @tauri-apps/plugin-dialog, EnumEditor(), Cell(), CellEditor(), GridRow, jsonHtml(), ShellText(), CellMenu() (+49 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 24 - "token_col_metadata.rs"
Cohesion: 0.06
Nodes (35): column(), decode_all_ones_column_count_yields_empty(), display_escapes_closing_bracket_in_column_name(), display_formats_fixed_len_money_and_datetime_types(), display_formats_more_types(), display_formats_tds73_date_time_types(), display_formats_udt_and_decimaln(), display_formats_various_types() (+27 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "tds/time.rs"
Cohesion: 0.07
Nodes (25): decode(), rejects_out_of_range_offset_field(), rejects_underlength_value_instead_of_panicking(), rejects_unrepresentable_offset_conversion_instead_of_panicking(), wire_bytes(), Encode, Date, date_accessor_and_new() (+17 more)

### Community 27 - "erd.rs"
Cohesion: 0.09
Nodes (33): add_uniques(), among(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of(), kind_of() (+25 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.13
Nodes (16): check_passphrase(), clear_passphrase(), delete(), derive(), get(), get_string(), has_passphrase(), hex() (+8 more)

### Community 30 - "CodeEditor.tsx"
Cohesion: 0.08
Nodes (40): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, Base (+32 more)

### Community 31 - "themes.ts"
Cohesion: 0.17
Nodes (21): useTheme(), CONN_HEX_BY_ID, alpha(), BUILTIN, BuiltinId, contrast(), FAMILIES, findScheme() (+13 more)

### Community 32 - "Classified"
Cohesion: 0.13
Nodes (17): Ctx, plan_page(), Approval, Confirm, Passphrase, TouchId, Ask, check() (+9 more)

### Community 33 - "store.rs"
Cohesion: 0.23
Nodes (12): clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace(), LocalStore (+4 more)

### Community 34 - "KeyPane.tsx"
Cohesion: 0.10
Nodes (28): CollInfoModal(), hhmm(), InfoShell(), KeyInfoModal(), REDIS_PARTS, share(), SkelCard(), SkelStats() (+20 more)

### Community 35 - "save"
Cohesion: 0.13
Nodes (13): Applied, Done, Failed, Miss, TimedOut, apply_edits(), apply_edits_in(), EditOutcome (+5 more)

### Community 36 - "Console"
Cohesion: 0.08
Nodes (11): Console, .KINDS, err_text(), lost(), open_info(), Refused, run(), Step (+3 more)

### Community 37 - "guard.rs"
Cohesion: 0.07
Nodes (23): approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner(), available(), BIG_LIMIT, CLUSTER_SETTING, crdb_kind() (+15 more)

### Community 38 - "Engine"
Cohesion: 0.09
Nodes (18): Engine, Cassandra, Clickhouse, Cockroach, Elasticsearch, Mongo, Mssql, Mysql (+10 more)

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.19
Nodes (22): clean_group(), conn(), ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection(), duplicate_connection(), find() (+14 more)

### Community 41 - "Tok"
Cohesion: 0.25
Nodes (10): Lexer, Lexer<'a>, Parser, Tok, End, Ident, Num, Punct (+2 more)

### Community 42 - "SettingsModal.tsx"
Cohesion: 0.05
Nodes (90): @tauri-apps/api, App(), stack(), useTypeTokens(), CASS_CONSISTENCY, CONN_TABS, ConnectModal(), ConnTab (+82 more)

### Community 43 - "classify"
Cohesion: 0.21
Nodes (15): classify(), classify_one(), classify_stmt(), classify_tokens(), dialect(), is_query(), is_show(), kind_of() (+7 more)

### Community 44 - "devDependencies"
Cohesion: 0.13
Nodes (19): devDependencies, @tauri-apps/cli@^2.0.0, @types/react@^18.3.11, @types/react-dom@^18.3.1, typescript@^5.6.3, vite@^5.4.10, @vitejs/plugin-react@^4.3.2, name (+11 more)

### Community 47 - "connection.rs"
Cohesion: 0.04
Nodes (32): bulk_send_rejects_poisoned_connection(), bulk_write_clears_poison_on_success(), bulk_write_failure_leaves_connection_poisoned(), cancel_request_rejects_poisoned_connection(), check_tls_backend_available(), command_timeout_does_not_bound_the_connect_handshake(), connect_honors_handshake_timeout_without_tls(), connect_times_out_when_server_stalls_after_tcp() (+24 more)

### Community 48 - "QOpen"
Cohesion: 0.11
Nodes (7): connect(), parse_errors_give_qdrant_examples(), QOpen, .ENGINES, .KINDS, .PING, server_line()

### Community 51 - "db/cassandra.rs"
Cohesion: 0.10
Nodes (17): cl_name(), connect(), consistency_of(), COpen, DbState, heartbeat(), is_system(), KEPT_PAGES (+9 more)

### Community 52 - "cassandra/tests.rs"
Cohesion: 0.10
Nodes (17): applied_note(), Gathered, logged_batch_note(), page(), read_page(), run(), run_error(), run_on() (+9 more)

### Community 53 - "sql_read_bytes.rs"
Cohesion: 0.05
Nodes (22): bulk_read_appends_to_existing_buffer(), bulk_read_matches_source_across_packet_boundaries(), bulk_read_over_large_len_reserves_at_most_one_window(), bulk_read_truncated_value_is_unexpected_eof(), bulk_read_windows_when_len_exceeds_cap(), bulk_read_zero_len_is_noop(), BytesMut, BytesMutReader (+14 more)

### Community 55 - "<img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> What it does"
Cohesion: 0.13
Nodes (15): <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> Elasticsearch and OpenSearch, <img src="docs/assets/icons/code-xml.svg" width="20" height="20" align="top" alt="" /> The SQL console, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Cassandra, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> ClickHouse, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> CockroachDB, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> Results, tables and editing, <img src="docs/assets/icons/database.svg" width="20" height="20" align="top" alt="" /> SQL Server, <img src="docs/assets/icons/folder-tree.svg" width="20" height="20" align="top" alt="" /> Connections and the schema tree (+7 more)

### Community 56 - "header.rs"
Cohesion: 0.07
Nodes (37): assert_same(), attention_packet_encodes_with_length_of_header(), attention_packet_header_encodes_to_eight_bytes(), attention_packet_header_fields(), batch_constructor(), batch_header_type_and_status(), bulk_load_constructor(), bulk_load_header_type_and_status() (+29 more)

### Community 57 - "error.rs"
Cohesion: 0.08
Nodes (16): code_and_is_deadlock(), Error, BulkInput, Conversion, Encoding, Gssapi, Io, ParseInt (+8 more)

### Community 58 - "What to test where"
Cohesion: 0.17
Nodes (12): Elasticsearch and OpenSearch, ER diagrams, MongoDB (`capy`), Qdrant, Redis, Result grid and editing, Schema tree and connections, SQL console (+4 more)

### Community 59 - "ReceivedToken"
Cohesion: 0.11
Nodes (22): ReceivedToken, AltRow, ColInfo, Done, DoneInProc, DoneProc, EnvChange, Error (+14 more)

### Community 61 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 62 - "net.rs"
Cohesion: 0.16
Nodes (11): answers(), host_names(), nodes_of(), Reach, reach_node(), REACH_WAIT, reachable(), read_file() (+3 more)

### Community 63 - "qdrant.rs"
Cohesion: 0.11
Nodes (43): coll_path(), dim_of(), errors_and_titles(), info_of(), Mode, Browse, Similar, Vector (+35 more)

### Community 64 - ".into_sql"
Cohesion: 0.14
Nodes (8): C, SqlTableData, SqlTableData<'a>, SqlTableDataRow, SqlTableDataRow<'a>, TableValue, TableValueRow, TestRow

### Community 65 - "crdb.rs"
Cohesion: 0.11
Nodes (19): infos(), Note, NoteKind, Err, Info, Note, Print, ReadStats (+11 more)

### Community 66 - "es_req.rs"
Cohesion: 0.12
Nodes (25): bulk_bodies_are_one_object_per_line(), comment(), EXAMPLE_FIRST, EXAMPLE_REQUEST, is_final(), Kind, kind(), Read (+17 more)

### Community 67 - "paths.rs"
Cohesion: 0.24
Nodes (5): APP_DIR, base64(), config_path(), decode_base64(), write_binary_file()

### Community 68 - "smol.rs"
Cohesion: 0.10
Nodes (11): get_port_from_sql_browser_reply(), connect_addr(), TcpStream, SqlBrowser, SSRP_CLIENT_UNICAST, SSRP_REPLY_BUF_LEN, SSRP_TIMEOUT_MS, connect_addr() (+3 more)

### Community 69 - "elastic.sh"
Cohesion: 0.83
Nodes (3): bulk(), es(), elastic.sh script

### Community 70 - "[Unreleased]"
Cohesion: 0.50
Nodes (4): Added, Changed, Fixed, [Unreleased]

### Community 71 - "super"
Cohesion: 0.05
Nodes (53): IntoSqlReadBytes, decode(), decode_invalid_length_errors(), decode_nonzero_byte_is_true(), decode_zero_byte_is_false(), ColumnData, Date, DateTimeOffset (+45 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.05
Nodes (59): blobBase64(), CODE, CodeDialog(), fileName(), ImageDialog(), palette(), useEscape(), Box (+51 more)

### Community 73 - "mongo_shell.rs"
Cohesion: 0.12
Nodes (26): Call, Command, command_kind(), date(), describe(), err(), errors_point_at_the_place(), guard_kinds() (+18 more)

### Community 74 - "row.rs"
Cohesion: 0.14
Nodes (31): builder_binary_round_trip(), builder_bool_round_trip(), builder_by_index_and_by_name_agree(), builder_column_metadata_preserved(), builder_datetime_variants_round_trip_raw_cells(), builder_duplicate_column_names_resolve_to_first_by_name(), builder_empty_column_name_and_raw_prefix_only_lookup(), builder_empty_row_has_no_cells_or_columns() (+23 more)

### Community 75 - "QueryStream"
Cohesion: 0.08
Nodes (33): Column, collect(), collect_propagates_errors(), collect_results(), columns(), leading_row_is_not_discarded(), meta(), metadata_without_rows_yields_one_empty_result_set() (+25 more)

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "numeric.rs"
Cohesion: 0.06
Nodes (19): IteratorJoin, join_interleaves_separator_between_elements(), join_single_element_has_no_separator(), calculates_precision_correctly(), decode_accepts_magnitude_at_i128_max_but_rejects_beyond(), decode_d128_keeps_high_and_low_words(), decode_rejects_invalid_sign_and_length(), decode_rejects_len17_magnitude_over_i128_max() (+11 more)

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 79 - "native_tls_stream.rs"
Cohesion: 0.10
Nodes (19): ClientCertificate, ClientCertSource, CertAndKey, Pkcs12, create_tls_stream(), crt_extension_rejected_as_key(), identity(), invalid_der_extra_ca_names_source() (+11 more)

### Community 80 - "DocCards.tsx"
Cohesion: 0.07
Nodes (68): CardExtra, DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit (+60 more)

### Community 81 - "jdbc.rs"
Cohesion: 0.05
Nodes (6): JdbcConfig, server_parsing_no_browser(), server_parsing_no_jdbc_no_browser(), server_parsing_with_browser(), server_parsing_with_browser_and_port(), ServerDefinition

### Community 86 - "LoginMessage<'a>"
Cohesion: 0.27
Nodes (7): debug_redacts_login_password(), encode_to_boxed_slice_returns_exact_len_that_round_trips(), encoded_len_matches_actual_output_length(), large_fed_auth_token_does_not_reallocate(), large_fields_do_not_reallocate_encode_buffer(), login_message_round_trip(), LoginMessage<'a>

### Community 88 - "Sidebar.tsx"
Cohesion: 0.06
Nodes (83): ConnWork(), SIDEBAR_DEFAULT, TABLE_PANES, CollectionPane(), DiagramPicker(), Box(), DocResults(), Err (+75 more)

### Community 89 - "pre_login.rs"
Cohesion: 0.10
Nodes (29): ActivityId, decode_accepts_zero_length_threadid(), decode_reads_nonce_option(), decode_rejects_invalid_encryption_value(), decode_rejects_invalid_threadid_length(), decode_rejects_unsupported_token(), negotiated_encryption_off_and_strict(), negotiated_encryption_rejects_declined_level() (+21 more)

### Community 90 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 91 - "PageErr"
Cohesion: 0.12
Nodes (12): client(), Http, open(), open_of(), RestClient, .ENGINES, .PING, Sign (+4 more)

### Community 92 - "from_sql.rs"
Cohesion: 0.06
Nodes (16): &'a str, &'a [u8], &'a XmlData, binary_owned_and_borrowed_slice(), binary_wrong_variant_errors(), FromSql, FromSqlOwned, String (+8 more)

### Community 93 - "tls.rs"
Cohesion: 0.13
Nodes (12): CapturingStream, MaybeTlsStream, Raw, MaybeTlsStream<S>, Tls, MockStream, non_prelogin_packet_type_is_rejected(), poll_header() (+4 more)

### Community 94 - "Log"
Cohesion: 0.16
Nodes (8): Flag, Cancel, Err, Ping, Write, Log, stopped(), unpark()

### Community 95 - "BaseMetaDataColumn"
Cohesion: 0.10
Nodes (17): base_with_flags(), bulk_column_is_target(), bulk_column_is_target_selects_writeable_and_keep_identity(), BaseMetaDataColumn, ColumnFlag, CaseSensitive, Computed, Encrypted (+9 more)

### Community 96 - "MetaDataColumn"
Cohesion: 0.15
Nodes (3): MetaDataColumn, BytesMutWithDataColumns, BytesMutWithDataColumns<'a>

### Community 98 - "Client<S>"
Cohesion: 0.11
Nodes (3): Client<S>, BulkLoadRequest, ToSql

### Community 99 - "[0.1.0] - 2026-11-19"
Cohesion: 0.67
Nodes (3): [0.1.0] - 2026-11-19, Added, Changed

### Community 101 - "guard/clickhouse.rs"
Cohesion: 0.17
Nodes (14): ALTER, clickhouse_statements_by_kind(), has_words(), lead(), limit_by_words(), names(), own_kinds(), top_level() (+6 more)

### Community 102 - "sqlx_run"
Cohesion: 0.14
Nodes (12): capitalise(), remember(), sql_rows(), cancel_sql(), Exec, Cancelled, Done, execute() (+4 more)

### Community 103 - "SecurityLevel"
Cohesion: 0.50
Nodes (4): SecurityLevel, Low, None, Strict

### Community 104 - "stream/command.rs"
Cohesion: 0.09
Nodes (13): command_stream(), CommandItem, Metadata, ReturnStatus, ReturnValue, Row, RowsAffected, CommandReturnValue (+5 more)

### Community 105 - "elastic.rs"
Cohesion: 0.12
Nodes (27): buckets(), cat_u64(), cloud_ids_point_at_the_cluster(), cloud_url(), elastic_live(), errors_read_like_dev_tools(), es_count(), es_index_info() (+19 more)

### Community 106 - "esreq.ts"
Cohesion: 0.20
Nodes (19): bodyLine(), colType(), esAskWords(), esc(), esRequestAt(), esWriteTitle(), flatten(), formatEs() (+11 more)

### Community 107 - "token_tab_name.rs"
Cohesion: 0.20
Nodes (9): decode_reads_length_prefixed_payload(), parse_empty_payload(), parse_multiple_tables(), parse_non_ascii_name_reads_both_bytes_of_each_unit(), parse_single_multipart_table(), parse_zero_length_part_at_buffer_end(), TableName, TokenTabName (+1 more)

### Community 108 - "ColumnType"
Cohesion: 0.05
Nodes (37): column_new_and_accessors(), column_type_from_xml_and_udt_type_info(), ColumnType, BigBinary, BigChar, BigVarBin, BigVarChar, Bitn (+29 more)

### Community 109 - "LoginMessage"
Cohesion: 0.12
Nodes (12): FedAuthExt, LoginMessage, LoginTypeFlag, ReadOnlyIntent, UseOLEDB, UseTSQL, OptionFlag3, BinaryXML (+4 more)

### Community 110 - "values.rs"
Cohesion: 0.19
Nodes (13): big_numbers_keep_every_digit(), times_read_as_cqlsh_writes_them(), big_int(), cell(), date(), decimal(), duration(), json() (+5 more)

### Community 111 - "BytesMutWithTypeInfo<'a>"
Cohesion: 0.10
Nodes (7): BytesMutWithTypeInfo, BytesMutWithTypeInfo<'a>, TypeInfo, FixedLen, VarLenSizedPrecision, Xml, UdtInfo

### Community 112 - "rustls_tls_stream.rs"
Cohesion: 0.06
Nodes (47): RootSource, Native, WebpkiRoots, TrustConfig, build_trust_store(), build_trust_store_accepts_multi_cert_ca_file(), build_trust_store_accumulates_multiple_extra_cas(), build_trust_store_augments_system_roots_with_custom_ca() (+39 more)

### Community 113 - "run_log.rs"
Cohesion: 0.15
Nodes (14): Collected, End, Cancelled, Done, Failed, entries(), Finished, one_entry_per_statement() (+6 more)

### Community 114 - "Context"
Cohesion: 0.08
Nodes (15): AnswerPreloginThenSilent, FailingIo, NullIo, SilentServer, TokenColMetaData, command_timeout_defaults_to_none_and_roundtrips(), Context, lossy_utf16_defaults_to_false_and_roundtrips() (+7 more)

### Community 115 - "TypeInfo"
Cohesion: 0.15
Nodes (20): date_typeinfo_round_trips_without_scale_byte(), decode_accepts_precision_38_and_scale_below_precision(), decode_accepts_scale_equal_to_precision(), decode_intn_reads_one_byte_length(), decode_rejects_invalid_type_byte(), decode_rejects_out_of_range_precision_scale(), decode_rejects_scale_greater_than_precision(), decode_timen_reads_one_byte_scale() (+12 more)

### Community 116 - "money.rs"
Cohesion: 0.12
Nodes (32): decode(), decode_bytes(), decode_bytes_invalid_length_panics(), decode_bytes_scaled(), decode_invalid_length_errors(), decode_money_arm(), decode_smallmoney_arm(), encode() (+24 more)

### Community 117 - "schema.rs"
Cohesion: 0.11
Nodes (17): affected_line(), catalog(), cell(), default_sql(), hex_upper(), is_pk(), list_of(), OBJ (+9 more)

### Community 118 - "token_info.rs"
Cohesion: 0.44
Nodes (5): decode_reads_full_four_byte_line_number_on_tds72_plus(), decodes_all_fields(), put_b_varchar(), put_us_varchar(), TokenInfo

### Community 119 - "token_row.rs"
Cohesion: 0.11
Nodes (13): basic_container_operations(), decode_nbc_before_colmetadata_is_protocol_error(), decode_nbc_uses_bitmap_for_nulls(), decode_reads_columns_from_cached_meta(), encode_matching_columns_round_trip(), into_iter_yields_owned_values(), partial_row_can_be_rolled_back_on_encode_error(), row_before_colmetadata_is_protocol_error() (+5 more)

### Community 120 - "Encode"
Cohesion: 0.11
Nodes (10): decode(), decode_null_xml(), decode_present_xml(), encode_writes_plp_header_and_backpatches_length(), xml_data_with_schema(), xml_data_without_schema(), xml_schema_accessors(), xml_schema_eq_and_clone() (+2 more)

### Community 122 - "certs.rs"
Cohesion: 0.11
Nodes (35): ExtraCa, Bundle, File, bom_prefixed_pem_still_parses(), certs_from_bundle(), certs_from_bundle_garbage_pem_errors(), certs_from_bundle_sniffs_der(), certs_from_bundle_sniffs_pem_and_reads_all() (+27 more)

### Community 123 - "Collation"
Cohesion: 0.23
Nodes (14): accessors_split_info_and_sort_id(), derives_eq_and_copy(), display_falls_back_to_none_on_unknown(), display_uses_encoding_name(), encoding_from_lcid_when_sort_id_zero(), encoding_from_sort_id_when_present(), encoding_unknown_lcid_errors(), encoding_unknown_sort_id_errors() (+6 more)

### Community 124 - "chrono.rs"
Cohesion: 0.09
Nodes (11): from_days(), from_days_out_of_range_errors(), from_mins(), from_mins_converts(), from_sec_fragments(), from_sec_fragments_converts(), to_days(), to_sec_fragments() (+3 more)

### Community 125 - "time/time.rs"
Cohesion: 0.11
Nodes (20): date_from_sql_and_back(), datetime_before_1900_decodes(), from_days(), from_days_handles_negative_offsets(), from_days_out_of_range_errors(), from_sec_fragments(), from_sec_fragments_converts(), from_secs() (+12 more)

### Community 126 - "AboutModal.tsx"
Cohesion: 0.20
Nodes (19): DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line() (+11 more)

### Community 127 - "AuthMethod"
Cohesion: 0.11
Nodes (12): aad_token_exposes_the_right_value(), AuthMethod, AADToken, Integrated, None, SqlServer, Windows, secret_from_string() (+4 more)

### Community 128 - "src-tauri/src/lib.rs"
Cohesion: 0.09
Nodes (14): Beat, heartbeat(), beat_pool!, sqlx_heartbeat(), start_heartbeat(), ABOUT, build(), CHECK_UPDATES (+6 more)

### Community 129 - "ExecuteResult"
Cohesion: 0.14
Nodes (9): command_result(), command_result_into_iter_yields_each_record_set(), command_result_scalar_accessors(), command_result_to_query_result_indexes_record_sets(), command_result_try_return_value_reads_named_out_param(), execute_result_into_iter_yields_each_count(), execute_result_rows_affected_preserves_order_and_values(), ExecuteResult (+1 more)

### Community 130 - "TokenDone"
Cohesion: 0.10
Nodes (16): decode_final_done(), decode_reads_four_byte_rowcount_on_pre_2005_versions(), decode_single_row_display(), decode_tolerates_reserved_status_bits(), decode_with_count_and_rows(), DoneStatus, Attention, Count (+8 more)

### Community 131 - "text.rs"
Cohesion: 0.36
Nodes (8): decode(), decode_ntext_lossy_replaces_lone_surrogate(), decode_ntext_lossy_still_rejects_odd_length(), decode_ntext_reads_utf16_payload(), decode_ntext_rejects_odd_byte_length(), decode_ntext_strict_rejects_lone_surrogate(), decode_null_when_ptr_len_zero(), decode_text_uses_collation_encoding()

### Community 132 - "Row"
Cohesion: 0.09
Nodes (11): CommandResult, get_column_data_missing_cell_errors(), make_row(), QueryIdx, raw_identifier_column_name_matches(), Row, row_accessors(), row_into_iterator_yields_column_data() (+3 more)

### Community 133 - "token_error.rs"
Cohesion: 0.13
Nodes (14): accessors(), decode_consumes_exactly_length_and_does_not_desync(), decode_error_info_body(), decode_ignores_trailing_bytes_within_declared_length(), decode_reads_all_fields_with_four_byte_line_number(), decode_reads_full_four_byte_line_number_on_tds72_plus(), display_contains_all_fields(), ErrorInfoBody (+6 more)

### Community 134 - "Conn"
Cohesion: 0.12
Nodes (11): Conn, ConnFile, LegacyGuard, Confirm, Run, Verify, TlsMode, Insecure (+3 more)

### Community 135 - "rpc_request.rs"
Cohesion: 0.15
Nodes (20): Result, encodes_max_length_param_name(), encodes_named_proc_header(), encodes_param_name_and_by_ref_flag(), named_and_by_id_differ_only_in_proc_slot(), rejects_over_long_param_name(), rejects_over_long_proc_name(), RpcOption (+12 more)

### Community 136 - "TokenRow"
Cohesion: 0.11
Nodes (15): A, (A, B), (A, B, C), (A, B, C, D), (A, B, C, D, E), (A, B, C, D, E, F), (A, B, C, D, E, F, G), (A, B, C, D, E, F, G, H) (+7 more)

### Community 137 - ".finish"
Cohesion: 0.11
Nodes (8): Failed, Connect, Run, Finish, Gathered, Gathered<X>, SqlRun, SqlRun<'a>

### Community 138 - "PacketHeader"
Cohesion: 0.24
Nodes (7): Decode, decode_splits_header_and_remaining_payload(), encode_patches_total_length_into_header(), extend_by_value_and_by_ref_append_to_payload(), into_parts_returns_header_and_payload(), is_last_reflects_end_of_message_status(), Packet

### Community 139 - "crdb.rs"
Cohesion: 0.12
Nodes (8): cockroach_runs(), crdb(), RETRY, retry(), SESSION_ID, TABLES, conn(), Open

### Community 140 - "qd_req.rs"
Cohesion: 0.26
Nodes (8): is_final(), kind(), KINDS, kinds(), kinds_by_endpoint(), one(), ops_name_the_endpoint_or_the_request(), READ_POINTS

### Community 141 - "transaction_manager.rs"
Cohesion: 0.08
Nodes (31): ALL_HEADERS_LEN_TX, AllHeaderTy, QueryDescriptor, TraceActivity, TransactionDescriptor, encode_all_headers_tx(), encode_all_headers_tx_is_byte_exact(), encode_b_varchar() (+23 more)

### Community 142 - "codec/token.rs"
Cohesion: 0.21
Nodes (12): FEA_EXT_FEDAUTH, FEA_EXT_TERMINATOR, decode_rejects_invalid_data_length(), decode_rejects_unsupported_feature(), decodes_fedauth_with_nonce(), decodes_fedauth_without_nonce(), empty_feature_list(), FeatureAck (+4 more)

### Community 143 - "db/mssql.rs"
Cohesion: 0.08
Nodes (18): links(), ATTENTION_WAIT, CLIENTS, connect_err(), DbState, heartbeat(), io_err(), Lease (+10 more)

### Community 144 - "EngineIcon.tsx"
Cohesion: 0.28
Nodes (16): Cassandra(), Clickhouse(), Cockroach(), Elasticsearch(), fill(), GLYPHS, ld(), Mongo() (+8 more)

### Community 145 - "classify"
Cohesion: 0.25
Nodes (12): classify(), the_row_limit_reaches_queries_the_dialect_cant_read(), big_limits_warn_above_100(), cockroach_statements(), fallback_tokenizer(), kinds(), reads_never_ask(), row_limit_target() (+4 more)

### Community 147 - "ConfigString"
Cohesion: 0.16
Nodes (8): config_builder_constructs_config(), config_builder_roundtrips_via_from(), config_direct_setters_populate_fields(), config_from_builder_carries_builder_settings(), ConfigString, from_jdbc_string_parses_host_and_port(), get_hostname_in_certificate_falls_back_to_host(), get_port_uses_sql_browser_port_for_named_instance()

### Community 148 - "DigitallySignedStruct"
Cohesion: 0.15
Nodes (5): NoCheck, Verify, default_verifier_rejects_untrusted_certificate(), NoCertVerifier, supported_verify_schemes_are_stable()

### Community 149 - "token_env_change.rs"
Cohesion: 0.19
Nodes (14): decode_begin_transaction_reads_descriptor(), decode_begin_transaction_wrong_length_errors(), decode_commit_rollback_defect_transaction(), decode_database_roundtrip(), decode_invalid_type_byte_errors(), decode_packet_size_parses_numbers(), decode_routing_reads_host_and_port(), decode_rtls_yields_change_mirror() (+6 more)

### Community 150 - ".builder"
Cohesion: 0.23
Nodes (13): config_builder_covers_all_setters(), config_builder_defaults_command_timeout(), config_builder_defaults_handshake_timeout(), config_builder_defaults_lossy_utf16_decoding(), config_builder_sets_client_certificate(), config_builder_sets_command_timeout(), config_builder_sets_handshake_timeout(), config_builder_sets_lossy_utf16_decoding() (+5 more)

### Community 151 - "token_fed_auth_info.rs"
Cohesion: 0.15
Nodes (15): decode_accepts_token_length_at_maximum(), decode_consumes_exactly_token_length(), decode_reads_length_prefix_and_parses_body(), decode_rejects_body_shorter_than_token_length(), decode_rejects_oversized_token_length(), FED_AUTH_INFO_ID_SPN, FED_AUTH_INFO_ID_STSURL, ignores_unknown_info_id() (+7 more)

### Community 152 - "stream/token.rs"
Cohesion: 0.13
Nodes (32): bounds_each_round_trip_not_total_enumeration(), command_timeout_fires_when_server_stalls_mid_stream(), conn_over(), deadline_resets_after_delivery_then_a_later_stall_trips(), done_token(), env_change_packet_size_above_32767_is_protocol_error(), env_change_packet_size_below_512_is_protocol_error(), env_change_packet_size_in_range_is_applied() (+24 more)

### Community 153 - "ado_parser.rs"
Cohesion: 0.19
Nodes (18): ascii_control_bytes_are_not_treated_as_trim_whitespace(), brace_cannot_contain_close_brace(), braces_hold_structural_characters(), double_equals_in_key_is_a_literal_equals(), doubled_quote_embeds_the_quote(), duplicate_keys_last_wins(), empty_pairs_are_ignored(), empty_quoted_value() (+10 more)

### Community 154 - "token_login_ack.rs"
Cohesion: 0.19
Nodes (10): FeatureLevel, ack_body(), decodes_valid_ack(), invalid_tds_version_errors(), negotiated_version_is_recorded_in_context(), put_b_varchar(), read_b_varchar(), TokenLoginAck (+2 more)

### Community 155 - "token_sspi.rs"
Cohesion: 0.25
Nodes (3): decode_reads_declared_bytes(), decode_truncated_body_is_clean_error(), TokenSspi

### Community 156 - "token_col_info.rs"
Cohesion: 0.14
Nodes (11): ColInfo, decode_col_info_advances_consumed_by_name_bytes(), decode_col_info_with_and_without_names(), decode_rejects_colname_overrunning_length(), decode_rejects_invalid_utf16_colname(), decode_rejects_truncated_entry_header(), STATUS_DIFFERENT_NAME, STATUS_EXPRESSION (+3 more)

### Community 157 - "client.rs"
Cohesion: 0.11
Nodes (31): ColumnOrderHint, SortOrder, Ascending, Descending, SqlBulkCopyOptions, accepts_normal_column_identifiers(), accepts_normal_identifiers(), accepts_star_and_bracketed_statement_breakers() (+23 more)

### Community 158 - "guard/cassandra.rs"
Cohesion: 0.15
Nodes (20): a_batch_is_one_statement_read_inside(), after_batch_head(), batched(), batches(), classify(), cql_statements_by_kind(), ends_batch(), kind_of() (+12 more)

### Community 159 - "migrate.rs"
Cohesion: 0.43
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 160 - "redis.rs"
Cohesion: 0.21
Nodes (18): b(), cell(), col(), entries(), items(), numbered(), pairs(), prints_like_redis_cli() (+10 more)

### Community 161 - "type_info_tvp.rs"
Cohesion: 0.23
Nodes (12): encode_accepts_max_length_type_name(), encode_rejects_over_long_type_name(), encodes_metadata_and_row_data(), encodes_tvp_header_and_null_metadata(), fixed_to_var_len(), rewrites_all_fixed_len_variants(), rewrites_fixed_len_to_nullable_var_len(), splits_schema_qualified_type_name() (+4 more)

### Community 162 - "decode_wire"
Cohesion: 0.28
Nodes (15): bigvarchar_keeps_codepage_decoding_even_when_lossy(), decode_wire(), decoded_string(), nchar_rejects_lone_surrogates_by_default(), nchar_replaces_lone_surrogates_when_lossy(), ntext_rejects_lone_surrogates_by_default(), ntext_replaces_lone_surrogates_when_lossy(), ntext_wire() (+7 more)

### Community 163 - "token_session_state.rs"
Cohesion: 0.19
Nodes (8): decode_accepts_minimum_and_larger_lengths(), decode_length_boundary_against_max_token_body(), parse_long_state_length(), parse_rejects_oversized_state_len(), parse_rejects_state_len_exceeding_remaining(), parse_two_state_values(), SessionStateValue, TokenSessionState

### Community 167 - "decode.rs"
Cohesion: 0.29
Nodes (9): decode_complete_packet_returns_some(), decode_eof_errors_on_trailing_partial_bytes(), decode_eof_returns_some_for_complete_packet(), decode_incomplete_body_returns_none(), decode_minimal_packet_exactly_header_bytes(), decode_partial_header_returns_none(), decode_rejects_length_below_header(), full_packet_bytes() (+1 more)

### Community 168 - "redis_key_in"
Cohesion: 0.25
Nodes (9): DbState, KeyInfo, KeyPage, KeyRequest, open_info(), redis_key(), redis_key_in(), redis_key_info() (+1 more)

### Community 169 - "bufmut"
Cohesion: 0.11
Nodes (14): BatchRequest, BatchRequest<'a>, encode_is_byte_exact(), decode(), decode(), decode_boundary_len_uses_chunked_branch(), decode_oversized_chunk_is_rejected(), decode() (+6 more)

### Community 170 - "config.rs"
Cohesion: 0.08
Nodes (37): ado_integrated_security_sspi_with_credentials_uses_windows_ntlm(), ado_integrated_security_sspi_with_partial_credentials_uses_windows(), client_cert_source_debug_formats_cert_and_key(), client_certificate_debug_redacts_pkcs12_password(), client_certificate_pkcs12_sets_bundle_source(), client_certificate_sets_cert_and_key_source(), command_timeout_defaults_to_thirty_seconds(), command_timeout_setter_roundtrips() (+29 more)

### Community 171 - "RpcProcId"
Cohesion: 0.17
Nodes (13): RpcProcId, CursorClose, CursorFetch, CursorOpen, Execute, ExecuteSQL, Prepare, PrepExec (+5 more)

### Community 172 - "db.rs"
Cohesion: 0.04
Nodes (42): BEAT_WAIT, build_info(), cancel_query(), check_schema(), close_connection(), ColMeta, ColRow, ColumnBrief (+34 more)

### Community 174 - "console.rs"
Cohesion: 0.14
Nodes (15): APP, Binds, AtP, Dollar, Question, binds_trail_as_a_comment(), emit(), Entry (+7 more)

### Community 175 - "src/command.rs"
Cohesion: 0.21
Nodes (12): Command, CommandParam, CommandParamData, validate_db_type_accepts_normal_type_names(), validate_db_type_identifier(), validate_db_type_rejects_control_characters(), validate_db_type_rejects_statement_breaking_characters(), validate_db_type_rejects_unbalanced_closing_bracket() (+4 more)

### Community 176 - "to_sql.rs"
Cohesion: 0.10
Nodes (4): decode(), decode_null_when_length_zero(), decode_reorders_guid_byte_groups(), invalid_guid_length_is_protocol_error()

### Community 177 - "Tiberius"
Cohesion: 0.18
Nodes (10): Encryption (TLS/SSL), Feature flags, Goals, Integrated Authentication (TrustedConnection) on \*nix, Non-goals, Redirects, Security, Supported protocols (+2 more)

### Community 178 - "PageErr"
Cohesion: 0.27
Nodes (8): PageErr, Box, Lost, NeedsIndex, Rejected, Server, segment(), String

### Community 179 - "fonts.rs"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 180 - "types.ts"
Cohesion: 0.03
Nodes (150): KeyFolder, changeCount(), api, QdPointsReq, MONGO_DOCS, EngineCaps, positionsOf(), diagramCanSave() (+142 more)

### Community 183 - "token_order.rs"
Cohesion: 0.36
Nodes (6): consumes_exactly_declared_length(), decodes_column_indexes(), decodes_empty(), rejects_length_longer_than_content(), rejects_odd_length(), TokenOrder

### Community 185 - "SqlBulkCopyOption"
Cohesion: 0.33
Nodes (6): SqlBulkCopyOption, CheckConstraints, FireTriggers, KeepIdentity, KeepNulls, TableLock

### Community 188 - "AdoNetConfig"
Cohesion: 0.22
Nodes (6): AdoNetConfig, AdoNetString, basic_pairs(), parse(), skip_trailing(), whitespace_between_pairs_is_ignored()

### Community 189 - "SettingsState"
Cohesion: 0.47
Nodes (6): config_dir(), write_atomic(), load_settings(), read_file(), save_settings(), strip_nulls()

### Community 190 - ".build_rpc_params"
Cohesion: 0.33
Nodes (4): bind_table_uses_the_rows_db_type(), bind_table_with_dbtype_uses_the_explicit_db_type(), Command<'a>, Table

### Community 191 - ".server"
Cohesion: 0.22
Nodes (8): server_parsing_local(), server_parsing_local_no_tcp(), server_parsing_missing_key(), server_parsing_no_browser(), server_parsing_no_port(), server_parsing_no_tcp(), server_parsing_with_browser(), server_parsing_with_browser_and_port()

### Community 192 - "macros.rs"
Cohesion: 0.40
Nodes (4): from_sql!, into_sql!, to_sql!, uint_enum!

### Community 193 - "src/query.rs"
Cohesion: 0.13
Nodes (8): Client, a_generated_list_matches_the_number_of_bound_parameters(), binding_an_empty_iterator_binds_nothing(), binding_an_iterator_counts_every_item(), placeholders_have_no_trailing_separator(), Query, Query<'a>, .MAX_PARAMETERS

### Community 194 - "mssql/tests.rs"
Cohesion: 0.21
Nodes (14): config(), dial(), Gathered, run_batches(), test(), attention_stops_a_running_batch(), catalog_checks(), catalog_reads_the_seed() (+6 more)

### Community 195 - "AGENTS.md"
Cohesion: 0.40
Nodes (4): AGENTS.md, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component

### Community 198 - ".new"
Cohesion: 0.36
Nodes (3): BulkLoadRequest<'a, S>, money_columns(), send_rolls_back_partial_row_on_encode_error()

### Community 205 - "login.rs"
Cohesion: 0.31
Nodes (10): debug_redacts_fed_auth_token(), encode_round_trips_integrated_security_bytes(), FED_AUTH_LIBRARYSECURITYTOKEN, fed_auth_token_encode_path_produces_correct_output(), fed_auth_without_nonce_round_trips(), integrated_security_setter_toggles_flag(), login_message_with_fed_auth_round_trip(), password_setter_stores_exposable_secret() (+2 more)

### Community 207 - "CErr"
Cohesion: 0.25
Nodes (7): CErr, Db, Lost, Other, code_of(), connect_err(), says()

### Community 208 - "[0.1.4] - 2026-11-30"
Cohesion: 0.50
Nodes (4): [0.1.4] - 2026-11-30, Added, Changed, Fixed

### Community 211 - "load"
Cohesion: 0.38
Nodes (7): list_connections(), load(), old_guards_become_levels_never_weaker(), path(), store(), strict_to_low(), to_level()

### Community 212 - "TokenEnvChange"
Cohesion: 0.14
Nodes (12): EnvChangeTy, TokenEnvChange, BeginTransaction, ChangeMirror, CommitTransaction, Database, DefectTransaction, Ignored (+4 more)

### Community 216 - "Changelog"
Cohesion: 0.14
Nodes (14): [0.0.1] - 2026-11-18, [0.1.1] - 2026-11-20, [0.1.2] - 2026-11-25, [0.1.3] - 2026-11-26, Added, Added, Added, Added (+6 more)

### Community 219 - "OptionFlag1"
Cohesion: 0.22
Nodes (9): OptionFlag1, BcpDumploadOff, BigEndian, CharsetEBDDIC, FloatND5000, FloatVax, InitDbFatal, LangChangeWarn (+1 more)

### Community 231 - "dependencies"
Cohesion: 0.13
Nodes (15): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+7 more)

### Community 232 - "catalog.rs"
Cohesion: 0.20
Nodes (10): columns_of(), CqlCol, open_info(), primary_key(), query_rows(), schema_objects(), schema_of(), shown() (+2 more)

### Community 233 - "SearchAuth"
Cohesion: 0.50
Nodes (4): SearchAuth, Basic, Key, None

### Community 235 - "updater.ts"
Cohesion: 0.18
Nodes (12): Notes(), Notes(), checkForUpdate(), hasPendingUpdate(), installUpdate(), message(), NOTE_PREFIX, noteLines() (+4 more)

### Community 236 - "token_return_value.rs"
Cohesion: 0.17
Nodes (7): MAX_TOKEN_BODY, build(), decodes_non_udf_value(), decodes_udf_flag(), invalid_status_errors(), put_b_varchar(), TokenReturnValue

### Community 237 - "Step"
Cohesion: 0.50
Nodes (4): Step, Cancelled, Done, Failed

### Community 239 - "DbState"
Cohesion: 0.05
Nodes (17): DbState, ALL, Cassandra, Clickhouse, Driver, ELASTIC, Mongo, Mssql (+9 more)

### Community 240 - "EOpen"
Cohesion: 0.10
Nodes (9): base_url(), connect(), EOpen, .ENGINES, .KINDS, .PING, address(), with_prefix() (+1 more)

### Community 245 - "nothing_is_sent_without_an_app"
Cohesion: 0.24
Nodes (10): a_dropped_call_waits_for_stopped(), again(), in_flight(), log(), nothing_is_sent_without_an_app(), on(), scope(), sent() (+2 more)

### Community 246 - "pools.rs"
Cohesion: 0.06
Nodes (33): apply(), first(), Affected, mysql_default(), PG_ROUTINES, schema_objects(), sqlx_schema_objects(), sqlx_table_columns() (+25 more)

### Community 252 - "Consistency"
Cohesion: 0.33
Nodes (6): Consistency, All, LocalOne, LocalQuorum, One, Quorum

### Community 257 - "tiberius/src/lib.rs"
Cohesion: 0.09
Nodes (19): components_are_combined_with_or_not_xor(), encode_driver_version(), get_driver_version(), get_driver_version_encodes_the_crate_version(), non_numeric_components_contribute_zero(), packs_each_component_into_its_own_byte(), shift_moves_components_left_not_right(), AltMetaDataColumn (+11 more)

### Community 265 - "rest.rs"
Cohesion: 0.08
Nodes (18): cat_table(), shown(), cell(), close(), col_type(), flatten(), heartbeat(), Http<C> (+10 more)

### Community 268 - "redis.rs"
Cohesion: 0.14
Nodes (16): arg_text(), c(), console_history_masks_passwords(), escaped(), line_text(), lost(), query(), reader() (+8 more)

### Community 270 - "OptionFlag2"
Cohesion: 0.22
Nodes (9): OptionFlag2, CacheConnect, InitLangFatal, IntegratedSecurity, OdbcDriver, TransBoundary, UserTypeRemUser, UserTypeServer (+1 more)

### Community 277 - "UpdateChip"
Cohesion: 0.43
Nodes (3): UpdateChip(), UpdateState, Updates

### Community 278 - "Who"
Cohesion: 0.29
Nodes (4): Ctx, Who, App, You

### Community 281 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, tauri, typecheck

### Community 283 - "rediscli.ts"
Cohesion: 0.60
Nodes (4): esc(), highlightRedis(), line(), redisCommandAt()

### Community 286 - "Collation"
Cohesion: 0.16
Nodes (3): VarLenContext, Collation, HEADER_BYTES

## Knowledge Gaps
- **251 isolated node(s):** `Pg`, `My`, `Lite`, `Crdb`, `AsWritten` (+246 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1596 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **85 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Config` connect `Config` to `src/query.rs`, `tiberius/src/lib.rs`, `smol.rs`, `config.rs`, `db/mssql.rs`, `native_tls_stream.rs`, `connection.rs`, `rustls_tls_stream.rs`, `ConfigString`, `.builder`, `client.rs`, `AuthMethod`?**
  _High betweenness centrality (0.032) - this node is a cross-community bridge._
- **Are the 98 inferred relationships involving `DbState` (e.g. with `open_info()` and `schema_objects()`) actually correct?**
  _`DbState` has 98 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Pg`, `My`, `Lite` to the rest of the system?**
  _251 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.07111501316944688 - nodes in this community are weakly interconnected._
- **Why does `TypeInfo` connect `BytesMutWithTypeInfo<'a>` to `tiberius/src/lib.rs`, `bulk_load.rs`, `type_info_tvp.rs`, `column_data.rs`, `Numeric`, `stream/command.rs`, `row.rs`, `QueryStream`, `ColumnType`, `token_return_value.rs`, `TypeInfo`, `token_row.rs`, `token_col_metadata.rs`, `tds/time.rs`, `Encode`, `client.rs`, `Collation`, `BaseMetaDataColumn`?**
  _High betweenness centrality (0.028) - this node is a cross-community bridge._
- **Should `State` be split into smaller, more focused modules?**
  _Cohesion score 0.03636363636363636 - nodes in this community are weakly interconnected._
- **Why does `Encode` connect `tds/time.rs` to `TokenDone`, `column_data.rs`, `rpc_request.rs`, `Numeric`, `PacketHeader`, `transaction_manager.rs`, `sql_variant.rs`, `token_col_metadata.rs`, `stream/token.rs`, `token_sspi.rs`, `Collation`, `type_info_tvp.rs`, `decode.rs`, `bufmut`, `connection.rs`, `header.rs`, `super`, `login.rs`, `numeric.rs`, `LoginMessage<'a>`, `pre_login.rs`, `MetaDataColumn<'a>`, `from_sql.rs`, `tls.rs`, `BaseMetaDataColumn`, `bulk_load.rs`, `token_return_value.rs`, `BytesMutWithTypeInfo<'a>`, `TypeInfo`, `token_row.rs`, `Encode`?**
  _High betweenness centrality (0.027) - this node is a cross-community bridge._