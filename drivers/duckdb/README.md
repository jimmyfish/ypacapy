# ypacapy-duckdb

ypacapy's DuckDB driver. DuckDB's bundled C++ was most of the app's weight, so it lives in this small program instead,
downloaded the first time a `.duckdb` connection needs it. The app starts one per DuckDB connection (one file each) and
talks to it over stdin and stdout, one JSON message a line. The messages are the types in `../duckdb-proto`
(`ypacapy-duckdb-proto`), which the app builds against too; `PROTOCOL` there says which shape a driver speaks.

- `ypacapy-duckdb --version` prints `{"driver":"0.1.8","duckdb":"v2.0.1","protocol":1}` and exits.
- Otherwise it serves requests until stdin closes, then drops its connections (DuckDB checkpoints the file) and exits.
- stdout carries responses only. Anything else goes to stderr.

Its version is always the app's: release.yml builds it for each target next to the app, signs it with the updater's
key and uploads `ypacapy-duckdb-<version>-<target>.tar.gz` (and its `.sig`) into the same release.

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

`bun tauri dev` doesn't download the driver. Point the app at a local build instead:

```sh
YPACAPY_DUCKDB_DRIVER="$PWD/src-tauri/target/debug/ypacapy-duckdb" bun tauri dev   # from the repo root
```

## Tests

`tests/` drive the protocol through `ypacapy_duckdb::serve(input, output)`, in-process. The app's own DuckDB tests
spawn the debug binary at `src-tauri/target/debug/ypacapy-duckdb`, which `cargo test` here leaves behind: run this
crate's tests before the app's (check.yml does).
