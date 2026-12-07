//! The key types ypacapy reads, as TYPE names them: each one's O(1) length, the command that reads it whole, and its
//! name in words. A module's type (or none, for a key that's gone) is none of these.

use super::values::quoted;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum RedisType {
    String,
    Hash,
    List,
    Set,
    Zset,
    Stream,
}

impl RedisType {
    /// TYPE's reply: string, hash, list, set, zset, stream
    pub fn of(reply: &str) -> Option<RedisType> {
        Some(match reply {
            "string" => RedisType::String,
            "hash" => RedisType::Hash,
            "list" => RedisType::List,
            "set" => RedisType::Set,
            "zset" => RedisType::Zset,
            "stream" => RedisType::Stream,
            _ => return None,
        })
    }

    /// STRLEN (bytes), HLEN, LLEN, SCARD, ZCARD or XLEN
    pub fn len_cmd(self) -> &'static str {
        match self {
            RedisType::String => "STRLEN",
            RedisType::Hash => "HLEN",
            RedisType::List => "LLEN",
            RedisType::Set => "SCARD",
            RedisType::Zset => "ZCARD",
            RedisType::Stream => "XLEN",
        }
    }

    /// For WRONGTYPE: the command that reads a key of this type whole
    pub fn reader(self, key: &str) -> String {
        let k = if key.chars().any(|c| c.is_whitespace() || c == '"' || c == '\'') { quoted(key.as_bytes()) } else { key.to_string() };
        match self {
            RedisType::String => format!("GET {k}"),
            RedisType::Hash => format!("HGETALL {k}"),
            RedisType::List => format!("LRANGE {k} 0 -1"),
            RedisType::Set => format!("SMEMBERS {k}"),
            RedisType::Zset => format!("ZRANGE {k} 0 -1 WITHSCORES"),
            RedisType::Stream => format!("XRANGE {k} - +"),
        }
    }

    /// "a sorted set"
    pub fn words(self) -> &'static str {
        match self {
            RedisType::String => "a string",
            RedisType::Hash => "a hash",
            RedisType::List => "a list",
            RedisType::Set => "a set",
            RedisType::Zset => "a sorted set",
            RedisType::Stream => "a stream",
        }
    }
}
