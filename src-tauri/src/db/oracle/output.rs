//! DBMS_OUTPUT for a run's PL/SQL: turned on before the run's first block (or stored unit, CALL, EXEC, WITH FUNCTION
//! query), read back after each, into Messages as print lines, the way SQL Server's PRINT goes.

use oracledb::Connection;

use super::*;

/// DBMS_OUTPUT read back after one statement: this many round trips of up to 32 KB each, at most
const OUTPUT_ROUNDS: usize = 200;

/// Turns DBMS_OUTPUT on for the session, with no size limit. Blocking.
pub(super) fn enable(c: &Connection) -> Result<(), oracledb::Error> {
    c.execute("begin dbms_output.enable(null); end;", &[]).map(|_| ())
}

/// DBMS_OUTPUT's lines since the last read, packed up to 32 KB a round trip; a line that doesn't fit comes on its own
const READ_OUTPUT: &str = "declare l varchar2(32767); s integer; b varchar2(32767); n pls_integer := 0; \
begin :spill := null; :spilled := 0; \
loop dbms_output.get_line(l, s); exit when s <> 0; \
if n > 0 and nvl(lengthb(b), 0) + 1 + nvl(lengthb(l), 0) > 32767 then :spill := l; :spilled := 1; exit; end if; \
b := case when n > 0 then b || chr(10) end || l; n := n + 1; end loop; \
:buf := b; :n := n; end;";

/// DBMS_OUTPUT's lines into Messages as print lines. Blocking.
pub(super) fn read_output(c: &Connection, notes: &mut Vec<Note>) -> Result<(), oracledb::Error> {
    // room for a whole line: an OUT bind is as big as the value it's given
    let room = " ".repeat(32767);
    for _ in 0..OUTPUT_ROUNDS {
        let mut r =
            c.execute_named(READ_OUTPUT, &[("spill", &room), ("spilled", &oracledb::DB_TYPE_NUMBER), ("buf", &room), ("n", &oracledb::DB_TYPE_NUMBER)])?;
        let row = r.out_bind_data();
        let n = row.get::<Option<i64>>("n")?.unwrap_or(0).max(0) as usize;
        if n > 0 {
            // Oracle's empty string is NULL: lines that were all empty come back as none
            match row.get::<Option<String>>("buf")? {
                Some(b) => notes.extend(b.split('\n').map(|l| Note::new(NoteKind::Print, l))),
                None => notes.extend((0..n).map(|_| Note::new(NoteKind::Print, ""))),
            }
        }
        if row.get::<Option<i64>>("spilled")?.unwrap_or(0) != 1 {
            return Ok(());
        }
        notes.push(Note::new(NoteKind::Print, row.get::<Option<String>>("spill")?.unwrap_or_default()));
    }
    notes.push(Note::new(NoteKind::Note, "DBMS_OUTPUT has more than ypacapy reads back after one statement: the rest was left unread."));
    Ok(())
}
