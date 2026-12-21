//! What a tunnel's listeners (TCP forwards, Unix sockets, SOCKS5 doors) share: the SSH session, cancellation token,
//! channel opener with refusal tracking, and bidirectional byte pump.

use std::net::SocketAddr;
use std::sync::{Arc, Mutex};

use russh::client::{Handle, Msg};
use russh::Channel;
use tokio::io::{AsyncRead, AsyncWrite};
use tokio_util::sync::CancellationToken;

use super::session::Client;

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
    pub(super) session: Arc<Handle<Client>>,
    pub(super) ssh_host: String,
    pub(super) stop: CancellationToken,
    /// the last channel the SSH server refused, as the sentence the person sees (Tunnel::take_refusal)
    pub(super) refused: Arc<Mutex<Option<String>>>,
}

impl Shared {
    pub(super) fn new(session: Handle<Client>, ssh_host: String) -> Self {
        Shared { session: Arc::new(session), ssh_host, stop: CancellationToken::new(), refused: Arc::default() }
    }

    /// Copies one accepted local connection to host:port through a new channel, until either side closes or the tunnel
    /// stops. A refused channel closes the local side at once (the driver sees the connection drop) and is remembered.
    pub(super) async fn pipe(self, local: impl AsyncRead + AsyncWrite + Unpin, host: String, port: u16, from: SocketAddr) {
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
                        russh::ChannelOpenFailure::AdministrativelyProhibited => {
                            "the SSH server doesn't allow forwarding there (AllowTcpForwarding)".to_string()
                        }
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
