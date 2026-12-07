# Graph Report - ypacapy  (2026-12-07)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 6836 nodes · 17561 edges · 219 communities (199 shown, 20 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 1040 edges (avg confidence: 0.77)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `53b5a66d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- src/types.ts
- QueryResults.tsx
- DbState
- column_data.rs
- db.rs
- Home.tsx
- connection.rs
- bufmut
- ColumnData
- DiagramPane.tsx
- App.tsx
- DocCards.tsx
- ResultGrid.tsx
- SettingsModal.tsx
- sql_variant.rs
- connImport.ts
- rustls_tls_stream.rs
- Ask.tsx
- db/tests.rs
- Req
- token_col_metadata.rs
- sql_read_bytes.rs
- header.rs
- db/clickhouse.rs
- mongo.rs
- ColumnEditor.tsx
- Context
- tds/time.rs
- State
- stream/query.rs
- redis.rs
- numeric.rs
- guard.rs
- pools.rs
- qdrant.rs
- keychain.rs
- rest.rs
- CodeEditor.tsx
- ConnectModal.tsx
- client.rs
- codec.rs
- native_tls_stream.rs
- with
- row.rs
- ReceivedToken
- exec
- package.json
- AboutModal.tsx
- config.rs
- Pool
- jdbc.rs
- net.rs
- stream/token.rs
- super
- pre_login.rs
- mongo_shell.rs
- SqlReadBytes
- Config
- redis_cli.rs
- tls.rs
- stream/command.rs
- ConsoleHistory.tsx
- token_env_change.rs
- outcome.rs
- elastic.rs
- ColumnType
- Error
- tiberius/src/lib.rs
- money.rs
- console.rs
- src/query.rs
- TypeInfo
- Collation
- Encode
- db/cassandra.rs
- check.yml
- from_sql.rs
- Engine
- EOpen
- smol.rs
- mssql/run.rs
- conns.rs
- token_row.rs
- cassandra/tests.rs
- AuthMethod
- time/time.rs
- SettingsState
- certs.rs
- MetaDataColumn
- build-window.mjs
- Classified
- Numeric
- rules
- TokenDone
- duckdb/run.rs
- steps
- chrono.rs
- .new
- Row
- BaseMetaDataColumn
- db/duckdb.rs
- Log
- paths.rs
- col
- connUrl.ts
- Engine
- tauri.conf.json
- TokenRow
- mssql/tests.rs
- guard/mssql.rs
- src/auth.rs
- run
- schema.rs
- token_error.rs
- pages.yml
- [Unreleased]
- store.rs
- token_login_ack.rs
- cassandra/catalog.rs
- Collected
- guard/tests.rs
- Client<S>
- QOpen
- Kind
- cassandra/values.rs
- mongo.js
- token_fed_auth_info.rs
- GuardState
- result.rs
- themes.ts
- ado_parser.rs
- .new
- src-tauri/src/lib.rs
- db/mssql.rs
- rpc_request.rs
- BytesMutWithTypeInfo<'a>
- token_col_info.rs
- type_info_tvp.rs
- duckdb/values.rs
- [0.1.0] - 2026-11-19
- guard/cassandra.rs
- ConfigString
- string.rs
- token_tab_name.rs
- run
- tokens.rs
- .into_sql
- decode_wire
- Packet
- login.rs
- Poll
- token_session_state.rs
- CErr
- Tok
- compilerOptions
- TODO: Windows build (.msi / NSIS .exe)
- ypacapy
- decode.rs
- What to test where
- SOpen
- .verify_server_cert
- table_info
- .build_rpc_params
- token_feature_ext_ack.rs
- RpcProcId
- Phase 1: usable build
- [0.0.1] - 2026-11-18
- guard/duckdb.rs
- bulk_load.rs
- text.rs
- [0.1.1] - 2026-11-20
- .password
- LegacyGuard
- token_sspi.rs
- Tiberius
- RpcParam
- src/command.rs
- Beat
- duckdb/tests.rs
- run
- PageErr
- SqlRun
- AdoNetConfig
- TlsStream<S>
- serialize
- [0.1.2] - 2026-11-25
- [0.1.3] - 2026-11-26
- [0.1.4] - 2026-11-30
- Approval
- .server
- OptionFlag1
- OptionFlag2
- token_info.rs
- migrate.rs
- remember
- Who
- PageKey
- Changelog
- default.json
- Consistency
- SslMode
- SqlBulkCopyOption
- OptionFlag3
- check-version.ts
- macros.rs
- elastic.sh
- redis.sh
- tauri.windows.conf.json
- linux-keychain-test.sh
- qdrant.sh
- ParseError
- tiberius
- Saved
- YPACAPY-PATCH.md

