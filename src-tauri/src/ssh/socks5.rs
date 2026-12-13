//! A tunnel's SOCKS5 door, for MongoDB: its driver dials through a SOCKS5 proxy with the real host name (so TLS checks
//! the name the certificate carries), where a plain local port would make it check 127.0.0.1. The door is a local
//! port too, so it's locked: a random username and password per door (RFC 1929; no-auth is refused) and CONNECT only
//! to the one host:port it was made for. Anything else gets SOCKS reply 0x02 "not allowed" and nothing reaches the
//! SSH server. Each CONNECT that passes becomes a direct-tcpip channel with the name as typed, so the SSH server
//! resolves it, as it does for every other forward. The byte parsing is pure (the tests feed it bytes); the
//! listener at the end is thin.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use super::tunnel::Shared;

const VERSION: u8 = 5;
/// RFC 1929's method number in the greeting, and its own sub-negotiation version
const USER_PASS: u8 = 2;
const AUTH_VERSION: u8 = 1;
const CONNECT: u8 = 1;
const NO_METHOD: u8 = 0xFF;

/// Reply codes this door sends
const SUCCEEDED: u8 = 0;
const GENERAL_FAILURE: u8 = 1;
const NOT_ALLOWED: u8 = 2;
const HOST_UNREACHABLE: u8 = 5;
const COMMAND_NOT_SUPPORTED: u8 = 7;
const ADDRESS_NOT_SUPPORTED: u8 = 8;

/// How long a client gets to greet, sign in and ask: a local process that opens the port and says nothing doesn't
/// keep a task waiting forever
const HANDSHAKE: Duration = Duration::from_secs(10);

/// The client's greeting (VER NMETHODS METHODS…): the methods it offers
pub fn parse_greeting(b: &[u8]) -> Result<Vec<u8>, String> {
    let [ver, n, rest @ ..] = b else {
        return Err("SOCKS greeting too short".into());
    };
    if *ver != VERSION {
        return Err(format!("not SOCKS5 (version {ver})"));
    }
    let n = *n as usize;
    if n == 0 || rest.len() < n {
        return Err("SOCKS greeting names no methods or is cut short".into());
    }
    Ok(rest[..n].to_vec())
}

/// RFC 1929's username/password request (VER ULEN UNAME PLEN PASSWD): the username and password
pub fn parse_auth(b: &[u8]) -> Result<(String, String), String> {
    let [ver, ulen, rest @ ..] = b else {
        return Err("SOCKS sign-in too short".into());
    };
    if *ver != AUTH_VERSION {
        return Err(format!("not a SOCKS username/password sign-in (version {ver})"));
    }
    let (user, rest) = rest.split_at_checked(*ulen as usize).ok_or("SOCKS sign-in cut short")?;
    let [plen, rest @ ..] = rest else {
        return Err("SOCKS sign-in cut short".into());
    };
    let pass = rest.get(..*plen as usize).ok_or("SOCKS sign-in cut short")?;
    let text = |b: &[u8]| String::from_utf8(b.to_vec()).map_err(|_| "SOCKS sign-in isn't UTF-8".to_string());
    Ok((text(user)?, text(pass)?))
}

/// A CONNECT request (VER CMD RSV ATYP DST.ADDR DST.PORT): the host as text (an IPv4 or IPv6 address written out,
/// without brackets, or the domain name as sent) and the port. Any other command is an error.
pub fn parse_connect(b: &[u8]) -> Result<(String, u16), String> {
    let [ver, cmd, _rsv, atyp, rest @ ..] = b else {
        return Err("SOCKS request too short".into());
    };
    if *ver != VERSION {
        return Err(format!("not SOCKS5 (version {ver})"));
    }
    if *cmd != CONNECT {
        return Err(format!("SOCKS command {cmd} isn't CONNECT"));
    }
    let (host, rest) = match atyp {
        1 => {
            let (a, rest) = rest.split_first_chunk::<4>().ok_or("SOCKS request cut short")?;
            (Ipv4Addr::from(*a).to_string(), rest)
        }
        3 => {
            let (len, rest) = rest.split_first().ok_or("SOCKS request cut short")?;
            let (name, rest) = rest.split_at_checked(*len as usize).ok_or("SOCKS request cut short")?;
            (String::from_utf8(name.to_vec()).map_err(|_| "SOCKS host name isn't UTF-8")?, rest)
        }
        4 => {
            let (a, rest) = rest.split_first_chunk::<16>().ok_or("SOCKS request cut short")?;
            (Ipv6Addr::from(*a).to_string(), rest)
        }
        t => return Err(format!("SOCKS address type {t} isn't known")),
    };
    let (port, _) = rest.split_first_chunk::<2>().ok_or("SOCKS request cut short")?;
    Ok((host, u16::from_be_bytes(*port)))
}

/// The server's reply with this code; the bound address is 0.0.0.0:0, as nothing reads it
pub fn reply(code: u8) -> [u8; 10] {
    [VERSION, code, 0, 1, 0, 0, 0, 0, 0, 0]
}

/// Whether a requested host is the door's own: the same address when both are IP addresses (however written),
/// else the same name, case aside
fn same_host(asked: &str, own: &str) -> bool {
    match (asked.parse::<IpAddr>(), own.parse::<IpAddr>()) {
        (Ok(a), Ok(b)) => a == b,
        _ => asked.eq_ignore_ascii_case(own),
    }
}

