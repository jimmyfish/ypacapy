//! ~/.ssh/config's Host entries, for the SSH tab's Host entry picker: each plain alias with the HostName, Port, User
//! and IdentityFile ssh would use for it. Only read to fill the fields; connecting never reads the file.

use serde::Serialize;

/// One Host entry: an alias and what it stands for
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct SshConfigHost {
    pub alias: String,
    /// HostName, else the alias itself (what ssh dials)
    pub host_name: String,
    pub port: Option<u16>,
    pub user: Option<String>,
    /// the first IdentityFile, as written ("~/.ssh/id_ed25519")
    pub identity_file: Option<String>,
}

/// A value without the quotes ssh allows around it
fn unquote(v: &str) -> &str {
    v.strip_prefix('"').and_then(|v| v.strip_suffix('"')).unwrap_or(v)
}

/// The Host entries of a config file's text. Keywords are case-insensitive, `Key value` or `Key=value`. `Host a b` is
/// two entries; a pattern (`*`, `?`, `!`) isn't a host to pick and is left out. Match blocks and settings before the
/// first Host are skipped. Within an entry the first value of a keyword wins, as in ssh; an alias in two Host blocks
/// is one entry, the first block's values first.
pub fn parse(text: &str) -> Vec<SshConfigHost> {
    let mut hosts: Vec<SshConfigHost> = Vec::new();
    // the entries the current Host block fills (indexes into hosts); empty in a Match block or before any Host
    let mut block: Vec<usize> = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let split = line.find(|c: char| c.is_whitespace() || c == '=').unwrap_or(line.len());
        let (key, rest) = line.split_at(split);
        let rest = rest.trim_start();
        let value = rest.strip_prefix('=').unwrap_or(rest).trim();
        match key.to_ascii_lowercase().as_str() {
            "host" => {
                block.clear();
                for alias in value.split_whitespace().map(unquote) {
                    if alias.is_empty() || alias.contains(['*', '?', '!']) {
                        continue;
                    }
                    let at = hosts.iter().position(|h| h.alias == alias).unwrap_or_else(|| {
                        hosts.push(SshConfigHost { alias: alias.to_string(), host_name: String::new(), port: None, user: None, identity_file: None });
                        hosts.len() - 1
                    });
                    block.push(at);
                }
            }
            "match" => block.clear(),
            k @ ("hostname" | "port" | "user" | "identityfile") => {
                let value = unquote(value);
                for &i in &block {
                    let h = &mut hosts[i];
                    match k {
                        "hostname" if h.host_name.is_empty() => h.host_name = value.to_string(),
                        "port" if h.port.is_none() => h.port = value.parse().ok(),
                        "user" if h.user.is_none() => h.user = Some(value.to_string()),
                        "identityfile" if h.identity_file.is_none() => h.identity_file = Some(value.to_string()),
                        _ => {}
                    }
                }
            }
            _ => {}
        }
    }
    for h in &mut hosts {
        if h.host_name.is_empty() {
            h.host_name = h.alias.clone();
        }
    }
    hosts
}

/// ~/.ssh/config's entries; no file means none
pub fn read() -> Result<Vec<SshConfigHost>, String> {
    match std::fs::read_to_string(crate::paths::expand_tilde("~/.ssh/config")) {
        Ok(t) => Ok(parse(&t)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(format!("Couldn't read ~/.ssh/config: {e}")),
    }
}
