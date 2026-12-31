//! A single macOS menu bar, installed before any webviews load.

use serde::Deserialize;
use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
};
use tauri::{
    AppHandle, Emitter, EventTarget, Manager, WebviewWindow, Wry,
    menu::{HELP_SUBMENU_ID, Menu, MenuBuilder, MenuEvent, MenuItem, PredefinedMenuItem, Submenu, SubmenuBuilder},
};

#[derive(Deserialize)]
struct Command {
    label: String,
    shortcut: Option<String>,
    #[serde(default)]
    ellipsis: bool,
}

impl Command {
    fn title(&self) -> String {
        const MINOR_WORDS: &[&str] = &[
            "a", "an", "and", "as", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with",
        ];
        let mut label = String::new();
        let mut words = self.label.split(' ').peekable();
        while let Some(word) = words.next() {
            let first = label.is_empty();
            if !first {
                label.push(' ');
            }
            if !first && words.peek().is_some() && MINOR_WORDS.contains(&word) {
                label.push_str(word);
            } else {
                let mut chars = word.chars();
                label.extend(chars.next().into_iter().flat_map(char::to_uppercase));
                label.push_str(chars.as_str());
            }
        }
        if self.ellipsis {
            label.push('…');
        }
        label
    }
}

#[derive(Clone, Deserialize, PartialEq)]
struct RecentLog {
    path: String,
    label: String,
}

/// The parts of the bar that depend on the active webview. An unready window has no enabled commands.
#[derive(Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuView {
    enabled: HashSet<String>,
    update_text: Option<String>,
    recent: Vec<RecentLog>,
}

#[derive(Default)]
struct MenuState {
    windows: HashMap<String, MenuView>,
    displayed: MenuView,
}

struct AppMenu {
    items: HashMap<String, MenuItem<Wry>>,
    default_update_text: String,
    recent: Submenu<Wry>,
    clear_recent: MenuItem<Wry>,
    state: Mutex<MenuState>,
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    // Command names and accelerators are shared with the command palette and the shortcut handler.
    let commands: HashMap<String, Command> =
        serde_json::from_str(include_str!("../../src/commands/menu-commands.json"))?;
    let default_update_text = commands["update"].title();
    let mut items = HashMap::new();
    for (id, command) in commands {
        let accelerator = command
            .shortcut
            .as_ref()
            .map(|shortcut| shortcut.replacen("Mod+", "CmdOrCtrl+", 1));
        let item = MenuItem::with_id(app, id.as_str(), command.title(), false, accelerator)?;
        items.insert(id, item);
    }
    items.insert(
        "about".into(),
        MenuItem::with_id(app, "about", "About DogLog Studio", false, None::<&str>)?,
    );
    let clear_recent = MenuItem::with_id(app, "clearRecent", "Clear Menu", false, None::<&str>)?;
    let recent = SubmenuBuilder::new(app, "Open Recent").item(&clear_recent).build()?;
    let item = |id: &str| &items[id];
    let menu = MenuBuilder::new(app)
        .item(
            &SubmenuBuilder::new(app, "DogLog Studio")
                .items(&[item("about"), item("update")])
                .separator()
                .item(item("settings"))
                .separator()
                .services()
                .separator()
                .hide()
                .hide_others()
                .show_all()
                .separator()
                .quit()
                .build()?,
        )
        .item(
            &SubmenuBuilder::new(app, "File")
                .items(&[
                    item("newWindow"),
                    item("newDashboard"),
                    item("reopenDashboard"),
                    item("openLog"),
                    item("openLogUrl"),
                    &recent,
                    item("connect"),
                    item("startSimulator"),
                ])
                .separator()
                .items(&[item("exportLive"), item("exportLiveUncompressed"), item("exportVideo")])
                .separator()
                // Close Pane owns ⌘W and closes the window when there's no dashboard.
                .items(&[item("close"), item("closeDashboard")])
                .build()?,
        )
        .item(
            &SubmenuBuilder::new(app, "Edit")
                .items(&[item("undo"), item("redo")])
                .separator()
                .cut()
                .copy()
                .paste()
                .select_all()
                .separator()
                .item(item("findInConsole"))
                .separator()
                .items(&[item("copyDashboardLink"), item("copyDashboardImage")])
                .build()?,
        )
        .item(
            &SubmenuBuilder::new(app, "View")
                .item(item("commandPalette"))
                .separator()
                .items(&[item("toggleSidebar"), item("toggleEntryBrowser")])
                .separator()
                .items(&[
                    item("splitRight"),
                    item("splitDown"),
                    item("splitBestFit"),
                    item("balanceSplits"),
                    item("zoom"),
                    item("editEntries"),
                ])
                .separator()
                .items(&[item("zoomInPage"), item("zoomOutPage"), item("resetPageZoom")])
                .separator()
                .fullscreen()
                .build()?,
        )
        .item(
            &SubmenuBuilder::new(app, "Go")
                .items(&[item("back"), item("forward")])
                .separator()
                .item(item("logs"))
                .build()?,
        )
        .item(
            &SubmenuBuilder::new(app, "Window")
                .minimize()
                .maximize()
                .separator()
                .bring_all_to_front()
                .build()?,
        )
        // Tauri recognizes this ID and installs the native Help search field.
        .item(
            &SubmenuBuilder::with_id(app, HELP_SUBMENU_ID, "Help")
                .item(item("keyboardShortcuts"))
                .build()?,
        )
        .build()?;
    app.manage(AppMenu {
        items,
        default_update_text,
        recent,
        clear_recent,
        state: Mutex::default(),
    });
    Ok(menu)
}

