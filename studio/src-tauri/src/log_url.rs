//! Streaming HTTP(S) log downloads for the desktop app, without browser CORS limits.

use liblzma::write::XzDecoder;
use reqwest::redirect::Policy;
use serde::Serialize;
use std::collections::HashMap;
use std::io::Write;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{
    AppHandle, Manager, State, WebviewWindow,
    ipc::{Channel, InvokeResponseBody},
};
use tokio::sync::watch;

const FRAME_CHUNK: u8 = 0;
const FRAME_END: u8 = 1;
const FRAME_ERROR: u8 = 2;
const WPILOG_MAGIC: &[u8; 6] = b"WPILOG";

fn is_revlog(bytes: &[u8]) -> bool {
    let Some(&flags) = bytes.first() else { return false };
    let size = 2 + usize::from(flags & 3);
    let payload = size + 1 + usize::from(flags >> 2);
    if flags > 15 || bytes.len() < payload {
        return false;
    }
    let read = |field: &[u8]| field.iter().rev().fold(0usize, |n, &b| n * 256 + usize::from(b));
    let length = read(&bytes[size..payload]);
    match read(&bytes[1..size]) {
        1 => length.is_multiple_of(10) && bytes.len() >= payload + length.min(10),
        2 => length.is_multiple_of(16) && bytes.len() >= payload + length.min(10),
        3 => length >= 8 && bytes[payload..].starts_with(b"REVLOG"),
        _ => false,
    }
}

struct ActiveDownload {
    window_label: String,
    resume: watch::Sender<bool>,
}

/// Active remote log downloads, keyed by download ID so the frontend or a closing window can cancel them
#[derive(Default)]
pub struct ActiveUrlDownloads(Mutex<HashMap<u64, ActiveDownload>>);

