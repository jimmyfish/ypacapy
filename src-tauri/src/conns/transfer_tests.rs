//! Export and import of connections, written against the contract: the .ypacapy file (settings as readable JSON,
//! secrets locked with a passphrase and bound to those settings), what read_file makes of a file that isn't one, and
//! the import plan (already on Home, paths not on this Mac, new groups).

use std::time::{Duration, Instant};

use super::transfer::*;
use super::{Conn, SshAuth, SshTunnel};

/// Argon2id cheap enough for debug tests; the real KDF is far too slow there
const FAST: Kdf = Kdf { m: 1024, t: 1, p: 1 };
const WRONG: &str = "That passphrase doesn't open this file.";
const APP: &str = "0.1.9";
const NOW: i64 = 1_797_552_000_000;

/// A connection of `engine` as connections.toml holds it, named as its id, with `extra` top-level keys
fn conn(id: &str, engine: &str, extra: &str) -> Conn {
    let toml = format!("id = \"{id}\"\nname = \"{id}\"\nengine = \"{engine}\"\n{extra}\n");
    toml::from_str(&toml).unwrap_or_else(|e| panic!("{id}: {e}\n{toml}"))
}

/// A PostgreSQL connection to host:5432/database as user, in `group` when there is one
fn pg(id: &str, host: &str, database: &str, user: &str, group: Option<&str>) -> Conn {
    let mut extra = format!("host = \"{host}\"\nport = 5432\ndatabase = \"{database}\"\nuser = \"{user}\"");
    if let Some(g) = group {
        extra.push_str(&format!("\ngroup = \"{g}\""));
    }
    conn(id, "postgres", &extra)
}

fn tunnel(key_file: &str) -> SshTunnel {
    SshTunnel {
        enabled: true,
        host: "bastion.shop.id".into(),
        port: None,
        user: "ops".into(),
        auth: SshAuth::Key,
        key_file: Some(key_file.into()),
        config_host: None,
    }
}

fn b64(bytes: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn unb64(text: &str) -> Vec<u8> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.decode(text).unwrap()
}

/// Two connections and their secrets: shop_prod with a password and an SSH key passphrase, events_dyn (DynamoDB with
/// keys) with a secret key and a session token
fn two() -> (Vec<Conn>, Secrets) {
    let mut prod = pg("shop_prod", "pg-prod.internal", "shop", "shop_app", Some("Production"));
    prod.ssh = Some(tunnel("~/.ssh/id_ed25519"));
    let dyn_ = conn("events_dyn", "dynamodb", "user = \"AKIAEXAMPLE\"\ngroup = \"Staging\"");
    let mut secrets = Secrets::new();
    secrets.insert("shop_prod".into(), SecretSet { password: Some(b"pR0d!shop#71".to_vec()), session: None, ssh: Some(b"key-pass-5521".to_vec()) });
    secrets.insert("events_dyn".into(), SecretSet { password: Some(b"wJalrXUtnFEMI/K7MDENG".to_vec()), session: Some(b"FwoGZXIvYXdzEJr".to_vec()), ssh: None });
    (vec![prod, dyn_], secrets)
}

/// The file `conns` and `secrets` export to under `passphrase`
fn locked(passphrase: &str) -> (String, Secrets) {
    let (conns, secrets) = two();
    let text = write_file(&conns, Some((&secrets, passphrase)), FAST, APP, NOW).unwrap();
    (text, secrets)
}

fn parsed(text: &str) -> Parsed {
    let Read::Ok(p) = read_file(text) else { panic!("not read as a connections file:\n{text}") };
    p
}

/// The JSON number after `"key":` replaced by `value`, every other byte of the file left as it was
fn set_num(text: &str, key: &str, value: u64) -> String {
    let at = text.find(&format!("\"{key}\"")).unwrap_or_else(|| panic!("no \"{key}\" in\n{text}"));
    let colon = at + text[at..].find(':').unwrap();
    let start = colon + 1 + text[colon + 1..].len() - text[colon + 1..].trim_start().len();
    let len = text[start..].find(|c: char| !c.is_ascii_digit()).unwrap_or(text.len() - start);
    assert!(len > 0, "\"{key}\" isn't a number");
    format!("{}{value}{}", &text[..start], &text[start + len..])
}