## God Nodes (most connected - your core abstractions)
1. `ColumnData` - 148 edges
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
- 1-file cycle: `src-tauri/vendor/tiberius/src/client.rs -> src-tauri/vendor/tiberius/src/client.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/lib.rs -> src-tauri/vendor/tiberius/src/lib.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 1-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard.rs`
- 1-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/auth.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/error.rs -> src-tauri/vendor/tiberius/src/error.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/to_sql.rs -> src-tauri/vendor/tiberius/src/to_sql.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/command.rs -> src-tauri/vendor/tiberius/src/command.rs`
- 1-file cycle: `src-tauri/src/guard/tokens.rs -> src-tauri/src/guard/tokens.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/sql_read_bytes.rs -> src-tauri/vendor/tiberius/src/sql_read_bytes.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs -> src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/numeric.rs -> src-tauri/vendor/tiberius/src/tds/numeric.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/auth.rs -> src-tauri/vendor/tiberius/src/client/auth.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/tokens.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/mssql.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/guard.rs -> src-tauri/src/auth.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/result.rs -> src-tauri/vendor/tiberius/src/tds/stream/command.rs -> src-tauri/vendor/tiberius/src/result.rs`

## Hyperedges (group relationships)
- **Engines added in 0.1.5 (Unreleased)** — changelog_duckdb_engine, changelog_mariadb_engine, changelog_cassandra_engine, changelog_clickhouse_engine, changelog_cockroachdb_engine, changelog_qdrant_engine, changelog_sql_server_engine, changelog_elasticsearch_opensearch_engine [EXTRACTED 1.00]
- **ER diagram feature** — changelog_er_diagrams, changelog_saved_diagram_layouts, changelog_diagram_export, changelog_opengrip [EXTRACTED 1.00]
- **Write guard across engines and editors** — changelog_write_guard, changelog_mongo_write_guard, changelog_redis_write_guard, changelog_column_editor, changelog_mongo_document_edit, changelog_redis_key_editing [EXTRACTED 1.00]

## Communities (219 total, 20 thin omitted)

### Community 0 - "src/types.ts"
Cohesion: 0.03
Nodes (155): CardExtra, VecState, DoneView, api, QdPointsReq, MONGO_DOCS, EngineCaps, diagramKey() (+147 more)

### Community 1 - "QueryResults.tsx"
Cohesion: 0.05
Nodes (117): lucide-react, ConnWork(), CollectionPane(), Box(), DocResults(), Err, FieldPath(), FindBar() (+109 more)

### Community 2 - "DbState"
Cohesion: 0.05
Nodes (22): open_info(), schema_objects(), table_columns(), table_info(), close_connection(), DbState, ALL, Cassandra (+14 more)

### Community 3 - "column_data.rs"
Cohesion: 0.04
Nodes (108): Encoding, bigchar_encode_missing_collation_errors(), bigchar_too_long_errors(), bigchar_unrepresentable_character_errors(), binary_too_long_errors(), binary_with_varlen_bigbinary(), binary_with_varlen_bigvarbin(), bit_with_fixedlen_bit() (+100 more)

### Community 4 - "db.rs"
Cohesion: 0.03
Nodes (58): find(), scope(), BEAT_WAIT, beating(), build_info(), cancel_query(), check_schema(), col() (+50 more)

### Community 5 - "Home.tsx"
Cohesion: 0.04
Nodes (60): react, TestLine, ConnTile(), EngineIcon(), GLYPHS, GroupSelect(), address(), dropAttr() (+52 more)

### Community 6 - "connection.rs"
Cohesion: 0.04
Nodes (31): bulk_send_rejects_poisoned_connection(), bulk_write_clears_poison_on_success(), bulk_write_failure_leaves_connection_poisoned(), cancel_request_rejects_poisoned_connection(), check_tls_backend_available(), command_timeout_does_not_bound_the_connect_handshake(), connect_honors_handshake_timeout_without_tls(), connect_times_out_when_server_stalls_after_tcp() (+23 more)

### Community 7 - "bufmut"
Cohesion: 0.04
Nodes (55): IntoSqlReadBytes, BatchRequest, BatchRequest<'a>, encode_is_byte_exact(), decode(), decode_invalid_length_errors(), decode_nonzero_byte_is_true(), decode_zero_byte_is_false() (+47 more)

### Community 8 - "ColumnData"
Cohesion: 0.03
Nodes (35): &'a str, &'a [u8], &'a XmlData, FromSql, decode(), column_data_from_sql_owned_passes_through(), ColumnData, ColumnData<'a> (+27 more)

### Community 9 - "DiagramPane.tsx"
Cohesion: 0.06
Nodes (67): blobBase64(), CODE, CodeDialog(), DiagramPicker(), ImageDialog(), palette(), Box, BoxItem (+59 more)

### Community 10 - "App.tsx"
Cohesion: 0.05
Nodes (63): zustand, App(), AppStrip(), closeTabOrModal(), openSettings(), SIDEBAR_DEFAULT, stack(), TABLE_PANES (+55 more)

### Community 11 - "DocCards.tsx"
Cohesion: 0.08
Nodes (65): DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit, EMPTY (+57 more)

### Community 12 - "ResultGrid.tsx"
Cohesion: 0.06
Nodes (57): react-dom, @tauri-apps/plugin-dialog, EnumEditor(), Cell(), CellEditor(), GridRow, jsonHtml(), ShellText() (+49 more)

### Community 13 - "SettingsModal.tsx"
Cohesion: 0.07
Nodes (58): @tauri-apps/api, ConnectForm(), CASS_CONSISTENCY, ConsistencyItem(), fromTri(), OptUnit(), Protection, protectionOf() (+50 more)

### Community 14 - "sql_variant.rs"
Cohesion: 0.07
Nodes (63): check_data_len(), check_prop_bytes(), decode(), decode_bigint(), decode_bigvarchar_wrong_prop_bytes_errors(), decode_binary(), decode_binary_wrong_prop_bytes_errors(), decode_bit() (+55 more)

### Community 15 - "connImport.ts"
Cohesion: 0.06
Nodes (62): ENGINE_NAME, ENGINES, MY_TYPES, OWN, PG_TYPES, PORTS, SQL, addGroup() (+54 more)

### Community 16 - "rustls_tls_stream.rs"
Cohesion: 0.06
Nodes (47): RootSource, Native, WebpkiRoots, TrustConfig, build_trust_store(), build_trust_store_accepts_multi_cert_ca_file(), build_trust_store_accumulates_multiple_extra_cas(), build_trust_store_augments_system_roots_with_custom_ca() (+39 more)

### Community 17 - "Ask.tsx"
Cohesion: 0.07
Nodes (35): Actions(), Alt(), ConfirmAsk(), Effects(), GuardAsk(), Ico(), ICONS, PromptAsk() (+27 more)

### Community 18 - "db/tests.rs"
Cohesion: 0.06
Nodes (43): cancel(), cancel_takes_only_a_session_id(), cockroach_runs(), crdb(), RETRY, retry(), SESSION_ID, TABLES (+35 more)

### Community 19 - "Req"
Cohesion: 0.06
Nodes (41): parse_errors_give_qdrant_examples(), .EXAMPLES, .EXAMPLES, Reply, elasticsearch_parse_errors_keep_its_examples(), qdrant_parse_errors_give_qdrant_examples(), bulk_bodies_are_one_object_per_line(), comment() (+33 more)

### Community 20 - "token_col_metadata.rs"
Cohesion: 0.06
Nodes (36): column(), decode_all_ones_column_count_yields_empty(), display_escapes_closing_bracket_in_column_name(), display_formats_fixed_len_money_and_datetime_types(), display_formats_more_types(), display_formats_tds73_date_time_types(), display_formats_udt_and_decimaln(), display_formats_various_types() (+28 more)

### Community 21 - "sql_read_bytes.rs"
Cohesion: 0.05
Nodes (22): bulk_read_appends_to_existing_buffer(), bulk_read_matches_source_across_packet_boundaries(), bulk_read_over_large_len_reserves_at_most_one_window(), bulk_read_truncated_value_is_unexpected_eof(), bulk_read_windows_when_len_exceeds_cap(), bulk_read_zero_len_is_noop(), BytesMut, BytesMutReader (+14 more)

### Community 22 - "header.rs"
Cohesion: 0.07
Nodes (37): assert_same(), attention_packet_encodes_with_length_of_header(), attention_packet_header_encodes_to_eight_bytes(), attention_packet_header_fields(), batch_constructor(), batch_header_type_and_status(), bulk_load_constructor(), bulk_load_header_type_and_status() (+29 more)

### Community 23 - "db/clickhouse.rs"
Cohesion: 0.07
Nodes (38): emit(), Answer, bare(), ChErr, Lost, Other, Server, CHOpen (+30 more)

### Community 24 - "mongo.rs"
Cohesion: 0.08
Nodes (30): canonical(), client_options(), code_name(), coll_text(), collections(), CollInfo, connect(), database_of() (+22 more)

### Community 25 - "ColumnEditor.tsx"
Cohesion: 0.09
Nodes (55): FinalLine(), AlterColumnsAsk(), ColumnEditor(), LABEL, plural(), tabWhere(), highlightJson(), highlightPlain() (+47 more)

### Community 26 - "Context"
Cohesion: 0.07
Nodes (15): AnswerPreloginThenSilent, FailingIo, NullIo, SilentServer, TokenColMetaData, command_timeout_defaults_to_none_and_roundtrips(), Context, lossy_utf16_defaults_to_false_and_roundtrips() (+7 more)

### Community 27 - "tds/time.rs"
Cohesion: 0.08
Nodes (19): Date, date_accessor_and_new(), date_new_panics_on_overflow(), date_round_trip(), DateTime, DateTime2, datetime2_round_trip_and_accessors(), datetime_accessors() (+11 more)

### Community 29 - "stream/query.rs"
Cohesion: 0.09
Nodes (32): page_notes_count_pages_from_one(), collect(), collect_propagates_errors(), collect_results(), columns(), leading_row_is_not_discarded(), meta(), metadata_without_rows_yields_one_empty_result_set() (+24 more)

### Community 30 - "redis.rs"
Cohesion: 0.07
Nodes (24): arg_text(), client(), connect(), db_of(), DbState, err_text(), heartbeat(), KeyInfo (+16 more)

### Community 31 - "numeric.rs"
Cohesion: 0.06
Nodes (19): IteratorJoin, join_interleaves_separator_between_elements(), join_single_element_has_no_separator(), calculates_precision_correctly(), decode_accepts_magnitude_at_i128_max_but_rejects_beyond(), decode_d128_keeps_high_and_low_words(), decode_rejects_invalid_sign_and_length(), decode_rejects_len17_magnitude_over_i128_max() (+11 more)

### Community 32 - "guard.rs"
Cohesion: 0.07
Nodes (27): BIG_LIMIT, classify(), classify_stmt(), classify_tokens(), crdb_scan(), is_query(), is_show(), keyword_kinds() (+19 more)

### Community 33 - "pools.rs"
Cohesion: 0.05
Nodes (20): Sqlx, host_of(), Affected, PG_ROUTINES, schema_objects(), sqlx_schema_objects(), sqlx_table_columns(), sqlx_table_info() (+12 more)

### Community 34 - "qdrant.rs"
Cohesion: 0.11
Nodes (43): capitalise(), coll_path(), dim_of(), errors_and_titles(), info_of(), Mode, Browse, Similar (+35 more)

### Community 35 - "keychain.rs"
Cohesion: 0.07
Nodes (29): attrs(), check_passphrase(), clear_passphrase(), connect(), delete(), derive(), err(), failed() (+21 more)

### Community 36 - "rest.rs"
Cohesion: 0.08
Nodes (21): cat_table(), hits_table(), shown(), shown(), cell(), close(), col_type(), flatten() (+13 more)

### Community 37 - "CodeEditor.tsx"
Cohesion: 0.07
Nodes (37): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, Base (+29 more)

### Community 38 - "ConnectModal.tsx"
Cohesion: 0.08
Nodes (40): CONN_TABS, ConnectModal(), ConnectProps, ConnTab, ImpField, MISS_FIELDS, seedKey(), seedKeys (+32 more)

### Community 39 - "client.rs"
Cohesion: 0.09
Nodes (35): ColumnOrderHint, SortOrder, Ascending, Descending, SqlBulkCopyOptions, accepts_normal_column_identifiers(), accepts_normal_identifiers(), accepts_star_and_bracketed_statement_breakers() (+27 more)

### Community 40 - "codec.rs"
Cohesion: 0.08
Nodes (31): ALL_HEADERS_LEN_TX, AllHeaderTy, QueryDescriptor, TraceActivity, TransactionDescriptor, encode_all_headers_tx(), encode_all_headers_tx_is_byte_exact(), encode_b_varchar() (+23 more)

### Community 41 - "native_tls_stream.rs"
Cohesion: 0.08
Nodes (26): ClientCertificate, ClientCertSource, CertAndKey, Pkcs12, ExtraCa, Bundle, File, invalid_cert_error() (+18 more)

### Community 42 - "with"
Cohesion: 0.05
Nodes (45): needs, runs-on, steps, strategy, outputs, runs-on, steps, GITHUB_TOKEN (+37 more)

### Community 43 - "row.rs"
Cohesion: 0.13
Nodes (32): builder_binary_round_trip(), builder_bool_round_trip(), builder_by_index_and_by_name_agree(), builder_column_metadata_preserved(), builder_datetime_variants_round_trip_raw_cells(), builder_duplicate_column_names_resolve_to_first_by_name(), builder_empty_column_name_and_raw_prefix_only_lookup(), builder_empty_row_has_no_cells_or_columns() (+24 more)

### Community 44 - "ReceivedToken"
Cohesion: 0.11
Nodes (22): ReceivedToken, AltRow, ColInfo, Done, DoneInProc, DoneProc, EnvChange, Error (+14 more)

### Community 45 - "exec"
Cohesion: 0.11
Nodes (21): Args, collect(), exec(), exec_db(), ExecErr, Mongo, Usage, explain() (+13 more)

### Community 46 - "package.json"
Cohesion: 0.06
Nodes (42): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+34 more)

### Community 47 - "AboutModal.tsx"
Cohesion: 0.10
Nodes (33): DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line() (+25 more)

### Community 48 - "config.rs"
Cohesion: 0.09
Nodes (34): ado_integrated_security_sspi_with_credentials_uses_windows_ntlm(), ado_integrated_security_sspi_with_partial_credentials_uses_windows(), client_cert_source_debug_formats_cert_and_key(), client_certificate_debug_redacts_pkcs12_password(), client_certificate_pkcs12_sets_bundle_source(), client_certificate_sets_cert_and_key_source(), command_timeout_setter_roundtrips(), config_builder_defaults_command_timeout() (+26 more)

### Community 50 - "Pool"
Cohesion: 0.11
Nodes (30): add_uniques(), among(), diagram(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of() (+22 more)

### Community 51 - "jdbc.rs"
Cohesion: 0.05
Nodes (6): JdbcConfig, server_parsing_no_browser(), server_parsing_no_jdbc_no_browser(), server_parsing_with_browser(), server_parsing_with_browser_and_port(), ServerDefinition

### Community 52 - "net.rs"
Cohesion: 0.11
Nodes (12): answers(), host_names(), NoCheck, nodes_of(), Reach, reach_node(), REACH_WAIT, reachable() (+4 more)

### Community 53 - "stream/token.rs"
Cohesion: 0.13
Nodes (33): bounds_each_round_trip_not_total_enumeration(), command_timeout_fires_when_server_stalls_mid_stream(), conn_over(), deadline_resets_after_delivery_then_a_later_stall_trips(), done_token(), env_change_packet_size_above_32767_is_protocol_error(), env_change_packet_size_below_512_is_protocol_error(), env_change_packet_size_in_range_is_applied() (+25 more)

### Community 54 - "super"
Cohesion: 0.08
Nodes (17): apply_edits(), exec(), Applied, Done, Failed, Miss, TimedOut, missed() (+9 more)

### Community 55 - "pre_login.rs"
Cohesion: 0.10
Nodes (29): ActivityId, decode_accepts_zero_length_threadid(), decode_reads_nonce_option(), decode_rejects_invalid_encryption_value(), decode_rejects_invalid_threadid_length(), decode_rejects_unsupported_token(), negotiated_encryption_off_and_strict(), negotiated_encryption_rejects_declined_level() (+21 more)

### Community 56 - "mongo_shell.rs"
Cohesion: 0.15
Nodes (20): command_kind(), date(), describe(), err(), errors_point_at_the_place(), guard_kinds(), int(), kind() (+12 more)

### Community 57 - "SqlReadBytes"
Cohesion: 0.06
Nodes (6): SqlReadBytes, decode(), rejects_out_of_range_offset_field(), rejects_underlength_value_instead_of_panicking(), rejects_unrepresentable_offset_conversion_instead_of_panicking(), wire_bytes()

### Community 58 - "Config"
Cohesion: 0.07
Nodes (3): Config, config_builder_covers_all_setters(), ConfigBuilder

### Community 59 - "redis_cli.rs"
Cohesion: 0.08
Nodes (33): query(), classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W (+25 more)

### Community 60 - "tls.rs"
Cohesion: 0.13
Nodes (12): CapturingStream, MaybeTlsStream, Raw, MaybeTlsStream<S>, Tls, MockStream, non_prelogin_packet_type_is_rejected(), poll_header() (+4 more)

### Community 61 - "stream/command.rs"
Cohesion: 0.09
Nodes (15): type_name(), Column, command_stream(), CommandItem, Metadata, ReturnStatus, ReturnValue, Row (+7 more)

### Community 62 - "ConsoleHistory.tsx"
Cohesion: 0.09
Nodes (28): ConsoleHistory(), EntryCard(), Fold(), Hist, keep(), kept(), lineSegs(), markErr() (+20 more)

### Community 63 - "token_env_change.rs"
Cohesion: 0.10
Nodes (26): decode_begin_transaction_reads_descriptor(), decode_begin_transaction_wrong_length_errors(), decode_commit_rollback_defect_transaction(), decode_database_roundtrip(), decode_invalid_type_byte_errors(), decode_packet_size_parses_numbers(), decode_routing_reads_host_and_port(), decode_rtls_yields_change_mirror() (+18 more)

### Community 64 - "outcome.rs"
Cohesion: 0.08
Nodes (23): infos(), Note, NoteKind, Err, Info, Note, Print, ReadStats (+15 more)

### Community 65 - "elastic.rs"
Cohesion: 0.12
Nodes (26): buckets(), cloud_ids_point_at_the_cluster(), cloud_url(), elastic_live(), errors_read_like_dev_tools(), es_count(), es_index_info(), es_search() (+18 more)

### Community 66 - "ColumnType"
Cohesion: 0.06
Nodes (36): column_type_from_xml_and_udt_type_info(), ColumnType, BigBinary, BigChar, BigVarBin, BigVarChar, Bitn, Daten (+28 more)

### Community 67 - "Error"
Cohesion: 0.08
Nodes (15): code_and_is_deadlock(), Error, BulkInput, Conversion, Gssapi, Io, ParseInt, Protocol (+7 more)

### Community 68 - "tiberius/src/lib.rs"
Cohesion: 0.09
Nodes (20): components_are_combined_with_or_not_xor(), encode_driver_version(), get_driver_version(), get_driver_version_encodes_the_crate_version(), non_numeric_components_contribute_zero(), packs_each_component_into_its_own_byte(), shift_moves_components_left_not_right(), MAX_TOKEN_BODY (+12 more)

### Community 69 - "money.rs"
Cohesion: 0.12
Nodes (32): decode(), decode_bytes(), decode_bytes_invalid_length_panics(), decode_bytes_scaled(), decode_invalid_length_errors(), decode_money_arm(), decode_smallmoney_arm(), encode() (+24 more)

### Community 70 - "console.rs"
Cohesion: 0.11
Nodes (25): a_dropped_call_waits_for_stopped(), again(), APP, Binds, AtP, Dollar, Question, binds_trail_as_a_comment() (+17 more)

### Community 71 - "src/query.rs"
Cohesion: 0.09
Nodes (11): Client, a_generated_list_matches_the_number_of_bound_parameters(), binding_an_empty_iterator_binds_nothing(), binding_an_iterator_counts_every_item(), placeholders_have_no_trailing_separator(), Query, Query<'a>, .MAX_PARAMETERS (+3 more)

### Community 72 - "TypeInfo"
Cohesion: 0.12
Nodes (25): date_typeinfo_round_trips_without_scale_byte(), decode_accepts_precision_38_and_scale_below_precision(), decode_accepts_scale_equal_to_precision(), decode_intn_reads_one_byte_length(), decode_rejects_invalid_type_byte(), decode_rejects_out_of_range_precision_scale(), decode_rejects_scale_greater_than_precision(), decode_timen_reads_one_byte_scale() (+17 more)

### Community 73 - "Collation"
Cohesion: 0.11
Nodes (17): VarLenContext, accessors_split_info_and_sort_id(), Collation, derives_eq_and_copy(), display_falls_back_to_none_on_unknown(), display_uses_encoding_name(), encoding_from_lcid_when_sort_id_zero(), encoding_from_sort_id_when_present() (+9 more)

### Community 74 - "Encode"
Cohesion: 0.10
Nodes (11): decode(), decode_null_xml(), decode_present_xml(), Encode, encode_writes_plp_header_and_backpatches_length(), xml_data_with_schema(), xml_data_without_schema(), xml_schema_accessors() (+3 more)

### Community 75 - "db/cassandra.rs"
Cohesion: 0.11
Nodes (10): cl_name(), connect(), consistency_of(), COpen, DbState, KEPT_PAGES, open_in(), profile() (+2 more)

### Community 76 - "check.yml"
Cohesion: 0.07
Nodes (32): runs-on, steps, strategy, concurrency, cancel-in-progress, group, defaults, run (+24 more)

### Community 77 - "from_sql.rs"
Cohesion: 0.08
Nodes (14): binary_owned_and_borrowed_slice(), binary_wrong_variant_errors(), FromSqlOwned, String, string_owned_and_borrowed_str(), string_wrong_variant_errors(), Vec<u8>, xml_data_owned_and_borrowed() (+6 more)

### Community 78 - "Engine"
Cohesion: 0.16
Nodes (25): RunItem, ImportCandidate, ImportResult, parseImport(), tlsDefault(), TlsInputs, Conn, Engine (+17 more)

### Community 79 - "EOpen"
Cohesion: 0.06
Nodes (8): EOpen, .ENGINES, .KINDS, .PING, Console, .KINDS, open_info(), Said

### Community 80 - "smol.rs"
Cohesion: 0.10
Nodes (11): get_port_from_sql_browser_reply(), connect_addr(), TcpStream, SqlBrowser, SSRP_CLIENT_UNICAST, SSRP_REPLY_BUF_LEN, SSRP_TIMEOUT_MS, connect_addr() (+3 more)

### Community 81 - "mssql/run.rs"
Cohesion: 0.10
Nodes (16): is_lost(), Batches, columns_of(), connect_failed(), Gathered, NO_ORDER, NoNextPage, Page (+8 more)

### Community 82 - "conns.rs"
Cohesion: 0.15
Nodes (26): clean_group(), conn(), ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection(), duplicate_connection(), group_is_trimmed_and_blank_is_none() (+18 more)

### Community 83 - "token_row.rs"
Cohesion: 0.11
Nodes (13): basic_container_operations(), decode_nbc_before_colmetadata_is_protocol_error(), decode_nbc_uses_bitmap_for_nulls(), decode_reads_columns_from_cached_meta(), encode_matching_columns_round_trip(), into_iter_yields_owned_values(), partial_row_can_be_rolled_back_on_encode_error(), row_before_colmetadata_is_protocol_error() (+5 more)

### Community 84 - "cassandra/tests.rs"
Cohesion: 0.13
Nodes (14): applied_note(), Gathered, logged_batch_note(), page(), read_page(), run(), run_error(), run_on() (+6 more)

### Community 85 - "AuthMethod"
Cohesion: 0.10
Nodes (12): aad_token_exposes_the_right_value(), AuthMethod, AADToken, Integrated, None, SqlServer, Windows, secret_from_string() (+4 more)

### Community 86 - "time/time.rs"
Cohesion: 0.11
Nodes (20): date_from_sql_and_back(), datetime_before_1900_decodes(), from_days(), from_days_handles_negative_offsets(), from_days_out_of_range_errors(), from_sec_fragments(), from_sec_fragments_converts(), from_secs() (+12 more)

### Community 87 - "SettingsState"
Cohesion: 0.13
Nodes (17): Conn, ConnFile, list_connections(), load(), old_guards_become_levels_never_weaker(), path(), store(), strict_to_low() (+9 more)

### Community 88 - "certs.rs"
Cohesion: 0.13
Nodes (29): bom_prefixed_pem_still_parses(), certs_from_bundle(), certs_from_bundle_garbage_pem_errors(), certs_from_bundle_sniffs_der(), certs_from_bundle_sniffs_pem_and_reads_all(), certs_from_file(), certs_from_file_missing_file_preserves_io_error(), certs_from_file_reads_der() (+21 more)

### Community 89 - "MetaDataColumn"
Cohesion: 0.10
Nodes (6): BulkLoadRequest<'a, S>, money_columns(), send_rolls_back_partial_row_on_encode_error(), MetaDataColumn, BytesMutWithDataColumns, BytesMutWithDataColumns<'a>

### Community 90 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 91 - "Classified"
Cohesion: 0.14
Nodes (19): plan_limit(), plan_page(), adds_limit(), as_written(), Finish, Gathered, Gathered<X>, page_note() (+11 more)

### Community 92 - "Numeric"
Cohesion: 0.12
Nodes (18): DateTime2, datetime2_with_varlen_datetimen(), decode_udt_type_info(), decode_varlen_sized_precision_unsupported_errors(), encode_with_ti(), none_datetime2_with_varlen_datetimen(), none_numeric_with_varlen_money(), numeric_rescale_up_large_value_overflow_errors() (+10 more)

### Community 93 - "rules"
Cohesion: 0.07
Nodes (28): assist, enabled, noCommaOperator, noImportantStyles, useOptionalChain, useExhaustiveDependencies, useJsxKeyInIterable, files (+20 more)

### Community 94 - "TokenDone"
Cohesion: 0.10
Nodes (16): decode_final_done(), decode_reads_four_byte_rowcount_on_pre_2005_versions(), decode_single_row_display(), decode_tolerates_reserved_status_bits(), decode_with_count_and_rows(), DoneStatus, Attention, Count (+8 more)

### Community 95 - "duckdb/run.rs"
Cohesion: 0.14
Nodes (17): Answer, Count, Done, Rows, bare(), DkErr, missing_extension(), one() (+9 more)

### Community 96 - "steps"
Cohesion: 0.07
Nodes (28): runs-on, steps, strategy, os, runner, target, jobs, build (+20 more)

### Community 97 - "chrono.rs"
Cohesion: 0.09
Nodes (11): from_days(), from_days_out_of_range_errors(), from_mins(), from_mins_converts(), from_sec_fragments(), from_sec_fragments_converts(), to_days(), to_sec_fragments() (+3 more)

### Community 98 - ".new"
Cohesion: 0.11
Nodes (20): command_timeout_defaults_to_thirty_seconds(), get_hostname_in_certificate_falls_back_to_host(), get_packet_size_reflects_the_set_value(), get_port_defaults_without_port_or_instance(), get_port_uses_sql_browser_port_for_named_instance(), handshake_timeout_defaults_to_fifteen_seconds(), lossy_collation_decoding_defaults_to_false_and_roundtrips(), lossy_utf16_decoding_defaults_to_false() (+12 more)

### Community 99 - "Row"
Cohesion: 0.10
Nodes (10): get_column_data_missing_cell_errors(), make_row(), QueryIdx, raw_identifier_column_name_matches(), Row, row_accessors(), row_into_iterator_yields_column_data(), &str (+2 more)

### Community 100 - "BaseMetaDataColumn"
Cohesion: 0.10
Nodes (20): BaseMetaDataColumn, ColumnFlag, CaseSensitive, Computed, Encrypted, FixedLenClrType, Hidden, Identity (+12 more)

### Community 101 - "db/duckdb.rs"
Cohesion: 0.13
Nodes (18): contents(), Db, file_of(), FILES, index_columns(), is_sqlite(), KEY_INDEX, key_of() (+10 more)

### Community 102 - "Log"
Cohesion: 0.13
Nodes (10): Flag, Cancel, Err, Ping, Write, Log, ok(), ping() (+2 more)

### Community 103 - "paths.rs"
Cohesion: 0.13
Nodes (22): abs_var(), APP_DIR, base64(), config_path(), config_root(), decode_base64(), env(), expand_tilde_in() (+14 more)

### Community 104 - "col"
Cohesion: 0.18
Nodes (23): read_key(), replies(), against_a_server(), b(), c(), console_history_masks_passwords(), prints_like_redis_cli(), reads_the_database_number() (+15 more)

### Community 105 - "connUrl.ts"
Cohesion: 0.12
Nodes (25): ADO_PORT, adoString(), AUTHORITY, authority(), connUrl(), dec(), defaultPort(), HTTP_URL (+17 more)

### Community 106 - "Engine"
Cohesion: 0.08
Nodes (20): Engine, Cassandra, Clickhouse, Cockroach, Duckdb, Elasticsearch, Mariadb, Mongo (+12 more)

### Community 107 - "tauri.conf.json"
Cohesion: 0.07
Nodes (26): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+18 more)

### Community 108 - "TokenRow"
Cohesion: 0.11
Nodes (15): A, (A, B), (A, B, C), (A, B, C, D), (A, B, C, D, E), (A, B, C, D, E, F), (A, B, C, D, E, F, G), (A, B, C, D, E, F, G, H) (+7 more)

### Community 109 - "mssql/tests.rs"
Cohesion: 0.17
Nodes (15): config(), dial(), io_err(), ping(), test(), attention_stops_a_running_batch(), catalog_checks(), catalog_reads_the_seed() (+7 more)

### Community 110 - "guard/mssql.rs"
Cohesion: 0.15
Nodes (16): Batch, calls_procedure(), classify(), go_batches(), kinds(), local(), local_target(), one_batch() (+8 more)

### Community 111 - "src/auth.rs"
Cohesion: 0.17
Nodes (20): approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner(), available(), disable_passphrase(), evaluate(), lock_protect() (+12 more)

### Community 112 - "run"
Cohesion: 0.12
Nodes (11): base_url(), address(), client(), err_text(), lost(), read_pem(), Refused, run() (+3 more)

### Community 113 - "schema.rs"
Cohesion: 0.12
Nodes (17): affected_line(), catalog(), cell(), default_sql(), hex_upper(), is_pk(), list_of(), OBJ (+9 more)

### Community 114 - "token_error.rs"
Cohesion: 0.13
Nodes (13): accessors(), decode_consumes_exactly_length_and_does_not_desync(), decode_error_info_body(), decode_ignores_trailing_bytes_within_declared_length(), decode_reads_all_fields_with_four_byte_line_number(), decode_reads_full_four_byte_line_number_on_tds72_plus(), display_contains_all_fields(), ErrorInfoBody (+5 more)

### Community 115 - "pages.yml"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 116 - "[Unreleased]"
Cohesion: 0.10
Nodes (24): Added, Bundle identifier io.github.jimmyfish.ypacapy, Changed, CockroachDB engine, voidHTTP colour schemes, Comment toggle per console language, Console history bar, Console history row card (+16 more)

### Community 117 - "store.rs"
Cohesion: 0.20
Nodes (13): Ctx, clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace() (+5 more)

### Community 118 - "token_login_ack.rs"
Cohesion: 0.13
Nodes (10): FeatureLevel, ack_body(), decodes_valid_ack(), invalid_tds_version_errors(), negotiated_version_is_recorded_in_context(), put_b_varchar(), read_b_varchar(), TokenLoginAck (+2 more)

### Community 119 - "cassandra/catalog.rs"
Cohesion: 0.16
Nodes (14): columns_of(), CqlCol, open_info(), primary_key(), query_rows(), schema_objects(), schema_of(), shown() (+6 more)

### Community 120 - "Collected"
Cohesion: 0.15
Nodes (14): Collected, End, Cancelled, Done, Failed, entries(), Finished, one_entry_per_statement() (+6 more)

### Community 121 - "guard/tests.rs"
Cohesion: 0.12
Nodes (17): big_limits_warn_above_100(), cockroach_statements(), duckdb_from_first_for_update_is_no_update(), duckdb_from_first_reads(), duckdb_from_first_writes_count(), kinds(), reads_never_ask(), strings_and_comments_do_not_count() (+9 more)

### Community 123 - "QOpen"
Cohesion: 0.10
Nodes (10): QOpen, .ENGINES, .KINDS, .PING, server_line(), Http, Sign, Basic (+2 more)

### Community 124 - "Kind"
Cohesion: 0.09
Nodes (20): is_final(), Kind, .ALL, Alter, ClusterSetting, CopyTo, Create, Delete (+12 more)

### Community 125 - "cassandra/values.rs"
Cohesion: 0.18
Nodes (15): big_numbers_keep_every_digit(), collections_are_json(), times_read_as_cqlsh_writes_them(), big_int(), cell(), date(), decimal(), duration() (+7 more)

### Community 126 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 127 - "token_fed_auth_info.rs"
Cohesion: 0.15
Nodes (15): decode_accepts_token_length_at_maximum(), decode_consumes_exactly_token_length(), decode_reads_length_prefix_and_parses_body(), decode_rejects_body_shorter_than_token_length(), decode_rejects_oversized_token_length(), FED_AUTH_INFO_ID_SPN, FED_AUTH_INFO_ID_STSURL, ignores_unknown_info_id() (+7 more)

### Community 128 - "GuardState"
Cohesion: 0.14
Nodes (11): guard_ask(), Approval, Confirm, Passphrase, TouchId, Ask, check(), check_kinds() (+3 more)

### Community 129 - "result.rs"
Cohesion: 0.14
Nodes (8): command_result(), command_result_into_iter_yields_each_record_set(), command_result_scalar_accessors(), command_result_to_query_result_indexes_record_sets(), command_result_try_return_value_reads_named_out_param(), CommandResult, return_value(), CommandReturnValue

### Community 130 - "themes.ts"
Cohesion: 0.17
Nodes (19): CONN_HEX_BY_ID, alpha(), BUILTIN, BuiltinId, contrast(), DEFAULT_SCHEME, FAMILIES, fit() (+11 more)

### Community 131 - "ado_parser.rs"
Cohesion: 0.19
Nodes (18): ascii_control_bytes_are_not_treated_as_trim_whitespace(), brace_cannot_contain_close_brace(), braces_hold_structural_characters(), double_equals_in_key_is_a_literal_equals(), doubled_quote_embeds_the_quote(), duplicate_keys_last_wins(), empty_pairs_are_ignored(), empty_quoted_value() (+10 more)

### Community 132 - ".new"
Cohesion: 0.22
Nodes (10): debug_redacts_fed_auth_token(), encode_round_trips_integrated_security_bytes(), fed_auth_token_encode_path_produces_correct_output(), fed_auth_without_nonce_round_trips(), hostname_and_packet_size_setters_apply(), integrated_security_setter_toggles_flag(), login_message_with_fed_auth_round_trip(), LoginMessage<'a> (+2 more)

### Community 133 - "src-tauri/src/lib.rs"
Cohesion: 0.13
Nodes (9): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run(), set_dev_dock_icon() (+1 more)

### Community 134 - "db/mssql.rs"
Cohesion: 0.12
Nodes (9): ATTENTION_WAIT, CLIENTS, connect_err(), ms_err(), msg_head(), open_info(), r_or(), Rows (+1 more)

### Community 135 - "rpc_request.rs"
Cohesion: 0.21
Nodes (13): Result, encodes_max_length_param_name(), encodes_named_proc_header(), encodes_param_name_and_by_ref_flag(), named_and_by_id_differ_only_in_proc_slot(), rejects_over_long_param_name(), rejects_over_long_proc_name(), RpcParam<'a> (+5 more)

### Community 137 - "token_col_info.rs"
Cohesion: 0.14
Nodes (11): ColInfo, decode_col_info_advances_consumed_by_name_bytes(), decode_col_info_with_and_without_names(), decode_rejects_colname_overrunning_length(), decode_rejects_invalid_utf16_colname(), decode_rejects_truncated_entry_header(), STATUS_DIFFERENT_NAME, STATUS_EXPRESSION (+3 more)

### Community 138 - "type_info_tvp.rs"
Cohesion: 0.22
Nodes (13): encode_accepts_max_length_type_name(), encode_rejects_over_long_type_name(), encodes_metadata_and_row_data(), encodes_tvp_header_and_null_metadata(), fixed_to_var_len(), rewrites_all_fixed_len_variants(), rewrites_fixed_len_to_nullable_var_len(), splits_schema_qualified_type_name() (+5 more)

### Community 139 - "duckdb/values.rs"
Cohesion: 0.14
Nodes (4): options(), rows_into(), type_name(), utc()

### Community 140 - "[0.1.0] - 2026-11-19"
Cohesion: 0.15
Nodes (18): [0.1.0] - 2026-11-19, Added, Changed, Diagram export (PNG/JPG/Mermaid/DBML/drawio), ER diagrams, Lucide icons 1.75.0, Edit MongoDB documents in place, Write guard for MongoDB (+10 more)

### Community 141 - "guard/cassandra.rs"
Cohesion: 0.24
Nodes (15): a_batch_is_one_statement_read_inside(), after_batch_head(), batched(), batches(), classify(), cql_statements_by_kind(), ends_batch(), kinds_of() (+7 more)

### Community 142 - "ConfigString"
Cohesion: 0.20
Nodes (4): config_builder_constructs_config(), config_direct_setters_populate_fields(), ConfigString, from_jdbc_string_parses_host_and_port()

### Community 143 - "string.rs"
Cohesion: 0.20
Nodes (12): decode(), decode_boundary_len_uses_chunked_branch(), decode_oversized_chunk_is_rejected(), bigvarchar_bad_shift_jis(), bigvarchar_ignores_lossy_utf16_flag(), bigvarchar_lossy_keeps_bom_looking_bytes(), bigvarchar_lossy_replaces_invalid_code_page_bytes(), bigvarchar_strict_rejects_invalid_code_page_bytes() (+4 more)

### Community 144 - "token_tab_name.rs"
Cohesion: 0.20
Nodes (9): decode_reads_length_prefixed_payload(), parse_empty_payload(), parse_multiple_tables(), parse_non_ascii_name_reads_both_bytes_of_each_unit(), parse_single_multipart_table(), parse_zero_length_part_at_buffer_end(), TableName, TokenTabName (+1 more)

### Community 145 - "run"
Cohesion: 0.14
Nodes (8): count(), reader(), run(), TYPE_WORDS, ShortReply, String, summary(), rows_text()

### Community 146 - "tokens.rs"
Cohesion: 0.23
Nodes (11): dialect(), sql_server_top_goes_after_select(), top_at(), statement_end(), line_starts(), locator(), own_limit(), pieces() (+3 more)

### Community 147 - ".into_sql"
Cohesion: 0.15
Nodes (6): SqlTableData, SqlTableData<'a>, SqlTableDataRow, SqlTableDataRow<'a>, TableValueRow, TestRow

### Community 148 - "decode_wire"
Cohesion: 0.28
Nodes (15): bigvarchar_keeps_codepage_decoding_even_when_lossy(), decode_wire(), decoded_string(), nchar_rejects_lone_surrogates_by_default(), nchar_replaces_lone_surrogates_when_lossy(), ntext_rejects_lone_surrogates_by_default(), ntext_replaces_lone_surrogates_when_lossy(), ntext_wire() (+7 more)

### Community 149 - "Packet"
Cohesion: 0.24
Nodes (7): Decode, decode_splits_header_and_remaining_payload(), encode_patches_total_length_into_header(), extend_by_value_and_by_ref_append_to_payload(), into_parts_returns_header_and_payload(), is_last_reflects_end_of_message_status(), Packet

### Community 150 - "login.rs"
Cohesion: 0.16
Nodes (8): FED_AUTH_LIBRARYSECURITYTOKEN, FedAuthExt, LoginMessage, LoginTypeFlag, ReadOnlyIntent, UseOLEDB, UseTSQL, password_setter_stores_exposable_secret()

### Community 152 - "token_session_state.rs"
Cohesion: 0.19
Nodes (8): decode_accepts_minimum_and_larger_lengths(), decode_length_boundary_against_max_token_body(), parse_long_state_length(), parse_rejects_oversized_state_len(), parse_rejects_state_len_exceeding_remaining(), parse_two_state_values(), SessionStateValue, TokenSessionState

### Community 153 - "CErr"
Cohesion: 0.21
Nodes (9): CErr, Db, Lost, Other, code_of(), connect_err(), says(), local() (+1 more)

### Community 154 - "Tok"
Cohesion: 0.25
Nodes (10): Lexer, Lexer<'a>, Parser, Tok, End, Ident, Num, Punct (+2 more)

### Community 155 - "compilerOptions"
Cohesion: 0.12
Nodes (15): compilerOptions, isolatedModules, jsx, lib, moduleResolution, noEmit, noFallthroughCasesInSwitch, noUnusedLocals (+7 more)

### Community 156 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 157 - "ypacapy"
Cohesion: 0.13
Nodes (13): AGENTS.md, Implementation work: parallel agents, never one long agent, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Install (+5 more)

### Community 158 - "decode.rs"
Cohesion: 0.29
Nodes (9): decode_complete_packet_returns_some(), decode_eof_errors_on_trailing_partial_bytes(), decode_eof_returns_some_for_complete_packet(), decode_incomplete_body_returns_none(), decode_minimal_packet_exactly_header_bytes(), decode_partial_header_returns_none(), decode_rejects_length_below_header(), full_packet_bytes() (+1 more)

### Community 159 - "What to test where"
Cohesion: 0.13
Nodes (14): Dummy data for live testing, Elasticsearch and OpenSearch, ER diagrams, Load it, MongoDB (`capy`), Qdrant, Redis, Result grid and editing (+6 more)

### Community 160 - "SOpen"
Cohesion: 0.15
Nodes (7): DbState, run_count(), heartbeat(), Lease, MsClient, attention(), SOpen

### Community 161 - ".verify_server_cert"
Cohesion: 0.19
Nodes (3): default_verifier_rejects_untrusted_certificate(), NoCertVerifier, supported_verify_schemes_are_stable()

### Community 162 - "table_info"
Cohesion: 0.27
Nodes (7): DbState, DkOpen, open_info(), primary_key(), schema_objects(), table_columns(), table_info()

### Community 163 - ".build_rpc_params"
Cohesion: 0.22
Nodes (7): bind_table_uses_the_rows_db_type(), bind_table_with_dbtype_uses_the_explicit_db_type(), C, Command<'a>, Scalar, Table, TableValue

### Community 164 - "token_feature_ext_ack.rs"
Cohesion: 0.21
Nodes (12): FEA_EXT_FEDAUTH, FEA_EXT_TERMINATOR, decode_rejects_invalid_data_length(), decode_rejects_unsupported_feature(), decodes_fedauth_with_nonce(), decodes_fedauth_without_nonce(), empty_feature_list(), FeatureAck (+4 more)

### Community 165 - "RpcProcId"
Cohesion: 0.17
Nodes (13): RpcProcId, CursorClose, CursorFetch, CursorOpen, Execute, ExecuteSQL, Prepare, PrepExec (+5 more)

### Community 166 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 167 - "[0.0.1] - 2026-11-18"
Cohesion: 0.15
Nodes (14): [0.0.1] - 2026-11-18, Added, Collection pager with estimated total, In-app updates, Inline row editing, Local-only storage, Passphrase ask redesign, Pinned tabs (+6 more)

### Community 168 - "guard/duckdb.rs"
Cohesion: 0.23
Nodes (6): copies_out(), duckdb_statements(), kinds(), own_kind(), returns_rows(), scan()

### Community 170 - "text.rs"
Cohesion: 0.27
Nodes (11): decode(), decode_ntext_lossy_replaces_lone_surrogate(), decode_ntext_lossy_still_rejects_odd_length(), decode_ntext_reads_utf16_payload(), decode_ntext_rejects_odd_byte_length(), decode_ntext_strict_rejects_lone_surrogate(), decode_null_when_ptr_len_zero(), decode_text_lossy_replaces_invalid_code_page_bytes() (+3 more)

### Community 171 - "[0.1.1] - 2026-11-20"
Cohesion: 0.18
Nodes (13): [0.1.1] - 2026-11-20, Added, Dropped connections reconnect, Per-connection warnings (100 rows, UPDATE without WHERE), Casual copy voice (Capy), Changed, ClickHouse engine, Connection heartbeat (+5 more)

### Community 172 - ".password"
Cohesion: 0.40
Nodes (6): debug_redacts_login_password(), encode_to_boxed_slice_returns_exact_len_that_round_trips(), encoded_len_matches_actual_output_length(), large_fed_auth_token_does_not_reallocate(), large_fields_do_not_reallocate_encode_buffer(), login_message_round_trip()

### Community 173 - "LegacyGuard"
Cohesion: 0.14
Nodes (12): LegacyGuard, Confirm, Run, Verify, SearchAuth, Basic, Key, None (+4 more)

### Community 174 - "token_sspi.rs"
Cohesion: 0.25
Nodes (3): decode_reads_declared_bytes(), decode_truncated_body_is_clean_error(), TokenSspi

### Community 175 - "Tiberius"
Cohesion: 0.18
Nodes (10): Encryption (TLS/SSL), Feature flags, Goals, Integrated Authentication (TrustedConnection) on \*nix, Non-goals, Redirects, Security, Supported protocols (+2 more)

### Community 176 - "RpcParam"
Cohesion: 0.20
Nodes (10): RpcOption, NoMeta, ReuseMeta, WithRecomp, RpcParam, RpcStatus, ByRefValue, DefaultValue (+2 more)

### Community 177 - "src/command.rs"
Cohesion: 0.33
Nodes (8): Command, CommandParam, CommandParamData, validate_db_type_accepts_normal_type_names(), validate_db_type_identifier(), validate_db_type_rejects_control_characters(), validate_db_type_rejects_statement_breaking_characters(), validate_db_type_rejects_unbalanced_closing_bracket()

### Community 178 - "Beat"
Cohesion: 0.33
Nodes (4): Beat, heartbeat(), heartbeat(), start_heartbeat()

### Community 179 - "duckdb/tests.rs"
Cohesion: 0.40
Nodes (5): another_program_holds_it(), dk_conn(), duckdb_edits_and_diagram(), duckdb_runs(), Scratch

### Community 180 - "run"
Cohesion: 0.29
Nodes (7): Got, Cancelled, Done, Failed, NoConn, Refused, run()

### Community 181 - "PageErr"
Cohesion: 0.27
Nodes (8): PageErr, Box, Lost, NeedsIndex, Rejected, Server, segment(), String

### Community 183 - "AdoNetConfig"
Cohesion: 0.22
Nodes (6): AdoNetConfig, AdoNetString, basic_pairs(), parse(), skip_trailing(), whitespace_between_pairs_is_ignored()

### Community 185 - "serialize"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 186 - "[0.1.2] - 2026-11-25"
Cohesion: 0.22
Nodes (9): [0.1.2] - 2026-11-25, Added, Changed, Column editor (edit table columns), DEV badge on dev builds, Dev builds keep their own workspace, Editor-drawn caret fix, Fixed (+1 more)

### Community 187 - "[0.1.3] - 2026-11-26"
Cohesion: 0.22
Nodes (9): [0.1.3] - 2026-11-26, Added, Changed, Close several tabs, Drag tabs to reorder, Empty states redesign, Pin connections on Home, SQL console (+1 more)

### Community 188 - "[0.1.4] - 2026-11-30"
Cohesion: 0.22
Nodes (9): [0.1.4] - 2026-11-30, Added, Cassandra engine, Changed, Dummy seed data (dev/seed), Enum value picker, Failed save shows on its row, Fixed (+1 more)

### Community 189 - "Approval"
Cohesion: 0.22
Nodes (3): Approval, Settings, TableOrder

### Community 190 - ".server"
Cohesion: 0.22
Nodes (8): server_parsing_local(), server_parsing_local_no_tcp(), server_parsing_missing_key(), server_parsing_no_browser(), server_parsing_no_port(), server_parsing_no_tcp(), server_parsing_with_browser(), server_parsing_with_browser_and_port()

### Community 191 - "OptionFlag1"
Cohesion: 0.22
Nodes (9): OptionFlag1, BcpDumploadOff, BigEndian, CharsetEBDDIC, FloatND5000, FloatVax, InitDbFatal, LangChangeWarn (+1 more)

### Community 192 - "OptionFlag2"
Cohesion: 0.22
Nodes (9): OptionFlag2, CacheConnect, InitLangFatal, IntegratedSecurity, OdbcDriver, TransBoundary, UserTypeRemUser, UserTypeServer (+1 more)

### Community 193 - "token_info.rs"
Cohesion: 0.44
Nodes (5): decode_reads_full_four_byte_line_number_on_tds72_plus(), decodes_all_fields(), put_b_varchar(), put_us_varchar(), TokenInfo

### Community 194 - "migrate.rs"
Cohesion: 0.43
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 196 - "Who"
Cohesion: 0.29
Nodes (4): Ctx, Who, App, You

### Community 198 - "Changelog"
Cohesion: 0.33
Nodes (5): Changelog, CI on push and pull request, Keep a Changelog format, Release pipeline (GitHub Actions), Semantic Versioning

### Community 199 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 200 - "Consistency"
Cohesion: 0.33
Nodes (6): Consistency, All, LocalOne, LocalQuorum, One, Quorum

### Community 201 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 202 - "SqlBulkCopyOption"
Cohesion: 0.33
Nodes (6): SqlBulkCopyOption, CheckConstraints, FireTriggers, KeepIdentity, KeepNulls, TableLock

### Community 203 - "OptionFlag3"
Cohesion: 0.33
Nodes (6): OptionFlag3, BinaryXML, ExtensionUsed, RequestChangePassword, SpawnUserInstance, UnknownCollationHandling

### Community 204 - "check-version.ts"
Cohesion: 0.40
Nodes (3): root, seen, versions

### Community 205 - "macros.rs"
Cohesion: 0.40
Nodes (4): from_sql!, into_sql!, to_sql!, uint_enum!

### Community 206 - "elastic.sh"
Cohesion: 0.83
Nodes (3): bulk(), es(), elastic.sh script

### Community 207 - "redis.sh"
Cohesion: 0.83
Nodes (3): db(), rc(), redis.sh script

### Community 208 - "tauri.windows.conf.json"
Cohesion: 0.50
Nodes (3): bundle, targets, $schema

## Knowledge Gaps
- **311 isolated node(s):** `CaseSensitive`, `Computed`, `Encrypted`, `FixedLenClrType`, `Hidden` (+306 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1738 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **20 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ColumnData` connect `ColumnData` to `result.rs`, `column_data.rs`, `db/mssql.rs`, `bufmut`, `rpc_request.rs`, `type_info_tvp.rs`, `sql_variant.rs`, `.into_sql`, `decode_wire`, `token_col_metadata.rs`, `tds/time.rs`, `numeric.rs`, `bulk_load.rs`, `text.rs`, `row.rs`, `src/command.rs`, `SqlReadBytes`, `stream/command.rs`, `tiberius/src/lib.rs`, `money.rs`, `src/query.rs`, `Encode`, `from_sql.rs`, `token_row.rs`, `time/time.rs`, `Numeric`, `chrono.rs`, `Row`, `BaseMetaDataColumn`, `TokenRow`, `Client<S>`?**
  _High betweenness centrality (0.034) - this node is a cross-community bridge._
