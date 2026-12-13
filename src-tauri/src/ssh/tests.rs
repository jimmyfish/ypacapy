//! The SSH tunnel's pure helpers (T29), written against the contract, not the code: known_hosts read and written as
//! text (lookup, host_pattern, append, remove, fingerprint) and ~/.ssh/config's Host entries (config::parse). No file,
//! network or keychain is touched. Round 2 adds known_hosts::first_key (the Host key line without the network) and
//! the SOCKS5 door's byte parsers (socks5::parse_greeting / parse_auth / parse_connect / reply).
//!
//! Fixtures, made once with OpenSSH's own tools (fixture creation, not part of the run):
//! - ED25519_A / ED25519_B / RSA / RSA_B / ECDSA: real public keys from `ssh-keygen -t ed25519 -f k -N '' -C ''`,
//!   `ssh-keygen -t rsa -b 1024 -f r -N '' -C ''` and `ssh-keygen -t ecdsa -b 256 -f e -N '' -C ''` (real keys, so an
//!   implementation that parses them still works); each *_FP is what `ssh-keygen -lf <key>.pub` printed.
//! - HASHED_22 / HASHED_2222: a known_hosts holding "bastion.example.com ssh-ed25519 <ED25519_A>" and
//!   "[bastion.example.com]:2222 ssh-ed25519 <ED25519_A>", hashed with `ssh-keygen -H -f kh`. `ssh-keygen -F
//!   bastion.example.com -f kh` found line 1 and `-F '[bastion.example.com]:2222'` found line 2, and a check of
//!   base64(HMAC-SHA1(key = base64-decoded salt, msg = name)) == hash confirmed each one matches only its own name.

use super::known_hosts::*;

const HOST: &str = "bastion.example.com";

const ED25519_A: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIFbd1X5XajfWA+U0ocfGry9xPpj9tjHYrO5GhhlDstis";
const ED25519_A_FP: &str = "SHA256:suAydZcM8aq+OuGgNy+KUnhuQDE8dFyOybTipsfqtKY";
const ED25519_B: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIDwajq9qEmSBiTU9QE2mQ3lBzd9t4igZN8GhgWop4nOd";
const ED25519_B_FP: &str = "SHA256:86g0aQHKfKZJj8KSX54CgeiPiu/uxfi568IxthZJGrc";
const RSA: &str = "AAAAB3NzaC1yc2EAAAADAQABAAAAgQDMAM/h7BFMFFIG8Aghyeko1tezmmKTWro6xndrRdLZ9ABsLGRt4wbPK8ud24cFLs40rFWWCnLJlVhGSaZOi+40H8elbigz0GTthF5vyMmdcDbA0b0HZgiFwTR21ce2KfVJY5T16mU4i1Vs9Jf58EPcZMm0r+/FTQ+1EO3w5fZ/0Q==";
const RSA_FP: &str = "SHA256:NbEX+I909ldv6NYPdI/NYicUFEvvAQPE5XAUgtSRFXU";
const RSA_B: &str = "AAAAB3NzaC1yc2EAAAADAQABAAAAgQCcIQKUtD+pg8jiewF2sS8Y8HRZit09peazWrpAAEvzmRL252TKo3uRxUoVNCd8tI454ZqryELRmdj4jHGIYyxGvrFdmmq2fHlwlhRWSbhCfdl8gKQk35vd8lKivHvS0JpOghOUmAMxQvnq7jx/FyFNIL8+mOsOzgFzPHeFGtoUFQ==";
const ECDSA: &str = "AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBLsGmob676iBczHbCnJAPWdUOjZjCbRCCSOQgFkDHBezbGENIIKjboiMXQZ2jKrx+4Nn9Dbbwubf0dGFp01KIf8=";

/// "bastion.example.com" hashed (port 22)
const HASHED_22: &str = "|1|g26wam/T83NUNnT65SC0+Ppj8SI=|0WnTnZ0MrmYKiugHKU9gs+IDQqM=";
/// "[bastion.example.com]:2222" hashed
const HASHED_2222: &str = "|1|3H2v8bV1+N9z4R/ocZWIhoPTuzM=|X6VnzQ4WMJ0TvUhs1jx9/+Rzkac=";

const ED: &str = "ssh-ed25519";
const RS: &str = "ssh-rsa";

/// Lookup as text, for assertion messages (the contract doesn't promise Debug or PartialEq on it)
fn show(l: &Lookup) -> String {
    match l {
        Lookup::Known => "Known".into(),
        Lookup::Unknown => "Unknown".into(),
        Lookup::Changed { line, old_type, old_b64 } => format!("Changed {{ line: {line}, old_type: {old_type}, old_b64: {old_b64} }}"),
    }
}

fn assert_known(l: Lookup) {
    assert!(matches!(l, Lookup::Known), "want Known, got {}", show(&l));
}

