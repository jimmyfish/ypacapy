# Graph Report - ypacapy  (2026-12-08)

## Corpus Check
- 366 files · ~1,057,234 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 59 file(s) not represented in the graph (top: .css 53, (none) 4, .lock 1)

## Summary
- 7722 nodes · 19774 edges · 259 communities (210 shown, 49 thin omitted)
- Extraction: 93% EXTRACTED · 7% INFERRED · 0% AMBIGUOUS · INFERRED: 1326 edges (avg confidence: 0.74)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `4d83e645`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- src/types.ts
- QueryPane.tsx
- DbState
- column_data.rs
- DbState
- Ask.tsx
- connection.rs
- bufmut
- ColumnData
- DiagramPane.tsx
- SettingsModal.tsx
- DocCards.tsx
- db/dynamodb.rs
- SqlReadBytes
- sql_variant.rs
- group.ts
- rustls_tls_stream.rs
- QueryResults.tsx
- ResultGrid.tsx
- Req
- token_col_metadata.rs
- sql_read_bytes.rs
- header.rs
- db/clickhouse.rs
- mongo.rs
- edit.ts
- Context
- tds/time.rs
- State
- stream/query.rs
- redis.rs
- numeric.rs
- guard.rs
- ROpen
- points.rs
- keychain.rs
- dynamodb/tests.rs
- src/auth.rs
- smol.rs
- client.rs
- codec.rs
- native_tls_stream.rs
- with
- row.rs
- ReceivedToken
- Open
- package.json
- login.rs
- config.rs
- ado_net.rs
- Pool
- jdbc.rs
- net.rs
- codec/token.rs
- super
- pre_login.rs
- mongo_shell.rs
- TrustConfig
- Config
- redis_cli.rs
- tls.rs
- stream/command.rs
- engines.ts
- token_env_change.rs
- outcome.rs
- PageErr
- ColumnType
- Error
- ConfigString
- money.rs
- rest.rs
- guard/tests.rs
- TypeInfo
- Collation
- Encode
- db/cassandra.rs
- check.yml
- to_sql.rs
- Connection<S>
- RedisType
- importKit.ts
- Numeric
- conns.rs
- token_row.rs
- cassandra/tests.rs
- AuthMethod
- time/time.rs
- settings.rs
- certs.rs
- paths.rs
- build-window.mjs
- connUrl.ts
- db/tests.rs
- rules
- TokenDone
- duckdb/run.rs
- steps
- chrono.rs
- dialect.rs
- Row
- ColumnFlag
- col
- col
- token_feature_ext_ack.rs
- connSpec.ts
- partiql.rs
- Engine
- tauri.conf.json
- TokenRow
- Console
- guard/mssql.rs
- bulk_load.rs
- context.rs
- Collected
- token_error.rs
- pages.yml
- [Unreleased]
- store.rs
- token_login_ack.rs
- cassandra/catalog.rs
- console.rs
- GuardState
- Client<S>
- trimmed
- Kind
- cassandra/values.rs
- mongo.js
- token_fed_auth_info.rs
- MetaDataColumn
- src/query.rs
- Classified
- ado_parser.rs
- token_return_value.rs
- src-tauri/src/lib.rs
- themes.ts
- rpc_request.rs
- BytesMutWithTypeInfo<'a>
- token_col_info.rs
- type_info_tvp.rs
- duckdb/values.rs
- [0.1.0] - 2026-11-19
- guard/cassandra.rs
- EOpen
- dynamodb/run.rs
- token_tab_name.rs
- decode
- mssql/tests.rs
- schema.rs
- App.tsx
- Packet
- .new
- Poll
- token_session_state.rs
- errors.rs
- TlsStream<S>
- compilerOptions
- TODO: Windows build (.msi / NSIS .exe)
- ypacapy
- decode.rs
- What to test where
- mssql/run.rs
- super
- RpcProcId
- src/command.rs
- readers.ts
- serialize
- Phase 1: usable build
- [0.0.1] - 2026-11-18
- guard/duckdb.rs
- from_sql.rs
- text.rs
- [0.1.1] - 2026-11-20
- capitalise
- SOpen
- clickhouse/tests.rs
- Tiberius
- dynamodb/values.rs
- stream/token.rs
- kept.rs
- RunError
- ConnBlocks.tsx
- ChErr
- table_info
- tiberius/src/lib.rs
- string.rs
- Beat
- [0.1.2] - 2026-11-25
- [0.1.3] - 2026-11-26
- [0.1.4] - 2026-11-30
- SettingsModal.tsx
- SslMode
- arc
- token_info.rs
- duckdb/tests.rs
- Changelog
- default.json
- Consistency
- check-version.ts
- macros.rs
- elastic.sh
- redis.sh
- tauri.windows.conf.json
- linux-keychain-test.sh
- qdrant.sh
- tiberius
- CHOpen
- YPACAPY-PATCH.md
- qdrant/tree.rs
- OptionFlag1
- pools/run.rs
- iterator_ext.rs
- scope
- Step
- run
- Settled<DB>
- LegacyGuard
- TlsMode
- sqlx::Error
- BatchRequest<'a>
- dynamodb/errors.rs
- codec.rs
- db/mssql.rs

## God Nodes (most connected - your core abstractions)
1. `DbState` - 161 edges
2. `ColumnData` - 148 edges
3. `useStore` - 92 edges
4. `State` - 82 edges
5. `ReceivedToken` - 79 edges
6. `Config` - 76 edges
7. `test_round_trip()` - 76 edges
8. `SqlReadBytes` - 74 edges
9. `Context` - 63 edges
10. `react` - 59 edges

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
  src-tauri/src/db/kept.rs → src-tauri/src/db.rs

## Import Cycles
- 1-file cycle: `src-tauri/vendor/tiberius/src/client.rs -> src-tauri/vendor/tiberius/src/client.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/lib.rs -> src-tauri/vendor/tiberius/src/lib.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/error.rs -> src-tauri/vendor/tiberius/src/error.rs`
- 1-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/auth.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/to_sql.rs -> src-tauri/vendor/tiberius/src/to_sql.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/sql_read_bytes.rs -> src-tauri/vendor/tiberius/src/sql_read_bytes.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs -> src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/numeric.rs -> src-tauri/vendor/tiberius/src/tds/numeric.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/command.rs -> src-tauri/vendor/tiberius/src/command.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/auth.rs -> src-tauri/vendor/tiberius/src/client/auth.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 2-file cycle: `src-tauri/src/db/dynamodb.rs -> src-tauri/src/db/dynamodb/errors.rs -> src-tauri/src/db/dynamodb.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/tokens.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/mssql.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/guard.rs -> src-tauri/src/auth.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/result.rs -> src-tauri/vendor/tiberius/src/tds/stream/command.rs -> src-tauri/vendor/tiberius/src/result.rs`

## Hyperedges (group relationships)
- **Engines added in 0.1.5 (Unreleased)** — changelog_duckdb_engine, changelog_mariadb_engine, changelog_cassandra_engine, changelog_clickhouse_engine, changelog_cockroachdb_engine, changelog_qdrant_engine, changelog_sql_server_engine, changelog_elasticsearch_opensearch_engine [EXTRACTED 1.00]
- **ER diagram feature** — changelog_er_diagrams, changelog_saved_diagram_layouts, changelog_diagram_export, changelog_opengrip [EXTRACTED 1.00]
- **Write guard across engines and editors** — changelog_write_guard, changelog_mongo_write_guard, changelog_redis_write_guard, changelog_column_editor, changelog_mongo_document_edit, changelog_redis_key_editing [EXTRACTED 1.00]

## Communities (259 total, 49 thin omitted)

