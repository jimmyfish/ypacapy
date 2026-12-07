# Graph Report - ypacapy  (2026-12-07)

## Corpus Check
- 284 files · ~964,796 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 51 file(s) not represented in the graph (top: .css 45, (none) 4, .lock 1)

## Summary
- 6562 nodes · 16379 edges · 316 communities (200 shown, 116 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 917 edges (avg confidence: 0.77)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `30a34357`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- mongo.rs
- State
- QueryPane.tsx
- column_data.rs
- codec/token.rs
- from_sql.rs
- .decode
- Connection<S>
- IntoSql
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
- ResultGrid.tsx
- tauri.conf.json
- token_col_metadata.rs
- mongo.js
- tds/time.rs
- erd.rs
- compilerOptions
- keychain.rs
- pools.rs
- themes.ts
- certs.rs
- store.rs
- ImportModal.tsx
- save
- App.tsx
- classify_one
- Engine
- default.json
- conns.rs
- guard/clickhouse.rs
- SettingsModal.tsx
- QueryStream
- package.json
- connection.rs
- QOpen
- tiberius
- db/cassandra.rs
- cassandra/tests.rs
- sql_read_bytes.rs
- Dummy data for live testing
- ConfigString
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
- R
- row.rs
- QueryStream
- TODO: Windows build (.msi / NSIS .exe)
- numeric.rs
- Phase 1: usable build
- native_tls_stream.rs
- DocCards.tsx
- jdbc.rs
- db/duckdb.rs
- Sidebar.tsx
- pre_login.rs
- context.rs
- GuardState
- tls.rs
- Log
- Context
- net.rs
- BytesMutWithTypeInfo<'a>
- mssql/run.rs
- cow
- ShortReply
- codec.rs
- sqlx_run
- duckdb/tests.rs
- Client<S>
- elastic.rs
- schema.rs
- token_tab_name.rs
- ColumnType
- Numeric
- values.rs
- type_info_tvp.rs
- rustls_tls_stream.rs
- run_log.rs
- Packet
- TypeInfo
- money.rs
- src/command.rs
- Resp
- tiberius/src/lib.rs
- Encode
- SqlReadBytes
- UpdateChip.tsx
- Collation
- chrono.rs
- time/time.rs
- AboutModal.tsx
- AuthMethod
- src-tauri/src/lib.rs
- ConsoleLog
- TokenDone
- rest.rs
- Row
- token_error.rs
- .encode
- rpc_request.rs
- TokenRow
- .finish
- redis_key_in
- Console
- duckdb/values.rs
- transaction_manager.rs
- token_feature_ext_ack.rs
- EOpen
- EngineIcon.tsx
- guard/tests.rs
- dependencies
- tauri.windows.conf.json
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
- MetaDataColumn
- linux-keychain-test.sh
- connImport.test.ts
- TokenEnvChange
- Poll
- decode.rs
- CErr
- login.rs
- mssql/tests.rs
- pools.rs
- db.rs
- PagingState
- console.rs
- iterator_ext.rs
- TlsStream<S>
- Tiberius
- RpcProcId
- fonts.rs
- types.ts
- table_info
- Consistency
- Binds
- TokenSspi
- macros.rs
- read
- SettingsState
- trimmed
- db/mssql.rs
- YPACAPY-PATCH.md
- string.rs
- SslMode
- Ask.tsx
- [0.1.4] - 2026-11-30
- Changelog
- ExecuteResult
- text.rs
- qdrant.sh
- AdoNetConfig
- catalog.rs
- Flag
- clickhouse/tests.rs
- DbState
- qd_req.rs
- reorder_bytes
- bulk_load.rs
- PacketHeader
- Who
- .server
- LegacyGuard
- .from_ado_string
- mongosh.ts
- run
- tiberius/src/lib.rs
- rediscli.ts
- db/clickhouse.rs
- SearchAuth
- token_order.rs
- ColumnEditor.tsx
- AGENTS.md
- [0.1.1] - 2026-11-20
- [0.1.2] - 2026-11-25
- SecurityLevel
- ColDraft
- apply_edits
- UpdateChip
- datetimeoffsetn.rs
- scripts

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
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client.rs -> src-tauri/vendor/tiberius/src/client.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/lib.rs -> src-tauri/vendor/tiberius/src/lib.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/numeric.rs -> src-tauri/vendor/tiberius/src/tds/numeric.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/to_sql.rs -> src-tauri/vendor/tiberius/src/to_sql.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/command.rs -> src-tauri/vendor/tiberius/src/command.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/sql_read_bytes.rs -> src-tauri/vendor/tiberius/src/sql_read_bytes.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs -> src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/auth.rs -> src-tauri/vendor/tiberius/src/client/auth.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/error.rs -> src-tauri/vendor/tiberius/src/error.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/config/ado_parser.rs -> src-tauri/vendor/tiberius/src/client/config/ado_parser.rs`
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/mssql.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/result.rs -> src-tauri/vendor/tiberius/src/tds/stream/command.rs -> src-tauri/vendor/tiberius/src/result.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/config.rs -> src-tauri/vendor/tiberius/src/client/config/ado_net.rs -> src-tauri/vendor/tiberius/src/client/config.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/config.rs -> src-tauri/vendor/tiberius/src/client/config/jdbc.rs -> src-tauri/vendor/tiberius/src/client/config.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/codec/bulk_load.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`

## Communities (316 total, 116 thin omitted)

### Community 0 - "mongo.rs"
Cohesion: 0.06
Nodes (48): Args, canonical(), client_options(), code_name(), coll_text(), collect(), collections(), CollInfo (+40 more)

### Community 3 - "QueryPane.tsx"
Cohesion: 0.06
Nodes (77): CollectionPane(), CardExtra, DocCards(), card(), example(), line(), send(), DocEdit (+69 more)

### Community 4 - "column_data.rs"
Cohesion: 0.04
Nodes (93): binary_too_long_errors(), binary_with_varlen_bigbinary(), binary_with_varlen_bigvarbin(), bit_with_fixedlen_bit(), bit_with_varlen_bit(), column_data_into_sql_passes_through(), column_data_to_sql_clones_by_reference(), Binary (+85 more)

### Community 5 - "codec/token.rs"
Cohesion: 0.12
Nodes (14): MAX_TOKEN_BODY, AltMetaDataColumn, decode_alt_meta_data_single_sum_column(), TokenAltMetaData, TokenAltMetaData<'static>, decode_alt_row_reads_values(), int_alt_meta(), TokenAltRow<'static> (+6 more)

### Community 6 - "from_sql.rs"
Cohesion: 0.10
Nodes (10): binary_owned_and_borrowed_slice(), binary_wrong_variant_errors(), FromSqlOwned, String, string_owned_and_borrowed_str(), string_wrong_variant_errors(), Vec<u8>, xml_data_owned_and_borrowed() (+2 more)

### Community 7 - ".decode"
Cohesion: 0.22
Nodes (18): bigvarchar_keeps_codepage_decoding_even_when_lossy(), datetime_encode_without_type_info(), decode_wire(), decoded_string(), encode_without_ti(), nchar_rejects_lone_surrogates_by_default(), nchar_replaces_lone_surrogates_when_lossy(), ntext_rejects_lone_surrogates_by_default() (+10 more)

### Community 8 - "Connection<S>"
Cohesion: 0.11
Nodes (3): bulk_write_clears_poison_on_success(), cancel_request_rejects_poisoned_connection(), Connection<S>

### Community 9 - "IntoSql"
Cohesion: 0.03
Nodes (39): &'a str, &'a [u8], &'a XmlData, FromSql, a_generated_list_matches_the_number_of_bound_parameters(), binding_an_empty_iterator_binds_nothing(), binding_an_iterator_counts_every_item(), placeholders_have_no_trailing_separator() (+31 more)

### Community 10 - "with"
Cohesion: 0.05
Nodes (45): needs, runs-on, steps, strategy, outputs, runs-on, steps, GITHUB_TOKEN (+37 more)

### Community 11 - "redis_cli.rs"
Cohesion: 0.09
Nodes (32): classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W, Kind (+24 more)

### Community 12 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 13 - "Config"
Cohesion: 0.06
Nodes (5): Config, ConfigBuilder, get_packet_size_reflects_the_set_value(), lossy_collation_decoding_defaults_to_false_and_roundtrips(), EncryptionLevel

### Community 14 - "ConsoleHistory.tsx"
Cohesion: 0.08
Nodes (39): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, Base (+31 more)

### Community 15 - "connImport.ts"
Cohesion: 0.07
Nodes (42): addGroup(), buildGroup(), Built, DB_WORDS, dbUrl(), dec(), engineOf(), Entry (+34 more)

### Community 16 - "connect"
Cohesion: 0.17
Nodes (12): against_a_server(), client(), connect(), db_of(), err_text(), heartbeat(), open_one(), reads_the_database_number() (+4 more)

### Community 17 - "guard/mssql.rs"
Cohesion: 0.10
Nodes (24): EXEC, GRANT, keywords(), Batch, calls_procedure(), classify(), go_batches(), kinds() (+16 more)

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

### Community 22 - "ResultGrid.tsx"
Cohesion: 0.06
Nodes (51): react, react-dom, @tauri-apps/plugin-dialog, EnumEditor(), GroupSelect(), icoC(), LEVEL_ICON, LevelItems() (+43 more)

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
Cohesion: 0.13
Nodes (32): add_uniques(), among(), diagram(), diagram(), links(), ErdColumn, ErdKey, ErdTable (+24 more)

### Community 28 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 29 - "keychain.rs"
Cohesion: 0.07
Nodes (27): set_passphrase(), attrs(), check_passphrase(), clear_passphrase(), connect(), delete(), derive(), err() (+19 more)

### Community 30 - "pools.rs"
Cohesion: 0.07
Nodes (32): col(), cockroach_runs(), crdb(), apply(), first(), conn(), Open, name() (+24 more)

### Community 31 - "themes.ts"
Cohesion: 0.18
Nodes (18): CONN_HEX_BY_ID, alpha(), BUILTIN, BuiltinId, contrast(), FAMILIES, fit(), Ghostty (+10 more)

### Community 32 - "certs.rs"
Cohesion: 0.11
Nodes (34): ExtraCa, Bundle, File, bom_prefixed_pem_still_parses(), certs_from_bundle(), certs_from_bundle_garbage_pem_errors(), certs_from_bundle_sniffs_der(), certs_from_bundle_sniffs_pem_and_reads_all() (+26 more)

### Community 33 - "store.rs"
Cohesion: 0.22
Nodes (13): now_ms(), clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace() (+5 more)

### Community 34 - "ImportModal.tsx"
Cohesion: 0.05
Nodes (65): AppStrip(), ConnTile(), EngineIcon(), address(), dropAttr(), DropKey, GroupRename(), haystack() (+57 more)

### Community 35 - "save"
Cohesion: 0.14
Nodes (13): Applied, Done, Failed, Miss, TimedOut, apply_edits(), apply_edits_in(), EditOutcome (+5 more)

### Community 36 - "App.tsx"
Cohesion: 0.04
Nodes (60): @tauri-apps/api, zustand, App(), closeTabOrModal(), openSettings(), SIDEBAR_DEFAULT, stack(), TABLE_PANES (+52 more)

### Community 37 - "classify_one"
Cohesion: 0.08
Nodes (30): the_row_limit_is_a_setting(), available(), BIG_LIMIT, classify(), classify_one(), classify_stmt(), classify_tokens(), CLUSTER_SETTING (+22 more)

### Community 38 - "Engine"
Cohesion: 0.08
Nodes (20): Engine, Cassandra, Clickhouse, Cockroach, Duckdb, Elasticsearch, Mariadb, Mongo (+12 more)

### Community 39 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 40 - "conns.rs"
Cohesion: 0.15
Nodes (28): clean_group(), conn(), ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection(), duplicate_connection(), find() (+20 more)

### Community 41 - "guard/clickhouse.rs"
Cohesion: 0.19
Nodes (14): ALTER, clickhouse_statements_by_kind(), has_words(), lead(), limit_by_words(), names(), own_kinds(), top_level() (+6 more)

### Community 42 - "SettingsModal.tsx"
Cohesion: 0.05
Nodes (86): andList(), CASS_CONSISTENCY, CONN_TABS, ConnectForm(), ConnectProps, ConnTab, FileField(), ImpField (+78 more)

### Community 43 - "QueryStream"
Cohesion: 0.12
Nodes (14): query_stream(), query_stream_empty_yields_no_results(), query_stream_into_first_result_and_into_row(), query_stream_into_results_groups_and_indexes_result_sets(), query_stream_into_row_stream_skips_metadata(), query_stream_metadata_only_yields_one_empty_result_set(), query_stream_row_before_metadata_is_protocol_error(), QueryStream (+6 more)

### Community 44 - "package.json"
Cohesion: 0.13
Nodes (19): devDependencies, @tauri-apps/cli@^2.0.0, @types/react@^18.3.11, @types/react-dom@^18.3.1, typescript@^5.6.3, vite@^5.4.10, @vitejs/plugin-react@^4.3.2, name (+11 more)

### Community 47 - "connection.rs"
Cohesion: 0.05
Nodes (30): emit(), bulk_send_rejects_poisoned_connection(), bulk_write_failure_leaves_connection_poisoned(), check_tls_backend_available(), command_timeout_does_not_bound_the_connect_handshake(), connect_honors_handshake_timeout_without_tls(), connect_times_out_when_server_stalls_after_tcp(), connect_without_handshake_timeout_does_not_time_out() (+22 more)

### Community 48 - "QOpen"
Cohesion: 0.10
Nodes (7): connect(), parse_errors_give_qdrant_examples(), QOpen, .ENGINES, .KINDS, .PING, server_line()

### Community 51 - "db/cassandra.rs"
Cohesion: 0.12
Nodes (11): cl_name(), connect(), consistency_of(), COpen, KEPT_PAGES, local(), open_in(), profile() (+3 more)

### Community 52 - "cassandra/tests.rs"
Cohesion: 0.11
Nodes (17): is_system(), applied_note(), Gathered, logged_batch_note(), page(), read_page(), run(), run_error() (+9 more)

### Community 53 - "sql_read_bytes.rs"
Cohesion: 0.05
Nodes (22): bulk_read_appends_to_existing_buffer(), bulk_read_matches_source_across_packet_boundaries(), bulk_read_over_large_len_reserves_at_most_one_window(), bulk_read_truncated_value_is_unexpected_eof(), bulk_read_windows_when_len_exceeds_cap(), bulk_read_zero_len_is_noop(), BytesMut, BytesMutReader (+14 more)

### Community 55 - "ConfigString"
Cohesion: 0.17
Nodes (7): config_builder_constructs_config(), config_builder_roundtrips_via_from(), config_direct_setters_populate_fields(), config_from_builder_carries_builder_settings(), ConfigString, from_jdbc_string_parses_host_and_port(), get_hostname_in_certificate_falls_back_to_host()

### Community 56 - "header.rs"
Cohesion: 0.09
Nodes (29): assert_same(), attention_packet_encodes_with_length_of_header(), attention_packet_header_encodes_to_eight_bytes(), attention_packet_header_fields(), bulk_load_constructor(), bulk_load_header_type_and_status(), decode_invalid_packet_status_errors(), decode_invalid_packet_type_errors() (+21 more)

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
Cohesion: 0.11
Nodes (44): coll_path(), dim_of(), errors_and_titles(), info_of(), Mode, Browse, Similar, Vector (+36 more)

### Community 64 - "duckdb/run.rs"
Cohesion: 0.12
Nodes (16): capitalise(), Answer, Count, Done, Rows, bare(), DkErr, one() (+8 more)

### Community 65 - "crdb.rs"
Cohesion: 0.06
Nodes (23): RETRY, retry(), SESSION_ID, TABLES, infos(), Note, NoteKind, Err (+15 more)

### Community 66 - "es_req.rs"
Cohesion: 0.13
Nodes (24): bulk_bodies_are_one_object_per_line(), comment(), EXAMPLE_FIRST, EXAMPLE_REQUEST, is_final(), Kind, kind(), Read (+16 more)

### Community 67 - "paths.rs"
Cohesion: 0.12
Nodes (23): abs_var(), APP_DIR, base64(), config_path(), config_root(), decode_base64(), env(), expand_tilde() (+15 more)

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
Nodes (49): IntoSqlReadBytes, decode(), decode_invalid_length_errors(), decode_nonzero_byte_is_true(), decode_zero_byte_is_false(), decode(), decode_date_round_trip(), decode_null_when_length_zero() (+41 more)

### Community 72 - "DiagramPane.tsx"
Cohesion: 0.05
Nodes (68): blobBase64(), CODE, CodeDialog(), DiagramPicker(), fileName(), ImageDialog(), palette(), useEscape() (+60 more)

### Community 73 - "R"
Cohesion: 0.08
Nodes (37): Call, Command, command_kind(), date(), describe(), err(), errors_point_at_the_place(), guard_kinds() (+29 more)

### Community 74 - "row.rs"
Cohesion: 0.14
Nodes (31): builder_binary_round_trip(), builder_bool_round_trip(), builder_by_index_and_by_name_agree(), builder_column_metadata_preserved(), builder_datetime_variants_round_trip_raw_cells(), builder_duplicate_column_names_resolve_to_first_by_name(), builder_empty_column_name_and_raw_prefix_only_lookup(), builder_empty_row_has_no_cells_or_columns() (+23 more)

### Community 75 - "QueryStream"
Cohesion: 0.15
Nodes (19): Column, collect(), collect_propagates_errors(), collect_results(), columns(), leading_row_is_not_discarded(), meta(), metadata_without_rows_yields_one_empty_result_set() (+11 more)

### Community 76 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 77 - "numeric.rs"
Cohesion: 0.08
Nodes (16): calculates_precision_correctly(), decode_accepts_magnitude_at_i128_max_but_rejects_beyond(), decode_d128_keeps_high_and_low_words(), decode_rejects_invalid_sign_and_length(), decode_rejects_len17_magnitude_over_i128_max(), decode_zero_length_is_none(), display_and_debug(), encode_byte_layout_matches_length_bucket() (+8 more)

### Community 78 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 79 - "native_tls_stream.rs"
Cohesion: 0.09
Nodes (21): ClientCertificate, ClientCertSource, CertAndKey, Pkcs12, create_tls_stream(), create_tls_stream(), crt_extension_rejected_as_key(), identity() (+13 more)

### Community 80 - "DocCards.tsx"
Cohesion: 0.07
Nodes (60): removeUndo(), BsonType, cellText(), cellValue(), iso(), isObj(), key(), NUM (+52 more)

### Community 81 - "jdbc.rs"
Cohesion: 0.05
Nodes (6): JdbcConfig, server_parsing_no_browser(), server_parsing_no_jdbc_no_browser(), server_parsing_with_browser(), server_parsing_with_browser_and_port(), ServerDefinition

### Community 86 - "db/duckdb.rs"
Cohesion: 0.12
Nodes (19): read_file(), contents(), Db, file_of(), FILES, index_columns(), is_sqlite(), KEY_INDEX (+11 more)

### Community 88 - "Sidebar.tsx"
Cohesion: 0.06
Nodes (55): ConnWork(), QueryChip(), highlightJson(), highlightPlain(), isJson(), JsonLine(), KeyPane(), KeyTtl() (+47 more)

### Community 89 - "pre_login.rs"
Cohesion: 0.11
Nodes (29): ActivityId, decode_accepts_zero_length_threadid(), decode_reads_nonce_option(), decode_rejects_invalid_encryption_value(), decode_rejects_invalid_threadid_length(), decode_rejects_unsupported_token(), negotiated_encryption_off_and_strict(), negotiated_encryption_rejects_declined_level() (+21 more)

### Community 91 - "context.rs"
Cohesion: 0.13
Nodes (11): TokenColMetaData, command_timeout_defaults_to_none_and_roundtrips(), lossy_utf16_defaults_to_false_and_roundtrips(), new_has_expected_defaults(), next_packet_id_increments_and_wraps(), set_and_get_alt_meta_by_id(), set_and_get_last_meta(), set_and_get_packet_size() (+3 more)

### Community 92 - "GuardState"
Cohesion: 0.11
Nodes (23): Ctx, Approval, Confirm, Passphrase, TouchId, approve_default_lowering(), approve_lowering(), Ask (+15 more)

### Community 93 - "tls.rs"
Cohesion: 0.11
Nodes (12): CapturingStream, MaybeTlsStream, Raw, MaybeTlsStream<S>, Tls, MockStream, non_prelogin_packet_type_is_rejected(), poll_header() (+4 more)

### Community 94 - "Log"
Cohesion: 0.20
Nodes (6): Log, ok(), ping(), ping_answers(), stopped(), unpark()

### Community 95 - "Context"
Cohesion: 0.09
Nodes (7): AnswerPreloginThenSilent, FailingIo, NullIo, SilentServer, TDS_ALPN_PROTOCOL_NAME, FeatureLevel, Context

### Community 96 - "net.rs"
Cohesion: 0.18
Nodes (9): answers(), host_names(), nodes_of(), Reach, reach_node(), REACH_WAIT, reachable(), tls_config() (+1 more)

### Community 98 - "mssql/run.rs"
Cohesion: 0.09
Nodes (22): is_lost(), msg_head(), attention(), Batches, columns_of(), connect_failed(), Gathered, NO_ORDER (+14 more)

### Community 99 - "cow"
Cohesion: 0.13
Nodes (10): BatchRequest, BatchRequest<'a>, encode_is_byte_exact(), decode(), decode(), decode_boundary_len_uses_chunked_branch(), decode_oversized_chunk_is_rejected(), decode() (+2 more)

### Community 101 - "codec.rs"
Cohesion: 0.17
Nodes (14): ALL_HEADERS_LEN_TX, AllHeaderTy, QueryDescriptor, TraceActivity, TransactionDescriptor, encode_all_headers_tx(), encode_all_headers_tx_is_byte_exact(), encode_b_varchar() (+6 more)

### Community 102 - "sqlx_run"
Cohesion: 0.15
Nodes (11): remember(), sql_rows(), cancel_sql(), Exec, Cancelled, Done, execute(), pg_position() (+3 more)

### Community 103 - "duckdb/tests.rs"
Cohesion: 0.27
Nodes (7): missing_extension(), another_program_holds_it(), dk_conn(), duckdb_edits_and_diagram(), errors_read_as_duckdb_words_them(), Scratch, the_lock_names_who_holds_it()

### Community 105 - "elastic.rs"
Cohesion: 0.12
Nodes (28): buckets(), cat_table(), cat_u64(), elastic_live(), errors_read_like_dev_tools(), es_count(), es_index_info(), es_search() (+20 more)

### Community 106 - "schema.rs"
Cohesion: 0.12
Nodes (15): affected_line(), catalog(), cell(), default_sql(), hex_upper(), is_pk(), list_of(), OBJ (+7 more)

### Community 107 - "token_tab_name.rs"
Cohesion: 0.20
Nodes (9): decode_reads_length_prefixed_payload(), parse_empty_payload(), parse_multiple_tables(), parse_non_ascii_name_reads_both_bytes_of_each_unit(), parse_single_multipart_table(), parse_zero_length_part_at_buffer_end(), TableName, TokenTabName (+1 more)

### Community 108 - "ColumnType"
Cohesion: 0.05
Nodes (37): column_new_and_accessors(), column_type_from_xml_and_udt_type_info(), ColumnType, BigBinary, BigChar, BigVarBin, BigVarChar, Bitn (+29 more)

### Community 109 - "Numeric"
Cohesion: 0.12
Nodes (17): DateTime2, datetime2_with_varlen_datetimen(), decode_udt_type_info(), decode_varlen_sized_precision_unsupported_errors(), encode_with_ti(), none_datetime2_with_varlen_datetimen(), none_numeric_with_varlen_money(), numeric_rescale_up_large_value_overflow_errors() (+9 more)

### Community 110 - "values.rs"
Cohesion: 0.18
Nodes (14): big_numbers_keep_every_digit(), times_read_as_cqlsh_writes_them(), big_int(), cell(), date(), decimal(), duration(), json() (+6 more)

### Community 111 - "type_info_tvp.rs"
Cohesion: 0.22
Nodes (13): encode_accepts_max_length_type_name(), encode_rejects_over_long_type_name(), encodes_metadata_and_row_data(), encodes_tvp_header_and_null_metadata(), fixed_to_var_len(), rewrites_all_fixed_len_variants(), rewrites_fixed_len_to_nullable_var_len(), splits_schema_qualified_type_name() (+5 more)

### Community 112 - "rustls_tls_stream.rs"
Cohesion: 0.07
Nodes (46): RootSource, Native, WebpkiRoots, TrustConfig, build_trust_store(), build_trust_store_accepts_multi_cert_ca_file(), build_trust_store_accumulates_multiple_extra_cas(), build_trust_store_augments_system_roots_with_custom_ca() (+38 more)

### Community 113 - "run_log.rs"
Cohesion: 0.15
Nodes (14): Collected, End, Cancelled, Done, Failed, entries(), Finished, one_entry_per_statement() (+6 more)

### Community 114 - "Packet"
Cohesion: 0.22
Nodes (7): Decode, decode_splits_header_and_remaining_payload(), encode_patches_total_length_into_header(), extend_by_value_and_by_ref_append_to_payload(), into_parts_returns_header_and_payload(), is_last_reflects_end_of_message_status(), Packet

### Community 115 - "TypeInfo"
Cohesion: 0.09
Nodes (29): date_typeinfo_round_trips_without_scale_byte(), decode_accepts_precision_38_and_scale_below_precision(), decode_accepts_scale_equal_to_precision(), decode_intn_reads_one_byte_length(), decode_rejects_invalid_type_byte(), decode_rejects_out_of_range_precision_scale(), decode_rejects_scale_greater_than_precision(), decode_timen_reads_one_byte_scale() (+21 more)

### Community 116 - "money.rs"
Cohesion: 0.12
Nodes (32): decode(), decode_bytes(), decode_bytes_invalid_length_panics(), decode_bytes_scaled(), decode_invalid_length_errors(), decode_money_arm(), decode_smallmoney_arm(), encode() (+24 more)

### Community 117 - "src/command.rs"
Cohesion: 0.09
Nodes (21): bind_table_uses_the_rows_db_type(), bind_table_with_dbtype_uses_the_explicit_db_type(), C, Command, Command<'a>, CommandParam, CommandParamData, Scalar (+13 more)

### Community 118 - "Resp"
Cohesion: 0.19
Nodes (6): heartbeat(), Http<C>, Reply, request_text(), Resp, send()

### Community 119 - "tiberius/src/lib.rs"
Cohesion: 0.11
Nodes (13): basic_container_operations(), decode_nbc_before_colmetadata_is_protocol_error(), decode_nbc_uses_bitmap_for_nulls(), decode_reads_columns_from_cached_meta(), encode_matching_columns_round_trip(), into_iter_yields_owned_values(), partial_row_can_be_rolled_back_on_encode_error(), row_before_colmetadata_is_protocol_error() (+5 more)

### Community 120 - "Encode"
Cohesion: 0.14
Nodes (7): encode_writes_plp_header_and_backpatches_length(), xml_data_with_schema(), xml_data_without_schema(), xml_schema_accessors(), xml_schema_eq_and_clone(), XmlData, XmlSchema

### Community 122 - "UpdateChip.tsx"
Cohesion: 0.19
Nodes (12): DEV_BUILD, DevBuild, Notes(), checkForUpdate(), hasPendingUpdate(), installUpdate(), message(), NOTE_PREFIX (+4 more)

### Community 123 - "Collation"
Cohesion: 0.13
Nodes (16): accessors_split_info_and_sort_id(), Collation, derives_eq_and_copy(), display_falls_back_to_none_on_unknown(), display_uses_encoding_name(), encoding_from_lcid_when_sort_id_zero(), encoding_from_sort_id_when_present(), encoding_unknown_lcid_errors() (+8 more)

### Community 124 - "chrono.rs"
Cohesion: 0.09
Nodes (11): from_days(), from_days_out_of_range_errors(), from_mins(), from_mins_converts(), from_sec_fragments(), from_sec_fragments_converts(), to_days(), to_sec_fragments() (+3 more)

### Community 125 - "time/time.rs"
Cohesion: 0.11
Nodes (20): date_from_sql_and_back(), datetime_before_1900_decodes(), from_days(), from_days_handles_negative_offsets(), from_days_out_of_range_errors(), from_sec_fragments(), from_sec_fragments_converts(), from_secs() (+12 more)

### Community 126 - "AboutModal.tsx"
Cohesion: 0.21
Nodes (18): AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line(), Notes(), Str() (+10 more)

### Community 127 - "AuthMethod"
Cohesion: 0.11
Nodes (12): aad_token_exposes_the_right_value(), AuthMethod, AADToken, Integrated, None, SqlServer, Windows, secret_from_string() (+4 more)

### Community 128 - "src-tauri/src/lib.rs"
Cohesion: 0.11
Nodes (10): start_heartbeat(), ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run() (+2 more)

### Community 130 - "TokenDone"
Cohesion: 0.10
Nodes (16): decode_final_done(), decode_reads_four_byte_rowcount_on_pre_2005_versions(), decode_single_row_display(), decode_tolerates_reserved_status_bits(), decode_with_count_and_rows(), DoneStatus, Attention, Count (+8 more)

### Community 131 - "rest.rs"
Cohesion: 0.12
Nodes (17): cell(), close(), col_type(), err_text(), JSON, lost(), NDJSON, open_of() (+9 more)

### Community 132 - "Row"
Cohesion: 0.12
Nodes (10): get_column_data_missing_cell_errors(), make_row(), QueryIdx, raw_identifier_column_name_matches(), Row, row_accessors(), row_into_iterator_yields_column_data(), &str (+2 more)

### Community 133 - "token_error.rs"
Cohesion: 0.10
Nodes (17): accessors(), decode_consumes_exactly_length_and_does_not_desync(), decode_error_info_body(), decode_ignores_trailing_bytes_within_declared_length(), decode_reads_full_four_byte_line_number_on_tds72_plus(), display_contains_all_fields(), ErrorInfoBody, read_b_varchar() (+9 more)

### Community 134 - ".encode"
Cohesion: 0.14
Nodes (13): Encoding, bigchar_encode_missing_collation_errors(), bigchar_too_long_errors(), bigchar_unrepresentable_character_errors(), datetime2_to_datetime(), datetime2_to_datetime_conversion(), decode_code_page(), expect_bulk_input() (+5 more)

### Community 135 - "rpc_request.rs"
Cohesion: 0.13
Nodes (22): encodes_max_length_param_name(), encodes_named_proc_header(), encodes_param_name_and_by_ref_flag(), named_and_by_id_differ_only_in_proc_slot(), rejects_over_long_param_name(), rejects_over_long_proc_name(), RpcOption, NoMeta (+14 more)

### Community 136 - "TokenRow"
Cohesion: 0.11
Nodes (15): A, (A, B), (A, B, C), (A, B, C, D), (A, B, C, D, E), (A, B, C, D, E, F), (A, B, C, D, E, F, G), (A, B, C, D, E, F, G, H) (+7 more)

### Community 137 - ".finish"
Cohesion: 0.12
Nodes (11): plan_limit(), plan_page(), adds_limit(), as_written(), Finish, Gathered, Gathered<X>, limited() (+3 more)

### Community 138 - "redis_key_in"
Cohesion: 0.21
Nodes (14): DbState, KeyInfo, KeyPage, KeyRequest, lost(), open_info(), redis_key(), redis_key_in() (+6 more)

### Community 139 - "Console"
Cohesion: 0.09
Nodes (10): Console, .KINDS, open_info(), Refused, run(), Said, Step, Cancelled (+2 more)

### Community 140 - "duckdb/values.rs"
Cohesion: 0.14
Nodes (4): options(), rows_into(), type_name(), utc()

### Community 141 - "transaction_manager.rs"
Cohesion: 0.15
Nodes (15): all_headers(), encode_accepts_max_length_save_name(), encode_rejects_over_long_save_name(), encodes_begin_request(), encodes_begin_request_with_name(), encodes_commit_request(), encodes_rollback_request(), encodes_save_request() (+7 more)

### Community 142 - "token_feature_ext_ack.rs"
Cohesion: 0.16
Nodes (12): decode_rejects_invalid_data_length(), decode_rejects_unsupported_feature(), decodes_fedauth_with_nonce(), decodes_fedauth_without_nonce(), empty_feature_list(), FeatureAck, FedAuth, FedAuthAck (+4 more)

### Community 143 - "EOpen"
Cohesion: 0.09
Nodes (8): base_url(), cloud_ids_point_at_the_cluster(), cloud_url(), connect(), EOpen, .ENGINES, .KINDS, .PING

### Community 144 - "EngineIcon.tsx"
Cohesion: 0.25
Nodes (18): Cassandra(), Clickhouse(), Cockroach(), Duckdb(), Elasticsearch(), fill(), GLYPHS, ld() (+10 more)

### Community 145 - "guard/tests.rs"
Cohesion: 0.18
Nodes (16): classify(), the_row_limit_reaches_queries_the_dialect_cant_read(), big_limits_warn_above_100(), cockroach_statements(), fallback_tokenizer(), kinds(), reads_never_ask(), row_limit_target() (+8 more)

### Community 147 - "dependencies"
Cohesion: 0.14
Nodes (14): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+6 more)

