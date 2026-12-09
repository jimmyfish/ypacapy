//! connections.toml stays readable across versions: black-box checks of the keys a user's file holds, through serde
//! alone (toml::from_str, toml::to_string, serde_json::to_value of a Conn). They pin the file's flat shape and its key
//! names, not how Conn is laid out inside, so they hold however the struct is reorganised.

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::Conn;

/// Every engine as connections.toml names it
const ENGINES: [&str; 17] = [
    "postgres",
    "mysql",
    "mariadb",
    "sqlite",
    "mongo",
    "redis",
    "elasticsearch",
    "opensearch",
    "mssql",
    "qdrant",
    "cockroach",
    "clickhouse",
    "cassandra",
    "duckdb",
    "dynamodb",
    "supabase",
    "oracle",
];

/// A realistic [[connection]] per engine, as a user's file holds it, with the keys that engine uses. Every key here
/// must come back from to_value with the same value.
const FIXTURES: &[(&str, &str)] = &[
    (
        "postgres",
        r#"
id = "a1b2c3d4e5f60718"
name = "orders (prod)"
engine = "postgres"
host = "db.internal.example.com"
port = 5433
database = "orders"
user = "app_ro"
color = 3
group = "Production"
pinned = true
level = "strict"
protect = ["DELETE", "DROP", "TRUNCATE"]
touchId = true
unlockWindow = 300
rowLimit = 500
statementTimeout = 60
sslMode = "verify-full"
sslCa = "~/certs/prod-ca.pem"
appName = "ypacapy-ops"
connectTimeout = 20
heartbeat = false
keepHistory = false
warnBigLimit = false
warnUpdateAll = true
lastOpened = 1764950400000
createdAt = 1733414400000
"#,
    ),
    (
        "mysql",
        r#"
id = "m1"
name = "shop"
engine = "mysql"
host = "127.0.0.1"
port = 3306
database = "shop"
user = "root"
color = 2
level = "low"
sslMode = "verify-ca"
sslCa = "/etc/mysql/ca.pem"
"#,
    ),
    (
        "mariadb",
        r#"
id = "md1"
name = "capy-maria"
engine = "mariadb"
host = "localhost"
port = 3307
database = "capy"
user = "capy"
color = 4
level = "none"
sslMode = "require"
"#,
    ),
    (
        "sqlite",
        r#"
id = "s1"
name = "notes"
engine = "sqlite"
file = "~/data/notes.sqlite"
color = 5
level = "low"
protect = ["DROP"]
"#,
    ),
    (
        "mongo",
        r#"
id = "mg1"
name = "replica"
engine = "mongo"
host = "mongo-a.example.com,mongo-b.example.com"
database = "app"
user = "reader"
color = 6
level = "low"
authSource = "admin"
tls = "on"
sslCa = "~/certs/mongo-ca.pem"
tlsCert = "~/certs/mongo-client.pem"
replicaSet = "rs0"
readPref = "secondaryPreferred"
serverCheck = 120
"#,
    ),
    (
        "mongo",
        r#"
id = "mg2"
name = "atlas"
engine = "mongo"
host = "cluster0.ab1cd.mongodb.net"
user = "atlas_user"
color = 7
level = "none"
srv = true
readPref = "nearest"
"#,
    ),
    (
        "mongo",
        r#"
id = "mg3"
name = "single node"
engine = "mongo"
host = "localhost"
port = 27018
color = 1
level = "none"
direct = true
tls = "insecure"
"#,
    ),
    (
        "redis",
        r#"
id = "r1"
name = "cache"
engine = "redis"
host = "cache.example.com"
port = 6380
database = "2"
user = "default"
color = 8
level = "low"
protect = ["FLUSHALL", "DEL"]
tls = "insecure"
tlsCert = "~/certs/redis-client.pem"
keySep = "::"
scanCount = 500
"#,
    ),
    (
        "elasticsearch",
        r#"
id = "e1"
name = "logs (cloud)"
engine = "elasticsearch"
user = "elastic"
color = 2
level = "none"
cloudId = "my-deploy:ZXUtd2VzdC0xLmF3cy5mb3VuZC5pbyRhYmMkZGVm"
auth = "key"
tls = "on"
"#,
    ),
    (
        "elasticsearch",
        r#"
id = "e2"
name = "logs (proxy)"
engine = "elasticsearch"
host = "proxy.example.com"
port = 443
user = "kibana"
color = 3
level = "low"
auth = "basic"
pathPrefix = "es"
tls = "on"
sslCa = "~/certs/es-ca.pem"
"#,
    ),
    (
        "opensearch",
        r#"
id = "o1"
name = "search"
engine = "opensearch"
host = "localhost"
port = 9200
user = "admin"
color = 4
level = "none"
auth = "basic"
tls = "insecure"
pathPrefix = "os"
"#,
    ),
    (
        "qdrant",
        r#"
id = "q1"
name = "vectors"
engine = "qdrant"
host = "qdrant.example.com"
port = 6333
color = 5
level = "low"
auth = "key"
tls = "on"
pathPrefix = "qdrant"
"#,
    ),
    (
        "mssql",
        r#"
id = "ms1"
name = "erp"
engine = "mssql"
host = "sql01.corp.example.com"
database = "ERP"
user = "sa"
color = 6
level = "strict"
instance = "SQLEXPRESS"
readIntent = true
tls = "off"
"#,
    ),
    (
        "cockroach",
        r#"
id = "cr1"
name = "crdb"
engine = "cockroach"
host = "free-tier.gcp-us-central1.cockroachlabs.cloud"
port = 26257
database = "defaultdb"
user = "maxroach"
color = 7
level = "low"
sslMode = "verify-full"
sslCa = "~/.cockroach-certs/ca.crt"
tlsCert = "~/.cockroach-certs/client.maxroach.crt"
tlsKey = "~/.cockroach-certs/client.maxroach.key"
"#,
    ),
    (
        "clickhouse",
        r#"
id = "ch1"
name = "analytics"
engine = "clickhouse"
host = "ch.example.com"
database = "events"
user = "default"
color = 8
level = "none"
tls = "on"
"#,
    ),
    (
        "cassandra",
        r#"
id = "cs1"
name = "capy-cass"
engine = "cassandra"
host = "10.0.0.5"
port = 9042
database = "ks1"
user = "cassandra"
color = 1
level = "low"
datacenter = "datacenter1"
consistency = "LOCAL_QUORUM"
tls = "on"
sslCa = "~/certs/cass-ca.pem"
"#,
    ),
    (
        "duckdb",
        r#"
id = "dk1"
name = "warehouse"
engine = "duckdb"
file = "~/data/warehouse.duckdb"
color = 2
level = "none"
readOnly = true
extensions = true
"#,
    ),
    (
        "dynamodb",
        r#"
id = "dy1"
name = "aws (keys)"
engine = "dynamodb"
user = "AKIAIOSFODNN7EXAMPLE"
color = 3
level = "low"
awsAuth = "keys"
region = "eu-west-1"
strongReads = true
"#,
    ),
    (
        "dynamodb",
        r#"
id = "dy2"
name = "local"
engine = "dynamodb"
color = 4
level = "none"
awsAuth = "profile"
awsProfile = "dev"
region = "us-east-1"
endpoint = "http://localhost:8000"
strongReads = false
"#,
    ),
    (
        "supabase",
        r#"
id = "sb1"
name = "supa"
engine = "supabase"
host = "aws-0-eu-central-1.pooler.supabase.com"
port = 6543
database = "postgres"
user = "postgres.abcdefghijklmnop"
color = 5
level = "low"
sslMode = "require"
"#,
    ),
    (
        "oracle",
        r#"
id = "or1"
name = "orcl"
engine = "oracle"
host = "oracle.example.com"
port = 1521
database = "ORCLPDB1"
user = "hr"
color = 6
level = "strict"
privilege = "sysdba"
tls = "on"
"#,
    ),
    (
        "oracle",
        r#"
id = "or2"
name = "old sid"
engine = "oracle"
host = "legacy-ora"
database = "ORCL"
user = "scott"
color = 7
level = "none"
oracleSid = true
privilege = "sysoper"
descriptor = "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=legacy-ora)(PORT=1521))(CONNECT_DATA=(SID=ORCL)))"
"#,
    ),
];

