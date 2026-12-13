//! The SSH tab's part of a connection (T29), written against the contract: the [ssh] sub-table in connections.toml,
//! its defaults, which connections tunnel (Conn::tunnels), and the keychain item that holds the SSH secret.

use super::*;
use crate::keychain;

/// A connection of `engine` as connections.toml holds it, with `extra` top-level keys and an optional [ssh] table
fn conn(engine: &str, extra: &str, ssh: Option<&str>) -> Conn {
    let mut toml = format!("id = \"t29\"\nname = \"through the bastion\"\nengine = \"{engine}\"\n{extra}\n");
    if let Some(ssh) = ssh {
        toml.push_str("\n[ssh]\n");
        toml.push_str(ssh);
        toml.push('\n');
    }
    toml::from_str(&toml).unwrap_or_else(|e| panic!("{engine}: {e}\n{toml}"))
}

/// The [ssh] table of a serialized Conn, or None when it has none
fn ssh_table(c: &Conn) -> Option<toml::Table> {
    let written = toml::to_string(c).unwrap();
    let table: toml::Table = toml::from_str(&written).unwrap();
    table.get("ssh").map(|v| v.as_table().expect("ssh is a sub-table").clone())
}

const FULL: &str = r#"enabled = true
host = "bastion.shop.id"
port = 2222
user = "ops"
auth = "key"
keyFile = "~/.ssh/id_ed25519"
configHost = "bastion"
"#;

const ON: &str = "enabled = true\nhost = \"bastion.shop.id\"\nuser = \"ops\"\n";

#[test]
fn an_ssh_table_reads_every_field() {
    let c = conn("postgres", "host = \"db.internal\"\nport = 5432", Some(FULL));
    let s = c.ssh.as_ref().expect("the [ssh] table");
    assert!(s.enabled);
    assert_eq!(s.host, "bastion.shop.id");
    assert_eq!(s.port, Some(2222));
    assert_eq!(s.user, "ops");
    assert_eq!(s.auth, SshAuth::Key);
    assert_eq!(s.key_file.as_deref(), Some("~/.ssh/id_ed25519"));
    assert_eq!(s.config_host.as_deref(), Some("bastion"));
}

#[test]
fn an_ssh_table_round_trips() {
    for auth in ["key", "password", "agent"] {
        let table = FULL.replace("auth = \"key\"", &format!("auth = \"{auth}\""));
        let c = conn("postgres", "host = \"db.internal\"", Some(&table));
        let written = toml::to_string(&c).unwrap();
        let back: Conn = toml::from_str(&written).unwrap_or_else(|e| panic!("{e}\n{written}"));
        assert_eq!(back.ssh, c.ssh, "{auth}");
        // and writing it again gives the same file text
        assert_eq!(toml::to_string(&back).unwrap(), written, "{auth}");
        // the file's key names, camelCase like the rest of connections.toml
        let t = ssh_table(&c).unwrap();
        assert_eq!(t.get("auth").and_then(|v| v.as_str()), Some(auth));
        assert_eq!(t.get("keyFile").and_then(|v| v.as_str()), Some("~/.ssh/id_ed25519"));
        assert_eq!(t.get("configHost").and_then(|v| v.as_str()), Some("bastion"));
        assert_eq!(t.get("port").and_then(|v| v.as_integer()), Some(2222));
        assert_eq!(t.get("enabled").and_then(|v| v.as_bool()), Some(true));
    }
}

#[test]
fn the_auth_values() {
    for (text, want) in [("key", SshAuth::Key), ("password", SshAuth::Password), ("agent", SshAuth::Agent)] {
        let c = conn("mysql", "", Some(&format!("{ON}auth = \"{text}\"")));
        assert_eq!(c.ssh.unwrap().auth, want, "{text}");
    }
}

#[test]
fn missing_keys_take_their_defaults() {
    let c = conn("postgres", "", Some("host = \"bastion.shop.id\"\nuser = \"ops\""));
    let s = c.ssh.as_ref().unwrap();
    assert!(!s.enabled, "no enabled = the Tunnel box is off");
    assert_eq!(s.port, None, "no port = 22, kept as None");
    assert_eq!(s.auth, SshAuth::Key, "no auth = key file");
    assert_eq!(s.key_file, None);
    assert_eq!(s.config_host, None);
    // and they aren't written back as empty keys
    let t = ssh_table(&c).unwrap();
    for absent in ["port", "keyFile", "configHost"] {
        assert!(!t.contains_key(absent), "{absent} isn't written when unset");
    }
    assert_eq!(t.get("host").and_then(|v| v.as_str()), Some("bastion.shop.id"));
    assert_eq!(t.get("user").and_then(|v| v.as_str()), Some("ops"));
}