static NEXT_DOWNLOAD_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartedLogUrl {
    pub id: u64,
    pub final_url: String,
    pub format: &'static str,
    pub content_disposition: Option<String>,
    pub content_length: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogUrlStartError {
    pub final_url: Option<String>,
    pub content_disposition: Option<String>,
    pub kind: &'static str,
    pub message: String,
}

impl LogUrlStartError {
    fn new(kind: &'static str, message: impl Into<String>) -> Self {
        Self {
            final_url: None,
            content_disposition: None,
            kind,
            message: message.into(),
        }
    }
}

/// Whether `value` is a syntactically valid `http://` or `https://` URL with a host
pub fn is_http_url(value: &str) -> bool {
    tauri::Url::parse(value).is_ok_and(|url| matches!(url.scheme(), "http" | "https") && url.has_host())
}

/// Cancel every active URL download belonging to `label`, ex. when its window closes
pub fn cancel_for_window(app: &AppHandle, label: &str) {
    let state = app.state::<ActiveUrlDownloads>();
    let mut active = state.0.lock().unwrap();
    active.retain(|_, download| download.window_label != label);
}

/// Built-ins consume the whole stream. For extension detection and parsing, send one raw chunk per pull.
#[tauri::command]
pub fn resume_log_url(id: u64, continuous: bool, downloads: State<ActiveUrlDownloads>) {
    if let Some(download) = downloads.0.lock().unwrap().get(&id) {
        let _ = download.resume.send(continuous);
    }
}

#[tauri::command]
pub fn cancel_log_url(id: u64, downloads: State<ActiveUrlDownloads>) {
    // Dropping the sender wakes both a paused download and a pending network read.
    downloads.0.lock().unwrap().remove(&id);
}

fn is_html_content_type(content_type: Option<&str>) -> bool {
    let Some(header) = content_type else {
        return false;
    };
    let mime = header.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    mime == "text/html" || mime == "application/xhtml+xml"
}

fn build_frame(tag: u8, downloaded: u64, payload: &[u8]) -> InvokeResponseBody {
    let mut frame = Vec::with_capacity(9 + payload.len());
    frame.push(tag);
    frame.extend_from_slice(&downloaded.to_le_bytes());
    frame.extend_from_slice(payload);
    InvokeResponseBody::Raw(frame)
}

/// Validate an HTTP(S) log URL (status, Content-Type, and first 6 magic bytes) and start streaming decompressed
/// log chunks over `on_event`. Rejects before touching the window's active log if validation fails.
#[tauri::command]
pub async fn start_log_url(
    app: AppHandle,
    window: WebviewWindow,
    url: String,
    allow_custom: bool,
    on_event: Channel<InvokeResponseBody>,
) -> Result<StartedLogUrl, LogUrlStartError> {
    if !is_http_url(&url) {
        return Err(LogUrlStartError::new(
            "invalid",
            "Only http:// and https:// URLs are supported.",
        ));
    }

    // Follow up to 10 redirects while rejecting any redirect to a non-HTTP(S) scheme such as `file://`
    let policy = Policy::custom(|attempt| {
        if attempt.previous().len() >= 10 {
            attempt.error("Too many redirects.")
        } else if !matches!(attempt.url().scheme(), "http" | "https") {
            attempt.error("Redirected to an unsupported URL scheme.")
        } else {
            attempt.follow()
        }
    });

    let client = reqwest::Client::builder()
        .redirect(policy)
        .user_agent(format!("DogLogStudio/{}", app.package_info().version))
        .build()
        .map_err(|error| LogUrlStartError::new("network", error.to_string()))?;

    let mut response = client
        .get(&url)
        .send()
        .await
        .map_err(|error| LogUrlStartError::new("network", error.to_string()))?;

    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(LogUrlStartError::new(
            "auth",
            "This link requires signing in or permission to access.",
        ));
    }
    if status == reqwest::StatusCode::NOT_FOUND {
        return Err(LogUrlStartError::new("http", "File not found (404)."));
    }
    if !status.is_success() {
        let reason = status.canonical_reason().unwrap_or("");
        let message = if reason.is_empty() {
            format!("Server returned HTTP {}.", status.as_u16())
        } else {
            format!("Server returned HTTP {} {reason}.", status.as_u16())
        };
        return Err(LogUrlStartError::new("http", message));
    }

    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok());
    if is_html_content_type(content_type) {
        return Err(LogUrlStartError::new(
            "html",
            "This URL returned a web page instead of a log file. It may require signing in or a direct download link.",
        ));
    }

    let final_url = response.url().to_string();
    let content_disposition = response
        .headers()
        .get(reqwest::header::CONTENT_DISPOSITION)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let content_length = response.content_length();

    // HOOT needs its 80-byte header and some data. WPILOG and XZ only need 6 bytes.
    let mut initial = Vec::new();
    let mut reached_eof = false;
    while initial.len() <= 80 && !initial.starts_with(WPILOG_MAGIC) && !initial.starts_with(&crate::XZ_MAGIC) {
        match response.chunk().await {
            Ok(Some(chunk)) => initial.extend_from_slice(&chunk),
            Ok(None) => {
                reached_eof = true;
                break;
            }
            Err(error) => return Err(LogUrlStartError::new("network", format!("Download failed: {error}"))),
        }
    }

    let is_xz = initial.starts_with(&crate::XZ_MAGIC);
    let format = if is_xz || initial.starts_with(WPILOG_MAGIC) || initial.starts_with(&[0x28, 0xb5, 0x2f, 0xfd]) {
        "wpilog"
    } else if is_revlog(&initial) {
        "revlog"
    } else if initial.len() > 80 && matches!(&initial[70..72], [19, 1] | [21, 2]) {
        "hoot"
    } else if allow_custom && !initial.is_empty() {
        // The frontend matches the sanitized filename after redirects and Content-Disposition.
        "unknown"
    } else {
        let message = if initial.is_empty() {
            "It's empty."
        } else {
            "It isn't a WPILOG or REV log."
        };
        return Err(LogUrlStartError {
            final_url: Some(final_url),
            content_disposition,
            ..LogUrlStartError::new("invalid-log", message)
        });
    };

    let id = NEXT_DOWNLOAD_ID.fetch_add(1, Ordering::Relaxed);
    let (resume, demand) = watch::channel(false);
    app.state::<ActiveUrlDownloads>().0.lock().unwrap().insert(
        id,
        ActiveDownload {
            window_label: window.label().to_owned(),
            resume,
        },
    );

    let app_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        stream_response(response, initial, reached_eof, is_xz, content_length, on_event, demand).await;
        app_handle.state::<ActiveUrlDownloads>().0.lock().unwrap().remove(&id);
    });

    Ok(StartedLogUrl {
        id,
        final_url,
        format,
        content_disposition,
        content_length,
    })
}