### Community 148 - "tauri.windows.conf.json"
Cohesion: 0.50
Nodes (3): bundle, targets, $schema

### Community 149 - "token_env_change.rs"
Cohesion: 0.19
Nodes (14): decode_begin_transaction_reads_descriptor(), decode_begin_transaction_wrong_length_errors(), decode_commit_rollback_defect_transaction(), decode_database_roundtrip(), decode_invalid_type_byte_errors(), decode_packet_size_parses_numbers(), decode_routing_reads_host_and_port(), decode_rtls_yields_change_mirror() (+6 more)

### Community 150 - "stream/command.rs"
Cohesion: 0.08
Nodes (14): CommandResult, command_stream(), CommandItem, Metadata, ReturnStatus, ReturnValue, Row, RowsAffected (+6 more)

### Community 151 - "token_fed_auth_info.rs"
Cohesion: 0.15
Nodes (15): decode_accepts_token_length_at_maximum(), decode_consumes_exactly_token_length(), decode_reads_length_prefix_and_parses_body(), decode_rejects_body_shorter_than_token_length(), decode_rejects_oversized_token_length(), FED_AUTH_INFO_ID_SPN, FED_AUTH_INFO_ID_STSURL, ignores_unknown_info_id() (+7 more)

### Community 152 - "stream/token.rs"
Cohesion: 0.13
Nodes (33): decode_reads_all_fields_with_four_byte_line_number(), bounds_each_round_trip_not_total_enumeration(), command_timeout_fires_when_server_stalls_mid_stream(), conn_over(), deadline_resets_after_delivery_then_a_later_stall_trips(), done_token(), env_change_packet_size_above_32767_is_protocol_error(), env_change_packet_size_below_512_is_protocol_error() (+25 more)