fn assert_unknown(l: Lookup) {
    assert!(matches!(l, Lookup::Unknown), "want Unknown, got {}", show(&l));
}

fn assert_changed(l: Lookup, want_line: u32, want_type: &str, want_b64: &str) {
    match &l {
        Lookup::Changed { line, old_type, old_b64 } => {
            assert_eq!(*line, want_line, "the old key's line, 1-based");
            assert_eq!(old_type, want_type);
            assert_eq!(old_b64, want_b64);
        }
        _ => panic!("want Changed at line {want_line}, got {}", show(&l)),
    }
}

// ---------- lookup ----------

#[test]
fn lookup_a_saved_key_is_known() {
    let text = format!("{HOST} {ED} {ED25519_A}\n");
    assert_known(lookup(&text, HOST, 22, ED, ED25519_A));
}

#[test]
fn lookup_a_line_with_a_trailing_comment_still_matches() {
    let text = format!("{HOST} {ED} {ED25519_A} ops@laptop\n");
    assert_known(lookup(&text, HOST, 22, ED, ED25519_A));
}

#[test]
fn lookup_a_host_with_no_line_is_unknown() {
    let text = format!("other.example.com {ED} {ED25519_A}\n");
    assert_unknown(lookup(&text, HOST, 22, ED, ED25519_A));
    assert_unknown(lookup("", HOST, 22, ED, ED25519_A));
}

#[test]
fn lookup_a_name_is_matched_whole_not_as_a_prefix() {
    let text = format!("{HOST} {ED} {ED25519_A}\n");
    assert_unknown(lookup(&text, "bastion.example", 22, ED, ED25519_A));
    assert_unknown(lookup(&text, "bastion.example.com.au", 22, ED, ED25519_A));
}

#[test]
fn lookup_a_different_key_of_the_same_type_is_changed_with_its_line() {
    // comments and blank lines count toward the line number: it's the file's own line
    let text = format!("# my hosts\n\nother.example.com {ED} {ED25519_B}\n{HOST} {ED} {ED25519_A}\n");
    assert_changed(lookup(&text, HOST, 22, ED, ED25519_B), 4, ED, ED25519_A);
}

#[test]
fn lookup_changed_names_the_first_old_line() {
    let text = format!("{HOST} {ED} {ED25519_A}\nweb.example.com {ED} {ED25519_A}\n{HOST} {ED} {ED25519_A}\n");
    assert_changed(lookup(&text, HOST, 22, ED, ED25519_B), 1, ED, ED25519_A);
}

#[test]
fn lookup_changed_rsa_reports_rsa() {
    let text = format!("{HOST} {RS} {RSA}\n");
    assert_changed(lookup(&text, HOST, 22, RS, RSA_B), 1, RS, RSA);
}

#[test]
fn lookup_port_22_uses_the_plain_name() {
    let text = format!("{HOST} {ED} {ED25519_A}\n");
    assert_known(lookup(&text, HOST, 22, ED, ED25519_A));
}

#[test]
fn lookup_a_port_22_entry_does_not_answer_for_port_2222() {
    let text = format!("{HOST} {ED} {ED25519_A}\n");
    assert_unknown(lookup(&text, HOST, 2222, ED, ED25519_A));
    // nor is a different key at 2222 a change: there's nothing saved for [host]:2222
    assert_unknown(lookup(&text, HOST, 2222, ED, ED25519_B));
}

#[test]
fn lookup_other_ports_use_the_bracketed_name() {
    let text = format!("[{HOST}]:2222 {ED} {ED25519_A}\n");
    assert_known(lookup(&text, HOST, 2222, ED, ED25519_A));
    assert_changed(lookup(&text, HOST, 2222, ED, ED25519_B), 1, ED, ED25519_A);
    // and it isn't the port-22 entry
    assert_unknown(lookup(&text, HOST, 22, ED, ED25519_A));
    assert_unknown(lookup(&text, HOST, 2200, ED, ED25519_A));
}

#[test]
fn lookup_hashed_entries() {
    let text = format!("{HASHED_22} {ED} {ED25519_A}\n");
    assert_known(lookup(&text, HOST, 22, ED, ED25519_A));
    assert_changed(lookup(&text, HOST, 22, ED, ED25519_B), 1, ED, ED25519_A);
    // the hash is of "bastion.example.com" only: another host or port doesn't match it
    assert_unknown(lookup(&text, "web.example.com", 22, ED, ED25519_A));
    assert_unknown(lookup(&text, HOST, 2222, ED, ED25519_A));
}

#[test]
fn lookup_hashed_entry_for_a_bracketed_port() {
    let text = format!("# hashed by ssh-keygen -H\n{HASHED_22} {ED} {ED25519_B}\n{HASHED_2222} {ED} {ED25519_A}\n");
    assert_known(lookup(&text, HOST, 2222, ED, ED25519_A));
    assert_changed(lookup(&text, HOST, 2222, ED, ED25519_B), 3, ED, ED25519_A);
    assert_known(lookup(&text, HOST, 22, ED, ED25519_B));
}