### Community 0 - "src/types.ts"
Cohesion: 0.03
Nodes (158): KeyFolder, api, errText(), EsSearchReq, QdPointsReq, DEFAULT_ROW_LIMIT, DEFAULT_STATEMENT_TIMEOUT, newConnLevel() (+150 more)

### Community 1 - "QueryPane.tsx"
Cohesion: 0.07
Nodes (48): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, CtxSelect() (+40 more)

### Community 2 - "DbState"
Cohesion: 0.05
Nodes (21): ALL, Cassandra, Clickhouse, Driver, Duckdb, Dynamodb, ELASTIC, Mongo (+13 more)

### Community 3 - "column_data.rs"
Cohesion: 0.03
Nodes (124): Encoding, bigchar_encode_missing_collation_errors(), bigchar_too_long_errors(), bigchar_unrepresentable_character_errors(), bigvarchar_keeps_codepage_decoding_even_when_lossy(), binary_too_long_errors(), binary_with_varlen_bigbinary(), binary_with_varlen_bigvarbin() (+116 more)

### Community 4 - "DbState"
Cohesion: 0.03
Nodes (42): BEAT_WAIT, cancel_query(), close_connection(), col(), ColMeta, ColumnBrief, DbState, driver() (+34 more)

### Community 5 - "Ask.tsx"
Cohesion: 0.05
Nodes (58): lucide-react, react, Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk() (+50 more)

### Community 6 - "connection.rs"
Cohesion: 0.06
Nodes (18): check_tls_backend_available(), command_timeout_does_not_bound_the_connect_handshake(), connect_honors_handshake_timeout_without_tls(), connect_times_out_when_server_stalls_after_tcp(), connect_without_handshake_timeout_does_not_time_out(), final_prelogin_packet(), frame_sensitive_login(), framed_login_has_no_slack_bytes() (+10 more)

### Community 7 - "bufmut"
Cohesion: 0.05
Nodes (39): IntoSqlReadBytes, BatchRequest, decode(), decode_invalid_length_errors(), decode_nonzero_byte_is_true(), decode_zero_byte_is_false(), decode(), decode_date_round_trip() (+31 more)

### Community 8 - "ColumnData"
Cohesion: 0.03
Nodes (42): &'a str, &'a [u8], &'a XmlData, FromSql, decode(), column_data_from_sql_owned_passes_through(), ColumnData, ColumnData<'a> (+34 more)

### Community 9 - "DiagramPane.tsx"
Cohesion: 0.06
Nodes (60): @tauri-apps/plugin-dialog, blobBase64(), CODE, CodeDialog(), ImageDialog(), palette(), Box, clampZoom() (+52 more)

### Community 10 - "SettingsModal.tsx"
Cohesion: 0.06
Nodes (53): @tauri-apps/plugin-opener, DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K() (+45 more)

### Community 11 - "DocCards.tsx"
Cohesion: 0.05
Nodes (90): DocCards(), card(), example(), line(), onCopy(), removeUndo(), send(), DocEdit (+82 more)

### Community 12 - "db/dynamodb.rs"
Cohesion: 0.06
Nodes (23): ATTEMPTS, connect(), DESCRIBE_AT_ONCE, DESCRIBE_FIRST, DyOpen, endpoint_of(), https(), Index (+15 more)

### Community 13 - "SqlReadBytes"
Cohesion: 0.06
Nodes (4): SqlReadBytes, decode(), rejects_underlength_value_instead_of_panicking(), zero_length_is_null()

### Community 14 - "sql_variant.rs"
Cohesion: 0.07
Nodes (63): check_data_len(), check_prop_bytes(), decode(), decode_bigint(), decode_bigvarchar_wrong_prop_bytes_errors(), decode_binary(), decode_binary_wrong_prop_bytes_errors(), decode_bit() (+55 more)

### Community 15 - "group.ts"
Cohesion: 0.11
Nodes (31): PORTS, buildGroup(), Built, Got, isIp(), localish(), nameOf(), prefixWhy() (+23 more)

### Community 16 - "rustls_tls_stream.rs"
Cohesion: 0.08
Nodes (28): build_trust_store(), build_trust_store_accepts_multi_cert_ca_file(), build_trust_store_accumulates_multiple_extra_cas(), build_trust_store_augments_system_roots_with_custom_ca(), build_trust_store_names_source_on_invalid_der_cert(), build_trust_store_propagates_zero_cert_extra_ca_error(), build_trust_store_uses_bundled_webpki_roots(), build_trust_store_webpki_roots_plus_extra_ca() (+20 more)

### Community 17 - "QueryResults.tsx"
Cohesion: 0.03
Nodes (162): ConnWork(), CollectionPane(), DiagramPicker(), Box(), docViews(), FieldPath(), FindBar(), KvTable() (+154 more)

### Community 18 - "ResultGrid.tsx"
Cohesion: 0.04
Nodes (67): react-dom, EnumEditor(), MenuSep, SEP, MenuItem, PointerMenu(), Cell(), GridRow (+59 more)

### Community 19 - "Req"
Cohesion: 0.08
Nodes (40): .EXAMPLES, parse_errors_give_qdrant_examples(), .EXAMPLES, elasticsearch_parse_errors_keep_its_examples(), qdrant_parse_errors_give_qdrant_examples(), bulk_bodies_are_one_object_per_line(), comment(), ES_EXAMPLES (+32 more)

### Community 20 - "token_col_metadata.rs"
Cohesion: 0.05
Nodes (37): BaseMetaDataColumn, column(), decode_all_ones_column_count_yields_empty(), display_escapes_closing_bracket_in_column_name(), display_formats_fixed_len_money_and_datetime_types(), display_formats_more_types(), display_formats_tds73_date_time_types(), display_formats_udt_and_decimaln() (+29 more)

### Community 21 - "sql_read_bytes.rs"
Cohesion: 0.05
Nodes (22): bulk_read_appends_to_existing_buffer(), bulk_read_matches_source_across_packet_boundaries(), bulk_read_over_large_len_reserves_at_most_one_window(), bulk_read_truncated_value_is_unexpected_eof(), bulk_read_windows_when_len_exceeds_cap(), bulk_read_zero_len_is_noop(), BytesMut, BytesMutReader (+14 more)

### Community 22 - "header.rs"
Cohesion: 0.07
Nodes (35): assert_same(), attention_packet_encodes_with_length_of_header(), attention_packet_header_encodes_to_eight_bytes(), attention_packet_header_fields(), batch_constructor(), batch_header_type_and_status(), bulk_load_constructor(), bulk_load_header_type_and_status() (+27 more)

### Community 23 - "db/clickhouse.rs"
Cohesion: 0.12
Nodes (17): emit(), bare(), ChServer, connect_err(), FORMAT, fresh_id(), Gathered, NATIVE_PORT (+9 more)

### Community 24 - "mongo.rs"
Cohesion: 0.06
Nodes (36): log(), nothing_is_sent_without_an_app(), on(), sent(), start(), canonical(), client_options(), code_name() (+28 more)

### Community 25 - "edit.ts"
Cohesion: 0.07
Nodes (60): ColumnEditor(), LABEL, plural(), highlightPlain(), ALTER, AlterDialect, alterDialect(), alterLock() (+52 more)

### Community 26 - "Context"
Cohesion: 0.10
Nodes (6): AnswerPreloginThenSilent, FailingIo, NullIo, SilentServer, FeatureLevel, Context

### Community 27 - "tds/time.rs"
Cohesion: 0.08
Nodes (19): Date, date_accessor_and_new(), date_new_panics_on_overflow(), date_round_trip(), DateTime, DateTime2, datetime2_round_trip_and_accessors(), datetime_accessors() (+11 more)

### Community 29 - "stream/query.rs"
Cohesion: 0.08
Nodes (33): page_notes_count_pages_from_one(), Column, collect(), collect_propagates_errors(), collect_results(), columns(), leading_row_is_not_discarded(), meta() (+25 more)