#[test]
// settings and secrets come back as written, and the right passphrase opens the secrets
fn round_trip_with_secrets() {
    let (text, secrets) = locked("pass phrase");
    let p = parsed(&text);
    assert!(p.locked);
    assert_eq!(p.app, APP);
    assert_eq!(p.exported, NOW);
    let names: Vec<_> = p.conns.iter().map(|c| (c.name.as_str(), c.host.as_deref())).collect();
    assert_eq!(names, [("shop_prod", Some("pg-prod.internal")), ("events_dyn", None)]);
    assert_eq!(p.conns[0].ssh.as_ref().and_then(|s| s.key_file.as_deref()), Some("~/.ssh/id_ed25519"));
    assert_eq!(p.unlock("pass phrase").unwrap(), secrets);
}

#[test]
// the settings are plain JSON, but no secret is in the file, plain or base64
fn settings_readable_secrets_not() {
    let (text, secrets) = locked("pass phrase");
    let v: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(v["ypacapy"], "connections");
    assert_eq!(v["format"], FORMAT);
    assert_eq!(v["connections"][0]["host"], "pg-prod.internal");
    assert!(text.contains("pg-prod.internal"));
    for set in secrets.values() {
        for s in [&set.password, &set.session, &set.ssh].into_iter().flatten() {
            let plain = String::from_utf8_lossy(s);
            assert!(!text.contains(plain.as_ref()), "{plain} is in the file");
            assert!(!text.contains(&b64(s)), "{plain} is in the file as base64");
        }
    }
}

#[test]
// without passwords: secrets is null, the file isn't locked, and unlock asks nothing
fn no_secrets() {
    let (conns, _) = two();
    let text = write_file(&conns, None, FAST, APP, NOW).unwrap();
    let v: serde_json::Value = serde_json::from_str(&text).unwrap();
    assert_eq!(v.get("secrets"), Some(&serde_json::Value::Null));
    let p = parsed(&text);
    assert!(!p.locked);
    assert_eq!(p.conns.len(), 2);
    assert_eq!(p.unlock("anything").unwrap(), Secrets::new());
}

#[test]
// a wrong passphrase says so, in those words
fn wrong_passphrase() {
    let (text, _) = locked("pass phrase");
    assert_eq!(parsed(&text).unlock("pass phrasE").unwrap_err(), WRONG);
    assert_eq!(parsed(&text).unlock("").unwrap_err(), WRONG);
}

#[test]
// the settings are bound into the lock: a changed host, or changed locked bytes, won't open with the right passphrase
fn tampered_file_wont_open() {
    let (text, _) = locked("pass phrase");
    let moved = text.replace("pg-prod.internal", "pg-evil.internal");
    assert_ne!(moved, text);
    let p = parsed(&moved);
    assert_eq!(p.conns[0].host.as_deref(), Some("pg-evil.internal"));
    assert_eq!(p.unlock("pass phrase").unwrap_err(), WRONG);

    let v: serde_json::Value = serde_json::from_str(&text).unwrap();
    let data = v["secrets"]["data"].as_str().unwrap();
    let mut bytes = unb64(data);
    bytes[0] ^= 0x01;
    let flipped = text.replacen(data, &b64(&bytes), 1);
    assert_ne!(flipped, text);
    assert_eq!(parsed(&flipped).unlock("pass phrase").unwrap_err(), WRONG);
}