#[test]
fn lookup_comma_lists() {
    let text = format!("web.example.com,{HOST},10.0.0.5 {ED} {ED25519_A}\n");
    assert_known(lookup(&text, HOST, 22, ED, ED25519_A));
    assert_known(lookup(&text, "web.example.com", 22, ED, ED25519_A));
    assert_known(lookup(&text, "10.0.0.5", 22, ED, ED25519_A));
    assert_changed(lookup(&text, "10.0.0.5", 22, ED, ED25519_B), 1, ED, ED25519_A);
    // a bracketed name inside a list
    let text = format!("[{HOST}]:2222,[10.0.0.5]:2222 {ED} {ED25519_A}\n");
    assert_known(lookup(&text, "10.0.0.5", 2222, ED, ED25519_A));
    assert_unknown(lookup(&text, "10.0.0.5", 22, ED, ED25519_A));
}

#[test]
fn lookup_ignores_comments_blank_lines_and_marker_lines() {
    // a @cert-authority or @revoked line naming this host isn't a saved host key: the contract has lookup ignore
    // every line starting with "@", so neither makes a different key look changed
    let text = format!(
        "# {HOST} {ED} {ED25519_B}\n\n   \n@cert-authority {HOST} {ED} {ED25519_B}\n@revoked {HOST} {ED} {ED25519_B}\n"
    );
    assert_unknown(lookup(&text, HOST, 22, ED, ED25519_A));
    // and with the real line after them, the line number still counts them
    let text = format!("{text}{HOST} {ED} {ED25519_A}\n");
    assert_known(lookup(&text, HOST, 22, ED, ED25519_A));
    assert_changed(lookup(&text, HOST, 22, ED, ED25519_B), 6, ED, ED25519_A);
}

#[test]
fn lookup_several_keys_for_one_host_one_matching_is_known() {
    let text = format!("{HOST} {RS} {RSA}\n{HOST} {ED} {ED25519_B}\n{HOST} {ED} {ED25519_A}\n");
    // ED25519_B is a non-matching key of the same type, but another line holds the offered key: OpenSSH says OK
    assert_known(lookup(&text, HOST, 22, ED, ED25519_A));
    assert_known(lookup(&text, HOST, 22, RS, RSA));
}

/// OpenSSH compares a server's key only with saved keys of the same type: a host with an ed25519 line whose server
/// offers RSA is new for RSA (ssh asks to add it, it doesn't warn of a changed key). Only a same-type key with a
/// different blob is a change. So a type-only difference is Unknown, not Changed.
#[test]
fn lookup_a_key_of_another_type_only_is_unknown_not_changed() {
    let text = format!("{HOST} {ED} {ED25519_A}\n");
    assert_unknown(lookup(&text, HOST, 22, RS, RSA));
    let text = format!("{HOST} {RS} {RSA}\n");
    assert_unknown(lookup(&text, HOST, 22, ED, ED25519_A));
    assert_unknown(lookup(&text, HOST, 22, "ecdsa-sha2-nistp256", ECDSA));
}

#[test]
fn lookup_a_changed_same_type_key_wins_over_a_matching_other_type() {
    // RSA matches, but the ed25519 offered differs from the saved ed25519: that's a change for ed25519
    let text = format!("{HOST} {RS} {RSA}\n{HOST} {ED} {ED25519_A}\n");
    assert_changed(lookup(&text, HOST, 22, ED, ED25519_B), 2, ED, ED25519_A);
}

// ---------- host_pattern / append ----------

#[test]
fn host_pattern_is_plain_for_22_and_bracketed_otherwise() {
    assert_eq!(host_pattern(HOST, 22), HOST);
    assert_eq!(host_pattern(HOST, 2222), format!("[{HOST}]:2222"));
    assert_eq!(host_pattern("10.0.0.5", 2200), "[10.0.0.5]:2200");
}

#[test]
fn append_to_empty_text() {
    assert_eq!(append("", HOST, 22, ED, ED25519_A), format!("{HOST} {ED} {ED25519_A}\n"));
}

#[test]
fn append_after_a_trailing_newline() {
    let text = format!("other.example.com {ED} {ED25519_B}\n");
    assert_eq!(append(&text, HOST, 22, ED, ED25519_A), format!("{text}{HOST} {ED} {ED25519_A}\n"));
}

#[test]
fn append_adds_the_missing_newline_first() {
    let text = format!("other.example.com {ED} {ED25519_B}");
    assert_eq!(append(&text, HOST, 22, ED, ED25519_A), format!("{text}\n{HOST} {ED} {ED25519_A}\n"));
}

#[test]
fn append_writes_the_bracketed_name_for_other_ports() {
    assert_eq!(append("", HOST, 2222, RS, RSA), format!("[{HOST}]:2222 {RS} {RSA}\n"));
}

