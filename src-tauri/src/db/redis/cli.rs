//! The Redis console's text, read the way redis-cli reads a line: words split on spaces, "double quotes" with
//! backslash escapes (\n \r \t \b \a \\ \" \xHH), 'single quotes' with only \' escaped. One command per line;
//! blank lines and lines starting with # are skipped. Nothing is evaluated: each command goes to the server as
//! its words.
//!
//! The write guard reads the command name (and, for a few, a subcommand or option) against the lists below.
//! A command that is in none of them is asked about as unreadable: ypacapy cannot say whether it writes.

use crate::db::kinds::{write_kinds, Class, OpGuard, Row};
use crate::db::text_err::TextErr;

/// One command of the console text
#[derive(Debug, Clone, PartialEq)]
pub struct Cmd {
    pub args: Vec<Vec<u8>>,
    /// 0-based line in the text
    pub line: usize,
    /// the line as typed, for history and messages
    pub text: String,
}

impl Cmd {
    /// The command name, upper case: DEL, CONFIG
    pub fn name(&self) -> String {
        String::from_utf8_lossy(&self.args[0]).to_ascii_uppercase()
    }
    /// An argument, upper case, for subcommands and options
    pub fn upper(&self, i: usize) -> Option<String> {
        self.args.get(i).map(|a| String::from_utf8_lossy(a).to_ascii_uppercase())
    }
    pub fn has(&self, opt: &str) -> bool {
        self.args.iter().skip(1).any(|a| a.eq_ignore_ascii_case(opt.as_bytes()))
    }
}

fn hex(c: char) -> Option<u8> {
    c.to_digit(16).map(|d| d as u8)
}

/// One line into its words
fn split_line(line: &str, n: usize) -> Result<Vec<Vec<u8>>, TextErr> {
    let chars: Vec<char> = line.chars().collect();
    let err = |message: &str, column: usize| TextErr::new(message, n, Some(column));
    let mut out = vec![];
    let mut i = 0;
    while i < chars.len() {
        if chars[i].is_whitespace() {
            i += 1;
            continue;
        }
        let mut word: Vec<u8> = vec![];
        loop {
            if i >= chars.len() || chars[i].is_whitespace() {
                break;
            }
            match chars[i] {
                '"' => {
                    let open = i;
                    i += 1;
                    loop {
                        let Some(&c) = chars.get(i) else { return Err(err("A double quote is not closed", open)) };
                        i += 1;
                        match c {
                            '"' => break,
                            '\\' => {
                                let Some(&e) = chars.get(i) else { return Err(err("A double quote is not closed", open)) };
                                i += 1;
                                match e {
                                    'n' => word.push(b'\n'),
                                    'r' => word.push(b'\r'),
                                    't' => word.push(b'\t'),
                                    'b' => word.push(8),
                                    'a' => word.push(7),
                                    'x' => match (chars.get(i).copied().and_then(hex), chars.get(i + 1).copied().and_then(hex)) {
                                        (Some(h), Some(l)) => {
                                            word.push(h * 16 + l);
                                            i += 2;
                                        }
                                        _ => word.extend_from_slice(b"x"),
                                    },
                                    other => {
                                        let mut b = [0; 4];
                                        word.extend_from_slice(other.encode_utf8(&mut b).as_bytes());
                                    }
                                }
                            }
                            c => {
                                let mut b = [0; 4];
                                word.extend_from_slice(c.encode_utf8(&mut b).as_bytes());
                            }
                        }
                    }
                    // redis-cli wants a space (or the end) after a closing quote
                    if chars.get(i).is_some_and(|c| !c.is_whitespace()) {
                        return Err(err("A closing quote must be followed by a space", i));
                    }
                }
                '\'' => {
                    let open = i;
                    i += 1;
                    loop {
                        let Some(&c) = chars.get(i) else { return Err(err("A single quote is not closed", open)) };
                        i += 1;
                        match c {
                            '\'' => break,
                            '\\' if chars.get(i) == Some(&'\'') => {
                                word.push(b'\'');
                                i += 1;
                            }
                            c => {
                                let mut b = [0; 4];
                                word.extend_from_slice(c.encode_utf8(&mut b).as_bytes());
                            }
                        }
                    }
                    if chars.get(i).is_some_and(|c| !c.is_whitespace()) {
                        return Err(err("A closing quote must be followed by a space", i));
                    }
                }
                c => {
                    let mut b = [0; 4];
                    word.extend_from_slice(c.encode_utf8(&mut b).as_bytes());
                    i += 1;
                }
            }
        }
        out.push(word);
    }
    Ok(out)
}

