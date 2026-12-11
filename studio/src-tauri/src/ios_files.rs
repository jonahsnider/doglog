//! Files outside Studio's sandbox on iOS, which it can only read after asking for access to each one

use objc2_foundation::{NSString, NSURL};

/// Keep access to a file another app handed over, ex. a log opened from Files. Access lasts until Studio quits, which
/// is when iOS revokes it anyway.
pub fn start_accessing(url: &tauri::Url) {
    let url = NSURL::URLWithString(&NSString::from_str(url.as_str()));
    // Files iOS copied into Studio's own folders don't need it, so a refusal isn't an error
    if let Some(url) = url {
        unsafe { url.startAccessingSecurityScopedResource() };
    }
}