#[test]
fn append_then_lookup_is_known() {
    let text = format!("{HOST} {ED} {ED25519_B}\n");
    let text = append(&text, HOST, 2222, ED, ED25519_A);
    assert_known(lookup(&text, HOST, 2222, ED, ED25519_A));
    // the port-22 entry is untouched
    assert_known(lookup(&text, HOST, 22, ED, ED25519_B));
}

// ---------- remove ----------

#[test]
fn remove_a_plain_line() {
    let text = format!("# keep me\nweb.example.com {ED} {ED25519_B}\n{HOST} {ED} {ED25519_A}\n10.0.0.5 {RS} {RSA}\n");
    let (out, n) = remove(&text, HOST, 22);
    assert_eq!(out, format!("# keep me\nweb.example.com {ED} {ED25519_B}\n10.0.0.5 {RS} {RSA}\n"));
    assert_eq!(n, 1);
}

#[test]
fn remove_every_line_for_the_host() {
    let text = format!("{HOST} {RS} {RSA}\nweb.example.com {ED} {ED25519_B}\n{HOST} {ED} {ED25519_A}\n");
    let (out, n) = remove(&text, HOST, 22);
    assert_eq!(out, format!("web.example.com {ED} {ED25519_B}\n"));
    assert_eq!(n, 2);
}

#[test]
fn remove_a_bracketed_line_only_for_its_port() {
    let text = format!("{HOST} {ED} {ED25519_B}\n[{HOST}]:2222 {ED} {ED25519_A}\n[{HOST}]:2200 {ED} {ED25519_A}\n");
    let (out, n) = remove(&text, HOST, 2222);
    assert_eq!(out, format!("{HOST} {ED} {ED25519_B}\n[{HOST}]:2200 {ED} {ED25519_A}\n"));
    assert_eq!(n, 1);
    // port 22 takes the plain line and leaves the bracketed ones
    let (out, n) = remove(&text, HOST, 22);
    assert_eq!(out, format!("[{HOST}]:2222 {ED} {ED25519_A}\n[{HOST}]:2200 {ED} {ED25519_A}\n"));
    assert_eq!(n, 1);
}

#[test]
fn remove_hashed_lines() {
    let text = format!("{HASHED_22} {ED} {ED25519_A}\n{HASHED_2222} {ED} {ED25519_A}\nweb.example.com {ED} {ED25519_B}\n");
    let (out, n) = remove(&text, HOST, 22);
    assert_eq!(out, format!("{HASHED_2222} {ED} {ED25519_A}\nweb.example.com {ED} {ED25519_B}\n"));
    assert_eq!(n, 1);
    let (out, n) = remove(&text, HOST, 2222);
    assert_eq!(out, format!("{HASHED_22} {ED} {ED25519_A}\nweb.example.com {ED} {ED25519_B}\n"));
    assert_eq!(n, 1);
}

#[test]
fn remove_plain_and_hashed_together_counts_both() {
    let text = format!("{HOST} {RS} {RSA}\n{HASHED_22} {ED} {ED25519_A}\n");
    let (out, n) = remove(&text, HOST, 22);
    assert_eq!(out, "");
    assert_eq!(n, 2);
}

#[test]
fn remove_one_name_out_of_a_comma_list_keeps_the_rest() {
    let text = format!("web.example.com,{HOST},10.0.0.5 {ED} {ED25519_A}\n");
    let (out, n) = remove(&text, HOST, 22);
    assert_eq!(out, format!("web.example.com,10.0.0.5 {ED} {ED25519_A}\n"));
    assert_eq!(n, 1);
    // first and last in the list
    let (out, _) = remove(&format!("{HOST},10.0.0.5 {ED} {ED25519_A}\n"), HOST, 22);
    assert_eq!(out, format!("10.0.0.5 {ED} {ED25519_A}\n"));
    let (out, _) = remove(&format!("10.0.0.5,{HOST} {ED} {ED25519_A}\n"), HOST, 22);
    assert_eq!(out, format!("10.0.0.5 {ED} {ED25519_A}\n"));
    // a bracketed name in a list
    let (out, n) = remove(&format!("[{HOST}]:2222,[10.0.0.5]:2222 {ED} {ED25519_A}\n"), HOST, 2222);
    assert_eq!(out, format!("[10.0.0.5]:2222 {ED} {ED25519_A}\n"));
    assert_eq!(n, 1);
}

#[test]
fn remove_leaves_comments_markers_and_other_hosts_alone() {
    let text = format!(
        "# {HOST} was here\n\n@cert-authority {HOST} {ED} {ED25519_B}\n@revoked {HOST} {ED} {ED25519_B}\nweb.example.com {ED} {ED25519_B}\n{HOST} {ED} {ED25519_A}\n"
    );
    let (out, n) = remove(&text, HOST, 22);
    assert_eq!(
        out,
        format!("# {HOST} was here\n\n@cert-authority {HOST} {ED} {ED25519_B}\n@revoked {HOST} {ED} {ED25519_B}\nweb.example.com {ED} {ED25519_B}\n")
    );
    assert_eq!(n, 1);
}