/// The console text into commands, one per line
pub fn parse(src: &str) -> Result<Vec<Cmd>, TextErr> {
    let mut cmds = vec![];
    for (n, line) in src.lines().enumerate() {
        let t = line.trim();
        if t.is_empty() || t.starts_with('#') {
            continue;
        }
        let args = split_line(line, n)?;
        if !args.is_empty() {
            cmds.push(Cmd { args, line: n, text: t.to_string() });
        }
    }
    if cmds.is_empty() {
        return Err(TextErr::new("There is no command to run", 0, Some(0)));
    }
    Ok(cmds)
}

// ---------- the write guard's lists ----------

write_kinds! {
    /// The kinds Commands to ask about lists, in its order (the engine's guard Vocab; the window's GUARD_KINDS.redis).
    /// KEYS is a read, but one that blocks the server while it walks every key: it asks as a kind of its own. Final is
    /// by command (is_final), not by kind. After keys or flush the tree is stale.
    pub enum RedisKind {
        Strings => Row::of("strings"),
        Hashes => Row::of("hashes"),
        Lists => Row::of("lists"),
        Sets => Row::of("sets"),
        Zsets => Row::of("zsets"),
        Streams => Row::of("streams"),
        Keys => Row::of("keys").ddl(),
        Expire => Row::of("expire"),
        Flush => Row::of("flush").ddl(),
        Scripts => Row::of("scripts"),
        Server => Row::of("server"),
        KeysCmd => Row::of("KEYS"),
    }
    /// Commands to ask about lists them in its order
    const SORTS_OPS: bool = true;
    /// By command, not by kind
    fn any_final(_: &[Self], ops: &[String]) -> bool {
        is_final(ops)
    }
}

