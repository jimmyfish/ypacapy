//! The REST engines' part of the shared console run (step_run): the parse error's box, as Elasticsearch's requests
//! gave it (the line, no column, no caret). Their guard's ops and flags are pinned in elastic/steps_tests.rs.

use super::*;
use crate::db::elastic::EOpen;
use crate::db::tests::conn;

fn parsed(sql: &str) -> Result<Vec<Call>, Box<RunError>> {
    RestSteps::<EOpen>::parse(sql, &conn(Engine::Elasticsearch))
}

// ---------- the parse error's box ----------

#[test]
fn a_stray_line_says_its_line_without_a_caret() {
    let e = parsed("# x\n\nfoo bar\nGET a").err().expect("text before the first request");
    assert_eq!(e.title, "Capy couldn't make sense of the request");
    assert_eq!(e.message, "A request starts with a method and a path, such as GET orders/_search");
    assert_eq!(e.says.as_deref(), Some("A request starts with a method and a path, such as GET orders/_search at line 3\nfoo bar"));
    assert_eq!(e.hint.as_deref(), Some("Capy reads it before sending, so nothing was sent to test."));
}

#[test]
fn no_request_and_a_bad_body() {
    let e = parsed("  \n# nothing").err().expect("no request");
    assert_eq!(e.says.as_deref(), Some("There is no request to send. Start with a method and a path, such as GET _cat/indices?v at line 1\n  "));
    let e = parsed("GET x/_search\n{ \"a\" 1 }").err().expect("a body that isn't JSON");
    let says = e.says.expect("a box");
    assert!(says.starts_with("The body isn't JSON: "), "{says}");
    assert!(says.ends_with(" at line 2\n{ \"a\" 1 }"), "{says}");
}
