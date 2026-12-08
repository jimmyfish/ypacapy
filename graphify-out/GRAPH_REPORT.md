# Graph Report - ypacapy  (2026-12-08)

## Corpus Check
- 356 files · ~994,279 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 59 file(s) not represented in the graph (top: .css 53, (none) 4, .lock 1)

## Summary
- 7385 nodes · 18980 edges · 225 communities (196 shown, 29 thin omitted)
- Extraction: 93% EXTRACTED · 7% INFERRED · 0% AMBIGUOUS · INFERRED: 1266 edges (avg confidence: 0.74)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f009a0e1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- src/types.ts
- QueryResults.tsx
- DbState
- column_data.rs
- DbState
- Ask.tsx
- connection.rs
- bufmut
- ColumnData
- DiagramPane.tsx
- App.tsx
- DocCards.tsx
- CodeEditor.tsx
- SqlReadBytes
- sql_variant.rs
- connImport.ts
- rustls_tls_stream.rs
- Sidebar.tsx
- col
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
- login.rs
- points.rs
- keychain.rs
- cow
- src/auth.rs
- from_sql.rs
- client.rs
- codec.rs
- native_tls_stream.rs
- with
- row.rs
- ReceivedToken
- Open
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
- engines.ts
- token_env_change.rs
- RunError
- search.rs
- ColumnType
- Error
- PageErr
- money.rs
- rest.rs
- Numeric
- TypeInfo
- Collation
- Encode
- db/cassandra.rs
- check.yml
- to_sql.rs
- Engine
- RedisType
- src/query.rs
- super
- conns.rs
- token_row.rs
- cassandra/tests.rs
- AuthMethod
- time/time.rs
- settings.rs
- certs.rs
- connImport.ts
- build-window.mjs
- Classified
- db/tests.rs
- rules
- TokenDone
- duckdb/run.rs
- steps
- chrono.rs
- dialect.rs
- Row
- BaseMetaDataColumn
- db/duckdb.rs
- count
- token_feature_ext_ack.rs
- AdoNetConfig
- parseUrl
- Engine
- tauri.conf.json
- TokenRow
- QOpen
- guard/mssql.rs
- bulk_load.rs
- IntoSqlReadBytes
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
- result.rs
- themes.ts
- ado_parser.rs
- codec/token.rs
- src-tauri/src/lib.rs
- TokenSspi
- rpc_request.rs
- BytesMutWithTypeInfo<'a>
- token_col_info.rs
- type_info_tvp.rs
- duckdb/values.rs
- [0.1.0] - 2026-11-19
- guard/cassandra.rs
- decode_wire
- redis/run.rs
- token_tab_name.rs
- codec.rs
- datetimen.rs
- ExecuteResult
- Home.tsx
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
- token_return_value.rs
- super
- RpcProcId
- src/command.rs
- encode.rs
- serialize
- Phase 1: usable build
- [0.0.1] - 2026-11-18
- guard/duckdb.rs
- OptionFlag2
- text.rs
- [0.1.1] - 2026-11-20
- run
- Client
- token_order.rs
- Tiberius
- qdrant/tree.rs
- run
- kept.rs
- PageKey
- migrate.rs
- history.rs
- C
- tiberius/src/lib.rs
- datetimeoffsetn.rs
- toConn
- [0.1.2] - 2026-11-25
- [0.1.3] - 2026-11-26
- [0.1.4] - 2026-11-30
- SettingsModal.tsx
- SslMode
- arc
- token_info.rs
- LegacyGuard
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
- RpcStatus
- YPACAPY-PATCH.md
- pools/run.rs
- elastic/tree.rs
- scripts
- ConsoleLog
- Settled<DB>
- db/mssql.rs

## God Nodes (most connected - your core abstractions)
1. `DbState` - 150 edges
2. `ColumnData` - 148 edges
3. `useStore` - 89 edges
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
- 1-file cycle: `src-tauri/vendor/tiberius/src/lib.rs -> src-tauri/vendor/tiberius/src/lib.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client.rs -> src-tauri/vendor/tiberius/src/client.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 1-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/auth.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/to_sql.rs -> src-tauri/vendor/tiberius/src/to_sql.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/command.rs -> src-tauri/vendor/tiberius/src/command.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/sql_read_bytes.rs -> src-tauri/vendor/tiberius/src/sql_read_bytes.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs -> src-tauri/vendor/tiberius/src/tds/codec/token/token_env_change.rs`
- 1-file cycle: `src-tauri/src/keychain.rs -> src-tauri/src/keychain.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/error.rs -> src-tauri/vendor/tiberius/src/error.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/tds/numeric.rs -> src-tauri/vendor/tiberius/src/tds/numeric.rs`
- 1-file cycle: `src-tauri/vendor/tiberius/src/client/auth.rs -> src-tauri/vendor/tiberius/src/client/auth.rs`
- 1-file cycle: `src-tauri/src/paths.rs -> src-tauri/src/paths.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/tokens.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/guard.rs -> src-tauri/src/guard/mssql.rs -> src-tauri/src/guard.rs`
- 2-file cycle: `src-tauri/src/auth.rs -> src-tauri/src/guard.rs -> src-tauri/src/auth.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/connection.rs -> src-tauri/vendor/tiberius/src/tds/stream/token.rs -> src-tauri/vendor/tiberius/src/client/connection.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/result.rs -> src-tauri/vendor/tiberius/src/tds/stream/command.rs -> src-tauri/vendor/tiberius/src/result.rs`
- 2-file cycle: `src-tauri/vendor/tiberius/src/client/config.rs -> src-tauri/vendor/tiberius/src/client/config/ado_net.rs -> src-tauri/vendor/tiberius/src/client/config.rs`

## Hyperedges (group relationships)
- **Engines added in 0.1.5 (Unreleased)** — changelog_duckdb_engine, changelog_mariadb_engine, changelog_cassandra_engine, changelog_clickhouse_engine, changelog_cockroachdb_engine, changelog_qdrant_engine, changelog_sql_server_engine, changelog_elasticsearch_opensearch_engine [EXTRACTED 1.00]
- **ER diagram feature** — changelog_er_diagrams, changelog_saved_diagram_layouts, changelog_diagram_export, changelog_opengrip [EXTRACTED 1.00]
- **Write guard across engines and editors** — changelog_write_guard, changelog_mongo_write_guard, changelog_redis_write_guard, changelog_column_editor, changelog_mongo_document_edit, changelog_redis_key_editing [EXTRACTED 1.00]

## Communities (225 total, 29 thin omitted)

### Community 0 - "src/types.ts"
Cohesion: 0.03
Nodes (162): DoneView, api, EsSearchReq, QdPointsReq, DEFAULT_ROW_LIMIT, DEFAULT_STATEMENT_TIMEOUT, newConnLevel(), pageLimit() (+154 more)

