//! Serve extension bundles from memory. A sandboxed frame has an opaque origin,
//! so even its own module imports and fetches need CORS.
use axum::{
    Router,
    body::Bytes,
    http::{HeaderMap, StatusCode, Uri, header},
    response::{IntoResponse, Response},
    routing::get,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use percent_encoding::percent_decode_str;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use tauri::{State, WebviewWindow};
use tokio::{net::TcpListener, sync::OnceCell};

struct Mount {
    window: String,
    files: HashMap<String, Bytes>,
}

#[derive(Default)]
struct Server {
    host: OnceCell<String>,
    mounts: Arc<Mutex<HashMap<String, Mount>>>,
}

pub struct Extensions {
    disabled: bool,
    server: Server,
}

impl Extensions {
    pub fn new(disabled: bool) -> Self {
        Self {
            disabled,
            server: Server::default(),
        }
    }

    fn disabled(&self, window: &str) -> bool {
        self.disabled || window.starts_with("window-safe-")
    }

    pub fn close(&self, window: &str) {
        self.server
            .mounts
            .lock()
            .unwrap()
            .retain(|_, mount| mount.window != window);
    }

    async fn mount(&self, window: &str, files: HashMap<String, Vec<u8>>) -> Result<String, String> {
        if self.disabled(window) {
            return Err("Extensions are disabled".into());
        }
        if files.is_empty() || files.keys().any(|path| !valid_path(path)) {
            return Err("The extension has no files or contains an invalid file path".into());
        }
        let mut token = [0; 24];
        getrandom::fill(&mut token).map_err(|error| error.to_string())?;
        let host = self
            .server
            .host
            .get_or_try_init(|| self.server.start())
            .await
            .map_err(|error| error.to_string())?;
        let url = format!("http://{host}/{}/", URL_SAFE_NO_PAD.encode(token));
        let files = files
            .into_iter()
            .map(|(path, bytes)| (path, Bytes::from(bytes)))
            .collect();
        self.server.mounts.lock().unwrap().insert(
            url.clone(),
            Mount {
                window: window.into(),
                files,
            },
        );
        Ok(url)
    }

    fn unmount(&self, window: &str, url: &str) {
        let mut mounts = self.server.mounts.lock().unwrap();
        if mounts.get(url).is_some_and(|mount| mount.window == window) {
            mounts.remove(url);
        }
    }
}

fn valid_path(path: &str) -> bool {
    !path.contains(['\\', '\0']) && !path.split('/').any(|part| matches!(part, "" | "." | ".."))
}

impl Server {
    async fn start(&self) -> std::io::Result<String> {
        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let host = listener.local_addr()?.to_string();
        let expected = host.clone();
        let mounts = self.mounts.clone();
        let router = Router::new().fallback(get(move |headers: HeaderMap, uri: Uri| {
            let result = serve(&expected, &headers, &uri, &mounts.lock().unwrap());
            async move { result }
        }));
        tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, router).await {
                log::error!("Extension server stopped: {error}");
            }
        });
        Ok(host)
    }
}

fn serve(host: &str, headers: &HeaderMap, uri: &Uri, mounts: &HashMap<String, Mount>) -> Result<Response, StatusCode> {
    if headers.get(header::HOST).is_none_or(|value| value != host) {
        return Err(StatusCode::FORBIDDEN);
    }
    let (token, path) = uri
        .path()
        .strip_prefix('/')
        .and_then(|path| path.split_once('/'))
        .ok_or(StatusCode::NOT_FOUND)?;
    let path = percent_decode_str(path)
        .decode_utf8()
        .map_err(|_| StatusCode::BAD_REQUEST)?;
    let path = if path.is_empty() { "index.html" } else { &path };
    let data = mounts
        .get(&format!("http://{host}/{token}/"))
        .and_then(|mount| mount.files.get(path))
        .ok_or(StatusCode::NOT_FOUND)?;
    let mime = match path.rsplit('.').next() {
        Some("js" | "mjs") => "text/javascript",
        _ => mime_guess::from_path(path)
            .first_raw()
            .unwrap_or("application/octet-stream"),
    };
    Ok((
        [
            (header::CONTENT_TYPE, mime),
            (header::ACCESS_CONTROL_ALLOW_ORIGIN, "*"),
            (header::CACHE_CONTROL, "no-store"),
            (header::REFERRER_POLICY, "no-referrer"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::CONTENT_SECURITY_POLICY, "sandbox allow-scripts"),
        ],
        data.clone(),
    )
        .into_response())
}