/// Every readPref the app writes (src/lib/engine/mongo.ts READ_PREFS, src/lib/import/group.ts)
const READ_PREFS: [&str; 5] = ["primary", "primaryPreferred", "secondary", "secondaryPreferred", "nearest"];

/// Keys a write must never hold: the transit session token and the guard from before security levels
const NEVER_WRITTEN: [&str; 5] = ["sessionToken", "session_token", "guard", "passProtect", "pass_protect"];

/// connections.toml's outer shape: [[connection]] tables (file.rs's ConnFile), so a whole file can be read here
#[derive(Serialize, Deserialize)]
struct File {
    #[serde(default, rename = "connection")]
    connections: Vec<Conn>,
}

fn parse(text: &str) -> Conn {
    toml::from_str(text).unwrap_or_else(|e| panic!("did not load:\n{text}\n{e}"))
}

fn json_of(c: &Conn) -> Value {
    serde_json::to_value(c).expect("a Conn serialises to JSON")
}

/// A Conn written as TOML and read back
fn round_trip(c: &Conn) -> Conn {
    let text = toml::to_string(c).expect("a Conn serialises to TOML");
    toml::from_str(&text).unwrap_or_else(|e| panic!("its own TOML did not load back:\n{text}\n{e}"))
}

/// A TOML entry's keys and values, as JSON
fn keys_of(text: &str) -> Map<String, Value> {
    let table: toml::Table = toml::from_str(text).expect("fixture is TOML");
    match serde_json::to_value(table).unwrap() {
        Value::Object(m) => m,
        _ => unreachable!(),
    }
}

