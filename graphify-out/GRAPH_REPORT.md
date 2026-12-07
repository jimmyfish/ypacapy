# Graph Report - ypacapy  (2026-12-07)

## Corpus Check
- 313 files · ~973,274 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 59 file(s) not represented in the graph (top: .css 53, (none) 4, .lock 1)

## Summary
- 6798 nodes · 17077 edges · 347 communities (212 shown, 135 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 984 edges (avg confidence: 0.76)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `0ea12876`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- ColumnData
- Console
- column_data.rs
- from_sql.rs
- mssql/run.rs
- Numeric
- App.tsx
- certs.rs
- with
- redis_cli.rs
- build-window.mjs
- Config
- exec
- QueryStream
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
- esreq.ts
- SqlReadBytes
- store.rs
- src/auth.rs
- save
- schema.rs
- guard.rs
- Engine
- default.json
- conns.rs
- ImportModal.tsx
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
- Sidebar.tsx
- login.rs
- elastic.sh
- [Unreleased]
- bufmut
- DiagramPane.tsx
- mongo_shell.rs
- row.rs
- EOpen
- TODO: Windows build (.msi / NSIS .exe)
- numeric.rs
- Phase 1: usable build
- smol.rs
- DocCards.tsx
- jdbc.rs
- encode.rs
- tiberius/src/lib.rs
- decode_wire
- native_tls_stream.rs
- pre_login.rs
- State
- ResultGrid.tsx
- Kind
- tls.rs
- Log
- Context
- iterator_ext.rs
- BytesMutWithTypeInfo<'a>
- trimmed
- db/tests.rs
- Connection<S>
- check.yml
- crdb.rs
- Ask.tsx
- Client<S>
- elastic.rs
- run
- token_tab_name.rs
- ColumnType
- SmallDateTime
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
- bson.ts
- guard/clickhouse.rs
- Collation
- chrono.rs
- time/time.rs
- src/query.rs
- AuthMethod
- db/mssql.rs
- ConfigString
- TokenDone
- docEdit.ts
- Row
- CErr
- token_error.rs
- Encode
- TokenRow
- .finish
- token_return_value.rs
- rest.rs
- GuardState
- transaction_manager.rs
- token_feature_ext_ack.rs
- guard/duckdb.rs
- net.rs
- classify
- SOpen
- tauri.windows.conf.json
- token_env_change.rs
- themes.ts
- token_fed_auth_info.rs
- stream/token.rs
- ado_parser.rs
- token_login_ack.rs
- config.rs
- token_col_info.rs
- client.rs
- guard/cassandra.rs
- migrate.rs
- redis.rs
- serialize
- linux-keychain-test.sh
- connImport.ts
- run_on
- Poll
- decode.rs
- result.rs
- context.rs
- Approval
- pools.rs
- db.rs
- AboutModal.tsx
- console.rs
- duckdb/values.rs
- redis/tests.rs
- Tiberius
- RpcProcId
- src-tauri/src/lib.rs
- types.ts
- TlsStream<S>
- stream/command.rs
- table_info
- bulk_load.rs
- UpdateChip.tsx
- duckdb/tests.rs
- Tok
- macros.rs
- dependencies
- SettingsState
- DocCards
- token_session_state.rs
- YPACAPY-PATCH.md
- token_info.rs
- SslMode
- [0.1.4] - 2026-11-30
- Changelog
- string.rs
- UpdateChip
- text.rs
- PageErr
- SecurityLevel
- qdrant.sh
- catalog.rs
- .bulk_insert_with_options
- DbState
- save_settings
- Beat
- run
- codec.rs
- AdoNetConfig
- Flag
- nothing_is_sent_without_an_app
- Consistency
- .server
- scripts
- BatchRequest<'a>
- db/clickhouse.rs
- PagingState
- Who
- ResultCells.tsx
- ConsoleLog
- LegacyGuard
- ParseError
- AGENTS.md
- ColumnEditor.tsx
- [0.1.1] - 2026-11-20
- [0.1.2] - 2026-11-25
- ShortReply
- a_dropped_call_waits_for_stopped
- datetimeoffsetn.rs
- load
- .from_ado_string
- TokenAltRow<'a>
- Reply
- SqlRun
- SqlBulkCopyOption
- MaybeTlsStream
- SearchAuth
- TlsMode

## God Nodes (most connected - your core abstractions)
1. `ColumnData` - 147 edges
2. `DbState` - 139 edges
3. `ReceivedToken` - 79 edges
4. `Config` - 76 edges
5. `test_round_trip()` - 76 edges
6. `useStore` - 75 edges
7. `State` - 74 edges
8. `SqlReadBytes` - 74 edges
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
- `close()` --references--> `DbState`  [INFERRED]
  src-tauri/src/db/rest.rs → src-tauri/src/db.rs

## Import Cycles
- 1-file cycle: `src-tauri/vendor/tiberius/src/lib.rs -> src-tauri/vendor/tiberius/src/lib.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/command.rs -> src-tauri/vendor/tiberius/src/command.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/numeric.rs -> src-tauri/vendor/tiberius/src/tds/numeric.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/to_sql.rs -> src-tauri/vendor/tiberius/src/to_sql.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client.rs -> src-tauri/vendor/tiberius/src/client.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/error.rs -> src-tauri/vendor/tiberius/src/error.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/auth.rs -> src-tauri/vendor/tiberius/src/client/auth.rs`
- 1-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/auth.rs`
- 1-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs -> src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs`
- 1-file cycle: `src-tauri/src/guard/tokens.rs -> src-tauri/src/guard/tokens.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/sql_read_bytes.rs -> src-tauri/vendor/tiberius/src/sql_read_bytes.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/config/ado_parser.rs -> src-tauri/vendor/tiberius/src/client/config/ado_parser.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/tokens.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/mssql.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/guard.rs -> src-tauri/src/auth.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`

## Communities (347 total, 135 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.09
Nodes (29): canonical(), client_options(), code_name(), coll_text(), collections(), CollInfo, connect(), database_of() (+21 more)

### Community 1 - "ColumnData"
Cohesion: 0.05
Nodes (31): &'a str, &'a [u8], &'a XmlData, FromSql, column_data_from_sql_clones_by_reference(), column_data_from_sql_owned_passes_through(), ColumnData, ColumnData<'a> (+23 more)

### Community 3 - "Console"
Cohesion: 0.07
Nodes (14): address(), client(), Console, .KINDS, err_text(), lost(), open_info(), Refused (+6 more)

### Community 4 - "column_data.rs"
Cohesion: 0.04
Nodes (90): binary_with_varlen_bigbinary(), binary_with_varlen_bigvarbin(), bit_with_fixedlen_bit(), bit_with_varlen_bit(), column_data_into_sql_passes_through(), column_data_to_sql_clones_by_reference(), Binary, Bit (+82 more)

### Community 5 - "from_sql.rs"
Cohesion: 0.10
Nodes (10): binary_owned_and_borrowed_slice(), binary_wrong_variant_errors(), FromSqlOwned, String, string_owned_and_borrowed_str(), string_wrong_variant_errors(), Vec<u8>, xml_data_owned_and_borrowed() (+2 more)

### Community 6 - "mssql/run.rs"
Cohesion: 0.11
Nodes (16): is_lost(), Batches, columns_of(), connect_failed(), Gathered, NO_ORDER, NoNextPage, Page (+8 more)

### Community 7 - "Numeric"
Cohesion: 0.11
Nodes (18): DateTime2, datetime2_with_varlen_datetimen(), decode_udt_type_info(), decode_varlen_sized_precision_unsupported_errors(), encode_with_ti(), none_datetime2_with_varlen_datetimen(), none_numeric_with_varlen_money(), numeric_rescale_up_large_value_overflow_errors() (+10 more)

### Community 8 - "App.tsx"
Cohesion: 0.04
Nodes (68): @tauri-apps/api, zustand, App(), AppStrip(), closeTabOrModal(), ConnWork(), openSettings(), SIDEBAR_DEFAULT (+60 more)

### Community 9 - "certs.rs"
Cohesion: 0.11
Nodes (34): ExtraCa, Bundle, File, bom_prefixed_pem_still_parses(), certs_from_bundle(), certs_from_bundle_garbage_pem_errors(), certs_from_bundle_sniffs_der(), certs_from_bundle_sniffs_pem_and_reads_all() (+26 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (45): needs, runs-on, steps, strategy, outputs, runs-on, steps, GITHUB_TOKEN (+37 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.09
Nodes (32): classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W, Kind (+24 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.10
Nodes (44): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+36 more)

### Community 13 - "Config"
Cohesion: 0.06
Nodes (5): Config, ConfigBuilder, get_packet_size_reflects_the_set_value(), lossy_collation_decoding_defaults_to_false_and_roundtrips(), EncryptionLevel

### Community 14 - "exec"
Cohesion: 0.13
Nodes (16): Args, collect(), exec(), exec_db(), ExecErr, Mongo, Usage, explain() (+8 more)

### Community 15 - "QueryStream"
Cohesion: 0.12
Nodes (6): page_notes_count_pages_from_one(), QueryStream, QueryStream<'a>, StreamNote, Info, RowCount

### Community 16 - "connect"
Cohesion: 0.14
Nodes (13): client(), connect(), db_of(), DbState, err_text(), heartbeat(), lost(), open_info() (+5 more)

### Community 17 - "guard/mssql.rs"
Cohesion: 0.12
Nodes (18): Batch, calls_procedure(), classify(), go_batches(), kinds(), local(), local_target(), one_batch() (+10 more)

### Community 18 - "pages.yml"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 19 - "sql_variant.rs"
Cohesion: 0.08
Nodes (60): check_data_len(), check_prop_bytes(), decode(), decode_bigint(), decode_bigvarchar_wrong_prop_bytes_errors(), decode_binary(), decode_binary_wrong_prop_bytes_errors(), decode_bit() (+52 more)

### Community 20 - "ypacapy"
Cohesion: 0.25
Nodes (8): <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Install, <img src="docs/assets/icons/folder-tree.svg" width="24" height="24" align="top" alt="" /> Engines, <img src="docs/assets/icons/keyboard.svg" width="24" height="24" align="top" alt="" /> Shortcuts, <img src="docs/assets/icons/shield-check.svg" width="24" height="24" align="top" alt="" /> Write guard, <img src="docs/assets/icons/sparkles.svg" width="24" height="24" align="top" alt="" /> On every connection, ypacapy

### Community 21 - "cache.yml"
Cohesion: 0.07
Nodes (28): runs-on, steps, strategy, os, runner, target, jobs, build (+20 more)

### Community 22 - "QueryResults.tsx"
Cohesion: 0.07
Nodes (74): CollectionPane(), DiagramPicker(), Box(), DocResults(), Err, FieldPath(), FindBar(), KvTable() (+66 more)

### Community 23 - "tauri.conf.json"
Cohesion: 0.07
Nodes (26): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+18 more)

### Community 24 - "token_col_metadata.rs"
Cohesion: 0.05
Nodes (37): BaseMetaDataColumn, column(), decode_all_ones_column_count_yields_empty(), display_escapes_closing_bracket_in_column_name(), display_formats_fixed_len_money_and_datetime_types(), display_formats_more_types(), display_formats_tds73_date_time_types(), display_formats_udt_and_decimaln() (+29 more)

### Community 25 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 26 - "tds/time.rs"
Cohesion: 0.08
Nodes (19): Encode, Date, date_accessor_and_new(), date_new_panics_on_overflow(), date_round_trip(), DateTime, DateTime2, datetime2_round_trip_and_accessors() (+11 more)

### Community 27 - "erd.rs"
Cohesion: 0.19
Nodes (24): add_uniques(), among(), diagram(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of() (+16 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.07
Nodes (31): attrs(), check_passphrase(), clear_passphrase(), connect(), delete(), derive(), err(), failed() (+23 more)

### Community 30 - "paths.rs"
Cohesion: 0.12
Nodes (24): read_pem(), abs_var(), APP_DIR, base64(), config_path(), config_root(), decode_base64(), env() (+16 more)

### Community 31 - "esreq.ts"
Cohesion: 0.15
Nodes (21): isObj(), bodyLine(), ES_DOCS, esAskWords(), esc(), esRequestAt(), esWriteTitle(), flatten() (+13 more)

### Community 32 - "SqlReadBytes"
Cohesion: 0.05
Nodes (8): SqlReadBytes, decode(), decode_datetime_round_trip(), decode_null_dispatches_on_len(), decode_smalldatetime_round_trip(), invalid_rlen_len_combo_is_protocol_error(), decode(), null_decodes_as_i32_none()

### Community 33 - "store.rs"
Cohesion: 0.16
Nodes (14): remember(), sql_rows(), clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved() (+6 more)

### Community 34 - "src/auth.rs"
Cohesion: 0.17
Nodes (19): approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner(), available(), disable_passphrase(), evaluate(), lock_protect() (+11 more)

### Community 35 - "save"
Cohesion: 0.08
Nodes (20): apply_edits(), exec(), Applied, Done, Failed, Miss, TimedOut, apply() (+12 more)

### Community 36 - "schema.rs"
Cohesion: 0.11
Nodes (17): affected_line(), catalog(), cell(), default_sql(), hex_upper(), is_pk(), list_of(), OBJ (+9 more)

### Community 37 - "guard.rs"
Cohesion: 0.09
Nodes (18): BIG_LIMIT, classify(), classify_one(), classify_stmt(), dialect(), is_query(), is_show(), kind_of() (+10 more)

### Community 38 - "Engine"
Cohesion: 0.08
Nodes (20): Engine, Cassandra, Clickhouse, Cockroach, Duckdb, Elasticsearch, Mariadb, Mongo (+12 more)

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.20
Nodes (22): clean_group(), conn(), ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection(), duplicate_connection(), find() (+14 more)

### Community 41 - "ImportModal.tsx"
Cohesion: 0.18
Nodes (13): countTitle(), EyeBtn(), fromLabel(), ImportList(), ImportModal(), ImportNothing(), keyOf(), lineText() (+5 more)

### Community 42 - "SettingsModal.tsx"
Cohesion: 0.04
Nodes (120): react, react-dom, @tauri-apps/plugin-dialog, CONN_TABS, ConnectForm(), ConnectProps, ConnTab, ImpField (+112 more)

### Community 43 - "QueryStream"
Cohesion: 0.12
Nodes (27): collect(), collect_propagates_errors(), collect_results(), columns(), leading_row_is_not_discarded(), meta(), metadata_without_rows_yields_one_empty_result_set(), multiple_empty_result_sets_are_preserved() (+19 more)

### Community 44 - "package.json"
Cohesion: 0.13
Nodes (19): devDependencies, @tauri-apps/cli@^2.0.0, @types/react@^18.3.11, @types/react-dom@^18.3.1, typescript@^5.6.3, vite@^5.4.10, @vitejs/plugin-react@^4.3.2, name (+11 more)

### Community 47 - "connection.rs"
Cohesion: 0.05
Nodes (24): bulk_send_rejects_poisoned_connection(), cancel_request_rejects_poisoned_connection(), check_tls_backend_available(), command_timeout_does_not_bound_the_connect_handshake(), connect_honors_handshake_timeout_without_tls(), connect_times_out_when_server_stalls_after_tcp(), connect_without_handshake_timeout_does_not_time_out(), ensure_not_poisoned_ok_when_clean() (+16 more)

### Community 48 - "QOpen"
Cohesion: 0.11
Nodes (5): QOpen, .ENGINES, .KINDS, .PING, server_line()

### Community 51 - "db/cassandra.rs"
Cohesion: 0.12
Nodes (12): cl_name(), connect(), consistency_of(), COpen, is_system(), KEPT_PAGES, local(), open_in() (+4 more)

### Community 52 - "cassandra/run.rs"
Cohesion: 0.14
Nodes (16): applied_note(), Gathered, logged_batch_note(), page(), read_page(), run(), run_error(), run_on() (+8 more)

### Community 53 - "sql_read_bytes.rs"
Cohesion: 0.05
Nodes (22): bulk_read_appends_to_existing_buffer(), bulk_read_matches_source_across_packet_boundaries(), bulk_read_over_large_len_reserves_at_most_one_window(), bulk_read_truncated_value_is_unexpected_eof(), bulk_read_windows_when_len_exceeds_cap(), bulk_read_zero_len_is_noop(), BytesMut, BytesMutReader (+14 more)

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
Cohesion: 0.16
Nodes (5): NoCheck, Verify, default_verifier_rejects_untrusted_certificate(), NoCertVerifier, supported_verify_schemes_are_stable()

### Community 63 - "qdrant.rs"
Cohesion: 0.10
Nodes (43): coll_path(), dim_of(), errors_and_titles(), info_of(), Mode, Browse, Similar, Vector (+35 more)

### Community 64 - "duckdb/run.rs"
Cohesion: 0.11
Nodes (18): capitalise(), Answer, Count, Done, Rows, bare(), DkErr, missing_extension() (+10 more)

### Community 65 - "crdb.rs"
Cohesion: 0.07
Nodes (24): retry(), infos(), Note, NoteKind, Err, Info, Note, Print (+16 more)

### Community 66 - "es_req.rs"
Cohesion: 0.08
Nodes (37): .EXAMPLES, .EXAMPLES, bulk_bodies_are_one_object_per_line(), comment(), ES_EXAMPLES, Examples, is_final(), Kind (+29 more)

### Community 67 - "Sidebar.tsx"
Cohesion: 0.05
Nodes (59): LABEL, LinkBar(), LinkNote(), Mark(), SideLink(), TabLink(), useLink(), Keys() (+51 more)

### Community 68 - "login.rs"
Cohesion: 0.06
Nodes (48): debug_redacts_fed_auth_token(), debug_redacts_login_password(), encode_round_trips_integrated_security_bytes(), encode_to_boxed_slice_returns_exact_len_that_round_trips(), encoded_len_matches_actual_output_length(), FED_AUTH_LIBRARYSECURITYTOKEN, fed_auth_token_encode_path_produces_correct_output(), fed_auth_without_nonce_round_trips() (+40 more)

### Community 69 - "elastic.sh"
Cohesion: 0.83
Nodes (3): bulk(), es(), elastic.sh script

### Community 70 - "[Unreleased]"
Cohesion: 0.50
Nodes (4): Added, Changed, Fixed, [Unreleased]

### Community 71 - "bufmut"
Cohesion: 0.04
Nodes (58): IntoSqlReadBytes, BatchRequest, decode(), decode(), decode_invalid_length_errors(), decode_nonzero_byte_is_true(), decode_zero_byte_is_false(), decode() (+50 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.05
Nodes (64): blobBase64(), CODE, CodeDialog(), ImageDialog(), palette(), Box, BoxItem, clampZoom() (+56 more)

### Community 73 - "mongo_shell.rs"
Cohesion: 0.12
Nodes (26): Call, Command, command_kind(), date(), describe(), err(), errors_point_at_the_place(), guard_kinds() (+18 more)

### Community 74 - "row.rs"
Cohesion: 0.14
Nodes (31): builder_binary_round_trip(), builder_bool_round_trip(), builder_by_index_and_by_name_agree(), builder_column_metadata_preserved(), builder_datetime_variants_round_trip_raw_cells(), builder_duplicate_column_names_resolve_to_first_by_name(), builder_empty_column_name_and_raw_prefix_only_lookup(), builder_empty_row_has_no_cells_or_columns() (+23 more)

### Community 75 - "EOpen"
Cohesion: 0.11
Nodes (5): EOpen, .ENGINES, .KINDS, .PING, Http

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "numeric.rs"
Cohesion: 0.08
Nodes (16): calculates_precision_correctly(), decode_accepts_magnitude_at_i128_max_but_rejects_beyond(), decode_d128_keeps_high_and_low_words(), decode_rejects_invalid_sign_and_length(), decode_rejects_len17_magnitude_over_i128_max(), decode_zero_length_is_none(), display_and_debug(), encode_byte_layout_matches_length_bucket() (+8 more)

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 79 - "smol.rs"
Cohesion: 0.10
Nodes (11): get_port_from_sql_browser_reply(), connect_addr(), TcpStream, SqlBrowser, SSRP_CLIENT_UNICAST, SSRP_REPLY_BUF_LEN, SSRP_TIMEOUT_MS, connect_addr() (+3 more)

### Community 80 - "DocCards.tsx"
Cohesion: 0.13
Nodes (15): CardExtra, line(), DocEdit, EMPTY, isContainer(), live(), Mode, Peek() (+7 more)

### Community 81 - "jdbc.rs"
Cohesion: 0.05
Nodes (6): JdbcConfig, server_parsing_no_browser(), server_parsing_no_jdbc_no_browser(), server_parsing_with_browser(), server_parsing_with_browser_and_port(), ServerDefinition

### Community 82 - "encode.rs"
Cohesion: 0.27
Nodes (9): encode_all_headers_tx(), encode_all_headers_tx_is_byte_exact(), encode_b_varchar(), encode_b_varchar_accepts_255_units(), encode_b_varchar_empty_writes_zero_length(), encode_b_varchar_is_byte_exact(), encode_b_varchar_rejects_256_units(), encode_writes_header_and_payload_to_dst() (+1 more)

### Community 83 - "tiberius/src/lib.rs"
Cohesion: 0.21
Nodes (11): components_are_combined_with_or_not_xor(), encode_driver_version(), get_driver_version(), get_driver_version_encodes_the_crate_version(), non_numeric_components_contribute_zero(), packs_each_component_into_its_own_byte(), shift_moves_components_left_not_right(), TokenAltRow (+3 more)

### Community 86 - "decode_wire"
Cohesion: 0.28
Nodes (15): bigvarchar_keeps_codepage_decoding_even_when_lossy(), decode_wire(), decoded_string(), nchar_rejects_lone_surrogates_by_default(), nchar_replaces_lone_surrogates_when_lossy(), ntext_rejects_lone_surrogates_by_default(), ntext_replaces_lone_surrogates_when_lossy(), ntext_wire() (+7 more)

### Community 88 - "native_tls_stream.rs"
Cohesion: 0.10
Nodes (20): ClientCertificate, ClientCertSource, CertAndKey, Pkcs12, create_tls_stream(), crt_extension_rejected_as_key(), identity(), invalid_der_extra_ca_names_source() (+12 more)

### Community 89 - "pre_login.rs"
Cohesion: 0.09
Nodes (33): Result, reorder_bytes(), reorder_bytes_is_its_own_inverse(), reorder_bytes_swaps_the_guid_groups(), ActivityId, decode_accepts_zero_length_threadid(), decode_reads_nonce_option(), decode_rejects_invalid_encryption_value() (+25 more)

### Community 91 - "ResultGrid.tsx"
Cohesion: 0.06
Nodes (52): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, BoxMenu() (+44 more)

### Community 92 - "Kind"
Cohesion: 0.10
Nodes (20): is_final(), Kind, .ALL, Alter, ClusterSetting, CopyTo, Create, Delete (+12 more)

### Community 93 - "tls.rs"
Cohesion: 0.16
Nodes (8): CapturingStream, MaybeTlsStream<S>, MockStream, non_prelogin_packet_type_is_rejected(), poll_header(), poll_write_then_flush_frames_a_prelogin_packet(), prelogin_length_shorter_than_header_is_rejected(), TlsPreloginWrapper<S>

### Community 94 - "Log"
Cohesion: 0.25
Nodes (5): Log, ok(), ping(), ping_answers(), unpark()

### Community 95 - "Context"
Cohesion: 0.10
Nodes (7): AnswerPreloginThenSilent, FailingIo, NullIo, SilentServer, TDS_ALPN_PROTOCOL_NAME, FeatureLevel, Context

### Community 96 - "iterator_ext.rs"
Cohesion: 0.15
Nodes (5): collect_from(), IteratorJoin, join_interleaves_separator_between_elements(), join_single_element_has_no_separator(), T

### Community 98 - "trimmed"
Cohesion: 0.22
Nodes (13): config(), dial(), test(), attention_stops_a_running_batch(), catalog_checks(), catalog_reads_the_seed(), conn(), plan() (+5 more)

### Community 99 - "db/tests.rs"
Cohesion: 0.10
Nodes (25): first(), mysql_default(), PG_ROUTINES, schema_objects(), sqlx_schema_objects(), sqlx_table_columns(), sqlx_table_info(), table_catalog() (+17 more)

### Community 100 - "Connection<S>"
Cohesion: 0.09
Nodes (5): emit(), bulk_write_clears_poison_on_success(), bulk_write_failure_leaves_connection_poisoned(), connection_over(), Connection<S>

### Community 101 - "check.yml"
Cohesion: 0.07
Nodes (32): runs-on, steps, strategy, concurrency, cancel-in-progress, group, defaults, run (+24 more)

### Community 102 - "crdb.rs"
Cohesion: 0.08
Nodes (16): cockroach_runs(), crdb(), RETRY, SESSION_ID, TABLES, Open, cancel_sql(), Exec (+8 more)

### Community 103 - "Ask.tsx"
Cohesion: 0.05
Nodes (55): lucide-react, Actions(), Alt(), ConfirmAsk(), Effects(), GuardAsk(), Ico(), ICONS (+47 more)

### Community 105 - "elastic.rs"
Cohesion: 0.11
Nodes (30): base_url(), buckets(), cat_table(), cloud_ids_point_at_the_cluster(), cloud_url(), elastic_live(), errors_read_like_dev_tools(), es_count() (+22 more)

### Community 106 - "run"
Cohesion: 0.19
Nodes (19): reader(), run(), TYPE_WORDS, Value, cell(), col(), entries(), escaped() (+11 more)

### Community 107 - "token_tab_name.rs"
Cohesion: 0.20
Nodes (9): decode_reads_length_prefixed_payload(), parse_empty_payload(), parse_multiple_tables(), parse_non_ascii_name_reads_both_bytes_of_each_unit(), parse_single_multipart_table(), parse_zero_length_part_at_buffer_end(), TableName, TokenTabName (+1 more)

### Community 108 - "ColumnType"
Cohesion: 0.05
Nodes (37): column_new_and_accessors(), column_type_from_xml_and_udt_type_info(), ColumnType, BigBinary, BigChar, BigVarBin, BigVarChar, Bitn (+29 more)

### Community 109 - "SmallDateTime"
Cohesion: 0.10
Nodes (18): Encoding, bigchar_encode_missing_collation_errors(), bigchar_too_long_errors(), bigchar_unrepresentable_character_errors(), binary_too_long_errors(), datetime2_to_datetime(), datetime2_to_datetime_conversion(), decode_code_page() (+10 more)

### Community 110 - "values.rs"
Cohesion: 0.19
Nodes (13): big_numbers_keep_every_digit(), times_read_as_cqlsh_writes_them(), big_int(), cell(), date(), decimal(), duration(), json() (+5 more)

### Community 111 - "type_info_tvp.rs"
Cohesion: 0.23
Nodes (12): encode_accepts_max_length_type_name(), encode_rejects_over_long_type_name(), encodes_metadata_and_row_data(), encodes_tvp_header_and_null_metadata(), fixed_to_var_len(), rewrites_all_fixed_len_variants(), rewrites_fixed_len_to_nullable_var_len(), splits_schema_qualified_type_name() (+4 more)

### Community 112 - "rustls_tls_stream.rs"
Cohesion: 0.07
Nodes (45): RootSource, Native, WebpkiRoots, TrustConfig, build_trust_store(), build_trust_store_accepts_multi_cert_ca_file(), build_trust_store_accumulates_multiple_extra_cas(), build_trust_store_augments_system_roots_with_custom_ca() (+37 more)

### Community 113 - "run_log.rs"
Cohesion: 0.15
Nodes (14): Collected, End, Cancelled, Done, Failed, entries(), Finished, one_entry_per_statement() (+6 more)

### Community 114 - "Packet"
Cohesion: 0.24
Nodes (7): Decode, decode_splits_header_and_remaining_payload(), encode_patches_total_length_into_header(), extend_by_value_and_by_ref_append_to_payload(), into_parts_returns_header_and_payload(), is_last_reflects_end_of_message_status(), Packet

### Community 115 - "TypeInfo"
Cohesion: 0.11
Nodes (26): date_typeinfo_round_trips_without_scale_byte(), decode_accepts_precision_38_and_scale_below_precision(), decode_accepts_scale_equal_to_precision(), decode_intn_reads_one_byte_length(), decode_rejects_invalid_type_byte(), decode_rejects_out_of_range_precision_scale(), decode_rejects_scale_greater_than_precision(), decode_timen_reads_one_byte_scale() (+18 more)

### Community 116 - "money.rs"
Cohesion: 0.12
Nodes (32): decode(), decode_bytes(), decode_bytes_invalid_length_panics(), decode_bytes_scaled(), decode_invalid_length_errors(), decode_money_arm(), decode_smallmoney_arm(), encode() (+24 more)

### Community 117 - "tiberius/src/lib.rs"
Cohesion: 0.09
Nodes (21): bind_table_uses_the_rows_db_type(), bind_table_with_dbtype_uses_the_explicit_db_type(), C, Command, Command<'a>, CommandParam, CommandParamData, Scalar (+13 more)

### Community 119 - "tiberius/src/lib.rs"
Cohesion: 0.11
Nodes (13): basic_container_operations(), decode_nbc_before_colmetadata_is_protocol_error(), decode_nbc_uses_bitmap_for_nulls(), decode_reads_columns_from_cached_meta(), encode_matching_columns_round_trip(), into_iter_yields_owned_values(), partial_row_can_be_rolled_back_on_encode_error(), row_before_colmetadata_is_protocol_error() (+5 more)

### Community 120 - "Encode"
Cohesion: 0.11
Nodes (10): decode(), decode_null_xml(), decode_present_xml(), encode_writes_plp_header_and_backpatches_length(), xml_data_with_schema(), xml_data_without_schema(), xml_schema_accessors(), xml_schema_eq_and_clone() (+2 more)

### Community 121 - "bson.ts"
Cohesion: 0.25
Nodes (18): cellText(), cellValue(), docsToSet(), iso(), key(), NUM, numText(), Obj (+10 more)

### Community 122 - "guard/clickhouse.rs"
Cohesion: 0.35
Nodes (9): classify(), clickhouse_statements_by_kind(), has_words(), lead(), limit_by_words(), names(), own_kinds(), the_row_limit_reaches_queries_the_dialect_cant_read() (+1 more)

### Community 123 - "Collation"
Cohesion: 0.16
Nodes (15): accessors_split_info_and_sort_id(), Collation, derives_eq_and_copy(), display_falls_back_to_none_on_unknown(), display_uses_encoding_name(), encoding_from_lcid_when_sort_id_zero(), encoding_from_sort_id_when_present(), encoding_unknown_lcid_errors() (+7 more)

### Community 124 - "chrono.rs"
Cohesion: 0.09
Nodes (11): from_days(), from_days_out_of_range_errors(), from_mins(), from_mins_converts(), from_sec_fragments(), from_sec_fragments_converts(), to_days(), to_sec_fragments() (+3 more)

### Community 125 - "time/time.rs"
Cohesion: 0.11
Nodes (20): date_from_sql_and_back(), datetime_before_1900_decodes(), from_days(), from_days_handles_negative_offsets(), from_days_out_of_range_errors(), from_sec_fragments(), from_sec_fragments_converts(), from_secs() (+12 more)

### Community 126 - "src/query.rs"
Cohesion: 0.13
Nodes (8): Client, a_generated_list_matches_the_number_of_bound_parameters(), binding_an_empty_iterator_binds_nothing(), binding_an_iterator_counts_every_item(), placeholders_have_no_trailing_separator(), Query, Query<'a>, .MAX_PARAMETERS

### Community 127 - "AuthMethod"
Cohesion: 0.11
Nodes (12): aad_token_exposes_the_right_value(), AuthMethod, AADToken, Integrated, None, SqlServer, Windows, secret_from_string() (+4 more)

### Community 128 - "db/mssql.rs"
Cohesion: 0.12
Nodes (9): ATTENTION_WAIT, CLIENTS, connect_err(), ms_err(), msg_head(), open_info(), r_or(), Rows (+1 more)

### Community 129 - "ConfigString"
Cohesion: 0.17
Nodes (7): config_builder_constructs_config(), config_builder_roundtrips_via_from(), config_direct_setters_populate_fields(), config_from_builder_carries_builder_settings(), ConfigString, from_jdbc_string_parses_host_and_port(), get_hostname_in_certificate_falls_back_to_host()

### Community 130 - "TokenDone"
Cohesion: 0.10
Nodes (16): decode_final_done(), decode_reads_four_byte_rowcount_on_pre_2005_versions(), decode_single_row_display(), decode_tolerates_reserved_status_bits(), decode_with_count_and_rows(), DoneStatus, Attention, Count (+8 more)

### Community 131 - "docEdit.ts"
Cohesion: 0.19
Nodes (18): BsonType, asNew(), coll(), copyable(), EditType, fid(), Field, insertCommand() (+10 more)

### Community 132 - "Row"
Cohesion: 0.11
Nodes (11): Column, get_column_data_missing_cell_errors(), make_row(), QueryIdx, raw_identifier_column_name_matches(), Row, row_accessors(), row_into_iterator_yields_column_data() (+3 more)

### Community 133 - "CErr"
Cohesion: 0.25
Nodes (7): CErr, Db, Lost, Other, code_of(), connect_err(), says()

### Community 134 - "token_error.rs"
Cohesion: 0.13
Nodes (12): accessors(), decode_consumes_exactly_length_and_does_not_desync(), decode_error_info_body(), decode_ignores_trailing_bytes_within_declared_length(), decode_reads_full_four_byte_line_number_on_tds72_plus(), display_contains_all_fields(), ErrorInfoBody, read_b_varchar() (+4 more)

### Community 135 - "Encode"
Cohesion: 0.13
Nodes (23): encodes_max_length_param_name(), encodes_named_proc_header(), encodes_param_name_and_by_ref_flag(), named_and_by_id_differ_only_in_proc_slot(), rejects_over_long_param_name(), rejects_over_long_proc_name(), RpcOption, NoMeta (+15 more)

### Community 136 - "TokenRow"
Cohesion: 0.11
Nodes (15): A, (A, B), (A, B, C), (A, B, C, D), (A, B, C, D, E), (A, B, C, D, E, F), (A, B, C, D, E, F, G), (A, B, C, D, E, F, G, H) (+7 more)

### Community 137 - ".finish"
Cohesion: 0.15
Nodes (17): plan_limit(), plan_page(), adds_limit(), as_written(), Finish, Gathered, Gathered<X>, limited() (+9 more)

### Community 138 - "token_return_value.rs"
Cohesion: 0.40
Nodes (6): build(), decodes_non_udf_value(), decodes_udf_flag(), invalid_status_errors(), put_b_varchar(), TokenReturnValue

### Community 139 - "rest.rs"
Cohesion: 0.08
Nodes (17): cell(), close(), col_type(), heartbeat(), Http<C>, JSON, NDJSON, num() (+9 more)

### Community 140 - "GuardState"
Cohesion: 0.14
Nodes (12): Ctx, SqlRun<'a>, Approval, Confirm, Passphrase, TouchId, Ask, check() (+4 more)

### Community 141 - "transaction_manager.rs"
Cohesion: 0.15
Nodes (15): all_headers(), encode_accepts_max_length_save_name(), encode_rejects_over_long_save_name(), encodes_begin_request(), encodes_begin_request_with_name(), encodes_commit_request(), encodes_rollback_request(), encodes_save_request() (+7 more)

### Community 142 - "token_feature_ext_ack.rs"
Cohesion: 0.08
Nodes (22): FEA_EXT_FEDAUTH, FEA_EXT_TERMINATOR, MAX_TOKEN_BODY, decode_rejects_invalid_data_length(), decode_rejects_unsupported_feature(), decodes_fedauth_with_nonce(), decodes_fedauth_without_nonce(), empty_feature_list() (+14 more)

### Community 143 - "guard/duckdb.rs"
Cohesion: 0.27
Nodes (4): copies_out(), own_kind(), returns_rows(), scan()

### Community 144 - "net.rs"
Cohesion: 0.16
Nodes (11): answers(), host_names(), nodes_of(), Reach, reach_node(), REACH_WAIT, reachable(), tls_config() (+3 more)

### Community 145 - "classify"
Cohesion: 0.12
Nodes (17): big_limits_warn_above_100(), cockroach_statements(), duckdb_from_first_for_update_is_no_update(), duckdb_from_first_reads(), duckdb_from_first_writes_count(), kinds(), reads_never_ask(), strings_and_comments_do_not_count() (+9 more)

### Community 147 - "SOpen"
Cohesion: 0.17
Nodes (8): DbState, heartbeat(), io_err(), Lease, MsClient, ping(), attention(), SOpen

### Community 148 - "tauri.windows.conf.json"
Cohesion: 0.50
Nodes (3): bundle, targets, $schema

### Community 149 - "token_env_change.rs"
Cohesion: 0.10
Nodes (26): decode_begin_transaction_reads_descriptor(), decode_begin_transaction_wrong_length_errors(), decode_commit_rollback_defect_transaction(), decode_database_roundtrip(), decode_invalid_type_byte_errors(), decode_packet_size_parses_numbers(), decode_routing_reads_host_and_port(), decode_rtls_yields_change_mirror() (+18 more)

### Community 150 - "themes.ts"
Cohesion: 0.16
Nodes (22): useTheme(), CONN_HEX_BY_ID, alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME, FAMILIES (+14 more)

### Community 151 - "token_fed_auth_info.rs"
Cohesion: 0.15
Nodes (15): decode_accepts_token_length_at_maximum(), decode_consumes_exactly_token_length(), decode_reads_length_prefix_and_parses_body(), decode_rejects_body_shorter_than_token_length(), decode_rejects_oversized_token_length(), FED_AUTH_INFO_ID_SPN, FED_AUTH_INFO_ID_STSURL, ignores_unknown_info_id() (+7 more)

### Community 152 - "stream/token.rs"
Cohesion: 0.12
Nodes (35): Connection, decode_reads_all_fields_with_four_byte_line_number(), bounds_each_round_trip_not_total_enumeration(), command_timeout_fires_when_server_stalls_mid_stream(), conn_over(), deadline_resets_after_delivery_then_a_later_stall_trips(), done_token(), env_change_packet_size_above_32767_is_protocol_error() (+27 more)

### Community 153 - "ado_parser.rs"
Cohesion: 0.19
Nodes (18): ascii_control_bytes_are_not_treated_as_trim_whitespace(), brace_cannot_contain_close_brace(), braces_hold_structural_characters(), double_equals_in_key_is_a_literal_equals(), doubled_quote_embeds_the_quote(), duplicate_keys_last_wins(), empty_pairs_are_ignored(), empty_quoted_value() (+10 more)

### Community 154 - "token_login_ack.rs"
Cohesion: 0.18
Nodes (9): ack_body(), decodes_valid_ack(), invalid_tds_version_errors(), negotiated_version_is_recorded_in_context(), put_b_varchar(), read_b_varchar(), TokenLoginAck, trailing_bytes_within_declared_length_are_ignored() (+1 more)

### Community 155 - "config.rs"
Cohesion: 0.08
Nodes (44): client_cert_source_debug_formats_cert_and_key(), client_certificate_debug_redacts_pkcs12_password(), client_certificate_pkcs12_sets_bundle_source(), client_certificate_sets_cert_and_key_source(), command_timeout_defaults_to_thirty_seconds(), command_timeout_setter_roundtrips(), config_builder_covers_all_setters(), config_builder_defaults_command_timeout() (+36 more)

### Community 156 - "token_col_info.rs"
Cohesion: 0.14
Nodes (11): ColInfo, decode_col_info_advances_consumed_by_name_bytes(), decode_col_info_with_and_without_names(), decode_rejects_colname_overrunning_length(), decode_rejects_invalid_utf16_colname(), decode_rejects_truncated_entry_header(), STATUS_DIFFERENT_NAME, STATUS_EXPRESSION (+3 more)

### Community 157 - "client.rs"
Cohesion: 0.12
Nodes (29): accepts_normal_column_identifiers(), accepts_normal_identifiers(), accepts_star_and_bracketed_statement_breakers(), base_with_flags(), build_insert_bulk_sql(), build_sql_all_flags(), build_sql_combined_flags_join_in_fixed_order(), build_sql_each_flag_emits_expected_keyword() (+21 more)

### Community 158 - "guard/cassandra.rs"
Cohesion: 0.14
Nodes (25): a_batch_is_one_statement_read_inside(), after_batch_head(), batched(), batches(), classify(), cql_statements_by_kind(), ends_batch(), kinds_of() (+17 more)

### Community 159 - "migrate.rs"
Cohesion: 0.43
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 160 - "redis.rs"
Cohesion: 0.10
Nodes (17): arg_text(), KeyInfo, KeyPage, KeyRequest, read_key(), redis_key_in(), redis_key_info_in(), redis_scan_in() (+9 more)

### Community 161 - "serialize"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 163 - "connImport.ts"
Cohesion: 0.04
Nodes (100): PORTS, buildConn(), ConnOptions, draftTls(), namesApp(), optNum(), optStr(), ownFields (+92 more)

### Community 164 - "run_on"
Cohesion: 0.17
Nodes (12): fresh_id(), read_words(), size(), an_error_after_the_rows_of_a_format_of_ones_own(), ch(), ch_conn(), clickhouse_runs(), lines_become_columns_rows_and_progress() (+4 more)

### Community 167 - "decode.rs"
Cohesion: 0.26
Nodes (9): decode_complete_packet_returns_some(), decode_eof_errors_on_trailing_partial_bytes(), decode_eof_returns_some_for_complete_packet(), decode_incomplete_body_returns_none(), decode_minimal_packet_exactly_header_bytes(), decode_partial_header_returns_none(), decode_rejects_length_below_header(), full_packet_bytes() (+1 more)

### Community 168 - "result.rs"
Cohesion: 0.13
Nodes (10): command_result(), command_result_into_iter_yields_each_record_set(), command_result_scalar_accessors(), command_result_to_query_result_indexes_record_sets(), command_result_try_return_value_reads_named_out_param(), CommandResult, execute_result_into_iter_yields_each_count(), execute_result_rows_affected_preserves_order_and_values() (+2 more)

### Community 169 - "context.rs"
Cohesion: 0.13
Nodes (11): TokenColMetaData, command_timeout_defaults_to_none_and_roundtrips(), lossy_utf16_defaults_to_false_and_roundtrips(), new_has_expected_defaults(), next_packet_id_increments_and_wraps(), set_and_get_alt_meta_by_id(), set_and_get_last_meta(), set_and_get_packet_size() (+3 more)

### Community 171 - "pools.rs"
Cohesion: 0.06
Nodes (21): name(), Pool, Crdb, Lite, My, Pg, Affected, catalog() (+13 more)

### Community 172 - "db.rs"
Cohesion: 0.03
Nodes (54): BEAT_WAIT, beating(), build_info(), cancel_query(), check_schema(), close_connection(), col(), ColMeta (+46 more)

### Community 173 - "AboutModal.tsx"
Cohesion: 0.17
Nodes (19): DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line() (+11 more)

### Community 174 - "console.rs"
Cohesion: 0.16
Nodes (13): APP, Binds, AtP, Dollar, Question, binds_trail_as_a_comment(), Entry, init() (+5 more)

### Community 175 - "duckdb/values.rs"
Cohesion: 0.14
Nodes (4): options(), rows_into(), type_name(), utc()

### Community 176 - "redis/tests.rs"
Cohesion: 0.48
Nodes (6): b(), c(), console_history_masks_passwords(), prints_like_redis_cli(), reads_the_database_number(), shapes_replies_into_tables()

### Community 177 - "Tiberius"
Cohesion: 0.18
Nodes (10): Encryption (TLS/SSL), Feature flags, Goals, Integrated Authentication (TrustedConnection) on \*nix, Non-goals, Redirects, Security, Supported protocols (+2 more)

### Community 178 - "RpcProcId"
Cohesion: 0.17
Nodes (13): RpcProcId, CursorClose, CursorFetch, CursorOpen, Execute, ExecuteSQL, Prepare, PrepExec (+5 more)

### Community 179 - "src-tauri/src/lib.rs"
Cohesion: 0.13
Nodes (9): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run(), set_dev_dock_icon() (+1 more)

### Community 180 - "types.ts"
Cohesion: 0.03
Nodes (146): DoneView, KeyFolder, api, QdPointsReq, MONGO_DOCS, diagramChanged(), diagramKey(), editCount() (+138 more)

### Community 183 - "TlsStream<S>"
Cohesion: 0.19
Nodes (3): create_tls_stream(), TlsStream, TlsStream<S>

### Community 185 - "stream/command.rs"
Cohesion: 0.09
Nodes (13): command_stream(), CommandItem, Metadata, ReturnStatus, ReturnValue, Row, RowsAffected, CommandReturnValue (+5 more)

### Community 187 - "table_info"
Cohesion: 0.09
Nodes (28): read_file(), contents(), Db, DbState, DkOpen, file_of(), FILES, index_columns() (+20 more)

### Community 188 - "bulk_load.rs"
Cohesion: 0.06
Nodes (20): BulkLoadRequest<'a, S>, money_columns(), NullIo, send_rolls_back_partial_row_on_encode_error(), ColumnFlag, CaseSensitive, Computed, Encrypted (+12 more)

### Community 189 - "UpdateChip.tsx"
Cohesion: 0.20
Nodes (12): Notes(), Notes(), checkForUpdate(), hasPendingUpdate(), installUpdate(), message(), NOTE_PREFIX, noteLines() (+4 more)

### Community 190 - "duckdb/tests.rs"
Cohesion: 0.24
Nodes (8): table_columns(), table_info(), another_program_holds_it(), dk_conn(), duckdb_edits_and_diagram(), duckdb_runs(), Scratch, truthy()

### Community 191 - "Tok"
Cohesion: 0.25
Nodes (10): Lexer, Lexer<'a>, Parser, Tok, End, Ident, Num, Punct (+2 more)

### Community 192 - "macros.rs"
Cohesion: 0.40
Nodes (4): from_sql!, into_sql!, to_sql!, uint_enum!

### Community 193 - "dependencies"
Cohesion: 0.13
Nodes (15): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+7 more)

### Community 194 - "SettingsState"
Cohesion: 0.21
Nodes (3): Conn, ConnFile, SettingsState

### Community 195 - "DocCards"
Cohesion: 0.27
Nodes (14): DocCards(), card(), example(), removeUndo(), send(), fieldsOf(), changeCount(), deleteCommand() (+6 more)

### Community 199 - "token_session_state.rs"
Cohesion: 0.19
Nodes (8): decode_accepts_minimum_and_larger_lengths(), decode_length_boundary_against_max_token_body(), parse_long_state_length(), parse_rejects_oversized_state_len(), parse_rejects_state_len_exceeding_remaining(), parse_two_state_values(), SessionStateValue, TokenSessionState

### Community 205 - "token_info.rs"
Cohesion: 0.44
Nodes (5): decode_reads_full_four_byte_line_number_on_tds72_plus(), decodes_all_fields(), put_b_varchar(), put_us_varchar(), TokenInfo

### Community 206 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 208 - "[0.1.4] - 2026-11-30"
Cohesion: 0.50
Nodes (4): [0.1.4] - 2026-11-30, Added, Changed, Fixed

### Community 216 - "Changelog"
Cohesion: 0.22
Nodes (9): [0.0.1] - 2026-11-18, [0.1.0] - 2026-11-19, [0.1.3] - 2026-11-26, Added, Added, Added, Changed, Changed (+1 more)

### Community 218 - "string.rs"
Cohesion: 0.31
Nodes (9): bigvarchar_bad_shift_jis(), bigvarchar_ignores_lossy_utf16_flag(), bigvarchar_lossy_keeps_bom_looking_bytes(), bigvarchar_lossy_replaces_invalid_code_page_bytes(), bigvarchar_strict_rejects_invalid_code_page_bytes(), decode(), decode_bigvarchar_missing_collation_errors(), nvarchar_lossy_replaces_lone_surrogate() (+1 more)

### Community 220 - "UpdateChip"
Cohesion: 0.43
Nodes (3): UpdateChip(), UpdateState, Updates

### Community 221 - "text.rs"
Cohesion: 0.27
Nodes (11): decode(), decode_ntext_lossy_replaces_lone_surrogate(), decode_ntext_lossy_still_rejects_odd_length(), decode_ntext_reads_utf16_payload(), decode_ntext_rejects_odd_byte_length(), decode_ntext_strict_rejects_lone_surrogate(), decode_null_when_ptr_len_zero(), decode_text_lossy_replaces_invalid_code_page_bytes() (+3 more)

### Community 222 - "PageErr"
Cohesion: 0.23
Nodes (9): open_of(), PageErr, Box, Lost, NeedsIndex, Rejected, Server, segment() (+1 more)

### Community 224 - "SecurityLevel"
Cohesion: 0.50
Nodes (4): SecurityLevel, Low, None, Strict

### Community 232 - "catalog.rs"
Cohesion: 0.22
Nodes (10): columns_of(), CqlCol, open_info(), primary_key(), query_rows(), schema_objects(), schema_of(), shown() (+2 more)

### Community 233 - ".bulk_insert_with_options"
Cohesion: 0.22
Nodes (6): ColumnOrderHint, SortOrder, Ascending, Descending, SqlBulkCopyOptions, BulkLoadRequest

### Community 239 - "DbState"
Cohesion: 0.06
Nodes (16): DbState, ALL, Cassandra, Clickhouse, Driver, Duckdb, ELASTIC, Mongo (+8 more)

### Community 240 - "save_settings"
Cohesion: 0.40
Nodes (6): config_dir(), write_atomic(), load_settings(), read_file(), save_settings(), strip_nulls()

### Community 245 - "Beat"
Cohesion: 0.27
Nodes (5): Beat, heartbeat(), beat_pool!, sqlx_heartbeat(), start_heartbeat()

### Community 246 - "run"
Cohesion: 0.23
Nodes (8): Got, Cancelled, Done, Failed, NoConn, Refused, run(), race()

### Community 247 - "codec.rs"
Cohesion: 0.20
Nodes (7): ALL_HEADERS_LEN_TX, AllHeaderTy, QueryDescriptor, TraceActivity, TransactionDescriptor, HEADER_BYTES, PacketCodec

### Community 248 - "AdoNetConfig"
Cohesion: 0.22
Nodes (6): AdoNetConfig, AdoNetString, basic_pairs(), parse(), skip_trailing(), whitespace_between_pairs_is_ignored()

### Community 252 - "Flag"
Cohesion: 0.29
Nodes (5): Flag, Cancel, Err, Ping, Write

### Community 255 - "nothing_is_sent_without_an_app"
Cohesion: 0.33
Nodes (6): log(), nothing_is_sent_without_an_app(), on(), sent(), start(), Started

### Community 257 - "Consistency"
Cohesion: 0.33
Nodes (6): Consistency, All, LocalOne, LocalQuorum, One, Quorum

### Community 261 - ".server"
Cohesion: 0.22
Nodes (8): server_parsing_local(), server_parsing_local_no_tcp(), server_parsing_missing_key(), server_parsing_no_browser(), server_parsing_no_port(), server_parsing_no_tcp(), server_parsing_with_browser(), server_parsing_with_browser_and_port()

### Community 263 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, tauri, typecheck

### Community 266 - "db/clickhouse.rs"
Cohesion: 0.08
Nodes (28): Answer, bare(), ChErr, Lost, Other, Server, CHOpen, .ENGINES (+20 more)

### Community 267 - "PagingState"
Cohesion: 0.38
Nodes (4): DbState, heartbeat(), PageKey, Pages

### Community 268 - "Who"
Cohesion: 0.29
Nodes (4): Ctx, Who, App, You

### Community 269 - "ResultCells.tsx"
Cohesion: 0.46
Nodes (7): Cell(), GridRow, jsonHtml(), ShellText(), shellTokens(), boolOf(), tsParts()

### Community 293 - "LegacyGuard"
Cohesion: 0.50
Nodes (4): LegacyGuard, Confirm, Run, Verify

### Community 297 - "AGENTS.md"
Cohesion: 0.33
Nodes (5): AGENTS.md, Implementation work: parallel agents, never one long agent, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component

### Community 299 - "ColumnEditor.tsx"
Cohesion: 0.05
Nodes (84): FinalLine(), AlterColumnsAsk(), ColumnEditor(), LABEL, plural(), tabWhere(), alterStatements(), alterText() (+76 more)

### Community 305 - "[0.1.1] - 2026-11-20"
Cohesion: 0.50
Nodes (4): [0.1.1] - 2026-11-20, Added, Changed, Fixed

### Community 306 - "[0.1.2] - 2026-11-25"
Cohesion: 0.50
Nodes (4): [0.1.2] - 2026-11-25, Added, Changed, Fixed

### Community 315 - "a_dropped_call_waits_for_stopped"
Cohesion: 0.32
Nodes (5): a_dropped_call_waits_for_stopped(), again(), in_flight(), scope(), stopped()

### Community 320 - "datetimeoffsetn.rs"
Cohesion: 0.46
Nodes (5): decode(), rejects_out_of_range_offset_field(), rejects_underlength_value_instead_of_panicking(), rejects_unrepresentable_offset_conversion_instead_of_panicking(), wire_bytes()

### Community 322 - "load"
Cohesion: 0.38
Nodes (7): list_connections(), load(), old_guards_become_levels_never_weaker(), path(), store(), strict_to_low(), to_level()

### Community 339 - ".from_ado_string"
Cohesion: 0.29
Nodes (6): ado_integrated_security_sspi_with_credentials_uses_windows_ntlm(), ado_integrated_security_sspi_with_partial_credentials_uses_windows(), from_ado_string_populates_optional_fields(), from_ado_string_trust_cert_and_ca_conflict_errors(), from_ado_string_trust_cert_ca_populates_extra_cas(), from_ado_string_trust_cert_populates_bypass()

### Community 343 - "SqlBulkCopyOption"
Cohesion: 0.33
Nodes (6): SqlBulkCopyOption, CheckConstraints, FireTriggers, KeepIdentity, KeepNulls, TableLock

### Community 344 - "MaybeTlsStream"
Cohesion: 0.40
Nodes (4): MaybeTlsStream, Raw, Tls, TlsPreloginWrapper

### Community 345 - "SearchAuth"
Cohesion: 0.50
Nodes (4): SearchAuth, Basic, Key, None

### Community 346 - "TlsMode"
Cohesion: 0.50
Nodes (4): TlsMode, Insecure, Off, On

## Knowledge Gaps
- **278 isolated node(s):** `Date`, `DateTimeOffset`, `Numeric`, `SmallDateTime`, `String` (+273 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1783 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **135 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ColumnData` connect `ColumnData` to `Row`, `from_sql.rs`, `column_data.rs`, `Numeric`, `Encode`, `TokenRow`, `token_return_value.rs`, `sql_variant.rs`, `token_col_metadata.rs`, `tds/time.rs`, `SqlReadBytes`, `result.rs`, `to_sql.rs`, `stream/command.rs`, `bulk_load.rs`, `datetimeoffsetn.rs`, `bufmut`, `row.rs`, `numeric.rs`, `tiberius/src/lib.rs`, `TokenAltRow<'a>`, `decode_wire`, `text.rs`, `Client<S>`, `SmallDateTime`, `type_info_tvp.rs`, `money.rs`, `tiberius/src/lib.rs`, `tiberius/src/lib.rs`, `Encode`, `chrono.rs`, `time/time.rs`, `src/query.rs`?**
  _High betweenness centrality (0.044) - this node is a cross-community bridge._
- **Are the 116 inferred relationships involving `DbState` (e.g. with `open_info()` and `schema_objects()`) actually correct?**
  _`DbState` has 116 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Date`, `DateTimeOffset`, `Numeric` to the rest of the system?**
  _278 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.08821548821548822 - nodes in this community are weakly interconnected._
- **Why does `SqlReadBytes` connect `SqlReadBytes` to `TokenDone`, `column_data.rs`, `token_error.rs`, `token_return_value.rs`, `token_feature_ext_ack.rs`, `sql_variant.rs`, `token_env_change.rs`, `token_fed_auth_info.rs`, `token_col_metadata.rs`, `stream/token.rs`, `token_login_ack.rs`, `tds/time.rs`, `token_col_info.rs`, `client.rs`, `connection.rs`, `sql_read_bytes.rs`, `bulk_load.rs`, `datetimeoffsetn.rs`, `bufmut`, `token_session_state.rs`, `token_info.rs`, `numeric.rs`, `string.rs`, `text.rs`, `Context`, `Connection<S>`, `token_tab_name.rs`, `TypeInfo`, `money.rs`, `tiberius/src/lib.rs`, `Encode`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._
- **Should `ColumnData` be split into smaller, more focused modules?**
  _Cohesion score 0.05012531328320802 - nodes in this community are weakly interconnected._
- **Why does `Encode` connect `tds/time.rs` to `ColumnData`, `TokenDone`, `column_data.rs`, `Encode`, `Numeric`, `BatchRequest<'a>`, `token_return_value.rs`, `transaction_manager.rs`, `token_feature_ext_ack.rs`, `sql_variant.rs`, `token_col_metadata.rs`, `stream/token.rs`, `SqlReadBytes`, `decode.rs`, `connection.rs`, `header.rs`, `bulk_load.rs`, `login.rs`, `bufmut`, `numeric.rs`, `encode.rs`, `tiberius/src/lib.rs`, `pre_login.rs`, `tls.rs`, `SmallDateTime`, `type_info_tvp.rs`, `Packet`, `TypeInfo`, `codec.rs`, `Encode`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._