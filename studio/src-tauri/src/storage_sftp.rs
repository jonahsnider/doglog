//! Commands for a team's storage on an SFTP server, the frontend decides what to read and write

use std::{
    collections::HashMap,
    path::{Component, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use percent_encoding::percent_decode;
use serde::Deserialize;

mod connection;
use connection::{Server, StorageConnection, StorageFile, parent};
use tauri::{
    AppHandle, Manager, State,
    ipc::{Channel, InvokeBody, Request, Response},
};
use tokio::sync::Mutex;

use crate::sync::check_local_access;

/// Errors are messages for the frontend
type Result<T> = std::result::Result<T, String>;

/// How often to report transfer progress, sending every chunk floods the frontend
const PROGRESS_INTERVAL: Duration = Duration::from_millis(100);
/// The IPC header with the percent-encoded JSON [`StorageConnection`] for [`sftp_write`]
const CONNECTION_HEADER: &str = "doglog-connection";
/// The IPC header with the percent-encoded path for [`sftp_write`]
const PATH_HEADER: &str = "doglog-path";

/// Identifies a cached connection, the same login with different roots shares one
type Login = (String, u16, String, Option<String>, Option<String>);

impl StorageConnection {
    /// The key of the cached connection for this login
    fn login(&self) -> Login {
        (
            self.host.clone(),
            self.port,
            self.username.clone(),
            self.password.clone(),
            self.private_key.clone(),
        )
    }
}
/// Open connections by login, reused between commands since connecting is slow
#[derive(Default)]
pub struct SftpServers(Mutex<HashMap<Login, Arc<Server>>>);

/// Cancel flags for running uploads, by upload ID
#[derive(Default)]
pub struct SftpUploads(std::sync::Mutex<HashMap<String, Arc<AtomicBool>>>);

/// Run `action` with a connection for `connection`'s login, connecting first if needed.
/// The connection is dropped after an error, so the next command starts fresh.
async fn with_server<T>(
    servers: &SftpServers,
    connection: &StorageConnection,
    action: impl AsyncFnOnce(&Server) -> Result<T>,
) -> Result<T> {
    let login = connection.login();
    let server = {
        let mut servers = servers.0.lock().await;
        match servers.get(&login) {
            Some(server) if !server.is_closed() => server.clone(),
            _ => {
                servers.remove(&login);
                let server = Arc::new(Server::connect(connection).await?);
                servers.insert(login.clone(), server.clone());
                server
            }
        }
    };

    // Other commands can use the connection meanwhile, ex. listing files during an upload
    let result = action(&server).await;
    if result.is_err() {
        let mut servers = servers.0.lock().await;
        if servers.get(&login).is_some_and(|cached| Arc::ptr_eq(cached, &server)) {
            servers.remove(&login);
        }
    }
    result
}

/// Every file in storage, except unfinished uploads
#[tauri::command]
pub async fn sftp_list(servers: State<'_, SftpServers>, connection: StorageConnection) -> Result<Vec<StorageFile>> {
    with_server(&servers, &connection, async |server| {
        server.list(&connection.root).await
    })
    .await
}

/// The bytes of the file at `path`
#[tauri::command]
pub async fn sftp_read(
    servers: State<'_, SftpServers>,
    connection: StorageConnection,
    path: String,
) -> Result<Response> {
    let remote = connection.remote(&path)?;
    let bytes = with_server(&servers, &connection, async |server| server.read(&remote).await).await?;
    Ok(Response::new(bytes))
}

/// Write the request's raw body to a file, creating the folders it's in and replacing the file if it exists.
/// The connection and path are sent as percent-encoded headers, since the body is the file:
/// `invoke('sftp_write', bytes, { headers: { 'doglog-connection': encodeURIComponent(JSON.stringify(connection)),
/// 'doglog-path': encodeURIComponent(path) } })`
#[tauri::command]
pub async fn sftp_write(servers: State<'_, SftpServers>, request: Request<'_>) -> Result<()> {
    let header = |name: &str| {
        let value = request
            .headers()
            .get(name)
            .ok_or_else(|| format!("Missing the {name} header"))?;
        percent_decode(value.as_bytes())
            .decode_utf8()
            .map(|value| value.into_owned())
            .map_err(|error| format!("Couldn't read the {name} header: {error}"))
    };
    let connection: StorageConnection =
        serde_json::from_str(&header(CONNECTION_HEADER)?).map_err(|error| error.to_string())?;
    let remote = connection.remote(&header(PATH_HEADER)?)?;
    // The IPC fallback sends the body as a JSON array of bytes
    let json_bytes;
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes,
        InvokeBody::Json(value) => {
            json_bytes = Vec::<u8>::deserialize(value).map_err(|error| error.to_string())?;
            &json_bytes
        }
    };
    with_server(&servers, &connection, async |server| server.write(&remote, bytes).await).await
}

/// Upload the file at `local_path` to `path`, resuming an upload that was stopped.
/// Returns the number of bytes sent, which is less than the rest of the file if it was cancelled.
#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "Tauri passes command arguments as function parameters"
)]
pub async fn sftp_upload(
    app: AppHandle,
    servers: State<'_, SftpServers>,
    uploads: State<'_, SftpUploads>,
    connection: StorageConnection,
    local_path: PathBuf,
    path: String,
    upload_id: String,
    on_progress: Channel<u64>,
) -> Result<u64> {
    check_local_access(&app, &local_path)?;
    let remote = connection.remote(&path)?;

    let cancel = Arc::new(AtomicBool::new(false));
    uploads.0.lock().unwrap().insert(upload_id.clone(), cancel.clone());
    let mut last_progress = Instant::now();
    let result = with_server(&servers, &connection, async |server| {
        server
            .upload(&local_path, &remote, &cancel, |uploaded| {
                if last_progress.elapsed() >= PROGRESS_INTERVAL {
                    last_progress = Instant::now();
                    let _ = on_progress.send(uploaded);
                }
            })
            .await
    })
    .await;
    uploads.0.lock().unwrap().remove(&upload_id);
    result
}