/// Fails unless every key of `entry` is in `got` with the same value
fn assert_keeps(label: &str, entry: &str, got: &Value) {
    for (k, want) in keys_of(entry) {
        assert_eq!(got.get(&k), Some(&want), "{label}: key `{k}` changed or went missing; got {got:#}");
    }
}

/// Fails unless the JSON and the TOML of `c` are flat: no nested table or object, as connections.toml has always been
fn assert_flat(label: &str, c: &Conn) {
    let v = json_of(c);
    let obj = v.as_object().unwrap_or_else(|| panic!("{label}: JSON is not an object: {v}"));
    assert!(obj.values().all(|x| !x.is_object()), "{label}: JSON has a nested object: {v:#}");
    let text = toml::to_string(c).unwrap();
    let table: toml::Table = toml::from_str(&text).unwrap();
    assert!(table.values().all(|x| !x.is_table()), "{label}: TOML has a nested table:\n{text}");
}

#[test]
fn every_engine_has_a_fixture_and_loads_by_name() {
    for e in ENGINES {
        assert!(FIXTURES.iter().any(|(f, _)| *f == e), "no fixture for {e}");
        let c = parse(&format!("id = \"x\"\nname = \"x\"\nengine = \"{e}\"\n"));
        assert_eq!(json_of(&c)["engine"], json!(e), "{e} doesn't write back as its own name");
    }
    for (e, text) in FIXTURES {
        assert_eq!(keys_of(text)["engine"], json!(e), "fixture labelled {e} names another engine");
    }
}

#[test]
fn each_engine_loads_its_own_keys_and_round_trips() {
    for (e, text) in FIXTURES {
        let c = parse(text);
        let v = json_of(&c);
        assert_keeps(e, text, &v);
        assert_flat(e, &c);
        assert_eq!(json_of(&round_trip(&c)), v, "{e}: TOML round trip changed it");
        // and pretty, as file.rs writes it
        let pretty = toml::to_string_pretty(&c).unwrap();
        assert_eq!(json_of(&parse(&pretty)), v, "{e}: pretty TOML round trip changed it");
    }
}

#[test]
fn a_whole_file_loads_and_writes_back() {
    let mut text = String::from("# ypacapy connections. Passwords are in the system keychain, never here.\n");
    for (_, entry) in FIXTURES {
        text.push_str("\n[[connection]]");
        text.push_str(entry);
    }
    let file: File = toml::from_str(&text).unwrap_or_else(|e| panic!("the whole file did not load: {e}\n{text}"));
    assert_eq!(file.connections.len(), FIXTURES.len());
    for (c, (e, entry)) in file.connections.iter().zip(FIXTURES) {
        assert_keeps(e, entry, &json_of(c));
    }
    let written = toml::to_string_pretty(&file).unwrap();
    let back: File = toml::from_str(&written).unwrap_or_else(|e| panic!("the written file did not load: {e}\n{written}"));
    let before: Vec<Value> = file.connections.iter().map(json_of).collect();
    let after: Vec<Value> = back.connections.iter().map(json_of).collect();
    assert_eq!(after, before);
}