#[test]
fn a_connection_without_ssh_writes_no_ssh_key() {
    let c = conn("postgres", "host = \"db.internal\"", None);
    assert_eq!(c.ssh, None);
    assert_eq!(ssh_table(&c), None);
    let written = toml::to_string(&c).unwrap();
    assert!(!written.contains("ssh"), "no ssh key at all:\n{written}");
}

#[test]
fn a_tunnel_that_is_off_keeps_its_settings() {
    let c = conn("postgres", "", Some(&FULL.replace("enabled = true", "enabled = false")));
    let back: Conn = toml::from_str(&toml::to_string(&c).unwrap()).unwrap();
    let s = back.ssh.unwrap();
    assert!(!s.enabled);
    assert_eq!(s.host, "bastion.shop.id");
    assert_eq!(s.key_file.as_deref(), Some("~/.ssh/id_ed25519"));
}

// ---------- Conn::tunnels ----------

/// Every network engine that can go through one tunnel (decision 5: all but files, DynamoDB and MongoDB SRV)
const TUNNELS: [&str; 14] = [
    "postgres",
    "mysql",
    "mariadb",
    "mongo",
    "redis",
    "elasticsearch",
    "opensearch",
    "mssql",
    "qdrant",
    "cockroach",
    "clickhouse",
    "cassandra",
    "supabase",
    "oracle",
];

#[test]
fn tunnels_when_enabled_on_a_network_engine() {
    for engine in TUNNELS {
        assert!(conn(engine, "", Some(ON)).tunnels(), "{engine} with the tunnel on");
    }
}

#[test]
fn does_not_tunnel_when_off_or_missing() {
    let off = ON.replace("enabled = true", "enabled = false");
    for engine in TUNNELS {
        assert!(!conn(engine, "", Some(&off)).tunnels(), "{engine} with the tunnel off");
        assert!(!conn(engine, "", None).tunnels(), "{engine} without an [ssh] table");
    }
    // a table with no enabled key is off
    assert!(!conn("postgres", "", Some("host = \"bastion.shop.id\"\nuser = \"ops\"")).tunnels());
}

#[test]
fn files_and_dynamodb_never_tunnel() {
    assert!(!conn("sqlite", "file = \"~/data/app.db\"", Some(ON)).tunnels());
    assert!(!conn("duckdb", "file = \"~/data/warehouse.duckdb\"", Some(ON)).tunnels());
    assert!(!conn("dynamodb", "region = \"ap-southeast-1\"", Some(ON)).tunnels());
    assert!(!conn("dynamodb", "endpoint = \"http://localhost:8000\"", Some(ON)).tunnels());
}

#[test]
fn mongo_tunnels_only_without_srv() {
    assert!(!conn("mongo", "host = \"cluster0.abcde.mongodb.net\"\nsrv = true", Some(ON)).tunnels());
    assert!(conn("mongo", "host = \"mongo-1.internal\"\nport = 27017", Some(ON)).tunnels());
    assert!(conn("mongo", "host = \"mongo-1.internal\"\nsrv = false", Some(ON)).tunnels());
}

#[test]
fn elasticsearch_with_a_cloud_id_still_tunnels() {
    // decision 5: the host comes from the Cloud ID, and that's allowed
    assert!(conn("elasticsearch", "cloudId = \"prod:ZXhhbXBsZS5jb20kYWJjJGRlZg==\"", Some(ON)).tunnels());
}

// ---------- keychain ----------

#[test]
fn a_connection_owns_an_ssh_secret() {
    let [password, session, ssh] = keychain::secret_accounts("abc");
    assert_eq!(password, keychain::conn_account("abc"));
    assert_eq!(session, keychain::session_account("abc"));
    assert_eq!(ssh, keychain::ssh_account("abc"));
    assert_eq!(ssh, "connection:abc.ssh");
    assert_ne!(ssh, password);
    assert_ne!(ssh, session);
    // another connection's is its own
    assert_ne!(keychain::ssh_account("abd"), ssh);
    assert!(keychain::secret_accounts("abd").iter().all(|a| a != &ssh));
}
