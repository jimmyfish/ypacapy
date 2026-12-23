//! Delete all keys under a prefix: the MATCH pattern it scans with, when it falls back from UNLINK to DEL, its
//! History row, and (ignored, against a server) the sweep through the command's own `unlink`.

use super::*;

// ---------- match_pattern ----------

#[test]
fn a_plain_prefix_matches_everything_under_it() {
    assert_eq!(match_pattern("config:app:"), "config:app:*");
    assert_eq!(match_pattern("dev.checkout-eu:"), "dev.checkout-eu:*");
}

#[test]
fn glob_characters_in_a_prefix_match_only_themselves() {
    // sale[1]: unescaped would match sale1: and not itself
    assert_eq!(match_pattern("sale[1]:"), r"sale\[1\]:*");
    assert_eq!(match_pattern("a*b?"), r"a\*b\?*");
    assert_eq!(match_pattern("[]*?"), r"\[\]\*\?*");
}

#[test]
fn a_backslash_is_escaped_first_so_it_doesnt_escape_what_follows() {
    assert_eq!(match_pattern(r"x\y"), r"x\\y*");
    // a prefix ending in \ must not turn the trailing * into a literal
    assert_eq!(match_pattern(r"x\"), r"x\\*");
    assert_eq!(match_pattern(r"\*"), r"\\\**");
}

#[test]
fn an_empty_prefix_matches_every_key() {
    assert_eq!(match_pattern(""), "*");
}

#[test]
fn other_characters_pass_through() {
    // ^ and - only mean something inside [...], which is escaped; spaces and UTF-8 are plain bytes to MATCH
    assert_eq!(match_pattern("a^b-c d:"), "a^b-c d:*");
    assert_eq!(match_pattern("café:ü:"), "café:ü:*");
}

// ---------- unknown_unlink ----------

#[test]
fn unlink_unknown_on_an_old_redis_falls_back_to_del() {
    // Redis 3.x wording
    assert!(unknown_unlink("ERR unknown command 'UNLINK'"));
    assert!(unknown_unlink("ERR unknown command 'unlink'"));
    // Redis 6/7 wording: backticks and the args
    assert!(unknown_unlink("ERR unknown command `unlink`, with args beginning with: `config:app:a`, "));
    assert!(unknown_unlink("ERR unknown command `UNLINK`, with args beginning with: "));
    assert!(unknown_unlink("err Unknown Command 'Unlink'"));
}

#[test]
fn other_errors_dont_fall_back() {
    // an ACL user without UNLINK may not have DEL either; the first error stops the run
    assert!(!unknown_unlink("NOPERM this user has no permissions to run the 'unlink' command"));
    assert!(!unknown_unlink("READONLY You can't write against a read only replica."));
    assert!(!unknown_unlink("ERR unknown command 'SCAN'"));
    assert!(!unknown_unlink("ERR unknown command `del`, with args beginning with: `k`, "));
    assert!(!unknown_unlink(""));
}

// ---------- history_entry ----------

#[test]
fn history_keeps_the_keys_gone_even_when_stopped_or_failed() {
    let conn = crate::db::tests::conn(Engine::Redis);
    let row = |stopped, error: Option<&str>| {
        let out = PrefixOutcome::Done { gone: 40, total: 2, deleted: vec![], stopped, error: error.map(Into::into), lost: false };
        let e = history_entry(&conn, "0".into(), line("cart:"), 1, 5, &out).unwrap();
        assert_eq!((e.sql.as_str(), e.database.as_str(), e.rows), ("UNLINK cart:*", "0", Some(40)));
        (e.status, e.error)
    };
    assert_eq!(row(false, None), ("ok".into(), None));
    assert_eq!(row(true, None), ("cancelled".into(), None));
    assert_eq!(row(false, Some("NOPERM")), ("error".into(), Some("NOPERM".into())));
}

// ---------- against a server ----------

/// SCAN with `pattern` from 0 until the cursor is 0 again, every key it finds (a key may come back twice)
async fn scan_all(c: &mut MultiplexedConnection, pattern: &str) -> HashSet<Vec<u8>> {
    let (mut cursor, mut out) = (0u64, HashSet::new());
    loop {
        let (next, keys): (String, Vec<Vec<u8>>) =
            ::redis::cmd("SCAN").arg(cursor).arg("MATCH").arg(pattern).arg("COUNT").arg(1000).query_async(c).await.unwrap();
        out.extend(keys);
        cursor = next.parse().unwrap();
        if cursor == 0 {
            return out;
        }
    }
}

/// The command's sweep without its AppHandle, Ctx and Stop: SCAN MATCH match_pattern(prefix) COUNT 1000, each batch
/// through the command's own `unlink`. Gives (keys gone, SCAN calls, the delete command it ended on).
async fn sweep_prefix(c: &mut MultiplexedConnection, prefix: &str) -> (u64, u64, &'static str) {
    let pattern = match_pattern(prefix);
    let (mut cursor, mut gone, mut steps, mut del) = (0u64, 0u64, 0u64, "UNLINK");
    loop {
        let (next, keys): (String, Vec<Vec<u8>>) =
            ::redis::cmd("SCAN").arg(cursor).arg("MATCH").arg(&pattern).arg("COUNT").arg(1000).query_async(c).await.unwrap();
        steps += 1;
        if !keys.is_empty() {
            gone += unlink(c, &keys, &mut del, 10).await.unwrap_or_else(|_| panic!("UNLINK of a batch under {prefix}"));
        }
        cursor = next.parse().unwrap();
        if cursor == 0 {
            return (gone, steps, del);
        }
    }
}

/// 2,500 keys under a prefix go, in several SCAN batches; the key named the prefix without its separator, a sibling
/// prefix and a key sale[1]: would match unescaped all stay. Database 14 (against_a_server flushes 15 while this
/// runs), only its own keys touched.
/// YPACAPY_TEST_REDIS=localhost:6379 cargo test --lib redis -- --ignored
#[tokio::test]
#[ignore]
async fn deletes_every_key_under_a_prefix() {
    let host = std::env::var("YPACAPY_TEST_REDIS").unwrap_or_else(|_| "localhost:6379".into());
    let (h, p) = host.split_once(':').unwrap_or((&host, "6379"));
    let conn: Conn =
        toml::from_str(&format!("id = \"\"\nname = \"test\"\nengine = \"redis\"\nhost = \"{h}\"\nport = {p}\ndatabase = \"14\"\nconnectTimeout = 5\n"))
            .unwrap();
    let open = connect(&conn, None).await.expect("a Redis at YPACAPY_TEST_REDIS");
    let mut c = open.browse();

    // unique per run, so a key left by a run that failed doesn't count
    let stamp = format!("{}{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis());
    let prefix = format!("t:{stamp}:del:");
    let under: Vec<String> = (0..2500).map(|i| format!("{prefix}{i:04}")).collect();
    let glob = format!("t:{stamp}:sale[1]:");
    let globbed = [format!("{glob}a"), format!("{glob}b")];
    // what must stay: the prefix's own name without ":", a sibling that shares its first bytes, a key elsewhere, and
    // sale1: (what sale[1]:* matches unescaped)
    let stay = [format!("t:{stamp}:del"), format!("t:{stamp}:delta:1"), format!("t:{stamp}:other:1"), format!("t:{stamp}:sale1:a")];

    let mut pipe = ::redis::pipe();
    for (i, k) in under.iter().enumerate() {
        // a few hashes among the strings: UNLINK takes any type
        if i % 10 == 0 {
            pipe.cmd("HSET").arg(k).arg("f").arg(i).ignore();
        } else {
            pipe.cmd("SET").arg(k).arg(i).ignore();
        }
    }
    for k in globbed.iter().chain(&stay) {
        pipe.cmd("SET").arg(k).arg("v").ignore();
    }
    let _: () = pipe.query_async(&mut c).await.unwrap();
    // the decoy is real: unescaped, the glob prefix's MATCH would take sale1:a with it
    assert!(scan_all(&mut c, &format!("{glob}*")).await.contains(format!("t:{stamp}:sale1:a").as_bytes()));

    let (gone, steps, del) = sweep_prefix(&mut c, &prefix).await;
    assert_eq!(gone, 2500, "UNLINK's counts add up to every key under the prefix, none twice");
    assert!(steps > 1, "2,500 keys take more than one SCAN at COUNT 1000");
    assert_eq!(del, "UNLINK", "a Redis 4.0+ never falls back to DEL");
    assert!(scan_all(&mut c, &match_pattern(&prefix)).await.is_empty());

    let (gone, _, _) = sweep_prefix(&mut c, &glob).await;
    assert_eq!(gone, 2);

    // the rest, read by name rather than SCAN
    let exists: u64 = ::redis::cmd("EXISTS").arg(&stay[..]).query_async(&mut c).await.unwrap();
    assert_eq!(exists, stay.len() as u64, "only keys under the prefix go");
    let exists: u64 = ::redis::cmd("EXISTS").arg(&under[..]).arg(&globbed[..]).query_async(&mut c).await.unwrap();
    assert_eq!(exists, 0);

    // a prefix nothing is under: one pass, nothing sent to UNLINK
    let (gone, _, _) = sweep_prefix(&mut c, &format!("t:{stamp}:none:")).await;
    assert_eq!(gone, 0);

    let _: u64 = ::redis::cmd("DEL").arg(&stay[..]).query_async(&mut c).await.unwrap();
}
