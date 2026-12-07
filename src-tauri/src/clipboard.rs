//! Import from clipboard: the clipboard's text, read once when the user asks. Nothing is kept or polled.

/// The clipboard's text; "" when it holds none (an image, a file, or nothing at all).
#[tauri::command]
pub async fn read_clipboard() -> Result<String, String> {
    tokio::task::spawn_blocking(|| match arboard::Clipboard::new().and_then(|mut c| c.get_text()) {
        Ok(t) => Ok(t),
        Err(arboard::Error::ContentNotAvailable) => Ok(String::new()),
        Err(e) => Err(format!("Couldn't read the clipboard: {e}")),
    })
    .await
    .map_err(|e| e.to_string())?
}
