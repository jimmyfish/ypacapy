# tiberius 0.13.0, patched for ypacapy

A copy of [tiberius](https://crates.io/crates/tiberius) 0.13.0 (MIT or Apache-2.0, see the LICENSE files), with
`examples`, `tests` and `docs` left out. Two changes: `QueryStream` keeps what SQL Server says besides rows, and
Cancel waits for SQL Server's acknowledgement past the end of the cancelled reply.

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

Nothing else differs. To update: copy the new release's `src`, `Cargo.toml` (drop `[[example]]`, `[[test]]` and
`[[bench]]`) and licenses, then apply the same four edits. Drop the copy once upstream exposes INFO messages
(their `ReceivedToken::Info` carries a `TODO(surface)` for it).
