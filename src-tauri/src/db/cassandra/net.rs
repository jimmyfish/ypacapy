//! Reaching the nodes: the Host field's addresses, the ones that answer, a stand-in for an advertised address that
//! doesn't, and TLS.

use std::net::SocketAddr;

use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer, ServerName, UnixTime};
use rustls::{CertificateError, DigitallySignedStruct, SignatureScheme};
use scylla::errors::TranslationError;
use scylla::policies::address_translator::{AddressTranslator, UntranslatedPeer};

use super::*;
use crate::conns::TlsMode;

/// The Host field's nodes, each with a port: "10.0.0.5, 10.0.0.6:9043" → ["10.0.0.5:9042", "10.0.0.6:9043"]
pub(super) fn nodes_of(conn: &Conn) -> Vec<String> {
    seed_list(conn)
}

/// How long a node's own address gets to answer before the one in Host stands in for it
const REACH_WAIT: Duration = Duration::from_millis(1500);

/// Nodes tell the driver the address they listen on (rpc_address). Behind Docker, a port-forward or a tunnel it
/// doesn't answer from here: with one node in Host, an address that doesn't take a TCP connection is reached
/// through that node instead. Each address is tried once per connection.
/// Through an SSH tunnel (T29) every node's address is a forward of the tunnel instead, to that address as the SSH
/// server sees it.
pub(super) struct Reach {
    /// the Host field's node, when it names one
    typed: Option<SocketAddr>,
    seen: std::sync::Mutex<HashMap<SocketAddr, SocketAddr>>,
    /// held as long as the session's driver may ask for another node
    tunnel: Option<Arc<crate::ssh::Tunnel>>,
}

impl Reach {
    pub(super) fn new(nodes: &[SocketAddr]) -> Self {
        Reach { typed: (nodes.len() == 1).then(|| nodes[0]), seen: Default::default(), tunnel: None }
    }
    pub(super) fn through(tunnel: Arc<crate::ssh::Tunnel>) -> Self {
        Reach { typed: None, seen: Default::default(), tunnel: Some(tunnel) }
    }
}

/// Through a tunnel: the Host field's nodes as the tunnel's forwards to them. Nothing is looked up or tried here:
/// the names are the SSH server's to resolve, and a forward always takes the connection (the tunnel says when the
/// node behind it doesn't answer).
pub(super) async fn forwarded(conn: &Conn, t: &crate::ssh::Tunnel) -> Result<Vec<SocketAddr>, String> {
    let mut out = vec![];
    for n in nodes_of(conn) {
        let (host, port) = n.rsplit_once(':').ok_or_else(|| format!("{n} has no port."))?;
        let port = port.parse::<u16>().map_err(|_| format!("{n}'s port isn't a number."))?;
        let a = t.forward(host.trim_matches(['[', ']']), port).await?;
        if !out.contains(&a) {
            out.push(a);
        }
    }
    Ok(out)
}

/// Takes a TCP connection within `wait`
async fn answers(a: SocketAddr, wait: Duration) -> bool {
    matches!(tokio::time::timeout(wait, tokio::net::TcpStream::connect(a)).await, Ok(Ok(_)))
}

/// One node of the Host field: its first address that takes a connection, None when none does
async fn reach_node(n: &str, wait: Duration) -> Result<Option<SocketAddr>, String> {
    let addrs = tokio::net::lookup_host(n).await.map_err(|e| format!("Couldn't find {n}: {e}"))?;
    for a in addrs {
        if answers(a, wait).await {
            return Ok(Some(a));
        }
    }
    Ok(None)
}

/// The Host field's nodes as addresses that take a connection, all nodes tried at once: localhost is both ::1 and
/// 127.0.0.1, and the driver reports only the last address it tried, which hides a wrong password behind
/// "Connection refused"
pub(super) async fn reachable(conn: &Conn) -> Result<Vec<SocketAddr>, String> {
    let wait = conn.connect_wait().min(Duration::from_secs(5));
    let typed = nodes_of(conn);
    let mut out = vec![];
    for a in futures_util::future::join_all(typed.iter().map(|n| reach_node(n, wait))).await {
        if let Some(a) = a? {
            if !out.contains(&a) {
                out.push(a);
            }
        }
    }
    if out.is_empty() {
        return Err(format!("Nothing answers CQL at {}. Is Cassandra running there? Its native port is 9042.", typed.join(", ")));
    }
    Ok(out)
}

#[async_trait::async_trait]
impl AddressTranslator for Reach {
    async fn translate_address(&self, peer: &UntranslatedPeer) -> Result<SocketAddr, TranslationError> {
        let addr = peer.untranslated_address();
        if let Some(t) = &self.tunnel {
            return t.forward(&addr.ip().to_string(), addr.port()).await.map_err(|e| TranslationError::IoError(Arc::new(std::io::Error::other(e))));
        }
        if let Some(a) = self.seen.lock().ok().and_then(|s| s.get(&addr).copied()) {
            return Ok(a);
        }
        let Some(typed) = self.typed else { return Ok(addr) };
        let to = if addr == typed || answers(addr, REACH_WAIT).await { addr } else { typed };
        if let Ok(mut s) = self.seen.lock() {
            s.insert(addr, to);
        }
        Ok(to)
    }
}

// ---------- TLS ----------

