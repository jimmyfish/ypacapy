//! A connection as connections.toml stores it (Conn), its settings' types, and what each one means when missing.

use serde::{Deserialize, Serialize};

use super::Engine;
use crate::keychain;

/// Elasticsearch and OpenSearch: how ypacapy signs in. Missing = basic (a user and password), or none without a user.
/// Qdrant: key (sent as api-key) or none; missing = key when one is in the keychain.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "lowercase")]
pub enum SearchAuth {
    Basic,
    /// an API key, as Elasticsearch gives it encoded (base64 of id:key); kept in the keychain like a password
    Key,
    None,
}

/// DynamoDB: how ypacapy signs in to AWS. Missing = profile.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "lowercase")]
pub enum AwsAuth {
    /// a profile in ~/.aws (SSO, assume-role and credential_process all come from aws-config)
    #[default]
    Profile,
    /// an access key ID (`user`) and secret access key (the keychain password), and a session token when there is one
    Keys,
}

/// Oracle's Sign in as: SYSDBA or SYSOPER, for a user granted it. Missing = a normal user.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "lowercase")]
pub enum OraclePrivilege {
    Sysdba,
    Sysoper,
}

/// A connection's TLS: off, on, or on without checking the certificate. Missing: Conn::tls_mode.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "lowercase")]
pub enum TlsMode {
    Off,
    On,
    /// on, without checking the server's certificate or host name
    Insecure,
}

/// Cassandra: the consistency level of every request, as CQL names it. Missing = LocalOne.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Consistency {
    #[default]
    LocalOne,
    LocalQuorum,
    One,
    Quorum,
    All,
}

/// SSH tab: how ypacapy signs in to the SSH server. Missing = a key file.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "lowercase")]
pub enum SshAuth {
    /// key_file, unlocked with the passphrase in the keychain (ssh_account) when it has one
    #[default]
    Key,
    /// the SSH password, in the keychain (ssh_account)
    Password,
    /// whatever keys the SSH agent at SSH_AUTH_SOCK holds; nothing in the keychain
    Agent,
}

/// SSH tab: one tunnel per connection, through one SSH server
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct SshTunnel {
    /// the Tunnel checkbox; off keeps the settings below but connects directly
    #[serde(default)]
    pub enabled: bool,
    pub host: String,
    /// missing = 22
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub port: Option<u16>,
    pub user: String,
    #[serde(default)]
    pub auth: SshAuth,
    /// key file path as typed ("~/.ssh/id_ed25519"); used when auth = key
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub key_file: Option<String>,
    /// the ~/.ssh/config Host entry the fields were filled from, shown in the Host entry picker; display only
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub config_host: Option<String>,
}

/// A connection's security level, picked in its Options or the tabs bar. None runs every statement;
/// Low asks to confirm the statements in `protect`; Strict asks for the passphrase for them (or Touch ID
/// when the connection allows it) and needs a passphrase set. A connection that never had one is None,
/// the same as DEFAULT_LEVEL in src/types.ts.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "lowercase")]
pub enum SecurityLevel {
    #[default]
    None,
    Low,
    Strict,
}

/// connections.toml before security levels: the write guard. Turned into a level when read, never written.
#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum LegacyGuard {
    Run,
    Confirm,
    Verify,
}

/// SSL for PostgreSQL and MySQL, named as libpq names it. Missing = prefer.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "kebab-case")]
pub enum SslMode {
    Disable,
    #[default]
    Prefer,
    Require,
    VerifyCa,
    VerifyFull,
}

/// Supabase: which way a connection reaches the project's database, read off its host and port (Conn::supabase_way)
// in TypeScript (src/bindings/SupabaseWay.ts) each way is its label (SupabaseWay::label)
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum SupabaseWay {
    /// Supavisor on 5432: a server connection per client for as long as it stays, so a session behaves as usual
    #[cfg_attr(test, ts(rename = "Session pooler"))]
    Session,
    /// Supavisor on 6543: each transaction may get another server connection, so nothing set in a session carries
    /// over and named prepared statements don't survive
    #[cfg_attr(test, ts(rename = "Transaction pooler"))]
    Transaction,
    /// db.<ref>.supabase.co, the database itself (IPv6 only unless the project bought the IPv4 add-on)
    #[cfg_attr(test, ts(rename = "direct"))]
    Direct,
}

