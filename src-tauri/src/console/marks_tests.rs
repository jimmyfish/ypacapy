//! with_binds: a catalog statement with its binds as a trailing comment, each driver's marks, a quote in a value doubled

use super::{with_binds, Marks};

#[test]
fn no_binds_leaves_the_statement_alone() {
    for style in [Marks::Dollar, Marks::Numbered, Marks::Question, Marks::AtP, Marks::Colon] {
        assert_eq!(with_binds("select 1", &[], style), "select 1");
    }
}

#[test]
fn dollar_marks() {
    assert_eq!(with_binds("select 1", &["a", "b"], Marks::Dollar), "select 1  -- $1 = 'a', $2 = 'b'");
    assert_eq!(with_binds("select $1, $2", &["a", "it's"], Marks::Dollar), "select $1, $2  -- $1 = 'a', $2 = 'it''s'");
}

#[test]
fn numbered_and_question_marks() {
    assert_eq!(with_binds("select 1", &["a", "b"], Marks::Numbered), "select 1  -- ?1 = 'a', ?2 = 'b'");
    assert_eq!(with_binds("select ?1", &["it's"], Marks::Numbered), "select ?1  -- ?1 = 'it''s'");
    assert_eq!(with_binds("select 1", &["a", "b"], Marks::Question), "select 1  -- ?1 = 'a', ?2 = 'b'");
    assert_eq!(with_binds("select ?", &["it's"], Marks::Question), "select ?  -- ?1 = 'it''s'");
}

#[test]
fn at_p_marks_take_n_strings() {
    assert_eq!(with_binds("select 1", &["a", "b"], Marks::AtP), "select 1  -- @P1 = N'a', @P2 = N'b'");
    assert_eq!(with_binds("select @P1", &["it's"], Marks::AtP), "select @P1  -- @P1 = N'it''s'");
}

#[test]
fn colon_marks() {
    assert_eq!(with_binds("select 1", &["a", "b"], Marks::Colon), "select 1  -- :1 = 'a', :2 = 'b'");
    assert_eq!(with_binds("select :1, :2", &["a", "it's"], Marks::Colon), "select :1, :2  -- :1 = 'a', :2 = 'it''s'");
}

#[test]
fn every_quote_in_a_value_is_doubled() {
    assert_eq!(with_binds("select 1", &["'x''y'"], Marks::Dollar), "select 1  -- $1 = '''x''''y'''");
}