#[test]
// each export draws a fresh salt and nonce, so the same input never locks to the same bytes
fn fresh_salt_and_nonce() {
    let (a, _) = locked("pass phrase");
    let (b, _) = locked("pass phrase");
    let a: serde_json::Value = serde_json::from_str(&a).unwrap();
    let b: serde_json::Value = serde_json::from_str(&b).unwrap();
    let (a, b) = (&a["secrets"], &b["secrets"]);
    assert_eq!(a["kdf"], "argon2id");
    assert_eq!((a["m"].as_u64(), a["t"].as_u64(), a["p"].as_u64()), (Some(FAST.m as u64), Some(FAST.t as u64), Some(FAST.p as u64)));
    assert_eq!(unb64(a["salt"].as_str().unwrap()).len(), 16);
    assert_eq!(unb64(a["nonce"].as_str().unwrap()).len(), 12);
    for key in ["salt", "nonce", "data"] {
        assert_ne!(a[key], b[key], "{key} repeats");
    }
}

#[test]
// anything that isn't a ypacapy connections file is Bad, never a panic: TablePlus's export included
fn bad_files() {
    let tableplus = String::from_utf8_lossy(&[0x03, 0x01, 0x8f, 0xff, 0x00, 0x7b, 0x22, 0xc3, 0x28, 0x10, 0xfe]).into_owned();
    let not_conns = r#"{"ypacapy":"connections","format":1,"app":"0.1.9","exported":0,"connections":[{"name":7}],"secrets":null}"#;
    for text in ["", "not json", "{}", r#"{"ypacapy":"other","format":1}"#, "[]", not_conns, tableplus.as_str()] {
        assert!(matches!(read_file(text), Read::Bad), "{text:?} wasn't Bad");
    }
}