impl SupabaseWay {
    /// How Test words it: "PostgreSQL 17.6 on Supabase, Session pooler"
    pub fn label(self) -> &'static str {
        match self {
            SupabaseWay::Session => "Session pooler",
            SupabaseWay::Transaction => "Transaction pooler",
            SupabaseWay::Direct => "direct",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Conn {
    pub id: String,
    pub name: String,
    pub engine: Engine,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub host: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub port: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub database: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub user: Option<String>,
    /// SQLite: the database file, opened in place
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub file: Option<String>,
    /// 1..8, the tile colour (src/lib/connColors.ts)
    #[serde(default = "one")]
    pub color: u8,
    /// Home groups connections under this name; missing = ungrouped
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub group: Option<String>,
    /// Home shows it in Pinned, above every group, whatever group it's in
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
    #[serde(default)]
    pub level: SecurityLevel,
    /// Before security levels: the write guard and Protect with passphrase. Reading turns them into
    /// `level` and drops them (migrate_legacy writes that back); never written.
    #[serde(default, skip_serializing)]
    #[cfg_attr(test, ts(skip))]
    pub guard: Option<LegacyGuard>,
    #[serde(default, skip_serializing)]
    #[cfg_attr(test, ts(skip))]
    pub pass_protect: bool,
    /// Low and Strict: the statements they ask about; missing = every kind
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub protect: Option<Vec<String>>,
    /// Strict: Touch ID may stand in for the passphrase
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub touch_id: bool,
    /// Strict: seconds this connection stays unlocked after the passphrase; missing or 0 asks every time
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub unlock_window: Option<u32>,
    /// Options tab. Each one missing = the value in Settings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub row_limit: Option<u32>,
    /// seconds
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub statement_timeout: Option<u32>,
    /// SSL tab (PostgreSQL and MySQL)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub ssl_mode: Option<SslMode>,
    /// CA certificate file, for verify-ca and verify-full
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub ssl_ca: Option<String>,
    /// Advanced tab. PostgreSQL application_name; missing = "ypacapy"
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub app_name: Option<String>,
    /// seconds to wait for a connection; missing = 15
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub connect_timeout: Option<u32>,
    /// missing = Settings > Queries > Connection heartbeat
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub heartbeat: Option<bool>,
    /// missing = Settings > Queries > Keep query history; false keeps this connection's runs out of history
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub keep_history: Option<bool>,
    /// SQL: warn before a query that can return more than 100 rows (guard::Warning::BigLimit);
    /// missing = Settings > Security > Warnings (on by default)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub warn_big_limit: Option<bool>,
    /// SQL: warn before an UPDATE without WHERE (guard::Warning::UpdateAll); missing = Settings > Security > Warnings
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub warn_update_all: Option<bool>,
    /// MongoDB: the database the user is defined in; missing = admin
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub auth_source: Option<String>,
    /// MongoDB: host is a DNS seed list name (mongodb+srv), so there is no port
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub srv: bool,
    /// TLS for the engines that aren't on a sqlx pool (MongoDB, Redis, SQL Server, the HTTP engines, Cassandra); the
    /// CA file is ssl_ca. Redis: on is rediss://. ClickHouse: on moves the default port to 8443.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub tls: Option<TlsMode>,
    /// MongoDB: a PEM file with the client certificate and its key, for X.509 sign-in. Redis: the same file,
    /// when the server asks for a client certificate. CockroachDB: the client certificate (client.<user>.crt),
    /// for a cluster that signs users in with certificates; its key is tls_key
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub tls_cert: Option<String>,
    /// CockroachDB: the client certificate's key (client.<user>.key); missing = the key is in tls_cert's file
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub tls_key: Option<String>,
    /// MongoDB: the replica set name; missing = read from the server
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub replica_set: Option<String>,
    /// MongoDB read preference: primary, primaryPreferred, secondary, secondaryPreferred, nearest; missing = primary
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    #[cfg_attr(test, ts(type = "\"primary\" | \"primaryPreferred\" | \"secondary\" | \"secondaryPreferred\" | \"nearest\""))]
    pub read_pref: Option<String>,
    /// MongoDB: talk to this host only, not the rest of its replica set
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub direct: bool,
    /// MongoDB: seconds between the driver's hello to each host while connected; missing = 60. The driver
    /// cannot stop checking, so this only makes it rarer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub server_check: Option<u32>,
    /// Redis: the tree puts keys into folders on this; missing = ":", empty = every key flat
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub key_sep: Option<String>,
    /// Redis: about this many keys per SCAN call when the tree reads keys; missing = 1000
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub scan_count: Option<u32>,
    /// Elasticsearch: an Elastic Cloud deployment's Cloud ID, in place of the host and port
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub cloud_id: Option<String>,
    /// Elasticsearch, OpenSearch and Qdrant: how to sign in
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub auth: Option<SearchAuth>,
    /// Elasticsearch, OpenSearch and Qdrant behind a proxy on a sub-path: every request goes under it (/es)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub path_prefix: Option<String>,
    /// SQL Server: a named instance (SQLEXPRESS); without a port, SQL Server Browser (UDP 1434) gives its port
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub instance: Option<String>,
    /// SQL Server: ApplicationIntent=ReadOnly, so an Always On listener sends the connection to a readable secondary
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub read_intent: bool,
    /// Cassandra: the datacenter reads and writes go to; missing = the one the first node is in
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub datacenter: Option<String>,
    /// Cassandra: the consistency level of every request; missing = LOCAL_ONE
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub consistency: Option<Consistency>,
    /// DuckDB: open the file read only (access_mode=read_only), so another process may hold it too
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub read_only: bool,
    /// Oracle: `database` is a SID, not a service name (older databases; a pluggable database has a service name)
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub oracle_sid: bool,
    /// Oracle: a TNS descriptor pasted whole, "(DESCRIPTION=…)". Connecting uses it as written (its retry and security
    /// settings stay); host, port and the service are read from it for the dialog. Missing = host, port and service.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub descriptor: Option<String>,
    /// Oracle: Sign in as; missing = a normal user
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub privilege: Option<OraclePrivilege>,
    /// DuckDB: let DuckDB download and load the extensions a query needs on its own (autoinstall and autoload of
    /// known extensions); off = an INSTALL or LOAD typed and asked about by the guard, nothing else
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub extensions: bool,
    /// DynamoDB: sign in with a profile in ~/.aws or with access keys; missing = profile
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub aws_auth: Option<AwsAuth>,
    /// DynamoDB: the profile's name in ~/.aws; missing or empty = "default"
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub aws_profile: Option<String>,
    /// DynamoDB: the AWS region; missing or empty with a profile = the profile's own region (keys need one)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub region: Option<String>,
    /// DynamoDB: DynamoDB Local's or LocalStack's URL (http://localhost:8000); missing = AWS itself
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub endpoint: Option<String>,
    /// DynamoDB: reads are strongly consistent unless the query line says otherwise; missing = eventually consistent
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub strong_reads: Option<bool>,
    /// SSH tab: the tunnel this connection goes through; missing = none
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub ssh: Option<SshTunnel>,
    /// ms since the epoch
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub last_opened: Option<i64>,
    /// ms since the epoch; missing on connections saved before it was recorded
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub created_at: Option<i64>,
}

fn one() -> u8 {
    1
}

impl Conn {
    /// What to protect: the kinds its engine's What to protect lists (Engine::vocab) that its list keeps, in that
    /// order; every one when the list was never changed. A kind the engine doesn't list asks whatever this holds
    /// (guard::Vocab::asks).
    pub fn protect_list(&self) -> Vec<&'static str> {
        self.engine.vocab().kinds().filter(|k| self.protect.as_ref().is_none_or(|l| l.iter().any(|x| x == k))).collect()
    }

    /// Its TLS: its own choice, else its engine's, as the connection dialog shows it (lib/engine/*.ts tlsDefault).
    /// What missing means is each engine's own: MongoDB on for an SRV record (Atlas requires it) or a CA or client
    /// certificate file; ClickHouse on for its HTTPS port 8443 or either file; Oracle on for its TCPS port 2484; SQL
    /// Server (Encrypt) on, and its off still encrypts the sign-in; the rest off.
    pub fn tls_mode(&self) -> TlsMode {
        let set = |f: &Option<String>| f.as_deref().is_some_and(|f| !f.trim().is_empty());
        self.tls.unwrap_or(match self.engine {
            Engine::Mssql => TlsMode::On,
            Engine::Mongo if self.srv || set(&self.ssl_ca) || set(&self.tls_cert) => TlsMode::On,
            Engine::Clickhouse if self.port == Some(8443) || set(&self.ssl_ca) || set(&self.tls_cert) => TlsMode::On,
            Engine::Oracle if self.port == Some(2484) => TlsMode::On,
            _ => TlsMode::Off,
        })
    }

    /// Whether this connection's runs go to history: its own choice, else Settings > Queries > Keep query history.
    pub fn keeps_history(&self, settings: &crate::settings::SettingsState) -> bool {
        self.keep_history.unwrap_or_else(|| settings.enforced().keep_history)
    }

    /// How long connecting may take: its own Connect timeout, else 15 s
    pub fn connect_wait(&self) -> std::time::Duration {
        std::time::Duration::from_secs(self.connect_timeout.filter(|s| *s > 0).map(u64::from).unwrap_or(15))
    }

    /// Rows a run reads at most where ypacapy adds the limit: its own Row limit, else Settings > Queries (100).
    pub fn row_limit(&self, settings: &crate::settings::SettingsState) -> u64 {
        self.row_limit.map(u64::from).unwrap_or_else(|| settings.enforced().row_limit)
    }

    /// Seconds a statement may run, 0 for as long as it takes: its own Statement timeout, else Settings (30).
    pub fn timeout_s(&self, settings: &crate::settings::SettingsState) -> u64 {
        self.statement_timeout.map(u64::from).unwrap_or_else(|| settings.enforced().statement_timeout)
    }

    /// Whether a query that can return more than 100 rows asks first: its own choice, else Settings (on).
    pub fn warns_big_limit(&self, settings: &crate::settings::SettingsState) -> bool {
        self.warn_big_limit.unwrap_or_else(|| settings.enforced().warn_big_limit)
    }

    /// Whether an UPDATE without WHERE asks first: its own choice, else Settings (on).
    pub fn warns_update_all(&self, settings: &crate::settings::SettingsState) -> bool {
        self.warn_update_all.unwrap_or_else(|| settings.enforced().warn_update_all)
    }

    /// Supabase: how this connection reaches the database, from the host and its port (its own, else 5432). A pooler
    /// host (*.pooler.supabase.com) on 6543 is the Transaction pooler and on any other port the Session pooler;
    /// db.<ref>.supabase.co is the direct connection. None for any other engine, and for any other host (a
    /// self-hosted Supabase), which is plain PostgreSQL as far as ypacapy can tell.
    pub fn supabase_way(&self) -> Option<SupabaseWay> {
        if self.engine != Engine::Supabase {
            return None;
        }
        let host = self.host.as_deref().unwrap_or("").trim().to_ascii_lowercase();
        let port = self.port.unwrap_or(self.engine.default_port());
        if host.ends_with(".pooler.supabase.com") {
            return Some(if port == 6543 { SupabaseWay::Transaction } else { SupabaseWay::Session });
        }
        let project = host.strip_prefix("db.").and_then(|h| h.strip_suffix(".supabase.co"));
        project.filter(|r| !r.is_empty() && r.chars().all(|c| c.is_ascii_alphanumeric())).map(|_| SupabaseWay::Direct)
    }

    /// Whether connecting goes through its SSH tunnel: the Tunnel box ticked, on an engine that can. A file (SQLite,
    /// DuckDB) has nothing to tunnel, DynamoDB is AWS's HTTPS API, and MongoDB's SRV record names hosts the tunnel
    /// can't know in advance; those connect directly whatever the SSH tab holds.
    pub fn tunnels(&self) -> bool {
        let able = !self.engine.file_based() && self.engine != Engine::Dynamodb && !(self.engine == Engine::Mongo && self.srv);
        able && self.ssh.as_ref().is_some_and(|s| s.enabled)
    }

    /// Supabase's Transaction pooler: a SET lasts only for the run it's in, and there's no backend to cancel
    pub fn tx_pooler(&self) -> bool {
        self.supabase_way() == Some(SupabaseWay::Transaction)
    }
}

/// DynamoDB with keys: the session token to sign in with. The ephemeral one scoped for Test (before Save) when it
/// isn't empty, else the one Save put in the keychain; None when there is neither (long-term keys need none).
pub async fn session_token_for(conn: &Conn) -> Result<Option<String>, String> {
    if let Some(t) = super::SESSION_TOKEN.try_with(Clone::clone).ok().flatten().filter(|t| !t.is_empty()) {
        return Ok(Some(t));
    }
    if conn.id.is_empty() {
        return Ok(None);
    }
    Ok(keychain::get_string(&keychain::session_account(&conn.id)).await?.filter(|t| !t.is_empty()))
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

pub fn new_id() -> String {
    let mut b = [0u8; 8];
    getrandom::fill(&mut b).expect("system RNG failed");
    b.iter().map(|x| format!("{x:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conns::sample as conn;

    #[test]
    fn protect_list_defaults_to_every_kind_in_order() {
        // SQLite's own kinds: no TRUNCATE, no GRANT
        assert_eq!(conn(true, None).protect_list(), ["INSERT", "UPDATE", "DELETE", "ALTER", "DROP", "CREATE"]);
        assert_eq!(conn(true, Some(&["DROP", "DELETE", "NOPE"])).protect_list(), vec!["DELETE", "DROP"]);
        // a kind SQLite's What to protect doesn't list isn't on it, ticked or not: it always asks
        assert_eq!(conn(true, Some(&["REPLACE", "DROP"])).protect_list(), vec!["DROP"]);
    }

    #[test]
    fn keep_history_overrides_settings_only_when_set() {
        let app = |on: bool| crate::settings::SettingsState::new(serde_json::json!({ "keepHistory": on }));
        let none = crate::settings::SettingsState::default();
        assert!(conn(false, None).keeps_history(&none));
        assert!(!conn(false, None).keeps_history(&app(false)));
        let off = Conn { keep_history: Some(false), ..conn(false, None) };
        assert!(!off.keeps_history(&app(true)));
        let on = Conn { keep_history: Some(true), ..conn(false, None) };
        assert!(on.keeps_history(&app(false)));
    }

    #[test]
    fn tls_without_a_choice_follows_the_engine_as_the_dialog_shows_it() {
        let c = |engine, port, ssl_ca: Option<&str>| Conn { engine, port, ssl_ca: ssl_ca.map(str::to_string), ..conn(false, None) };
        let on = |c: Conn| c.tls_mode() == TlsMode::On;
        // ClickHouse: its HTTPS port or a certificate file
        assert!(on(c(Engine::Clickhouse, Some(8443), None)));
        assert!(on(c(Engine::Clickhouse, Some(8123), Some("/ca.pem"))));
        assert!(!on(c(Engine::Clickhouse, Some(8123), None)));
        // Oracle: its TCPS port
        assert!(on(c(Engine::Oracle, Some(2484), None)));
        assert!(!on(c(Engine::Oracle, Some(1521), None)));
        // a file path of only spaces isn't a file
        assert!(!on(c(Engine::Mongo, None, Some("  "))));
        assert!(on(c(Engine::Mongo, None, Some("/ca.pem"))));
        // its own choice wins
        assert!(!on(Conn { tls: Some(TlsMode::Off), ..c(Engine::Oracle, Some(2484), None) }));
    }

    #[tokio::test]
    async fn session_token_scope_supplies_ephemeral_token() {
        let mut c = conn(false, None);
        c.id.clear();
        assert_eq!(session_token_for(&c).await.unwrap(), None);
        let got = crate::conns::session_token_scope(Some("tok-123".into()), session_token_for(&c)).await.unwrap();
        assert_eq!(got.as_deref(), Some("tok-123"));
        let empty = crate::conns::session_token_scope(Some(String::new()), session_token_for(&c)).await.unwrap();
        assert_eq!(empty, None);
    }
}
