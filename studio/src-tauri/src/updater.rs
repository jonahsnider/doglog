//! Check one of Studio's release feeds through the signed desktop updater, and keep a downloaded update on disk until
//! Studio quits or the user chooses to relaunch.

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tokio::sync::OnceCell;

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, ResourceId, Url, Webview};
use tauri_plugin_updater::{Update, Updater, UpdaterExt};

/// The downloaded package, in `download_dir`
const PACKAGE: &str = "package";
/// The release the package came from, written after the package
const RELEASE: &str = "release.json";

/// Windows share one installer. Never hold the cache lock during network I/O, so quitting can
/// install a completed download without waiting for a connection.
#[derive(Default)]
pub struct DesktopUpdates {
    cache: Mutex<Cache>,
}

#[derive(Default)]
struct Cache {
    endpoint: Option<&'static str>,
    ready: Option<Update>,
    download: Option<Arc<Download>>,
}

#[derive(Default)]
struct Download {
    signature: String,
    result: OnceCell<Result<(), String>>,
}

impl Cache {
    // Share the outcome too, so a failed download doesn't trigger one retry per waiting window.
    fn download(&mut self, signature: &str) -> Result<Arc<Download>, String> {
        if let Some(download) = &self.download
            && !download.result.get().is_some_and(Result::is_err)
        {
            if download.signature != signature {
                return Err("Another update is downloading".into());
            }
            return Ok(download.clone());
        }
        let download = Arc::new(Download {
            signature: signature.to_owned(),
            ..Default::default()
        });
        self.download = Some(download.clone());
        Ok(download)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReleaseChannel {
    Stable,
    Nightly,
    Dev,
}

impl ReleaseChannel {
    fn endpoint(&self) -> &'static str {
        match self {
            Self::Stable => "https://updates.doglog.dev/studio/stable/latest.json",
            Self::Nightly => "https://updates.doglog.dev/studio/nightly/latest.json",
            Self::Dev => "https://updates.doglog.dev/studio/dev/latest.json",
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMetadata {
    rid: ResourceId,
    version: String,
    /// Whether the package is already downloaded, so installing it needs no internet
    downloaded: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DownloadedRelease {
    endpoint: String,
    raw_json: serde_json::Value,
}

#[tauri::command]
pub async fn check_release_channel(
    webview: Webview,
    channel: ReleaseChannel,
    cached_only: bool,
    version: Option<String>,
) -> tauri_plugin_updater::Result<Option<UpdateMetadata>> {
    let endpoint = channel.endpoint();
    let installed_endpoint = webview
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("endpoints"))
        .and_then(|endpoints| endpoints.get(0))
        .and_then(serde_json::Value::as_str);
    let mut url = Url::parse(endpoint)?;
    // The unversioned manifest can stay cached for five minutes after publication.
    if let Some(version) = version {
        url.query_pairs_mut().append_pair("version", &version);
    }
    let mut builder = webview.updater_builder().endpoints(vec![url])?;
    // Switching channels can mean installing an older version. Within a channel the updater still only moves forward.
    if installed_endpoint.is_some_and(|installed| installed != endpoint) {
        builder = builder.version_comparator(|current, release| release.version != current);
    }
    let updater = builder.build()?;
    // A kept download is offered even when a newer release is out, so relaunching into it doesn't need another
    // download. The next check after relaunching finds the newer release.
    let cached = {
        let updates = webview.state::<DesktopUpdates>();
        let mut cache = updates.cache.lock().unwrap();
        if cache.endpoint != Some(endpoint) {
            *cache = Cache {
                endpoint: Some(endpoint),
                ..Default::default()
            };
        }
        if cache.ready.is_none() {
            cache.ready = downloaded_update(&webview, &updater, endpoint);
        }
        cache.ready.clone()
    };
    let (update, downloaded) = match cached {
        Some(update) => (Some(update), true),
        None if cached_only => return Ok(None),
        None => (updater.check().await?, false),
    };
    Ok(update.map(|update| UpdateMetadata {
        version: update.version.clone(),
        downloaded,
        // The download and install commands consume the same per-webview resource.
        rid: webview.resources_table().add(update),
    }))
}

/// The update downloaded from `endpoint` in an earlier session, if it's still newer than this version and its package
/// is intact. Removes a download that can't be installed, ex. once Studio is running the version it holds.
fn downloaded_update(webview: &Webview, updater: &Updater, endpoint: &str) -> Option<Update> {
    let dir = download_dir(webview).ok()?;
    let release = fs::read(dir.join(RELEASE)).ok()?;
    let update = serde_json::from_slice::<DownloadedRelease>(&release)
        .ok()
        .filter(|release| release.endpoint == endpoint)
        .and_then(|release| updater.restore_update(release.raw_json).ok().flatten())
        .filter(|update| fs::read(dir.join(PACKAGE)).is_ok_and(|package| update.verify(&package).is_ok()));
    if update.is_none() {
        let _ = fs::remove_dir_all(&dir);
    }
    update
}

/// Where a downloaded update is kept until it's installed
fn download_dir(webview: &impl Manager<tauri::Wry>) -> tauri::Result<PathBuf> {
    Ok(webview.path().app_cache_dir()?.join("update"))
}

/// Download the update `rid` from `channel` and keep it until it's installed, calling `on_progress` with whole
/// percents as they change
#[tauri::command]
pub async fn download_update(
    webview: Webview,
    rid: ResourceId,
    channel: ReleaseChannel,
    on_progress: Channel<u8>,
) -> Result<(), String> {
    let update = webview
        .resources_table()
        .get::<Update>(rid)
        .map_err(|error| error.to_string())?;
    let updates = webview.state::<DesktopUpdates>();
    let download = {
        let mut cache = updates.cache.lock().unwrap();
        if cache.endpoint != Some(channel.endpoint()) {
            return Err("Release channel changed".into());
        }
        if let Some(ready) = &cache.ready {
            return if ready.signature == update.signature {
                Ok(())
            } else {
                Err("Another update is ready".into())
            };
        }
        cache.download(&update.signature)?
    };
    download
        .result
        .get_or_init(|| async {
            download_package(&webview, &update, &download, on_progress)
                .await
                .map_err(|error| error.to_string())
        })
        .await
        .clone()
}

async fn download_package(
    webview: &Webview,
    update: &Update,
    download: &Arc<Download>,
    on_progress: Channel<u8>,
) -> tauri_plugin_updater::Result<()> {
    let mut downloaded = 0;
    let mut percent = None;
    let package = update
        .download(
            |chunk, size| {
                downloaded += chunk as u64;
                if let Some(size) = size.filter(|&size| size > 0) {
                    let next = (downloaded * 100 / size).min(100) as u8;
                    if percent != Some(next) {
                        percent = Some(next);
                        let _ = on_progress.send(next);
                    }
                }
            },
            || {},
        )
        .await?;

    let dir = download_dir(webview)?;
    let updates = webview.state::<DesktopUpdates>();
    let mut cache = updates.cache.lock().unwrap();
    if !cache
        .download
        .as_ref()
        .is_some_and(|current| Arc::ptr_eq(current, download))
    {
        return Err(std::io::Error::other("Release channel changed").into());
    }
    fs::create_dir_all(&dir)?;
    // Checking for updates verifies the package against the release, so a crash between these writes only loses
    // the download
    fs::write(dir.join(PACKAGE), package)?;
    let release = DownloadedRelease {
        endpoint: cache.endpoint.unwrap().to_owned(),
        raw_json: update.raw_json.clone(),
    };
    fs::write(dir.join(RELEASE), serde_json::to_vec(&release)?)?;
    cache.ready = Some(update.clone());
    Ok(())
}

/// Install the downloaded update `rid`. On Windows this exits Studio and the installer reopens it, elsewhere Studio
/// relaunches into it afterwards.
#[tauri::command]
pub async fn install_update(webview: Webview, rid: ResourceId) -> tauri_plugin_updater::Result<()> {
    let update = webview.resources_table().get::<Update>(rid)?;
    let dir = download_dir(&webview)?;
    let package = fs::read(dir.join(PACKAGE))?;
    #[cfg(windows)]
    crate::window_state::prepare_for_update(&webview, &update.version).await?;
    let updates = webview.state::<DesktopUpdates>();
    let mut cache = updates.cache.lock().unwrap();
    if cache
        .ready
        .as_ref()
        .is_none_or(|ready| ready.signature != update.signature)
    {
        return Err(std::io::Error::other("This update is no longer available").into());
    }
    update.install(package)?;
    *cache = Cache::default();
    let _ = fs::remove_dir_all(dir);
    Ok(())
}

/// Exit runs after the last window is gone. A failed install stays on disk for the next launch.
pub fn install_on_exit(app: &AppHandle) {
    let updates = app.state::<DesktopUpdates>();
    let Ok(mut cache) = updates.cache.try_lock() else {
        return;
    };
    let Some(update) = cache.ready.take() else {
        return;
    };
    let Ok(dir) = download_dir(app) else {
        return;
    };
    let result = fs::read(dir.join(PACKAGE))
        .map_err(tauri_plugin_updater::Error::from)
        .and_then(|package| update.restart_after_install(false).install(package));
    match result {
        Ok(()) => {
            let _ = fs::remove_dir_all(dir);
        }
        Err(error) => log::warn!("Couldn't install the update on quit: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn windows_share_a_failed_transfer_until_a_later_retry() {
        let mut cache = Cache::default();
        let first = cache.download("release").unwrap();
        let second = cache.download("release").unwrap();
        let (a, b) = tokio::join!(biased;
            first.result.get_or_init(|| async {
                tokio::task::yield_now().await;
                Err("offline".into())
            }),
            second.result.get_or_init(|| async { Ok(()) })
        );
        assert_eq!(a, b);
        assert_eq!(a.as_ref().unwrap_err(), "offline");
        let retry = cache.download("release").unwrap();
        assert!(retry.result.get_or_init(|| async { Ok(()) }).await.is_ok());
    }
}