### Community 30 - "redis.rs"
Cohesion: 0.07
Nodes (25): count(), client(), connect(), db_of(), err_text(), KeyInfo, KeyPage, KeyRequest (+17 more)

### Community 31 - "numeric.rs"
Cohesion: 0.08
Nodes (16): calculates_precision_correctly(), decode_accepts_magnitude_at_i128_max_but_rejects_beyond(), decode_d128_keeps_high_and_low_words(), decode_rejects_invalid_sign_and_length(), decode_rejects_len17_magnitude_over_i128_max(), decode_zero_length_is_none(), display_and_debug(), encode_byte_layout_matches_length_bucket() (+8 more)

### Community 32 - "guard.rs"
Cohesion: 0.06
Nodes (35): BIG_LIMIT, CASSANDRA, classify(), classify_parsed(), classify_stmt(), CLICKHOUSE, COCKROACH, DUCKDB (+27 more)

### Community 33 - "ROpen"
Cohesion: 0.10
Nodes (7): arg_text(), line_text(), ROpen, fault(), RedisSteps, .NOUN, run()

### Community 34 - "points.rs"
Cohesion: 0.12
Nodes (35): points_of(), shown(), titled(), wrote_line(), coll_path(), dim_of(), info_of(), Mode (+27 more)

### Community 35 - "keychain.rs"
Cohesion: 0.07
Nodes (33): attrs(), check_passphrase(), connect(), delete(), derive(), err(), failed(), FAILED (+25 more)

### Community 36 - "dynamodb/tests.rs"
Cohesion: 0.08
Nodes (31): a_select_list_orders_the_columns(), blank_and_comment_only_pieces_go(), col_at(), documents_are_json(), dy_conn(), dynamodb_runs(), has(), item() (+23 more)

### Community 37 - "src/auth.rs"
Cohesion: 0.17
Nodes (21): approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner(), available(), disable_passphrase(), evaluate(), lock_protect() (+13 more)

### Community 38 - "smol.rs"
Cohesion: 0.10
Nodes (11): get_port_from_sql_browser_reply(), connect_addr(), TcpStream, SqlBrowser, SSRP_CLIENT_UNICAST, SSRP_REPLY_BUF_LEN, SSRP_TIMEOUT_MS, connect_addr() (+3 more)

### Community 39 - "client.rs"
Cohesion: 0.10
Nodes (34): ColumnOrderHint, SortOrder, Ascending, Descending, SqlBulkCopyOptions, accepts_normal_column_identifiers(), accepts_normal_identifiers(), accepts_star_and_bracketed_statement_breakers() (+26 more)

### Community 40 - "codec.rs"
Cohesion: 0.15
Nodes (15): all_headers(), encode_accepts_max_length_save_name(), encode_rejects_over_long_save_name(), encodes_begin_request(), encodes_begin_request_with_name(), encodes_commit_request(), encodes_rollback_request(), encodes_save_request() (+7 more)

### Community 41 - "native_tls_stream.rs"
Cohesion: 0.09
Nodes (22): ClientCertificate, ClientCertSource, CertAndKey, Pkcs12, create_tls_stream(), create_tls_stream(), crt_extension_rejected_as_key(), identity() (+14 more)

### Community 42 - "with"
Cohesion: 0.05
Nodes (45): needs, runs-on, steps, strategy, outputs, runs-on, steps, GITHUB_TOKEN (+37 more)

### Community 43 - "row.rs"
Cohesion: 0.13
Nodes (32): builder_binary_round_trip(), builder_bool_round_trip(), builder_by_index_and_by_name_agree(), builder_column_metadata_preserved(), builder_datetime_variants_round_trip_raw_cells(), builder_duplicate_column_names_resolve_to_first_by_name(), builder_empty_column_name_and_raw_prefix_only_lookup(), builder_empty_row_has_no_cells_or_columns() (+24 more)

### Community 44 - "ReceivedToken"
Cohesion: 0.11
Nodes (22): ReceivedToken, AltRow, ColInfo, Done, DoneInProc, DoneProc, EnvChange, Error (+14 more)

### Community 45 - "Open"
Cohesion: 0.07
Nodes (15): Affected, Cells, connect(), err_text(), is_lost(), beat_pool!, impl_affected!, impl_cells! (+7 more)

### Community 46 - "package.json"
Cohesion: 0.05
Nodes (42): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+34 more)

### Community 47 - "login.rs"
Cohesion: 0.08
Nodes (23): FED_AUTH_LIBRARYSECURITYTOKEN, FedAuthExt, LoginMessage, LoginTypeFlag, ReadOnlyIntent, UseOLEDB, UseTSQL, OptionFlag2 (+15 more)

### Community 48 - "config.rs"
Cohesion: 0.07
Nodes (51): ado_integrated_security_sspi_with_credentials_uses_windows_ntlm(), ado_integrated_security_sspi_with_partial_credentials_uses_windows(), client_cert_source_debug_formats_cert_and_key(), client_certificate_debug_redacts_pkcs12_password(), client_certificate_pkcs12_sets_bundle_source(), client_certificate_sets_cert_and_key_source(), command_timeout_defaults_to_thirty_seconds(), command_timeout_setter_roundtrips() (+43 more)

### Community 49 - "ado_net.rs"
Cohesion: 0.04
Nodes (9): AdoNetConfig, server_parsing_local(), server_parsing_local_no_tcp(), server_parsing_missing_key(), server_parsing_no_browser(), server_parsing_no_port(), server_parsing_no_tcp(), server_parsing_with_browser() (+1 more)

