mod storage;
use robot_sftp::{LOG_DIRS, Robot};
use serde_json::json;
use std::{
    ffi::{CStr, CString, c_char},
    sync::{
        LazyLock,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
};
use tokio::{runtime::Runtime, sync::Mutex};

static RUNTIME: LazyLock<Runtime> = LazyLock::new(|| Runtime::new().unwrap());

static ROBOT: Mutex<Option<Robot>> = Mutex::const_new(None);
static CANCELLED: AtomicBool = AtomicBool::new(false);
static PROGRESS: AtomicU64 = AtomicU64::new(0);

fn response(result: Result<serde_json::Value, String>) -> *mut c_char {
    let value = result.unwrap_or_else(|error| json!({ "error": error }));
    CString::new(value.to_string()).unwrap().into_raw()
}

// Swift passes null-terminated, non-null strings for the duration of each blocking call.
// Returned JSON strings belong to the caller until it releases them with studio_free.
#[unsafe(no_mangle)]
unsafe extern "C" fn studio_free(value: *mut c_char) {
    drop(unsafe { CString::from_raw(value) });
}

#[unsafe(no_mangle)]
unsafe extern "C" fn robot_list(host: *const c_char) -> *mut c_char {
    let host = unsafe { CStr::from_ptr(host) }.to_string_lossy();
    response(RUNTIME.block_on(async {
        let mut robot = ROBOT.lock().await;
        let connection = Robot::connect(&host, 22).await?;
        let files = connection.list_logs(&LOG_DIRS).await?;
        *robot = Some(connection);
        Ok(json!(
            files
                .into_iter()
                .map(|file| json!({
                    "path": file.path, "name": file.name, "size": file.size
                }))
                .collect::<Vec<_>>()
        ))
    }))
}

#[unsafe(no_mangle)]
unsafe extern "C" fn robot_download(
    path: *const c_char,
    destination: *const c_char,
    offset: u64,
) -> *mut c_char {
    let path = unsafe { CStr::from_ptr(path) }.to_string_lossy();
    let local = unsafe { CStr::from_ptr(destination) }.to_string_lossy();
    response(RUNTIME.block_on(async {
        let robot = ROBOT.lock().await;
        let robot = robot.as_ref().ok_or("Robot disconnected")?;
        let copied = robot
            .download(
                &path,
                std::path::Path::new(local.as_ref()),
                offset,
                &CANCELLED,
                |bytes| {
                    PROGRESS.store(bytes, Ordering::Relaxed);
                },
            )
            .await?;
        Ok(json!(copied))
    }))
}

#[unsafe(no_mangle)]
extern "C" fn robot_progress() -> u64 {
    PROGRESS.load(Ordering::Relaxed)
}

#[unsafe(no_mangle)]
extern "C" fn robot_cancel() {
    CANCELLED.store(true, Ordering::Relaxed);
}

#[unsafe(no_mangle)]
extern "C" fn robot_reset() {
    PROGRESS.store(0, Ordering::Relaxed);
    CANCELLED.store(false, Ordering::Relaxed);
}

#[unsafe(no_mangle)]
extern "C" fn robot_disconnect() {
    ROBOT.blocking_lock().take();
}
