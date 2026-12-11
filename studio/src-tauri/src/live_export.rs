use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::{Engine, prelude::BASE64_STANDARD};
use tauri::ipc::{InvokeBody, Request};

/// Save a file for an agent, ex. a live session's recording, sent as the request body, to the path in the `path` header,
/// or to a new file in the temporary folder named after the `name` header, a live recording without one. Headers are
/// base64 UTF-8. The frontend can only write to folders the user picked, agents pick any path. iOS shares files from the
/// temporary folder. Returns where it was saved.
#[tauri::command]
pub fn save_live_export(request: Request<'_>) -> Result<PathBuf, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected the file's bytes".into());
    };
    let header = |key: &str| -> Result<Option<String>, String> {
        let Some(encoded) = request.headers().get(key) else {
            return Ok(None);
        };
        let decoded = BASE64_STANDARD
            .decode(encoded.as_bytes())
            .map_err(|error| error.to_string())?;
        String::from_utf8(decoded).map(Some).map_err(|error| error.to_string())
    };
    let path = match header("path")? {
        Some(path) => PathBuf::from(path),
        None => {
            let now = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis();
            // Only the file's name, so it stays in the temporary folder
            let name = header("name")?
                .and_then(|name| {
                    PathBuf::from(name)
                        .file_name()
                        .map(|name| name.to_string_lossy().into_owned())
                })
                .unwrap_or_else(|| "live.wpilog".into());
            // In a folder of its own, so it keeps its name when shared, ex. from iOS's share sheet
            let folder = std::env::temp_dir().join(format!("doglog-{now}"));
            std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
            folder.join(name)
        }
    };
    if !path.is_absolute() {
        return Err("The path must be absolute".into());
    }
    std::fs::write(&path, bytes).map_err(|error| format!("Couldn't save {}: {error}", path.display()))?;
    Ok(path)
}