### Community 1 - "QueryResults.tsx"
Cohesion: 0.04
Nodes (113): lucide-react, react, CollectionPane(), Box(), docViews(), FieldPath(), FindBar(), KvTable() (+105 more)

### Community 2 - "DbState"
Cohesion: 0.05
Nodes (21): run(), ALL, Cassandra, Clickhouse, Driver, Duckdb, ELASTIC, Mongo (+13 more)

### Community 3 - "column_data.rs"
Cohesion: 0.04
Nodes (97): bigchar_too_long_errors(), binary_too_long_errors(), binary_with_varlen_bigbinary(), binary_with_varlen_bigvarbin(), bit_with_fixedlen_bit(), bit_with_varlen_bit(), column_data_from_sql_clones_by_reference(), column_data_into_sql_passes_through() (+89 more)

### Community 4 - "DbState"
Cohesion: 0.03
Nodes (51): scope(), Who, App, You, Beat, BEAT_WAIT, cancel_query(), close_connection() (+43 more)

### Community 5 - "Ask.tsx"
Cohesion: 0.05
Nodes (40): Actions(), Alt(), ConfirmAsk(), Effects(), FinalLine(), GuardAsk(), Ico(), ICONS (+32 more)

### Community 6 - "connection.rs"
Cohesion: 0.04
Nodes (31): bulk_send_rejects_poisoned_connection(), bulk_write_clears_poison_on_success(), bulk_write_failure_leaves_connection_poisoned(), cancel_request_rejects_poisoned_connection(), check_tls_backend_available(), command_timeout_does_not_bound_the_connect_handshake(), connect_honors_handshake_timeout_without_tls(), connect_times_out_when_server_stalls_after_tcp() (+23 more)

### Community 7 - "bufmut"
Cohesion: 0.08
Nodes (29): decode(), decode_invalid_length_errors(), decode_nonzero_byte_is_true(), decode_zero_byte_is_false(), decode(), decode_date_round_trip(), decode_null_when_length_zero(), invalid_daten_length_is_protocol_error() (+21 more)

### Community 8 - "ColumnData"
Cohesion: 0.04
Nodes (31): &'a str, &'a [u8], &'a XmlData, FromSql, column_data_from_sql_owned_passes_through(), ColumnData, ColumnData<'a>, Date (+23 more)

### Community 9 - "DiagramPane.tsx"
Cohesion: 0.07
Nodes (46): Box, clampZoom(), DETAILS, DiagramPane(), markAt(), TYPE_ICON, View, anchorY() (+38 more)

### Community 10 - "App.tsx"
Cohesion: 0.05
Nodes (71): zustand@^4.5.5, @tauri-apps/api, zustand, App(), AppStrip(), closeTabOrModal(), ConnWork(), openSettings() (+63 more)

### Community 11 - "DocCards.tsx"
Cohesion: 0.05
Nodes (86): CardExtra, DocCards(), card(), example(), line(), removeUndo(), send(), DocEdit (+78 more)

### Community 12 - "CodeEditor.tsx"
Cohesion: 0.07
Nodes (52): CodeEditor, Completer, ItemIcon(), Marked(), Props, QUOTES, TYPE_ICON, highlightPlain() (+44 more)

### Community 14 - "sql_variant.rs"
Cohesion: 0.08
Nodes (60): check_data_len(), check_prop_bytes(), decode(), decode_bigint(), decode_bigvarchar_wrong_prop_bytes_errors(), decode_binary(), decode_binary_wrong_prop_bytes_errors(), decode_bit() (+52 more)

### Community 15 - "connImport.ts"
Cohesion: 0.11
Nodes (32): MissingField, buildGroup(), Built, Got, isIp(), localish(), nameOf(), prefixWhy() (+24 more)

### Community 16 - "rustls_tls_stream.rs"
Cohesion: 0.06
Nodes (50): ClientCertificate, RootSource, Native, WebpkiRoots, TrustConfig, build_trust_store(), build_trust_store_accepts_multi_cert_ca_file(), build_trust_store_accumulates_multiple_extra_cas() (+42 more)

### Community 17 - "Sidebar.tsx"
Cohesion: 0.04
Nodes (85): @tauri-apps/plugin-dialog, blobBase64(), CODE, CodeDialog(), DiagramPicker(), ImageDialog(), palette(), Dialog() (+77 more)

### Community 18 - "col"
Cohesion: 0.09
Nodes (28): build_info(), check_schema(), ColRow, table_info(), links(), grouped(), is_pk(), schema_objects() (+20 more)

### Community 19 - "Req"
Cohesion: 0.05
Nodes (40): EOpen, .EXAMPLES, wrote_line(), .EXAMPLES, Reply, bulk_bodies_are_one_object_per_line(), comment(), ES_EXAMPLES (+32 more)

### Community 20 - "token_col_metadata.rs"
Cohesion: 0.06
Nodes (35): column(), decode_all_ones_column_count_yields_empty(), display_escapes_closing_bracket_in_column_name(), display_formats_fixed_len_money_and_datetime_types(), display_formats_more_types(), display_formats_tds73_date_time_types(), display_formats_udt_and_decimaln(), display_formats_various_types() (+27 more)

### Community 21 - "sql_read_bytes.rs"
Cohesion: 0.05
Nodes (22): bulk_read_appends_to_existing_buffer(), bulk_read_matches_source_across_packet_boundaries(), bulk_read_over_large_len_reserves_at_most_one_window(), bulk_read_truncated_value_is_unexpected_eof(), bulk_read_windows_when_len_exceeds_cap(), bulk_read_zero_len_is_noop(), BytesMut, BytesMutReader (+14 more)

### Community 22 - "header.rs"
Cohesion: 0.07
Nodes (37): assert_same(), attention_packet_encodes_with_length_of_header(), attention_packet_header_encodes_to_eight_bytes(), attention_packet_header_fields(), batch_constructor(), batch_header_type_and_status(), bulk_load_constructor(), bulk_load_header_type_and_status() (+29 more)

### Community 23 - "db/clickhouse.rs"
Cohesion: 0.06
Nodes (43): emit(), Answer, bare(), ChErr, CHOpen, .ENGINES, .PING, ChServer (+35 more)

### Community 24 - "mongo.rs"
Cohesion: 0.06
Nodes (31): log(), canonical(), client_options(), code_name(), coll_text(), collections(), CollInfo, connect() (+23 more)

### Community 25 - "ColumnEditor.tsx"
Cohesion: 0.06
Nodes (68): ColumnEditor(), LABEL, plural(), ALTER, AlterDialect, alterDialect(), alterStatements(), alterText() (+60 more)

### Community 26 - "Context"
Cohesion: 0.07
Nodes (15): AnswerPreloginThenSilent, FailingIo, NullIo, SilentServer, TokenColMetaData, command_timeout_defaults_to_none_and_roundtrips(), Context, lossy_utf16_defaults_to_false_and_roundtrips() (+7 more)