#[test]
fn another_engines_keys_dont_stop_a_connection_loading() {
    // (own entry's fixture index by id, keys another engine uses); today every key loads into one struct, and an
    // engine reads only its own, so a file edited by hand or switched between engines in the dialog still opens
    let foreign: &[(&str, &str)] = &[
        ("a1b2c3d4e5f60718", "region = \"eu-west-1\"\nawsAuth = \"keys\"\nendpoint = \"http://localhost:8000\"\nconsistency = \"QUORUM\"\nreadPref = \"secondary\"\nkeySep = \":\"\nsrv = true\n"),
        ("mg1", "instance = \"SQLEXPRESS\"\nreadIntent = true\noracleSid = true\nprivilege = \"sysdba\"\nfile = \"~/x.sqlite\"\n"),
        ("dy1", "srv = true\nsslMode = \"require\"\ndatacenter = \"dc1\"\nreadOnly = true\ncloudId = \"c:abc\"\n"),
        ("s1", "datacenter = \"dc1\"\nauth = \"basic\"\nscanCount = 10\nawsProfile = \"dev\"\n"),
        ("r1", "authSource = \"admin\"\nreplicaSet = \"rs0\"\nextensions = true\ndescriptor = \"(DESCRIPTION=)\"\n"),
        ("ms1", "readPref = \"nearest\"\nstrongReads = true\npathPrefix = \"es\"\n"),
        ("dk1", "host = \"ignored.example.com\"\nport = 5432\nconsistency = \"ALL\"\ntlsKey = \"~/k.key\"\n"),
        ("or1", "readOnly = true\nserverCheck = 30\ndirect = true\n"),
    ];
    for (id, extra) in foreign {
        let (e, own) = FIXTURES.iter().find(|(_, t)| keys_of(t)["id"] == json!(id)).unwrap_or_else(|| panic!("no fixture {id}"));
        let c = parse(&format!("{own}{extra}"));
        let label = format!("{e} ({id}) with foreign keys");
        assert_keeps(&label, own, &json_of(&c));
        let back = round_trip(&c);
        assert_keeps(&label, own, &json_of(&back));
    }
}

#[test]
fn read_pref_values_write_back_as_written() {
    for rp in READ_PREFS {
        let c = parse(&format!("id = \"m\"\nname = \"m\"\nengine = \"mongo\"\nhost = \"localhost\"\nreadPref = \"{rp}\"\n"));
        assert_eq!(json_of(&c)["readPref"], json!(rp));
        let text = toml::to_string(&c).unwrap();
        assert!(text.contains(&format!("readPref = \"{rp}\"")), "readPref {rp} written as:\n{text}");
        assert_eq!(json_of(&round_trip(&c))["readPref"], json!(rp));
    }
}

#[test]
fn an_odd_read_pref_doesnt_stop_the_file_loading() {
    // today readPref is any string (db/mongo.rs trims it and reads anything else as primary): an empty or unknown one
    // from a hand edit or a newer version must not make the whole connections.toml unreadable
    for rp in ["", "fastest"] {
        let entry = format!("id = \"m\"\nname = \"m\"\nengine = \"mongo\"\nhost = \"mongo.example.com\"\nreplicaSet = \"rs0\"\nreadPref = \"{rp}\"\n");
        let c = toml::from_str::<Conn>(&entry).unwrap_or_else(|e| panic!("readPref = {rp:?} stopped it loading: {e}"));
        let v = json_of(&c);
        assert_eq!((&v["id"], &v["host"], &v["replicaSet"]), (&json!("m"), &json!("mongo.example.com"), &json!("rs0")));
        round_trip(&c);
    }
}

