//! settings.toml. The frontend owns the shape (camelCase keys, missing = default); Rust keeps a copy
//! for what it enforces itself: the statement timeout, the row limit, history and the heartbeat.
//! Passphrase protection is per connection (connections.toml); only the passphrase itself is app-wide.

use std::sync::{Arc, RwLock};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tauri::State;

use crate::conns::SecurityLevel;
use crate::paths::{config_dir, write_atomic};

/// Rust's copy of settings.toml: the settings it enforces, parsed once when the file is loaded or saved (enforced()
/// runs several times per query). `saving` holds one save from its "lowering from Strict" check through its write, so
/// two saves can't both pass the check against the same old value.
#[derive(Default)]
pub struct SettingsState {
    now: RwLock<Arc<Enforced>>,
    saving: tokio::sync::Mutex<()>,
}

/// The settings Rust enforces itself, typed. A key that's missing, or of the wrong type in a hand-edited file, is its
/// default; every other key is the frontend's, kept as it is in `rest`.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Enforced {
    /// Queries › Keep query history
    pub keep_history: bool,
    /// Queries › Row limit
    pub row_limit: u64,
    /// Queries › Statement timeout, seconds; 0 for as long as it takes
    pub statement_timeout: u64,
    /// Security › Warnings: a query that can return more than 100 rows
    pub warn_big_limit: bool,
    /// Security › Warnings: an UPDATE without WHERE
    pub warn_update_all: bool,
    /// Queries › Connection heartbeat: seconds between beats
    pub heartbeat_every: u64,
    /// Queries › Connection heartbeat
    pub heartbeat: bool,
    /// Security › Default security level for new connections
    pub default_level: SecurityLevel,
    #[serde(flatten)]
    pub rest: Map<String, Value>,
}

impl Default for Enforced {
    fn default() -> Self {
        Enforced {
            keep_history: true,
            row_limit: 100,
            statement_timeout: 30,
            warn_big_limit: true,
            warn_update_all: true,
            heartbeat_every: 30,
            heartbeat: true,
            default_level: SecurityLevel::None,
            rest: Map::new(),
        }
    }
}

impl Enforced {
    pub fn from_value(v: &Value) -> Enforced {
        if let Ok(e) = serde_json::from_value(v.clone()) {
            return e;
        }
        let Some(all) = v.as_object() else { return Enforced::default() };
        // one key of the wrong type is that key's default, not every key's: keep the keys that read on their own
        let fits = |k: &String, v: &Value| serde_json::from_value::<Enforced>(Value::Object(Map::from_iter([(k.clone(), v.clone())]))).is_ok();
        let kept: Map<String, Value> = all.iter().filter(|(k, v)| fits(k, v)).map(|(k, v)| (k.clone(), v.clone())).collect();
        serde_json::from_value(Value::Object(kept)).unwrap_or_default()
    }
}

impl SettingsState {
    /// Settings as `v` gives them (settings.toml as read, or as the app saves it); the app starts from default() and
    /// set(), so only tests build one this way
    #[cfg(test)]
    pub fn new(v: Value) -> SettingsState {
        SettingsState { now: RwLock::new(Arc::new(Enforced::from_value(&v))), saving: Default::default() }
    }

    /// The settings Rust enforces, as they are now
    pub fn enforced(&self) -> Arc<Enforced> {
        Arc::clone(&self.now.read().unwrap_or_else(|p| p.into_inner()))
    }

    /// Takes `v` as the settings now
    pub fn set(&self, v: &Value) {
        *self.now.write().unwrap_or_else(|p| p.into_inner()) = Arc::new(Enforced::from_value(v));
    }
}

/// TOML has no null: drop them (a missing key is the default anyway).
fn strip_nulls(v: Value) -> Value {
    match v {
        Value::Object(m) => Value::Object(m.into_iter().filter(|(_, v)| !v.is_null()).map(|(k, v)| (k, strip_nulls(v))).collect::<Map<_, _>>()),
        Value::Array(a) => Value::Array(a.into_iter().filter(|v| !v.is_null()).map(strip_nulls).collect()),
        v => v,
    }
}

pub fn read_file() -> Result<Value, String> {
    let path = config_dir()?.join("settings.toml");
    let text = match std::fs::read_to_string(&path) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Value::Object(Map::new())),
        Err(e) => return Err(format!("Could not read {}: {e}", path.display())),
    };
    let doc: toml::Table = toml::from_str(&text).map_err(|e| format!("{} is not valid TOML: {e}", path.display()))?;
    serde_json::to_value(doc).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_settings(state: State<'_, SettingsState>) -> Result<Value, String> {
    // after any save in flight, so the file read is the one it wrote
    let _saving = state.saving.lock().await;
    let v = read_file()?;
    state.set(&v);
    Ok(v)
}

/// Saves settings.toml. Lowering Settings > Security > Default security level from Strict needs the passphrase,
/// as lowering a connection does (there is no connection here, so no Touch ID).
#[tauri::command]
pub async fn save_settings(state: State<'_, SettingsState>, settings: Value, approval: Option<crate::guard::Approval>) -> Result<(), String> {
    let settings = strip_nulls(settings);
    if !settings.is_object() {
        return Err("Settings must be a table".into());
    }
    let strict = |e: &Enforced| e.default_level == SecurityLevel::Strict;
    // held through the write: the old value checked is the one this save replaces
    let _saving = state.saving.lock().await;
    let lowers = strict(&state.enforced()) && !strict(&Enforced::from_value(&settings));
    if lowers && crate::keychain::has_passphrase().await? {
        crate::auth::approve_default_lowering(approval).await?;
    }
    let text = toml::to_string_pretty(&settings).map_err(|e| format!("Could not write settings: {e}"))?;
    let path = config_dir()?.join("settings.toml");
    // a hand-edited file that does not parse is kept beside the new one, never silently replaced
    if path.exists() && read_file().is_err() {
        let _ = std::fs::copy(&path, path.with_extension("toml.unreadable"));
    }
    write_atomic(&path, &text)?;
    state.set(&settings);
    Ok(())
}
