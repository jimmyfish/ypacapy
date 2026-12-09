//! What went wrong, in DynamoDB's words: its errors as the AWS CLI prints them ("ValidationException: …"), signing
//! in (an expired SSO session, a key AWS doesn't know), and what to try. `cancel_index` and `sso_command` are pure,
//! for the tests.

use aws_sdk_dynamodb::error::{DisplayErrorContext, ProvideErrorMetadata, SdkError};

use super::partiql::Verb;
use super::Shape;
use crate::conns::{AwsAuth, Conn};
use crate::db::outcome::{Recover, RunError};
use crate::db::sql_run::{Fault, RunErr};
use crate::db::{capitalise, trimmed};

/// DynamoDB's own error (or STS's), or signing in that failed before anything was sent
#[derive(Debug, Clone)]
pub(in crate::db) enum DyDb {
    /// its code and its words: ValidationException, "Where clause does not contain …"
    Service { code: String, message: String },
    /// the SDK's words for credentials it couldn't get (an expired SSO session, a profile that isn't there)
    SignIn(String),
}

/// What went wrong: DynamoDB's own error, a connection that's gone, or anything else on the way
pub(in crate::db) type DErr = Fault<DyDb>;

impl DyDb {
    pub(in crate::db) fn message(&self) -> &str {
        match self {
            DyDb::Service { message, .. } => message,
            DyDb::SignIn(text) => text,
        }
    }
}

impl RunErr for DyDb {
    type Server = DyDb;
    fn text(&self) -> String {
        match self {
            DyDb::Service { code, message } if message.is_empty() => code.clone(),
            DyDb::Service { code, message } => format!("{code}: {message}"),
            DyDb::SignIn(text) => text.clone(),
        }
    }
    fn fault(&self) -> Fault<&DyDb> {
        Fault::Server(self)
    }
    fn lost_hint(_: &Conn) -> String {
        "DynamoDB stopped answering while the statement ran. A write may still have landed.".into()
    }
    const DID_NOT_RUN: &'static str = "The statement did not run";
    fn said(&self) -> Vec<String> {
        vec![self.text()]
    }
}

/// The error and every cause under it, in one line
fn chain<E: std::error::Error>(e: &E) -> String {
    DisplayErrorContext(e).to_string()
}

/// Words that say the SDK couldn't get credentials, rather than that the network failed
fn about_signing_in(text: &str) -> bool {
    let t = text.to_lowercase();
    ["credential", "sso", "token", "profile", "identity"].iter().any(|w| t.contains(w))
}

/// Any SDK error as ypacapy reads it: DynamoDB's (or STS's) own, a connection that's gone (nothing answered, or
/// not in time), credentials it couldn't get, or anything else on the way
pub(in crate::db) fn from_sdk<E, R>(e: SdkError<E, R>) -> DErr
where
    E: ProvideErrorMetadata + std::error::Error + 'static,
    R: std::fmt::Debug,
{
    match &e {
        SdkError::ServiceError(ctx) => {
            let err = ctx.err();
            DErr::Server(DyDb::Service { code: err.code().unwrap_or("Error").to_string(), message: err.message().unwrap_or("").to_string() })
        }
        SdkError::TimeoutError(_) => DErr::Lost("DynamoDB didn't answer in time.".into()),
        SdkError::DispatchFailure(d) if d.is_io() || d.is_timeout() => DErr::Lost(chain(&e)),
        _ => {
            let text = chain(&e);
            if about_signing_in(&text) {
                DErr::Server(DyDb::SignIn(text))
            } else {
                DErr::Other(text)
            }
        }
    }
}

/// The first statement a transaction's cancellation blames: the first reason whose code isn't None
pub fn cancel_index(codes: &[Option<String>]) -> Option<usize> {
    codes.iter().position(|c| c.as_deref().is_some_and(|c| !c.is_empty() && c != "None"))
}

/// The profile as a shell takes it: quoted when it has more than letters, digits, - _ and .
fn shell_word(p: &str) -> String {
    if !p.is_empty() && p.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) {
        p.to_string()
    } else {
        format!("'{}'", p.replace('\'', "'\\''"))
    }
}

/// `aws sso login --profile <p>`, when the error is an SSO session that expired (or was never signed in to here)
pub fn sso_command(message: &str, profile: &str) -> Option<String> {
    let m = message.to_lowercase();
    let sso = m.contains("sso") && (m.contains("expired") || m.contains("cached sso token") || m.contains("refresh"));
    // the SSO portal's own answer to a session it no longer knows (GetRoleCredentials)
    let portal = m.contains("session token not found or invalid");
    (sso || portal).then(|| format!("aws sso login --profile {}", shell_word(profile)))
}