- **Are the 116 inferred relationships involving `DbState` (e.g. with `open_info()` and `schema_objects()`) actually correct?**
  _`DbState` has 116 INFERRED edges - model-reasoned connections that need verification._
- **What connects `CaseSensitive`, `Computed`, `Encrypted` to the rest of the system?**
  _311 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `src/types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.028375547514759094 - nodes in this community are weakly interconnected._
- **Why does `DbState` connect `DbState` to `db.rs`, `db/mssql.rs`, `db/tests.rs`, `db/clickhouse.rs`, `mongo.rs`, `redis.rs`, `SOpen`, `pools.rs`, `table_info`, `qdrant.rs`, `rest.rs`, `exec`, `Beat`, `super`, `elastic.rs`, `db/cassandra.rs`, `EOpen`, `schema.rs`, `store.rs`, `cassandra/catalog.rs`, `QOpen`?**
  _High betweenness centrality (0.028) - this node is a cross-community bridge._
- **Should `QueryResults.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.04991726420297849 - nodes in this community are weakly interconnected._
- **Why does `Config` connect `Config` to `SOpen`, `.new`, `tiberius/src/lib.rs`, `db/duckdb.rs`, `db/mssql.rs`, `src/query.rs`, `client.rs`, `native_tls_stream.rs`, `connection.rs`, `ConfigString`, `config.rs`, `rustls_tls_stream.rs`, `smol.rs`, `AuthMethod`?**
  _High betweenness centrality (0.024) - this node is a cross-community bridge._