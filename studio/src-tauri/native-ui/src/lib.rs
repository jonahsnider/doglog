//! iOS controls for Studio, in Swift, see `ios/Sources/NativeUiPlugin.swift`. The frontend calls the tab bar, menu,
//! and share sheet commands itself, Rust only starts sign-in sheets.

use tauri::{
    Runtime,
    plugin::{Builder, TauriPlugin},
};

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_native_ui);

#[cfg(target_os = "ios")]
pub struct NativeUi<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(target_os = "ios")]
impl<R: Runtime> NativeUi<R> {
    /// Show `url` in a sign-in sheet over the app until it opens a `callback_scheme` link, which this returns. Blocks
    /// until the user finishes or closes the sheet.
    pub fn authenticate(&self, url: &str, callback_scheme: &str) -> Result<String, String> {
        #[derive(serde::Serialize)]
        #[serde(rename_all = "camelCase")]
        struct Args<'a> {
            url: &'a str,
            callback_scheme: &'a str,
        }
        #[derive(serde::Deserialize)]
        struct Authenticated {
            url: String,
        }
        self.0
            .run_mobile_plugin::<Authenticated>("authenticate", Args { url, callback_scheme })
            .map(|authenticated| authenticated.url)
            .map_err(|error| error.to_string())
    }
}

#[cfg(target_os = "ios")]
pub trait NativeUiExt<R: Runtime> {
    fn native_ui(&self) -> &NativeUi<R>;
}

#[cfg(target_os = "ios")]
impl<R: Runtime, T: tauri::Manager<R>> NativeUiExt<R> for T {
    fn native_ui(&self) -> &NativeUi<R> {
        self.state::<NativeUi<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("native-ui")
        .setup(|app, api| {
            #[cfg(target_os = "ios")]
            tauri::Manager::manage(app, NativeUi(api.register_ios_plugin(init_plugin_native_ui)?));
            #[cfg(not(target_os = "ios"))]
            let _ = (app, api);
            Ok(())
        })
        .build()
}