### Community 27 - "tds/time.rs"
Cohesion: 0.08
Nodes (22): datetime2_to_datetime(), datetime2_to_datetime_conversion(), Encode, Date, date_accessor_and_new(), date_new_panics_on_overflow(), date_round_trip(), DateTime (+14 more)

### Community 28 - "State"
Cohesion: 0.03
Nodes (4): Edits, State, Approval, Saved

### Community 29 - "stream/query.rs"
Cohesion: 0.10
Nodes (31): collect(), collect_propagates_errors(), collect_results(), columns(), leading_row_is_not_discarded(), meta(), metadata_without_rows_yields_one_empty_result_set(), multiple_empty_result_sets_are_preserved() (+23 more)

### Community 30 - "redis.rs"
Cohesion: 0.08
Nodes (21): sent(), client(), connect(), db_of(), err_text(), KeyInfo, KeyPage, KeyRequest (+13 more)

### Community 31 - "numeric.rs"
Cohesion: 0.08
Nodes (16): calculates_precision_correctly(), decode_accepts_magnitude_at_i128_max_but_rejects_beyond(), decode_d128_keeps_high_and_low_words(), decode_rejects_invalid_sign_and_length(), decode_rejects_len17_magnitude_over_i128_max(), decode_zero_length_is_none(), display_and_debug(), encode_byte_layout_matches_length_bucket() (+8 more)

### Community 32 - "guard.rs"
Cohesion: 0.06
Nodes (46): apply(), BIG_LIMIT, classify(), classify_one(), classify_parsed(), classify_stmt(), classify_tokens(), COCKROACH (+38 more)

### Community 33 - "login.rs"
Cohesion: 0.08
Nodes (22): FED_AUTH_LIBRARYSECURITYTOKEN, FedAuthExt, LoginMessage, LoginTypeFlag, ReadOnlyIntent, UseOLEDB, UseTSQL, OptionFlag1 (+14 more)

### Community 34 - "points.rs"
Cohesion: 0.10
Nodes (37): points_of(), shown(), titled(), coll_path(), dim_of(), info_of(), Mode, Browse (+29 more)

### Community 35 - "keychain.rs"
Cohesion: 0.07
Nodes (34): attrs(), check_passphrase(), clear_passphrase(), connect(), delete(), derive(), err(), failed() (+26 more)

### Community 36 - "cow"
Cohesion: 0.13
Nodes (16): decode(), decode(), decode_boundary_len_uses_chunked_branch(), decode_oversized_chunk_is_rejected(), bigvarchar_bad_shift_jis(), bigvarchar_ignores_lossy_utf16_flag(), bigvarchar_lossy_keeps_bom_looking_bytes(), bigvarchar_lossy_replaces_invalid_code_page_bytes() (+8 more)

### Community 37 - "src/auth.rs"
Cohesion: 0.18
Nodes (20): approve_default_lowering(), approve_lowering(), authenticate(), authenticate_owner(), available(), disable_passphrase(), evaluate(), lock_protect() (+12 more)

### Community 38 - "from_sql.rs"
Cohesion: 0.10
Nodes (10): binary_owned_and_borrowed_slice(), binary_wrong_variant_errors(), FromSqlOwned, String, string_owned_and_borrowed_str(), string_wrong_variant_errors(), Vec<u8>, xml_data_owned_and_borrowed() (+2 more)

### Community 39 - "client.rs"
Cohesion: 0.11
Nodes (29): accepts_normal_column_identifiers(), accepts_normal_identifiers(), accepts_star_and_bracketed_statement_breakers(), base_with_flags(), build_insert_bulk_sql(), build_sql_all_flags(), build_sql_combined_flags_join_in_fixed_order(), build_sql_each_flag_emits_expected_keyword() (+21 more)

### Community 40 - "codec.rs"
Cohesion: 0.15
Nodes (15): all_headers(), encode_accepts_max_length_save_name(), encode_rejects_over_long_save_name(), encodes_begin_request(), encodes_begin_request_with_name(), encodes_commit_request(), encodes_rollback_request(), encodes_save_request() (+7 more)

### Community 41 - "native_tls_stream.rs"
Cohesion: 0.07
Nodes (25): ClientCertSource, CertAndKey, Pkcs12, create_tls_stream(), create_tls_stream(), crt_extension_rejected_as_key(), empty_ca_file_is_hard_error_naming_source(), identity() (+17 more)

### Community 42 - "with"
Cohesion: 0.05
Nodes (45): needs, runs-on, steps, strategy, outputs, runs-on, steps, GITHUB_TOKEN (+37 more)

### Community 43 - "row.rs"
Cohesion: 0.14
Nodes (31): builder_binary_round_trip(), builder_bool_round_trip(), builder_by_index_and_by_name_agree(), builder_column_metadata_preserved(), builder_datetime_variants_round_trip_raw_cells(), builder_duplicate_column_names_resolve_to_first_by_name(), builder_empty_column_name_and_raw_prefix_only_lookup(), builder_empty_row_has_no_cells_or_columns() (+23 more)

### Community 44 - "ReceivedToken"
Cohesion: 0.11
Nodes (22): ReceivedToken, AltRow, ColInfo, Done, DoneInProc, DoneProc, EnvChange, Error (+14 more)

### Community 45 - "Open"
Cohesion: 0.05
Nodes (18): host_of(), outside(), pool_db(), Affected, Cells, connect(), err_text(), is_lost() (+10 more)

### Community 46 - "package.json"
Cohesion: 0.12
Nodes (17): devDependencies, @biomejs/biome@2.6.10, @tauri-apps/cli@^2.0.0, @types/react@^18.3.11, @types/react-dom@^18.3.1, typescript@^5.6.3, vite@^5.4.10, @vitejs/plugin-react@^4.3.2 (+9 more)

### Community 47 - "AboutModal.tsx"
Cohesion: 0.09
Nodes (37): @tauri-apps/plugin-process@^2, @tauri-apps/plugin-updater@^2, @tauri-apps/plugin-process, @tauri-apps/plugin-updater, DEV_BUILD, DevBuild, AboutModal(), BuildCard() (+29 more)

### Community 48 - "config.rs"
Cohesion: 0.05
Nodes (60): ado_integrated_security_sspi_with_credentials_uses_windows_ntlm(), ado_integrated_security_sspi_with_partial_credentials_uses_windows(), client_cert_source_debug_formats_cert_and_key(), client_certificate_debug_redacts_pkcs12_password(), client_certificate_pkcs12_sets_bundle_source(), client_certificate_sets_cert_and_key_source(), command_timeout_defaults_to_thirty_seconds(), command_timeout_setter_roundtrips() (+52 more)