/// Checks the chain the way rustls does, against the roots given. The driver dials nodes by IP (the cluster names
/// its peers that way), so a certificate that doesn't name the IP may name one of `names` instead, the Host field's.
/// `names` None lets any name through: only for a CA file, the cluster's own CA, whose certificates rarely name either.
#[derive(Debug)]
struct Verify {
    inner: Arc<rustls::client::WebPkiServerVerifier>,
    names: Option<Vec<ServerName<'static>>>,
}

impl ServerCertVerifier for Verify {
    fn verify_server_cert(
        &self,
        end: &CertificateDer<'_>,
        mid: &[CertificateDer<'_>],
        name: &ServerName<'_>,
        ocsp: &[u8],
        now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        let r = self.inner.verify_server_cert(end, mid, name, ocsp, now);
        if !matches!(r, Err(rustls::Error::InvalidCertificate(CertificateError::NotValidForName | CertificateError::NotValidForNameContext { .. }))) {
            return r;
        }
        match &self.names {
            None => Ok(ServerCertVerified::assertion()),
            Some(names) => names.iter().find_map(|n| self.inner.verify_server_cert(end, mid, n, ocsp, now).ok()).map_or(r, Ok),
        }
    }
    fn verify_tls12_signature(&self, m: &[u8], c: &CertificateDer<'_>, d: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls12_signature(m, c, d)
    }
    fn verify_tls13_signature(&self, m: &[u8], c: &CertificateDer<'_>, d: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls13_signature(m, c, d)
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.inner.supported_verify_schemes()
    }
}

/// The Host field's names, for the certificate check: "cass.local:9042" → cass.local, "[::1]:9042" → ::1
pub(super) fn host_names(conn: &Conn) -> Vec<ServerName<'static>> {
    nodes_of(conn)
        .iter()
        .filter_map(|n| ServerName::try_from(n.rsplit_once(':').map_or(n.as_str(), |(h, _)| h).trim_matches(['[', ']']).to_string()).ok())
        .collect()
}

/// TLS on, without checking the certificate at all: signatures are still verified, so the handshake is sound
#[derive(Debug)]
struct NoCheck(Arc<rustls::crypto::CryptoProvider>);

impl ServerCertVerifier for NoCheck {
    fn verify_server_cert(
        &self,
        _: &CertificateDer<'_>,
        _: &[CertificateDer<'_>],
        _: &ServerName<'_>,
        _: &[u8],
        _: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }
    fn verify_tls12_signature(&self, m: &[u8], c: &CertificateDer<'_>, d: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls12_signature(m, c, d, &self.0.signature_verification_algorithms)
    }
    fn verify_tls13_signature(&self, m: &[u8], c: &CertificateDer<'_>, d: &DigitallySignedStruct) -> Result<HandshakeSignatureValid, rustls::Error> {
        rustls::crypto::verify_tls13_signature(m, c, d, &self.0.signature_verification_algorithms)
    }
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.0.signature_verification_algorithms.supported_schemes()
    }
}

/// The connection's TLS, as rustls config; None when TLS is off
pub(super) fn tls_config(conn: &Conn) -> Result<Option<Arc<rustls::ClientConfig>>, String> {
    let mode = conn.tls_mode();
    if mode == TlsMode::Off {
        return Ok(None);
    }
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let builder = rustls::ClientConfig::builder_with_provider(provider.clone()).with_safe_default_protocol_versions().map_err(|e| e.to_string())?;
    let builder = if mode == TlsMode::Insecure {
        builder.dangerous().with_custom_certificate_verifier(Arc::new(NoCheck(provider.clone())))
    } else {
        // a CA file: the cluster's own CA and nothing else, any name. Without one: the macOS roots, and the name checked
        let mut roots = rustls::RootCertStore::empty();
        let names = match tls::read_named(&conn.ssl_ca, "CA file")? {
            Some(pem) => {
                let certs: Vec<CertificateDer<'static>> = CertificateDer::pem_slice_iter(&pem).collect::<Result<_, _>>().map_err(tls::ca_not_pem)?;
                if certs.is_empty() {
                    return Err("The CA file has no PEM certificate in it.".into());
                }
                for c in certs {
                    roots.add(c).map_err(|e| format!("The CA file's certificate can't be used: {e}"))?;
                }
                None
            }
            None => {
                for c in rustls_native_certs::load_native_certs().certs {
                    let _ = roots.add(c);
                }
                Some(host_names(conn))
            }
        };
        let inner = rustls::client::WebPkiServerVerifier::builder_with_provider(Arc::new(roots), provider.clone()).build().map_err(|e| e.to_string())?;
        builder.dangerous().with_custom_certificate_verifier(Arc::new(Verify { inner, names }))
    };
    let config = match tls::read_named(&conn.tls_cert, "client certificate")? {
        Some(pem) => {
            // one PEM file holds the client certificate and its key
            let certs: Vec<CertificateDer<'static>> =
                CertificateDer::pem_slice_iter(&pem).collect::<Result<_, _>>().map_err(|e| format!("The client certificate file isn't PEM: {e}"))?;
            let key = PrivateKeyDer::from_pem_slice(&pem).map_err(|_| tls::needs_key(None))?;
            builder.with_client_auth_cert(certs, key).map_err(|e| format!("The client certificate can't be used: {e}"))?
        }
        None => builder.with_no_client_auth(),
    };
    Ok(Some(Arc::new(config)))
}