### Community 50 - "Pool"
Cohesion: 0.15
Nodes (32): add_uniques(), among(), diagram(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of() (+24 more)

### Community 51 - "jdbc.rs"
Cohesion: 0.05
Nodes (6): JdbcConfig, server_parsing_no_browser(), server_parsing_no_jdbc_no_browser(), server_parsing_with_browser(), server_parsing_with_browser_and_port(), ServerDefinition

### Community 52 - "net.rs"
Cohesion: 0.11
Nodes (12): answers(), host_names(), NoCheck, nodes_of(), Reach, reach_node(), REACH_WAIT, reachable() (+4 more)

### Community 53 - "codec/token.rs"
Cohesion: 0.14
Nodes (3): code_and_is_deadlock(), Server, token_error()

### Community 54 - "super"
Cohesion: 0.08
Nodes (24): apply_edits(), exec(), Applied, Done, Failed, Miss, TimedOut, apply() (+16 more)

### Community 55 - "pre_login.rs"
Cohesion: 0.09
Nodes (30): ActivityId, decode_accepts_zero_length_threadid(), decode_reads_nonce_option(), decode_rejects_invalid_encryption_value(), decode_rejects_invalid_threadid_length(), decode_rejects_unsupported_token(), negotiated_encryption_off_and_strict(), negotiated_encryption_rejects_declined_level() (+22 more)

### Community 56 - "mongo_shell.rs"
Cohesion: 0.05
Nodes (61): aggregate(), Args, collect(), ddl(), exec(), exec_db(), ExecErr, Mongo (+53 more)

### Community 57 - "TrustConfig"
Cohesion: 0.11
Nodes (21): RootSource, Native, WebpkiRoots, TrustConfig, bypass_trust(), cert_io_error(), default_trust(), Error (+13 more)

### Community 58 - "Config"
Cohesion: 0.06
Nodes (4): Config, ConfigBuilder, lossy_collation_decoding_defaults_to_false_and_roundtrips(), EncryptionLevel

### Community 59 - "redis_cli.rs"
Cohesion: 0.08
Nodes (34): query(), classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W (+26 more)

### Community 60 - "tls.rs"
Cohesion: 0.13
Nodes (12): CapturingStream, MaybeTlsStream, Raw, MaybeTlsStream<S>, Tls, MockStream, non_prelogin_packet_type_is_rejected(), poll_header() (+4 more)

### Community 61 - "stream/command.rs"
Cohesion: 0.06
Nodes (21): command_result(), command_result_into_iter_yields_each_record_set(), command_result_scalar_accessors(), command_result_to_query_result_indexes_record_sets(), command_result_try_return_value_reads_named_out_param(), CommandResult, return_value(), command_stream() (+13 more)

### Community 62 - "engines.ts"
Cohesion: 0.05
Nodes (57): CardExtra, QCollectionPane(), VecState, MONGO_DOCS, DocTabSpec, ES_TAB, MONGO_TAB, OptBox (+49 more)

### Community 63 - "token_env_change.rs"
Cohesion: 0.10
Nodes (26): decode_begin_transaction_reads_descriptor(), decode_begin_transaction_wrong_length_errors(), decode_commit_rollback_defect_transaction(), decode_database_roundtrip(), decode_invalid_type_byte_errors(), decode_packet_size_parses_numbers(), decode_routing_reads_host_and_port(), decode_rtls_yields_change_mirror() (+18 more)

### Community 64 - "outcome.rs"
Cohesion: 0.14
Nodes (15): Capacity, infos(), Note, NoteKind, Err, Info, Note, Print (+7 more)

### Community 65 - "PageErr"
Cohesion: 0.11
Nodes (24): cloud_url(), es_count(), es_index_info(), es_search(), es_search_request(), hits_table(), index_path(), query_of() (+16 more)

### Community 66 - "ColumnType"
Cohesion: 0.05
Nodes (36): column_type_from_xml_and_udt_type_info(), ColumnType, BigBinary, BigChar, BigVarBin, BigVarChar, Bitn, Daten (+28 more)

### Community 67 - "Error"
Cohesion: 0.12
Nodes (17): Error, BulkInput, Conversion, Gssapi, Io, ParseInt, Protocol, Routing (+9 more)

### Community 68 - "ConfigString"
Cohesion: 0.17
Nodes (7): config_builder_constructs_config(), config_builder_roundtrips_via_from(), config_direct_setters_populate_fields(), config_from_builder_carries_builder_settings(), ConfigString, from_jdbc_string_parses_host_and_port(), get_hostname_in_certificate_falls_back_to_host()

### Community 69 - "money.rs"
Cohesion: 0.12
Nodes (32): decode(), decode_bytes(), decode_bytes_invalid_length_panics(), decode_bytes_scaled(), decode_invalid_length_errors(), decode_money_arm(), decode_smallmoney_arm(), encode() (+24 more)

### Community 70 - "rest.rs"
Cohesion: 0.05
Nodes (28): EOpen, .ENGINES, .PING, MAX_WINDOW, QOpen, .ENGINES, .PING, server_line() (+20 more)

### Community 71 - "guard/tests.rs"
Cohesion: 0.10
Nodes (21): kinds(), any_case_and_leading_comments(), big_limits_warn_as_other_sql_engines(), partiql_writes_by_kind(), reads_never_ask(), several_statements_each_count(), big_limits_warn_above_100(), cockroach_statements() (+13 more)

### Community 72 - "TypeInfo"
Cohesion: 0.11
Nodes (26): date_typeinfo_round_trips_without_scale_byte(), decode_accepts_precision_38_and_scale_below_precision(), decode_accepts_scale_equal_to_precision(), decode_intn_reads_one_byte_length(), decode_rejects_invalid_type_byte(), decode_rejects_out_of_range_precision_scale(), decode_rejects_scale_greater_than_precision(), decode_timen_reads_one_byte_scale() (+18 more)

### Community 73 - "Collation"
Cohesion: 0.16
Nodes (15): accessors_split_info_and_sort_id(), Collation, derives_eq_and_copy(), display_falls_back_to_none_on_unknown(), display_uses_encoding_name(), encoding_from_lcid_when_sort_id_zero(), encoding_from_sort_id_when_present(), encoding_unknown_lcid_errors() (+7 more)

### Community 74 - "Encode"
Cohesion: 0.12
Nodes (10): decode(), decode_null_xml(), decode_present_xml(), encode_writes_plp_header_and_backpatches_length(), xml_data_with_schema(), xml_data_without_schema(), xml_schema_accessors(), xml_schema_eq_and_clone() (+2 more)

### Community 75 - "db/cassandra.rs"
Cohesion: 0.09
Nodes (11): cl_name(), connect(), consistency_of(), COpen, KEPT_PAGES, open_in(), PageKey, Pages (+3 more)

### Community 76 - "check.yml"
Cohesion: 0.07
Nodes (32): runs-on, steps, strategy, concurrency, cancel-in-progress, group, defaults, run (+24 more)

### Community 77 - "to_sql.rs"
Cohesion: 0.10
Nodes (4): decode(), decode_null_when_length_zero(), decode_reorders_guid_byte_groups(), invalid_guid_length_is_protocol_error()

### Community 78 - "Connection<S>"
Cohesion: 0.09
Nodes (11): bulk_send_rejects_poisoned_connection(), bulk_write_clears_poison_on_success(), bulk_write_failure_leaves_connection_poisoned(), cancel_request_rejects_poisoned_connection(), Connection, connection_over(), Connection<S>, ensure_not_poisoned_ok_when_clean() (+3 more)

### Community 79 - "RedisType"
Cohesion: 0.15
Nodes (7): RedisType, Hash, List, Set, Stream, String, Zset

### Community 80 - "importKit.ts"
Cohesion: 0.21
Nodes (19): ImportCandidate, ImportResult, parseImport(), BARE_URL, byName(), COMPOSE, conn(), EXPORTS (+11 more)

### Community 81 - "Numeric"
Cohesion: 0.13
Nodes (17): DateTime2, datetime2_with_varlen_datetimen(), decode_udt_type_info(), decode_varlen_sized_precision_unsupported_errors(), encode_with_ti(), none_datetime2_with_varlen_datetimen(), none_numeric_with_varlen_money(), numeric_rescale_up_large_value_overflow_errors() (+9 more)

### Community 82 - "conns.rs"
Cohesion: 0.09
Nodes (49): AwsAuth, Keys, Profile, clean_group(), Conn, conn(), ConnFile, ConnLock (+41 more)

### Community 83 - "token_row.rs"
Cohesion: 0.11
Nodes (13): basic_container_operations(), decode_nbc_before_colmetadata_is_protocol_error(), decode_nbc_uses_bitmap_for_nulls(), decode_reads_columns_from_cached_meta(), encode_matching_columns_round_trip(), into_iter_yields_owned_values(), partial_row_can_be_rolled_back_on_encode_error(), row_before_colmetadata_is_protocol_error() (+5 more)

### Community 84 - "cassandra/tests.rs"
Cohesion: 0.14
Nodes (15): CErr, local(), applied_note(), Gathered, logged_batch_note(), page(), read_page(), run() (+7 more)

### Community 85 - "AuthMethod"
Cohesion: 0.10
Nodes (12): aad_token_exposes_the_right_value(), AuthMethod, AADToken, Integrated, None, SqlServer, Windows, secret_from_string() (+4 more)

### Community 86 - "time/time.rs"
Cohesion: 0.11
Nodes (20): date_from_sql_and_back(), datetime_before_1900_decodes(), from_days(), from_days_handles_negative_offsets(), from_days_out_of_range_errors(), from_sec_fragments(), from_sec_fragments_converts(), from_secs() (+12 more)

### Community 87 - "settings.rs"
Cohesion: 0.17
Nodes (8): Ctx, config_dir(), Enforced, load_settings(), read_file(), save_settings(), SettingsState, strip_nulls()

### Community 88 - "certs.rs"
Cohesion: 0.12
Nodes (33): ExtraCa, Bundle, File, bom_prefixed_pem_still_parses(), certs_from_bundle(), certs_from_bundle_garbage_pem_errors(), certs_from_bundle_sniffs_der(), certs_from_bundle_sniffs_pem_and_reads_all() (+25 more)

### Community 89 - "paths.rs"
Cohesion: 0.13
Nodes (22): abs_var(), APP_DIR, base64(), config_path(), config_root(), decode_base64(), env(), expand_tilde_in() (+14 more)

### Community 90 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 91 - "connUrl.ts"
Cohesion: 0.11
Nodes (30): SCHEME_ENGINE, ADO_PORT, ADO_SERVER, AUTHORITY, dec(), defaultPort(), GEN_URL, HTTP_URL (+22 more)

### Community 92 - "db/tests.rs"
Cohesion: 0.07
Nodes (44): build_info(), check_schema(), ColRow, cockroach_runs(), crdb(), Sqlx, first(), pinned() (+36 more)

### Community 93 - "rules"
Cohesion: 0.07
Nodes (28): assist, enabled, noCommaOperator, noImportantStyles, useOptionalChain, useExhaustiveDependencies, useJsxKeyInIterable, files (+20 more)

### Community 94 - "TokenDone"
Cohesion: 0.10
Nodes (16): decode_final_done(), decode_reads_four_byte_rowcount_on_pre_2005_versions(), decode_single_row_display(), decode_tolerates_reserved_status_bits(), decode_with_count_and_rows(), DoneStatus, Attention, Count (+8 more)

### Community 95 - "duckdb/run.rs"
Cohesion: 0.12
Nodes (18): Answer, Count, Done, Rows, bare(), DkErr, missing_extension(), one() (+10 more)

### Community 96 - "steps"
Cohesion: 0.07
Nodes (28): runs-on, steps, strategy, os, runner, target, jobs, build (+20 more)

### Community 97 - "chrono.rs"
Cohesion: 0.09
Nodes (11): from_days(), from_days_out_of_range_errors(), from_mins(), from_mins_converts(), from_sec_fragments(), from_sec_fragments_converts(), to_days(), to_sec_fragments() (+3 more)

### Community 98 - "dialect.rs"
Cohesion: 0.08
Nodes (20): COCKROACH, Diagram, Dialect, Info, Links, Marks, AtP, Dollar (+12 more)

### Community 99 - "Row"
Cohesion: 0.10
Nodes (10): get_column_data_missing_cell_errors(), make_row(), QueryIdx, raw_identifier_column_name_matches(), Row, row_accessors(), row_into_iterator_yields_column_data(), &str (+2 more)

### Community 100 - "ColumnFlag"
Cohesion: 0.15
Nodes (13): ColumnFlag, CaseSensitive, Computed, Encrypted, FixedLenClrType, Hidden, Identity, Key (+5 more)

### Community 101 - "col"
Cohesion: 0.07
Nodes (25): contents(), Db, DkOpen, file_of(), FILES, index_columns(), is_sqlite(), KEY_INDEX (+17 more)

### Community 102 - "col"
Cohesion: 0.17
Nodes (22): a_cancelled_transaction_names_its_statement(), read_key(), against_a_server(), b(), c(), console_history_masks_passwords(), prints_like_redis_cli(), reads_the_database_number() (+14 more)

### Community 103 - "token_feature_ext_ack.rs"
Cohesion: 0.11
Nodes (15): FEA_EXT_FEDAUTH, FEA_EXT_TERMINATOR, decode_rejects_invalid_data_length(), decode_rejects_unsupported_feature(), decodes_fedauth_with_nonce(), decodes_fedauth_without_nonce(), empty_feature_list(), FeatureAck (+7 more)

### Community 104 - "connSpec.ts"
Cohesion: 0.10
Nodes (16): draftTls(), dropUndefined(), toConn(), authority(), connUrl(), FILE, MS_ENCRYPT, MY_SSL (+8 more)

### Community 105 - "partiql.rs"
Cohesion: 0.11
Nodes (31): find(), Kind, Close, Num, Op, Open, Punct, Quoted (+23 more)

### Community 106 - "Engine"
Cohesion: 0.08
Nodes (21): Engine, Cassandra, Clickhouse, Cockroach, Duckdb, Dynamodb, Elasticsearch, Mariadb (+13 more)

### Community 107 - "tauri.conf.json"
Cohesion: 0.07
Nodes (26): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+18 more)

