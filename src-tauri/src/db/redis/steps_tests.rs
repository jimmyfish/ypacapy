//! Redis's part of the shared console run (step_run), pinned before each command is classified once: the guard's
//! ops (kind, COMMAND) in Commands to ask about's order, whether a command is unknown, which commands count as a
//! write (the last one's reply says what it changed) and which leave the tree stale, and the parse error's box.
//! Every expected value is what the run gave when redis_cli::kind was asked again per use. Written against the
//! shared classifier (guard/ops.rs OpGuard) with `RedisGuard` in redis/cli.rs, as EsGuard is for Elasticsearch.
//!
//! The adapters at the top are the only place that names the run's API: rename there if the shape moves.

use super::*;
use crate::db::kinds::{self, Class, OpGuard, WriteKind};
use crate::db::redis::cli::{self, RedisGuard};
use crate::db::tests::conn;

// ---------- adapters ----------

fn parsed(sql: &str) -> Result<Vec<Cmd>, Box<RunError>> {
    RedisSteps::parse(sql, &conn(Engine::Redis))
}

fn cmds(sql: &str) -> Vec<Cmd> {
    cli::parse(sql).unwrap_or_else(|e| panic!("{sql}: {}", e.message))
}

/// The guard's ops by name, and whether a command is unknown, each command classified once
fn ops(sql: &str) -> (Vec<(&'static str, String)>, bool) {
    let (ops, unknown) = kinds::ops_of::<RedisGuard>(&cmds(sql));
    (kinds::named(ops), unknown)
}

/// The one command's flags from its class: (wrote, ddl)
fn flags(sql: &str) -> (bool, bool) {
    match RedisGuard::classify(&cmds(sql)[0]) {
        Class::Write(k) => (true, k.is_ddl()),
        _ => (false, false),
    }
}

fn op(k: &'static str, o: &str) -> (&'static str, String) {
    (k, o.to_string())
}

// ---------- ops ----------

#[test]
fn ops_come_in_commands_to_ask_abouts_order() {
    // written in another order: sorted by RedisKind's rows (strings, hashes, …, server, KEYS), stable within a kind
    let (o, unknown) = ops("EXPIRE c 10\nSET a 1\nFLUSHDB\nHSET h f v\nKEYS *\nCONFIG SET maxmemory 1gb\nZADD z 1 m\nAPPEND a x");
    assert_eq!(
        o,
        vec![
            op("strings", "SET"),
            op("strings", "APPEND"),
            op("hashes", "HSET"),
            op("zsets", "ZADD"),
            op("expire", "EXPIRE"),
            op("flush", "FLUSHDB"),
            op("server", "CONFIG SET"),
            op("KEYS", "KEYS")
        ]
    );
    assert!(!unknown);
}

#[test]
fn each_op_once_reads_never() {
    let (o, unknown) = ops("DEL a\nGET b\nEXPIRE c 10\nDEL d");
    assert_eq!(o, vec![op("keys", "DEL"), op("expire", "EXPIRE")]);
    assert!(!unknown);
    assert_eq!(ops("GET a\nHGETALL h\nCONFIG GET maxmemory\nSORT l"), (vec![], false));
}

#[test]
fn subcommands_name_the_op() {
    let (o, _) = ops("SCRIPT FLUSH\nFUNCTION DELETE lib\nCLIENT KILL ID 7\nACL DELUSER bob");
    assert_eq!(o, vec![op("scripts", "FUNCTION DELETE"), op("server", "SCRIPT FLUSH"), op("server", "CLIENT KILL"), op("server", "ACL DELUSER")]);
    // a write kind that isn't server or scripts keeps the bare name
    assert_eq!(ops("SORT l STORE out").0, vec![op("keys", "SORT")]);
    assert_eq!(ops("GEORADIUS g 0 0 5 km STORE out").0, vec![op("zsets", "GEORADIUS")]);
}

#[test]
fn an_unknown_command_asks_as_unreadable() {
    assert_eq!(ops("JSON.SET doc $ 1\nGET a"), (vec![], true));
    let (o, unknown) = ops("JSON.SET doc $ 1\nDEL a");
    assert_eq!((o, unknown), (vec![op("keys", "DEL")], true));
}

#[test]
fn a_refused_command_is_never_sent() {
    // the run's box reads "Capy won't send SELECT" with this reason, and "Nothing was sent to …"
    let c = &cmds("GET a\nselect 1")[1];
    assert_eq!(
        RedisGuard::classify(c),
        Class::Refused("Capy stays on this connection's database. To work in another, add a connection with that database number.")
    );
    assert_eq!(RedisGuard::name(c), "SELECT");
    assert_eq!(RedisGuard::classify(&cmds("CLIENT REPLY OFF")[0]), Class::Refused("CLIENT REPLY would stop the replies the console shows."));
    assert_eq!(RedisGuard::classify(&cmds("MULTI")[0]), Class::Refused("Transactions are not available in the console yet. Each command runs on its own."));
    assert_eq!(flags("SUBSCRIBE ch"), (false, false), "refused: never a write");
    // the parse itself takes them: the run refuses them, after reading every command
    assert_eq!(parsed("GET a\nselect 1").map(|c| c.len()).ok(), Some(2));
}

// ---------- wrote and ddl, per command ----------

#[test]
fn wrote_and_ddl_per_command() {
    // (command, wrote, ddl): ddl is a write of a kind in VOCAB.ddl, "keys" or "flush"
    let table: &[(&str, bool, bool)] = &[
        ("GET a", false, false),
        ("SET a 1", true, false),
        ("DEL a b", true, true),
        ("UNLINK a", true, true),
        ("RENAME a b", true, true),
        ("FLUSHDB", true, true),
        ("FLUSHALL ASYNC", true, true),
        ("SWAPDB 0 1", true, true),
        ("EXPIRE a 10", true, false),
        ("HSET h f v", true, false),
        ("LPUSH l x", true, false),
        ("XADD s * f v", true, false),
        // KEYS is its own kind (a read that blocks the server), so it counts as a write, and its kind isn't "keys"
        ("KEYS session:*", true, false),
        ("SORT l STORE out", true, true),
        ("SORT l", false, false),
        ("BITFIELD b SET u8 0 1", true, false),
        ("BITFIELD_RO b GET u8 0", false, false),
        ("CONFIG GET maxmemory", false, false),
        ("config set maxmemory 1gb", true, false),
        ("SCRIPT LOAD x", false, false),
        ("SCRIPT FLUSH", true, false),
        ("EVAL \"return 1\" 0", true, false),
        // an unknown command is neither: it asks as unreadable, and the reply isn't read as a change
        ("JSON.SET doc $ 1", false, false),
    ];
    for (cmd, wrote, ddl) in table {
        assert_eq!(flags(cmd), (*wrote, *ddl), "{cmd}");
    }
}

// ---------- the parse error's box (TextErr) ----------

#[test]
fn a_parse_error_says_where_with_a_caret() {
    let src = "GET \"open";
    let e = parsed(src).expect_err("an unclosed quote");
    assert_eq!(e.title, "Capy couldn't make sense of the command");
    assert_eq!(e.message, "A double quote is not closed");
    assert_eq!(e.says.as_deref(), Some("A double quote is not closed at line 1, column 5\nGET \"open\n    ^"));
    assert_eq!(e.hint.as_deref(), Some("Capy reads it before sending, so nothing was sent to test."));
}

#[test]
fn the_caret_counts_characters_on_the_line_it_is_on() {
    // line 2; the column is in characters, so the é before it is one
    let src = "PING\nSET é \"a\"b";
    let e = parsed(src).expect_err("no space after the closing quote");
    assert_eq!(e.says.as_deref(), Some("A closing quote must be followed by a space at line 2, column 10\nSET é \"a\"b\n         ^"));
    let src = "SET k 'it";
    assert_eq!(
        parsed(src).expect_err("an unclosed single quote").says.as_deref(),
        Some("A single quote is not closed at line 1, column 7\nSET k 'it\n      ^")
    );
}

#[test]
fn no_command_says_line_1_column_1() {
    let src = "# only a comment";
    let e = parsed(src).expect_err("nothing to run");
    assert_eq!(e.says.as_deref(), Some("There is no command to run at line 1, column 1\n# only a comment\n^"));
}

// the parser's own error, rendered without the run around it
#[test]
fn the_parsers_error_renders_the_same() {
    let src = "GET a\nGET \"b";
    let e = cli::parse(src).unwrap_err();
    assert_eq!(e.message, "A double quote is not closed");
    assert_eq!(e.says(src), "A double quote is not closed at line 2, column 5\nGET \"b\n    ^");
}
