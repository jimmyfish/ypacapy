//! Where an Oracle connection goes and how it signs in: the driver's settings from the connection's fields (Easy
//! Connect, a SID's descriptor or a pasted TNS descriptor; TLS's CA file as a wallet), one session signed in, and what
//! the connection says about itself when it does.

use std::net::SocketAddr;

use oracledb::{Config, Connection};

use super::*;
use crate::conns::{OraclePrivilege, TlsMode};

/// Sign in as, as Oracle names it: SYSDBA, SYSOPER
pub(super) fn privilege_word(conn: &Conn) -> Option<&'static str> {
    conn.privilege.map(|p| match p {
        OraclePrivilege::Sysdba => "SYSDBA",
        OraclePrivilege::Sysoper => "SYSOPER",
    })
}

/// What the driver connects to: a pasted TNS descriptor as written; else Easy Connect, host:port/service (tcps:// in
/// front with TLS); a SID has no Easy Connect form, so it goes in a descriptor of ypacapy's.
/// Through an SSH tunnel (T29), `via` is its local end and takes the host's and port's place. A pasted descriptor
/// isn't rewritten. TCPS goes through one too, with the certificate's host name left unchecked (see `config`).
pub(super) fn connect_string(conn: &Conn, via: Option<SocketAddr>) -> Result<String, String> {
    if let Some(d) = trimmed(&conn.descriptor) {
        if via.is_some() {
            return Err("A pasted TNS descriptor can't go through a tunnel. Use host, port and service instead.".into());
        }
        return Ok(d);
    }
    let host = trimmed(&conn.host).ok_or("Add the host, or paste a TNS descriptor.")?;
    let service = trimmed(&conn.database).ok_or(if conn.oracle_sid { "Add the SID." } else { "Add the service name, or the SID." })?;
    let tls = conn.tls_mode() != TlsMode::Off;
    let (host, port) = match via {
        Some(a) => ("127.0.0.1".to_string(), a.port()),
        None => (host, port_of(conn)),
    };
    if conn.oracle_sid {
        let protocol = if tls { "TCPS" } else { "TCP" };
        return Ok(format!("(DESCRIPTION=(ADDRESS=(PROTOCOL={protocol})(HOST={host})(PORT={port}))(CONNECT_DATA=(SID={service})))"));
    }
    // an IPv6 address goes in brackets, or its colons read as the port's
    let host = if host.contains(':') && !host.starts_with('[') { format!("[{host}]") } else { host };
    Ok(format!("{}{host}:{port}/{service}", if tls { "tcps://" } else { "" }))
}

/// The service (or SID) the query line names: the connection's own, or the one its descriptor names. The keys are
/// found in an ASCII upper-case copy, whose byte offsets are the descriptor's own whatever else it holds.
pub(super) fn service_label(conn: &Conn) -> String {
    if let Some(d) = trimmed(&conn.descriptor) {
        let flat: String = d.chars().filter(|c| !c.is_whitespace()).collect();
        let upper = flat.to_ascii_uppercase();
        for key in ["SERVICE_NAME=", "SID="] {
            if let Some(at) = upper.find(key) {
                let rest = &flat[at + key.len()..];
                return rest.split(')').next().unwrap_or("").to_string();
            }
        }
        return String::new();
    }
    trimmed(&conn.database).unwrap_or_default()
}

/// The CA file as the driver takes one: a folder with an ewallet.pem in it (certificates only: the driver trusts them
/// on top of the web's roots). A file named ewallet.pem is used where it is; any other is copied into a folder of its
/// own, named by its contents (SHA-256), under the app's own folder (paths::config_dir, the user's alone: 0700 on
/// unix), never the shared temporary folder, where another user could plant a CA at a path known ahead.
fn ca_wallet(conn: &Conn) -> Result<Option<String>, String> {
    let Some(path) = file(&conn.ssl_ca) else { return Ok(None) };
    if path.file_name().is_some_and(|n| n == "ewallet.pem") {
        if let Some(dir) = path.parent() {
            return Ok(Some(dir.to_string_lossy().into_owned()));
        }
    }
    let pem = tls::read_named(&conn.ssl_ca, "CA file")?.unwrap_or_default();
    if !String::from_utf8_lossy(&pem).contains("-----BEGIN CERTIFICATE-----") {
        return Err(tls::ca_not_pem("no certificate in it"));
    }
    use sha2::{Digest, Sha256};
    let name: String = Sha256::digest(&pem).iter().take(16).map(|b| format!("{b:02x}")).collect();
    let ready = |e: std::io::Error| format!("Couldn't ready the CA file for the Oracle driver: {e}");
    let dir = crate::paths::config_dir()?.join("oracle-ca").join(name);
    let mut make = std::fs::DirBuilder::new();
    make.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        make.mode(0o700);
    }
    make.create(&dir).map_err(ready)?;
    std::fs::write(dir.join("ewallet.pem"), &pem).map_err(ready)?;
    Ok(Some(dir.to_string_lossy().into_owned()))
}