### Community 153 - "ado_parser.rs"
Cohesion: 0.19
Nodes (18): ascii_control_bytes_are_not_treated_as_trim_whitespace(), brace_cannot_contain_close_brace(), braces_hold_structural_characters(), double_equals_in_key_is_a_literal_equals(), doubled_quote_embeds_the_quote(), duplicate_keys_last_wins(), empty_pairs_are_ignored(), empty_quoted_value() (+10 more)

### Community 154 - "token_login_ack.rs"
Cohesion: 0.09
Nodes (17): ack_body(), decodes_valid_ack(), invalid_tds_version_errors(), negotiated_version_is_recorded_in_context(), put_b_varchar(), read_b_varchar(), TokenLoginAck, trailing_bytes_within_declared_length_are_ignored() (+9 more)

### Community 155 - "config.rs"
Cohesion: 0.08
Nodes (44): client_cert_source_debug_formats_cert_and_key(), client_certificate_debug_redacts_pkcs12_password(), client_certificate_pkcs12_sets_bundle_source(), client_certificate_sets_cert_and_key_source(), command_timeout_defaults_to_thirty_seconds(), command_timeout_setter_roundtrips(), config_builder_covers_all_setters(), config_builder_defaults_command_timeout() (+36 more)

### Community 156 - "token_col_info.rs"
Cohesion: 0.14
Nodes (11): ColInfo, decode_col_info_advances_consumed_by_name_bytes(), decode_col_info_with_and_without_names(), decode_rejects_colname_overrunning_length(), decode_rejects_invalid_utf16_colname(), decode_rejects_truncated_entry_header(), STATUS_DIFFERENT_NAME, STATUS_EXPRESSION (+3 more)