const STRINGS: &[&str] = &[
    "SET",
    "SETNX",
    "SETEX",
    "PSETEX",
    "MSET",
    "MSETNX",
    "APPEND",
    "INCR",
    "INCRBY",
    "INCRBYFLOAT",
    "DECR",
    "DECRBY",
    "SETRANGE",
    "GETSET",
    "GETDEL",
    "GETEX",
    "SETBIT",
    "BITOP",
    "PFADD",
    "PFMERGE",
];
const HASHES: &[&str] = &[
    "HSET",
    "HSETNX",
    "HMSET",
    "HDEL",
    "HINCRBY",
    "HINCRBYFLOAT",
    "HEXPIRE",
    "HPEXPIRE",
    "HEXPIREAT",
    "HPEXPIREAT",
    "HPERSIST",
    "HGETDEL",
    "HGETEX",
    "HSETEX",
];
const LISTS: &[&str] = &[
    "LPUSH",
    "RPUSH",
    "LPUSHX",
    "RPUSHX",
    "LPOP",
    "RPOP",
    "LREM",
    "LTRIM",
    "LSET",
    "LINSERT",
    "LMOVE",
    "BLMOVE",
    "RPOPLPUSH",
    "BRPOPLPUSH",
    "BLPOP",
    "BRPOP",
    "LMPOP",
    "BLMPOP",
];
const SETS: &[&str] = &["SADD", "SREM", "SMOVE", "SPOP", "SINTERSTORE", "SUNIONSTORE", "SDIFFSTORE"];
const ZSETS: &[&str] = &[
    "ZADD",
    "ZREM",
    "ZINCRBY",
    "ZREMRANGEBYSCORE",
    "ZREMRANGEBYRANK",
    "ZREMRANGEBYLEX",
    "ZPOPMIN",
    "ZPOPMAX",
    "BZPOPMIN",
    "BZPOPMAX",
    "ZMPOP",
    "BZMPOP",
    "ZRANGESTORE",
    "ZINTERSTORE",
    "ZUNIONSTORE",
    "ZDIFFSTORE",
    "GEOADD",
    "GEOSEARCHSTORE",
];
const STREAMS: &[&str] = &["XADD", "XDEL", "XTRIM", "XGROUP", "XACK", "XCLAIM", "XAUTOCLAIM", "XSETID", "XREADGROUP", "XDELEX", "XACKDEL"];
const KEYS_W: &[&str] = &["DEL", "UNLINK", "RENAME", "RENAMENX", "MOVE", "COPY", "RESTORE", "MIGRATE"];
const EXPIRE: &[&str] = &["EXPIRE", "PEXPIRE", "EXPIREAT", "PEXPIREAT", "PERSIST"];
const FLUSH: &[&str] = &["FLUSHDB", "FLUSHALL", "SWAPDB"];
const SCRIPTS: &[&str] = &["EVAL", "EVALSHA", "FCALL"];
const SERVER: &[&str] = &["SHUTDOWN", "DEBUG", "REPLICAOF", "SLAVEOF", "FAILOVER", "SAVE", "BGSAVE", "BGREWRITEAOF", "MODULE", "CLUSTER"];
/// Commands that only read, or only touch this connection. They never ask.
const READS: &[&str] = &[
    "GET",
    "MGET",
    "LCS",
    "GETRANGE",
    "SUBSTR",
    "STRLEN",
    "GETBIT",
    "BITCOUNT",
    "BITPOS",
    "PFCOUNT",
    "EXISTS",
    "TYPE",
    "TTL",
    "PTTL",
    "EXPIRETIME",
    "PEXPIRETIME",
    "DUMP",
    "RANDOMKEY",
    "SCAN",
    "DBSIZE",
    "TOUCH",
    "HGET",
    "HMGET",
    "HGETALL",
    "HKEYS",
    "HVALS",
    "HLEN",
    "HEXISTS",
    "HSTRLEN",
    "HRANDFIELD",
    "HSCAN",
    "HTTL",
    "HPTTL",
    "HEXPIRETIME",
    "HPEXPIRETIME",
    "LRANGE",
    "LINDEX",
    "LLEN",
    "LPOS",
    "SMEMBERS",
    "SISMEMBER",
    "SMISMEMBER",
    "SCARD",
    "SRANDMEMBER",
    "SINTER",
    "SINTERCARD",
    "SUNION",
    "SDIFF",
    "SSCAN",
    "ZRANGE",
    "ZREVRANGE",
    "ZRANGEBYSCORE",
    "ZREVRANGEBYSCORE",
    "ZRANGEBYLEX",
    "ZREVRANGEBYLEX",
    "ZSCORE",
    "ZMSCORE",
    "ZRANK",
    "ZREVRANK",
    "ZCARD",
    "ZCOUNT",
    "ZLEXCOUNT",
    "ZRANDMEMBER",
    "ZINTER",
    "ZUNION",
    "ZDIFF",
    "ZINTERCARD",
    "ZSCAN",
    "GEOPOS",
    "GEODIST",
    "GEOHASH",
    "GEOSEARCH",
    "GEORADIUS_RO",
    "GEORADIUSBYMEMBER_RO",
    "XRANGE",
    "XREVRANGE",
    "XLEN",
    "XREAD",
    "XINFO",
    "XPENDING",
    "PING",
    "ECHO",
    "TIME",
    "INFO",
    "LASTSAVE",
    "ROLE",
    "LOLWUT",
    "COMMAND",
    "MEMORY",
    "OBJECT",
    "LATENCY",
    "SLOWLOG",
    "WAIT",
    "WAITAOF",
    "EVAL_RO",
    "EVALSHA_RO",
    "FCALL_RO",
    "PUBLISH",
    "SPUBLISH",
    "PUBSUB",
    "READONLY",
    "READWRITE",
];
/// Commands that would leave this connection in another state than the one ypacapy keeps it in (another
/// database, a transaction, a subscription). The console does not send them.
const REFUSED: &[(&str, &str)] = &[
    ("SELECT", "Capy stays on this connection's database. To work in another, add a connection with that database number."),
    ("MULTI", "Transactions are not available in the console yet. Each command runs on its own."),
    ("EXEC", "Transactions are not available in the console yet. Each command runs on its own."),
    ("DISCARD", "Transactions are not available in the console yet. Each command runs on its own."),
    ("WATCH", "Transactions are not available in the console yet. Each command runs on its own."),
    ("UNWATCH", "Transactions are not available in the console yet. Each command runs on its own."),
    ("SUBSCRIBE", "The console shows replies only, so subscribing is not available."),
    ("PSUBSCRIBE", "The console shows replies only, so subscribing is not available."),
    ("SSUBSCRIBE", "The console shows replies only, so subscribing is not available."),
    ("UNSUBSCRIBE", "The console shows replies only, so subscribing is not available."),
    ("PUNSUBSCRIBE", "The console shows replies only, so subscribing is not available."),
    ("SUNSUBSCRIBE", "The console shows replies only, so subscribing is not available."),
    ("MONITOR", "MONITOR streams every command the server gets. The console shows replies only."),
    ("SYNC", "SYNC is for replicas only."),
    ("PSYNC", "PSYNC is for replicas only."),
    ("QUIT", "Close the connection's tab to disconnect."),
    ("RESET", "RESET would leave the connection in another state than Capy keeps it in."),
    ("HELLO", "Capy speaks RESP2 on this connection; HELLO would change that."),
    ("AUTH", "Sign in with another user by editing the connection, so the password stays in the keychain."),
];

