//! Regression tests: what Redis's connect calls lost, and the WRONGTYPE "Use … and run" command quoting its key the
//! way the console line does (arg_text), so the command it offers reads back the same key.

use ::redis::ErrorKind as RKind;

use super::types::RedisType;
use super::*;
use super::cli;

// ---------- A1: lost() ----------

#[test]
fn lost_is_the_wire_not_the_server() {
    assert!(lost(&RedisError::from(std::io::Error::from(std::io::ErrorKind::ConnectionRefused))));
    assert!(lost(&RedisError::from(std::io::Error::from(std::io::ErrorKind::TimedOut))));
    assert!(!lost(&RedisError::from((RKind::AuthenticationFailed, "WRONGPASS invalid username-password pair"))));
    assert!(!lost(&RedisError::from((RKind::InvalidClientConfig, "bad database"))));
}

// ---------- A8: the WRONGTYPE fix quotes its key as arg_text does ----------

/// The key the offered command reads, parsed back as the console would
fn key_read_by(command: &str) -> Vec<u8> {
    let mut cmds = cli::parse(command).unwrap_or_else(|e| panic!("{command}: {}", e.message));
    assert_eq!(cmds.len(), 1, "{command}");
    cmds.remove(0).args.remove(1)
}

#[test]
fn wrongtype_fix_quotes_the_key_like_the_console() {
    let keys: [&[u8]; 6] = [b"plain", b"my key", b"", b"say \"hi\"", b"\xff\x00bin", b"tab\there"];
    for key in keys {
        let fix = RedisType::Hash.reader(key);
        assert_eq!(fix, format!("HGETALL {}", arg_text(key)), "key {key:?}");
        // the command offered reads back the very same key
        assert_eq!(key_read_by(&fix), key, "{fix}");
    }
    // every type, on a key that needs quoting
    assert_eq!(RedisType::String.reader(b""), "GET \"\"");
    assert_eq!(RedisType::List.reader(b"a b"), "LRANGE \"a b\" 0 -1");
    assert_eq!(RedisType::Set.reader(b"\xfe"), "SMEMBERS \"\\xfe\"");
    assert_eq!(RedisType::Zset.reader(b"z"), "ZRANGE z 0 -1 WITHSCORES");
    assert_eq!(RedisType::Stream.reader(b"s 1"), "XRANGE \"s 1\" - +");
}