### Community 157 - "client.rs"
Cohesion: 0.10
Nodes (34): ColumnOrderHint, SortOrder, Ascending, Descending, SqlBulkCopyOptions, accepts_normal_column_identifiers(), accepts_normal_identifiers(), accepts_star_and_bracketed_statement_breakers() (+26 more)

### Community 158 - "guard/cassandra.rs"
Cohesion: 0.12
Nodes (23): a_batch_is_one_statement_read_inside(), after_batch_head(), batched(), batches(), classify(), cql_statements_by_kind(), ends_batch(), kind_of() (+15 more)

### Community 159 - "migrate.rs"
Cohesion: 0.43
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 160 - "col"
Cohesion: 0.13
Nodes (27): arg_text(), b(), c(), cell(), col(), console_history_masks_passwords(), entries(), escaped() (+19 more)

### Community 161 - "MetaDataColumn"
Cohesion: 0.11
Nodes (6): BulkLoadRequest<'a, S>, money_columns(), send_rolls_back_partial_row_on_encode_error(), MetaDataColumn, BytesMutWithDataColumns, BytesMutWithDataColumns<'a>

### Community 163 - "connImport.test.ts"
Cohesion: 0.18
Nodes (7): dupeOf(), hostKey(), parseImport(), INFISICAL_JSON, INFISICAL_TSV, invariants(), parse()

