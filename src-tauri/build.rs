// The DuckDB driver's id, from its source (../drivers/fingerprint.rs): the driver's build script hashes the same
// folders, so the app downloads it again only when its source changed, never for an app-only release.
include!("../drivers/fingerprint.rs");

fn main() {
    let drivers = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap()).join("../drivers");
    let id = driver_fingerprint(&[("duckdb", &drivers.join("duckdb")), ("duckdb-proto", &drivers.join("duckdb-proto"))]);
    println!("cargo:rustc-env=DUCKDB_DRIVER_ID={id}");
    tauri_build::build()
}