#[tauri::command]
pub fn extensions_disabled(window: WebviewWindow, state: State<Extensions>) -> bool {
    state.disabled(window.label())
}

#[tauri::command]
pub async fn mount_extension(
    window: WebviewWindow,
    state: State<'_, Extensions>,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("Expected binary extension data".into());
    };
    state.mount(window.label(), decode_files(data)?).await
}

fn decode_files(data: &[u8]) -> Result<HashMap<String, Vec<u8>>, String> {
    let invalid = "Invalid extension file index";
    let end = data.iter().position(|byte| *byte == b'\n').ok_or(invalid)?;
    let index: Vec<(String, usize)> = serde_json::from_slice(&data[..end]).map_err(|_| invalid)?;
    let mut payload = &data[end + 1..];
    let mut files = HashMap::new();
    for (name, len) in index {
        let (file, remaining) = payload.split_at_checked(len).ok_or(invalid)?;
        files.insert(name, file.to_vec());
        payload = remaining;
    }
    if !payload.is_empty() {
        return Err(invalid.into());
    }
    Ok(files)
}

#[tauri::command]
pub fn unmount_extension(window: WebviewWindow, state: State<Extensions>, url: String) {
    state.unmount(window.label(), &url);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binary_files_respect_index_bounds() {
        let files = decode_files(b"[[\"a\",1],[\"b\",2]]\nabc").unwrap();
        assert_eq!(files["b"], b"bc");
        assert!(decode_files(b"[[\"a\",3]]\nab").is_err());
        assert!(decode_files(b"[]\nx").is_err());
    }

    fn site() -> HashMap<String, Vec<u8>> {
        HashMap::from([
            (
                "index.html".into(),
                b"<script type=module src='code/main.mjs'></script>".to_vec(),
            ),
            ("code/main.mjs".into(), b"export default 1".to_vec()),
            ("assets/a #.bin".into(), vec![0, 255]),
        ])
    }

    #[tokio::test]
    async fn serves_only_mounted_files_for_loopback_host() {
        let state = Extensions::new(false);
        let url = state.mount("main", site()).await.unwrap();
        let other = state.mount("window-1", site()).await.unwrap();
        assert_ne!(url, other);
        assert!(url.starts_with("http://127.0.0.1:") && url.ends_with('/'));
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let get = |path: &str| client.get(format!("{url}{path}")).header("Origin", "null");
        let index = get("").send().await.unwrap();
        assert_eq!(
            index.headers()[header::CONTENT_SECURITY_POLICY],
            "sandbox allow-scripts"
        );
        assert_eq!(index.bytes().await.unwrap(), site()["index.html"]);
        let module = get("code/main.mjs?v=1").send().await.unwrap();
        assert_eq!(module.headers()[header::CONTENT_TYPE], "text/javascript");
        assert_eq!(module.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
        assert_eq!(module.bytes().await.unwrap(), site()["code/main.mjs"]);
        let asset = get("assets/a%20%23.bin").send().await.unwrap();
        assert_eq!(asset.bytes().await.unwrap(), site()["assets/a #.bin"]);
        let foreign = get("").header("Host", "other.example").send().await.unwrap();
        assert_eq!(foreign.status(), StatusCode::FORBIDDEN);
        for path in ["missing", "%2e%2e%2findex.html", "../unknown/index.html"] {
            assert_eq!(get(path).send().await.unwrap().status(), StatusCode::NOT_FOUND);
        }
        state.unmount("window-1", &url);
        assert_eq!(get("").send().await.unwrap().status(), StatusCode::OK);
        state.unmount("main", &url);
        assert_eq!(get("").send().await.unwrap().status(), StatusCode::NOT_FOUND);
        assert_eq!(client.get(&other).send().await.unwrap().status(), StatusCode::OK);
        state.close("window-1");
        assert_eq!(client.get(other).send().await.unwrap().status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn rejects_unsafe_paths_and_safe_mode_before_listening() {
        let state = Extensions::new(false);
        for path in [
            "",
            "/index.html",
            "code/../index.html",
            "code/./file",
            "a//b",
            "a\\b",
            "a\0b",
        ] {
            let mut files = site();
            files.insert(path.into(), vec![]);
            assert!(state.mount("main", files).await.is_err());
        }
        assert!(state.mount("window-safe-1", site()).await.is_err());
        assert!(state.server.host.get().is_none());
        assert!(Extensions::new(true).mount("main", site()).await.is_err());
    }
}