### Community 49 - "ado_net.rs"
Cohesion: 0.04
Nodes (8): server_parsing_local(), server_parsing_local_no_tcp(), server_parsing_missing_key(), server_parsing_no_browser(), server_parsing_no_port(), server_parsing_no_tcp(), server_parsing_with_browser(), server_parsing_with_browser_and_port()

### Community 50 - "Pool"
Cohesion: 0.12
Nodes (34): add_uniques(), among(), diagram(), diagram(), ErdColumn, ErdKey, ErdTable, keys_of() (+26 more)

### Community 51 - "jdbc.rs"
Cohesion: 0.05
Nodes (6): JdbcConfig, server_parsing_no_browser(), server_parsing_no_jdbc_no_browser(), server_parsing_with_browser(), server_parsing_with_browser_and_port(), ServerDefinition

### Community 52 - "net.rs"
Cohesion: 0.05
Nodes (37): answers(), host_names(), NoCheck, nodes_of(), Reach, reach_node(), REACH_WAIT, reachable() (+29 more)

### Community 53 - "stream/token.rs"
Cohesion: 0.15
Nodes (29): bounds_each_round_trip_not_total_enumeration(), command_timeout_fires_when_server_stalls_mid_stream(), conn_over(), deadline_resets_after_delivery_then_a_later_stall_trips(), done_token(), env_change_packet_size_above_32767_is_protocol_error(), env_change_packet_size_below_512_is_protocol_error(), env_change_packet_size_in_range_is_applied() (+21 more)

### Community 54 - "super"
Cohesion: 0.09
Nodes (23): apply_edits(), exec(), Applied, Done, Failed, Miss, TimedOut, apply() (+15 more)

### Community 55 - "pre_login.rs"
Cohesion: 0.10
Nodes (29): ActivityId, decode_accepts_zero_length_threadid(), decode_reads_nonce_option(), decode_rejects_invalid_encryption_value(), decode_rejects_invalid_threadid_length(), decode_rejects_unsupported_token(), negotiated_encryption_off_and_strict(), negotiated_encryption_rejects_declined_level() (+21 more)

### Community 56 - "mongo_shell.rs"
Cohesion: 0.05
Nodes (61): aggregate(), Args, collect(), ddl(), exec(), exec_db(), ExecErr, Mongo (+53 more)

### Community 57 - "Resp"
Cohesion: 0.10
Nodes (6): Http<C>, request_text(), Resp, Console, Said, send()

### Community 58 - "Config"
Cohesion: 0.04
Nodes (12): Config, get_port_from_sql_browser_reply(), connect_addr(), TcpStream, SqlBrowser, SSRP_CLIENT_UNICAST, SSRP_REPLY_BUF_LEN, SSRP_TIMEOUT_MS (+4 more)

### Community 59 - "redis_cli.rs"
Cohesion: 0.08
Nodes (33): classifies_for_the_guard(), Cmd, EXPIRE, FLUSH, HASHES, is_final(), KEYS_W, Kind (+25 more)

### Community 60 - "tls.rs"
Cohesion: 0.12
Nodes (12): CapturingStream, MaybeTlsStream, Raw, MaybeTlsStream<S>, Tls, MockStream, non_prelogin_packet_type_is_rejected(), poll_header() (+4 more)

### Community 61 - "stream/command.rs"
Cohesion: 0.09
Nodes (14): Column, command_stream(), CommandItem, Metadata, ReturnStatus, ReturnValue, Row, RowsAffected (+6 more)

### Community 62 - "engines.ts"
Cohesion: 0.07
Nodes (47): QCollectionPane(), VecState, MONGO_DOCS, DocTabSpec, ES_TAB, MONGO_TAB, OptBox, QD_TAB (+39 more)

### Community 63 - "token_env_change.rs"
Cohesion: 0.10
Nodes (26): decode_begin_transaction_reads_descriptor(), decode_begin_transaction_wrong_length_errors(), decode_commit_rollback_defect_transaction(), decode_database_roundtrip(), decode_invalid_type_byte_errors(), decode_packet_size_parses_numbers(), decode_routing_reads_host_and_port(), decode_rtls_yields_change_mirror() (+18 more)

### Community 64 - "RunError"
Cohesion: 0.07
Nodes (26): Cause, Lost, NoConnect, Server, Note, NoteKind, Err, Info (+18 more)

### Community 65 - "search.rs"
Cohesion: 0.11
Nodes (24): buckets(), cat_table(), shown(), suggested(), titled(), cloud_url(), es_count(), es_index_info() (+16 more)

### Community 66 - "ColumnType"
Cohesion: 0.05
Nodes (37): column_new_and_accessors(), column_type_from_xml_and_udt_type_info(), ColumnType, BigBinary, BigChar, BigVarBin, BigVarChar, Bitn (+29 more)

### Community 67 - "Error"
Cohesion: 0.08
Nodes (15): code_and_is_deadlock(), Error, BulkInput, Conversion, Gssapi, Io, ParseInt, Protocol (+7 more)

### Community 68 - "PageErr"
Cohesion: 0.19
Nodes (10): err_text(), lost(), open_of(), PageErr, Box, Lost, NeedsIndex, Rejected (+2 more)

### Community 69 - "money.rs"
Cohesion: 0.09
Nodes (39): Encoding, bigchar_encode_missing_collation_errors(), bigchar_unrepresentable_character_errors(), decode_code_page(), invalid_type_fails(), decode(), decode_bytes(), decode_bytes_invalid_length_panics() (+31 more)

### Community 70 - "rest.rs"
Cohesion: 0.08
Nodes (23): EOpen, .ENGINES, .PING, MAX_WINDOW, cell(), col_type(), flatten(), Http (+15 more)

### Community 71 - "Numeric"
Cohesion: 0.10
Nodes (18): DateTime2, datetime2_with_varlen_datetimen(), decode_udt_type_info(), decode_varlen_sized_precision_unsupported_errors(), encode_with_ti(), none_datetime2_with_varlen_datetimen(), none_numeric_with_varlen_money(), numeric_rescale_up_large_value_overflow_errors() (+10 more)

### Community 72 - "TypeInfo"
Cohesion: 0.09
Nodes (29): date_typeinfo_round_trips_without_scale_byte(), decode_accepts_precision_38_and_scale_below_precision(), decode_accepts_scale_equal_to_precision(), decode_intn_reads_one_byte_length(), decode_rejects_invalid_type_byte(), decode_rejects_out_of_range_precision_scale(), decode_rejects_scale_greater_than_precision(), decode_timen_reads_one_byte_scale() (+21 more)

### Community 73 - "Collation"
Cohesion: 0.16
Nodes (15): accessors_split_info_and_sort_id(), Collation, derives_eq_and_copy(), display_falls_back_to_none_on_unknown(), display_uses_encoding_name(), encoding_from_lcid_when_sort_id_zero(), encoding_from_sort_id_when_present(), encoding_unknown_lcid_errors() (+7 more)

