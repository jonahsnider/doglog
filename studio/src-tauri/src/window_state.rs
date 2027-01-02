use std::collections::HashMap;
use tauri::{Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewWindow, plugin::TauriPlugin};
use tauri_plugin_window_state::{AppHandleExt, StateFlags, WindowExt};

/// Fullscreen isn't saved, so Studio reopens as a normal window
const FLAGS: StateFlags = StateFlags::SIZE
    .union(StateFlags::POSITION)
    .union(StateFlags::MAXIMIZED);

// During an update the plugin saves the first window mapped to "main". Only match the one restarting Studio.
#[cfg(any(windows, test))]
tokio::task_local! {
    static UPDATING_WINDOW: String;
}

fn saved_label(label: &str) -> &str {
    #[cfg(any(windows, test))]
    if UPDATING_WINDOW.try_with(|selected| selected != label).unwrap_or(false) {
        return "";
    }
    let _ = label;
    "main"
}

/// Share one saved state so Studio restores the last window to close.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    tauri_plugin_window_state::Builder::new()
        .with_state_flags(FLAGS)
        .map_label(saved_label)
        .skip_initial_state("main")
        .build()
}

/// Restore how the last closed window was set up. Only the first window goes back to the saved position, the others are
/// centered so they don't cover it.
///
/// The window starts hidden and the app shows it once it loads, since macOS animates a visible window zooming to fill
/// the screen when it was maximized. Showing it here would be too early, maximizing is queued on the main thread.
///
/// On macOS it's also transparent until `reveal_window`, since the webview doesn't paint while the window is hidden.
/// Otherwise the window's frame would show for a few frames before its content.
pub fn restore(window: &WebviewWindow, first_window: bool) {
    let result = if first_window {
        window.restore_state(FLAGS)
    } else {
        center_saved_size(window).and_then(|()| window.restore_state(StateFlags::MAXIMIZED))
    };
    #[cfg(target_os = "macos")]
    let result = result.and_then(|()| set_opacity(window, 0.0));

    if let Err(error) = result {
        log::warn!("Couldn't restore the window: {error}");
    }
}

#[cfg(windows)]
#[tauri::command]
pub fn set_title_bar_colors(
    window: WebviewWindow,
    background: Option<tauri::window::Color>,
    text: Option<tauri::window::Color>,
) -> tauri::Result<()> {
    use windows_sys::Win32::Graphics::Dwm::{
        DWMWA_CAPTION_COLOR, DWMWA_COLOR_DEFAULT, DWMWA_TEXT_COLOR, DwmSetWindowAttribute,
    };

    // Custom caption colors are available starting with Windows 11.
    if windows_version::OsVersion::current().build < 22000 {
        return Ok(());
    }
    let hwnd = window.hwnd()?;
    for (attribute, color) in [(DWMWA_CAPTION_COLOR, background), (DWMWA_TEXT_COLOR, text)] {
        let value = color.map_or(DWMWA_COLOR_DEFAULT, |c| u32::from_le_bytes([c.0, c.1, c.2, 0]));
        // Both attributes take a COLORREF (0x00BBGGRR), copied during the call.
        let result = unsafe {
            DwmSetWindowAttribute(
                hwnd.0,
                attribute as u32,
                (&raw const value).cast(),
                size_of::<u32>() as u32,
            )
        };
        if result < 0 {
            log::warn!("Couldn't set title bar attribute {attribute}: {result:#x}");
        }
    }
    Ok(())
}

// The Windows updater exits the process before the plugin receives Tauri's Exit event.
#[cfg(windows)]
pub async fn prepare_for_update(webview: &tauri::Webview, version: &str) -> tauri::Result<()> {
    // The plugin locks its cache while querying the window. Run on the UI thread so a resize event
    // can't block that thread waiting for the same lock.
    let app = webview.app_handle().clone();
    let label = webview.window().label().to_owned();
    let (done, saved) = tokio::sync::oneshot::channel();
    webview.run_on_main_thread(move || {
        let result = UPDATING_WINDOW.sync_scope(label, || app.save_window_state(FLAGS));
        if let Err(error) = result {
            log::warn!("Couldn't save the window before updating: {error}");
        }
        let _ = done.send(());
    })?;
    let _ = saved.await;
    if let Ok(dir) = webview.path().app_cache_dir() {
        let _ = std::fs::write(dir.join(RELAUNCH_VERSION), version);
    }
    Ok(())
}

#[cfg(windows)]
const RELAUNCH_VERSION: &str = "relaunch-version";

/// Finish showing the window after the frontend paints.
#[tauri::command]
pub fn reveal_window(window: WebviewWindow) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    set_opacity(&window, 1.0).map_err(|error| error.to_string())?;
    #[cfg(windows)]
    if window.label() == "main"
        && let Ok(dir) = window.path().app_cache_dir()
    {
        // Ask for focus only on the first reveal after the installer launches the new version.
        let path = dir.join(RELAUNCH_VERSION);
        if let Ok(version) = std::fs::read_to_string(&path) {
            let _ = std::fs::remove_file(path);
            if version == window.package_info().version.to_string() {
                window.set_focus().map_err(|error| error.to_string())?;
            }
        }
    }
    // Showing a window doesn't activate an already running Studio when launched from the terminal.
    // Leave the initial window and windows created by dragging a source alone.
    if window.label().starts_with("window-") {
        window.set_focus().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn set_opacity(window: &WebviewWindow, opacity: f64) -> tauri::Result<()> {
    window.with_webview(move |webview| {
        // Tauri provides its live NSWindow on the AppKit thread in with_webview
        let window = unsafe { &*webview.ns_window().cast::<objc2_app_kit::NSWindow>() };
        window.setAlphaValue(opacity);
    })
}

#[derive(serde::Deserialize)]
struct SavedSize {
    width: u32,
    height: u32,
}

/// Resize the window to the saved size, centered on its screen.
/// Read from the plugin's file since macOS resizes windows asynchronously, so `center()` after restoring the size would use the old size.
fn center_saved_size(window: &WebviewWindow) -> tauri::Result<()> {
    let app = window.app_handle();
    let path = app.path().app_config_dir()?.join(app.filename());
    let Some(saved) = std::fs::read(path)
        .ok()
        .and_then(|file| serde_json::from_slice::<HashMap<String, SavedSize>>(&file).ok())
        .and_then(|mut states| states.remove("main"))
        .filter(|saved| saved.width > 0 && saved.height > 0)
    else {
        return Ok(());
    };
    let Some(monitor) = window.current_monitor()? else {
        return Ok(());
    };

    let area = monitor.work_area();
    let size = PhysicalSize::new(saved.width.min(area.size.width), saved.height.min(area.size.height));
    window.set_size(size)?;
    window.set_position(PhysicalPosition::new(
        area.position.x + (area.size.width - size.width) as i32 / 2,
        area.position.y + (area.size.height - size.height) as i32 / 2,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_relaunching_window_matches_during_update() {
        for selected in ["main", "window-1"] {
            UPDATING_WINDOW.sync_scope(selected.to_owned(), || {
                let matches = ["main", "window-1", "window-2"]
                    .into_iter()
                    .filter(|label| saved_label(label) == "main")
                    .collect::<Vec<_>>();
                assert_eq!(matches, [selected]);
            });
            assert_eq!(saved_label("window-2"), "main");
        }
    }
}