/// The profile the connection signs in with; None when it signs in with keys
pub(in crate::db) fn profile_of(conn: &Conn) -> Option<String> {
    match conn.aws_auth.unwrap_or_default() {
        AwsAuth::Profile => Some(trimmed(&conn.aws_profile).unwrap_or_else(|| "default".into())),
        AwsAuth::Keys => None,
    }
}

/// What a run's error is about: the connection, the region, and the statement's table, verb and shape when known
pub(in crate::db) struct Said<'a> {
    pub conn: &'a Conn,
    pub region: Option<&'a str>,
    pub table: Option<&'a str>,
    pub verb: Option<Verb>,
    pub shape: Option<&'a Shape>,
}

impl Said<'_> {
    /// "customer_id and order_id", or the words for them when the table's shape isn't known
    fn key_words(&self) -> String {
        match self.shape {
            Some(s) => match &s.sort {
                Some((sk, _)) => format!("{} and {sk}", s.partition.0),
                None => s.partition.0.clone(),
            },
            None => "the table's partition key and sort key".into(),
        }
    }
    fn table(&self) -> &str {
        self.table.unwrap_or("the table")
    }
}

/// The message without its closing full stop, its first letter small: "the security token included …"
fn lowered(m: &str) -> String {
    let m = m.trim().trim_end_matches('.');
    let mut c = m.chars();
    match c.next() {
        Some(f) => f.to_lowercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}

/// DynamoDB's error in its words, with what to try
pub(in crate::db) fn words(e: &DyDb, s: &Said<'_>) -> RunError {
    let profile = profile_of(s.conn);
    let msg = e.message().to_string();
    let says = Some(<DyDb as RunErr>::text(e));
    if let (DyDb::SignIn(text), Some(p)) = (e, &profile) {
        if let Some(command) = sso_command(text, p) {
            return RunError {
                title: format!("The SSO sign-in for {p} has expired"),
                says: Some(command.clone()),
                message: text.clone(),
                hint: Some("Sign in again in a terminal, then run this again. ypacapy reads the profile from ~/.aws each time, so there's nothing to change here.".into()),
                recover: Some(Recover::SignIn { command }),
                ..Default::default()
            };
        }
    }
    let mut recover = None;
    let (title, hint): (String, Option<String>) = match e {
        DyDb::SignIn(_) => (
            "Couldn't sign in to AWS".into(),
            Some(match &profile {
                Some(p) => format!("ypacapy signs in with the profile {p} in ~/.aws. Check it there, then run this again."),
                None => "Check the access key ID, secret and session token in this connection's settings.".into(),
            }),
        ),
        DyDb::Service { code, .. } => match code.as_str() {
            "ValidationException" | "ValidationError" if msg.contains("mandatory equality on all key attributes") || msg.contains("Where clause does not contain") => {
                let keys = s.key_words();
                match s.verb {
                    Some(Verb::Update) => (
                        "A PartiQL update takes one item, named by its whole key".into(),
                        Some(format!("The where has to give {keys}, each with =. To change many items, select their keys first, then update them one by one. Nothing was changed.")),
                    ),
                    _ => (
                        "A PartiQL delete takes one item, named by its whole key".into(),
                        Some(format!("The where has to give {keys}, each with =. To delete many items, select their keys first, then delete them one by one. Nothing was deleted.")),
                    ),
                }
            }
            "DuplicateItemException" | "DuplicateItem" => (
                "There's already an item with this key".into(),
                Some(format!("This key is in {} already, and a PartiQL insert never overwrites. Use update to change it. Nothing was written.", s.table())),
            ),
            "ConditionalCheckFailed" => (
                "Item changed since this page was read".into(),
                Some("DynamoDB refused the change, so nothing in this save was written: it all goes as one transaction. Read the page again to see it as it is.".into()),
            ),
            "ConditionalCheckFailedException" => ("The item didn't match the condition".into(), Some("Nothing was written.".into())),
            "ProvisionedThroughputExceededException" | "ProvisionedThroughputExceeded" | "ThrottlingException" | "ThrottlingError" | "RequestLimitExceeded" => {
                recover = Some(Recover::RunAgain);
                let reads = matches!(s.verb, Some(Verb::Select | Verb::Exists));
                let what = if reads { "reads" } else { "writes" };
                let why = match s.shape.and_then(|sh| if reads { sh.read_units } else { sh.write_units }) {
                    Some(n) => format!("{} is provisioned at {n} {} units a second, and this used them up.", s.table(), if reads { "read" } else { "write" }),
                    None => format!("{} took more than DynamoDB lets it have right now.", s.table()),
                };
                let tail = if reads { " Run it again in a moment, or Query by a key so it reads less." } else { " Run it again in a moment." };
                (format!("DynamoDB is throttling {what} on {}", s.table()), Some(format!("{why} ypacapy tried 3 times, waiting longer each time, then stopped.{tail}")))
            }
            "TransactionConflictException" | "TransactionConflict" => {
                recover = Some(Recover::RunAgain);
                ("Another transaction is changing this item".into(), Some("Nothing was written. Run it again in a moment.".into()))
            }
            "ResourceNotFoundException" => (
                format!("No table {} in {}", s.table(), s.region.unwrap_or("this region")),
                Some("Table names are case sensitive. Refresh tables to see the ones there are.".into()),
            ),
            "AccessDeniedException" => (
                "Not allowed".into(),
                Some(format!("The role this connection signs in as isn't allowed to do this. Its IAM policy has to allow it on {}.", s.table())),
            ),
            "ExpiredTokenException" | "ExpiredToken" => (
                "These credentials have expired".into(),
                Some(match &profile {
                    Some(p) => format!("Refresh the credentials of the profile {p} in ~/.aws, then run this again."),
                    None => "Temporary keys last a few hours. Paste a fresh key, secret and session token in this connection's settings.".into(),
                }),
            ),
            "UnrecognizedClientException" | "InvalidClientTokenId" => (
                "AWS doesn't know this access key".into(),
                Some("Check the key ID and secret, and the session token if the key starts with ASIA.".into()),
            ),
            "InvalidSignatureException" | "SignatureDoesNotMatch" => (
                "AWS doesn't accept this secret access key".into(),
                Some("Check the secret, and that the key ID goes with it.".into()),
            ),
            "InternalServerError" => ("DynamoDB had an internal error".into(), Some("Run it again in a moment. A write may or may not have landed.".into())),
            _ if !msg.is_empty() => (capitalise(msg.trim().trim_end_matches('.')), None),
            _ => (code.clone(), None),
        },
    };
    RunError { title, says, message: msg, hint, recover, ..Default::default() }
}

/// New connection > Test's error, in one line the dialog shows (and matches on: the SSO command, the AWS code of a
/// refused key, "denied" with ListTables)
pub(in crate::db) fn test_words(e: &DErr, conn: &Conn, region: &str, endpoint: Option<&str>) -> String {
    let profile = profile_of(conn);
    match e {
        DErr::Server(DyDb::SignIn(text)) => match &profile {
            Some(p) => match sso_command(text, p) {
                Some(cmd) => format!("The SSO sign-in for {p} has expired. Run {cmd} in a terminal, then test again."),
                None => format!("Couldn't sign in with the profile {p}: {text}"),
            },
            None => format!("Couldn't sign in with this access key: {text}"),
        },
        DErr::Server(DyDb::Service { code, message }) => match code.as_str() {
            "UnrecognizedClientException" | "InvalidClientTokenId" => {
                format!("AWS doesn't know this access key: {code}, {}. Check the key ID and secret, and the session token if the key starts with ASIA.", lowered(message))
            }
            "SignatureDoesNotMatch" | "InvalidSignatureException" => {
                format!("AWS doesn't accept this secret access key: {code}, {}. Check the secret, and that the key ID goes with it.", lowered(message))
            }
            "ExpiredToken" | "ExpiredTokenException" => match &profile {
                Some(p) => format!("The credentials of the profile {p} have expired ({code}). Refresh them, then test again."),
                None => format!("This session token has expired ({code}). Paste fresh temporary keys and their session token."),
            },
            "AccessDeniedException" => format!("ListTables was denied: {code}, {}. The role needs dynamodb:ListTables for the tree.", lowered(message)),
            _ if message.is_empty() => code.clone(),
            _ => format!("{code}: {message}"),
        },
        DErr::Lost(t) => match endpoint {
            Some(at) => format!("Nothing answered at {at}. Is DynamoDB Local running? {t}"),
            None => format!("Couldn't reach DynamoDB in {region}: {t}"),
        },
        DErr::Other(t) => t.clone(),
    }
}
