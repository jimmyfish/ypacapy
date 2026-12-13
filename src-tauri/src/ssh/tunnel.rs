//! A tunnel: one signed-in SSH session and the local listeners in front of it. Every connection a driver makes to a
//! listener becomes a direct-tcpip channel to the database, as the SSH server sees it; the bytes are copied both ways
//! untouched (TLS included). Dropping the tunnel stops every listener and channel and removes its socket folder.

use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr};
use std::sync::{Arc, Mutex};

use russh::client::{Handle, Msg};
use russh::Channel;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio_util::sync::CancellationToken;

use super::session::Client;
use super::socks5::{self, Socks5Door};
use crate::conns::SshTunnel;

/// "host:port", an IPv6 address in brackets
fn host_port(host: &str, port: u16) -> String {
    if host.contains(':') {
        format!("[{host}]:{port}")
    } else {
        format!("{host}:{port}")
    }
}

/// What every listener's task shares: the session to open channels on, and where to say why one was refused
#[derive(Clone)]
pub(super) struct Shared {
    session: Arc<Handle<Client>>,
    ssh_host: String,
    pub(super) stop: CancellationToken,
    /// the last channel the SSH server refused, as the sentence the person sees (Tunnel::take_refusal)
    refused: Arc<Mutex<Option<String>>>,
}

impl Shared {
    /// Copies one accepted local connection to host:port through a new channel, until either side closes or the tunnel
    /// stops. A refused channel closes the local side at once (the driver sees the connection drop) and is remembered.
    async fn pipe(self, local: impl AsyncRead + AsyncWrite + Unpin, host: String, port: u16, from: SocketAddr) {
        if let Some(channel) = self.channel(&host, port, from).await {
            self.copy(local, channel).await;
        }
    }

    /// A direct-tcpip channel to host:port, or None when the SSH server refused it: then the refusal is remembered
    /// as the sentence the person sees (Tunnel::take_refusal)
    pub(super) async fn channel(&self, host: &str, port: u16, from: SocketAddr) -> Option<Channel<Msg>> {
        let opened = self.session.channel_open_direct_tcpip(host, port.into(), from.ip().to_string(), from.port().into()).await;
        match opened {
            Ok(c) => Some(c),
            Err(e) => {
                let reason = match e {
                    russh::Error::ChannelOpenFailure(f) => match f {
                        russh::ChannelOpenFailure::ConnectFailed => "connection refused or unreachable".to_string(),
                        russh::ChannelOpenFailure::AdministrativelyProhibited => "the SSH server doesn't allow forwarding there (AllowTcpForwarding)".to_string(),
                        russh::ChannelOpenFailure::Other { reason, .. } => reason,
                        f => format!("{f:?}"),
                    },
                    e => e.to_string(),
                };
                let ssh = &self.ssh_host;
                let line = format!(
                    "The tunnel to {ssh} is up, but it couldn't reach {}: {reason}. Host and Port on General are the database as {ssh} sees it.",
                    host_port(host, port)
                );
                *self.refused.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(line);
                None
            }
        }
    }

    /// The bytes copied both ways between a local connection and its channel, until either side closes or the tunnel
    /// stops
    pub(super) async fn copy(&self, mut local: impl AsyncRead + AsyncWrite + Unpin, channel: Channel<Msg>) {
        let mut remote = channel.into_stream();
        tokio::select! {
            _ = tokio::io::copy_bidirectional(&mut local, &mut remote) => {}
            _ = self.stop.cancelled() => {}
        }
    }
}

pub struct Tunnel {
    shared: Shared,
    /// what it was opened for (the SSH tab and the database's host:port): a saved change opens a new one
    pub(super) made_for: (SshTunnel, String, u16),
    user: String,
    ssh_port: u16,
    local: SocketAddr,
    /// forward()'s listeners, one per target
    forwards: tokio::sync::Mutex<HashMap<(String, u16), SocketAddr>>,
    /// socks5()'s doors, one per target (its name lowercased)
    doors: tokio::sync::Mutex<HashMap<(String, u16), Socks5Door>>,
    /// unix_socket()'s sockets by file name, and the 0700 folder they're in once the first is made
    #[cfg(unix)]
    sockets: tokio::sync::Mutex<(Option<std::path::PathBuf>, HashMap<String, std::path::PathBuf>)>,
}

impl Tunnel {
    /// A tunnel over a signed-in session, with its listener for the database's own host:port already up
    pub(super) async fn new(session: Handle<Client>, ssh: &SshTunnel, db_host: String, db_port: u16) -> Result<Tunnel, String> {
        let shared = Shared {
            session: Arc::new(session),
            ssh_host: ssh.host.trim().to_string(),
            stop: CancellationToken::new(),
            refused: Arc::default(),
        };
        let local = listen_tcp(&shared, db_host.clone(), db_port).await?;
        Ok(Tunnel {
            shared,
            made_for: (ssh.clone(), db_host, db_port),
            user: ssh.user.trim().to_string(),
            ssh_port: ssh.port.unwrap_or(22),
            local,
            forwards: Default::default(),
            doors: Default::default(),
            #[cfg(unix)]
            sockets: Default::default(),
        })
    }

    /// 127.0.0.1:<port> whose every TCP connection is a direct-tcpip channel to the connection's own host:port
    pub fn local_addr(&self) -> SocketAddr {
        self.local
    }

