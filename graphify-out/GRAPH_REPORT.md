# Graph Report - ypacapy  (2026-12-07)

## Corpus Check
- 299 files · ~969,583 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 57 file(s) not represented in the graph (top: .css 51, (none) 4, .lock 1)

## Summary
- 6681 nodes · 16873 edges · 335 communities (209 shown, 126 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 943 edges (avg confidence: 0.76)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `9cb541c1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- run
- ResultGrid.tsx
- mongosh.ts
- column_data.rs
- RestClient
- mssql/run.rs
- Numeric
- Home.tsx
- ColumnData
- with
- redis_cli.rs
- build-window.mjs
- Config
- exec
- connUrl.ts
- connect
- guard/mssql.rs
- pages.yml
- sql_variant.rs
- ypacapy
- cache.yml
- QueryResults.tsx
- tauri.conf.json
- token_col_metadata.rs
- mongo.js
- tds/time.rs
- erd.rs
- compilerOptions
- keychain.rs
- paths.rs
- App.tsx
- certs.rs
- store.rs
- src/auth.rs
- save
- schema.rs
- guard.rs
- Engine
- default.json
- conns.rs
- ExecuteResult
- SettingsModal.tsx
- QueryStream
- package.json
- connection.rs
- QOpen
- tiberius
- db/cassandra.rs
- cassandra/run.rs
- sql_read_bytes.rs
- Dummy data for live testing
- ConfigString
- header.rs
- Error
- What to test where
- ReceivedToken
- ado_net.rs
- redis.sh
- net.rs
- qdrant.rs
- duckdb/run.rs
- crdb.rs
- es_req.rs
- codec.rs
- LoginMessage<'a>
- elastic.sh
- [Unreleased]
- super
- DiagramPane.tsx
- R
- row.rs
- EOpen
- TODO: Windows build (.msi / NSIS .exe)
- numeric.rs
- Phase 1: usable build
- smol.rs
- DocCards.tsx
- jdbc.rs
- decode_wire
- certs.rs
- pre_login.rs
- State
- CodeEditor.tsx
- Kind
- tls.rs
- Log
- Context
- iterator_ext.rs
- BytesMutWithTypeInfo<'a>
- db/mssql.rs
- pools.rs
- .encode
- from_sql.rs
- crdb.rs
- .new
- net.rs
- elastic.rs
- crdb.rs
- token_tab_name.rs
- ColumnType
- Tok
- values.rs
- type_info_tvp.rs
- rustls_tls_stream.rs
- run_log.rs
- Packet
- TypeInfo
- money.rs
- tiberius/src/lib.rs
- tiberius/src/lib.rs
- Encode
- Beat
- Client<S>
- Collation
- chrono.rs
- time/time.rs
- platform.ts
- AuthMethod
- src-tauri/src/lib.rs
- ConsoleLog
- TokenDone
- SqlTableDataRow
- Row
- CErr
- token_error.rs
- rpc_request.rs
- TokenRow
- .finish
- tiberius/src/lib.rs
- rest.rs
- classify_one
- transaction_manager.rs
- token_feature_ext_ack.rs
- guard/duckdb.rs
- round_trip
- classify
- BytesMutWithDataColumns<'a>
- tauri.windows.conf.json
- token_env_change.rs
- Ask.tsx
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
- token_return_value.rs
- linux-keychain-test.sh
- group.ts
- PageErr
- Poll
- decode.rs
- Engine
- LoginMessage
- login.rs
- pools.rs
- db.rs
- AboutModal.tsx
- console.rs
- duckdb/values.rs
- buildGroup
- Tiberius
- RpcProcId
- redis_key_in
- types.ts
- TlsStream<S>
- stream/command.rs
- table_info
- Consistency
- readers.ts
- duckdb/tests.rs
- TokenEnvChange
- macros.rs
- BaseMetaDataColumn
- SettingsState
- dependencies
- B
- token_session_state.rs
- YPACAPY-PATCH.md
- token_info.rs
- SslMode
- UpdateChip.tsx
- [0.1.4] - 2026-11-30
- string.rs
- Client
- Changelog
- guard/clickhouse.rs
- text.rs
- connImport.test.ts
- serialize
- bulk_load.rs
- qdrant.sh
- to_sql.rs
- catalog.rs
- DbState
- run
- ping
- nothing_is_sent_without_an_app
- PagingState
- token_order.rs
- Approval
- Who
- OptionFlag1
- SqlBulkCopyOption
- OptionFlag2
- Rows
- db/clickhouse.rs
- encode
- scripts
- remember
- ParseError
- UpdateChip
- .decode
- decode
- ColumnEditor.tsx
- decode_numeric
- Saved
- AGENTS.md
- [0.1.1] - 2026-11-20
- [0.1.2] - 2026-11-25
- ShortReply
- SqlReadBytes
- hostname_and_packet_size_setters_apply

## God Nodes (most connected - your core abstractions)
1. `ColumnData` - 147 edges
2. `DbState` - 134 edges
3. `ReceivedToken` - 79 edges
4. `Config` - 76 edges
5. `test_round_trip()` - 76 edges
6. `SqlReadBytes` - 74 edges
7. `useStore` - 74 edges
8. `State` - 73 edges
9. `Context` - 63 edges
10. `icoC()` - 56 edges

## Surprising Connections (you probably didn't know these)
- `Fixed` --references--> `Tab`  [INFERRED]
  CHANGELOG.md → src/types.ts
- `Styles: one CSS file per component` --references--> `App()`  [INFERRED]
  CLAUDE.md → src/App.tsx
- `save_settings()` --references--> `strict`  [INFERRED]
  src-tauri/src/settings.rs → tsconfig.json
- `scan()` --references--> `module`  [INFERRED]
  src-tauri/src/guard/mssql.rs → tsconfig.json
- `parse()` --calls--> `parseImport()`  [EXTRACTED]
  tests/connImport.test.ts → src/lib/connImport.ts

## Import Cycles
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/lib.rs -> src-tauri/vendor/tiberius/src/lib.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client.rs -> src-tauri/vendor/tiberius/src/client.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/command.rs -> src-tauri/vendor/tiberius/src/command.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/to_sql.rs -> src-tauri/vendor/tiberius/src/to_sql.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs -> src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/auth.rs -> src-tauri/vendor/tiberius/src/client/auth.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/numeric.rs -> src-tauri/vendor/tiberius/src/tds/numeric.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/sql_read_bytes.rs -> src-tauri/vendor/tiberius/src/sql_read_bytes.rs`
- 1-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/auth.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/error.rs -> src-tauri/vendor/tiberius/src/error.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/config/ado_parser.rs -> src-tauri/vendor/tiberius/src/client/config/ado_parser.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 2-file cycle: `src/components/ResultExport.tsx -> src/components/ResultGrid.tsx -> src/components/ResultExport.tsx`
- 2-file cycle: `src/components/ResultCells.tsx -> src/components/ResultGrid.tsx -> src/components/ResultCells.tsx`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/tokens.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/mssql.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/result.rs -> src-tauri/vendor/tiberius/src/tds/stream/command.rs -> src-tauri/vendor/tiberius/src/result.rs`

## Communities (335 total, 126 thin omitted)

### Community 0 - "run"
Cohesion: 0.07
Nodes (37): client_options(), code_name(), coll_text(), collect(), collections(), CollInfo, connect(), console_against_a_server() (+29 more)

### Community 1 - "ResultGrid.tsx"
Cohesion: 0.08
Nodes (31): @tauri-apps/plugin-dialog, Cell(), GridRow, jsonHtml(), ShellText(), DocsActions(), MenuButton(), MenuItem (+23 more)

### Community 3 - "mongosh.ts"
Cohesion: 0.27
Nodes (8): esc(), highlightMongo(), mongoStatementAt(), runs(), esc(), highlightRedis(), line(), redisCommandAt()

### Community 4 - "column_data.rs"
Cohesion: 0.04
Nodes (108): Encoding, bigchar_encode_missing_collation_errors(), bigchar_too_long_errors(), bigchar_unrepresentable_character_errors(), binary_too_long_errors(), binary_with_varlen_bigbinary(), binary_with_varlen_bigvarbin(), bit_with_fixedlen_bit() (+100 more)

### Community 5 - "RestClient"
Cohesion: 0.18
Nodes (4): RestClient, .ENGINES, .PING, test()

### Community 6 - "mssql/run.rs"
Cohesion: 0.10
Nodes (15): is_lost(), msg_head(), attention(), Batches, columns_of(), connect_failed(), Gathered, NO_ORDER (+7 more)

### Community 7 - "Numeric"
Cohesion: 0.12
Nodes (18): DateTime2, datetime2_with_varlen_datetimen(), decode_udt_type_info(), decode_varlen_sized_precision_unsupported_errors(), encode_with_ti(), none_datetime2_with_varlen_datetimen(), none_numeric_with_varlen_money(), numeric_rescale_up_large_value_overflow_errors() (+10 more)

### Community 8 - "Home.tsx"
Cohesion: 0.04
Nodes (60): react, react-dom, andList(), ConnImportNote(), TestLine, ConnTile(), BoxMenu(), EngineIcon() (+52 more)

### Community 9 - "ColumnData"
Cohesion: 0.03
Nodes (39): &'a str, &'a [u8], &'a XmlData, FromSql, a_generated_list_matches_the_number_of_bound_parameters(), binding_an_empty_iterator_binds_nothing(), binding_an_iterator_counts_every_item(), placeholders_have_no_trailing_separator() (+31 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (45): needs, runs-on, steps, strategy, outputs, runs-on, steps, GITHUB_TOKEN (+37 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.08
Nodes (33): query(), classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W (+25 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 13 - "Config"
Cohesion: 0.05
Nodes (7): Config, ConfigBuilder, lossy_collation_decoding_defaults_to_false_and_roundtrips(), check_tls_backend_available(), no_encryption_without_tls_backend_is_ok(), requested_encryption_without_tls_backend_errors(), EncryptionLevel

### Community 14 - "exec"
Cohesion: 0.24
Nodes (9): Args, canonical(), exec(), exec_db(), explain(), is_true(), modifications(), Out (+1 more)

### Community 15 - "connUrl.ts"
Cohesion: 0.11
Nodes (23): ADO_SERVER, adoString(), AUTHORITY, authority(), connUrl(), dec(), defaultPort(), HTTP_URL (+15 more)

### Community 16 - "connect"
Cohesion: 0.18
Nodes (11): against_a_server(), client(), connect(), db_of(), err_text(), heartbeat(), open_one(), reads_the_database_number() (+3 more)

### Community 17 - "guard/mssql.rs"
Cohesion: 0.13
Nodes (20): Batch, calls_procedure(), classify(), go_batches(), kinds(), local(), local_target(), one_batch() (+12 more)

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
Cohesion: 0.07
Nodes (28): runs-on, steps, strategy, os, runner, target, jobs, build (+20 more)

### Community 22 - "QueryResults.tsx"
Cohesion: 0.05
Nodes (114): ConnWork(), CollectionPane(), DiagramPicker(), Box(), DocResults(), Err, FieldPath(), FindBar() (+106 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.07
Nodes (26): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+18 more)

### Community 24 - "token_col_metadata.rs"
Cohesion: 0.10
Nodes (19): column(), display_escapes_closing_bracket_in_column_name(), display_formats_fixed_len_money_and_datetime_types(), display_formats_more_types(), display_formats_tds73_date_time_types(), display_formats_udt_and_decimaln(), display_formats_various_types(), display_leaves_plain_column_name_unchanged() (+11 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "tds/time.rs"
Cohesion: 0.07
Nodes (25): decode(), rejects_out_of_range_offset_field(), rejects_underlength_value_instead_of_panicking(), rejects_unrepresentable_offset_conversion_instead_of_panicking(), wire_bytes(), Encode, Date, date_accessor_and_new() (+17 more)

### Community 27 - "erd.rs"
Cohesion: 0.10
Nodes (30): col(), add_uniques(), among(), diagram(), diagram(), ErdColumn, ErdKey, ErdTable (+22 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.07
Nodes (30): attrs(), check_passphrase(), clear_passphrase(), connect(), delete(), derive(), err(), failed() (+22 more)

### Community 30 - "paths.rs"
Cohesion: 0.13
Nodes (23): abs_var(), APP_DIR, base64(), config_path(), config_root(), decode_base64(), env(), expand_tilde() (+15 more)

### Community 31 - "App.tsx"
Cohesion: 0.05
Nodes (66): @tauri-apps/api, zustand, App(), AppStrip(), closeTabOrModal(), openSettings(), SIDEBAR_DEFAULT, stack() (+58 more)

### Community 32 - "certs.rs"
Cohesion: 0.10
Nodes (20): ClientCertificate, ClientCertSource, CertAndKey, Pkcs12, create_tls_stream(), crt_extension_rejected_as_key(), identity(), invalid_der_extra_ca_names_source() (+12 more)

### Community 33 - "store.rs"
Cohesion: 0.21
Nodes (12): clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace(), LocalStore (+4 more)

### Community 34 - "src/auth.rs"
Cohesion: 0.22
Nodes (16): approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner(), available(), disable_passphrase(), evaluate(), lock_protect() (+8 more)

### Community 35 - "save"
Cohesion: 0.08
Nodes (19): Sqlx, apply_edits(), Applied, Done, Failed, Miss, TimedOut, apply() (+11 more)

### Community 36 - "schema.rs"
Cohesion: 0.12
Nodes (18): connect_err(), affected_line(), catalog(), cell(), default_sql(), hex_upper(), is_pk(), list_of() (+10 more)

### Community 37 - "guard.rs"
Cohesion: 0.06
Nodes (19): Ctx, Approval, Confirm, Passphrase, TouchId, Ask, BIG_LIMIT, check() (+11 more)

### Community 38 - "Engine"
Cohesion: 0.08
Nodes (20): Engine, Cassandra, Clickhouse, Cockroach, Duckdb, Elasticsearch, Mariadb, Mongo (+12 more)

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.15
Nodes (30): clean_group(), conn(), ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection(), duplicate_connection(), find() (+22 more)

### Community 41 - "ExecuteResult"
Cohesion: 0.24
Nodes (3): execute_result_into_iter_yields_each_count(), execute_result_rows_affected_preserves_order_and_values(), ExecuteResult

### Community 42 - "SettingsModal.tsx"
Cohesion: 0.07
Nodes (72): CASS_CONSISTENCY, CONN_TABS, ConnDraft, ConnectForm(), ConnectProps, ConnTab, ImpField, MISS_FIELDS (+64 more)

### Community 43 - "QueryStream"
Cohesion: 0.09
Nodes (31): collect(), collect_propagates_errors(), collect_results(), columns(), leading_row_is_not_discarded(), meta(), metadata_without_rows_yields_one_empty_result_set(), multiple_empty_result_sets_are_preserved() (+23 more)

### Community 44 - "package.json"
Cohesion: 0.13
Nodes (19): devDependencies, @tauri-apps/cli@^2.0.0, @types/react@^18.3.11, @types/react-dom@^18.3.1, typescript@^5.6.3, vite@^5.4.10, @vitejs/plugin-react@^4.3.2, name (+11 more)

### Community 47 - "connection.rs"
Cohesion: 0.04
Nodes (28): emit(), bulk_send_rejects_poisoned_connection(), bulk_write_clears_poison_on_success(), bulk_write_failure_leaves_connection_poisoned(), cancel_request_rejects_poisoned_connection(), command_timeout_does_not_bound_the_connect_handshake(), connect_honors_handshake_timeout_without_tls(), connect_times_out_when_server_stalls_after_tcp() (+20 more)

### Community 48 - "QOpen"
Cohesion: 0.11
Nodes (6): connect(), QOpen, .ENGINES, .KINDS, .PING, server_line()

### Community 51 - "db/cassandra.rs"
Cohesion: 0.12
Nodes (10): cl_name(), connect(), consistency_of(), COpen, KEPT_PAGES, open_in(), profile(), template() (+2 more)

### Community 52 - "cassandra/run.rs"
Cohesion: 0.13
Nodes (16): is_system(), applied_note(), Gathered, logged_batch_note(), page(), read_page(), run(), run_error() (+8 more)

### Community 53 - "sql_read_bytes.rs"
Cohesion: 0.05
Nodes (22): bulk_read_appends_to_existing_buffer(), bulk_read_matches_source_across_packet_boundaries(), bulk_read_over_large_len_reserves_at_most_one_window(), bulk_read_truncated_value_is_unexpected_eof(), bulk_read_windows_when_len_exceeds_cap(), bulk_read_zero_len_is_noop(), BytesMut, BytesMutReader (+14 more)

### Community 55 - "ConfigString"
Cohesion: 0.19
Nodes (4): config_builder_constructs_config(), config_direct_setters_populate_fields(), ConfigString, from_jdbc_string_parses_host_and_port()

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

### Community 60 - "ado_net.rs"
Cohesion: 0.04
Nodes (9): AdoNetConfig, server_parsing_local(), server_parsing_local_no_tcp(), server_parsing_missing_key(), server_parsing_no_browser(), server_parsing_no_port(), server_parsing_no_tcp(), server_parsing_with_browser() (+1 more)

### Community 61 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 62 - "net.rs"
Cohesion: 0.16
Nodes (5): NoCheck, Verify, default_verifier_rejects_untrusted_certificate(), NoCertVerifier, supported_verify_schemes_are_stable()

### Community 63 - "qdrant.rs"
Cohesion: 0.11
Nodes (43): coll_path(), dim_of(), errors_and_titles(), info_of(), Mode, Browse, Similar, Vector (+35 more)

### Community 64 - "duckdb/run.rs"
Cohesion: 0.10
Nodes (19): capitalise(), exec(), Answer, Count, Done, Rows, bare(), DkErr (+11 more)

### Community 65 - "crdb.rs"
Cohesion: 0.09
Nodes (21): retry(), infos(), Note, NoteKind, Err, Info, Note, Print (+13 more)

### Community 66 - "es_req.rs"
Cohesion: 0.08
Nodes (38): .EXAMPLES, .EXAMPLES, Reply, bulk_bodies_are_one_object_per_line(), comment(), ES_EXAMPLES, Examples, is_final() (+30 more)

### Community 67 - "codec.rs"
Cohesion: 0.12
Nodes (17): ALL_HEADERS_LEN_TX, AllHeaderTy, QueryDescriptor, TraceActivity, TransactionDescriptor, collect_from(), encode_all_headers_tx(), encode_all_headers_tx_is_byte_exact() (+9 more)

### Community 68 - "LoginMessage<'a>"
Cohesion: 0.27
Nodes (7): debug_redacts_login_password(), encode_to_boxed_slice_returns_exact_len_that_round_trips(), encoded_len_matches_actual_output_length(), large_fed_auth_token_does_not_reallocate(), large_fields_do_not_reallocate_encode_buffer(), login_message_round_trip(), LoginMessage<'a>

### Community 69 - "elastic.sh"
Cohesion: 0.83
Nodes (3): bulk(), es(), elastic.sh script

### Community 70 - "[Unreleased]"
Cohesion: 0.50
Nodes (4): Added, Changed, Fixed, [Unreleased]

### Community 71 - "super"
Cohesion: 0.04
Nodes (53): IntoSqlReadBytes, decode(), decode_invalid_length_errors(), decode_nonzero_byte_is_true(), decode_zero_byte_is_false(), decode(), decode_date_round_trip(), decode_null_when_length_zero() (+45 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.05
Nodes (66): ItemIcon(), blobBase64(), CODE, CodeDialog(), ImageDialog(), palette(), Box, BoxItem (+58 more)

### Community 73 - "R"
Cohesion: 0.12
Nodes (26): Call, Command, command_kind(), date(), describe(), err(), errors_point_at_the_place(), guard_kinds() (+18 more)

### Community 74 - "row.rs"
Cohesion: 0.13
Nodes (32): builder_binary_round_trip(), builder_bool_round_trip(), builder_by_index_and_by_name_agree(), builder_column_metadata_preserved(), builder_datetime_variants_round_trip_raw_cells(), builder_duplicate_column_names_resolve_to_first_by_name(), builder_empty_column_name_and_raw_prefix_only_lookup(), builder_empty_row_has_no_cells_or_columns() (+24 more)

### Community 75 - "EOpen"
Cohesion: 0.06
Nodes (15): base_url(), connect(), EOpen, .ENGINES, .KINDS, .PING, address(), client() (+7 more)

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "numeric.rs"
Cohesion: 0.07
Nodes (16): calculates_precision_correctly(), decode_accepts_magnitude_at_i128_max_but_rejects_beyond(), decode_d128_keeps_high_and_low_words(), decode_rejects_invalid_sign_and_length(), decode_rejects_len17_magnitude_over_i128_max(), decode_zero_length_is_none(), display_and_debug(), encode_byte_layout_matches_length_bucket() (+8 more)

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 79 - "smol.rs"
Cohesion: 0.09
Nodes (11): get_port_from_sql_browser_reply(), connect_addr(), TcpStream, SqlBrowser, SSRP_CLIENT_UNICAST, SSRP_REPLY_BUF_LEN, SSRP_TIMEOUT_MS, connect_addr() (+3 more)

### Community 80 - "DocCards.tsx"
Cohesion: 0.08
Nodes (65): CardExtra, DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit (+57 more)

### Community 81 - "jdbc.rs"
Cohesion: 0.05
Nodes (6): JdbcConfig, server_parsing_no_browser(), server_parsing_no_jdbc_no_browser(), server_parsing_with_browser(), server_parsing_with_browser_and_port(), ServerDefinition

### Community 86 - "decode_wire"
Cohesion: 0.28
Nodes (15): bigvarchar_keeps_codepage_decoding_even_when_lossy(), decode_wire(), decoded_string(), nchar_rejects_lone_surrogates_by_default(), nchar_replaces_lone_surrogates_when_lossy(), ntext_rejects_lone_surrogates_by_default(), ntext_replaces_lone_surrogates_when_lossy(), ntext_wire() (+7 more)

### Community 88 - "certs.rs"
Cohesion: 0.11
Nodes (34): ExtraCa, Bundle, File, bom_prefixed_pem_still_parses(), certs_from_bundle(), certs_from_bundle_garbage_pem_errors(), certs_from_bundle_sniffs_der(), certs_from_bundle_sniffs_pem_and_reads_all() (+26 more)

### Community 89 - "pre_login.rs"
Cohesion: 0.09
Nodes (32): reorder_bytes(), reorder_bytes_is_its_own_inverse(), reorder_bytes_swaps_the_guid_groups(), ActivityId, decode_accepts_zero_length_threadid(), decode_reads_nonce_option(), decode_rejects_invalid_encryption_value(), decode_rejects_invalid_threadid_length() (+24 more)

### Community 91 - "CodeEditor.tsx"
Cohesion: 0.06
Nodes (42): CodeEditor, Completer, Marked(), Props, QUOTES, TYPE_ICON, CtxSelect(), QueryContext() (+34 more)

### Community 92 - "Kind"
Cohesion: 0.08
Nodes (29): classify_stmt(), classify_tokens(), crdb_scan(), is_show(), keyword_kinds(), keywords(), Kind, .ALL (+21 more)

### Community 93 - "tls.rs"
Cohesion: 0.12
Nodes (12): CapturingStream, MaybeTlsStream, Raw, MaybeTlsStream<S>, Tls, MockStream, non_prelogin_packet_type_is_rejected(), poll_header() (+4 more)

### Community 94 - "Log"
Cohesion: 0.16
Nodes (8): Flag, Cancel, Err, Ping, Write, Log, stopped(), unpark()

### Community 95 - "Context"
Cohesion: 0.07
Nodes (16): AnswerPreloginThenSilent, FailingIo, NullIo, SilentServer, TDS_ALPN_PROTOCOL_NAME, TokenColMetaData, command_timeout_defaults_to_none_and_roundtrips(), Context (+8 more)

### Community 96 - "iterator_ext.rs"
Cohesion: 0.29
Nodes (3): IteratorJoin, join_interleaves_separator_between_elements(), join_single_element_has_no_separator()

### Community 98 - "db/mssql.rs"
Cohesion: 0.08
Nodes (30): read_file(), file(), ATTENTION_WAIT, CLIENTS, config(), DbState, dial(), heartbeat() (+22 more)

### Community 99 - "pools.rs"
Cohesion: 0.09
Nodes (25): first(), mysql_default(), PG_ROUTINES, schema_objects(), sqlx_schema_objects(), sqlx_table_columns(), sqlx_table_info(), table_catalog() (+17 more)

### Community 100 - ".encode"
Cohesion: 0.12
Nodes (13): encode_us_varchar(), encode_writes_token_header_and_column_count(), metadata_column_accepts_max_length_col_name(), metadata_column_rejects_over_long_col_name(), MetaDataColumn<'a>, non_text_column_never_emits_table_name(), round_trip_via_encode_decode(), text_column() (+5 more)

### Community 101 - "from_sql.rs"
Cohesion: 0.10
Nodes (10): binary_owned_and_borrowed_slice(), binary_wrong_variant_errors(), FromSqlOwned, String, string_owned_and_borrowed_str(), string_wrong_variant_errors(), Vec<u8>, xml_data_owned_and_borrowed() (+2 more)

### Community 102 - "crdb.rs"
Cohesion: 0.11
Nodes (17): cancel_sql(), Exec, Cancelled, Done, execute(), execute_into(), pg_position(), run_error() (+9 more)

### Community 103 - ".new"
Cohesion: 0.10
Nodes (21): command_timeout_defaults_to_thirty_seconds(), command_timeout_setter_roundtrips(), get_packet_size_reflects_the_set_value(), get_port_defaults_without_port_or_instance(), get_port_uses_sql_browser_port_for_named_instance(), handshake_timeout_defaults_to_fifteen_seconds(), handshake_timeout_setter_roundtrips(), lossy_utf16_decoding_defaults_to_false() (+13 more)

### Community 104 - "net.rs"
Cohesion: 0.17
Nodes (10): answers(), host_names(), nodes_of(), Reach, reach_node(), REACH_WAIT, reachable(), tls_config() (+2 more)

### Community 105 - "elastic.rs"
Cohesion: 0.11
Nodes (30): buckets(), cat_table(), cloud_ids_point_at_the_cluster(), cloud_url(), elastic_live(), errors_read_like_dev_tools(), es_count(), es_index_info() (+22 more)

### Community 106 - "crdb.rs"
Cohesion: 0.13
Nodes (7): cockroach_runs(), crdb(), RETRY, SESSION_ID, TABLES, conn(), Open

### Community 107 - "token_tab_name.rs"
Cohesion: 0.20
Nodes (9): decode_reads_length_prefixed_payload(), parse_empty_payload(), parse_multiple_tables(), parse_non_ascii_name_reads_both_bytes_of_each_unit(), parse_single_multipart_table(), parse_zero_length_part_at_buffer_end(), TableName, TokenTabName (+1 more)

### Community 108 - "ColumnType"
Cohesion: 0.06
Nodes (36): column_type_from_xml_and_udt_type_info(), ColumnType, BigBinary, BigChar, BigVarBin, BigVarChar, Bitn, Daten (+28 more)

### Community 109 - "Tok"
Cohesion: 0.25
Nodes (10): Lexer, Lexer<'a>, Parser, Tok, End, Ident, Num, Punct (+2 more)

### Community 110 - "values.rs"
Cohesion: 0.18
Nodes (14): big_numbers_keep_every_digit(), times_read_as_cqlsh_writes_them(), big_int(), cell(), date(), decimal(), duration(), json() (+6 more)

### Community 111 - "type_info_tvp.rs"
Cohesion: 0.22
Nodes (13): encode_accepts_max_length_type_name(), encode_rejects_over_long_type_name(), encodes_metadata_and_row_data(), encodes_tvp_header_and_null_metadata(), fixed_to_var_len(), rewrites_all_fixed_len_variants(), rewrites_fixed_len_to_nullable_var_len(), splits_schema_qualified_type_name() (+5 more)

### Community 112 - "rustls_tls_stream.rs"
Cohesion: 0.07
Nodes (45): RootSource, Native, WebpkiRoots, TrustConfig, build_trust_store(), build_trust_store_accepts_multi_cert_ca_file(), build_trust_store_accumulates_multiple_extra_cas(), build_trust_store_augments_system_roots_with_custom_ca() (+37 more)

### Community 113 - "run_log.rs"
Cohesion: 0.15
Nodes (14): Collected, End, Cancelled, Done, Failed, entries(), Finished, one_entry_per_statement() (+6 more)

### Community 114 - "Packet"
Cohesion: 0.22
Nodes (7): Decode, decode_splits_header_and_remaining_payload(), encode_patches_total_length_into_header(), extend_by_value_and_by_ref_append_to_payload(), into_parts_returns_header_and_payload(), is_last_reflects_end_of_message_status(), Packet

### Community 115 - "TypeInfo"
Cohesion: 0.10
Nodes (27): date_typeinfo_round_trips_without_scale_byte(), decode_accepts_precision_38_and_scale_below_precision(), decode_accepts_scale_equal_to_precision(), decode_intn_reads_one_byte_length(), decode_rejects_invalid_type_byte(), decode_rejects_out_of_range_precision_scale(), decode_rejects_scale_greater_than_precision(), decode_timen_reads_one_byte_scale() (+19 more)

### Community 116 - "money.rs"
Cohesion: 0.20
Nodes (20): decode_bytes(), decode_bytes_invalid_length_panics(), decode_bytes_scaled(), encode(), encode_boundaries_are_accepted(), encode_money_roundtrips(), encode_nan_is_rejected(), encode_negative_infinity_is_rejected() (+12 more)

### Community 117 - "tiberius/src/lib.rs"
Cohesion: 0.15
Nodes (16): bind_table_uses_the_rows_db_type(), bind_table_with_dbtype_uses_the_explicit_db_type(), C, Command, Command<'a>, CommandParam, CommandParamData, Scalar (+8 more)

### Community 119 - "tiberius/src/lib.rs"
Cohesion: 0.11
Nodes (13): basic_container_operations(), decode_nbc_before_colmetadata_is_protocol_error(), decode_nbc_uses_bitmap_for_nulls(), decode_reads_columns_from_cached_meta(), encode_matching_columns_round_trip(), into_iter_yields_owned_values(), partial_row_can_be_rolled_back_on_encode_error(), row_before_colmetadata_is_protocol_error() (+5 more)

### Community 120 - "Encode"
Cohesion: 0.12
Nodes (10): decode(), decode_null_xml(), decode_present_xml(), encode_writes_plp_header_and_backpatches_length(), xml_data_with_schema(), xml_data_without_schema(), xml_schema_accessors(), xml_schema_eq_and_clone() (+2 more)

### Community 121 - "Beat"
Cohesion: 0.17
Nodes (7): Beat, beating(), on_pool!, heartbeat(), sqlx_heartbeat(), start_heartbeat(), take_pools()

### Community 123 - "Collation"
Cohesion: 0.18
Nodes (14): accessors_split_info_and_sort_id(), derives_eq_and_copy(), display_falls_back_to_none_on_unknown(), display_uses_encoding_name(), encoding_from_lcid_when_sort_id_zero(), encoding_from_sort_id_when_present(), encoding_unknown_lcid_errors(), encoding_unknown_sort_id_errors() (+6 more)

### Community 124 - "chrono.rs"
Cohesion: 0.09
Nodes (11): from_days(), from_days_out_of_range_errors(), from_mins(), from_mins_converts(), from_sec_fragments(), from_sec_fragments_converts(), to_days(), to_sec_fragments() (+3 more)

### Community 125 - "time/time.rs"
Cohesion: 0.11
Nodes (20): date_from_sql_and_back(), datetime_before_1900_decodes(), from_days(), from_days_handles_negative_offsets(), from_days_out_of_range_errors(), from_sec_fragments(), from_sec_fragments_converts(), from_secs() (+12 more)

### Community 126 - "platform.ts"
Cohesion: 0.08
Nodes (41): goTo(), isWrite(), mmss(), note(), RunItem, RunsChip(), STOP, stop() (+33 more)

### Community 127 - "AuthMethod"
Cohesion: 0.11
Nodes (12): aad_token_exposes_the_right_value(), AuthMethod, AADToken, Integrated, None, SqlServer, Windows, secret_from_string() (+4 more)

### Community 128 - "src-tauri/src/lib.rs"
Cohesion: 0.13
Nodes (9): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run(), set_dev_dock_icon() (+1 more)

### Community 130 - "TokenDone"
Cohesion: 0.08
Nodes (16): decode_final_done(), decode_reads_four_byte_rowcount_on_pre_2005_versions(), decode_single_row_display(), decode_tolerates_reserved_status_bits(), decode_with_count_and_rows(), DoneStatus, Attention, Count (+8 more)

### Community 131 - "SqlTableDataRow"
Cohesion: 0.16
Nodes (5): SqlTableData<'a>, SqlTableDataRow, SqlTableDataRow<'a>, TableValueRow, TestRow

### Community 132 - "Row"
Cohesion: 0.09
Nodes (12): CommandResult, Column, get_column_data_missing_cell_errors(), make_row(), QueryIdx, raw_identifier_column_name_matches(), Row, row_accessors() (+4 more)

### Community 133 - "CErr"
Cohesion: 0.23
Nodes (8): CErr, Db, Lost, Other, code_of(), connect_err(), says(), local()

### Community 134 - "token_error.rs"
Cohesion: 0.13
Nodes (12): accessors(), decode_consumes_exactly_length_and_does_not_desync(), decode_error_info_body(), decode_ignores_trailing_bytes_within_declared_length(), decode_reads_full_four_byte_line_number_on_tds72_plus(), display_contains_all_fields(), ErrorInfoBody, read_b_varchar() (+4 more)

### Community 135 - "rpc_request.rs"
Cohesion: 0.12
Nodes (23): Result, encodes_max_length_param_name(), encodes_named_proc_header(), encodes_param_name_and_by_ref_flag(), named_and_by_id_differ_only_in_proc_slot(), rejects_over_long_param_name(), rejects_over_long_proc_name(), RpcOption (+15 more)

### Community 136 - "TokenRow"
Cohesion: 0.11
Nodes (15): A, (A, B), (A, B, C), (A, B, C, D), (A, B, C, D, E), (A, B, C, D, E, F), (A, B, C, D, E, F, G), (A, B, C, D, E, F, G, H) (+7 more)

### Community 137 - ".finish"
Cohesion: 0.15
Nodes (7): plan_page(), adds_limit(), as_written(), page_note(), SqlRun, SqlRun<'a>, Classified

### Community 138 - "tiberius/src/lib.rs"
Cohesion: 0.09
Nodes (19): components_are_combined_with_or_not_xor(), encode_driver_version(), get_driver_version(), get_driver_version_encodes_the_crate_version(), non_numeric_components_contribute_zero(), packs_each_component_into_its_own_byte(), shift_moves_components_left_not_right(), AltMetaDataColumn (+11 more)

### Community 139 - "rest.rs"
Cohesion: 0.06
Nodes (24): cell(), close(), col_type(), Console, .KINDS, err_text(), heartbeat(), Http<C> (+16 more)

### Community 140 - "classify_one"
Cohesion: 0.27
Nodes (10): classify_one(), dialect(), is_query(), parse(), split(), split_plain(), sql_guard(), statement_end() (+2 more)

### Community 141 - "transaction_manager.rs"
Cohesion: 0.15
Nodes (15): all_headers(), encode_accepts_max_length_save_name(), encode_rejects_over_long_save_name(), encodes_begin_request(), encodes_begin_request_with_name(), encodes_commit_request(), encodes_rollback_request(), encodes_save_request() (+7 more)

### Community 142 - "token_feature_ext_ack.rs"
Cohesion: 0.10
Nodes (16): FEA_EXT_FEDAUTH, FEA_EXT_TERMINATOR, MAX_TOKEN_BODY, decode_rejects_invalid_data_length(), decode_rejects_unsupported_feature(), decodes_fedauth_with_nonce(), decodes_fedauth_without_nonce(), empty_feature_list() (+8 more)

### Community 143 - "guard/duckdb.rs"
Cohesion: 0.26
Nodes (6): copies_out(), duckdb_statements(), kinds(), own_kind(), returns_rows(), scan()

### Community 144 - "round_trip"
Cohesion: 0.20
Nodes (10): round_trip(), round_trip_binary(), round_trip_bit(), round_trip_datetime(), round_trip_floats(), round_trip_guid(), round_trip_integers(), round_trip_numeric() (+2 more)

### Community 145 - "classify"
Cohesion: 0.22
Nodes (13): classify(), big_limits_warn_above_100(), cockroach_statements(), fallback_tokenizer(), kinds(), kinds_keep_their_names_and_order(), reads_never_ask(), row_limit_target() (+5 more)

### Community 147 - "BytesMutWithDataColumns<'a>"
Cohesion: 0.13
Nodes (3): MetaDataColumn, BytesMutWithDataColumns, BytesMutWithDataColumns<'a>

### Community 148 - "tauri.windows.conf.json"
Cohesion: 0.50
Nodes (3): bundle, targets, $schema

### Community 149 - "token_env_change.rs"
Cohesion: 0.19
Nodes (14): decode_begin_transaction_reads_descriptor(), decode_begin_transaction_wrong_length_errors(), decode_commit_rollback_defect_transaction(), decode_database_roundtrip(), decode_invalid_type_byte_errors(), decode_packet_size_parses_numbers(), decode_routing_reads_host_and_port(), decode_rtls_yields_change_mirror() (+6 more)

### Community 150 - "Ask.tsx"
Cohesion: 0.07
Nodes (44): lucide-react, Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico() (+36 more)

### Community 151 - "token_fed_auth_info.rs"
Cohesion: 0.15
Nodes (15): decode_accepts_token_length_at_maximum(), decode_consumes_exactly_token_length(), decode_reads_length_prefix_and_parses_body(), decode_rejects_body_shorter_than_token_length(), decode_rejects_oversized_token_length(), FED_AUTH_INFO_ID_SPN, FED_AUTH_INFO_ID_STSURL, ignores_unknown_info_id() (+7 more)

### Community 152 - "stream/token.rs"
Cohesion: 0.13
Nodes (33): decode_reads_all_fields_with_four_byte_line_number(), bounds_each_round_trip_not_total_enumeration(), command_timeout_fires_when_server_stalls_mid_stream(), conn_over(), deadline_resets_after_delivery_then_a_later_stall_trips(), done_token(), env_change_packet_size_above_32767_is_protocol_error(), env_change_packet_size_below_512_is_protocol_error() (+25 more)

### Community 153 - "ado_parser.rs"
Cohesion: 0.15
Nodes (23): AdoNetString, ascii_control_bytes_are_not_treated_as_trim_whitespace(), basic_pairs(), brace_cannot_contain_close_brace(), braces_hold_structural_characters(), double_equals_in_key_is_a_literal_equals(), doubled_quote_embeds_the_quote(), duplicate_keys_last_wins() (+15 more)

### Community 154 - "token_login_ack.rs"
Cohesion: 0.19
Nodes (10): FeatureLevel, ack_body(), decodes_valid_ack(), invalid_tds_version_errors(), negotiated_version_is_recorded_in_context(), put_b_varchar(), read_b_varchar(), TokenLoginAck (+2 more)

### Community 155 - "config.rs"
Cohesion: 0.10
Nodes (33): ado_integrated_security_sspi_with_credentials_uses_windows_ntlm(), ado_integrated_security_sspi_with_partial_credentials_uses_windows(), client_cert_source_debug_formats_cert_and_key(), client_certificate_debug_redacts_pkcs12_password(), client_certificate_pkcs12_sets_bundle_source(), client_certificate_sets_cert_and_key_source(), config_builder_covers_all_setters(), config_builder_defaults_command_timeout() (+25 more)

### Community 156 - "token_col_info.rs"
Cohesion: 0.14
Nodes (11): ColInfo, decode_col_info_advances_consumed_by_name_bytes(), decode_col_info_with_and_without_names(), decode_rejects_colname_overrunning_length(), decode_rejects_invalid_utf16_colname(), decode_rejects_truncated_entry_header(), STATUS_DIFFERENT_NAME, STATUS_EXPRESSION (+3 more)

### Community 157 - "client.rs"
Cohesion: 0.10
Nodes (34): ColumnOrderHint, SortOrder, Ascending, Descending, SqlBulkCopyOptions, accepts_normal_column_identifiers(), accepts_normal_identifiers(), accepts_star_and_bracketed_statement_breakers() (+26 more)

### Community 158 - "guard/cassandra.rs"
Cohesion: 0.17
Nodes (19): a_batch_is_one_statement_read_inside(), after_batch_head(), batched(), batches(), classify(), cql_statements_by_kind(), ends_batch(), kind_of() (+11 more)

### Community 159 - "migrate.rs"
Cohesion: 0.43
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 160 - "col"
Cohesion: 0.15
Nodes (22): b(), cell(), col(), entries(), escaped(), items(), numbered(), pairs() (+14 more)

### Community 161 - "token_return_value.rs"
Cohesion: 0.40
Nodes (6): build(), decodes_non_udf_value(), decodes_udf_flag(), invalid_status_errors(), put_b_varchar(), TokenReturnValue

### Community 163 - "group.ts"
Cohesion: 0.12
Nodes (28): PORTS, ImportCandidate, Built, Got, isIp(), localish(), nameOf(), slug() (+20 more)

### Community 164 - "PageErr"
Cohesion: 0.23
Nodes (9): open_of(), PageErr, Box, Lost, NeedsIndex, Rejected, Server, segment() (+1 more)

### Community 167 - "decode.rs"
Cohesion: 0.26
Nodes (9): decode_complete_packet_returns_some(), decode_eof_errors_on_trailing_partial_bytes(), decode_eof_returns_some_for_complete_packet(), decode_incomplete_body_returns_none(), decode_minimal_packet_exactly_header_bytes(), decode_partial_header_returns_none(), decode_rejects_length_below_header(), full_packet_bytes() (+1 more)

### Community 168 - "Engine"
Cohesion: 0.33
Nodes (7): dropUndefined(), toConn(), portless(), tlsDefault(), TlsInputs, Engine, BOTH

### Community 169 - "LoginMessage"
Cohesion: 0.12
Nodes (12): FedAuthExt, LoginMessage, LoginTypeFlag, ReadOnlyIntent, UseOLEDB, UseTSQL, OptionFlag3, BinaryXML (+4 more)

### Community 170 - "login.rs"
Cohesion: 0.31
Nodes (10): debug_redacts_fed_auth_token(), encode_round_trips_integrated_security_bytes(), FED_AUTH_LIBRARYSECURITYTOKEN, fed_auth_token_encode_path_produces_correct_output(), fed_auth_without_nonce_round_trips(), integrated_security_setter_toggles_flag(), login_message_with_fed_auth_round_trip(), password_setter_stores_exposable_secret() (+2 more)

### Community 171 - "pools.rs"
Cohesion: 0.08
Nodes (15): Affected, catalog(), Cells, connect(), err_text(), beat_pool!, impl_affected!, impl_cells! (+7 more)

### Community 172 - "db.rs"
Cohesion: 0.04
Nodes (44): BEAT_WAIT, build_info(), cancel_query(), check_schema(), close_connection(), ColMeta, ColRow, ColumnBrief (+36 more)

### Community 173 - "AboutModal.tsx"
Cohesion: 0.19
Nodes (19): DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line() (+11 more)

### Community 174 - "console.rs"
Cohesion: 0.15
Nodes (14): APP, Binds, AtP, Dollar, Question, binds_trail_as_a_comment(), Ctx, Entry (+6 more)

### Community 175 - "duckdb/values.rs"
Cohesion: 0.13
Nodes (4): options(), rows_into(), type_name(), utc()

### Community 176 - "buildGroup"
Cohesion: 0.40
Nodes (5): buildGroup(), prefixWhy(), validPort(), dbUrl(), urlish()

### Community 177 - "Tiberius"
Cohesion: 0.18
Nodes (10): Encryption (TLS/SSL), Feature flags, Goals, Integrated Authentication (TrustedConnection) on \*nix, Non-goals, Redirects, Security, Supported protocols (+2 more)

### Community 178 - "RpcProcId"
Cohesion: 0.17
Nodes (13): RpcProcId, CursorClose, CursorFetch, CursorOpen, Execute, ExecuteSQL, Prepare, PrepExec (+5 more)

### Community 179 - "redis_key_in"
Cohesion: 0.21
Nodes (14): DbState, KeyInfo, KeyPage, KeyRequest, lost(), open_info(), redis_key(), redis_key_in() (+6 more)

### Community 180 - "types.ts"
Cohesion: 0.03
Nodes (163): DoneView, KeyFolder, api, QdPointsReq, isObj(), MONGO_DOCS, ENGINE_NAME, EngineCaps (+155 more)

### Community 183 - "TlsStream<S>"
Cohesion: 0.19
Nodes (3): create_tls_stream(), TlsStream, TlsStream<S>

### Community 185 - "stream/command.rs"
Cohesion: 0.07
Nodes (20): command_result(), command_result_into_iter_yields_each_record_set(), command_result_scalar_accessors(), command_result_to_query_result_indexes_record_sets(), command_result_try_return_value_reads_named_out_param(), return_value(), command_stream(), CommandItem (+12 more)

### Community 187 - "table_info"
Cohesion: 0.11
Nodes (25): contents(), Db, DbState, DkOpen, file_of(), FILES, index_columns(), is_sqlite() (+17 more)

### Community 188 - "Consistency"
Cohesion: 0.33
Nodes (6): Consistency, All, LocalOne, LocalQuorum, One, Quorum

### Community 189 - "readers.ts"
Cohesion: 0.18
Nodes (22): addGroup(), finish(), ImportFormat, ImportKey, parseImport(), read(), sameConn(), GEN_URL (+14 more)

### Community 190 - "duckdb/tests.rs"
Cohesion: 0.28
Nodes (7): table_info(), another_program_holds_it(), dk_conn(), duckdb_edits_and_diagram(), duckdb_runs(), Scratch, the_lock_names_who_holds_it()

### Community 191 - "TokenEnvChange"
Cohesion: 0.14
Nodes (12): EnvChangeTy, TokenEnvChange, BeginTransaction, ChangeMirror, CommitTransaction, Database, DefectTransaction, Ignored (+4 more)

### Community 192 - "macros.rs"
Cohesion: 0.40
Nodes (4): from_sql!, into_sql!, to_sql!, uint_enum!

### Community 193 - "BaseMetaDataColumn"
Cohesion: 0.11
Nodes (14): BaseMetaDataColumn, ColumnFlag, CaseSensitive, Computed, Encrypted, FixedLenClrType, Hidden, Identity (+6 more)

### Community 194 - "SettingsState"
Cohesion: 0.11
Nodes (17): Conn, ConnFile, LegacyGuard, Confirm, Run, Verify, SearchAuth, Basic (+9 more)

### Community 195 - "dependencies"
Cohesion: 0.14
Nodes (14): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+6 more)

### Community 198 - "B"
Cohesion: 0.33
Nodes (8): encode_fixed(), encode_fixed_has_no_length_prefix(), encode_fixed_out_of_range_is_rejected(), encode_inner(), encode_numeric_fixed(), encode_numeric_fixed_has_no_length_prefix(), encode_numeric_inner(), put_scaled()

### Community 199 - "token_session_state.rs"
Cohesion: 0.19
Nodes (8): decode_accepts_minimum_and_larger_lengths(), decode_length_boundary_against_max_token_body(), parse_long_state_length(), parse_rejects_oversized_state_len(), parse_rejects_state_len_exceeding_remaining(), parse_two_state_values(), SessionStateValue, TokenSessionState

### Community 205 - "token_info.rs"
Cohesion: 0.44
Nodes (5): decode_reads_full_four_byte_line_number_on_tds72_plus(), decodes_all_fields(), put_b_varchar(), put_us_varchar(), TokenInfo

### Community 206 - "SslMode"
Cohesion: 0.12
Nodes (14): SecurityLevel, Low, None, Strict, SslMode, Disable, Prefer, Require (+6 more)

### Community 207 - "UpdateChip.tsx"
Cohesion: 0.17
Nodes (12): Notes(), Notes(), checkForUpdate(), hasPendingUpdate(), installUpdate(), message(), NOTE_PREFIX, noteLines() (+4 more)

### Community 208 - "[0.1.4] - 2026-11-30"
Cohesion: 0.50
Nodes (4): [0.1.4] - 2026-11-30, Added, Changed, Fixed

### Community 209 - "string.rs"
Cohesion: 0.31
Nodes (9): bigvarchar_bad_shift_jis(), bigvarchar_ignores_lossy_utf16_flag(), bigvarchar_lossy_keeps_bom_looking_bytes(), bigvarchar_lossy_replaces_invalid_code_page_bytes(), bigvarchar_strict_rejects_invalid_code_page_bytes(), decode(), decode_bigvarchar_missing_collation_errors(), nvarchar_lossy_replaces_lone_surrogate() (+1 more)

### Community 216 - "Changelog"
Cohesion: 0.22
Nodes (9): [0.0.1] - 2026-11-18, [0.1.0] - 2026-11-19, [0.1.3] - 2026-11-26, Added, Added, Added, Changed, Changed (+1 more)

### Community 220 - "guard/clickhouse.rs"
Cohesion: 0.35
Nodes (9): classify(), clickhouse_statements_by_kind(), has_words(), lead(), limit_by_words(), names(), own_kinds(), the_row_limit_reaches_queries_the_dialect_cant_read() (+1 more)

### Community 221 - "text.rs"
Cohesion: 0.27
Nodes (11): decode(), decode_ntext_lossy_replaces_lone_surrogate(), decode_ntext_lossy_still_rejects_odd_length(), decode_ntext_reads_utf16_payload(), decode_ntext_rejects_odd_byte_length(), decode_ntext_strict_rejects_lone_surrogate(), decode_null_when_ptr_len_zero(), decode_text_lossy_replaces_invalid_code_page_bytes() (+3 more)

### Community 222 - "connImport.test.ts"
Cohesion: 0.15
Nodes (9): dupeOf(), hostKey(), ImportResult, MISSING_LABEL, MissingField, INFISICAL_JSON, INFISICAL_TSV, invariants() (+1 more)

### Community 227 - "serialize"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 228 - "bulk_load.rs"
Cohesion: 0.14
Nodes (4): BulkLoadRequest<'a, S>, money_columns(), NullIo, send_rolls_back_partial_row_on_encode_error()

### Community 231 - "to_sql.rs"
Cohesion: 0.08
Nodes (7): BatchRequest, BatchRequest<'a>, encode_is_byte_exact(), decode(), decode_null_when_length_zero(), decode_reorders_guid_byte_groups(), invalid_guid_length_is_protocol_error()

### Community 232 - "catalog.rs"
Cohesion: 0.22
Nodes (10): columns_of(), CqlCol, open_info(), primary_key(), query_rows(), schema_objects(), schema_of(), shown() (+2 more)

### Community 239 - "DbState"
Cohesion: 0.05
Nodes (15): DbState, ALL, Cassandra, Clickhouse, Driver, Duckdb, ELASTIC, Mongo (+7 more)

### Community 240 - "run"
Cohesion: 0.18
Nodes (11): race(), arg_text(), c(), console_history_masks_passwords(), line_text(), reader(), run(), Step (+3 more)

### Community 245 - "ping"
Cohesion: 0.42
Nodes (3): ok(), ping(), ping_answers()

### Community 246 - "nothing_is_sent_without_an_app"
Cohesion: 0.43
Nodes (6): log(), nothing_is_sent_without_an_app(), on(), sent(), start(), Started

### Community 247 - "PagingState"
Cohesion: 0.38
Nodes (4): DbState, heartbeat(), PageKey, Pages

### Community 248 - "token_order.rs"
Cohesion: 0.36
Nodes (6): consumes_exactly_declared_length(), decodes_column_indexes(), decodes_empty(), rejects_length_longer_than_content(), rejects_odd_length(), TokenOrder

### Community 255 - "Who"
Cohesion: 0.24
Nodes (7): a_dropped_call_waits_for_stopped(), again(), in_flight(), scope(), Who, App, You

### Community 257 - "OptionFlag1"
Cohesion: 0.22
Nodes (9): OptionFlag1, BcpDumploadOff, BigEndian, CharsetEBDDIC, FloatND5000, FloatVax, InitDbFatal, LangChangeWarn (+1 more)

### Community 259 - "SqlBulkCopyOption"
Cohesion: 0.33
Nodes (6): SqlBulkCopyOption, CheckConstraints, FireTriggers, KeepIdentity, KeepNulls, TableLock

### Community 261 - "OptionFlag2"
Cohesion: 0.22
Nodes (9): OptionFlag2, CacheConnect, InitLangFatal, IntegratedSecurity, OdbcDriver, TransBoundary, UserTypeRemUser, UserTypeServer (+1 more)

### Community 263 - "Rows"
Cohesion: 0.25
Nodes (4): Rows, AsWritten, Console, Page

### Community 266 - "db/clickhouse.rs"
Cohesion: 0.06
Nodes (42): Answer, bare(), ChErr, Lost, Other, Server, CHOpen, .ENGINES (+34 more)

### Community 267 - "encode"
Cohesion: 0.25
Nodes (7): encode(), encode_binary_at_max_payload(), encode_binary_over_max_payload_errors(), encode_string_at_max_payload(), encode_string_over_max_payload_errors(), round_trip_null(), xml_is_rejected()

### Community 269 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, tauri, typecheck

### Community 296 - "UpdateChip"
Cohesion: 0.43
Nodes (3): UpdateChip(), UpdateState, Updates

### Community 297 - ".decode"
Cohesion: 0.33
Nodes (4): decode_all_ones_column_count_yields_empty(), text_column_reads_table_name_parts(), TokenColMetaData<'static>, zero_columns_yields_empty()

### Community 298 - "decode"
Cohesion: 0.40
Nodes (4): decode(), decode_invalid_length_errors(), decode_money_arm(), decode_smallmoney_arm()

### Community 299 - "ColumnEditor.tsx"
Cohesion: 0.06
Nodes (79): sql-formatter, ColumnEditor(), LABEL, plural(), highlightJson(), highlightPlain(), useEditTarget(), alterStatements() (+71 more)

### Community 301 - "decode_numeric"
Cohesion: 0.67
Nodes (3): decode_numeric(), read_bytes(), read_collation()

### Community 304 - "AGENTS.md"
Cohesion: 0.33
Nodes (5): AGENTS.md, Implementation work: parallel agents, never one long agent, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component

### Community 305 - "[0.1.1] - 2026-11-20"
Cohesion: 0.50
Nodes (4): [0.1.1] - 2026-11-20, Added, Changed, Fixed

### Community 306 - "[0.1.2] - 2026-11-25"
Cohesion: 0.50
Nodes (4): [0.1.2] - 2026-11-25, Added, Changed, Fixed

## Knowledge Gaps
- **275 isolated node(s):** `RoundTripTimeout<'a>`, `Cancelled`, `Eof`, `Pending`, `BigBinary` (+270 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1753 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **126 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ColumnData` connect `ColumnData` to `SqlTableDataRow`, `Row`, `column_data.rs`, `Numeric`, `rpc_request.rs`, `TokenRow`, `tiberius/src/lib.rs`, `encode`, `round_trip`, `sql_variant.rs`, `token_col_metadata.rs`, `tds/time.rs`, `token_return_value.rs`, `decode`, `decode_numeric`, `stream/command.rs`, `super`, `row.rs`, `numeric.rs`, `decode_wire`, `text.rs`, `bulk_load.rs`, `from_sql.rs`, `to_sql.rs`, `type_info_tvp.rs`, `money.rs`, `tiberius/src/lib.rs`, `tiberius/src/lib.rs`, `Encode`, `Client<S>`, `chrono.rs`, `time/time.rs`?**
  _High betweenness centrality (0.029) - this node is a cross-community bridge._
- **Are the 111 inferred relationships involving `DbState` (e.g. with `open_info()` and `schema_objects()`) actually correct?**
  _`DbState` has 111 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RoundTripTimeout<'a>`, `Cancelled`, `Eof` to the rest of the system?**
  _275 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `run` be split into smaller, more focused modules?**
  _Cohesion score 0.07372229760289462 - nodes in this community are weakly interconnected._
- **Why does `IntoRow` connect `TokenRow` to `tiberius/src/lib.rs`, `tiberius/src/lib.rs`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._
- **Should `ResultGrid.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08350951374207188 - nodes in this community are weakly interconnected._
- **Why does `DbState` connect `DbState` to `run`, `RestClient`, `db/clickhouse.rs`, `rest.rs`, `connect`, `save`, `schema.rs`, `guard.rs`, `PageErr`, `pools.rs`, `db.rs`, `QOpen`, `db/cassandra.rs`, `table_info`, `duckdb/tests.rs`, `qdrant.rs`, `EOpen`, `db/mssql.rs`, `pools.rs`, `catalog.rs`, `elastic.rs`, `crdb.rs`, `Beat`?**
  _High betweenness centrality (0.016) - this node is a cross-community bridge._