#[test]
fn remove_a_host_that_isnt_there_changes_nothing() {
    let text = format!("# hosts\nweb.example.com {ED} {ED25519_B}\n{HASHED_2222} {ED} {ED25519_A}\n");
    let (out, n) = remove(&text, HOST, 22);
    assert_eq!(out, text);
    assert_eq!(n, 0);
    assert_eq!(remove("", HOST, 22), (String::new(), 0));
}

#[test]
fn remove_then_lookup_is_unknown() {
    let text = format!("{HOST} {ED} {ED25519_A}\n{HASHED_22} {ED} {ED25519_A}\nweb.example.com,{HOST} {ED} {ED25519_A}\n");
    let (out, n) = remove(&text, HOST, 22);
    assert_eq!(n, 3);
    // a new key now asks like a new one, not a changed one
    assert_unknown(lookup(&out, HOST, 22, ED, ED25519_B));
    assert_known(lookup(&out, "web.example.com", 22, ED, ED25519_A));
}

// ---------- fingerprint ----------

#[test]
fn fingerprint_matches_ssh_keygen() {
    assert_eq!(fingerprint(ED25519_A).unwrap(), ED25519_A_FP);
    assert_eq!(fingerprint(ED25519_B).unwrap(), ED25519_B_FP);
    // the RSA blob ends in "==" padding; the fingerprint never has any
    assert_eq!(fingerprint(RSA).unwrap(), RSA_FP);
    assert!(!fingerprint(RSA).unwrap().contains('='));
}

#[test]
fn fingerprint_of_bad_base64_is_an_error() {
    assert!(fingerprint("not base64!").is_err());
    assert!(fingerprint("AAAA$$$$").is_err());
}

// ---------- config::parse ----------

use super::config::parse;

#[test]
fn config_a_host_with_its_fields() {
    let hosts = parse(
        "Host bastion\n    HostName bastion.shop.id\n    Port 2222\n    User ops\n    IdentityFile ~/.ssh/id_ed25519\n",
    );
    assert_eq!(hosts.len(), 1);
    let h = &hosts[0];
    assert_eq!(h.alias, "bastion");
    assert_eq!(h.host_name, "bastion.shop.id");
    assert_eq!(h.port, Some(2222));
    assert_eq!(h.user.as_deref(), Some("ops"));
    // as written: the ~ isn't expanded here
    assert_eq!(h.identity_file.as_deref(), Some("~/.ssh/id_ed25519"));
}

#[test]
fn config_keywords_are_case_insensitive() {
    let hosts = parse("HOST db\n  hostname db.internal\n  PORT 2200\n  uSeR app\n  identityfile ~/.ssh/db\n");
    assert_eq!(hosts.len(), 1);
    let h = &hosts[0];
    assert_eq!(h.alias, "db");
    assert_eq!(h.host_name, "db.internal");
    assert_eq!(h.port, Some(2200));
    assert_eq!(h.user.as_deref(), Some("app"));
    assert_eq!(h.identity_file.as_deref(), Some("~/.ssh/db"));
}

#[test]
fn config_key_equals_value() {
    // ssh accepts "Key=value" and "Key = value"
    let hosts = parse("Host=jump\nHostName=jump.example.com\nPort=2022\nUser = ops\nIdentityFile = ~/.ssh/jump\n");
    assert_eq!(hosts.len(), 1);
    let h = &hosts[0];
    assert_eq!(h.alias, "jump");
    assert_eq!(h.host_name, "jump.example.com");
    assert_eq!(h.port, Some(2022));
    assert_eq!(h.user.as_deref(), Some("ops"));
    assert_eq!(h.identity_file.as_deref(), Some("~/.ssh/jump"));
}

#[test]
fn config_host_a_b_gives_two_entries() {
    let hosts = parse("Host a b\n  HostName shared.example.com\n  User ops\n");
    let aliases: Vec<&str> = hosts.iter().map(|h| h.alias.as_str()).collect();
    assert_eq!(aliases, ["a", "b"]);
    for h in &hosts {
        assert_eq!(h.host_name, "shared.example.com");
        assert_eq!(h.user.as_deref(), Some("ops"));
    }
}

#[test]
fn config_wildcard_and_negated_patterns_are_skipped() {
    let hosts = parse(
        "Host *\n  User everyone\n\nHost *.internal\n  User inside\n\nHost web?\n  Port 2201\n\nHost !bad\n  Port 2202\n\nHost good *.corp\n  HostName good.corp\n",
    );
    let aliases: Vec<&str> = hosts.iter().map(|h| h.alias.as_str()).collect();
    // only the plain name survives; a pattern beside it on the same Host line is dropped, the name isn't
    assert_eq!(aliases, ["good"]);
    assert_eq!(hosts[0].host_name, "good.corp");
}

