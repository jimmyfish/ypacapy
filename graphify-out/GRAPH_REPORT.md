# Graph Report - ypacapy  (2026-12-07)

## Corpus Check
- 356 files · ~990,185 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 59 file(s) not represented in the graph (top: .css 53, (none) 4, .lock 1)

## Summary
- 7457 nodes · 18771 edges · 305 communities (205 shown, 100 thin omitted)
- Extraction: 93% EXTRACTED · 7% INFERRED · 0% AMBIGUOUS · INFERRED: 1246 edges (avg confidence: 0.73)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `5d7cfa5d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- src/types.ts
- QueryResults.tsx
- DbState
- column_data.rs
- db.rs
- Ask.tsx
- connection.rs
- bufmut
- ColumnData
- DiagramPane.tsx
- App.tsx
- DocCards.tsx
- ResultGrid.tsx
- ConnectModal.tsx
- sql_variant.rs
- connImport.ts
- rustls_tls_stream.rs
- Sidebar.tsx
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
- points.rs
- keychain.rs
- error.rs
- Connection<S>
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
- ado_net.rs
- Pool
- jdbc.rs
- net.rs
- stream/token.rs
- super
- pre_login.rs
- mongo_shell.rs
- Resp
- Config
- redis_cli.rs
- tls.rs
- stream/command.rs
- src/types.ts
- token_env_change.rs
- outcome.rs
- search.rs
- ColumnType
- Error
- tiberius/src/lib.rs
- money.rs
- console.rs
- connSpec.ts
- TypeInfo
- Collation
- Encode
- db/cassandra.rs
- check.yml
- to_sql.rs
- Engine
- smol.rs
- db/mssql.rs
- conns.rs
- token_row.rs
- cassandra/tests.rs
- AuthMethod
- time/time.rs
- settings.rs
- certs.rs
- MetaDataColumn
- build-window.mjs
- Classified
- CHOpen
- rules
- TokenDone
- duckdb/run.rs
- steps
- chrono.rs
- dialect.rs
- .get_column_data
- BaseMetaDataColumn
- db/duckdb.rs
- Log
- paths.rs
- col
- connUrl.ts
- Engine
- tauri.conf.json
- TokenRow
- RunError
- guard/mssql.rs
- src/query.rs
- iterator_ext.rs
- MOpen
- token_error.rs
- pages.yml
- [Unreleased]
- store.rs
- token_login_ack.rs
- cassandra/catalog.rs
- Collected
- guard/tests.rs
- Client<S>
- rest.rs
- Kind
- cassandra/values.rs
- mongo.js
- token_fed_auth_info.rs
- GuardState
- ExecuteResult
- Picker.tsx
- ado_parser.rs
- .new
- src-tauri/src/lib.rs
- rpc_request.rs
- BytesMutWithTypeInfo<'a>
- token_col_info.rs
- type_info_tvp.rs
- duckdb/values.rs
- [0.1.0] - 2026-11-19
- guard/cassandra.rs
- ConfigString
- bufmut
- token_tab_name.rs
- redis/run.rs
- caps.ts
- login.rs
- dependencies
- Packet
- LoginMessage
- Poll
- token_session_state.rs
- errors.rs
- updater.ts
- compilerOptions
- TODO: Windows build (.msi / NSIS .exe)
- ypacapy
- decode.rs
- What to test where
- COpen
- super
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
- clickhouse/tests.rs
- .verify_server_cert
- connDefaults.ts
- Tiberius
- migrate.rs
- kept.rs
- encode.rs
- run
- history.rs
- .from_ado_string
- TlsStream<S>
- duckdb/tests.rs
- [0.1.2] - 2026-11-25
- [0.1.3] - 2026-11-26
- [0.1.4] - 2026-11-30
- SettingsModal.tsx
- BatchRequest<'a>
- OptionFlag1
- arc
- token_info.rs
- Find
- crdb.rs
- Who
- hostname_and_packet_size_setters_apply
- Changelog
- default.json
- Conn
- SslMode
- SqlBulkCopyOption
- OptionFlag2
- check-version.ts
- macros.rs
- elastic.sh
- redis.sh
- tauri.windows.conf.json
- linux-keychain-test.sh
- qdrant.sh
- classify
- tiberius
- UpdateChip
- YPACAPY-PATCH.md
- Consistency
- Step
- port_of
- ColDraft
- codec/token.rs
- nothing_is_sent_without_an_app
- ping
- elastic/tree.rs
- scripts
- mongo/tests.rs
- ConsoleLog
- Settled<DB>

## God Nodes (most connected - your core abstractions)
1. `DbState` - 150 edges
2. `ColumnData` - 147 edges
3. `useStore` - 88 edges
4. `State` - 81 edges
5. `ReceivedToken` - 79 edges
6. `Config` - 76 edges
7. `test_round_trip()` - 76 edges
8. `SqlReadBytes` - 74 edges
9. `Context` - 63 edges
10. `react` - 58 edges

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
  src-tauri/src/db/kept.rs → src-tauri/src/db.rs

## Import Cycles
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 1-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/auth.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client.rs -> src-tauri/vendor/tiberius/src/client.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/lib.rs -> src-tauri/vendor/tiberius/src/lib.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/error.rs -> src-tauri/vendor/tiberius/src/error.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/numeric.rs -> src-tauri/vendor/tiberius/src/tds/numeric.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/command.rs -> src-tauri/vendor/tiberius/src/command.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/sql_read_bytes.rs -> src-tauri/vendor/tiberius/src/sql_read_bytes.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs -> src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/to_sql.rs -> src-tauri/vendor/tiberius/src/to_sql.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/auth.rs -> src-tauri/vendor/tiberius/src/client/auth.rs`
- 2-file cycle: `src/components/DocTabPane.tsx -> src/components/TablePane.tsx -> src/components/DocTabPane.tsx`
- 2-file cycle: `src/lib/connSpec.ts -> src/lib/connUrl.ts -> src/lib/connSpec.ts`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/tokens.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/mssql.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/guard.rs -> src-tauri/src/auth.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`

## Hyperedges (group relationships)
- **Engines added in 0.1.5 (Unreleased)** — changelog_duckdb_engine, changelog_mariadb_engine, changelog_cassandra_engine, changelog_clickhouse_engine, changelog_cockroachdb_engine, changelog_qdrant_engine, changelog_sql_server_engine, changelog_elasticsearch_opensearch_engine [EXTRACTED 1.00]
- **ER diagram feature** — changelog_er_diagrams, changelog_saved_diagram_layouts, changelog_diagram_export, changelog_opengrip [EXTRACTED 1.00]
- **Write guard across engines and editors** — changelog_write_guard, changelog_mongo_write_guard, changelog_redis_write_guard, changelog_column_editor, changelog_mongo_document_edit, changelog_redis_key_editing [EXTRACTED 1.00]

## Communities (305 total, 100 thin omitted)

### Community 0 - "src/types.ts"
Cohesion: 0.06
Nodes (95): @tauri-apps/plugin-dialog, changeCount(), api, errText(), docsToSet(), positionsOf(), withLinked(), diagramCanSave() (+87 more)

### Community 1 - "QueryResults.tsx"
Cohesion: 0.07
Nodes (82): lucide-react, react, ConnWork(), CollectionPane(), Box(), docViews(), FieldPath(), FindBar() (+74 more)

### Community 2 - "DbState"
Cohesion: 0.05
Nodes (20): run(), ALL, Cassandra, Clickhouse, Driver, Duckdb, ELASTIC, Mongo (+12 more)

### Community 3 - "column_data.rs"
Cohesion: 0.03
Nodes (124): Encoding, bigchar_encode_missing_collation_errors(), bigchar_too_long_errors(), bigchar_unrepresentable_character_errors(), bigvarchar_keeps_codepage_decoding_even_when_lossy(), binary_too_long_errors(), binary_with_varlen_bigbinary(), binary_with_varlen_bigvarbin() (+116 more)

### Community 4 - "db.rs"
Cohesion: 0.03
Nodes (54): Beat, BEAT_WAIT, cancel_query(), check_schema(), close_connection(), ColMeta, ColumnBrief, DbState (+46 more)

### Community 5 - "Ask.tsx"
Cohesion: 0.05
Nodes (45): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+37 more)

### Community 6 - "connection.rs"
Cohesion: 0.05
Nodes (18): check_tls_backend_available(), command_timeout_does_not_bound_the_connect_handshake(), connect_honors_handshake_timeout_without_tls(), connect_times_out_when_server_stalls_after_tcp(), connect_without_handshake_timeout_does_not_time_out(), final_prelogin_packet(), frame_sensitive_login(), framed_login_has_no_slack_bytes() (+10 more)

### Community 7 - "bufmut"
Cohesion: 0.03
Nodes (47): IntoSqlReadBytes, SqlReadBytes, decode(), decode_invalid_length_errors(), decode_nonzero_byte_is_true(), decode_zero_byte_is_false(), decode(), decode_date_round_trip() (+39 more)

### Community 8 - "ColumnData"
Cohesion: 0.03
Nodes (43): &'a str, &'a [u8], &'a XmlData, binary_owned_and_borrowed_slice(), binary_wrong_variant_errors(), FromSql, FromSqlOwned, String (+35 more)

### Community 9 - "DiagramPane.tsx"
Cohesion: 0.05
Nodes (60): blobBase64(), CODE, CodeDialog(), ImageDialog(), palette(), Box, clampZoom(), DETAILS (+52 more)

### Community 10 - "App.tsx"
Cohesion: 0.03
Nodes (100): @tauri-apps/api, zustand, App(), AppStrip(), closeTabOrModal(), openSettings(), SIDEBAR_DEFAULT, stack() (+92 more)

### Community 11 - "DocCards.tsx"
Cohesion: 0.07
Nodes (64): CardExtra, DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit (+56 more)

### Community 12 - "ResultGrid.tsx"
Cohesion: 0.04
Nodes (82): react-dom, CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON (+74 more)

### Community 13 - "ConnectModal.tsx"
Cohesion: 0.12
Nodes (34): CONN_TABS, ConnectModal(), ConnectProps, ConnTab, ImpField, MISS_FIELDS, ConnTls(), FileField() (+26 more)

### Community 14 - "sql_variant.rs"
Cohesion: 0.07
Nodes (63): check_data_len(), check_prop_bytes(), decode(), decode_bigint(), decode_bigvarchar_wrong_prop_bytes_errors(), decode_binary(), decode_binary_wrong_prop_bytes_errors(), decode_bit() (+55 more)

### Community 15 - "connImport.ts"
Cohesion: 0.10
Nodes (34): PORTS, finish(), buildGroup(), Built, Got, isIp(), localish(), nameOf() (+26 more)

### Community 16 - "rustls_tls_stream.rs"
Cohesion: 0.07
Nodes (45): RootSource, Native, WebpkiRoots, TrustConfig, build_trust_store(), build_trust_store_accepts_multi_cert_ca_file(), build_trust_store_accumulates_multiple_extra_cas(), build_trust_store_augments_system_roots_with_custom_ca() (+37 more)

### Community 17 - "Sidebar.tsx"
Cohesion: 0.05
Nodes (77): DiagramPicker(), QueryChip(), icoC(), CollInfoModal(), hhmm(), InfoShell(), KeyInfoModal(), REDIS_PARTS (+69 more)

### Community 18 - "db/tests.rs"
Cohesion: 0.09
Nodes (36): cockroach_runs(), crdb(), first(), my_places(), pg_places(), sqlx_table_info(), table_catalog(), fetch_raw() (+28 more)

### Community 19 - "Req"
Cohesion: 0.05
Nodes (38): QOpen, .EXAMPLES, .EXAMPLES, bulk_bodies_are_one_object_per_line(), comment(), ES_EXAMPLES, Examples, Kind (+30 more)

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
Cohesion: 0.14
Nodes (19): Answer, bare(), ChErr, ChServer, code_of(), connect_err(), FORMAT, NATIVE_PORT (+11 more)

### Community 24 - "mongo.rs"
Cohesion: 0.10
Nodes (19): canonical(), client_options(), code_name(), coll_text(), CollInfo, err_text(), ESTIMATE_MAX, failed() (+11 more)

### Community 25 - "ColumnEditor.tsx"
Cohesion: 0.05
Nodes (71): ColumnEditor(), LABEL, plural(), ALTER, AlterDialect, alterDialect(), alterStatements(), alterText() (+63 more)

### Community 26 - "Context"
Cohesion: 0.07
Nodes (15): AnswerPreloginThenSilent, FailingIo, NullIo, SilentServer, TokenColMetaData, command_timeout_defaults_to_none_and_roundtrips(), Context, lossy_utf16_defaults_to_false_and_roundtrips() (+7 more)

### Community 27 - "tds/time.rs"
Cohesion: 0.07
Nodes (24): decode(), rejects_out_of_range_offset_field(), rejects_underlength_value_instead_of_panicking(), rejects_unrepresentable_offset_conversion_instead_of_panicking(), wire_bytes(), Date, date_accessor_and_new(), date_new_panics_on_overflow() (+16 more)

### Community 29 - "stream/query.rs"
Cohesion: 0.07
Nodes (35): page_notes_count_pages_from_one(), Column, Row, collect(), collect_propagates_errors(), collect_results(), columns(), leading_row_is_not_discarded() (+27 more)

### Community 30 - "redis.rs"
Cohesion: 0.07
Nodes (26): arg_text(), client(), connect(), db_of(), err_text(), KeyInfo, KeyPage, KeyRequest (+18 more)

### Community 31 - "numeric.rs"
Cohesion: 0.05
Nodes (33): DateTime2, datetime2_with_varlen_datetimen(), decode_udt_type_info(), decode_varlen_sized_precision_unsupported_errors(), encode_with_ti(), none_datetime2_with_varlen_datetimen(), none_numeric_with_varlen_money(), numeric_rescale_up_large_value_overflow_errors() (+25 more)

### Community 32 - "guard.rs"
Cohesion: 0.06
Nodes (38): apply(), BIG_LIMIT, CASSANDRA, classify_one(), classify_parsed(), classify_stmt(), classify_tokens(), CLICKHOUSE (+30 more)

### Community 33 - "pools.rs"
Cohesion: 0.08
Nodes (11): Affected, Cells, err_text(), beat_pool!, impl_affected!, impl_cells!, impl_raw!, RawExec (+3 more)

### Community 34 - "points.rs"
Cohesion: 0.08
Nodes (40): points_of(), shown(), titled(), wrote_line(), coll_path(), dim_of(), info_of(), Mode (+32 more)

### Community 35 - "keychain.rs"
Cohesion: 0.05
Nodes (54): approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner(), available(), disable_passphrase(), evaluate(), lock_protect() (+46 more)

### Community 37 - "error.rs"
Cohesion: 0.09
Nodes (4): code_and_is_deadlock(), Server, token_error(), TokenError

### Community 38 - "Connection<S>"
Cohesion: 0.07
Nodes (13): bulk_send_rejects_poisoned_connection(), bulk_write_clears_poison_on_success(), bulk_write_failure_leaves_connection_poisoned(), cancel_request_rejects_poisoned_connection(), Connection, connection_over(), Connection<S>, ensure_not_poisoned_ok_when_clean() (+5 more)

### Community 39 - "client.rs"
Cohesion: 0.09
Nodes (34): ColumnOrderHint, SortOrder, Ascending, Descending, SqlBulkCopyOptions, accepts_normal_column_identifiers(), accepts_normal_identifiers(), accepts_star_and_bracketed_statement_breakers() (+26 more)

### Community 40 - "codec.rs"
Cohesion: 0.15
Nodes (15): all_headers(), encode_accepts_max_length_save_name(), encode_rejects_over_long_save_name(), encodes_begin_request(), encodes_begin_request_with_name(), encodes_commit_request(), encodes_rollback_request(), encodes_save_request() (+7 more)

### Community 41 - "native_tls_stream.rs"
Cohesion: 0.10
Nodes (20): ClientCertificate, ClientCertSource, CertAndKey, Pkcs12, create_tls_stream(), create_tls_stream(), crt_extension_rejected_as_key(), identity() (+12 more)

### Community 42 - "with"
Cohesion: 0.05
Nodes (45): needs, runs-on, steps, strategy, outputs, runs-on, steps, GITHUB_TOKEN (+37 more)

### Community 43 - "row.rs"
Cohesion: 0.11
Nodes (36): builder_binary_round_trip(), builder_bool_round_trip(), builder_by_index_and_by_name_agree(), builder_column_metadata_preserved(), builder_datetime_variants_round_trip_raw_cells(), builder_duplicate_column_names_resolve_to_first_by_name(), builder_empty_column_name_and_raw_prefix_only_lookup(), builder_empty_row_has_no_cells_or_columns() (+28 more)

### Community 44 - "ReceivedToken"
Cohesion: 0.11
Nodes (22): ReceivedToken, AltRow, ColInfo, Done, DoneInProc, DoneProc, EnvChange, Error (+14 more)

### Community 45 - "exec"
Cohesion: 0.18
Nodes (21): aggregate(), Args, collect(), ddl(), exec(), exec_db(), ExecErr, Mongo (+13 more)

### Community 46 - "package.json"
Cohesion: 0.12
Nodes (21): devDependencies, @biomejs/biome@2.6.10, @tauri-apps/cli@^2.0.0, @types/react@^18.3.11, @types/react-dom@^18.3.1, typescript@^5.6.3, vite@^5.4.10, @vitejs/plugin-react@^4.3.2 (+13 more)

### Community 47 - "AboutModal.tsx"
Cohesion: 0.17
Nodes (19): DEV_BUILD, DevBuild, AboutModal(), BuildCard(), CheckSql(), InstallSql(), K(), Line() (+11 more)

### Community 48 - "config.rs"
Cohesion: 0.08
Nodes (47): client_cert_source_debug_formats_cert_and_key(), client_certificate_debug_redacts_pkcs12_password(), client_certificate_pkcs12_sets_bundle_source(), client_certificate_sets_cert_and_key_source(), command_timeout_defaults_to_thirty_seconds(), command_timeout_setter_roundtrips(), config_builder_covers_all_setters(), config_builder_defaults_command_timeout() (+39 more)

### Community 49 - "ado_net.rs"
Cohesion: 0.04
Nodes (9): AdoNetConfig, server_parsing_local(), server_parsing_local_no_tcp(), server_parsing_missing_key(), server_parsing_no_browser(), server_parsing_no_port(), server_parsing_no_tcp(), server_parsing_with_browser() (+1 more)

### Community 50 - "Pool"
Cohesion: 0.06
Nodes (58): build_info(), col(), ColRow, table_info(), add_uniques(), among(), diagram(), diagram() (+50 more)

### Community 51 - "jdbc.rs"
Cohesion: 0.05
Nodes (6): JdbcConfig, server_parsing_no_browser(), server_parsing_no_jdbc_no_browser(), server_parsing_with_browser(), server_parsing_with_browser_and_port(), ServerDefinition

### Community 52 - "net.rs"
Cohesion: 0.12
Nodes (11): answers(), host_names(), NoCheck, nodes_of(), Reach, reach_node(), REACH_WAIT, reachable() (+3 more)

### Community 53 - "stream/token.rs"
Cohesion: 0.15
Nodes (29): bounds_each_round_trip_not_total_enumeration(), command_timeout_fires_when_server_stalls_mid_stream(), conn_over(), deadline_resets_after_delivery_then_a_later_stall_trips(), done_token(), env_change_packet_size_above_32767_is_protocol_error(), env_change_packet_size_below_512_is_protocol_error(), env_change_packet_size_in_range_is_applied() (+21 more)

### Community 54 - "super"
Cohesion: 0.09
Nodes (22): apply_edits(), exec(), Applied, Done, Failed, Miss, TimedOut, apply() (+14 more)

### Community 55 - "pre_login.rs"
Cohesion: 0.09
Nodes (31): Result, ActivityId, decode_accepts_zero_length_threadid(), decode_reads_nonce_option(), decode_rejects_invalid_encryption_value(), decode_rejects_invalid_threadid_length(), decode_rejects_unsupported_token(), negotiated_encryption_off_and_strict() (+23 more)

### Community 56 - "mongo_shell.rs"
Cohesion: 0.09
Nodes (36): Call, command_kind(), date(), describe(), err(), errors_point_at_the_place(), guard_kinds(), int() (+28 more)

### Community 57 - "Resp"
Cohesion: 0.05
Nodes (14): buckets(), EOpen, C, Http<C>, request_text(), Resp, Call, Console (+6 more)

### Community 58 - "Config"
Cohesion: 0.06
Nodes (5): Config, ConfigBuilder, get_packet_size_reflects_the_set_value(), lossy_collation_decoding_defaults_to_false_and_roundtrips(), EncryptionLevel

### Community 59 - "redis_cli.rs"
Cohesion: 0.05
Nodes (40): capitalise(), ROpen, fault(), RedisSteps, .NOUN, run(), query(), classifies_for_the_guard() (+32 more)

### Community 60 - "tls.rs"
Cohesion: 0.13
Nodes (12): CapturingStream, MaybeTlsStream, Raw, MaybeTlsStream<S>, Tls, MockStream, non_prelogin_packet_type_is_rejected(), poll_header() (+4 more)

### Community 61 - "stream/command.rs"
Cohesion: 0.07
Nodes (20): command_result(), command_result_into_iter_yields_each_record_set(), command_result_scalar_accessors(), command_result_to_query_result_indexes_record_sets(), command_result_try_return_value_reads_named_out_param(), CommandResult, return_value(), command_stream() (+12 more)

### Community 62 - "src/types.ts"
Cohesion: 0.03
Nodes (136): KvTable(), IndexPane(), noQuery(), highlightJson(), QCollectionPane(), VecState, DoneView, KeyFolder (+128 more)

### Community 63 - "token_env_change.rs"
Cohesion: 0.10
Nodes (26): decode_begin_transaction_reads_descriptor(), decode_begin_transaction_wrong_length_errors(), decode_commit_rollback_defect_transaction(), decode_database_roundtrip(), decode_invalid_type_byte_errors(), decode_packet_size_parses_numbers(), decode_routing_reads_host_and_port(), decode_rtls_yields_change_mirror() (+18 more)

### Community 64 - "outcome.rs"
Cohesion: 0.15
Nodes (14): infos(), Note, NoteKind, Err, Info, Note, Print, ReadStats (+6 more)

### Community 65 - "search.rs"
Cohesion: 0.12
Nodes (23): cloud_url(), es_count(), es_index_info(), es_search(), es_search_request(), hits_table(), index_path(), query_of() (+15 more)

### Community 66 - "ColumnType"
Cohesion: 0.05
Nodes (37): column_new_and_accessors(), column_type_from_xml_and_udt_type_info(), ColumnType, BigBinary, BigChar, BigVarBin, BigVarChar, Bitn (+29 more)

### Community 67 - "Error"
Cohesion: 0.16
Nodes (12): Error, BulkInput, Conversion, Gssapi, Io, ParseInt, Protocol, Routing (+4 more)

### Community 68 - "tiberius/src/lib.rs"
Cohesion: 0.11
Nodes (16): components_are_combined_with_or_not_xor(), encode_driver_version(), get_driver_version(), get_driver_version_encodes_the_crate_version(), non_numeric_components_contribute_zero(), packs_each_component_into_its_own_byte(), shift_moves_components_left_not_right(), AltMetaDataColumn (+8 more)

### Community 69 - "money.rs"
Cohesion: 0.12
Nodes (32): decode(), decode_bytes(), decode_bytes_invalid_length_panics(), decode_bytes_scaled(), decode_invalid_length_errors(), decode_money_arm(), decode_smallmoney_arm(), encode() (+24 more)

### Community 70 - "console.rs"
Cohesion: 0.14
Nodes (15): APP, Binds, AtP, Dollar, Question, binds_trail_as_a_comment(), count(), emit() (+7 more)

### Community 71 - "connSpec.ts"
Cohesion: 0.07
Nodes (26): Block(), BlockProps, BLOCKS, MongoReads(), RedisKeys(), OptUnit(), ConnDraft, authority() (+18 more)

### Community 72 - "TypeInfo"
Cohesion: 0.10
Nodes (29): date_typeinfo_round_trips_without_scale_byte(), decode_accepts_precision_38_and_scale_below_precision(), decode_accepts_scale_equal_to_precision(), decode_intn_reads_one_byte_length(), decode_rejects_invalid_type_byte(), decode_rejects_out_of_range_precision_scale(), decode_rejects_scale_greater_than_precision(), decode_timen_reads_one_byte_scale() (+21 more)

### Community 73 - "Collation"
Cohesion: 0.16
Nodes (15): accessors_split_info_and_sort_id(), Collation, derives_eq_and_copy(), display_falls_back_to_none_on_unknown(), display_uses_encoding_name(), encoding_from_lcid_when_sort_id_zero(), encoding_from_sort_id_when_present(), encoding_unknown_lcid_errors() (+7 more)

### Community 74 - "Encode"
Cohesion: 0.15
Nodes (7): encode_writes_plp_header_and_backpatches_length(), xml_data_with_schema(), xml_data_without_schema(), xml_schema_accessors(), xml_schema_eq_and_clone(), XmlData, XmlSchema

### Community 75 - "db/cassandra.rs"
Cohesion: 0.11
Nodes (11): cl_name(), connect(), consistency_of(), CErr, KEPT_PAGES, local(), open_in(), profile() (+3 more)

### Community 76 - "check.yml"
Cohesion: 0.07
Nodes (32): runs-on, steps, strategy, concurrency, cancel-in-progress, group, defaults, run (+24 more)

### Community 77 - "to_sql.rs"
Cohesion: 0.10
Nodes (4): decode(), decode_null_when_length_zero(), decode_reorders_guid_byte_groups(), invalid_guid_length_is_protocol_error()

### Community 78 - "Engine"
Cohesion: 0.10
Nodes (37): andList(), ConnImportNote(), RunItem, draftTls(), addGroup(), dropUndefined(), dupeOf(), hostKey() (+29 more)

### Community 80 - "smol.rs"
Cohesion: 0.09
Nodes (11): get_port_from_sql_browser_reply(), connect_addr(), TcpStream, SqlBrowser, SSRP_CLIENT_UNICAST, SSRP_REPLY_BUF_LEN, SSRP_TIMEOUT_MS, connect_addr() (+3 more)

### Community 81 - "db/mssql.rs"
Cohesion: 0.03
Nodes (57): host_of(), ATTENTION_WAIT, CLIENTS, config(), connect_err(), dial(), io_err(), is_lost() (+49 more)

### Community 82 - "conns.rs"
Cohesion: 0.13
Nodes (33): clean_group(), conn(), ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection(), duplicate_connection(), find() (+25 more)

### Community 83 - "token_row.rs"
Cohesion: 0.11
Nodes (13): basic_container_operations(), decode_nbc_before_colmetadata_is_protocol_error(), decode_nbc_uses_bitmap_for_nulls(), decode_reads_columns_from_cached_meta(), encode_matching_columns_round_trip(), into_iter_yields_owned_values(), partial_row_can_be_rolled_back_on_encode_error(), row_before_colmetadata_is_protocol_error() (+5 more)

### Community 84 - "cassandra/tests.rs"
Cohesion: 0.15
Nodes (16): is_system(), applied_note(), Gathered, logged_batch_note(), page(), read_page(), run(), run_error() (+8 more)

### Community 85 - "AuthMethod"
Cohesion: 0.11
Nodes (12): aad_token_exposes_the_right_value(), AuthMethod, AADToken, Integrated, None, SqlServer, Windows, secret_from_string() (+4 more)

### Community 86 - "time/time.rs"
Cohesion: 0.11
Nodes (20): date_from_sql_and_back(), datetime_before_1900_decodes(), from_days(), from_days_handles_negative_offsets(), from_days_out_of_range_errors(), from_sec_fragments(), from_sec_fragments_converts(), from_secs() (+12 more)

### Community 87 - "settings.rs"
Cohesion: 0.19
Nodes (10): run(), set_dev_dock_icon(), config_dir(), config_path(), Enforced, load_settings(), read_file(), save_settings() (+2 more)

### Community 88 - "certs.rs"
Cohesion: 0.09
Nodes (36): ExtraCa, Bundle, File, bom_prefixed_pem_still_parses(), certs_from_bundle(), certs_from_bundle_garbage_pem_errors(), certs_from_bundle_sniffs_der(), certs_from_bundle_sniffs_pem_and_reads_all() (+28 more)

### Community 89 - "MetaDataColumn"
Cohesion: 0.14
Nodes (3): MetaDataColumn, BytesMutWithDataColumns, BytesMutWithDataColumns<'a>

### Community 90 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 91 - "Classified"
Cohesion: 0.06
Nodes (26): plan_page(), adds_limit(), as_written(), EngineErr<S>, .DID_NOT_RUN, error_of(), Failed, Connect (+18 more)

### Community 92 - "CHOpen"
Cohesion: 0.13
Nodes (8): CHOpen, .ENGINES, .PING, fresh_id(), Gathered, Opts, run_on(), version()

### Community 93 - "rules"
Cohesion: 0.07
Nodes (28): assist, enabled, noCommaOperator, noImportantStyles, useOptionalChain, useExhaustiveDependencies, useJsxKeyInIterable, files (+20 more)

### Community 94 - "TokenDone"
Cohesion: 0.10
Nodes (16): decode_final_done(), decode_reads_four_byte_rowcount_on_pre_2005_versions(), decode_single_row_display(), decode_tolerates_reserved_status_bits(), decode_with_count_and_rows(), DoneStatus, Attention, Count (+8 more)

### Community 95 - "duckdb/run.rs"
Cohesion: 0.11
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

### Community 99 - ".get_column_data"
Cohesion: 0.21
Nodes (4): get_column_data_missing_cell_errors(), QueryIdx, &str, usize

### Community 100 - "BaseMetaDataColumn"
Cohesion: 0.11
Nodes (14): BaseMetaDataColumn, ColumnFlag, CaseSensitive, Computed, Encrypted, FixedLenClrType, Hidden, Identity (+6 more)

### Community 101 - "db/duckdb.rs"
Cohesion: 0.08
Nodes (23): contents(), Db, DkOpen, file_of(), FILES, index_columns(), is_sqlite(), KEY_INDEX (+15 more)

### Community 102 - "Log"
Cohesion: 0.18
Nodes (8): Flag, Cancel, Err, Ping, Write, Log, stopped(), unpark()

### Community 103 - "paths.rs"
Cohesion: 0.13
Nodes (23): connect(), abs_var(), APP_DIR, base64(), config_root(), decode_base64(), env(), expand_tilde() (+15 more)

### Community 104 - "col"
Cohesion: 0.15
Nodes (24): vector_cell(), ShortReply, String, b(), c(), console_history_masks_passwords(), prints_like_redis_cli(), reads_the_database_number() (+16 more)

### Community 105 - "connUrl.ts"
Cohesion: 0.12
Nodes (33): read(), ADO_PORT, ADO_SERVER, AUTHORITY, dec(), defaultPort(), GEN_URL, HTTP_URL (+25 more)

### Community 106 - "Engine"
Cohesion: 0.08
Nodes (20): Engine, Cassandra, Clickhouse, Cockroach, Duckdb, Elasticsearch, Mariadb, Mongo (+12 more)

### Community 107 - "tauri.conf.json"
Cohesion: 0.07
Nodes (26): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+18 more)

### Community 108 - "TokenRow"
Cohesion: 0.11
Nodes (15): A, (A, B), (A, B, C), (A, B, C, D), (A, B, C, D, E), (A, B, C, D, E, F), (A, B, C, D, E, F, G), (A, B, C, D, E, F, G, H) (+7 more)

### Community 109 - "RunError"
Cohesion: 0.16
Nodes (10): retry(), Cause, Lost, NoConnect, Server, Recover, Fix, Reconnect (+2 more)

### Community 110 - "guard/mssql.rs"
Cohesion: 0.12
Nodes (17): calls_procedure(), classify(), go_batches(), kinds(), local(), local_target(), one_batch(), output_into() (+9 more)

### Community 111 - "src/query.rs"
Cohesion: 0.14
Nodes (7): Client, a_generated_list_matches_the_number_of_bound_parameters(), binding_an_empty_iterator_binds_nothing(), placeholders_have_no_trailing_separator(), Query, Query<'a>, .MAX_PARAMETERS

### Community 112 - "iterator_ext.rs"
Cohesion: 0.15
Nodes (4): file(), IteratorJoin, join_interleaves_separator_between_elements(), join_single_element_has_no_separator()

### Community 113 - "MOpen"
Cohesion: 0.15
Nodes (6): connect(), database_of(), MOpen, open_info(), server_of(), test()

### Community 114 - "token_error.rs"
Cohesion: 0.18
Nodes (15): accessors(), decode_consumes_exactly_length_and_does_not_desync(), decode_error_info_body(), decode_ignores_trailing_bytes_within_declared_length(), decode_reads_all_fields_with_four_byte_line_number(), decode_reads_full_four_byte_line_number_on_tds72_plus(), display_contains_all_fields(), ErrorInfoBody (+7 more)

### Community 115 - "pages.yml"
Cohesion: 0.08
Nodes (24): concurrency, cancel-in-progress, group, environment, runs-on, steps, name, url (+16 more)

### Community 116 - "[Unreleased]"
Cohesion: 0.10
Nodes (24): Added, Bundle identifier io.github.jimmyfish.ypacapy, Changed, CockroachDB engine, voidHTTP colour schemes, Comment toggle per console language, Console history bar, Console history row card (+16 more)

### Community 117 - "store.rs"
Cohesion: 0.23
Nodes (12): clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved(), load_workspace(), LocalStore (+4 more)

### Community 118 - "token_login_ack.rs"
Cohesion: 0.14
Nodes (10): FeatureLevel, ack_body(), decodes_valid_ack(), invalid_tds_version_errors(), negotiated_version_is_recorded_in_context(), put_b_varchar(), read_b_varchar(), TokenLoginAck (+2 more)

### Community 119 - "cassandra/catalog.rs"
Cohesion: 0.20
Nodes (10): columns_of(), CqlCol, open_info(), primary_key(), query_rows(), schema_objects(), schema_of(), shown() (+2 more)

### Community 120 - "Collected"
Cohesion: 0.14
Nodes (16): start(), Started, Collected, End, Cancelled, Done, Failed, entries() (+8 more)

### Community 121 - "guard/tests.rs"
Cohesion: 0.12
Nodes (17): big_limits_warn_above_100(), cockroach_statements(), duckdb_from_first_for_update_is_no_update(), duckdb_from_first_reads(), duckdb_from_first_writes_count(), kinds(), reads_never_ask(), strings_and_comments_do_not_count() (+9 more)

### Community 123 - "rest.rs"
Cohesion: 0.04
Nodes (45): cat_table(), shown(), suggested(), titled(), base_url(), EOpen, .ENGINES, .PING (+37 more)

### Community 124 - "Kind"
Cohesion: 0.08
Nodes (20): Kind, .ALL, Alter, ClusterSetting, CopyTo, Create, Delete, Drop (+12 more)

### Community 125 - "cassandra/values.rs"
Cohesion: 0.13
Nodes (17): big_numbers_keep_every_digit(), cass_conn(), collections_are_json(), errors_read_as_cqlsh_prints_them(), exec(), times_read_as_cqlsh_writes_them(), big_int(), cell() (+9 more)

### Community 126 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 127 - "token_fed_auth_info.rs"
Cohesion: 0.15
Nodes (15): decode_accepts_token_length_at_maximum(), decode_consumes_exactly_token_length(), decode_reads_length_prefix_and_parses_body(), decode_rejects_body_shorter_than_token_length(), decode_rejects_oversized_token_length(), FED_AUTH_INFO_ID_SPN, FED_AUTH_INFO_ID_STSURL, ignores_unknown_info_id() (+7 more)

### Community 128 - "GuardState"
Cohesion: 0.14
Nodes (13): Ctx, guard_ask(), Approval, Confirm, Passphrase, TouchId, Ask, ask_about() (+5 more)

### Community 129 - "ExecuteResult"
Cohesion: 0.24
Nodes (3): execute_result_into_iter_yields_each_count(), execute_result_rows_affected_preserves_order_and_values(), ExecuteResult

### Community 130 - "Picker.tsx"
Cohesion: 0.16
Nodes (17): ConnTile(), EngineIcon(), GLYPHS, ColorPicker(), EnginePicker(), familyOf(), Picker(), PickerOption (+9 more)

### Community 131 - "ado_parser.rs"
Cohesion: 0.15
Nodes (23): AdoNetString, ascii_control_bytes_are_not_treated_as_trim_whitespace(), basic_pairs(), brace_cannot_contain_close_brace(), braces_hold_structural_characters(), double_equals_in_key_is_a_literal_equals(), doubled_quote_embeds_the_quote(), duplicate_keys_last_wins() (+15 more)

### Community 132 - ".new"
Cohesion: 0.27
Nodes (7): debug_redacts_login_password(), encode_to_boxed_slice_returns_exact_len_that_round_trips(), encoded_len_matches_actual_output_length(), large_fed_auth_token_does_not_reallocate(), large_fields_do_not_reallocate_encode_buffer(), login_message_round_trip(), LoginMessage<'a>

### Community 133 - "src-tauri/src/lib.rs"
Cohesion: 0.15
Nodes (7): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), SETTINGS

### Community 135 - "rpc_request.rs"
Cohesion: 0.12
Nodes (23): Encode, encodes_max_length_param_name(), encodes_named_proc_header(), encodes_param_name_and_by_ref_flag(), named_and_by_id_differ_only_in_proc_slot(), rejects_over_long_param_name(), rejects_over_long_proc_name(), RpcOption (+15 more)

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
Cohesion: 0.09
Nodes (31): a_batch_is_one_statement_read_inside(), after_batch_head(), batched(), batches(), classify(), cql_statements_by_kind(), ends_batch(), LEAD (+23 more)

### Community 142 - "ConfigString"
Cohesion: 0.19
Nodes (4): config_builder_constructs_config(), config_direct_setters_populate_fields(), ConfigString, from_jdbc_string_parses_host_and_port()

### Community 143 - "bufmut"
Cohesion: 0.10
Nodes (20): BatchRequest, decode(), decode(), decode_boundary_len_uses_chunked_branch(), decode_oversized_chunk_is_rejected(), bigvarchar_bad_shift_jis(), bigvarchar_ignores_lossy_utf16_flag(), bigvarchar_lossy_keeps_bom_looking_bytes() (+12 more)

### Community 144 - "token_tab_name.rs"
Cohesion: 0.20
Nodes (9): decode_reads_length_prefixed_payload(), parse_empty_payload(), parse_multiple_tables(), parse_non_ascii_name_reads_both_bytes_of_each_unit(), parse_single_multipart_table(), parse_zero_length_part_at_buffer_end(), TableName, TokenTabName (+1 more)

### Community 145 - "redis/run.rs"
Cohesion: 0.15
Nodes (7): RedisType, Hash, List, Set, Stream, String, Zset

### Community 146 - "caps.ts"
Cohesion: 0.15
Nodes (14): ConnTestLine(), TestLine, useConnTest(), ENGINE_FULL_NAME, ENGINE_GROUPS, EngineCaps, ENGINES, MY_TYPES (+6 more)

### Community 147 - "login.rs"
Cohesion: 0.31
Nodes (10): debug_redacts_fed_auth_token(), encode_round_trips_integrated_security_bytes(), FED_AUTH_LIBRARYSECURITYTOKEN, fed_auth_token_encode_path_produces_correct_output(), fed_auth_without_nonce_round_trips(), integrated_security_setter_toggles_flag(), login_message_with_fed_auth_round_trip(), password_setter_stores_exposable_secret() (+2 more)

### Community 148 - "dependencies"
Cohesion: 0.13
Nodes (15): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+7 more)

### Community 149 - "Packet"
Cohesion: 0.24
Nodes (7): Decode, decode_splits_header_and_remaining_payload(), encode_patches_total_length_into_header(), extend_by_value_and_by_ref_append_to_payload(), into_parts_returns_header_and_payload(), is_last_reflects_end_of_message_status(), Packet

### Community 150 - "LoginMessage"
Cohesion: 0.12
Nodes (12): FedAuthExt, LoginMessage, LoginTypeFlag, ReadOnlyIntent, UseOLEDB, UseTSQL, OptionFlag3, BinaryXML (+4 more)

### Community 152 - "token_session_state.rs"
Cohesion: 0.19
Nodes (8): decode_accepts_minimum_and_larger_lengths(), decode_length_boundary_against_max_token_body(), parse_long_state_length(), parse_rejects_oversized_state_len(), parse_rejects_state_len_exceeding_remaining(), parse_two_state_values(), SessionStateValue, TokenSessionState

### Community 153 - "errors.rs"
Cohesion: 0.14
Nodes (9): CDb, .DID_NOT_RUN, code_of(), connect_err(), says(), EngineErr, Lost, Other (+1 more)

### Community 154 - "updater.ts"
Cohesion: 0.20
Nodes (12): Notes(), Notes(), checkForUpdate(), hasPendingUpdate(), installUpdate(), message(), NOTE_PREFIX, noteLines() (+4 more)

### Community 155 - "compilerOptions"
Cohesion: 0.13
Nodes (14): compilerOptions, isolatedModules, jsx, lib, moduleResolution, noEmit, noFallthroughCasesInSwitch, noUnusedLocals (+6 more)

### Community 156 - "TODO: Windows build (.msi / NSIS .exe)"
Cohesion: 0.13
Nodes (14): Already fine on Windows, CI (`.github/workflows/release.yml`), Code signing - owner decision, Home folder (`src-tauri/src/paths.rs`) - blocker, Keychain (`src-tauri/src/keychain.rs`), Path splitting in the frontend, Phase 1: the app must start, Phase 2: secrets and auth (+6 more)

### Community 157 - "ypacapy"
Cohesion: 0.13
Nodes (13): AGENTS.md, Implementation work: parallel agents, never one long agent, Previews and proposals: always through /hallmark, Project knowledge: read the graphify graph first, Styles: one CSS file per component, <img src="docs/assets/icons/code-xml.svg" width="24" height="24" align="top" alt="" /> Hack on it, <img src="docs/assets/icons/database.svg" width="24" height="24" align="top" alt="" /> Where's my data?, <img src="docs/assets/icons/download.svg" width="24" height="24" align="top" alt="" /> Install (+5 more)

### Community 158 - "decode.rs"
Cohesion: 0.24
Nodes (9): decode_complete_packet_returns_some(), decode_eof_errors_on_trailing_partial_bytes(), decode_eof_returns_some_for_complete_packet(), decode_incomplete_body_returns_none(), decode_minimal_packet_exactly_header_bytes(), decode_partial_header_returns_none(), decode_rejects_length_below_header(), full_packet_bytes() (+1 more)

### Community 159 - "What to test where"
Cohesion: 0.13
Nodes (14): Dummy data for live testing, Elasticsearch and OpenSearch, ER diagrams, Load it, MongoDB (`capy`), Qdrant, Redis, Result grid and editing (+6 more)

### Community 160 - "COpen"
Cohesion: 0.25
Nodes (3): COpen, PageKey, Pages

### Community 161 - "super"
Cohesion: 0.07
Nodes (19): Open, Reply, Begun, Begun<'a>, doc_rows(), Fault, Lost, NoAnswer (+11 more)

### Community 162 - "table_info"
Cohesion: 0.20
Nodes (7): key_exprs(), open_info(), Rows, schema_objects(), table_columns(), table_info(), unless_missing()

### Community 163 - ".build_rpc_params"
Cohesion: 0.09
Nodes (21): bind_table_uses_the_rows_db_type(), bind_table_with_dbtype_uses_the_explicit_db_type(), C, Command, Command<'a>, CommandParam, CommandParamData, Scalar (+13 more)

### Community 164 - "token_feature_ext_ack.rs"
Cohesion: 0.11
Nodes (15): FEA_EXT_FEDAUTH, FEA_EXT_TERMINATOR, decode_rejects_invalid_data_length(), decode_rejects_unsupported_feature(), decodes_fedauth_with_nonce(), decodes_fedauth_without_nonce(), empty_feature_list(), FeatureAck (+7 more)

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
Cohesion: 0.12
Nodes (19): FontList, list_fonts(), mono_names(), named_mono(), scan(), copies_out(), copy_kind(), duckdb_statements() (+11 more)

### Community 169 - "bulk_load.rs"
Cohesion: 0.14
Nodes (4): BulkLoadRequest<'a, S>, money_columns(), NullIo, send_rolls_back_partial_row_on_encode_error()

### Community 170 - "text.rs"
Cohesion: 0.27
Nodes (11): decode(), decode_ntext_lossy_replaces_lone_surrogate(), decode_ntext_lossy_still_rejects_odd_length(), decode_ntext_reads_utf16_payload(), decode_ntext_rejects_odd_byte_length(), decode_ntext_strict_rejects_lone_surrogate(), decode_null_when_ptr_len_zero(), decode_text_lossy_replaces_invalid_code_page_bytes() (+3 more)

### Community 171 - "[0.1.1] - 2026-11-20"
Cohesion: 0.18
Nodes (13): [0.1.1] - 2026-11-20, Added, Dropped connections reconnect, Per-connection warnings (100 rows, UPDATE without WHERE), Casual copy voice (Capy), Changed, ClickHouse engine, Connection heartbeat (+5 more)

### Community 172 - "clickhouse/tests.rs"
Cohesion: 0.26
Nodes (8): an_error_after_the_rows_of_a_format_of_ones_own(), ch(), ch_conn(), clickhouse_runs(), lines_become_columns_rows_and_progress(), one(), test(), trailing_exception()

### Community 173 - ".verify_server_cert"
Cohesion: 0.19
Nodes (3): default_verifier_rejects_untrusted_certificate(), NoCertVerifier, supported_verify_schemes_are_stable()

### Community 174 - "connDefaults.ts"
Cohesion: 0.38
Nodes (8): DEFAULT_ROW_LIMIT, DEFAULT_STATEMENT_TIMEOUT, newConnLevel(), pageLimit(), rowLimitOf(), DEFAULT_LEVEL, SecurityLevel, BOTH

### Community 175 - "Tiberius"
Cohesion: 0.18
Nodes (10): Encryption (TLS/SSL), Feature flags, Goals, Integrated Authentication (TrustedConnection) on \*nix, Non-goals, Redirects, Security, Supported protocols (+2 more)

### Community 176 - "migrate.rs"
Cohesion: 0.43
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 178 - "kept.rs"
Cohesion: 0.05
Nodes (14): Key, close(), Gate, Gates, GATES, Kept, kept(), Life (+6 more)

### Community 179 - "encode.rs"
Cohesion: 0.14
Nodes (16): ALL_HEADERS_LEN_TX, AllHeaderTy, QueryDescriptor, TraceActivity, TransactionDescriptor, encode_all_headers_tx(), encode_all_headers_tx_is_byte_exact(), encode_b_varchar() (+8 more)

### Community 180 - "run"
Cohesion: 0.17
Nodes (11): docs_set(), FindRequest, mongo_find(), Got, Cancelled, Done, Failed, NoConn (+3 more)

### Community 183 - ".from_ado_string"
Cohesion: 0.29
Nodes (6): ado_integrated_security_sspi_with_credentials_uses_windows_ntlm(), ado_integrated_security_sspi_with_partial_credentials_uses_windows(), from_ado_string_populates_optional_fields(), from_ado_string_trust_cert_and_ca_conflict_errors(), from_ado_string_trust_cert_ca_populates_extra_cas(), from_ado_string_trust_cert_populates_bypass()

### Community 185 - "duckdb/tests.rs"
Cohesion: 0.40
Nodes (5): another_program_holds_it(), dk_conn(), duckdb_edits_and_diagram(), duckdb_runs(), Scratch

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
Cohesion: 0.06
Nodes (63): useLowerLevel(), CASS_CONSISTENCY, ConsistencyItem(), QueryLimits(), SecuritySection(), SetItem(), TriSelect(), UNLOCK_WINDOWS (+55 more)

### Community 191 - "OptionFlag1"
Cohesion: 0.22
Nodes (9): OptionFlag1, BcpDumploadOff, BigEndian, CharsetEBDDIC, FloatND5000, FloatVax, InitDbFatal, LangChangeWarn (+1 more)

### Community 192 - "arc"
Cohesion: 0.22
Nodes (7): a_file_without_extension_keeps_its_name(), concurrent_writes_never_mix(), no_temp_file_left_behind(), overwrite_replaces(), Scratch, write_then_read(), write_atomic()

### Community 193 - "token_info.rs"
Cohesion: 0.44
Nodes (5): decode_reads_full_four_byte_line_number_on_tds72_plus(), decodes_all_fields(), put_b_varchar(), put_us_varchar(), TokenInfo

### Community 195 - "crdb.rs"
Cohesion: 0.12
Nodes (5): cancel_takes_only_a_session_id(), RETRY, SESSION_ID, TABLES, cancel_sql()

### Community 196 - "Who"
Cohesion: 0.29
Nodes (4): Ctx, Who, App, You

### Community 198 - "Changelog"
Cohesion: 0.33
Nodes (5): Changelog, CI on push and pull request, Keep a Changelog format, Release pipeline (GitHub Actions), Semantic Versioning

### Community 199 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 200 - "Conn"
Cohesion: 0.10
Nodes (18): Conn, ConnFile, LegacyGuard, Confirm, Run, Verify, SearchAuth, Basic (+10 more)

### Community 201 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 202 - "SqlBulkCopyOption"
Cohesion: 0.33
Nodes (6): SqlBulkCopyOption, CheckConstraints, FireTriggers, KeepIdentity, KeepNulls, TableLock

### Community 203 - "OptionFlag2"
Cohesion: 0.22
Nodes (9): OptionFlag2, CacheConnect, InitLangFatal, IntegratedSecurity, OdbcDriver, TransBoundary, UserTypeRemUser, UserTypeServer (+1 more)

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

### Community 212 - "classify"
Cohesion: 0.46
Nodes (7): classify(), guard_of(), is_query(), split(), split_plain(), console_history_splits_statements(), writes()

### Community 214 - "UpdateChip"
Cohesion: 0.43
Nodes (3): UpdateChip(), UpdateState, Updates

### Community 219 - "Consistency"
Cohesion: 0.33
Nodes (6): Consistency, All, LocalOne, LocalQuorum, One, Quorum

### Community 221 - "Step"
Cohesion: 0.33
Nodes (4): Step, Cancelled, Done, Failed

### Community 226 - "codec/token.rs"
Cohesion: 0.15
Nodes (13): MAX_TOKEN_BODY, consumes_exactly_declared_length(), decodes_column_indexes(), decodes_empty(), rejects_length_longer_than_content(), rejects_odd_length(), TokenOrder, build() (+5 more)

### Community 228 - "nothing_is_sent_without_an_app"
Cohesion: 0.27
Nodes (8): a_dropped_call_waits_for_stopped(), again(), in_flight(), log(), nothing_is_sent_without_an_app(), on(), scope(), sent()

### Community 229 - "ping"
Cohesion: 0.42
Nodes (3): ok(), ping(), ping_answers()

### Community 233 - "elastic/tree.rs"
Cohesion: 0.48
Nodes (5): es_tree(), EsAlias, EsIndex, EsStream, EsTree

### Community 236 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, lint, tauri, typecheck

### Community 240 - "mongo/tests.rs"
Cohesion: 0.70
Nodes (3): conn(), console_against_a_server(), run()

## Knowledge Gaps
- **332 isolated node(s):** `Postgres`, `Mysql`, `Mariadb`, `Sqlite`, `Mongo` (+327 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1993 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **100 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `DbState` connect `db.rs` to `GuardState`, `DbState`, `db/tests.rs`, `mongo.rs`, `redis.rs`, `COpen`, `super`, `table_info`, `pools.rs`, `points.rs`, `Pool`, `kept.rs`, `run`, `super`, `Resp`, `redis_cli.rs`, `search.rs`, `db/mssql.rs`, `CHOpen`, `db/duckdb.rs`, `elastic/tree.rs`, `mongo/tests.rs`, `MOpen`, `cassandra/catalog.rs`, `rest.rs`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Are the 128 inferred relationships involving `DbState` (e.g. with `open_info()` and `schema_objects()`) actually correct?**
  _`DbState` has 128 INFERRED edges - model-reasoned connections that need verification._
- **What connects `Postgres`, `Mysql`, `Mariadb` to the rest of the system?**
  _332 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `src/types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05763239875389408 - nodes in this community are weakly interconnected._
- **Why does `Config` connect `Config` to `tiberius/src/lib.rs`, `db/duckdb.rs`, `connection.rs`, `client.rs`, `Connection<S>`, `native_tls_stream.rs`, `ConfigString`, `src/query.rs`, `config.rs`, `db/mssql.rs`, `rustls_tls_stream.rs`, `smol.rs`, `AuthMethod`, `.from_ado_string`, `TlsStream<S>`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Should `QueryResults.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.06522911051212937 - nodes in this community are weakly interconnected._
- **Why does `ReceivedToken` connect `ReceivedToken` to `token_info.rs`, `codec/token.rs`, `tiberius/src/lib.rs`, `error.rs`, `token_feature_ext_ack.rs`, `client.rs`, `token_col_info.rs`, `TokenRow`, `token_tab_name.rs`, `stream/command.rs`, `stream/token.rs`, `token_login_ack.rs`, `token_session_state.rs`, `Context`, `token_fed_auth_info.rs`, `stream/query.rs`, `TokenDone`, `token_env_change.rs`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._