### Community 164 - "TokenEnvChange"
Cohesion: 0.14
Nodes (12): EnvChangeTy, TokenEnvChange, BeginTransaction, ChangeMirror, CommitTransaction, Database, DefectTransaction, Ignored (+4 more)

### Community 167 - "decode.rs"
Cohesion: 0.29
Nodes (9): decode_complete_packet_returns_some(), decode_eof_errors_on_trailing_partial_bytes(), decode_eof_returns_some_for_complete_packet(), decode_incomplete_body_returns_none(), decode_minimal_packet_exactly_header_bytes(), decode_partial_header_returns_none(), decode_rejects_length_below_header(), full_packet_bytes() (+1 more)

### Community 168 - "CErr"
Cohesion: 0.25
Nodes (7): CErr, Db, Lost, Other, code_of(), connect_err(), says()

### Community 169 - "login.rs"
Cohesion: 0.06
Nodes (50): debug_redacts_fed_auth_token(), debug_redacts_login_password(), encode_round_trips_integrated_security_bytes(), encode_to_boxed_slice_returns_exact_len_that_round_trips(), encoded_len_matches_actual_output_length(), FEA_EXT_FEDAUTH, FEA_EXT_TERMINATOR, FED_AUTH_LIBRARYSECURITYTOKEN (+42 more)

