# ypacapy-duckdb

ypacapy's DuckDB driver. DuckDB's bundled C++ was most of the app's weight, so it lives in this small program instead,
downloaded the first time a `.duckdb` connection needs it. The app starts one per DuckDB connection (one file each) and
talks to it over stdin and stdout, one JSON message a line. The messages are the types in `../duckdb-proto`
(`ypacapy-duckdb-proto`), which the app builds against too; `PROTOCOL` there says which shape a driver speaks.

- `ypacapy-duckdb --version` prints `{"driver":"dfe35c51c1256a2e","duckdb":"v2.0.1","protocol":1,"release":"v0.1.8"}` and exits.
- Otherwise it serves requests until stdin closes, then drops its connections (DuckDB checkpoints the file) and exits.
- stdout carries responses only. Anything else goes to stderr.

## Its id, and releases

Nobody keeps a version for it. Its id is a hash of its source (`Cargo.toml`, `Cargo.lock`, `build.rs` and `src/`, here
and in `../duckdb-proto`), made by `../fingerprint.rs`, which the app's `build.rs` runs on the same folders. So the app
always knows which driver it was built against, and `--version` says the same id. `release` is the tag release.yml
built it for (`null` in a local build); Settings shows it as "from ypacapy 0.1.8".

Pushing a `v*` tag releases the driver with the app: release.yml builds it for each target, signs it with the updater's
key and uploads `ypacapy-duckdb-<id>-<target>.tar.gz` (and its `.sig`) into the same release. Every release carries
it, but the app downloads it again only when the id changed: a release that doesn't touch this folder or
`../duckdb-proto` costs nobody a download. Any change here does, a comment included.

## A Cargo workspace of its own

The app's workspace never includes this crate, so the app never links DuckDB. It builds into the app's target dir
(`.cargo/config.toml`), so DuckDB's C++ is compiled and kept once, not in a second target. Cargo reads that file from
the directory it runs in, so run cargo from here:

```sh
cd drivers/duckdb
cargo build          # src-tauri/target/debug/ypacapy-duckdb
cargo test
```

`cargo … --manifest-path drivers/duckdb/Cargo.toml` from the repo root skips that config and builds a second target.

## In development

A plain `bun tauri dev` uses the installed driver (`~/Library/Application Support/ypacapy/drivers/duckdb/<id>`) when
its id matches this source, so a fix on the app's side needs nothing more. A dev build can't install one: it would
download from the release named in `src-tauri/Cargo.toml`, which has no driver of a source that's changed since.

To fix the driver itself, build it here and point the app at the build. `bun tauri dev` doesn't rebuild it, so run
`cargo build` again after each change:

```sh
cd drivers/duckdb && cargo build && cd ../..
YPACAPY_DUCKDB_DRIVER="$PWD/src-tauri/target/debug/ypacapy-duckdb" bun tauri dev   # from the repo root
```

With it set, Settings > Drivers shows that path and offers no Install or Remove, and the installed driver is left
alone.

## Tests

`tests/` drive the protocol through `ypacapy_duckdb::serve(input, output)`, in-process. The app's own DuckDB tests
spawn the debug binary at `src-tauri/target/debug/ypacapy-duckdb`, which `cargo test` here leaves behind: run this
crate's tests before the app's (check.yml does).