async fn stream_response(
    mut response: reqwest::Response,
    initial: Vec<u8>,
    mut reached_eof: bool,
    is_xz: bool,
    content_length: Option<u64>,
    on_event: Channel<InvokeResponseBody>,
    mut demand: watch::Receiver<bool>,
) {
    if demand.changed().await.is_err() {
        return;
    }
    let continuous = *demand.borrow_and_update();
    let mut downloaded = initial.len() as u64;
    let mut xz_decoder = (continuous && is_xz).then(|| XzDecoder::new(Vec::new()));
    let mut xz_damaged = false;
    let mut xz_error: Option<String> = None;
    let mut emitted_bytes: u64 = 0;

    let emit_raw = |downloaded: u64, bytes: &[u8], emitted: &mut u64| -> bool {
        *emitted += bytes.len() as u64;
        on_event.send(build_frame(FRAME_CHUNK, downloaded, bytes)).is_ok()
    };

    // Process the already-read initial bytes first
    if let Some(decoder) = xz_decoder.as_mut() {
        if let Err(error) = decoder.write_all(&initial) {
            xz_damaged = true;
            xz_error = Some(error.to_string());
        }
        let out = std::mem::take(decoder.get_mut());
        if !emit_raw(downloaded, &out, &mut emitted_bytes) {
            return;
        }
    } else if !emit_raw(downloaded, &initial, &mut emitted_bytes) {
        return;
    }

    while !reached_eof {
        if !continuous && demand.changed().await.is_err() {
            return;
        }
        let next_chunk = tokio::select! {
            biased;
            _ = demand.changed() => return,
            chunk = async {
                loop {
                    match response.chunk().await {
                        Ok(Some(chunk)) if chunk.is_empty() => continue,
                        result => break result,
                    }
                }
            } => chunk,
        };

        match next_chunk {
            Ok(Some(chunk)) => {
                downloaded += chunk.len() as u64;
                if let Some(decoder) = xz_decoder.as_mut() {
                    if !xz_damaged && let Err(error) = decoder.write_all(&chunk) {
                        xz_damaged = true;
                        xz_error = Some(error.to_string());
                    }
                    let out = std::mem::take(decoder.get_mut());
                    if !emit_raw(downloaded, &out, &mut emitted_bytes) {
                        return;
                    }
                } else if !emit_raw(downloaded, &chunk, &mut emitted_bytes) {
                    return;
                }
            }
            Ok(None) => {
                reached_eof = true;
            }
            Err(error) => {
                let message = format!("Download failed: {error}");
                let _ = on_event.send(build_frame(FRAME_ERROR, downloaded, message.as_bytes()));
                return;
            }
        }
    }

    if let Some(expected) = content_length
        && downloaded < expected
    {
        let message = "Download ended early (connection interrupted).";
        let _ = on_event.send(build_frame(FRAME_ERROR, downloaded, message.as_bytes()));
        return;
    }

    if let Some(mut decoder) = xz_decoder {
        if !xz_damaged {
            match decoder.try_finish() {
                Ok(()) => {
                    let out = std::mem::take(decoder.get_mut());
                    if !out.is_empty() && !emit_raw(downloaded, &out, &mut emitted_bytes) {
                        return;
                    }
                }
                Err(error) => {
                    let out = std::mem::take(decoder.get_mut());
                    if !out.is_empty() && !emit_raw(downloaded, &out, &mut emitted_bytes) {
                        return;
                    }
                    xz_error = Some(error.to_string());
                }
            }
        }
        if emitted_bytes == 0
            && let Some(error) = xz_error
        {
            let message = format!("Couldn't decompress it: {error}");
            let _ = on_event.send(build_frame(FRAME_ERROR, downloaded, message.as_bytes()));
            return;
        }
    }

    let _ = on_event.send(build_frame(FRAME_END, downloaded, &[]));
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::mpsc;

    fn capture() -> (Channel<InvokeResponseBody>, mpsc::UnboundedReceiver<Vec<u8>>) {
        let (send, frames) = mpsc::unbounded_channel();
        let channel = Channel::new(move |body| {
            let InvokeResponseBody::Raw(frame) = body else {
                panic!("Expected a binary frame")
            };
            send.send(frame).unwrap();
            Ok(())
        });
        (channel, frames)
    }

    #[tokio::test]
    async fn builtins_stream_to_completion_after_one_request() {
        let (resume, demand) = watch::channel(false);
        let (channel, mut frames) = capture();
        let response = axum::http::Response::new("tail").into();
        resume.send(true).unwrap();
        let download = stream_response(response, WPILOG_MAGIC.to_vec(), false, false, Some(10), channel, demand);
        tokio::select! {
            biased;
            _ = download => {}
            _ = std::future::ready(()) => panic!("Download stalled"),
        }
        assert_eq!(&frames.try_recv().unwrap()[9..], WPILOG_MAGIC);
        assert_eq!(&frames.try_recv().unwrap()[9..], b"tail");
        assert_eq!(frames.try_recv().unwrap()[0], FRAME_END);
    }

    #[tokio::test]
    async fn parser_pulls_raw_chunks_and_can_cancel_between_reads() {
        let (resume, demand) = watch::channel(false);
        let (channel, mut frames) = capture();
        let response = axum::http::Response::new("tail").into();
        let download = stream_response(response, crate::XZ_MAGIC.to_vec(), false, true, None, channel, demand);
        tokio::pin!(download);

        for bytes in [crate::XZ_MAGIC.as_slice(), b"tail"] {
            // Poll until blocked, even though the entire response is already available.
            tokio::select! {
                biased;
                _ = &mut download => panic!("Download finished before the next pull"),
                _ = std::future::ready(()) => {}
            }
            assert!(frames.try_recv().is_err());
            resume.send(false).unwrap();
            let frame = tokio::select! {
                biased;
                _ = &mut download => panic!("Downloaded past the requested chunk"),
                frame = frames.recv() => frame.unwrap(),
            };
            assert_eq!(frame[0], FRAME_CHUNK);
            assert_eq!(&frame[9..], bytes);
        }

        drop(resume);
        download.await;
        assert!(frames.try_recv().is_err());
    }
}