### Community 108 - "TokenRow"
Cohesion: 0.11
Nodes (15): A, (A, B), (A, B, C), (A, B, C, D), (A, B, C, D, E), (A, B, C, D, E, F), (A, B, C, D, E, F, G), (A, B, C, D, E, F, G, H) (+7 more)

### Community 109 - "Console"
Cohesion: 0.07
Nodes (8): QOpen, Http<C>, request_text(), Resp, .PING, Console, Said, send()

### Community 110 - "guard/mssql.rs"
Cohesion: 0.13
Nodes (17): Batch, calls_procedure(), classify(), go_batches(), kinds(), local(), local_target(), one_batch() (+9 more)

### Community 111 - "bulk_load.rs"
Cohesion: 0.13
Nodes (5): BulkLoadRequest, BulkLoadRequest<'a, S>, money_columns(), NullIo, send_rolls_back_partial_row_on_encode_error()

### Community 112 - "context.rs"
Cohesion: 0.15
Nodes (10): TokenColMetaData, command_timeout_defaults_to_none_and_roundtrips(), lossy_utf16_defaults_to_false_and_roundtrips(), new_has_expected_defaults(), next_packet_id_increments_and_wraps(), set_and_get_last_meta(), set_and_get_packet_size(), set_and_get_transaction_descriptor() (+2 more)

### Community 113 - "Collected"
Cohesion: 0.14
Nodes (15): Started, Collected, End, Cancelled, Done, Failed, entries(), Finished (+7 more)

### Community 114 - "token_error.rs"
Cohesion: 0.12
Nodes (16): accessors(), decode_consumes_exactly_length_and_does_not_desync(), decode_error_info_body(), decode_ignores_trailing_bytes_within_declared_length(), decode_reads_all_fields_with_four_byte_line_number(), decode_reads_full_four_byte_line_number_on_tds72_plus(), display_contains_all_fields(), ErrorInfoBody (+8 more)

### Community 115 - "pages.yml"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 116 - "[Unreleased]"
Cohesion: 0.10
Nodes (24): Added, Bundle identifier io.github.jimmyfish.ypacapy, Changed, CockroachDB engine, voidHTTP colour schemes, Comment toggle per console language, Console history bar, Console history row card (+16 more)

### Community 117 - "store.rs"
Cohesion: 0.16
Nodes (14): remember(), sql_rows(), clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved() (+6 more)

### Community 118 - "token_login_ack.rs"
Cohesion: 0.17
Nodes (9): ack_body(), decodes_valid_ack(), invalid_tds_version_errors(), negotiated_version_is_recorded_in_context(), put_b_varchar(), read_b_varchar(), TokenLoginAck, trailing_bytes_within_declared_length_are_ignored() (+1 more)

### Community 119 - "cassandra/catalog.rs"
Cohesion: 0.16
Nodes (14): columns_of(), CqlCol, open_info(), primary_key(), query_rows(), schema_objects(), schema_of(), shown() (+6 more)

### Community 120 - "console.rs"
Cohesion: 0.07
Nodes (28): APP, Binds, AtP, Dollar, Question, binds_trail_as_a_comment(), Ctx, Entry (+20 more)

### Community 121 - "GuardState"
Cohesion: 0.15
Nodes (13): Approval, Confirm, Passphrase, TouchId, Ask, ask_about(), check(), check_ops() (+5 more)

