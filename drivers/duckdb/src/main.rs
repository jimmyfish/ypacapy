//! ypacapy-duckdb: see lib.rs. `--version` answers the app's driver manager with one JSON line and exits; otherwise it
//! serves requests on stdin until stdin closes.

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--version") {
        match ypacapy_duckdb::duckdb_version() {
            Ok(duckdb) => {
                let v = serde_json::json!({ "driver": ypacapy_duckdb::VERSION, "release": ypacapy_duckdb::RELEASE, "duckdb": duckdb, "protocol": ypacapy_duckdb_proto::PROTOCOL });
                println!("{v}");
            }
            Err(e) => {
                eprintln!("ypacapy-duckdb: DuckDB didn't start: {e}");
                std::process::exit(1);
            }
        }
        return;
    }
    ypacapy_duckdb::serve(std::io::stdin().lock(), std::io::stdout());
}