#[test]
fn config_match_blocks_are_skipped() {
    let hosts = parse(
        "Host a\n  HostName a.example.com\n\nMatch host a.example.com exec \"true\"\n  User from-match\n  Port 9999\n\nHost b\n  HostName b.example.com\n  User bee\n",
    );
    let aliases: Vec<&str> = hosts.iter().map(|h| h.alias.as_str()).collect();
    assert_eq!(aliases, ["a", "b"]);
    // the Match block's settings don't leak into the Host before it
    assert_eq!(hosts[0].user, None);
    assert_eq!(hosts[0].port, None);
    // and the next Host block is read again
    assert_eq!(hosts[1].host_name, "b.example.com");
    assert_eq!(hosts[1].user.as_deref(), Some("bee"));
}

#[test]
fn config_first_value_wins() {
    let hosts = parse(
        "Host a\n  Port 2222\n  Port 3333\n  User first\n  User second\n  IdentityFile ~/.ssh/one\n  IdentityFile ~/.ssh/two\n  HostName first.example.com\n  HostName second.example.com\n",
    );
    let h = &hosts[0];
    assert_eq!(h.port, Some(2222));
    assert_eq!(h.user.as_deref(), Some("first"));
    assert_eq!(h.identity_file.as_deref(), Some("~/.ssh/one"));
    assert_eq!(h.host_name, "first.example.com");
}

#[test]
fn config_missing_hostname_is_the_alias() {
    let hosts = parse("Host db.shop.id\n  User ops\n");
    assert_eq!(hosts.len(), 1);
    assert_eq!(hosts[0].alias, "db.shop.id");
    assert_eq!(hosts[0].host_name, "db.shop.id");
    assert_eq!(hosts[0].port, None);
    assert_eq!(hosts[0].identity_file, None);
}

#[test]
fn config_comments_blank_lines_and_global_settings() {
    let hosts = parse(
        "# my config\nUser global\nServerAliveInterval 30\n\n# the jump box\nHost jump\n  # HostName commented.example.com\n  HostName jump.example.com\n\n\nHost web\n",
    );
    // settings before the first Host make no entry
    let aliases: Vec<&str> = hosts.iter().map(|h| h.alias.as_str()).collect();
    assert_eq!(aliases, ["jump", "web"]);
    assert_eq!(hosts[0].host_name, "jump.example.com");
    assert_eq!(hosts[1].host_name, "web");
}

#[test]
fn config_empty_text_has_no_hosts() {
    assert!(parse("").is_empty());
    assert!(parse("# nothing\n\n").is_empty());
}

// ---------- known_hosts::first_key (round 2: the SSH tab's Host key line, read without the network) ----------

/// first_key's answer as (line, wire type, base64), for short assertions
fn first(text: &str, host: &str, port: u16) -> Option<(u32, String, String)> {
    first_key(text, host, port)
}

fn some(line: u32, key_type: &str, b64: &str) -> Option<(u32, String, String)> {
    Some((line, key_type.to_string(), b64.to_string()))
}

#[test]
fn first_key_finds_the_host_line() {
    let text = format!("other.example.com {ED} {ED25519_B}\n{HOST} {ED} {ED25519_A}\n");
    assert_eq!(first(&text, HOST, 22), some(2, ED, ED25519_A));
}

#[test]
fn first_key_takes_the_first_line_of_any_type() {
    let text = format!("{HOST} {RS} {RSA}\n{HOST} {ED} {ED25519_A}\n");
    assert_eq!(first(&text, HOST, 22), some(1, RS, RSA));
    let text = format!("{HOST} ecdsa-sha2-nistp256 {ECDSA}\n{HOST} {RS} {RSA}\n");
    assert_eq!(first(&text, HOST, 22), some(1, "ecdsa-sha2-nistp256", ECDSA));
}

#[test]
fn first_key_line_is_the_files_own_1_based_line() {
    let text = format!("# my hosts\n\nweb.example.com {ED} {ED25519_B}\n{HOST} {ED} {ED25519_A} ops@laptop\n");
    assert_eq!(first(&text, HOST, 22), some(4, ED, ED25519_A));
}

#[test]
fn first_key_hashed_entries() {
    let text = format!("{HASHED_22} {ED} {ED25519_A}\n");
    assert_eq!(first(&text, HOST, 22), some(1, ED, ED25519_A));
    assert_eq!(first(&text, HOST, 2222), None);
    assert_eq!(first(&text, "web.example.com", 22), None);
    let text = format!("# hashed by ssh-keygen -H\n{HASHED_22} {ED} {ED25519_B}\n{HASHED_2222} {ED} {ED25519_A}\n");
    assert_eq!(first(&text, HOST, 2222), some(3, ED, ED25519_A));
    assert_eq!(first(&text, HOST, 22), some(2, ED, ED25519_B));
}