/// Byte strings compared without stopping at the first difference, so timing says nothing about the password
fn same_secret(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// 128 random bits as hex, from the system's CSPRNG
fn random_word() -> Result<String, String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|e| format!("Couldn't make the tunnel's SOCKS password (no random source): {e}"))?;
    Ok(b.iter().map(|x| format!("{x:02x}")).collect())
}

// ---------- the door ----------

/// Where a SOCKS5 door listens and the username and password it wants. No Debug: the password stays out of logs.
#[derive(Clone)]
pub struct Socks5Door {
    pub addr: SocketAddr,
    pub user: String,
    pub pass: String,
}

/// A door on 127.0.0.1 (a port the system picks) that lets through CONNECTs to host:port only, signed in with its
/// own random username and password. It stops with the tunnel.
pub(super) async fn listen(shared: &Shared, host: String, port: u16) -> Result<Socks5Door, String> {
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.map_err(|e| format!("Couldn't open the tunnel's local port: {e}"))?;
    let addr = listener.local_addr().map_err(|e| format!("Couldn't open the tunnel's local port: {e}"))?;
    let door = Socks5Door { addr, user: random_word()?, pass: random_word()? };
    let (shared, d) = (shared.clone(), door.clone());
    tokio::spawn(async move {
        loop {
            let accepted = tokio::select! {
                a = listener.accept() => a,
                _ = shared.stop.cancelled() => return,
            };
            if let Ok((sock, from)) = accepted {
                let _ = sock.set_nodelay(true);
                tokio::spawn(serve(shared.clone(), sock, from, d.clone(), host.clone(), port));
            }
        }
    });
    Ok(door)
}

/// One client: the handshake, then (when it asked for the door's own target) a channel there and the bytes copied.
/// Success is replied only once the channel is open; a refused channel replies 0x05 and is remembered as the TCP
/// forwards' are (Tunnel::take_refusal).
async fn serve(shared: Shared, mut sock: TcpStream, from: SocketAddr, door: Socks5Door, host: String, port: u16) {
    if !matches!(tokio::time::timeout(HANDSHAKE, handshake(&mut sock, &door, &host, port)).await, Ok(Ok(()))) {
        return;
    }
    let Some(channel) = shared.channel(&host, port, from).await else {
        let _ = sock.write_all(&reply(HOST_UNREACHABLE)).await;
        return;
    };
    if sock.write_all(&reply(SUCCEEDED)).await.is_ok() {
        shared.copy(sock, channel).await;
    }
}

/// Greeting, sign-in and request, each read whole before it's parsed. Ok only for a signed-in CONNECT to host:port;
/// any refusal has been written back before the Err.
async fn handshake(sock: &mut TcpStream, door: &Socks5Door, host: &str, port: u16) -> Result<(), String> {
    let io = |e: std::io::Error| e.to_string();
    // greeting: VER NMETHODS, then the methods
    let mut b = vec![0u8; 2];
    sock.read_exact(&mut b).await.map_err(io)?;
    b.resize(2 + b[1] as usize, 0);
    sock.read_exact(&mut b[2..]).await.map_err(io)?;
    if !parse_greeting(&b)?.contains(&USER_PASS) {
        let _ = sock.write_all(&[VERSION, NO_METHOD]).await;
        return Err("the client didn't offer a username and password".into());
    }
    sock.write_all(&[VERSION, USER_PASS]).await.map_err(io)?;
    // sign-in: VER ULEN UNAME PLEN PASSWD
    let mut b = vec![0u8; 2];
    sock.read_exact(&mut b).await.map_err(io)?;
    b.resize(2 + b[1] as usize + 1, 0);
    sock.read_exact(&mut b[2..]).await.map_err(io)?;
    let at = b.len();
    b.resize(at + b[at - 1] as usize, 0);
    sock.read_exact(&mut b[at..]).await.map_err(io)?;
    let (user, pass) = parse_auth(&b)?;
    // both compared in full either way: which one was wrong isn't said
    let ok = same_secret(user.as_bytes(), door.user.as_bytes()) & same_secret(pass.as_bytes(), door.pass.as_bytes());
    sock.write_all(&[AUTH_VERSION, if ok { 0 } else { 1 }]).await.map_err(io)?;
    if !ok {
        return Err("wrong SOCKS username or password".into());
    }
    // request: VER CMD RSV ATYP and the address's first byte, then the rest of the address and the port
    let mut b = vec![0u8; 5];
    sock.read_exact(&mut b).await.map_err(io)?;
    let rest = match b[3] {
        1 => 3 + 2,
        3 => b[4] as usize + 2,
        4 => 15 + 2,
        _ => {
            let _ = sock.write_all(&reply(ADDRESS_NOT_SUPPORTED)).await;
            return Err("unknown SOCKS address type".into());
        }
    };
    b.resize(5 + rest, 0);
    sock.read_exact(&mut b[5..]).await.map_err(io)?;
    if b[1] != CONNECT {
        let _ = sock.write_all(&reply(COMMAND_NOT_SUPPORTED)).await;
        return Err("only CONNECT".into());
    }
    let (asked, asked_port) = match parse_connect(&b) {
        Ok(t) => t,
        Err(e) => {
            let _ = sock.write_all(&reply(GENERAL_FAILURE)).await;
            return Err(e);
        }
    };
    if asked_port != port || !same_host(&asked, host) {
        let _ = sock.write_all(&reply(NOT_ALLOWED)).await;
        return Err("not the door's own target".into());
    }
    Ok(())
}