### Community 123 - "trimmed"
Cohesion: 0.15
Nodes (10): base_url(), file(), address(), client(), err_text(), lost(), with_prefix(), needs_key() (+2 more)

### Community 124 - "Kind"
Cohesion: 0.08
Nodes (27): CRDB_LEAD, Kind, .ALL, Alter, ClusterSetting, CopyTo, Create, Delete (+19 more)

### Community 125 - "cassandra/values.rs"
Cohesion: 0.16
Nodes (15): big_numbers_keep_every_digit(), collections_are_json(), times_read_as_cqlsh_writes_them(), big_int(), cell(), date(), decimal(), duration() (+7 more)

### Community 126 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 127 - "token_fed_auth_info.rs"
Cohesion: 0.15
Nodes (15): decode_accepts_token_length_at_maximum(), decode_consumes_exactly_token_length(), decode_reads_length_prefix_and_parses_body(), decode_rejects_body_shorter_than_token_length(), decode_rejects_oversized_token_length(), FED_AUTH_INFO_ID_SPN, FED_AUTH_INFO_ID_STSURL, ignores_unknown_info_id() (+7 more)

### Community 128 - "MetaDataColumn"
Cohesion: 0.14
Nodes (3): MetaDataColumn, BytesMutWithDataColumns, BytesMutWithDataColumns<'a>

### Community 129 - "src/query.rs"
Cohesion: 0.09
Nodes (11): Client, a_generated_list_matches_the_number_of_bound_parameters(), binding_an_empty_iterator_binds_nothing(), binding_an_iterator_counts_every_item(), placeholders_have_no_trailing_separator(), Query, Query<'a>, .MAX_PARAMETERS (+3 more)

### Community 130 - "Classified"
Cohesion: 0.05
Nodes (27): plan_limit(), plan_page(), Running, adds_limit(), as_written(), EngineErr<S>, .DID_NOT_RUN, error_of() (+19 more)

### Community 131 - "ado_parser.rs"
Cohesion: 0.15
Nodes (23): AdoNetString, ascii_control_bytes_are_not_treated_as_trim_whitespace(), basic_pairs(), brace_cannot_contain_close_brace(), braces_hold_structural_characters(), double_equals_in_key_is_a_literal_equals(), doubled_quote_embeds_the_quote(), duplicate_keys_last_wins() (+15 more)

### Community 132 - "token_return_value.rs"
Cohesion: 0.40
Nodes (6): build(), decodes_non_udf_value(), decodes_udf_flag(), invalid_status_errors(), put_b_varchar(), TokenReturnValue

### Community 133 - "src-tauri/src/lib.rs"
Cohesion: 0.10
Nodes (16): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run(), set_dev_dock_icon() (+8 more)

### Community 134 - "themes.ts"
Cohesion: 0.16
Nodes (21): SchemeChip(), CONN_HEX_BY_ID, alpha(), BUILTIN, BuiltinId, contrast(), FAMILIES, findScheme() (+13 more)

### Community 135 - "rpc_request.rs"
Cohesion: 0.11
Nodes (25): Result, Encode, encodes_max_length_param_name(), encodes_named_proc_header(), encodes_param_name_and_by_ref_flag(), named_and_by_id_differ_only_in_proc_slot(), rejects_over_long_param_name(), rejects_over_long_proc_name() (+17 more)

### Community 137 - "token_col_info.rs"
Cohesion: 0.14
Nodes (11): ColInfo, decode_col_info_advances_consumed_by_name_bytes(), decode_col_info_with_and_without_names(), decode_rejects_colname_overrunning_length(), decode_rejects_invalid_utf16_colname(), decode_rejects_truncated_entry_header(), STATUS_DIFFERENT_NAME, STATUS_EXPRESSION (+3 more)

### Community 138 - "type_info_tvp.rs"
Cohesion: 0.23
Nodes (12): encode_accepts_max_length_type_name(), encode_rejects_over_long_type_name(), encodes_metadata_and_row_data(), encodes_tvp_header_and_null_metadata(), fixed_to_var_len(), rewrites_all_fixed_len_variants(), rewrites_fixed_len_to_nullable_var_len(), splits_schema_qualified_type_name() (+4 more)

### Community 139 - "duckdb/values.rs"
Cohesion: 0.14
Nodes (4): options(), rows_into(), type_name(), utc()

### Community 140 - "[0.1.0] - 2026-11-19"
Cohesion: 0.15
Nodes (18): [0.1.0] - 2026-11-19, Added, Changed, Diagram export (PNG/JPG/Mermaid/DBML/drawio), ER diagrams, Lucide icons 1.75.0, Edit MongoDB documents in place, Write guard for MongoDB (+10 more)

### Community 141 - "guard/cassandra.rs"
Cohesion: 0.08
Nodes (35): a_batch_is_one_statement_read_inside(), after_batch_head(), batched(), batches(), classify(), cql_statements_by_kind(), ends_batch(), LEAD (+27 more)

### Community 142 - "EOpen"
Cohesion: 0.09
Nodes (12): buckets(), cat_table(), EOpen, shown(), suggested(), titled(), elastic_live(), errors_read_like_dev_tools() (+4 more)

### Community 143 - "dynamodb/run.rs"
Cohesion: 0.11
Nodes (18): apply_edits(), MAX_CHANGES, transact(), cancel_index(), DErr, list_tables(), Answer, Own (+10 more)

### Community 144 - "token_tab_name.rs"
Cohesion: 0.20
Nodes (9): decode_reads_length_prefixed_payload(), parse_empty_payload(), parse_multiple_tables(), parse_non_ascii_name_reads_both_bytes_of_each_unit(), parse_single_multipart_table(), parse_zero_length_part_at_buffer_end(), TableName, TokenTabName (+1 more)

### Community 145 - "decode"
Cohesion: 0.16
Nodes (17): decode(), rejects_out_of_range_offset_field(), rejects_underlength_value_instead_of_panicking(), rejects_unrepresentable_offset_conversion_instead_of_panicking(), wire_bytes(), decode(), decode_bitn_true(), decode_datetimen_null_smalldatetime() (+9 more)

### Community 146 - "mssql/tests.rs"
Cohesion: 0.21
Nodes (12): host_of(), config(), run_error(), attention_stops_a_running_batch(), catalog_checks(), catalog_reads_the_seed(), conn(), plan() (+4 more)

### Community 147 - "schema.rs"
Cohesion: 0.17
Nodes (12): catalog(), cell(), default_sql(), hex_upper(), is_pk(), OBJ, query_rows(), schema_objects() (+4 more)

### Community 148 - "App.tsx"
Cohesion: 0.03
Nodes (93): @tauri-apps/api, zustand, App(), AppStrip(), closeTabOrModal(), openSettings(), SIDEBAR_DEFAULT, stack() (+85 more)

### Community 149 - "Packet"
Cohesion: 0.16
Nodes (9): Decode, PacketHeader, set_type_updates_type(), decode_splits_header_and_remaining_payload(), encode_patches_total_length_into_header(), extend_by_value_and_by_ref_append_to_payload(), into_parts_returns_header_and_payload(), is_last_reflects_end_of_message_status() (+1 more)

### Community 150 - ".new"
Cohesion: 0.18
Nodes (16): debug_redacts_fed_auth_token(), debug_redacts_login_password(), encode_round_trips_integrated_security_bytes(), encode_to_boxed_slice_returns_exact_len_that_round_trips(), encoded_len_matches_actual_output_length(), fed_auth_token_encode_path_produces_correct_output(), fed_auth_without_nonce_round_trips(), hostname_and_packet_size_setters_apply() (+8 more)

### Community 152 - "token_session_state.rs"
Cohesion: 0.19
Nodes (8): decode_accepts_minimum_and_larger_lengths(), decode_length_boundary_against_max_token_body(), parse_long_state_length(), parse_rejects_oversized_state_len(), parse_rejects_state_len_exceeding_remaining(), parse_two_state_values(), SessionStateValue, TokenSessionState