### Community 170 - "mssql/tests.rs"
Cohesion: 0.33
Nodes (8): attention_stops_a_running_batch(), catalog_checks(), catalog_reads_the_seed(), conn(), plan(), pw(), seed_script_runs(), the_row_limit_pages_by_top_then_offset()

### Community 171 - "pools.rs"
Cohesion: 0.08
Nodes (13): host_of(), Affected, catalog(), Cells, connect(), err_text(), impl_affected!, impl_cells! (+5 more)

### Community 172 - "db.rs"
Cohesion: 0.03
Nodes (47): BEAT_WAIT, beating(), build_info(), cancel_query(), check_schema(), close_connection(), ColMeta, ColRow (+39 more)

### Community 173 - "PagingState"
Cohesion: 0.38
Nodes (4): DbState, heartbeat(), PageKey, Pages

### Community 174 - "console.rs"
Cohesion: 0.20
Nodes (14): a_dropped_call_waits_for_stopped(), again(), APP, Entry, in_flight(), init(), log(), nothing_is_sent_without_an_app() (+6 more)

### Community 175 - "iterator_ext.rs"
Cohesion: 0.15
Nodes (5): collect_from(), IteratorJoin, join_interleaves_separator_between_elements(), join_single_element_has_no_separator(), T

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
Nodes (139): api, QdPointsReq, MONGO_DOCS, ENGINE_NAME, ImportCandidate, ImportSeed, diagramKey(), ES (+131 more)

