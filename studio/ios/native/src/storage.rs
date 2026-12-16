#[path = "../../../src-tauri/src/storage_sftp/connection.rs"]
mod connection;

use crate::{RUNTIME, response};
use std::{
    ffi::{CStr, c_char},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

static CANCEL: AtomicBool = AtomicBool::new(false);

#[derive(serde::Deserialize)]
struct Request {
    connection: connection::StorageConnection,
    action: String,
    path: Option<String>,
    bytes: Option<Vec<u8>>,
    from: Option<String>,
    to: Option<String>,
}

#[unsafe(no_mangle)]
extern "C" fn storage_cancel() {
    CANCEL.store(true, Ordering::Relaxed);
}

#[unsafe(no_mangle)]
unsafe extern "C" fn storage_request(request: *const c_char, local: *const c_char) -> *mut c_char {
    let request = unsafe { CStr::from_ptr(request) }.to_bytes();
    let local = unsafe { CStr::from_ptr(local) }.to_string_lossy();
    let local = Path::new(local.as_ref());
    response(RUNTIME.block_on(async {
        let Request {
            bytes,
            from,
            to,
            connection,
            path,
            action,
        } = serde_json::from_slice(request).map_err(|e| e.to_string())?;
        if action == "upload" {
            CANCEL.store(false, Ordering::Relaxed);
        }
        let server = connection::Server::connect(&connection).await?;
        if action == "list" {
            return Ok(serde_json::json!(server.list(&connection.root).await?));
        }
        if action == "rename" {
            let from = connection.remote(&from.ok_or("Missing source")?)?;
            let to = connection.remote(&to.ok_or("Missing destination")?)?;
            server.create_dirs(connection::parent(&to)).await?;
            server.replace(&from, &to).await?;
            return Ok(serde_json::Value::Null);
        }
        let remote = connection.remote(&path.ok_or("Missing storage path")?)?;
        match action.as_str() {
            "write" => server.write(&remote, &bytes.ok_or("Missing data")?).await?,
            "remove" => server.remove(&remote).await?,
            "download" => server.download(&remote, local, |_| {}).await?,
            "upload" => {
                server.upload(local, &remote, &CANCEL, |_| {}).await?;
                if CANCEL.load(Ordering::Relaxed) {
                    return Err("Upload paused".into());
                }
            }
            _ => return Err("Invalid storage request".into()),
        }
        Ok(serde_json::Value::Null)
    }))
}