    /// The same for any other host:port the SSH server can reach (Cassandra's other nodes, SQL Server's redirect); one
    /// listener per target, made on first ask and kept for the tunnel's life
    pub async fn forward(&self, host: &str, port: u16) -> Result<SocketAddr, String> {
        let mut forwards = self.forwards.lock().await;
        if let Some(a) = forwards.get(&(host.to_string(), port)) {
            return Ok(*a);
        }
        let a = listen_tcp(&self.shared, host.to_string(), port).await?;
        forwards.insert((host.to_string(), port), a);
        Ok(a)
    }

    /// A SOCKS5 door on 127.0.0.1 that lets through only CONNECTs to host:port (as the driver was given it, case
    /// aside), signed in with the door's own random username and password; each a direct-tcpip channel with the name
    /// as sent, resolved by the SSH server. For MongoDB, whose driver then checks TLS against the real name. One door
    /// per target, made on first ask and kept for the tunnel's life.
    pub async fn socks5(&self, host: &str, port: u16) -> Result<Socks5Door, String> {
        let mut doors = self.doors.lock().await;
        let key = (host.to_ascii_lowercase(), port);
        if let Some(d) = doors.get(&key) {
            return Ok(d.clone());
        }
        let d = socks5::listen(&self.shared, host.to_string(), port).await?;
        doors.insert(key, d.clone());
        Ok(d)
    }

    /// A Unix socket at <the tunnel's own 0700 temp folder>/<file_name> forwarding to the connection's host:port; its
    /// full path. PostgreSQL names it ".s.PGSQL.<port>" and gives sqlx the folder; MySQL gives it the path. Made once
    /// per file name. A socket in a folder only this user can enter: no other local user can ride the tunnel, which a
    /// 127.0.0.1 port can't promise.
    #[cfg(unix)]
    pub async fn unix_socket(&self, file_name: &str) -> Result<std::path::PathBuf, String> {
        let mut guard = self.sockets.lock().await;
        let (dir, made) = &mut *guard;
        if let Some(p) = made.get(file_name) {
            return Ok(p.clone());
        }
        let dir = match dir {
            Some(d) => d.clone(),
            None => {
                let d = std::env::temp_dir().join(format!("ypacapy-{}", crate::conns::new_id()));
                let mut b = std::fs::DirBuilder::new();
                std::os::unix::fs::DirBuilderExt::mode(&mut b, 0o700);
                b.create(&d).map_err(|e| format!("Couldn't make the tunnel's socket folder {}: {e}", d.display()))?;
                *dir = Some(d.clone());
                d
            }
        };
        let path = dir.join(file_name);
        let listener = tokio::net::UnixListener::bind(&path).map_err(|e| format!("Couldn't make the tunnel's socket {}: {e}", path.display()))?;
        let (shared, (host, port)) = (self.shared.clone(), (self.made_for.1.clone(), self.made_for.2));
        tokio::spawn(async move {
            loop {
                let accepted = tokio::select! {
                    a = listener.accept() => a,
                    _ = shared.stop.cancelled() => return,
                };
                if let Ok((sock, _)) = accepted {
                    tokio::spawn(shared.clone().pipe(sock, host.clone(), port, (Ipv4Addr::LOCALHOST, 0).into()));
                }
            }
        });
        made.insert(file_name.to_string(), path.clone());
        Ok(path)
    }

    /// "ops@bastion.shop.id", or "ops@bastion.shop.id:2222" off port 22, for messages
    pub fn label(&self) -> String {
        let at = format!("{}@{}", self.user, self.shared.ssh_host);
        if self.ssh_port == 22 {
            at
        } else {
            format!("{at}:{}", self.ssh_port)
        }
    }

    /// The sentence for the last channel the SSH server refused (the database unreachable from there), once: a driver's
    /// own error for the dropped connection says much less. Test and Connect put it in place of theirs.
    pub fn take_refusal(&self) -> Option<String> {
        self.shared.refused.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take()
    }

    /// Whether the SSH session is gone (the server hung up, keepalives went unanswered)
    pub(super) fn closed(&self) -> bool {
        self.shared.session.is_closed()
    }
}

impl Drop for Tunnel {
    fn drop(&mut self) {
        // every listener and channel task ends, and the server hears goodbye rather than a dropped socket
        self.shared.stop.cancel();
        if let Ok(rt) = tokio::runtime::Handle::try_current() {
            let session = self.shared.session.clone();
            rt.spawn(async move {
                let _ = session.disconnect(russh::Disconnect::ByApplication, "", "en").await;
            });
        }
        #[cfg(unix)]
        if let Some(dir) = self.sockets.get_mut().0.take() {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

/// A listener on 127.0.0.1 (a port the system picks) forwarding each connection to host:port
async fn listen_tcp(shared: &Shared, host: String, port: u16) -> Result<SocketAddr, String> {
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.map_err(|e| format!("Couldn't open the tunnel's local port: {e}"))?;
    let addr = listener.local_addr().map_err(|e| format!("Couldn't open the tunnel's local port: {e}"))?;
    let shared = shared.clone();
    tokio::spawn(async move {
        loop {
            let accepted = tokio::select! {
                a = listener.accept() => a,
                _ = shared.stop.cancelled() => return,
            };
            if let Ok((sock, from)) = accepted {
                let _ = sock.set_nodelay(true);
                tokio::spawn(shared.clone().pipe(sock, host.clone(), port, from));
            }
        }
    });
    Ok(addr)
}