#[test]
fn first_key_bracketed_port_versus_port_22() {
    let text = format!("{HOST} {ED} {ED25519_B}\n[{HOST}]:2222 {ED} {ED25519_A}\n");
    assert_eq!(first(&text, HOST, 2222), some(2, ED, ED25519_A));
    assert_eq!(first(&text, HOST, 22), some(1, ED, ED25519_B));
    assert_eq!(first(&text, HOST, 2200), None);
    // a port-22 entry alone doesn't answer for another port, nor a bracketed one for 22
    assert_eq!(first(&format!("{HOST} {ED} {ED25519_A}\n"), HOST, 2222), None);
    assert_eq!(first(&format!("[{HOST}]:2222 {ED} {ED25519_A}\n"), HOST, 22), None);
}

#[test]
fn first_key_comma_lists_and_whole_names() {
    let text = format!("web.example.com,{HOST},10.0.0.5 {ED} {ED25519_A}\n");
    assert_eq!(first(&text, HOST, 22), some(1, ED, ED25519_A));
    assert_eq!(first(&text, "10.0.0.5", 22), some(1, ED, ED25519_A));
    assert_eq!(first(&text, "bastion.example", 22), None);
    assert_eq!(first(&text, "bastion.example.com.au", 22), None);
}

#[test]
fn first_key_none_when_the_host_isnt_there() {
    assert_eq!(first("", HOST, 22), None);
    assert_eq!(first("# nothing\n\n", HOST, 22), None);
    assert_eq!(first(&format!("web.example.com {ED} {ED25519_A}\n"), HOST, 22), None);
}

#[test]
fn first_key_skips_comments_and_marker_lines() {
    let text = format!(
        "# {HOST} {RS} {RSA}\n@cert-authority {HOST} {ED} {ED25519_B}\n@revoked {HOST} {ED} {ED25519_B}\n{HOST} {ED} {ED25519_A}\n"
    );
    assert_eq!(first(&text, HOST, 22), some(4, ED, ED25519_A));
    // markers and comments alone are no key
    let text = format!("# {HOST} {ED} {ED25519_A}\n@cert-authority {HOST} {ED} {ED25519_B}\n@revoked {HOST} {ED} {ED25519_B}\n");
    assert_eq!(first(&text, HOST, 22), None);
}

#[test]
fn first_key_agrees_with_lookup() {
    // the line first_key names holds a key lookup calls Known
    let text = format!("# hosts\n{HOST} {RS} {RSA}\n{HASHED_22} {ED} {ED25519_A}\n");
    let (line, key_type, b64) = first_key(&text, HOST, 22).expect("a key for the host");
    assert_eq!(line, 2);
    assert_known(lookup(&text, HOST, 22, &key_type, &b64));
}

// ---------- socks5 (round 2: MongoDB's door into the tunnel) ----------

use super::socks5::*;

/// a CONNECT request: VER 5, CMD, RSV 0, then ATYP + address + port
fn connect_req(cmd: u8, addr: &[u8], port: u16) -> Vec<u8> {
    let mut b = vec![5, cmd, 0];
    b.extend_from_slice(addr);
    b.extend_from_slice(&port.to_be_bytes());
    b
}

fn domain(name: &str) -> Vec<u8> {
    let mut a = vec![3, name.len() as u8];
    a.extend_from_slice(name.as_bytes());
    a
}

#[test]
fn socks5_greeting_lists_the_methods() {
    // VER 5, NMETHODS 2, no-auth (0) and username/password (2)
    assert_eq!(parse_greeting(&[5, 2, 0, 2]).unwrap(), vec![0, 2]);
    assert_eq!(parse_greeting(&[5, 1, 2]).unwrap(), vec![2]);
    assert_eq!(parse_greeting(&[5, 1, 0]).unwrap(), vec![0]);
}

#[test]
fn socks5_greeting_wrong_version_is_an_error() {
    assert!(parse_greeting(&[4, 1, 0]).is_err());
    assert!(parse_greeting(&[1, 1, 2]).is_err());
}

#[test]
fn socks5_greeting_truncated_is_an_error() {
    assert!(parse_greeting(&[]).is_err());
    assert!(parse_greeting(&[5]).is_err());
    // says two methods, holds one
    assert!(parse_greeting(&[5, 2, 0]).is_err());
}

#[test]
fn socks5_auth_reads_user_and_password() {
    // RFC 1929: VER 1, ULEN, UNAME, PLEN, PASSWD
    let mut b = vec![1, 4];
    b.extend_from_slice(b"capy");
    b.push(6);
    b.extend_from_slice(b"s3cr3t");
    assert_eq!(parse_auth(&b).unwrap(), ("capy".to_string(), "s3cr3t".to_string()));
}