### Community 74 - "Encode"
Cohesion: 0.12
Nodes (10): decode(), decode_null_xml(), decode_present_xml(), encode_writes_plp_header_and_backpatches_length(), xml_data_with_schema(), xml_data_without_schema(), xml_schema_accessors(), xml_schema_eq_and_clone() (+2 more)

### Community 75 - "db/cassandra.rs"
Cohesion: 0.10
Nodes (10): connect(), consistency_of(), COpen, CErr, KEPT_PAGES, local(), open_in(), profile() (+2 more)

### Community 76 - "check.yml"
Cohesion: 0.07
Nodes (32): runs-on, steps, strategy, concurrency, cancel-in-progress, group, defaults, run (+24 more)

### Community 77 - "to_sql.rs"
Cohesion: 0.09
Nodes (7): decode(), decode_null_when_length_zero(), decode_reorders_guid_byte_groups(), invalid_guid_length_is_protocol_error(), reorder_bytes(), reorder_bytes_is_its_own_inverse(), reorder_bytes_swaps_the_guid_groups()

### Community 78 - "Engine"
Cohesion: 0.21
Nodes (19): ImportCandidate, ImportResult, parseImport(), BARE_URL, byName(), COMPOSE, conn(), EXPORTS (+11 more)

### Community 79 - "RedisType"
Cohesion: 0.15
Nodes (7): RedisType, Hash, List, Set, Stream, String, Zset

### Community 80 - "src/query.rs"
Cohesion: 0.13
Nodes (8): Client, a_generated_list_matches_the_number_of_bound_parameters(), binding_an_empty_iterator_binds_nothing(), binding_an_iterator_counts_every_item(), placeholders_have_no_trailing_separator(), Query, Query<'a>, .MAX_PARAMETERS

### Community 81 - "super"
Cohesion: 0.13
Nodes (8): doc_rows(), history_counts_changes_then_documents(), Ops, Parsed, ran_before(), RESEND, Shown, the_hint_counts_what_ran_before()

### Community 82 - "conns.rs"
Cohesion: 0.09
Nodes (46): clean_group(), Conn, conn(), ConnFile, ConnLock, copy_name(), copy_names_skip_taken_ones(), delete_connection() (+38 more)

### Community 83 - "token_row.rs"
Cohesion: 0.11
Nodes (14): basic_container_operations(), BytesMutWithDataColumns, decode_nbc_before_colmetadata_is_protocol_error(), decode_nbc_uses_bitmap_for_nulls(), decode_reads_columns_from_cached_meta(), encode_matching_columns_round_trip(), into_iter_yields_owned_values(), partial_row_can_be_rolled_back_on_encode_error() (+6 more)

### Community 84 - "cassandra/tests.rs"
Cohesion: 0.16
Nodes (11): applied_note(), Gathered, logged_batch_note(), page(), read_page(), run_on(), use_of(), WALK_PAGES (+3 more)

### Community 85 - "AuthMethod"
Cohesion: 0.10
Nodes (12): aad_token_exposes_the_right_value(), AuthMethod, AADToken, Integrated, None, SqlServer, Windows, secret_from_string() (+4 more)

### Community 86 - "time/time.rs"
Cohesion: 0.11
Nodes (20): date_from_sql_and_back(), datetime_before_1900_decodes(), from_days(), from_days_handles_negative_offsets(), from_days_out_of_range_errors(), from_sec_fragments(), from_sec_fragments_converts(), from_secs() (+12 more)

### Community 87 - "settings.rs"
Cohesion: 0.19
Nodes (7): config_dir(), Enforced, load_settings(), read_file(), save_settings(), SettingsState, strip_nulls()

### Community 88 - "certs.rs"
Cohesion: 0.11
Nodes (30): ExtraCa, Bundle, File, bom_prefixed_pem_still_parses(), certs_from_bundle(), certs_from_bundle_garbage_pem_errors(), certs_from_bundle_sniffs_der(), certs_from_bundle_sniffs_pem_and_reads_all() (+22 more)

### Community 89 - "connImport.ts"
Cohesion: 0.16
Nodes (24): addGroup(), dupeOf(), finish(), hostKey(), ImportFormat, ImportKey, MISSING_LABEL, read() (+16 more)

### Community 90 - "build-window.mjs"
Cohesion: 0.20
Nodes (25): DARK, esc(), grid(), here, homeView(), icon(), iconCache, LIGHT (+17 more)

### Community 91 - "Classified"
Cohesion: 0.06
Nodes (31): plan_page(), adds_limit(), as_written(), EngineErr, Lost, Other, EngineErr<S>, .DID_NOT_RUN (+23 more)

### Community 92 - "db/tests.rs"
Cohesion: 0.13
Nodes (26): cockroach_runs(), crdb(), first(), table_catalog(), fetch_raw(), raw_rows(), server_version(), a_save_misses_when_a_row_statement_changes_other_than_one_row() (+18 more)

### Community 93 - "rules"
Cohesion: 0.07
Nodes (28): assist, enabled, noCommaOperator, noImportantStyles, useOptionalChain, useExhaustiveDependencies, useJsxKeyInIterable, files (+20 more)

### Community 94 - "TokenDone"
Cohesion: 0.10
Nodes (16): decode_final_done(), decode_reads_four_byte_rowcount_on_pre_2005_versions(), decode_single_row_display(), decode_tolerates_reserved_status_bits(), decode_with_count_and_rows(), DoneStatus, Attention, Count (+8 more)

### Community 95 - "duckdb/run.rs"
Cohesion: 0.09
Nodes (23): Answer, Count, Done, Rows, bare(), DkErr, missing_extension(), one() (+15 more)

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
Cohesion: 0.11
Nodes (10): get_column_data_missing_cell_errors(), make_row(), QueryIdx, raw_identifier_column_name_matches(), Row, row_accessors(), row_into_iterator_yields_column_data(), &str (+2 more)

### Community 100 - "BaseMetaDataColumn"
Cohesion: 0.08
Nodes (15): BaseMetaDataColumn, ColumnFlag, CaseSensitive, Computed, Encrypted, FixedLenClrType, Hidden, Identity (+7 more)

### Community 101 - "db/duckdb.rs"
Cohesion: 0.07
Nodes (24): contents(), Db, DkOpen, file_of(), FILES, index_columns(), is_sqlite(), KEY_INDEX (+16 more)

### Community 102 - "count"
Cohesion: 0.13
Nodes (26): count(), arg_text(), read_key(), ShortReply, String, against_a_server(), b(), c() (+18 more)

### Community 103 - "token_feature_ext_ack.rs"
Cohesion: 0.14
Nodes (14): FEA_EXT_FEDAUTH, FEA_EXT_TERMINATOR, decode_rejects_invalid_data_length(), decode_rejects_unsupported_feature(), decodes_fedauth_with_nonce(), decodes_fedauth_without_nonce(), empty_feature_list(), FeatureAck (+6 more)

