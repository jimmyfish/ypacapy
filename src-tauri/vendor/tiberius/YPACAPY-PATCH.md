# tiberius 0.13.0, patched for ypacapy

A copy of [tiberius](https://crates.io/crates/tiberius) 0.13.0 (MIT or Apache-2.0, see the LICENSE files), with
`examples`, `tests` and `docs` left out. Four changes: `QueryStream` keeps what SQL Server says besides rows,
Cancel waits for SQL Server's acknowledgement past the end of the cancelled reply, code-page text can decode
lossily, and the Windows SSPI helpers compile only with `winauth`.

Upstream drops INFO tokens (PRINT output, informational messages) and the row counts in DONE tokens, so a
client can't show "(3 rows affected)" or a PRINT line. The patch:

- `src/tds/stream/query.rs`: `StreamNote` (an INFO message or a row count), collected in arrival order while
  the stream is read (`forward_to_metadata`, `columns`, `poll_next`), taken with `QueryStream::take_notes()`.
- `src/tds/codec/token/token_done.rs`: `TokenDone::has_count()`, the DONE_COUNT bit.
- `src/lib.rs`: exports `StreamNote`.
- `src/client/connection.rs`, `cancel_request`: when the cancelled request's reply had already ended (all its
  packets read, rows left unread in the buffer), the attention's DONE comes as a message of its own. Upstream
  stops at the end of the first message and errors ("Never got a DONE token acknowledging the Attention
  signal"); the patch reads on into up to four more messages.

Upstream decodes VARCHAR/CHAR/TEXT strictly: one value holding bytes its column's collation can't read (SQL
Server doesn't check them on insert) fails the whole result with "invalid sequence". Upstream's own
`lossy_utf16_decoding` covers only NVARCHAR/NTEXT. The patch adds `Config::lossy_collation_decoding` (off by
default), which puts U+FFFD where the bad bytes were, with no BOM sniffing either way:

- `src/client/config.rs`: the `lossy_collation_decoding` field, setter, getter and builder method, plus a test.
- `src/tds/context.rs`: `lossy_collation` and its getter/setter.
- `src/client/connection.rs`, `connect`: copies the setting into the context, next to `set_lossy_utf16`.
- `src/tds/codec/column_data.rs`: `decode_code_page`, the strict or lossy decode.
- `src/tds/codec/column_data/string.rs` (VARCHAR/CHAR), `text.rs` (TEXT) and `sql_variant.rs` (VARCHAR/CHAR
  inside a sql_variant): call `decode_code_page`. `string.rs` and `text.rs` have tests for both modes.

Upstream gates the SSPI helpers on bare `windows`, but their only Windows caller (the NTLM login in
`connection.rs`) needs `all(windows, feature = "winauth")`. ypacapy builds without default features, so `winauth`
is off and a Windows build warns that six items are never used. The patch swaps `windows` for
`all(windows, feature = "winauth")` in those gates (non-Windows builds are unchanged):

- `src/client/connection.rs`: the `TokenSspi` import and `Connection::flush_sspi`.
- `src/tds/stream/token.rs`: `TokenStream::flush_sspi` and the `allow(dead_code)` on `ReceivedToken::Sspi`.
- `src/tds/codec/token/token_sspi.rs`: `TokenSspi::new`.
- `src/tds/context.rs`: `Context::spn` and its test.
- `src/tds/codec/login.rs`: `LoginMessage::integrated_security` and its test.

Nothing else differs. To update: copy the new release's `src`, `Cargo.toml` (drop `[[example]]`, `[[test]]` and
`[[bench]]`) and licenses, then apply the same edits. Drop the PRINT and Cancel edits once upstream exposes INFO
messages (their `ReceivedToken::Info` carries a `TODO(surface)` for it), and the decoding edits once upstream
decodes code pages lossily (prisma/tiberius#325).

`cargo test --lib` here needs the app's features (`--no-default-features --features
tds80,rustls,chrono,sql-browser-tokio`). The TLS certificate tests fail because their `docker/certs` fixtures
aren't in this copy.
