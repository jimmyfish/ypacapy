//! TextErr, the one parse error the consoles share: `says` reads as redis_cli's and mongo_shell's did (line and
//! column counted from 1, the column in characters, a caret under the place), and as the REST requests' did when
//! there's no column (the line only, no caret). `at` turns MongoDB's byte offsets into the same line and column
//! mongo_shell's line_col gave. Per-parser cases live in redis/steps_tests.rs, rest/steps_tests.rs and
//! mongo/shell_tests.rs.

use super::*;

#[test]
fn a_column_gets_a_caret_under_it() {
    let src = "GET \"open";
    assert_eq!(TextErr::new("A double quote is not closed", 0, Some(4)).says(src), "A double quote is not closed at line 1, column 5\nGET \"open\n    ^");
    assert_eq!(TextErr::new("There is no command to run", 0, Some(0)).says("# only"), "There is no command to run at line 1, column 1\n# only\n^");
}

#[test]
fn no_column_is_the_line_alone() {
    let src = "# x\n\nfoo bar\nGET a";
    assert_eq!(
        TextErr::new("A request starts with a method and a path, such as GET orders/_search", 2, None).says(src),
        "A request starts with a method and a path, such as GET orders/_search at line 3\nfoo bar"
    );
}

#[test]
fn a_line_past_the_text_is_empty() {
    assert_eq!(TextErr::new("Nothing to run", 3, Some(0)).says("a"), "Nothing to run at line 4, column 1\n\n^");
}

#[test]
fn byte_offsets_read_as_mongo_shells_line_col() {
    // (src, byte offset, 0-based line and column): mongo_shell gave these 1-based
    let cases: &[(&str, usize, (usize, usize))] = &[
        ("db.a.find(); db.b.find()", 13, (0, 13)),
        ("// note\ndb.a.find(); db.b.find()", 21, (1, 13)),
        // é and ü are two bytes, one character each
        (r#"{ "é": "ü" 1 }"#, 13, (0, 11)),
        ("{\n  a: 'é',\n  b: \"open\n}", 18, (2, 5)),
        // at the very end, and past it
        ("db.x", 4, (0, 4)),
        ("db.x", 99, (0, 4)),
    ];
    for (src, pos, want) in cases {
        let e = TextErr::at("m", src, *pos);
        assert_eq!((e.line, e.col), (want.0, Some(want.1)), "{src:?} at {pos}");
    }
    // inside a character: the character it's in
    let e = TextErr::at("m", "aé", 2);
    assert_eq!((e.line, e.col), (0, Some(1)));
}

#[test]
fn says_of_a_byte_offset() {
    let src = r#"{ status: { $in: ["paid" "shipped"] } }"#;
    let e = TextErr::at("Expected , or ] after \"paid\"", src, 25);
    assert_eq!(e.says(src), format!("Expected , or ] after \"paid\" at line 1, column 26\n{src}\n{}^", " ".repeat(25)));
}