impl AppMenu {
    fn refresh(&self, focused: &str, state: &mut MenuState) -> tauri::Result<()> {
        let empty = MenuView::default();
        let view = state.windows.get(focused).unwrap_or(&empty);
        let previous = &state.displayed;
        for id in previous.enabled.symmetric_difference(&view.enabled) {
            if let Some(item) = self.items.get(id) {
                item.set_enabled(view.enabled.contains(id))?;
            }
        }
        if previous.update_text != view.update_text {
            self.items["update"].set_text(view.update_text.as_deref().unwrap_or(&self.default_update_text))?;
        }
        if previous.recent != view.recent {
            let app = self.recent.app_handle();
            // Leave Clear Menu in place and replace only the entries above it.
            let count = previous.recent.len() + usize::from(!previous.recent.is_empty());
            for _ in 0..count {
                self.recent.remove_at(0)?;
            }
            for (index, log) in view.recent.iter().enumerate() {
                let item = MenuItem::with_id(app, format!("recent:{}", log.path), &log.label, true, None::<&str>)?;
                self.recent.insert(&item, index)?;
            }
            if !view.recent.is_empty() {
                self.recent
                    .insert(&PredefinedMenuItem::separator(app)?, view.recent.len())?;
            }
            self.clear_recent.set_enabled(!view.recent.is_empty())?;
        }
        state.displayed = view.clone();
        Ok(())
    }
}

#[tauri::command]
pub fn update_app_menu(window: WebviewWindow, view: MenuView) -> tauri::Result<()> {
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    window.run_on_main_thread(move || {
        let menu = app.state::<AppMenu>();
        let mut state = menu.state.lock().unwrap();
        let focused = crate::new_window::last_focused(&app);
        let is_focused = focused == label;
        state.windows.insert(label, view);
        if is_focused && let Err(error) = menu.refresh(&focused, &mut state) {
            log::warn!("Couldn't update the macOS menu: {error}");
        }
    })
}

pub fn window_changed(app: &AppHandle, closed: Option<&str>) {
    let menu = app.state::<AppMenu>();
    let mut state = menu.state.lock().unwrap();
    if let Some(label) = closed {
        state.windows.remove(label);
    }
    if let Err(error) = menu.refresh(&crate::new_window::last_focused(app), &mut state) {
        log::warn!("Couldn't update the macOS menu: {error}");
    }
}

pub fn on_action(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    let focused = crate::new_window::last_focused(app);
    let menu = app.state::<AppMenu>();
    let enabled = menu
        .state
        .lock()
        .unwrap()
        .windows
        .get(&focused)
        .is_some_and(|view| match id {
            "clearRecent" => !view.recent.is_empty(),
            _ => match id.strip_prefix("recent:") {
                Some(path) => view.recent.iter().any(|log| log.path == path),
                None => view.enabled.contains(id),
            },
        });
    if enabled {
        let _ = app.emit_to(EventTarget::webview_window(&focused), "app-menu-action", id);
    }
}
