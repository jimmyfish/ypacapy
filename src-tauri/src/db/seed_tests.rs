//! The Host field's seed list, read once for every engine that takes several nodes (MongoDB, Cassandra): each node
//! with its port, an IPv6 address in brackets. The expected hosts are what Cassandra's nodes_of gave before the
//! shared reading, which already read IPv6 right (MongoDB read `::1` as host "::" port 1).

use super::tests::conn;
use super::*;

/// The seed list of a connection with `host` and the Port field `port`
fn seeds(engine: Engine, host: Option<&str>, port: Option<u16>) -> Vec<String> {
    let mut c = conn(engine);
    c.host = host.map(String::from);
    c.port = port;
    seed_list(&c)
}

#[test]
fn a_host_without_a_port_takes_the_port_field() {
    for engine in [Engine::Mongo, Engine::Cassandra] {
        assert_eq!(seeds(engine, Some("h1:27017,h2"), Some(27017)), ["h1:27017", "h2:27017"], "{engine:?}");
        assert_eq!(seeds(engine, Some("h1:27018, h2"), Some(27017)), ["h1:27018", "h2:27017"], "{engine:?}");
    }
}

#[test]
fn ipv6_keeps_its_host_and_port() {
    for engine in [Engine::Mongo, Engine::Cassandra] {
        // a bare address: all of it is the host, the Port field its port (never host "::" port 1)
        assert_eq!(seeds(engine, Some("::1"), Some(27017)), ["[::1]:27017"], "{engine:?}");
        // bracketed, with its own port, which wins over the field
        assert_eq!(seeds(engine, Some("[::1]:27018"), Some(27017)), ["[::1]:27018"], "{engine:?}");
        // bracketed, without one
        assert_eq!(seeds(engine, Some("[::1]"), Some(27017)), ["[::1]:27017"], "{engine:?}");
        // mixed in one list
        assert_eq!(seeds(engine, Some("[::1]:27020, ::1,h3"), Some(27021)), ["[::1]:27020", "[::1]:27021", "h3:27021"], "{engine:?}");
    }
}

#[test]
fn blanks_and_the_engines_own_port() {
    // empty entries are skipped
    assert_eq!(seeds(Engine::Cassandra, Some(" 10.0.0.5 , ,10.0.0.6:9043 "), None), ["10.0.0.5:9042", "10.0.0.6:9043"]);
    // no Port field: the engine's default
    assert_eq!(seeds(Engine::Mongo, Some("h1"), None), ["h1:27017"]);
    assert_eq!(seeds(Engine::Cassandra, Some("::1"), None), ["[::1]:9042"]);
    // no Host: localhost
    assert_eq!(seeds(Engine::Cassandra, None, None), ["localhost:9042"]);
    assert_eq!(seeds(Engine::Mongo, Some("  "), None), ["localhost:27017"]);
}