### Community 187 - "table_info"
Cohesion: 0.29
Nodes (8): DbState, DkOpen, open_info(), primary_key(), schema_objects(), table_columns(), table_info(), duckdb_runs()

### Community 188 - "Consistency"
Cohesion: 0.33
Nodes (6): Consistency, All, LocalOne, LocalQuorum, One, Quorum

### Community 189 - "Binds"
Cohesion: 0.22
Nodes (9): Binds, AtP, Dollar, Question, binds_trail_as_a_comment(), quoted(), thousands(), with_binds() (+1 more)

### Community 192 - "macros.rs"
Cohesion: 0.40
Nodes (4): from_sql!, into_sql!, to_sql!, uint_enum!

### Community 193 - "read"
Cohesion: 0.42
Nodes (9): closeAt(), entry(), read(), readEnv(), readJson(), readRows(), readYaml(), scalar() (+1 more)

### Community 194 - "SettingsState"
Cohesion: 0.17
Nodes (9): Conn, ConnFile, config_dir(), write_atomic(), load_settings(), read_file(), save_settings(), SettingsState (+1 more)

### Community 195 - "trimmed"
Cohesion: 0.09
Nodes (14): address(), client(), Http, open(), RestClient, .ENGINES, .PING, Sign (+6 more)

### Community 198 - "db/mssql.rs"
Cohesion: 0.11
Nodes (19): ATTENTION_WAIT, CLIENTS, config(), connect_err(), DbState, dial(), heartbeat(), io_err() (+11 more)

### Community 205 - "string.rs"
Cohesion: 0.20
Nodes (12): bigvarchar_bad_shift_jis(), bigvarchar_ignores_lossy_utf16_flag(), bigvarchar_lossy_keeps_bom_looking_bytes(), bigvarchar_lossy_replaces_invalid_code_page_bytes(), bigvarchar_strict_rejects_invalid_code_page_bytes(), decode(), decode_bigvarchar_missing_collation_errors(), nvarchar_lossy_replaces_lone_surrogate() (+4 more)

### Community 206 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 207 - "Ask.tsx"
Cohesion: 0.07
Nodes (39): lucide-react, Actions(), Alt(), ConfirmAsk(), Effects(), GuardAsk(), Ico(), ICONS (+31 more)

### Community 208 - "[0.1.4] - 2026-11-30"
Cohesion: 0.50
Nodes (4): [0.1.4] - 2026-11-30, Added, Changed, Fixed

### Community 216 - "Changelog"
Cohesion: 0.22
Nodes (9): [0.0.1] - 2026-11-18, [0.1.0] - 2026-11-19, [0.1.3] - 2026-11-26, Added, Added, Added, Changed, Changed (+1 more)

### Community 220 - "ExecuteResult"
Cohesion: 0.15
Nodes (9): command_result(), command_result_into_iter_yields_each_record_set(), command_result_scalar_accessors(), command_result_to_query_result_indexes_record_sets(), command_result_try_return_value_reads_named_out_param(), execute_result_into_iter_yields_each_count(), execute_result_rows_affected_preserves_order_and_values(), ExecuteResult (+1 more)

### Community 221 - "text.rs"
Cohesion: 0.27
Nodes (11): decode(), decode_ntext_lossy_replaces_lone_surrogate(), decode_ntext_lossy_still_rejects_odd_length(), decode_ntext_reads_utf16_payload(), decode_ntext_rejects_odd_byte_length(), decode_ntext_strict_rejects_lone_surrogate(), decode_null_when_ptr_len_zero(), decode_text_lossy_replaces_invalid_code_page_bytes() (+3 more)

### Community 231 - "AdoNetConfig"
Cohesion: 0.22
Nodes (6): AdoNetConfig, AdoNetString, basic_pairs(), parse(), skip_trailing(), whitespace_between_pairs_is_ignored()

### Community 232 - "catalog.rs"
Cohesion: 0.20
Nodes (10): columns_of(), CqlCol, open_info(), primary_key(), query_rows(), schema_objects(), schema_of(), shown() (+2 more)

### Community 233 - "Flag"
Cohesion: 0.22
Nodes (5): Flag, Cancel, Err, Ping, Write

### Community 236 - "clickhouse/tests.rs"
Cohesion: 0.39
Nodes (7): an_error_after_the_rows_of_a_format_of_ones_own(), ch(), ch_conn(), clickhouse_runs(), lines_become_columns_rows_and_progress(), one(), test()

### Community 239 - "DbState"
Cohesion: 0.06
Nodes (19): Beat, DbState, ALL, Cassandra, Clickhouse, Driver, Duckdb, ELASTIC (+11 more)

### Community 240 - "qd_req.rs"
Cohesion: 0.23
Nodes (8): is_final(), kind(), KINDS, kinds(), kinds_by_endpoint(), one(), ops_name_the_endpoint_or_the_request(), READ_POINTS

### Community 245 - "reorder_bytes"
Cohesion: 0.60
Nodes (3): reorder_bytes(), reorder_bytes_is_its_own_inverse(), reorder_bytes_swaps_the_guid_groups()

### Community 246 - "bulk_load.rs"
Cohesion: 0.09
Nodes (14): NullIo, ColumnFlag, CaseSensitive, Computed, Encrypted, FixedLenClrType, Hidden, Identity (+6 more)

### Community 247 - "PacketHeader"
Cohesion: 0.17
Nodes (8): batch_constructor(), batch_header_type_and_status(), login_constructor(), login_header_type_and_status(), PacketHeader, set_status_mutates_header(), set_status_updates_status(), set_type_updates_type()

### Community 248 - "Who"
Cohesion: 0.29
Nodes (4): Ctx, Who, App, You