#[test]
fn socks5_auth_wrong_version_is_an_error() {
    let mut b = vec![5, 4];
    b.extend_from_slice(b"capy");
    b.push(6);
    b.extend_from_slice(b"s3cr3t");
    assert!(parse_auth(&b).is_err());
}

#[test]
fn socks5_auth_truncated_is_an_error() {
    assert!(parse_auth(&[]).is_err());
    assert!(parse_auth(&[1]).is_err());
    // the user cut short
    assert!(parse_auth(&[1, 4, b'c', b'a']).is_err());
    // no PLEN
    assert!(parse_auth(&[1, 4, b'c', b'a', b'p', b'y']).is_err());
    // the password cut short
    assert!(parse_auth(&[1, 4, b'c', b'a', b'p', b'y', 6, b's', b'3']).is_err());
}

#[test]
fn socks5_connect_ipv4() {
    let b = connect_req(1, &[1, 10, 0, 0, 5], 5432);
    assert_eq!(parse_connect(&b).unwrap(), ("10.0.0.5".to_string(), 5432));
}

#[test]
fn socks5_connect_domain_is_the_name_as_sent() {
    let b = connect_req(1, &domain("mongo-1.internal"), 27017);
    assert_eq!(parse_connect(&b).unwrap(), ("mongo-1.internal".to_string(), 27017));
}

#[test]
fn socks5_connect_ipv6_is_text_without_brackets() {
    let mut loopback = [0u8; 16];
    loopback[15] = 1;
    let mut a = vec![4];
    a.extend_from_slice(&loopback);
    assert_eq!(parse_connect(&connect_req(1, &a, 27017)).unwrap(), ("::1".to_string(), 27017));

    let mut ula = [0u8; 16];
    ula[0] = 0xfd;
    ula[15] = 5;
    let mut a = vec![4];
    a.extend_from_slice(&ula);
    let (host, port) = parse_connect(&connect_req(1, &a, 5432)).unwrap();
    assert_eq!(host, "fd00::5");
    assert!(!host.contains('['));
    assert_eq!(port, 5432);
}

#[test]
fn socks5_connect_port_is_big_endian() {
    // 0x6989 = 27017; read little-endian it would be 0x8969 = 35177
    let b = [5, 1, 0, 1, 127, 0, 0, 1, 0x69, 0x89];
    assert_eq!(parse_connect(&b).unwrap(), ("127.0.0.1".to_string(), 27017));
    assert_eq!(parse_connect(&connect_req(1, &[1, 10, 0, 0, 5], 1)).unwrap().1, 1);
    assert_eq!(parse_connect(&connect_req(1, &[1, 10, 0, 0, 5], 65535)).unwrap().1, 65535);
}

#[test]
fn socks5_connect_only_connect_cmd() {
    // BIND (2) and UDP ASSOCIATE (3) are refused
    assert!(parse_connect(&connect_req(2, &[1, 10, 0, 0, 5], 5432)).is_err());
    assert!(parse_connect(&connect_req(3, &[1, 10, 0, 0, 5], 5432)).is_err());
    assert!(parse_connect(&connect_req(2, &domain("mongo-1.internal"), 27017)).is_err());
}

#[test]
fn socks5_connect_wrong_version_or_address_type_is_an_error() {
    assert!(parse_connect(&[4, 1, 0, 1, 10, 0, 0, 5, 0x15, 0x38]).is_err());
    // ATYP 2 isn't defined
    assert!(parse_connect(&[5, 1, 0, 2, 10, 0, 0, 5, 0x15, 0x38]).is_err());
}

#[test]
fn socks5_connect_truncated_is_an_error() {
    assert!(parse_connect(&[]).is_err());
    assert!(parse_connect(&[5, 1, 0]).is_err());
    // IPv4 cut short, and IPv4 with no port
    assert!(parse_connect(&[5, 1, 0, 1, 10, 0]).is_err());
    assert!(parse_connect(&[5, 1, 0, 1, 10, 0, 0, 5]).is_err());
    assert!(parse_connect(&[5, 1, 0, 1, 10, 0, 0, 5, 0x15]).is_err());
    // a domain longer than the bytes left
    assert!(parse_connect(&[5, 1, 0, 3, 16, b'm', b'o', b'n', b'g', b'o']).is_err());
    // a domain with no port
    let mut b = vec![5, 1, 0];
    b.extend_from_slice(&domain("db"));
    assert!(parse_connect(&b).is_err());
    // IPv6 cut short
    assert!(parse_connect(&[5, 1, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0]).is_err());
}

#[test]
fn socks5_reply_layout() {
    // VER 5, REP, RSV 0, ATYP 1, BND.ADDR 0.0.0.0, BND.PORT 0
    assert_eq!(reply(0), [5, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
    assert_eq!(reply(2), [5, 2, 0, 1, 0, 0, 0, 0, 0, 0]);
    assert_eq!(reply(5), [5, 5, 0, 1, 0, 0, 0, 0, 0, 0]);
}
