//! Check one of Studio's release feeds through the signed desktop updater, and keep a downloaded update on disk until
//! it's installed, so the user can relaunch into it after closing Studio.

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{Manager, ResourceId, Url, Webview};
use tauri_plugin_updater::{Update, Updater, UpdaterExt};

/// The downloaded package, in `download_dir`
const PACKAGE: &str = "package";
/// The release the package came from, written after the package
const RELEASE: &str = "release.json";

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
    let (update, downloaded) = match downloaded_update(&webview, &updater, endpoint) {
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
fn download_dir(webview: &Webview) -> tauri::Result<PathBuf> {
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
) -> tauri_plugin_updater::Result<()> {
    let update = webview.resources_table().get::<Update>(rid)?;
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

    let dir = download_dir(&webview)?;
    fs::create_dir_all(&dir)?;
    // Checking for updates verifies the package against the release, so a crash between these writes only loses
    // the download
    fs::write(dir.join(PACKAGE), package)?;
    let release = DownloadedRelease {
        endpoint: channel.endpoint().to_owned(),
        raw_json: update.raw_json.clone(),
    };
    fs::write(dir.join(RELEASE), serde_json::to_vec(&release)?)?;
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
    update.install(package)?;
    let _ = fs::remove_dir_all(dir);
    Ok(())
}