### Community 153 - "errors.rs"
Cohesion: 0.19
Nodes (6): CDb, .DID_NOT_RUN, code_of(), connect_err(), says(), errors_read_as_cqlsh_prints_them()

### Community 155 - "compilerOptions"
Cohesion: 0.12
Nodes (16): compilerOptions, isolatedModules, jsx, lib, module, moduleResolution, noEmit, noFallthroughCasesInSwitch (+8 more)

### Community 156 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 157 - "ypacapy"
Cohesion: 0.13
Nodes (13): AGENTS.md, Implementation work: parallel agents, never one long agent, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Install (+5 more)

### Community 158 - "decode.rs"
Cohesion: 0.22
Nodes (9): decode_complete_packet_returns_some(), decode_eof_errors_on_trailing_partial_bytes(), decode_eof_returns_some_for_complete_packet(), decode_incomplete_body_returns_none(), decode_minimal_packet_exactly_header_bytes(), decode_partial_header_returns_none(), decode_rejects_length_below_header(), full_packet_bytes() (+1 more)

### Community 159 - "What to test where"
Cohesion: 0.13
Nodes (14): Dummy data for live testing, Elasticsearch and OpenSearch, ER diagrams, Load it, MongoDB (`capy`), Qdrant, Redis, Result grid and editing (+6 more)

### Community 160 - "mssql/run.rs"
Cohesion: 0.13
Nodes (10): affected_line(), Batches, columns_of(), Gathered, NO_ORDER, Page, run_batches(), refine() (+2 more)

### Community 161 - "super"
Cohesion: 0.05
Nodes (25): Open, C, Call, Reply, RestSteps, RestSteps<C>, .NOUN, run() (+17 more)

### Community 162 - "RpcProcId"
Cohesion: 0.17
Nodes (13): RpcProcId, CursorClose, CursorFetch, CursorOpen, Execute, ExecuteSQL, Prepare, PrepExec (+5 more)

### Community 163 - "src/command.rs"
Cohesion: 0.09
Nodes (21): bind_table_uses_the_rows_db_type(), bind_table_with_dbtype_uses_the_explicit_db_type(), C, Command, Command<'a>, CommandParam, CommandParamData, Scalar (+13 more)

### Community 164 - "readers.ts"
Cohesion: 0.21
Nodes (18): addGroup(), AWS_FIELDS, awsKeys(), finish(), ImportFormat, ImportKey, MISSING_LABEL, read() (+10 more)

### Community 165 - "serialize"
Cohesion: 0.39
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 166 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 167 - "[0.0.1] - 2026-11-18"
Cohesion: 0.15
Nodes (14): [0.0.1] - 2026-11-18, Added, Collection pager with estimated total, In-app updates, Inline row editing, Local-only storage, Passphrase ask redesign, Pinned tabs (+6 more)

### Community 168 - "guard/duckdb.rs"
Cohesion: 0.16
Nodes (16): apply(), classify_one(), classify_tokens(), copies_out(), copy_kind(), duckdb_statements(), from_first(), kinds() (+8 more)

### Community 169 - "from_sql.rs"
Cohesion: 0.10
Nodes (10): binary_owned_and_borrowed_slice(), binary_wrong_variant_errors(), FromSqlOwned, String, string_owned_and_borrowed_str(), string_wrong_variant_errors(), Vec<u8>, xml_data_owned_and_borrowed() (+2 more)

### Community 170 - "text.rs"
Cohesion: 0.27
Nodes (11): decode(), decode_ntext_lossy_replaces_lone_surrogate(), decode_ntext_lossy_still_rejects_odd_length(), decode_ntext_reads_utf16_payload(), decode_ntext_rejects_odd_byte_length(), decode_ntext_strict_rejects_lone_surrogate(), decode_null_when_ptr_len_zero(), decode_text_lossy_replaces_invalid_code_page_bytes() (+3 more)

### Community 171 - "[0.1.1] - 2026-11-20"
Cohesion: 0.18
Nodes (13): [0.1.1] - 2026-11-20, Added, Dropped connections reconnect, Per-connection warnings (100 rows, UPDATE without WHERE), Casual copy voice (Capy), Changed, ClickHouse engine, Connection heartbeat (+5 more)

### Community 172 - "capitalise"
Cohesion: 0.15
Nodes (7): capitalise(), msg_head(), NoNextPage, run(), RunOutcome, TError, words()

### Community 173 - "SOpen"
Cohesion: 0.14
Nodes (7): diagram(), links(), Lease, MsClient, ping(), attention(), SOpen

### Community 174 - "clickhouse/tests.rs"
Cohesion: 0.23
Nodes (9): an_error_after_the_rows_of_a_format_of_ones_own(), ch(), ch_conn(), clickhouse_runs(), errors_read_as_clickhouse_writes_them(), lines_become_columns_rows_and_progress(), one(), test() (+1 more)

### Community 175 - "Tiberius"
Cohesion: 0.18
Nodes (10): Encryption (TLS/SSL), Feature flags, Goals, Integrated Authentication (TrustedConnection) on \*nix, Non-goals, Redirects, Security, Supported protocols (+2 more)

### Community 176 - "dynamodb/values.rs"
Cohesion: 0.16
Nodes (8): b64(), cell(), EXACT_DIGITS, join_types(), json(), number(), to_set(), name()

### Community 177 - "stream/token.rs"
Cohesion: 0.14
Nodes (30): bounds_each_round_trip_not_total_enumeration(), command_timeout_fires_when_server_stalls_mid_stream(), conn_over(), deadline_resets_after_delivery_then_a_later_stall_trips(), done_token(), env_change_packet_size_above_32767_is_protocol_error(), env_change_packet_size_below_512_is_protocol_error(), env_change_packet_size_in_range_is_applied() (+22 more)

### Community 178 - "kept.rs"
Cohesion: 0.05
Nodes (15): Key, close(), Gate, Gates, GATES, Kept, kept(), Life (+7 more)

### Community 179 - "RunError"
Cohesion: 0.16
Nodes (10): Cause, Lost, NoConnect, Server, Recover, Fix, Reconnect, RunAgain (+2 more)

### Community 180 - "ConnBlocks.tsx"
Cohesion: 0.13
Nodes (10): BlockProps, BLOCKS, MongoReads(), RedisKeys(), OptUnit(), ConnDraft, AWS_REGIONS, ConnBlock (+2 more)

### Community 181 - "ChErr"
Cohesion: 0.29
Nodes (7): Answer, ChErr, code_of(), Opts, server_err(), take_line(), version()

### Community 182 - "table_info"
Cohesion: 0.19
Nodes (8): key_exprs(), open_info(), Rows, schema_objects(), table_columns(), table_info(), unless_missing(), truthy()

### Community 183 - "tiberius/src/lib.rs"
Cohesion: 0.14
Nodes (16): SqlBulkCopyOption, CheckConstraints, FireTriggers, KeepIdentity, KeepNulls, TableLock, components_are_combined_with_or_not_xor(), encode_driver_version() (+8 more)

### Community 184 - "string.rs"
Cohesion: 0.31
Nodes (9): bigvarchar_bad_shift_jis(), bigvarchar_ignores_lossy_utf16_flag(), bigvarchar_lossy_keeps_bom_looking_bytes(), bigvarchar_lossy_replaces_invalid_code_page_bytes(), bigvarchar_strict_rejects_invalid_code_page_bytes(), decode(), decode_bigvarchar_missing_collation_errors(), nvarchar_lossy_replaces_lone_surrogate() (+1 more)

### Community 185 - "Beat"
Cohesion: 0.31
Nodes (3): Beat, heartbeat(), start_heartbeat()