#[test]
fn missing_keys_default_as_today() {
    // a minimal entry writes back with only color 1 and level none added: no false flag, no empty option
    let cases: &[(&str, &str)] = &[
        ("postgres", "host = \"localhost\"\n"),
        ("mysql", "host = \"localhost\"\n"),
        ("mongo", "host = \"localhost\"\n"),
        ("redis", "host = \"localhost\"\n"),
        ("elasticsearch", "host = \"localhost\"\n"),
        ("mssql", "host = \"localhost\"\n"),
        ("cassandra", "host = \"localhost\"\n"),
        ("dynamodb", "host = \"localhost\"\n"),
        ("oracle", "host = \"localhost\"\n"),
        ("supabase", "host = \"db.abcdefghijklmnop.supabase.co\"\n"),
        ("sqlite", "file = \"~/a.sqlite\"\n"),
        ("duckdb", "file = \"~/a.duckdb\"\n"),
    ];
    for (e, extra) in cases {
        let entry = format!("id = \"min\"\nname = \"min\"\nengine = \"{e}\"\n{extra}");
        let c = parse(&entry);
        let mut want = keys_of(&entry);
        want.insert("color".into(), json!(1));
        want.insert("level".into(), json!("none"));
        assert_eq!(json_of(&c), Value::Object(want), "{e}: defaults differ from today");
        assert_eq!(json_of(&round_trip(&c)), json_of(&c), "{e}: minimal round trip changed it");
    }
    // only id, name and engine: still a connection
    for e in ENGINES {
        let c = parse(&format!("id = \"x\"\nname = \"x\"\nengine = \"{e}\"\n"));
        assert_eq!(json_of(&c), json!({ "id": "x", "name": "x", "engine": e, "color": 1, "level": "none" }), "{e}");
    }
}

#[test]
fn legacy_guard_entries_still_load() {
    // files from before security levels: `guard` (run, confirm, verify) and `passProtect`, and no `level`. file.rs's
    // read turns them into a level; a plain parse must still load them and keep everything else.
    let base = "id = \"old\"\nname = \"old\"\nengine = \"postgres\"\nhost = \"pg.example.com\"\nport = 5432\ndatabase = \"app\"\nuser = \"app\"\ncolor = 4\n";
    let legacy = [
        "guard = \"run\"\n",
        "guard = \"confirm\"\nprotect = [\"DROP\"]\n",
        "guard = \"verify\"\n",
        "guard = \"verify\"\nprotect = [\"DELETE\", \"DROP\"]\n",
        "passProtect = true\n",
        "guard = \"run\"\npassProtect = true\nprotect = [\"DROP\"]\n",
        "guard = \"confirm\"\npassProtect = true\n",
        "passProtect = false\n",
        // a file half moved: a level next to the old keys
        "guard = \"verify\"\nlevel = \"strict\"\n",
    ];
    for extra in legacy {
        let entry = format!("{base}{extra}");
        let c = parse(&entry);
        let v = json_of(&c);
        assert_keeps(extra, base, &v);
        for k in NEVER_WRITTEN {
            assert!(v.get(k).is_none(), "{extra}: JSON holds {k}: {v:#}");
        }
        let text = toml::to_string(&c).unwrap();
        assert!(!text.contains("guard") && !text.contains("passProtect") && !text.contains("pass_protect"), "{extra}: wrote an old key:\n{text}");
        assert!(text.contains("level = "), "{extra}: wrote no level:\n{text}");
        assert_keeps(extra, base, &json_of(&round_trip(&c)));
    }
}

#[test]
fn never_written_keys_stay_out() {
    // a session token sent in transit (or left in a hand-edited file) and the old guard keys load but are never written
    let entry = "id = \"dy\"\nname = \"dy\"\nengine = \"dynamodb\"\nuser = \"AKIAIOSFODNN7EXAMPLE\"\nawsAuth = \"keys\"\nregion = \"eu-west-1\"\nsessionToken = \"FwoGZXIvYXdzEXAMPLE\"\nguard = \"confirm\"\npassProtect = true\n";
    let mut all: Vec<(String, Conn)> = vec![("dynamodb with transit keys".into(), parse(entry))];
    all.extend(FIXTURES.iter().map(|(e, t)| (e.to_string(), parse(t))));
    for (label, c) in &all {
        let v = json_of(c);
        let toml_text = toml::to_string(c).unwrap();
        let pretty = toml::to_string_pretty(c).unwrap();
        for k in NEVER_WRITTEN {
            assert!(v.get(k).is_none(), "{label}: JSON holds {k}");
            assert!(!toml_text.contains(k) && !pretty.contains(k), "{label}: TOML holds {k}:\n{toml_text}");
        }
        assert!(!toml_text.contains("FwoGZXIvYXdzEXAMPLE") && !v.to_string().contains("FwoGZXIvYXdzEXAMPLE"), "{label}: the token's value leaked");
    }
    let file = File { connections: all.into_iter().map(|(_, c)| c).collect() };
    let written = toml::to_string_pretty(&file).unwrap();
    for k in NEVER_WRITTEN {
        assert!(!written.contains(k), "the whole file holds {k}");
    }
}