### Community 105 - "parseUrl"
Cohesion: 0.27
Nodes (10): dec(), defaultPort(), login(), normUrl(), parseAdo(), parseUrl(), portWritten(), schemeEngine() (+2 more)

### Community 106 - "Engine"
Cohesion: 0.08
Nodes (20): Engine, Cassandra, Clickhouse, Cockroach, Duckdb, Elasticsearch, Mariadb, Mongo (+12 more)

### Community 107 - "tauri.conf.json"
Cohesion: 0.07
Nodes (26): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+18 more)

### Community 108 - "TokenRow"
Cohesion: 0.11
Nodes (15): A, (A, B), (A, B, C), (A, B, C, D), (A, B, C, D, E), (A, B, C, D, E, F), (A, B, C, D, E, F, G), (A, B, C, D, E, F, G, H) (+7 more)

### Community 109 - "QOpen"
Cohesion: 0.12
Nodes (5): QOpen, QOpen, .ENGINES, .PING, server_line()

### Community 110 - "guard/mssql.rs"
Cohesion: 0.14
Nodes (16): Batch, calls_procedure(), classify(), go_batches(), kinds(), local(), local_target(), one_batch() (+8 more)

### Community 111 - "bulk_load.rs"
Cohesion: 0.15
Nodes (4): BulkLoadRequest<'a, S>, money_columns(), NullIo, send_rolls_back_partial_row_on_encode_error()

### Community 112 - "IntoSqlReadBytes"
Cohesion: 0.11
Nodes (13): IntoSqlReadBytes, decode(), rejects_underlength_value_instead_of_panicking(), zero_length_is_null(), decode(), decode_f32_round_trip(), decode_f64_round_trip(), decode_null_dispatches_on_type_len() (+5 more)

### Community 113 - "Collected"
Cohesion: 0.15
Nodes (16): start(), Started, Collected, End, Cancelled, Done, Failed, entries() (+8 more)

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
Cohesion: 0.19
Nodes (14): now_ms(), redis_key_info_in(), clear_history(), delete_saved(), HISTORY_MAX, HistoryEntry, list_history(), list_saved() (+6 more)

### Community 118 - "token_login_ack.rs"
Cohesion: 0.19
Nodes (10): FeatureLevel, ack_body(), decodes_valid_ack(), invalid_tds_version_errors(), negotiated_version_is_recorded_in_context(), put_b_varchar(), read_b_varchar(), TokenLoginAck (+2 more)

### Community 119 - "cassandra/catalog.rs"
Cohesion: 0.16
Nodes (14): columns_of(), CqlCol, open_info(), primary_key(), query_rows(), schema_objects(), schema_of(), shown() (+6 more)

### Community 120 - "console.rs"
Cohesion: 0.07
Nodes (30): a_dropped_call_waits_for_stopped(), again(), APP, Binds, AtP, Dollar, Question, binds_trail_as_a_comment() (+22 more)

### Community 121 - "GuardState"
Cohesion: 0.07
Nodes (30): Ctx, guard_ask(), Approval, Confirm, Passphrase, TouchId, Ask, ask_about() (+22 more)

### Community 123 - "trimmed"
Cohesion: 0.15
Nodes (8): base_url(), address(), client(), open_info(), test(), with_prefix(), read_pem(), trimmed()

### Community 124 - "Kind"
Cohesion: 0.08
Nodes (20): Kind, .ALL, Alter, ClusterSetting, CopyTo, Create, Delete, Drop (+12 more)

### Community 125 - "cassandra/values.rs"
Cohesion: 0.19
Nodes (14): big_numbers_keep_every_digit(), times_read_as_cqlsh_writes_them(), big_int(), cell(), date(), decimal(), duration(), json() (+6 more)

### Community 126 - "mongo.js"
Cohesion: 0.10
Nodes (20): archive, at(), capybaras, capyIds, customerIds, events, feedFoods, feedings (+12 more)

### Community 127 - "token_fed_auth_info.rs"
Cohesion: 0.15
Nodes (15): decode_accepts_token_length_at_maximum(), decode_consumes_exactly_token_length(), decode_reads_length_prefix_and_parses_body(), decode_rejects_body_shorter_than_token_length(), decode_rejects_oversized_token_length(), FED_AUTH_INFO_ID_SPN, FED_AUTH_INFO_ID_STSURL, ignores_unknown_info_id() (+7 more)

### Community 129 - "result.rs"
Cohesion: 0.15
Nodes (8): command_result(), command_result_into_iter_yields_each_record_set(), command_result_scalar_accessors(), command_result_to_query_result_indexes_record_sets(), command_result_try_return_value_reads_named_out_param(), CommandResult, return_value(), CommandReturnValue

### Community 130 - "themes.ts"
Cohesion: 0.15
Nodes (23): useTheme(), SchemeChip(), CONN_HEX_BY_ID, alpha(), BUILTIN, BuiltinId, contrast(), FAMILIES (+15 more)

### Community 131 - "ado_parser.rs"
Cohesion: 0.15
Nodes (23): AdoNetString, ascii_control_bytes_are_not_treated_as_trim_whitespace(), basic_pairs(), brace_cannot_contain_close_brace(), braces_hold_structural_characters(), double_equals_in_key_is_a_literal_equals(), doubled_quote_embeds_the_quote(), duplicate_keys_last_wins() (+15 more)

### Community 132 - "codec/token.rs"
Cohesion: 0.13
Nodes (10): MAX_TOKEN_BODY, AltMetaDataColumn, decode_alt_meta_data_single_sum_column(), TokenAltMetaData, TokenAltMetaData<'static>, decode_alt_row_reads_values(), int_alt_meta(), TokenAltRow (+2 more)

### Community 133 - "src-tauri/src/lib.rs"
Cohesion: 0.13
Nodes (9): ABOUT, build(), CHECK_UPDATES, CLOSE_TAB, CLOSE_WINDOW, on_event(), run(), set_dev_dock_icon() (+1 more)

### Community 135 - "rpc_request.rs"
Cohesion: 0.15
Nodes (20): Result, encodes_max_length_param_name(), encodes_named_proc_header(), encodes_param_name_and_by_ref_flag(), named_and_by_id_differ_only_in_proc_slot(), rejects_over_long_param_name(), rejects_over_long_proc_name(), RpcOption (+12 more)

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
Cohesion: 0.09
Nodes (32): a_batch_is_one_statement_read_inside(), after_batch_head(), batched(), batches(), classify(), cql_statements_by_kind(), ends_batch(), LEAD (+24 more)