### Community 186 - "[0.1.2] - 2026-11-25"
Cohesion: 0.22
Nodes (9): [0.1.2] - 2026-11-25, Added, Changed, Column editor (edit table columns), DEV badge on dev builds, Dev builds keep their own workspace, Editor-drawn caret fix, Fixed (+1 more)

### Community 187 - "[0.1.3] - 2026-11-26"
Cohesion: 0.22
Nodes (9): [0.1.3] - 2026-11-26, Added, Changed, Close several tabs, Drag tabs to reorder, Empty states redesign, Pin connections on Home, SQL console (+1 more)

### Community 188 - "[0.1.4] - 2026-11-30"
Cohesion: 0.22
Nodes (9): [0.1.4] - 2026-11-30, Added, Cassandra engine, Changed, Dummy seed data (dev/seed), Enum value picker, Failed save shows on its row, Fixed (+1 more)

### Community 189 - "SettingsModal.tsx"
Cohesion: 0.04
Nodes (126): useLowerLevel(), AwsFields(), Block(), CONN_TABS, ConnectModal(), ConnectProps, ConnTab, ImpField (+118 more)

### Community 190 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 192 - "arc"
Cohesion: 0.22
Nodes (7): a_file_without_extension_keeps_its_name(), concurrent_writes_never_mix(), no_temp_file_left_behind(), overwrite_replaces(), Scratch, write_then_read(), write_atomic()

### Community 193 - "token_info.rs"
Cohesion: 0.44
Nodes (5): decode_reads_full_four_byte_line_number_on_tds72_plus(), decodes_all_fields(), put_b_varchar(), put_us_varchar(), TokenInfo

### Community 194 - "duckdb/tests.rs"
Cohesion: 0.40
Nodes (5): another_program_holds_it(), dk_conn(), duckdb_edits_and_diagram(), duckdb_runs(), Scratch

### Community 198 - "Changelog"
Cohesion: 0.33
Nodes (5): Changelog, CI on push and pull request, Keep a Changelog format, Release pipeline (GitHub Actions), Semantic Versioning

### Community 199 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 201 - "Consistency"
Cohesion: 0.33
Nodes (6): Consistency, All, LocalOne, LocalQuorum, One, Quorum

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

### Community 214 - "CHOpen"
Cohesion: 0.22
Nodes (3): CHOpen, .ENGINES, .PING

### Community 220 - "qdrant/tree.rs"
Cohesion: 0.39
Nodes (6): qd_collection(), qd_tree(), QdAlias, QdCollection, QdTree, QdVector

### Community 221 - "OptionFlag1"
Cohesion: 0.22
Nodes (9): OptionFlag1, BcpDumploadOff, BigEndian, CharsetEBDDIC, FloatND5000, FloatVax, InitDbFatal, LangChangeWarn (+1 more)

### Community 222 - "pools/run.rs"
Cohesion: 0.09
Nodes (16): cancel_takes_only_a_session_id(), RETRY, retry(), SESSION_ID, TABLES, cancel_sql(), Exec, Cancelled (+8 more)

### Community 223 - "iterator_ext.rs"
Cohesion: 0.33
Nodes (3): IteratorJoin, join_interleaves_separator_between_elements(), join_single_element_has_no_separator()

### Community 233 - "scope"
Cohesion: 0.17
Nodes (11): a_dropped_call_waits_for_stopped(), again(), in_flight(), scope(), es_tree(), EsAlias, EsIndex, EsStream (+3 more)

### Community 236 - "Step"
Cohesion: 0.33
Nodes (4): Step, Cancelled, Done, Failed

### Community 243 - "run"
Cohesion: 0.21
Nodes (8): Got, Cancelled, Done, Failed, NoConn, Refused, run(), race()

### Community 249 - "LegacyGuard"
Cohesion: 0.50
Nodes (4): LegacyGuard, Confirm, Run, Verify

### Community 250 - "TlsMode"
Cohesion: 0.40
Nodes (4): TlsMode, Insecure, Off, On

### Community 256 - "dynamodb/errors.rs"
Cohesion: 0.10
Nodes (18): about_signing_in(), chain(), DyDb, .DID_NOT_RUN, Service, SignIn, from_sdk(), lowered() (+10 more)

### Community 261 - "codec.rs"
Cohesion: 0.12
Nodes (17): ALL_HEADERS_LEN_TX, AllHeaderTy, QueryDescriptor, TraceActivity, TransactionDescriptor, collect_from(), encode_all_headers_tx(), encode_all_headers_tx_is_byte_exact() (+9 more)

### Community 273 - "db/mssql.rs"
Cohesion: 0.13
Nodes (14): ATTENTION_WAIT, CLIENTS, connect_err(), dial(), io_err(), is_lost(), ms_err(), open_err() (+6 more)

## Knowledge Gaps
- **352 isolated node(s):** `CaseSensitive`, `Computed`, `Encrypted`, `FixedLenClrType`, `Hidden` (+347 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2020 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **49 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `ColumnData` connect `ColumnData` to `src/query.rs`, `column_data.rs`, `token_return_value.rs`, `bufmut`, `rpc_request.rs`, `type_info_tvp.rs`, `SqlReadBytes`, `sql_variant.rs`, `db/mssql.rs`, `decode`, `token_col_metadata.rs`, `tds/time.rs`, `numeric.rs`, `src/command.rs`, `from_sql.rs`, `text.rs`, `row.rs`, `tiberius/src/lib.rs`, `stream/command.rs`, `Error`, `money.rs`, `Encode`, `to_sql.rs`, `Numeric`, `token_row.rs`, `time/time.rs`, `chrono.rs`, `Row`, `TokenRow`, `bulk_load.rs`, `Client<S>`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._
- **Are the 137 inferred relationships involving `DbState` (e.g. with `open_info()` and `schema_objects()`) actually correct?**
  _`DbState` has 137 INFERRED edges - model-reasoned connections that need verification._
- **What connects `CaseSensitive`, `Computed`, `Encrypted` to the rest of the system?**
  _352 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `src/types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.03434266488922745 - nodes in this community are weakly interconnected._
- **Why does `SqlReadBytes` connect `SqlReadBytes` to `column_data.rs`, `token_return_value.rs`, `connection.rs`, `bufmut`, `ColumnData`, `token_col_info.rs`, `sql_variant.rs`, `token_tab_name.rs`, `decode`, `token_col_metadata.rs`, `sql_read_bytes.rs`, `token_session_state.rs`, `Context`, `tds/time.rs`, `numeric.rs`, `client.rs`, `text.rs`, `stream/token.rs`, `string.rs`, `token_env_change.rs`, `token_info.rs`, `Error`, `money.rs`, `TypeInfo`, `Encode`, `to_sql.rs`, `Connection<S>`, `token_row.rs`, `TokenDone`, `token_feature_ext_ack.rs`, `bulk_load.rs`, `token_error.rs`, `token_login_ack.rs`, `token_fed_auth_info.rs`?**
  _High betweenness centrality (0.033) - this node is a cross-community bridge._
- **Should `QueryPane.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06715063520871144 - nodes in this community are weakly interconnected._
- **Why does `DbState` connect `DbState` to `DbState`, `Classified`, `db/dynamodb.rs`, `db/mssql.rs`, `schema.rs`, `mongo.rs`, `redis.rs`, `super`, `ROpen`, `points.rs`, `dynamodb/tests.rs`, `SOpen`, `Open`, `kept.rs`, `table_info`, `super`, `mongo_shell.rs`, `Beat`, `PageErr`, `rest.rs`, `db/cassandra.rs`, `conns.rs`, `CHOpen`, `settings.rs`, `db/tests.rs`, `qdrant/tree.rs`, `col`, `scope`, `cassandra/catalog.rs`?**
  _High betweenness centrality (0.020) - this node is a cross-community bridge._