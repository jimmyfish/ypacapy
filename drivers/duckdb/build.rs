// The driver's id, from its source (../fingerprint.rs): the app's build script hashes the same folders, so the app
// and this driver agree on it without anyone keeping a version by hand.
include!("../fingerprint.rs");

fn main() {
    let here = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let id = driver_fingerprint(&[("duckdb", &here), ("duckdb-proto", &here.join("../duckdb-proto"))]);
    println!("cargo:rustc-env=YPACAPY_DRIVER_ID={id}");
    // release.yml sets the app release this driver ships in, which Settings shows ("from ypacapy 0.1.8")
    println!("cargo:rerun-if-env-changed=YPACAPY_RELEASE");
}