### Community 142 - "decode_wire"
Cohesion: 0.22
Nodes (18): bigvarchar_keeps_codepage_decoding_even_when_lossy(), decode_wire(), decoded_string(), encode_without_ti(), nchar_rejects_lone_surrogates_by_default(), nchar_replaces_lone_surrogates_when_lossy(), ntext_rejects_lone_surrogates_by_default(), ntext_replaces_lone_surrogates_when_lossy() (+10 more)

### Community 143 - "redis/run.rs"
Cohesion: 0.10
Nodes (7): line_text(), ROpen, fault(), RedisSteps, .NOUN, run(), query()

### Community 144 - "token_tab_name.rs"
Cohesion: 0.20
Nodes (9): decode_reads_length_prefixed_payload(), parse_empty_payload(), parse_multiple_tables(), parse_non_ascii_name_reads_both_bytes_of_each_unit(), parse_single_multipart_table(), parse_zero_length_part_at_buffer_end(), TableName, TokenTabName (+1 more)

### Community 145 - "codec.rs"
Cohesion: 0.13
Nodes (11): ALL_HEADERS_LEN_TX, AllHeaderTy, QueryDescriptor, TraceActivity, TransactionDescriptor, BatchRequest, BatchRequest<'a>, encode_is_byte_exact() (+3 more)

### Community 146 - "datetimen.rs"
Cohesion: 0.26
Nodes (7): decode(), decode_datetime_round_trip(), decode_null_dispatches_on_len(), decode_smalldatetime_round_trip(), invalid_rlen_len_combo_is_protocol_error(), decode(), null_decodes_as_i32_none()

### Community 147 - "ExecuteResult"
Cohesion: 0.24
Nodes (3): execute_result_into_iter_yields_each_count(), execute_result_rows_affected_preserves_order_and_values(), ExecuteResult

### Community 148 - "Home.tsx"
Cohesion: 0.04
Nodes (62): dependencies, lucide-react@1.75.0, react@^18.3.1, react-dom@^18.3.1, sql-formatter@15.9.0, @tauri-apps/api@^2.0.0, @tauri-apps/plugin-dialog@^2.0.0, @tauri-apps/plugin-opener@^2 (+54 more)

### Community 149 - "Packet"
Cohesion: 0.24
Nodes (7): Decode, decode_splits_header_and_remaining_payload(), encode_patches_total_length_into_header(), extend_by_value_and_by_ref_append_to_payload(), into_parts_returns_header_and_payload(), is_last_reflects_end_of_message_status(), Packet

### Community 150 - ".new"
Cohesion: 0.17
Nodes (17): debug_redacts_fed_auth_token(), debug_redacts_login_password(), encode_round_trips_integrated_security_bytes(), encode_to_boxed_slice_returns_exact_len_that_round_trips(), encoded_len_matches_actual_output_length(), fed_auth_token_encode_path_produces_correct_output(), fed_auth_without_nonce_round_trips(), hostname_and_packet_size_setters_apply() (+9 more)

### Community 152 - "token_session_state.rs"
Cohesion: 0.19
Nodes (8): decode_accepts_minimum_and_larger_lengths(), decode_length_boundary_against_max_token_body(), parse_long_state_length(), parse_rejects_oversized_state_len(), parse_rejects_state_len_exceeding_remaining(), parse_two_state_values(), SessionStateValue, TokenSessionState

### Community 153 - "errors.rs"
Cohesion: 0.19
Nodes (6): CDb, .DID_NOT_RUN, code_of(), connect_err(), says(), errors_read_as_cqlsh_prints_them()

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

### Community 160 - "token_return_value.rs"
Cohesion: 0.40
Nodes (6): build(), decodes_non_udf_value(), decodes_udf_flag(), invalid_status_errors(), put_b_varchar(), TokenReturnValue

### Community 161 - "super"
Cohesion: 0.10
Nodes (15): Open, Exec, Cancelled, Done, execute(), execute_into(), Begun, Begun<'a> (+7 more)

### Community 162 - "RpcProcId"
Cohesion: 0.17
Nodes (13): RpcProcId, CursorClose, CursorFetch, CursorOpen, Execute, ExecuteSQL, Prepare, PrepExec (+5 more)

### Community 163 - "src/command.rs"
Cohesion: 0.09
Nodes (21): bind_table_uses_the_rows_db_type(), bind_table_with_dbtype_uses_the_explicit_db_type(), C, Command, Command<'a>, CommandParam, CommandParamData, Scalar (+13 more)

### Community 164 - "encode.rs"
Cohesion: 0.27
Nodes (9): encode_all_headers_tx(), encode_all_headers_tx_is_byte_exact(), encode_b_varchar(), encode_b_varchar_accepts_255_units(), encode_b_varchar_empty_writes_zero_length(), encode_b_varchar_is_byte_exact(), encode_b_varchar_rejects_256_units(), encode_writes_header_and_payload_to_dst() (+1 more)

### Community 165 - "serialize"
Cohesion: 0.33
Nodes (5): FontList, list_fonts(), mono_names(), named_mono(), scan()

### Community 166 - "Phase 1: usable build"
Cohesion: 0.14
Nodes (13): Already fine on Linux, CI and packaging (`.github/workflows/release.yml`), Copy, Keyboard shortcuts, Keychain (`src-tauri/src/keychain.rs`), Known WebKitGTK issues (not fixable in CSS), Passphrase reset (`src-tauri/src/guard.rs`), Phase 1: usable build (+5 more)

### Community 167 - "[0.0.1] - 2026-11-18"
Cohesion: 0.15
Nodes (14): [0.0.1] - 2026-11-18, Added, Collection pager with estimated total, In-app updates, Inline row editing, Local-only storage, Passphrase ask redesign, Pinned tabs (+6 more)

### Community 168 - "guard/duckdb.rs"
Cohesion: 0.19
Nodes (14): copies_out(), copy_kind(), duckdb_statements(), from_first(), kinds(), LEAD, own_kind(), returns_rows() (+6 more)

### Community 169 - "OptionFlag2"
Cohesion: 0.22
Nodes (9): OptionFlag2, CacheConnect, InitLangFatal, IntegratedSecurity, OdbcDriver, TransBoundary, UserTypeRemUser, UserTypeServer (+1 more)

### Community 170 - "text.rs"
Cohesion: 0.27
Nodes (11): decode(), decode_ntext_lossy_replaces_lone_surrogate(), decode_ntext_lossy_still_rejects_odd_length(), decode_ntext_reads_utf16_payload(), decode_ntext_rejects_odd_byte_length(), decode_ntext_strict_rejects_lone_surrogate(), decode_null_when_ptr_len_zero(), decode_text_lossy_replaces_invalid_code_page_bytes() (+3 more)

### Community 171 - "[0.1.1] - 2026-11-20"
Cohesion: 0.18
Nodes (13): [0.1.1] - 2026-11-20, Added, Dropped connections reconnect, Per-connection warnings (100 rows, UPDATE without WHERE), Casual copy voice (Capy), Changed, ClickHouse engine, Connection heartbeat (+5 more)