### Community 252 - ".server"
Cohesion: 0.22
Nodes (8): server_parsing_local(), server_parsing_local_no_tcp(), server_parsing_missing_key(), server_parsing_no_browser(), server_parsing_no_port(), server_parsing_no_tcp(), server_parsing_with_browser(), server_parsing_with_browser_and_port()

### Community 255 - "LegacyGuard"
Cohesion: 0.21
Nodes (8): LegacyGuard, Confirm, Run, Verify, TlsMode, Insecure, Off, On

### Community 257 - ".from_ado_string"
Cohesion: 0.29
Nodes (6): ado_integrated_security_sspi_with_credentials_uses_windows_ntlm(), ado_integrated_security_sspi_with_partial_credentials_uses_windows(), from_ado_string_populates_optional_fields(), from_ado_string_trust_cert_and_ca_conflict_errors(), from_ado_string_trust_cert_ca_populates_extra_cas(), from_ado_string_trust_cert_populates_bypass()

### Community 259 - "mongosh.ts"
Cohesion: 0.60
Nodes (4): esc(), highlightMongo(), mongoStatementAt(), runs()

### Community 261 - "run"
Cohesion: 0.29
Nodes (6): query(), run(), Step, Cancelled, Done, Failed

### Community 263 - "tiberius/src/lib.rs"
Cohesion: 0.12
Nodes (17): SqlBulkCopyOption, CheckConstraints, FireTriggers, KeepIdentity, KeepNulls, TableLock, Client, components_are_combined_with_or_not_xor() (+9 more)

### Community 265 - "rediscli.ts"
Cohesion: 0.60
Nodes (4): esc(), highlightRedis(), line(), redisCommandAt()

### Community 266 - "db/clickhouse.rs"
Cohesion: 0.07
Nodes (36): Answer, bare(), cell(), ChErr, Lost, Other, Server, CHOpen (+28 more)

### Community 273 - "SearchAuth"
Cohesion: 0.50
Nodes (4): SearchAuth, Basic, Key, None

### Community 278 - "token_order.rs"
Cohesion: 0.36
Nodes (6): consumes_exactly_declared_length(), decodes_column_indexes(), decodes_empty(), rejects_length_longer_than_content(), rejects_odd_length(), TokenOrder

### Community 299 - "ColumnEditor.tsx"
Cohesion: 0.07
Nodes (70): sql-formatter, FinalLine(), AlterColumnsAsk(), ColumnEditor(), LABEL, plural(), tabWhere(), useEditTarget() (+62 more)

### Community 304 - "AGENTS.md"
Cohesion: 0.33
Nodes (5): AGENTS.md, Implementation work: parallel agents, never one long agent, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component

### Community 305 - "[0.1.1] - 2026-11-20"
Cohesion: 0.50
Nodes (4): [0.1.1] - 2026-11-20, Added, Changed, Fixed

### Community 306 - "[0.1.2] - 2026-11-25"
Cohesion: 0.50
Nodes (4): [0.1.2] - 2026-11-25, Added, Changed, Fixed

### Community 307 - "SecurityLevel"
Cohesion: 0.50
Nodes (4): SecurityLevel, Low, None, Strict

### Community 313 - "UpdateChip"
Cohesion: 0.43
Nodes (3): UpdateChip(), UpdateState, Updates

### Community 315 - "datetimeoffsetn.rs"
Cohesion: 0.46
Nodes (5): decode(), rejects_out_of_range_offset_field(), rejects_underlength_value_instead_of_panicking(), rejects_unrepresentable_offset_conversion_instead_of_panicking(), wire_bytes()

### Community 319 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, tauri, typecheck

## Knowledge Gaps
- **258 isolated node(s):** `QueryDescriptor`, `TraceActivity`, `TransactionDescriptor`, `Cancelled`, `BigBinary` (+253 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1728 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **116 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ColumnData` connect `IntoSql` to `Row`, `column_data.rs`, `from_sql.rs`, `tiberius/src/lib.rs`, `.decode`, `.encode`, `rpc_request.rs`, `codec/token.rs`, `TokenRow`, `sql_variant.rs`, `stream/command.rs`, `token_col_metadata.rs`, `tds/time.rs`, `datetimeoffsetn.rs`, `super`, `row.rs`, `string.rs`, `numeric.rs`, `to_sql.rs`, `ExecuteResult`, `text.rs`, `cow`, `Client<S>`, `Numeric`, `type_info_tvp.rs`, `money.rs`, `src/command.rs`, `bulk_load.rs`, `tiberius/src/lib.rs`, `Encode`, `chrono.rs`, `time/time.rs`?**
  _High betweenness centrality (0.032) - this node is a cross-community bridge._
- **Are the 106 inferred relationships involving `DbState` (e.g. with `open_info()` and `schema_objects()`) actually correct?**
  _`DbState` has 106 INFERRED edges - model-reasoned connections that need verification._
- **What connects `QueryDescriptor`, `TraceActivity`, `TransactionDescriptor` to the rest of the system?**
  _258 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `mongo.rs` be split into smaller, more focused modules?**
  _Cohesion score 0.05982905982905983 - nodes in this community are weakly interconnected._
- **Why does `SqlReadBytes` connect `SqlReadBytes` to `TokenDone`, `column_data.rs`, `codec/token.rs`, `token_error.rs`, `Connection<S>`, `token_feature_ext_ack.rs`, `sql_variant.rs`, `token_env_change.rs`, `token_order.rs`, `token_fed_auth_info.rs`, `token_col_metadata.rs`, `stream/token.rs`, `token_login_ack.rs`, `tds/time.rs`, `token_col_info.rs`, `client.rs`, `connection.rs`, `sql_read_bytes.rs`, `datetimeoffsetn.rs`, `super`, `string.rs`, `numeric.rs`, `text.rs`, `Context`, `cow`, `token_tab_name.rs`, `TypeInfo`, `money.rs`, `bulk_load.rs`, `tiberius/src/lib.rs`?**
  _High betweenness centrality (0.026) - this node is a cross-community bridge._
- **Should `State` be split into smaller, more focused modules?**
  _Cohesion score 0.03508771929824561 - nodes in this community are weakly interconnected._
- **Why does `Error` connect `Error` to `column_data.rs`, `token_error.rs`, `.encode`, `tiberius/src/lib.rs`, `codec/token.rs`, `token_feature_ext_ack.rs`, `sql_variant.rs`, `token_env_change.rs`, `token_fed_auth_info.rs`, `token_col_metadata.rs`, `stream/token.rs`, `token_login_ack.rs`, `decode.rs`, `header.rs`, `super`, `row.rs`, `string.rs`, `numeric.rs`, `native_tls_stream.rs`, `jdbc.rs`, `pre_login.rs`, `ExecuteResult`, `text.rs`, `token_tab_name.rs`, `rustls_tls_stream.rs`, `TypeInfo`, `money.rs`, `Collation`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._