//! Adjust playback when the Mac changes power source or enters Low Power Mode.
use std::{ffi::c_void, ptr, sync::OnceLock};

use block2::RcBlock;
use objc2_core_foundation::{CFRunLoop, kCFRunLoopCommonModes};
use objc2_foundation::{NSNotificationCenter, NSProcessInfo, NSProcessInfoPowerStateDidChangeNotification};
use objc2_io_kit::{
    IOPSCopyPowerSourcesInfo, IOPSCreateLimitedPowerNotification, IOPSGetProvidingPowerSourceType, kIOPMBatteryPowerKey,
};
use tauri::{AppHandle, Emitter};

#[tauri::command]
pub fn playback_fps() -> Option<u8> {
    if NSProcessInfo::processInfo().isLowPowerModeEnabled() {
        return Some(30);
    }
    let snapshot = IOPSCopyPowerSourcesInfo()?;
    // The snapshot is the one returned by IOKit and stays alive while we read it.
    let source = unsafe { IOPSGetProvidingPowerSourceType(Some(&snapshot)) }?;
    (source.to_string().as_bytes() == kIOPMBatteryPowerKey.to_bytes()).then_some(60)
}

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C-unwind" fn power_changed(_: *mut c_void) {
    if let Some(app) = APP.get() {
        let _ = app.emit("playback-fps", playback_fps());
    }
}

pub fn watch(app: &AppHandle) {
    let _ = APP.set(app.clone());
    // Both observers live for the process lifetime. The run loop retains the source and
    // the notification center copies the block. Neither callback needs a context pointer.
    unsafe {
        if let (Some(run_loop), Some(source)) = (
            CFRunLoop::main(),
            IOPSCreateLimitedPowerNotification(Some(power_changed), ptr::null_mut()),
        ) {
            run_loop.add_source(Some(&source), kCFRunLoopCommonModes);
        }
        let changed = RcBlock::new(|_| power_changed(ptr::null_mut()));
        let _ = NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(NSProcessInfoPowerStateDidChangeNotification),
            None,
            None,
            &changed,
        );
    }
}