### Community 172 - "run"
Cohesion: 0.17
Nodes (9): Got, Cancelled, Done, Failed, NoConn, Refused, run(), run_on() (+1 more)

### Community 174 - "token_order.rs"
Cohesion: 0.36
Nodes (6): consumes_exactly_declared_length(), decodes_column_indexes(), decodes_empty(), rejects_length_longer_than_content(), rejects_odd_length(), TokenOrder

### Community 175 - "Tiberius"
Cohesion: 0.18
Nodes (10): Encryption (TLS/SSL), Feature flags, Goals, Integrated Authentication (TrustedConnection) on \*nix, Non-goals, Redirects, Security, Supported protocols (+2 more)

### Community 176 - "qdrant/tree.rs"
Cohesion: 0.39
Nodes (6): qd_collection(), qd_tree(), QdAlias, QdCollection, QdTree, QdVector

### Community 177 - "run"
Cohesion: 0.32
Nodes (4): cl_name(), run(), run_error(), words()

### Community 178 - "kept.rs"
Cohesion: 0.07
Nodes (11): close(), Gate, Gates, GATES, Kept, kept(), Life, .NEW (+3 more)

### Community 180 - "migrate.rs"
Cohesion: 0.43
Nodes (7): moves_once(), NEW_ID, nothing_to_move(), OLD_ID, run(), scratch(), webkit_data()

### Community 182 - "C"
Cohesion: 0.11
Nodes (6): C, Call, RestSteps, RestSteps<C>, .NOUN, run()

### Community 183 - "tiberius/src/lib.rs"
Cohesion: 0.13
Nodes (18): ColumnOrderHint, SortOrder, Ascending, Descending, SqlBulkCopyOption, CheckConstraints, FireTriggers, KeepIdentity (+10 more)

### Community 184 - "datetimeoffsetn.rs"
Cohesion: 0.46
Nodes (5): decode(), rejects_out_of_range_offset_field(), rejects_underlength_value_instead_of_panicking(), rejects_unrepresentable_offset_conversion_instead_of_panicking(), wire_bytes()

### Community 185 - "toConn"
Cohesion: 0.33
Nodes (5): draftTls(), dropUndefined(), toConn(), tlsDefault(), BOTH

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
Cohesion: 0.03
Nodes (153): Block(), BlockProps, BLOCKS, MongoReads(), RedisKeys(), CONN_TABS, ConnectModal(), ConnectProps (+145 more)

### Community 190 - "SslMode"
Cohesion: 0.33
Nodes (6): SslMode, Disable, Prefer, Require, VerifyCa, VerifyFull

### Community 192 - "arc"
Cohesion: 0.22
Nodes (7): a_file_without_extension_keeps_its_name(), concurrent_writes_never_mix(), no_temp_file_left_behind(), overwrite_replaces(), Scratch, write_then_read(), write_atomic()

### Community 193 - "token_info.rs"
Cohesion: 0.44
Nodes (5): decode_reads_full_four_byte_line_number_on_tds72_plus(), decodes_all_fields(), put_b_varchar(), put_us_varchar(), TokenInfo

### Community 194 - "LegacyGuard"
Cohesion: 0.50
Nodes (4): LegacyGuard, Confirm, Run, Verify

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

### Community 214 - "RpcStatus"
Cohesion: 0.50
Nodes (4): RpcStatus, ByRefValue, DefaultValue, Encrypted

### Community 222 - "pools/run.rs"
Cohesion: 0.08
Nodes (12): cancel_takes_only_a_session_id(), RETRY, retry(), SESSION_ID, TABLES, infos(), cancel_sql(), pg_position() (+4 more)

### Community 233 - "elastic/tree.rs"
Cohesion: 0.48
Nodes (5): es_tree(), EsAlias, EsIndex, EsStream, EsTree

### Community 236 - "scripts"
Cohesion: 0.33
Nodes (6): scripts, build, dev, lint, tauri, typecheck

### Community 273 - "db/mssql.rs"
Cohesion: 0.04
Nodes (56): Key, capitalise(), ATTENTION_WAIT, CLIENTS, config(), connect_err(), dial(), io_err() (+48 more)

## Knowledge Gaps
- **332 isolated node(s):** `TokenAltMetaData<'static>`, `TokenAltRow<'static>`, `CaseSensitive`, `Computed`, `Encrypted` (+327 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1909 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **29 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `SqlReadBytes` connect `SqlReadBytes` to `column_data.rs`, `codec/token.rs`, `connection.rs`, `bufmut`, `token_col_info.rs`, `sql_variant.rs`, `token_tab_name.rs`, `datetimen.rs`, `token_col_metadata.rs`, `sql_read_bytes.rs`, `token_session_state.rs`, `Context`, `tds/time.rs`, `numeric.rs`, `token_return_value.rs`, `cow`, `client.rs`, `text.rs`, `token_order.rs`, `stream/token.rs`, `datetimeoffsetn.rs`, `token_env_change.rs`, `token_info.rs`, `money.rs`, `TypeInfo`, `Encode`, `to_sql.rs`, `token_row.rs`, `TokenDone`, `token_feature_ext_ack.rs`, `bulk_load.rs`, `IntoSqlReadBytes`, `token_error.rs`, `token_login_ack.rs`, `token_fed_auth_info.rs`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Are the 128 inferred relationships involving `DbState` (e.g. with `open_info()` and `schema_objects()`) actually correct?**
  _`DbState` has 128 INFERRED edges - model-reasoned connections that need verification._
- **What connects `TokenAltMetaData<'static>`, `TokenAltRow<'static>`, `CaseSensitive` to the rest of the system?**
  _332 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `src/types.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.032780847145488026 - nodes in this community are weakly interconnected._
- **Why does `ColumnData` connect `ColumnData` to `result.rs`, `column_data.rs`, `codec/token.rs`, `bufmut`, `rpc_request.rs`, `type_info_tvp.rs`, `decode_wire`, `sql_variant.rs`, `db/mssql.rs`, `datetimen.rs`, `token_col_metadata.rs`, `tds/time.rs`, `numeric.rs`, `token_return_value.rs`, `src/command.rs`, `cow`, `from_sql.rs`, `text.rs`, `row.rs`, `tiberius/src/lib.rs`, `datetimeoffsetn.rs`, `stream/command.rs`, `money.rs`, `Numeric`, `Encode`, `to_sql.rs`, `src/query.rs`, `token_row.rs`, `time/time.rs`, `chrono.rs`, `Row`, `TokenRow`, `bulk_load.rs`, `IntoSqlReadBytes`, `Client<S>`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Should `QueryResults.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.041025641025641026 - nodes in this community are weakly interconnected._
- **Why does `ColumnType` connect `ColumnType` to `TypeInfo`, `row.rs`, `stream/command.rs`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._