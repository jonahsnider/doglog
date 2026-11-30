//! Check one of Studio's release feeds through the signed desktop updater.

use serde::{Deserialize, Serialize};
use tauri::{Manager, ResourceId, Url, Webview};
use tauri_plugin_updater::UpdaterExt;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ReleaseChannel {
    Stable,
    Nightly,
    Dev,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMetadata {
    rid: ResourceId,
    current_version: String,
    version: String,
    raw_json: serde_json::Value,
}

#[tauri::command]
pub async fn check_release_channel(
    webview: Webview,
    channel: ReleaseChannel,
) -> tauri_plugin_updater::Result<Option<UpdateMetadata>> {
    let endpoint = match channel {
        ReleaseChannel::Stable => "https://updates.doglog.dev/studio/stable/latest.json",
        ReleaseChannel::Nightly => "https://updates.doglog.dev/studio/nightly/latest.json",
        ReleaseChannel::Dev => "https://updates.doglog.dev/studio/dev/latest.json",
    };
    let installed_endpoint = webview
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("endpoints"))
        .and_then(|endpoints| endpoints.get(0))
        .and_then(serde_json::Value::as_str);
    let mut builder = webview.updater_builder().endpoints(vec![Url::parse(endpoint)?])?;
    // Switching channels can mean installing an older version. Within a channel the updater still only moves forward.
    if installed_endpoint.is_some_and(|installed| installed != endpoint) {
        builder = builder.version_comparator(|current, release| release.version != current);
    }
    Ok(builder.build()?.check().await?.map(|update| UpdateMetadata {
        current_version: update.current_version.clone(),
        version: update.version.clone(),
        raw_json: update.raw_json.clone(),
        // The plugin's download and install commands consume the same per-webview resource.
        rid: webview.resources_table().add(update),
    }))
}