/// Stop the upload with `upload_id`, which returns early and can be resumed later
#[tauri::command]
pub fn sftp_cancel_upload(uploads: State<SftpUploads>, upload_id: String) {
    if let Some(cancel) = uploads.0.lock().unwrap().get(&upload_id) {
        cancel.store(true, Ordering::Relaxed);
    }
}

/// Copy the file at `path` to `local_path`, which must be in Studio's cache folder
#[tauri::command]
pub async fn sftp_download(
    app: AppHandle,
    servers: State<'_, SftpServers>,
    connection: StorageConnection,
    path: String,
    local_path: PathBuf,
    on_progress: Channel<u64>,
) -> Result<()> {
    let cache = app.path().app_cache_dir().map_err(|error| error.to_string())?;
    if local_path == cache
        || !local_path.starts_with(&cache)
        || local_path
            .components()
            .any(|component| component == Component::ParentDir)
    {
        return Err(format!(
            "Studio only downloads from storage to its cache folder, not {}",
            local_path.display()
        ));
    }
    let remote = connection.remote(&path)?;

    let mut last_progress = Instant::now();
    with_server(&servers, &connection, async |server| {
        server
            .download(&remote, &local_path, |copied| {
                if last_progress.elapsed() >= PROGRESS_INTERVAL {
                    last_progress = Instant::now();
                    let _ = on_progress.send(copied);
                }
            })
            .await
    })
    .await
}

/// Delete a file, or a folder and everything in it. Missing is fine.
#[tauri::command]
pub async fn sftp_remove(servers: State<'_, SftpServers>, connection: StorageConnection, path: String) -> Result<()> {
    let remote = connection.remote(&path)?;
    with_server(&servers, &connection, async |server| server.remove(&remote).await).await
}

/// Move a file or folder, creating the folders `to` is in and replacing a file at `to`
#[tauri::command]
pub async fn sftp_rename(
    servers: State<'_, SftpServers>,
    connection: StorageConnection,
    from: String,
    to: String,
) -> Result<()> {
    let from = connection.remote(&from)?;
    let to = connection.remote(&to)?;
    with_server(&servers, &connection, async |server| {
        server.create_dirs(parent(&to)).await?;
        server.replace(&from, &to).await
    })
    .await
}

/// Create a folder and the folders it's in
#[tauri::command]
pub async fn sftp_mkdir(servers: State<'_, SftpServers>, connection: StorageConnection, path: String) -> Result<()> {
    let remote = connection.remote(&path)?;
    with_server(&servers, &connection, async |server| server.create_dirs(&remote).await).await
}
