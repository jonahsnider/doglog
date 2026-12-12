/// The Swift commands the frontend calls, see `ios/Sources/NativeUiPlugin.swift`
const COMMANDS: &[&str] = &[
    "tabs",
    "settings",
    "menu",
    "share",
    "authenticate",
    "register_listener",
    "remove_listener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).ios_path("ios").build();
}