/// The driver's settings from the connection's fields and its password. The SSH tunnel (T29) is asked for here, in
/// async code (a Test's tunnel is a task-local), before any sign-in goes to a blocking thread; the tunnel registry
/// (or the Test) keeps it open as long as sessions dial through it.
pub(super) async fn config(conn: &Conn, password: Option<String>) -> Result<Config, String> {
    let via = crate::ssh::tunnel_for(conn).await?.map(|t| t.local_addr());
    // the driver's TLS takes rustls's process-wide provider: the app's one (lib.rs), ensured for callers outside run()
    crate::tls_provider();
    let mut c = Config::default()
        .set_user(&trimmed(&conn.user).unwrap_or_default())
        .set_password(&password.unwrap_or_default())
        .set_transport_connect_timeout(Some(conn.connect_wait()))
        .set_connect_string(&connect_string(conn, via)?)
        .map_err(|e| OrErr::of(&e).to_string())?;
    // TCPS through a tunnel dials 127.0.0.1, which no certificate names: the chain is still checked, the host name
    // isn't (owner's call; ypacapy's patch to the driver, vendor/oracledb/YPACAPY-PATCH.md)
    if via.is_some() && conn.tls_mode() != TlsMode::Off {
        c = c.set_tls_ignore_host_name(true);
    }
    if let Ok(p) = c.clone().set_program("ypacapy") {
        c = p;
    }
    if let Some(p) = conn.privilege {
        c = c.set_auth_mode(match p {
            OraclePrivilege::Sysdba => oracledb::AUTH_MODE_SYSDBA,
            OraclePrivilege::Sysoper => oracledb::AUTH_MODE_SYSOPER,
        });
    }
    if let Some(w) = ca_wallet(conn)? {
        c = c.set_wallet_location(w);
    }
    Ok(c)
}

/// One session, signed in. Blocking: the TCP connect gives up after the connect timeout, but the driver has no
/// timeout for the sign-in's replies (its call timeout only starts once it's signed in), so every caller bounds the
/// whole of it from outside, or runs it where a wait is already bounded (Cancel's, the heartbeat's).
pub(super) fn dial(cfg: &Config) -> Result<Connection, OrErr> {
    oracledb::connect(cfg.clone()).map_err(OrErr::from)
}

/// One session, signed in, given up on after the connection's connect timeout; its calls give up after that long too.
/// One that signs in after the wait closes on its thread.
pub(super) async fn dial_async(cfg: &Config, conn: &Conn) -> Result<Connection, OrErr> {
    let (cfg, wait) = (cfg.clone(), conn.connect_wait());
    let go = tokio::task::spawn_blocking(move || {
        let c = dial(&cfg)?;
        c.set_call_timeout(Some(wait))?;
        Ok(c)
    });
    match tokio::time::timeout(wait, go).await {
        Ok(r) => r.map_err(joined)?,
        Err(_) => Err(OrErr::Timeout),
    }
}

/// What the connection says about itself when it signs in
pub(super) struct About {
    /// "Oracle Database 19c Enterprise Edition (19.27.0.0.0)"
    pub server: String,
    /// the user signed in: OPS
    pub user: String,
    /// the schema the session starts in: the user's, unless a logon trigger moved it
    pub schema: String,
}

/// product_component_version is readable by every user; v$version isn't
const ABOUT: &str = "select (select product from product_component_version where product like 'Oracle%' and rownum = 1), user, \
     sys_context('USERENV', 'CURRENT_SCHEMA') from dual";

/// Blocking
fn read_about(c: &Connection) -> Result<About, OrErr> {
    let r = c.query_row(ABOUT, &[])?;
    let product = r.get::<Option<String>>(0)?.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).unwrap_or_else(|| "Oracle Database".into());
    let version = c.version()?.to_string();
    Ok(About {
        server: format!("{product} ({version})"),
        user: r.get::<Option<String>>(1)?.unwrap_or_default(),
        schema: r.get::<Option<String>>(2)?.unwrap_or_default(),
    })
}

/// ABOUT on a fresh session (dial_async's: its call timeout bounds the read), in the console history; the session
/// comes back with it, or closes when the read failed
pub(super) async fn about(c: Connection) -> Result<(Connection, About), OrErr> {
    let call = async move {
        let (c, r) = tokio::task::spawn_blocking(move || {
            let r = read_about(&c);
            (c, r)
        })
        .await
        .map_err(joined)?;
        match r {
            Ok(a) => Ok((c, a)),
            Err(e) => {
                idle::drop_off(c);
                Err(e)
            }
        }
    };
    console::sent(ABOUT).run(call, |_| "1 row".into(), |e: &OrErr| e.to_string()).await
}