/// What one command is, for the guard
fn kind(c: &Cmd) -> Class<RedisKind> {
    let name = c.name();
    let n = name.as_str();
    if let Some((_, why)) = REFUSED.iter().find(|(r, _)| *r == n) {
        return Class::Refused(why);
    }
    if n == "CLIENT" && c.upper(1).as_deref() == Some("REPLY") {
        return Class::Refused("CLIENT REPLY would stop the replies the console shows.");
    }
    let sub = c.upper(1).unwrap_or_default();
    let w = Class::Write;
    match n {
        "KEYS" => w(RedisKind::KeysCmd),
        // SORT and the geo radius reads write when they STORE
        "SORT" | "SORT_RO" => {
            if n == "SORT" && c.has("STORE") {
                w(RedisKind::Keys)
            } else {
                Class::Read
            }
        }
        "GEORADIUS" | "GEORADIUSBYMEMBER" => {
            if c.has("STORE") || c.has("STOREDIST") {
                w(RedisKind::Zsets)
            } else {
                Class::Read
            }
        }
        // BITFIELD writes with SET or INCRBY; BITFIELD_RO never
        "BITFIELD" => {
            if c.has("SET") || c.has("INCRBY") {
                w(RedisKind::Strings)
            } else {
                Class::Read
            }
        }
        "BITFIELD_RO" => Class::Read,
        "CONFIG" => {
            if sub == "GET" || sub == "HELP" {
                Class::Read
            } else {
                w(RedisKind::Server)
            }
        }
        "SCRIPT" => {
            if sub == "FLUSH" || sub == "KILL" {
                w(RedisKind::Server)
            } else {
                Class::Read
            }
        }
        "FUNCTION" => {
            if matches!(sub.as_str(), "LIST" | "DUMP" | "STATS" | "HELP") {
                Class::Read
            } else {
                w(RedisKind::Scripts)
            }
        }
        "ACL" => {
            if matches!(sub.as_str(), "WHOAMI" | "LIST" | "USERS" | "GETUSER" | "CAT" | "LOG" | "DRYRUN" | "GENPASS" | "HELP") {
                Class::Read
            } else {
                w(RedisKind::Server)
            }
        }
        "CLIENT" => {
            if matches!(sub.as_str(), "KILL" | "PAUSE" | "UNPAUSE" | "NO-EVICT" | "NO-TOUCH") {
                w(RedisKind::Server)
            } else {
                Class::Read
            }
        }
        _ if STRINGS.contains(&n) => w(RedisKind::Strings),
        _ if HASHES.contains(&n) => w(RedisKind::Hashes),
        _ if LISTS.contains(&n) => w(RedisKind::Lists),
        _ if SETS.contains(&n) => w(RedisKind::Sets),
        _ if ZSETS.contains(&n) => w(RedisKind::Zsets),
        _ if STREAMS.contains(&n) => w(RedisKind::Streams),
        _ if KEYS_W.contains(&n) => w(RedisKind::Keys),
        _ if EXPIRE.contains(&n) => w(RedisKind::Expire),
        _ if FLUSH.contains(&n) => w(RedisKind::Flush),
        _ if SCRIPTS.contains(&n) => w(RedisKind::Scripts),
        _ if SERVER.contains(&n) => w(RedisKind::Server),
        _ if READS.contains(&n) => Class::Read,
        _ => Class::Unknown,
    }
}

/// Commands whose change can be taken back (an add, a new expiry), so the ask does not say it cannot be undone
const ONLY_ADDS: &[&str] = &[
    "EXPIRE",
    "PEXPIRE",
    "EXPIREAT",
    "PEXPIREAT",
    "PERSIST",
    "LPUSH",
    "RPUSH",
    "LPUSHX",
    "RPUSHX",
    "SADD",
    "XADD",
    "PFADD",
    "SETNX",
    "MSETNX",
    "HSETNX",
    "RENAMENX",
    "GEOADD",
    "CONFIG SET",
    "CLIENT PAUSE",
    "CLIENT UNPAUSE",
    "CLIENT NO-EVICT",
    "CLIENT NO-TOUCH",
    "SAVE",
    "BGSAVE",
    "BGREWRITEAOF",
    "KEYS",
];

