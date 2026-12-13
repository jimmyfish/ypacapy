# oracledb 26.0.0-beta.6, patched for ypacapy

A copy of [oracledb](https://crates.io/crates/oracledb) 26.0.0-beta.6 (UPL-1.0 or Apache-2.0, see LICENSE.txt and
NOTICE.txt), with `tests`, `doc` and `examples` left out, and the `[[example]]` and `[[test]]` entries dropped from
`Cargo.toml` to match. The two `[[bin]]` test-schema helpers in `src/bin` stay (ypacapy never builds them). Two
changes: a socket breaker, so Cancel can stop a call that is blocked on the session's socket (patch 1), and a TCPS
option that leaves only the certificate's host name unchecked, for connections through an SSH tunnel (patch 2).

## Patch 1: socket breaker

Upstream's thin driver has no break call: a call blocks its thread on the socket until the server answers, and the
session's lock is held all that time, so nothing else can reach the socket. ypacapy's Cancel first runs
`ALTER SYSTEM CANCEL SQL` from a second session; when that can't be used or doesn't land, it shuts the socket, which
makes the blocked read fail at once (the session is lost after). The patch:

- `src/transport.rs`: `Breaker`, a `try_clone()` of the TCP stream in an `Arc`, with `shut()` doing
  `shutdown(Shutdown::Both)` and ignoring errors. `Transport::connect` takes a new one on every connect (so a
  redirect or a retried address never leaves it on an old socket; `None` if `try_clone` fails), and
  `Transport::breaker()` hands out a clone. TCPS needs nothing more: TLS runs on the same socket. `close` leaves the
  breaker in place (shutting an already shut socket is harmless), and a `Drop` for `Transport` shuts it, because the
  clone would otherwise keep the OS socket open after a close that failed part way.
- `src/client/mod.rs`: `Client::breaker()`, passing the transport's on.
- `src/connection/conn_impl.rs`: `ConnImpl::breaker()`, which briefly takes the client's lock (`None` if the lock
  is poisoned).
- `src/connection/mod.rs`: the public `Connection::breaker() -> Option<Breaker>`. Take it right after connect, before
  any call, since it waits on the session's lock that a running call holds.
- `src/lib.rs`: exports `Breaker` at the crate root.

## Patch 2: TCPS without the host name check

Through an SSH tunnel the driver dials the tunnel's local end, 127.0.0.1, and upstream checks the server's
certificate against the address it dials, which no certificate names. The owner's call: there, check the chain but
not the host name. The patch:

- `src/config/base.rs`: `Config::set_tls_ignore_host_name(bool)` (off by default) and a crate-internal getter.
- `src/transport.rs`: `CustomClientCertResolver::get_tls_config` takes the flag. Off, it builds the config exactly
  as before (`with_root_certificates`). On, it builds the same webpki verifier from the same roots and provider
  (`WebPkiServerVerifier::builder_with_provider`) and wraps it in `IgnoreHostName`, set with
  `dangerous().with_custom_certificate_verifier`. `IgnoreHostName` turns only
  `InvalidCertificate(NotValidForName | NotValidForNameContext { .. })` from `verify_server_cert` into a pass;
  webpki checks the name last, after the chain, so that error means the chain (trusted root, expiry, signatures)
  passed. Every other error, and the TLS 1.2/1.3 signature checks, schemes and root hints, are webpki's own.
  ypacapy turns it on only for TCPS through a tunnel (`src-tauri/src/db/oracle/connect.rs`).

Every patched spot is marked `ypacapy patch`. Nothing else differs. To update: copy the new release's `src`,
`Cargo.toml` (drop `[[example]]`, `[[test]]` and `[[bench]]`), `README.md` and licenses, then apply the same edits.
Drop patch 1 once upstream has a break or cancel call that works from another thread, and patch 2 once upstream can
check the certificate against a name other than the one it dials, or skip only that check.
