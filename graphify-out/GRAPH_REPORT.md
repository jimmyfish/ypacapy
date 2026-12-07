# Graph Report - ypacapy  (2026-12-07)

## Corpus Check
- 280 files · ~926,055 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 51 file(s) not represented in the graph (top: .css 45, (none) 4, .lock 1)

## Summary
- 6466 nodes · 16100 edges · 317 communities (202 shown, 115 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 914 edges (avg confidence: 0.77)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `6b537f8e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- State
- QueryPane.tsx
- column_data.rs
- token_alt_row.rs
- from_sql.rs
- Numeric
- Connection<S>
- ColumnData
- with
- redis_cli.rs
- build-window.mjs
- Config
- ConsoleHistory.tsx
- connImport.ts
- connect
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
- pools.rs
- themes.ts
- bulk_load.rs
- store.rs
- Home.tsx
- save
- Console
- classify_one
- Engine
- default.json
- conns.rs
- guard/clickhouse.rs
- SettingsModal.tsx
- mongo_shell.rs
- package.json
- connection.rs
- QOpen
- tiberius
- db/cassandra.rs
- cassandra/tests.rs
- sql_read_bytes.rs
- Dummy data for live testing
- run
- header.rs
- Error
- What to test where
- ReceivedToken
- redis.sh
- net.rs
- qdrant.rs
- duckdb/run.rs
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
- db/duckdb.rs
- TabsBar.tsx
- pre_login.rs
- RestClient
- login.rs
- GuardState
- tls.rs
- Log
- Poll
- pools/catalog.rs
- to_sql.rs
- mssql/run.rs
- MetaDataColumn
- ShortReply
- tiberius/src/lib.rs
- sqlx_run
- cassandra/run.rs
- Client<S>
- elastic.rs
- schema.rs
- token_tab_name.rs
- ColumnType
- context.rs
- values.rs
- BytesMutWithTypeInfo<'a>
- rustls_tls_stream.rs
- run_log.rs
- Packet
- TypeInfo
- money.rs
- .into_sql
- guard/duckdb.rs
- tiberius/src/lib.rs
- Encode
- SqlReadBytes
- decode_wire
- Collation
- chrono.rs
- time/time.rs
- AboutModal.tsx
- AuthMethod
- src-tauri/src/lib.rs
- text.rs
- TokenDone
- PageErr
- Row
- token_error.rs
- exec
- rpc_request.rs
- TokenRow
- .finish
- redis_key_in
- .new
- duckdb/values.rs
- transaction_manager.rs
- codec/token.rs
- EOpen
- EngineIcon.tsx
- guard/tests.rs
- ConfigString
- run
- token_env_change.rs
- stream/command.rs
- token_fed_auth_info.rs
- stream/token.rs
- ado_parser.rs
- token_login_ack.rs
- config.rs
- token_col_info.rs
- client.rs
- guard/cassandra.rs
- migrate.rs
- col
- type_info_tvp.rs
- BatchRequest<'a>
- token_session_state.rs
- login.rs
- Poll
- decode.rs
- CErr
- .password
- token_info.rs
- ColumnFlag
- db.rs
- TokenEnvChange
- console.rs
- codec.rs
- Client
- Tiberius
- RpcProcId
- fonts.rs
- types.ts
- qd_req.rs
- src/command.rs
- connImport.test.ts
- Consistency
- Binds
- TokenSspi
- QueryStream<'a>
- macros.rs
- SecurityLevel
- SettingsState
- rest.rs
- db/mssql.rs
- YPACAPY-PATCH.md
- cow
- SslMode
- Ask.tsx
- [0.1.4] - 2026-11-30
- Changelog
- result.rs
- PagingState
- TaskManager.tsx
- qdrant.sh
- AdoNetConfig
- catalog.rs
- Flag
- read
- OptionFlag2
- remember
- DbState
- round_trip
- reorder_bytes
- SearchAuth
- .server
- Who
- TlsMode
- OptionFlag1
- hostname_and_packet_size_setters_apply
- run
- datetimeoffsetn.rs
- encode
- db/clickhouse.rs
- Approval
- Rows
- ColumnEditor.tsx
- AGENTS.md
- [0.1.1] - 2026-11-20
- [0.1.2] - 2026-11-25
- SqlBulkCopyOption
- MaybeTlsStream
- mongosh.ts
- rediscli.ts
- decode_numeric
- Decode
- Saved

## God Nodes (most connected - your core abstractions)
1. `ColumnData` - 147 edges
2. `DbState` - 129 edges
3. `ReceivedToken` - 79 edges
4. `Config` - 76 edges
5. `test_round_trip()` - 76 edges
6. `SqlReadBytes` - 74 edges
7. `State` - 72 edges
8. `useStore` - 72 edges
9. `Context` - 63 edges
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
- 1-file cycle: `src-tauri/vendor/tiberius/src/lib.rs -> src-tauri/vendor/tiberius/src/lib.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/to_sql.rs -> src-tauri/vendor/tiberius/src/to_sql.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/command.rs -> src-tauri/vendor/tiberius/src/command.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/sql_read_bytes.rs -> src-tauri/vendor/tiberius/src/sql_read_bytes.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs -> src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/numeric.rs -> src-tauri/vendor/tiberius/src/tds/numeric.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/auth.rs -> src-tauri/vendor/tiberius/src/client/auth.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/error.rs -> src-tauri/vendor/tiberius/src/error.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/config/ado_parser.rs -> src-tauri/vendor/tiberius/src/client/config/ado_parser.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 2-file cycle: `src/components/ResultExport.tsx -> src/components/ResultGrid.tsx -> src/components/ResultExport.tsx`
- 2-file cycle: `src/components/ResultCells.tsx -> src/components/ResultGrid.tsx -> src/components/ResultCells.tsx`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/mssql.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/result.rs -> src-tauri/vendor/tiberius/src/tds/stream/command.rs -> src-tauri/vendor/tiberius/src/result.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/config.rs -> src-tauri/vendor/tiberius/src/client/config/ado_net.rs -> src-tauri/vendor/tiberius/src/client/config.rs`

## Communities (317 total, 115 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.08
Nodes (23): canonical(), client_options(), code_name(), coll_text(), collections(), CollInfo, connect(), console_against_a_server() (+15 more)

### Community 3 - "QueryPane.tsx"
Cohesion: 0.06
Nodes (87): lucide-react, react, ConnWork(), CollectionPane(), DiagramPicker(), Box(), DocResults(), Err (+79 more)

### Community 4 - "column_data.rs"
Cohesion: 0.04
Nodes (108): Encoding, bigchar_encode_missing_collation_errors(), bigchar_too_long_errors(), bigchar_unrepresentable_character_errors(), binary_too_long_errors(), binary_with_varlen_bigbinary(), binary_with_varlen_bigvarbin(), bit_with_fixedlen_bit() (+100 more)

### Community 5 - "token_alt_row.rs"
Cohesion: 0.11
Nodes (15): AltMetaDataColumn, decode_alt_meta_data_single_sum_column(), TokenAltMetaData, TokenAltMetaData<'static>, decode_alt_row_reads_values(), int_alt_meta(), TokenAltRow, TokenAltRow<'static> (+7 more)

### Community 6 - "from_sql.rs"
Cohesion: 0.10
Nodes (10): binary_owned_and_borrowed_slice(), binary_wrong_variant_errors(), FromSqlOwned, String, string_owned_and_borrowed_str(), string_wrong_variant_errors(), Vec<u8>, xml_data_owned_and_borrowed() (+2 more)

### Community 7 - "Numeric"
Cohesion: 0.13
Nodes (17): DateTime2, datetime2_with_varlen_datetimen(), decode_udt_type_info(), decode_varlen_sized_precision_unsupported_errors(), encode_with_ti(), none_datetime2_with_varlen_datetimen(), none_numeric_with_varlen_money(), numeric_rescale_up_large_value_overflow_errors() (+9 more)

### Community 8 - "Connection<S>"
Cohesion: 0.09
Nodes (12): emit(), bulk_send_rejects_poisoned_connection(), bulk_write_clears_poison_on_success(), bulk_write_failure_leaves_connection_poisoned(), cancel_request_rejects_poisoned_connection(), Connection, connection_over(), Connection<S> (+4 more)

### Community 9 - "ColumnData"
Cohesion: 0.04
Nodes (38): &'a str, &'a [u8], &'a XmlData, FromSql, a_generated_list_matches_the_number_of_bound_parameters(), binding_an_empty_iterator_binds_nothing(), binding_an_iterator_counts_every_item(), placeholders_have_no_trailing_separator() (+30 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (40): outputs, runs-on, steps, GITHUB_TOKEN, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, jobs, create-release (+32 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.08
Nodes (33): query(), classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W (+25 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 14 - "ConsoleHistory.tsx"
Cohesion: 0.10
Nodes (20): ConsoleHistory(), EntryCard(), Fold(), Hist, keep(), kept(), lineSegs(), markErr() (+12 more)

### Community 15 - "connImport.ts"
Cohesion: 0.06
Nodes (43): addGroup(), buildGroup(), Built, DB_WORDS, dbUrl(), dec(), engineOf(), Entry (+35 more)

### Community 16 - "connect"
Cohesion: 0.17
Nodes (12): against_a_server(), client(), connect(), db_of(), err_text(), heartbeat(), open_one(), reads_the_database_number() (+4 more)

### Community 17 - "guard/mssql.rs"
Cohesion: 0.10
Nodes (23): EXEC, keywords(), locator(), Batch, calls_procedure(), classify(), go_batches(), kinds() (+15 more)

### Community 18 - "pages.yml"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 19 - "sql_variant.rs"
Cohesion: 0.13
Nodes (40): check_data_len(), check_prop_bytes(), decode(), decode_bigint(), decode_bigvarchar_wrong_prop_bytes_errors(), decode_binary(), decode_binary_wrong_prop_bytes_errors(), decode_bit() (+32 more)

### Community 20 - "ypacapy"
Cohesion: 0.25
Nodes (8): <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Install, <img src="docs/assets/icons/folder-tree.svg" width="24" height="24" align="top" alt="" /> Engines, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> Write guard, <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> On every connection, ypacapy

### Community 21 - "cache.yml"
Cohesion: 0.08
Nodes (24): jobs, macos, runs-on, steps, strategy, target, name, on (+16 more)

### Community 22 - "QueryPane.tsx"
Cohesion: 0.03
Nodes (116): @tauri-apps/plugin-dialog, CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON (+108 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.08
Nodes (24): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+16 more)

### Community 24 - "token_col_metadata.rs"
Cohesion: 0.05
Nodes (37): BaseMetaDataColumn, column(), decode_all_ones_column_count_yields_empty(), display_escapes_closing_bracket_in_column_name(), display_formats_fixed_len_money_and_datetime_types(), display_formats_more_types(), display_formats_tds73_date_time_types(), display_formats_udt_and_decimaln() (+29 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "tds/time.rs"
Cohesion: 0.08
Nodes (19): Date, date_accessor_and_new(), date_new_panics_on_overflow(), date_round_trip(), DateTime, DateTime2, datetime2_round_trip_and_accessors(), datetime_accessors() (+11 more)

### Community 27 - "erd.rs"
Cohesion: 0.11
Nodes (36): add_uniques(), among(), diagram(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of() (+28 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.13
Nodes (16): check_passphrase(), clear_passphrase(), delete(), derive(), get(), get_string(), has_passphrase(), hex() (+8 more)

### Community 30 - "pools.rs"
Cohesion: 0.07
Nodes (28): apply(), first(), host_of(), Affected, mysql_default(), table_catalog(), Cells, connect() (+20 more)

### Community 31 - "themes.ts"
Cohesion: 0.16
Nodes (21): CONN_HEX_BY_ID, alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME, FAMILIES, findScheme() (+13 more)

### Community 32 - "bulk_load.rs"
Cohesion: 0.15
Nodes (4): BulkLoadRequest<'a, S>, money_columns(), NullIo, send_rolls_back_partial_row_on_encode_error()

### Community 33 - "store.rs"
Cohesion: 0.21
Nodes (13): new_id(), clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace() (+5 more)

### Community 34 - "Home.tsx"
Cohesion: 0.04
Nodes (73): react-dom, App(), AppStrip(), SIDEBAR_DEFAULT, stack(), TABLE_PANES, useTheme(), useTypeTokens() (+65 more)

### Community 35 - "save"
Cohesion: 0.10
Nodes (15): apply_edits(), exec(), Applied, Done, Failed, Miss, TimedOut, apply_edits() (+7 more)

### Community 36 - "Console"
Cohesion: 0.12
Nodes (4): Console, .KINDS, open_info(), Reply

### Community 37 - "classify_one"
Cohesion: 0.16
Nodes (18): classify(), classify_one(), classify_stmt(), classify_tokens(), crdb_kind(), dialect(), duckdb_statements(), kinds() (+10 more)

### Community 38 - "Engine"
Cohesion: 0.08
Nodes (20): Engine, Cassandra, Clickhouse, Cockroach, Duckdb, Elasticsearch, Mariadb, Mongo (+12 more)

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.16
Nodes (28): clean_group(), conn(), ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection(), duplicate_connection(), find() (+20 more)

### Community 41 - "guard/clickhouse.rs"
Cohesion: 0.16
Nodes (17): Classified, classify(), clickhouse_statements_by_kind(), has_words(), lead(), limit_by_words(), names(), own_kinds() (+9 more)

### Community 42 - "SettingsModal.tsx"
Cohesion: 0.05
Nodes (74): @tauri-apps/api, andList(), CASS_CONSISTENCY, CONN_TABS, ConnectForm(), ConnectModal(), ConnectProps, ConnTab (+66 more)

### Community 43 - "mongo_shell.rs"
Cohesion: 0.09
Nodes (20): Call, Command, command_kind(), date(), errors_point_at_the_place(), guard_kinds(), int(), kind() (+12 more)

### Community 44 - "package.json"
Cohesion: 0.06
Nodes (37): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+29 more)

### Community 47 - "connection.rs"
Cohesion: 0.06
Nodes (15): command_timeout_does_not_bound_the_connect_handshake(), connect_honors_handshake_timeout_without_tls(), connect_times_out_when_server_stalls_after_tcp(), connect_without_handshake_timeout_does_not_time_out(), final_prelogin_packet(), frame_sensitive_login(), framed_login_has_no_slack_bytes(), future_completing_before_bound_propagates_its_err() (+7 more)

### Community 48 - "QOpen"
Cohesion: 0.10
Nodes (7): connect(), parse_errors_give_qdrant_examples(), QOpen, .ENGINES, .KINDS, .PING, server_line()

### Community 51 - "db/cassandra.rs"
Cohesion: 0.12
Nodes (10): cl_name(), connect(), consistency_of(), DbState, heartbeat(), KEPT_PAGES, profile(), template() (+2 more)

### Community 52 - "cassandra/tests.rs"
Cohesion: 0.13
Nodes (10): is_system(), run(), run_error(), use_of(), with_allow_filtering(), cass_conn(), cassandra_runs(), errors_read_as_cqlsh_prints_them() (+2 more)

### Community 53 - "sql_read_bytes.rs"
Cohesion: 0.05
Nodes (22): bulk_read_appends_to_existing_buffer(), bulk_read_matches_source_across_packet_boundaries(), bulk_read_over_large_len_reserves_at_most_one_window(), bulk_read_truncated_value_is_unexpected_eof(), bulk_read_windows_when_len_exceeds_cap(), bulk_read_zero_len_is_noop(), BytesMut, BytesMutReader (+14 more)

### Community 55 - "run"
Cohesion: 0.16
Nodes (18): cockroach_runs(), crdb(), conn(), docs_set(), FindRequest, Got, Cancelled, Done (+10 more)

### Community 56 - "header.rs"
Cohesion: 0.07
Nodes (37): assert_same(), attention_packet_encodes_with_length_of_header(), attention_packet_header_encodes_to_eight_bytes(), attention_packet_header_fields(), batch_constructor(), batch_header_type_and_status(), bulk_load_constructor(), bulk_load_header_type_and_status() (+29 more)

### Community 57 - "Error"
Cohesion: 0.08
Nodes (15): code_and_is_deadlock(), Error, BulkInput, Conversion, Gssapi, Io, ParseInt, Protocol (+7 more)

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
Cohesion: 0.09
Nodes (16): answers(), host_names(), NoCheck, nodes_of(), Reach, reach_node(), REACH_WAIT, reachable() (+8 more)

### Community 63 - "qdrant.rs"
Cohesion: 0.11
Nodes (43): coll_path(), dim_of(), errors_and_titles(), info_of(), Mode, Browse, Similar, Vector (+35 more)

### Community 64 - "duckdb/run.rs"
Cohesion: 0.09
Nodes (23): Answer, Count, Done, Rows, bare(), DkErr, missing_extension(), one() (+15 more)

### Community 65 - "crdb.rs"
Cohesion: 0.06
Nodes (23): RETRY, retry(), SESSION_ID, TABLES, infos(), Note, NoteKind, Err (+15 more)

### Community 66 - "es_req.rs"
Cohesion: 0.13
Nodes (24): bulk_bodies_are_one_object_per_line(), comment(), EXAMPLE_FIRST, EXAMPLE_REQUEST, is_final(), Kind, kind(), Read (+16 more)

### Community 67 - "paths.rs"
Cohesion: 0.24
Nodes (5): APP_DIR, base64(), config_path(), decode_base64(), write_binary_file()

### Community 68 - "smol.rs"
Cohesion: 0.09
Nodes (11): get_port_from_sql_browser_reply(), connect_addr(), TcpStream, SqlBrowser, SSRP_CLIENT_UNICAST, SSRP_REPLY_BUF_LEN, SSRP_TIMEOUT_MS, connect_addr() (+3 more)

### Community 69 - "elastic.sh"
Cohesion: 0.83
Nodes (3): bulk(), es(), elastic.sh script

### Community 70 - "[Unreleased]"
Cohesion: 0.50
Nodes (4): Added, Changed, Fixed, [Unreleased]

### Community 71 - "super"
Cohesion: 0.04
Nodes (51): IntoSqlReadBytes, BatchRequest, decode(), decode_invalid_length_errors(), decode_nonzero_byte_is_true(), decode_zero_byte_is_false(), decode(), decode_date_round_trip() (+43 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.06
Nodes (65): blobBase64(), CODE, CodeDialog(), fileName(), ImageDialog(), palette(), useEscape(), BoxItem (+57 more)

### Community 73 - "mongo_shell.rs"
Cohesion: 0.20
Nodes (17): describe(), err(), Lexer<'a>, number(), parse_command(), parse_doc(), parse_value(), Parser<'a> (+9 more)

### Community 74 - "row.rs"
Cohesion: 0.14
Nodes (31): builder_binary_round_trip(), builder_bool_round_trip(), builder_by_index_and_by_name_agree(), builder_column_metadata_preserved(), builder_datetime_variants_round_trip_raw_cells(), builder_duplicate_column_names_resolve_to_first_by_name(), builder_empty_column_name_and_raw_prefix_only_lookup(), builder_empty_row_has_no_cells_or_columns() (+23 more)

### Community 75 - "QueryStream"
Cohesion: 0.11
Nodes (28): collect(), collect_propagates_errors(), collect_results(), columns(), leading_row_is_not_discarded(), meta(), metadata_without_rows_yields_one_empty_result_set(), multiple_empty_result_sets_are_preserved() (+20 more)

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "numeric.rs"
Cohesion: 0.07
Nodes (16): calculates_precision_correctly(), decode_accepts_magnitude_at_i128_max_but_rejects_beyond(), decode_d128_keeps_high_and_low_words(), decode_rejects_invalid_sign_and_length(), decode_rejects_len17_magnitude_over_i128_max(), decode_zero_length_is_none(), display_and_debug(), encode_byte_layout_matches_length_bucket() (+8 more)

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 79 - "native_tls_stream.rs"
Cohesion: 0.06
Nodes (54): ClientCertificate, ClientCertSource, CertAndKey, Pkcs12, ExtraCa, Bundle, File, bom_prefixed_pem_still_parses() (+46 more)

### Community 80 - "DocCards.tsx"
Cohesion: 0.05
Nodes (85): CardExtra, DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit (+77 more)

### Community 81 - "jdbc.rs"
Cohesion: 0.05
Nodes (6): JdbcConfig, server_parsing_no_browser(), server_parsing_no_jdbc_no_browser(), server_parsing_with_browser(), server_parsing_with_browser_and_port(), ServerDefinition

### Community 86 - "db/duckdb.rs"
Cohesion: 0.11
Nodes (25): contents(), Db, DbState, DkOpen, file_of(), FILES, index_columns(), is_sqlite() (+17 more)

### Community 88 - "TabsBar.tsx"
Cohesion: 0.11
Nodes (12): GroupSelect(), LEVEL_ICON, LevelItems(), LevelSelect(), BulkClose, GuardPicker(), TAB_ICONS, TabIcon() (+4 more)

### Community 89 - "pre_login.rs"
Cohesion: 0.10
Nodes (29): ActivityId, decode_accepts_zero_length_threadid(), decode_reads_nonce_option(), decode_rejects_invalid_encryption_value(), decode_rejects_invalid_threadid_length(), decode_rejects_unsupported_token(), negotiated_encryption_off_and_strict(), negotiated_encryption_rejects_declined_level() (+21 more)

### Community 90 - "RestClient"
Cohesion: 0.09
Nodes (11): client(), Http, RestClient, .ENGINES, .PING, Sign, Basic, Header (+3 more)

### Community 91 - "login.rs"
Cohesion: 0.12
Nodes (12): FedAuthExt, LoginMessage, LoginTypeFlag, ReadOnlyIntent, UseOLEDB, UseTSQL, OptionFlag3, BinaryXML (+4 more)

### Community 92 - "GuardState"
Cohesion: 0.06
Nodes (32): Ctx, Running, Approval, Confirm, Passphrase, TouchId, approve_default_lowering(), approve_lowering() (+24 more)

### Community 93 - "tls.rs"
Cohesion: 0.15
Nodes (8): CapturingStream, MaybeTlsStream<S>, MockStream, non_prelogin_packet_type_is_rejected(), poll_header(), poll_write_then_flush_frames_a_prelogin_packet(), prelogin_length_shorter_than_header_is_rejected(), TlsPreloginWrapper<S>

### Community 94 - "Log"
Cohesion: 0.20
Nodes (6): Log, ok(), ping(), ping_answers(), stopped(), unpark()

### Community 95 - "Poll"
Cohesion: 0.09
Nodes (7): AnswerPreloginThenSilent, FailingIo, NullIo, SilentServer, TDS_ALPN_PROTOCOL_NAME, FeatureLevel, Context

### Community 96 - "pools/catalog.rs"
Cohesion: 0.23
Nodes (5): PG_ROUTINES, schema_objects(), sqlx_schema_objects(), sqlx_table_columns(), sqlx_table_info()

### Community 97 - "to_sql.rs"
Cohesion: 0.10
Nodes (4): decode(), decode_null_when_length_zero(), decode_reorders_guid_byte_groups(), invalid_guid_length_is_protocol_error()

### Community 98 - "mssql/run.rs"
Cohesion: 0.10
Nodes (17): is_lost(), msg_head(), Batches, columns_of(), connect_failed(), Gathered, NO_ORDER, NoNextPage (+9 more)

### Community 99 - "MetaDataColumn"
Cohesion: 0.14
Nodes (3): MetaDataColumn, BytesMutWithDataColumns, BytesMutWithDataColumns<'a>

### Community 101 - "tiberius/src/lib.rs"
Cohesion: 0.17
Nodes (13): SortOrder, Ascending, Descending, components_are_combined_with_or_not_xor(), encode_driver_version(), get_driver_version(), get_driver_version_encodes_the_crate_version(), non_numeric_components_contribute_zero() (+5 more)

### Community 102 - "sqlx_run"
Cohesion: 0.18
Nodes (11): capitalise(), cancel_sql(), Exec, Cancelled, Done, execute(), pg_position(), run_error() (+3 more)

### Community 103 - "cassandra/run.rs"
Cohesion: 0.19
Nodes (9): COpen, open_in(), applied_note(), Gathered, logged_batch_note(), page(), read_page(), run_on() (+1 more)

### Community 105 - "elastic.rs"
Cohesion: 0.11
Nodes (31): buckets(), cat_table(), cat_u64(), cloud_ids_point_at_the_cluster(), cloud_url(), elastic_live(), errors_read_like_dev_tools(), es_count() (+23 more)

### Community 106 - "schema.rs"
Cohesion: 0.11
Nodes (17): affected_line(), catalog(), cell(), default_sql(), hex_upper(), is_pk(), list_of(), OBJ (+9 more)

### Community 107 - "token_tab_name.rs"
Cohesion: 0.20
Nodes (9): decode_reads_length_prefixed_payload(), parse_empty_payload(), parse_multiple_tables(), parse_non_ascii_name_reads_both_bytes_of_each_unit(), parse_single_multipart_table(), parse_zero_length_part_at_buffer_end(), TableName, TokenTabName (+1 more)

### Community 108 - "ColumnType"
Cohesion: 0.05
Nodes (36): column_type_from_xml_and_udt_type_info(), ColumnType, BigBinary, BigChar, BigVarBin, BigVarChar, Bitn, Daten (+28 more)

### Community 109 - "context.rs"
Cohesion: 0.15
Nodes (10): TokenColMetaData, command_timeout_defaults_to_none_and_roundtrips(), lossy_utf16_defaults_to_false_and_roundtrips(), new_has_expected_defaults(), next_packet_id_increments_and_wraps(), set_and_get_last_meta(), set_and_get_packet_size(), set_and_get_transaction_descriptor() (+2 more)

### Community 110 - "values.rs"
Cohesion: 0.19
Nodes (13): big_numbers_keep_every_digit(), times_read_as_cqlsh_writes_them(), big_int(), cell(), date(), decimal(), duration(), json() (+5 more)

### Community 112 - "rustls_tls_stream.rs"
Cohesion: 0.07
Nodes (47): RootSource, Native, WebpkiRoots, TrustConfig, build_trust_store(), build_trust_store_accepts_multi_cert_ca_file(), build_trust_store_accumulates_multiple_extra_cas(), build_trust_store_augments_system_roots_with_custom_ca() (+39 more)

### Community 113 - "run_log.rs"
Cohesion: 0.15
Nodes (14): Collected, End, Cancelled, Done, Failed, entries(), Finished, one_entry_per_statement() (+6 more)

### Community 114 - "Packet"
Cohesion: 0.32
Nodes (6): decode_splits_header_and_remaining_payload(), encode_patches_total_length_into_header(), extend_by_value_and_by_ref_append_to_payload(), into_parts_returns_header_and_payload(), is_last_reflects_end_of_message_status(), Packet

### Community 115 - "TypeInfo"
Cohesion: 0.11
Nodes (26): date_typeinfo_round_trips_without_scale_byte(), decode_accepts_precision_38_and_scale_below_precision(), decode_accepts_scale_equal_to_precision(), decode_intn_reads_one_byte_length(), decode_rejects_invalid_type_byte(), decode_rejects_out_of_range_precision_scale(), decode_rejects_scale_greater_than_precision(), decode_timen_reads_one_byte_scale() (+18 more)

### Community 116 - "money.rs"
Cohesion: 0.12
Nodes (32): decode(), decode_bytes(), decode_bytes_invalid_length_panics(), decode_bytes_scaled(), decode_invalid_length_errors(), decode_money_arm(), decode_smallmoney_arm(), encode() (+24 more)

### Community 117 - ".into_sql"
Cohesion: 0.17
Nodes (8): bind_table_uses_the_rows_db_type(), bind_table_with_dbtype_uses_the_explicit_db_type(), C, Command<'a>, Scalar, Table, SqlTableDataRow<'a>, TableValue

### Community 118 - "guard/duckdb.rs"
Cohesion: 0.18
Nodes (9): COPY_TO, CREATE, copies_out(), own_kind(), scan(), INSERT, INSTALL, LOAD (+1 more)

### Community 119 - "tiberius/src/lib.rs"
Cohesion: 0.11
Nodes (13): basic_container_operations(), decode_nbc_before_colmetadata_is_protocol_error(), decode_nbc_uses_bitmap_for_nulls(), decode_reads_columns_from_cached_meta(), encode_matching_columns_round_trip(), into_iter_yields_owned_values(), partial_row_can_be_rolled_back_on_encode_error(), row_before_colmetadata_is_protocol_error() (+5 more)

### Community 120 - "Encode"
Cohesion: 0.12
Nodes (10): decode(), decode_null_xml(), decode_present_xml(), encode_writes_plp_header_and_backpatches_length(), xml_data_with_schema(), xml_data_without_schema(), xml_schema_accessors(), xml_schema_eq_and_clone() (+2 more)

### Community 122 - "decode_wire"
Cohesion: 0.27
Nodes (16): bigvarchar_keeps_codepage_decoding_even_when_lossy(), decode_wire(), decoded_string(), nchar_rejects_lone_surrogates_by_default(), nchar_replaces_lone_surrogates_when_lossy(), ntext_rejects_lone_surrogates_by_default(), ntext_replaces_lone_surrogates_when_lossy(), ntext_wire() (+8 more)

### Community 123 - "Collation"
Cohesion: 0.16
Nodes (15): accessors_split_info_and_sort_id(), Collation, derives_eq_and_copy(), display_falls_back_to_none_on_unknown(), display_uses_encoding_name(), encoding_from_lcid_when_sort_id_zero(), encoding_from_sort_id_when_present(), encoding_unknown_lcid_errors() (+7 more)

### Community 124 - "chrono.rs"
Cohesion: 0.09
Nodes (11): from_days(), from_days_out_of_range_errors(), from_mins(), from_mins_converts(), from_sec_fragments(), from_sec_fragments_converts(), to_days(), to_sec_fragments() (+3 more)

### Community 125 - "time/time.rs"
Cohesion: 0.11
Nodes (20): date_from_sql_and_back(), datetime_before_1900_decodes(), from_days(), from_days_handles_negative_offsets(), from_days_out_of_range_errors(), from_sec_fragments(), from_sec_fragments_converts(), from_secs() (+12 more)

### Community 126 - "AboutModal.tsx"
Cohesion: 0.10
Nodes (34): @tauri-apps/plugin-opener, DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K() (+26 more)

### Community 127 - "AuthMethod"
Cohesion: 0.11
Nodes (12): aad_token_exposes_the_right_value(), AuthMethod, AADToken, Integrated, None, SqlServer, Windows, secret_from_string() (+4 more)

### Community 128 - "src-tauri/src/lib.rs"
Cohesion: 0.09
Nodes (14): Beat, heartbeat(), beat_pool!, sqlx_heartbeat(), start_heartbeat(), ABOUT, build(), CHECK_UPDATES (+6 more)

### Community 129 - "text.rs"
Cohesion: 0.27
Nodes (11): decode(), decode_ntext_lossy_replaces_lone_surrogate(), decode_ntext_lossy_still_rejects_odd_length(), decode_ntext_reads_utf16_payload(), decode_ntext_rejects_odd_byte_length(), decode_ntext_strict_rejects_lone_surrogate(), decode_null_when_ptr_len_zero(), decode_text_lossy_replaces_invalid_code_page_bytes() (+3 more)

### Community 130 - "TokenDone"
Cohesion: 0.10
Nodes (16): decode_final_done(), decode_reads_four_byte_rowcount_on_pre_2005_versions(), decode_single_row_display(), decode_tolerates_reserved_status_bits(), decode_with_count_and_rows(), DoneStatus, Attention, Count (+8 more)

### Community 131 - "PageErr"
Cohesion: 0.23
Nodes (9): open_of(), PageErr, Box, Lost, NeedsIndex, Rejected, Server, segment() (+1 more)

### Community 132 - "Row"
Cohesion: 0.09
Nodes (12): Column, column_new_and_accessors(), get_column_data_missing_cell_errors(), make_row(), QueryIdx, raw_identifier_column_name_matches(), Row, row_accessors() (+4 more)

### Community 133 - "token_error.rs"
Cohesion: 0.11
Nodes (16): accessors(), decode_consumes_exactly_length_and_does_not_desync(), decode_error_info_body(), decode_ignores_trailing_bytes_within_declared_length(), decode_reads_all_fields_with_four_byte_line_number(), decode_reads_full_four_byte_line_number_on_tds72_plus(), display_contains_all_fields(), ErrorInfoBody (+8 more)

### Community 134 - "exec"
Cohesion: 0.26
Nodes (9): Args, collect(), exec(), exec_db(), explain(), is_true(), modifications(), Out (+1 more)

### Community 135 - "rpc_request.rs"
Cohesion: 0.11
Nodes (24): Result, Encode, encodes_max_length_param_name(), encodes_named_proc_header(), encodes_param_name_and_by_ref_flag(), named_and_by_id_differ_only_in_proc_slot(), rejects_over_long_param_name(), rejects_over_long_proc_name() (+16 more)

### Community 136 - "TokenRow"
Cohesion: 0.11
Nodes (15): A, (A, B), (A, B, C), (A, B, C, D), (A, B, C, D, E), (A, B, C, D, E, F), (A, B, C, D, E, F, G), (A, B, C, D, E, F, G, H) (+7 more)

### Community 137 - ".finish"
Cohesion: 0.12
Nodes (10): plan_limit(), adds_limit(), as_written(), Finish, Gathered, Gathered<X>, limited(), Ran (+2 more)

### Community 138 - "redis_key_in"
Cohesion: 0.21
Nodes (14): DbState, KeyInfo, KeyPage, KeyRequest, lost(), open_info(), redis_key(), redis_key_in() (+6 more)

### Community 140 - "duckdb/values.rs"
Cohesion: 0.14
Nodes (4): options(), rows_into(), type_name(), utc()

### Community 141 - "transaction_manager.rs"
Cohesion: 0.09
Nodes (29): ALL_HEADERS_LEN_TX, AllHeaderTy, QueryDescriptor, TraceActivity, TransactionDescriptor, encode_all_headers_tx(), encode_all_headers_tx_is_byte_exact(), encode_b_varchar() (+21 more)

### Community 142 - "codec/token.rs"
Cohesion: 0.09
Nodes (21): FEA_EXT_FEDAUTH, FEA_EXT_TERMINATOR, MAX_TOKEN_BODY, decode_rejects_invalid_data_length(), decode_rejects_unsupported_feature(), decodes_fedauth_with_nonce(), decodes_fedauth_without_nonce(), empty_feature_list() (+13 more)

### Community 143 - "EOpen"
Cohesion: 0.09
Nodes (6): base_url(), connect(), EOpen, .ENGINES, .KINDS, .PING

### Community 144 - "EngineIcon.tsx"
Cohesion: 0.25
Nodes (18): Cassandra(), Clickhouse(), Cockroach(), Duckdb(), Elasticsearch(), fill(), GLYPHS, ld() (+10 more)

### Community 145 - "guard/tests.rs"
Cohesion: 0.19
Nodes (13): big_limits_warn_above_100(), cockroach_statements(), fallback_tokenizer(), kinds(), reads_never_ask(), strings_and_comments_do_not_count(), update_without_where_warns(), warned() (+5 more)

### Community 147 - "ConfigString"
Cohesion: 0.12
Nodes (10): config_builder_constructs_config(), config_builder_roundtrips_via_from(), config_direct_setters_populate_fields(), config_from_builder_carries_builder_settings(), ConfigString, get_hostname_in_certificate_falls_back_to_host(), check_tls_backend_available(), no_encryption_without_tls_backend_is_ok() (+2 more)

### Community 148 - "run"
Cohesion: 0.16
Nodes (8): err_text(), lost(), Refused, run(), Step, Cancelled, Done, Failed

### Community 149 - "token_env_change.rs"
Cohesion: 0.19
Nodes (14): decode_begin_transaction_reads_descriptor(), decode_begin_transaction_wrong_length_errors(), decode_commit_rollback_defect_transaction(), decode_database_roundtrip(), decode_invalid_type_byte_errors(), decode_packet_size_parses_numbers(), decode_routing_reads_host_and_port(), decode_rtls_yields_change_mirror() (+6 more)

### Community 150 - "stream/command.rs"
Cohesion: 0.12
Nodes (12): command_stream(), CommandItem, Metadata, ReturnStatus, ReturnValue, Row, RowsAffected, CommandStream (+4 more)

### Community 151 - "token_fed_auth_info.rs"
Cohesion: 0.15
Nodes (15): decode_accepts_token_length_at_maximum(), decode_consumes_exactly_token_length(), decode_reads_length_prefix_and_parses_body(), decode_rejects_body_shorter_than_token_length(), decode_rejects_oversized_token_length(), FED_AUTH_INFO_ID_SPN, FED_AUTH_INFO_ID_STSURL, ignores_unknown_info_id() (+7 more)

### Community 152 - "stream/token.rs"
Cohesion: 0.15
Nodes (29): bounds_each_round_trip_not_total_enumeration(), command_timeout_fires_when_server_stalls_mid_stream(), conn_over(), deadline_resets_after_delivery_then_a_later_stall_trips(), done_token(), env_change_packet_size_above_32767_is_protocol_error(), env_change_packet_size_below_512_is_protocol_error(), env_change_packet_size_in_range_is_applied() (+21 more)

### Community 153 - "ado_parser.rs"
Cohesion: 0.19
Nodes (18): ascii_control_bytes_are_not_treated_as_trim_whitespace(), brace_cannot_contain_close_brace(), braces_hold_structural_characters(), double_equals_in_key_is_a_literal_equals(), doubled_quote_embeds_the_quote(), duplicate_keys_last_wins(), empty_pairs_are_ignored(), empty_quoted_value() (+10 more)

### Community 154 - "token_login_ack.rs"
Cohesion: 0.18
Nodes (9): ack_body(), decodes_valid_ack(), invalid_tds_version_errors(), negotiated_version_is_recorded_in_context(), put_b_varchar(), read_b_varchar(), TokenLoginAck, trailing_bytes_within_declared_length_are_ignored() (+1 more)

### Community 155 - "config.rs"
Cohesion: 0.07
Nodes (53): ado_integrated_security_sspi_with_credentials_uses_windows_ntlm(), ado_integrated_security_sspi_with_partial_credentials_uses_windows(), client_cert_source_debug_formats_cert_and_key(), client_certificate_debug_redacts_pkcs12_password(), client_certificate_pkcs12_sets_bundle_source(), client_certificate_sets_cert_and_key_source(), command_timeout_defaults_to_thirty_seconds(), command_timeout_setter_roundtrips() (+45 more)

### Community 156 - "token_col_info.rs"
Cohesion: 0.14
Nodes (11): ColInfo, decode_col_info_advances_consumed_by_name_bytes(), decode_col_info_with_and_without_names(), decode_rejects_colname_overrunning_length(), decode_rejects_invalid_utf16_colname(), decode_rejects_truncated_entry_header(), STATUS_DIFFERENT_NAME, STATUS_EXPRESSION (+3 more)

### Community 157 - "client.rs"
Cohesion: 0.11
Nodes (31): ColumnOrderHint, SqlBulkCopyOptions, accepts_normal_column_identifiers(), accepts_normal_identifiers(), accepts_star_and_bracketed_statement_breakers(), base_with_flags(), build_insert_bulk_sql(), build_sql_all_flags() (+23 more)

### Community 158 - "guard/cassandra.rs"
Cohesion: 0.18
Nodes (19): ALTER, a_batch_is_one_statement_read_inside(), after_batch_head(), batched(), batches(), classify(), cql_statements_by_kind(), ends_batch() (+11 more)

### Community 159 - "migrate.rs"
Cohesion: 0.43
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 160 - "col"
Cohesion: 0.13
Nodes (27): arg_text(), b(), c(), cell(), col(), console_history_masks_passwords(), entries(), escaped() (+19 more)

### Community 161 - "type_info_tvp.rs"
Cohesion: 0.22
Nodes (13): encode_accepts_max_length_type_name(), encode_rejects_over_long_type_name(), encodes_metadata_and_row_data(), encodes_tvp_header_and_null_metadata(), fixed_to_var_len(), rewrites_all_fixed_len_variants(), rewrites_fixed_len_to_nullable_var_len(), splits_schema_qualified_type_name() (+5 more)

### Community 163 - "token_session_state.rs"
Cohesion: 0.19
Nodes (8): decode_accepts_minimum_and_larger_lengths(), decode_length_boundary_against_max_token_body(), parse_long_state_length(), parse_rejects_oversized_state_len(), parse_rejects_state_len_exceeding_remaining(), parse_two_state_values(), SessionStateValue, TokenSessionState

### Community 164 - "login.rs"
Cohesion: 0.31
Nodes (10): debug_redacts_fed_auth_token(), encode_round_trips_integrated_security_bytes(), FED_AUTH_LIBRARYSECURITYTOKEN, fed_auth_token_encode_path_produces_correct_output(), fed_auth_without_nonce_round_trips(), integrated_security_setter_toggles_flag(), login_message_with_fed_auth_round_trip(), password_setter_stores_exposable_secret() (+2 more)

### Community 167 - "decode.rs"
Cohesion: 0.26
Nodes (9): decode_complete_packet_returns_some(), decode_eof_errors_on_trailing_partial_bytes(), decode_eof_returns_some_for_complete_packet(), decode_incomplete_body_returns_none(), decode_minimal_packet_exactly_header_bytes(), decode_partial_header_returns_none(), decode_rejects_length_below_header(), full_packet_bytes() (+1 more)

### Community 168 - "CErr"
Cohesion: 0.23
Nodes (8): CErr, Db, Lost, Other, code_of(), connect_err(), says(), local()

### Community 169 - ".password"
Cohesion: 0.27
Nodes (7): debug_redacts_login_password(), encode_to_boxed_slice_returns_exact_len_that_round_trips(), encoded_len_matches_actual_output_length(), large_fed_auth_token_does_not_reallocate(), large_fields_do_not_reallocate_encode_buffer(), login_message_round_trip(), LoginMessage<'a>

### Community 170 - "token_info.rs"
Cohesion: 0.44
Nodes (5): decode_reads_full_four_byte_line_number_on_tds72_plus(), decodes_all_fields(), put_b_varchar(), put_us_varchar(), TokenInfo

### Community 171 - "ColumnFlag"
Cohesion: 0.15
Nodes (13): ColumnFlag, CaseSensitive, Computed, Encrypted, FixedLenClrType, Hidden, Identity, Key (+5 more)

### Community 172 - "db.rs"
Cohesion: 0.04
Nodes (45): BEAT_WAIT, beating(), build_info(), cancel_query(), check_schema(), close_connection(), col(), ColMeta (+37 more)

### Community 173 - "TokenEnvChange"
Cohesion: 0.14
Nodes (12): EnvChangeTy, TokenEnvChange, BeginTransaction, ChangeMirror, CommitTransaction, Database, DefectTransaction, Ignored (+4 more)

### Community 174 - "console.rs"
Cohesion: 0.20
Nodes (14): a_dropped_call_waits_for_stopped(), again(), APP, Entry, in_flight(), init(), log(), nothing_is_sent_without_an_app() (+6 more)

### Community 175 - "codec.rs"
Cohesion: 0.29
Nodes (3): collect_from(), HEADER_BYTES, PacketCodec

### Community 177 - "Tiberius"
Cohesion: 0.18
Nodes (10): Encryption (TLS/SSL), Feature flags, Goals, Integrated Authentication (TrustedConnection) on \*nix, Non-goals, Redirects, Security, Supported protocols (+2 more)

### Community 178 - "RpcProcId"
Cohesion: 0.17
Nodes (13): RpcProcId, CursorClose, CursorFetch, CursorOpen, Execute, ExecuteSQL, Prepare, PrepExec (+5 more)

### Community 179 - "fonts.rs"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 180 - "types.ts"
Cohesion: 0.03
Nodes (137): KeyFolder, api, QdPointsReq, MONGO_DOCS, ImportCandidate, diagramKey(), ES, FamilySpec (+129 more)

### Community 183 - "qd_req.rs"
Cohesion: 0.23
Nodes (8): is_final(), kind(), KINDS, kinds(), kinds_by_endpoint(), one(), ops_name_the_endpoint_or_the_request(), READ_POINTS

### Community 185 - "src/command.rs"
Cohesion: 0.14
Nodes (13): Command, CommandParam, CommandParamData, SqlTableData, SqlTableData<'a>, SqlTableDataRow, TableValueRow, TestRow (+5 more)

### Community 187 - "connImport.test.ts"
Cohesion: 0.15
Nodes (9): dupeOf(), hostKey(), ImportResult, parseImport(), toConn(), INFISICAL_JSON, INFISICAL_TSV, invariants() (+1 more)

### Community 188 - "Consistency"
Cohesion: 0.33
Nodes (6): Consistency, All, LocalOne, LocalQuorum, One, Quorum

### Community 189 - "Binds"
Cohesion: 0.22
Nodes (9): Binds, AtP, Dollar, Question, binds_trail_as_a_comment(), quoted(), thousands(), with_binds() (+1 more)

### Community 191 - "QueryStream<'a>"
Cohesion: 0.21
Nodes (4): QueryStream<'a>, StreamNote, Info, RowCount

### Community 192 - "macros.rs"
Cohesion: 0.40
Nodes (4): from_sql!, into_sql!, to_sql!, uint_enum!

### Community 193 - "SecurityLevel"
Cohesion: 0.21
Nodes (8): LegacyGuard, Confirm, Run, Verify, SecurityLevel, Low, None, Strict

### Community 194 - "SettingsState"
Cohesion: 0.16
Nodes (9): Conn, ConnFile, config_dir(), write_atomic(), load_settings(), read_file(), save_settings(), SettingsState (+1 more)

### Community 195 - "rest.rs"
Cohesion: 0.12
Nodes (12): cell(), close(), col_type(), heartbeat(), Http<C>, JSON, NDJSON, request_text() (+4 more)

### Community 198 - "db/mssql.rs"
Cohesion: 0.07
Nodes (32): links(), ATTENTION_WAIT, CLIENTS, config(), connect_err(), DbState, dial(), heartbeat() (+24 more)

### Community 205 - "cow"
Cohesion: 0.12
Nodes (16): decode(), decode(), decode_boundary_len_uses_chunked_branch(), decode_oversized_chunk_is_rejected(), bigvarchar_bad_shift_jis(), bigvarchar_ignores_lossy_utf16_flag(), bigvarchar_lossy_keeps_bom_looking_bytes(), bigvarchar_lossy_replaces_invalid_code_page_bytes() (+8 more)

### Community 206 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 207 - "Ask.tsx"
Cohesion: 0.09
Nodes (40): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+32 more)

### Community 208 - "[0.1.4] - 2026-11-30"
Cohesion: 0.50
Nodes (4): [0.1.4] - 2026-11-30, Added, Changed, Fixed

### Community 216 - "Changelog"
Cohesion: 0.22
Nodes (9): [0.0.1] - 2026-11-18, [0.1.0] - 2026-11-19, [0.1.3] - 2026-11-26, Added, Added, Added, Changed, Changed (+1 more)

### Community 220 - "result.rs"
Cohesion: 0.09
Nodes (12): command_result(), command_result_into_iter_yields_each_record_set(), command_result_scalar_accessors(), command_result_to_query_result_indexes_record_sets(), command_result_try_return_value_reads_named_out_param(), CommandResult, execute_result_into_iter_yields_each_count(), execute_result_rows_affected_preserves_order_and_values() (+4 more)

### Community 222 - "TaskManager.tsx"
Cohesion: 0.19
Nodes (17): zustand@^4.5.5, zustand, goTo(), isWrite(), mmss(), note(), RunItem, RunsChip() (+9 more)

### Community 231 - "AdoNetConfig"
Cohesion: 0.22
Nodes (6): AdoNetConfig, AdoNetString, basic_pairs(), parse(), skip_trailing(), whitespace_between_pairs_is_ignored()

### Community 232 - "catalog.rs"
Cohesion: 0.20
Nodes (10): columns_of(), CqlCol, open_info(), primary_key(), query_rows(), schema_objects(), schema_of(), shown() (+2 more)

### Community 233 - "Flag"
Cohesion: 0.22
Nodes (5): Flag, Cancel, Err, Ping, Write

### Community 235 - "read"
Cohesion: 0.42
Nodes (9): closeAt(), entry(), read(), readEnv(), readJson(), readRows(), readYaml(), scalar() (+1 more)

### Community 236 - "OptionFlag2"
Cohesion: 0.22
Nodes (9): OptionFlag2, CacheConnect, InitLangFatal, IntegratedSecurity, OdbcDriver, TransBoundary, UserTypeRemUser, UserTypeServer (+1 more)

### Community 239 - "DbState"
Cohesion: 0.06
Nodes (16): DbState, ALL, Cassandra, Clickhouse, Driver, Duckdb, ELASTIC, Mongo (+8 more)

### Community 240 - "round_trip"
Cohesion: 0.20
Nodes (10): round_trip(), round_trip_binary(), round_trip_bit(), round_trip_datetime(), round_trip_floats(), round_trip_guid(), round_trip_integers(), round_trip_numeric() (+2 more)

### Community 245 - "reorder_bytes"
Cohesion: 0.60
Nodes (3): reorder_bytes(), reorder_bytes_is_its_own_inverse(), reorder_bytes_swaps_the_guid_groups()

### Community 246 - "SearchAuth"
Cohesion: 0.50
Nodes (4): SearchAuth, Basic, Key, None

### Community 247 - ".server"
Cohesion: 0.22
Nodes (8): server_parsing_local(), server_parsing_local_no_tcp(), server_parsing_missing_key(), server_parsing_no_browser(), server_parsing_no_port(), server_parsing_no_tcp(), server_parsing_with_browser(), server_parsing_with_browser_and_port()

### Community 248 - "Who"
Cohesion: 0.29
Nodes (4): Ctx, Who, App, You

### Community 252 - "TlsMode"
Cohesion: 0.50
Nodes (4): TlsMode, Insecure, Off, On

### Community 255 - "OptionFlag1"
Cohesion: 0.22
Nodes (9): OptionFlag1, BcpDumploadOff, BigEndian, CharsetEBDDIC, FloatND5000, FloatVax, InitDbFatal, LangChangeWarn (+1 more)

### Community 261 - "run"
Cohesion: 0.29
Nodes (5): run(), Step, Cancelled, Done, Failed

### Community 263 - "datetimeoffsetn.rs"
Cohesion: 0.46
Nodes (5): decode(), rejects_out_of_range_offset_field(), rejects_underlength_value_instead_of_panicking(), rejects_unrepresentable_offset_conversion_instead_of_panicking(), wire_bytes()

### Community 265 - "encode"
Cohesion: 0.25
Nodes (7): encode(), encode_binary_at_max_payload(), encode_binary_over_max_payload_errors(), encode_string_at_max_payload(), encode_string_over_max_payload_errors(), round_trip_null(), xml_is_rejected()

### Community 266 - "db/clickhouse.rs"
Cohesion: 0.06
Nodes (46): Answer, bare(), cell(), ChErr, Lost, Other, Server, CHOpen (+38 more)

### Community 278 - "Rows"
Cohesion: 0.29
Nodes (4): Rows, AsWritten, Console, Page

### Community 299 - "ColumnEditor.tsx"
Cohesion: 0.10
Nodes (49): ColumnEditor(), LABEL, plural(), highlightJson(), highlightPlain(), alterStatements(), alterText(), alterWarnings() (+41 more)

### Community 304 - "AGENTS.md"
Cohesion: 0.33
Nodes (5): AGENTS.md, Implementation work: parallel agents, never one long agent, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component

### Community 305 - "[0.1.1] - 2026-11-20"
Cohesion: 0.50
Nodes (4): [0.1.1] - 2026-11-20, Added, Changed, Fixed

### Community 306 - "[0.1.2] - 2026-11-25"
Cohesion: 0.50
Nodes (4): [0.1.2] - 2026-11-25, Added, Changed, Fixed

### Community 307 - "SqlBulkCopyOption"
Cohesion: 0.33
Nodes (6): SqlBulkCopyOption, CheckConstraints, FireTriggers, KeepIdentity, KeepNulls, TableLock

### Community 311 - "MaybeTlsStream"
Cohesion: 0.40
Nodes (4): MaybeTlsStream, Raw, Tls, TlsPreloginWrapper

### Community 312 - "mongosh.ts"
Cohesion: 0.60
Nodes (4): esc(), highlightMongo(), mongoStatementAt(), runs()

### Community 313 - "rediscli.ts"
Cohesion: 0.60
Nodes (4): esc(), highlightRedis(), line(), redisCommandAt()

### Community 314 - "decode_numeric"
Cohesion: 0.67
Nodes (3): decode_numeric(), read_bytes(), read_collation()

## Knowledge Gaps
- **255 isolated node(s):** `CheckConstraints`, `FireTriggers`, `KeepIdentity`, `KeepNulls`, `TableLock` (+250 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1683 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **115 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `SqlReadBytes` connect `SqlReadBytes` to `text.rs`, `TokenDone`, `column_data.rs`, `token_alt_row.rs`, `token_error.rs`, `datetimeoffsetn.rs`, `Connection<S>`, `codec/token.rs`, `sql_variant.rs`, `token_env_change.rs`, `token_fed_auth_info.rs`, `token_col_metadata.rs`, `stream/token.rs`, `token_login_ack.rs`, `tds/time.rs`, `token_col_info.rs`, `client.rs`, `bulk_load.rs`, `token_session_state.rs`, `token_info.rs`, `connection.rs`, `sql_read_bytes.rs`, `super`, `cow`, `numeric.rs`, `Poll`, `to_sql.rs`, `token_tab_name.rs`, `TypeInfo`, `money.rs`, `tiberius/src/lib.rs`, `Encode`?**
  _High betweenness centrality (0.039) - this node is a cross-community bridge._
- **Are the 106 inferred relationships involving `DbState` (e.g. with `open_info()` and `schema_objects()`) actually correct?**
  _`DbState` has 106 INFERRED edges - model-reasoned connections that need verification._
- **What connects `CheckConstraints`, `FireTriggers`, `KeepIdentity` to the rest of the system?**
  _255 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.08163265306122448 - nodes in this community are weakly interconnected._
- **Why does `ColumnData` connect `ColumnData` to `text.rs`, `Row`, `column_data.rs`, `from_sql.rs`, `Numeric`, `datetimeoffsetn.rs`, `encode`, `rpc_request.rs`, `token_alt_row.rs`, `TokenRow`, `sql_variant.rs`, `stream/command.rs`, `token_col_metadata.rs`, `tds/time.rs`, `bulk_load.rs`, `type_info_tvp.rs`, `src/command.rs`, `decode_numeric`, `super`, `row.rs`, `cow`, `numeric.rs`, `result.rs`, `to_sql.rs`, `tiberius/src/lib.rs`, `Client<S>`, `round_trip`, `money.rs`, `.into_sql`, `tiberius/src/lib.rs`, `Encode`, `decode_wire`, `chrono.rs`, `time/time.rs`?**
  _High betweenness centrality (0.033) - this node is a cross-community bridge._
- **Should `State` be split into smaller, more focused modules?**
  _Cohesion score 0.03773584905660377 - nodes in this community are weakly interconnected._
- **Why does `Context` connect `Poll` to `bulk_load.rs`, `token_alt_row.rs`, `Connection<S>`, `QueryStream`, `context.rs`, `connection.rs`, `sql_read_bytes.rs`, `stream/command.rs`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._