/// Whether the asked commands include one that deletes or overwrites
pub fn is_final(ops: &[String]) -> bool {
    ops.iter().any(|o| !ONLY_ADDS.contains(&o.as_str()))
}

/// Redis's guard: a command's kind, and how the ask names it
pub struct RedisGuard;

impl OpGuard for RedisGuard {
    type Item = Cmd;
    type Kind = RedisKind;
    fn classify(c: &Cmd) -> Class<RedisKind> {
        kind(c)
    }
    /// The command (DEL); for a server or scripts write with a subcommand, both (CONFIG SET)
    fn label(c: &Cmd, k: RedisKind) -> String {
        if matches!(k, RedisKind::Server | RedisKind::Scripts)
            && c.args.len() > 1
            && matches!(c.name().as_str(), "CONFIG" | "SCRIPT" | "FUNCTION" | "ACL" | "CLIENT")
        {
            format!("{} {}", c.name(), c.upper(1).unwrap_or_default())
        } else {
            c.name()
        }
    }
    fn name(c: &Cmd) -> String {
        c.name()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::kinds;

    fn words(s: &str) -> Vec<String> {
        parse(s).unwrap()[0].args.iter().map(|a| String::from_utf8_lossy(a).into_owned()).collect()
    }

    #[test]
    fn splits_like_redis_cli() {
        assert_eq!(words("SET  greeting \"hello world\""), ["SET", "greeting", "hello world"]);
        assert_eq!(words(r#"SET k "a\"b\n""#), ["SET", "k", "a\"b\n"]);
        assert_eq!(words(r"SET k 'it\'s'"), ["SET", "k", "it's"]);
        assert_eq!(parse(r#"SET k "\x41\x42""#).unwrap()[0].args[2], b"AB");
        // one command per line; comments and blank lines skipped
        let c = parse("# top ten\n\nZRANGE lb 0 9 REV WITHSCORES\nGET a").unwrap();
        assert_eq!((c.len(), c[0].line, c[1].line), (2, 2, 3));
        assert!(c[0].has("withscores"));
    }

    #[test]
    fn says_where_the_text_is_wrong() {
        let e = parse("GET \"open").unwrap_err();
        assert_eq!((e.line, e.col), (0, Some(4)));
        assert!(parse("SET k \"a\"b").is_err());
        assert!(parse("# only a comment").is_err());
    }

    #[test]
    fn classifies_for_the_guard() {
        let k = |s: &str| kind(&parse(s).unwrap()[0]);
        assert_eq!(k("get a"), Class::Read);
        assert_eq!(k("DEL a b"), Class::Write(RedisKind::Keys));
        assert_eq!(k("KEYS session:*"), Class::Write(RedisKind::KeysCmd));
        assert_eq!(k("CONFIG GET maxmemory"), Class::Read);
        assert_eq!(k("config set maxmemory 1gb"), Class::Write(RedisKind::Server));
        assert_eq!(k("SORT list STORE out"), Class::Write(RedisKind::Keys));
        assert_eq!(k("SORT list"), Class::Read);
        assert_eq!(k("JSON.SET doc $ 1"), Class::Unknown);
        assert!(matches!(k("SELECT 1"), Class::Refused(_)));
        assert!(matches!(k("MULTI"), Class::Refused(_)));
        let (ops, unknown) = kinds::ops_of::<RedisGuard>(&parse("DEL a\nGET b\nEXPIRE c 10\nDEL d").unwrap());
        assert_eq!(ops, vec![(RedisKind::Keys, "DEL".to_string()), (RedisKind::Expire, "EXPIRE".to_string())]);
        assert!(!unknown);
        assert!(is_final(&["DEL".into()]));
        assert!(!is_final(&["LPUSH".into(), "KEYS".into()]));
        assert!(!is_final(&["CONFIG SET".into(), "CLIENT PAUSE".into()]));
        assert!(is_final(&["CONFIG RESETSTAT".into()]));
        assert!(is_final(&["CLIENT KILL".into()]));
        assert!(is_final(&["SCRIPT FLUSH".into()]));
    }
}