#[test]
// a file from a newer ypacapy says which version made it and imports nothing
fn newer_format() {
    let text = format!(r#"{{"ypacapy":"connections","format":{},"app":"0.3.0","exported":0,"connections":[],"secrets":null}}"#, FORMAT + 1);
    match read_file(&text) {
        Read::Newer { app } => assert_eq!(app, "0.3.0"),
        Read::Ok(_) => panic!("read as this format"),
        Read::Bad => panic!("read as Bad"),
    }
}

#[test]
// KDF costs from the file are bounded: a huge m or t, or a 0, fails at once instead of hanging the app
fn hostile_kdf_params() {
    let (text, _) = locked("pass phrase");
    for (key, value) in [("m", 4_000_000), ("t", 1000), ("p", 64), ("m", 0), ("t", 0), ("p", 0)] {
        let hostile = set_num(&text, key, value);
        let p = parsed(&hostile);
        let started = Instant::now();
        assert_eq!(p.unlock("pass phrase").unwrap_err(), WRONG, "{key} = {value}");
        assert!(started.elapsed() < Duration::from_secs(5), "{key} = {value} took {:?}", started.elapsed());
    }
}

#[test]
// a DynamoDB session token never goes into the settings, even without passwords
fn session_token_not_in_settings() {
    let c = conn("events_dyn", "dynamodb", "user = \"AKIAEXAMPLE\"\nsessionToken = \"tok-9f3e7a\"");
    let text = write_file(&[c], None, FAST, APP, NOW).unwrap();
    assert!(!text.contains("tok-9f3e7a"));
    assert!(!text.contains("sessionToken"));
}

#[test]
// already on Home: same engine and host, port, database and user; for SQLite, the same file whatever the name
fn same_target_rules() {
    let a = pg("a", "localhost", "shop_dev", "postgres", None);
    let mut b = pg("b", "localhost", "shop_dev", "postgres", Some("Elsewhere"));
    b.name = "shop on my laptop".into();
    assert!(same_target(&a, &b));
    assert!(!same_target(&a, &pg("c", "localhost", "shop_dev", "admin", None)));
    assert!(!same_target(&a, &pg("d", "localhost", "billing", "postgres", None)));
    let mut port = pg("e", "localhost", "shop_dev", "postgres", None);
    port.port = Some(5433);
    assert!(!same_target(&a, &port));
    let my = conn("f", "mysql", "host = \"localhost\"\nport = 5432\ndatabase = \"shop_dev\"\nuser = \"postgres\"");
    assert!(!same_target(&a, &my));
    // None equals None
    assert!(same_target(&conn("g", "redis", "host = \"localhost\""), &conn("h", "redis", "host = \"localhost\"")));

    let x = conn("recon", "sqlite", "file = \"~/Finance/recon.sqlite\"");
    let y = conn("recon (old)", "sqlite", "file = \"~/Finance/recon.sqlite\"");
    assert!(same_target(&x, &y));
    assert!(!same_target(&x, &conn("z", "sqlite", "file = \"~/Finance/other.sqlite\"")));
    assert!(!same_target(&x, &conn("w", "duckdb", "file = \"~/Finance/recon.sqlite\"")));
}

#[test]
// the import plan: one row per file connection in file order, with its Home twin, paths not here and new groups
fn import_plan() {
    let home = vec![pg("shop_dev", "localhost", "shop_dev", "postgres", Some("Local dev")), conn("notes", "sqlite", "file = \"~/notes.sqlite\"")];

    let mut laptop = pg("laptop", "localhost", "shop_dev", "postgres", Some("Local dev"));
    laptop.name = "shop_dev on the laptop".into();
    let staging = pg("billing_staging", "pg-staging.internal", "billing", "billing_app", Some("Staging"));
    let recon = conn("recon", "sqlite", "file = \"~/x.sqlite\"");
    let mut cms = conn("legacy_cms", "mysql", "host = \"10.0.4.12\"\nport = 3306\nuser = \"cms\"\ngroup = \"Local dev\"");
    cms.ssh = Some(tunnel("~/.ssh/legacy"));
    cms.ssl_ca = Some("~/certs/ca.pem".into());
    cms.tls_cert = Some("~/certs/client.pem".into());
    cms.tls_key = Some(String::new());
    let file = vec![laptop, staging, recon, cms];

    let gone = ["~/x.sqlite", "~/.ssh/legacy", "~/certs/ca.pem"];
    let rows = plan(&file, &home, &|p: &str| !gone.contains(&p));

    let ids: Vec<_> = rows.iter().map(|r| r.conn.id.as_str()).collect();
    assert_eq!(ids, ["laptop", "billing_staging", "recon", "legacy_cms"]);
    let dupes: Vec<_> = rows.iter().map(|r| r.dupe_of.as_deref()).collect();
    assert_eq!(dupes, [Some("shop_dev"), None, None, None]);
    let new_groups: Vec<_> = rows.iter().map(|r| r.new_group).collect();
    assert_eq!(new_groups, [false, true, false, false]);
    let missing: Vec<_> = rows.iter().map(|r| r.missing.clone()).collect();
    assert_eq!(missing[0], Vec::<String>::new());
    assert_eq!(missing[1], Vec::<String>::new());
    assert_eq!(missing[2], ["~/x.sqlite"]);
    // the key file, then the CA file; the client cert is here and an empty key path is no path
    assert_eq!(missing[3], ["~/.ssh/legacy", "~/certs/ca.pem"]);
}

#[test]
// same_target and import duplicate detection distinguish engine-specific target fields
fn same_target_engine_specific_fields() {
    // DynamoDB: endpoint, region, and awsProfile distinguish targets
    let d_base = conn("dyn_a", "dynamodb", "endpoint = \"http://localhost:8000\"\nregion = \"us-east-1\"\nawsProfile = \"dev\"");
    let d_same = conn("dyn_same", "dynamodb", "endpoint = \"http://localhost:8000\"\nregion = \"us-east-1\"\nawsProfile = \"dev\"");
    let d_endpoint = conn("dyn_ep", "dynamodb", "endpoint = \"http://localhost:8001\"\nregion = \"us-east-1\"\nawsProfile = \"dev\"");
    let d_region = conn("dyn_reg", "dynamodb", "endpoint = \"http://localhost:8000\"\nregion = \"eu-west-1\"\nawsProfile = \"dev\"");
    let d_profile = conn("dyn_prof", "dynamodb", "endpoint = \"http://localhost:8000\"\nregion = \"us-east-1\"\nawsProfile = \"prod\"");
    assert!(same_target(&d_base, &d_same));
    assert!(!same_target(&d_base, &d_endpoint));
    assert!(!same_target(&d_base, &d_region));
    assert!(!same_target(&d_base, &d_profile));

    // Elasticsearch Cloud: cloudId distinguishes deployments
    let es_a = conn("es_a", "elasticsearch", "cloudId = \"prod:dXMtZWFzdC0xLmF3cy5mb3VuZC5pbzpkZWZhdWx0\"");
    let es_same = conn("es_same", "elasticsearch", "cloudId = \"prod:dXMtZWFzdC0xLmF3cy5mb3VuZC5pbzpkZWZhdWx0\"");
    let es_b = conn("es_b", "elasticsearch", "cloudId = \"staging:ZXUtd2VzdC0xLmF3cy5mb3VuZC5pbzpkZWZhdWx0\"");
    assert!(same_target(&es_a, &es_same));
    assert!(!same_target(&es_a, &es_b));

    // Oracle TNS: descriptor distinguishes targets
    let ora_a = conn("ora_a", "oracle", "descriptor = \"(DESCRIPTION=(ADDRESS=(HOST=db1)(PORT=1521)))\"\nuser = \"app\"");
    let ora_same = conn("ora_same", "oracle", "descriptor = \"(DESCRIPTION=(ADDRESS=(HOST=db1)(PORT=1521)))\"\nuser = \"app\"");
    let ora_b = conn("ora_b", "oracle", "descriptor = \"(DESCRIPTION=(ADDRESS=(HOST=db2)(PORT=1521)))\"\nuser = \"app\"");
    assert!(same_target(&ora_a, &ora_same));
    assert!(!same_target(&ora_a, &ora_b));

    // MSSQL named instances: instance distinguishes targets on the same host
    let ms_a = conn("ms_a", "mssql", "host = \"sql.internal\"\ndatabase = \"shop\"\nuser = \"sa\"\ninstance = \"SQLEXPRESS\"");
    let ms_same = conn("ms_same", "mssql", "host = \"sql.internal\"\ndatabase = \"shop\"\nuser = \"sa\"\ninstance = \"SQLEXPRESS\"");
    let ms_b = conn("ms_b", "mssql", "host = \"sql.internal\"\ndatabase = \"shop\"\nuser = \"sa\"\ninstance = \"REPORTING\"");
    let ms_none = conn("ms_none", "mssql", "host = \"sql.internal\"\ndatabase = \"shop\"\nuser = \"sa\"");
    assert!(same_target(&ms_a, &ms_same));
    assert!(!same_target(&ms_a, &ms_b));
    assert!(!same_target(&ms_a, &ms_none));

    // Import plan flags only true twins as duplicates
    let home = vec![d_base, es_a, ora_a, ms_a];
    let file = vec![d_same, d_endpoint, d_region, d_profile, es_b, ora_b, ms_b, ms_none];
    let rows = plan(&file, &home, &|_| true);
    let dupes: Vec<_> = rows.iter().map(|r| r.dupe_of.as_deref()).collect();
    assert_eq!(dupes, [Some("dyn_a"), None, None, None, None, None, None, None]);
}

/// What a Review typed: its session token comes in as sessionToken, empty (none) told apart from left out (the file's)
#[test]
fn import_pick_takes_a_session_token() {
    let pick = |json: &str| serde_json::from_str::<ImportPick>(json).unwrap().session_token;
    assert_eq!(pick(r#"{"id":"events_dyn","sessionToken":"tok"}"#).as_deref(), Some("tok"));
    assert_eq!(pick(r#"{"id":"events_dyn","sessionToken":""}"#).as_deref(), Some(""));
    assert_eq!(pick(r#"{"id":"events_dyn"}"#), None);
}
