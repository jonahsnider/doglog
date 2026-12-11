//! Runs a robot project's simulation for the simulator controls, see the simulator-controls spec's start the simulator

use serde::Serialize;
use std::{
    collections::VecDeque,
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    thread,
};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

/// How many of Gradle's last output lines an exit reports without an error from Gradle
const OUTPUT_LINES: usize = 20;
/// Most of an error Gradle reports, ex. every compile error, which Studio cuts off and copies whole
const ERROR_LINES: usize = 200;

const WEBSOCKET_ON: &str = "wpi.sim.addWebsocketsServer().defaultEnabled = true";
const GUI_ON: &str = "wpi.sim.addGui().defaultEnabled = true";
const GUI_OFF: &str = "wpi.sim.addGui().defaultEnabled = false";

struct Running {
    pid: u32,
    path: String,
    /// Whether it was stopped from Studio, which isn't reported as an error
    stopped: bool,
}

/// The simulation Studio started, at most one for every window
#[derive(Default)]
pub struct Simulator(Mutex<Option<Running>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Exited {
    path: String,
    stopped: bool,
    success: bool,
    output: Vec<String>,
}

/// Compares lines without their spaces, so formatting doesn't matter
fn same_line(line: &str, expected: &str) -> bool {
    line.split_whitespace().collect::<String>() == expected.split_whitespace().collect::<String>()
}

/// `build.gradle` with the WebSocket server on and the simulation GUI off, which overwrites controller input, and a
/// description of each change, none when it's already set up
fn set_up_gradle(text: &str) -> (String, Vec<&'static str>) {
    let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
    let mut changes = Vec::new();
    if !lines.iter().any(|line| same_line(line, WEBSOCKET_ON)) {
        changes.push("Turn on WPILib's WebSocket server");
        if let Some(line) = lines
            .iter_mut()
            .find(|line| line.contains("wpi.sim.addWebsocketsServer()"))
        {
            WEBSOCKET_ON.clone_into(line);
        } else {
            // With the other simulation extensions, or at the end
            let index = lines
                .iter()
                .rposition(|line| line.trim_start().starts_with("wpi.sim.add"))
                .map_or(lines.len(), |index| index + 1);
            lines.insert(index, WEBSOCKET_ON.to_owned());
        }
    }
    if let Some(line) = lines.iter_mut().find(|line| same_line(line, GUI_ON)) {
        changes.push("Turn off the simulation GUI, whose Driver Station overwrites controller input");
        GUI_OFF.clone_into(line);
    }
    let mut changed = lines.join("\n");
    if text.ends_with('\n') {
        changed.push('\n');
    }
    (changed, changes)
}

/// The project's WPILib year, from its GradleRIO plugin's version, ex. 2027 for `2027.0.0-alpha-8`
fn wpilib_year(text: &str) -> Option<u32> {
    let after = &text[text.find("GradleRIO")?..];
    let digits = after
        .split(|c: char| !c.is_ascii_digit())
        .find(|part| part.len() == 4)?;
    digits.parse().ok()
}

/// The Gradle task that runs the simulation: WPILib 2027 runs Java with `run`
fn simulate_task(text: &str) -> &'static str {
    let cpp = text.contains("id \"cpp\"") || text.contains("id 'cpp'");
    if cpp {
        "simulateNative"
    } else if wpilib_year(text).is_some_and(|year| year >= 2027) {
        "run"
    } else {
        "simulateJava"
    }
}

/// The JDK WPILib installs for the year, which its VS Code extension runs Gradle with, since apps started from the
/// desktop often have no Java on their `PATH`
fn wpilib_jdk(year: u32) -> Option<PathBuf> {
    #[cfg(windows)]
    let root = PathBuf::from(std::env::var_os("PUBLIC")?).join("wpilib");
    #[cfg(not(windows))]
    let root = PathBuf::from(std::env::var_os("HOME")?).join("wpilib");
    let jdk = root.join(year.to_string()).join("jdk");
    jdk.is_dir().then_some(jdk)
}

fn read_gradle(path: &str) -> Result<String, String> {
    std::fs::read_to_string(Path::new(path).join("build.gradle"))
        .map_err(|_| format!("{path} doesn't have a build.gradle"))
}

/// What starting the simulator changes in the project's `build.gradle`, to ask first
#[tauri::command]
pub fn simulator_gradle_changes(path: String) -> Result<Vec<&'static str>, String> {
    Ok(set_up_gradle(&read_gradle(&path)?).1)
}

/// The project whose simulation is running, if Studio started one
#[tauri::command]
pub fn simulator_running(state: State<Simulator>) -> Option<String> {
    state.0.lock().unwrap().as_ref().map(|running| running.path.clone())
}

/// The process's output an exit reports: Gradle's "What went wrong" section when it has one, or its last lines, which
/// the error toast cuts off and copies whole
#[derive(Default)]
struct Output {
    last: VecDeque<String>,
    error: Vec<String>,
    in_error: bool,
}

impl Output {
    fn push(&mut self, line: String) {
        if line.starts_with("* What went wrong:") {
            self.in_error = true;
            self.error.clear();
        } else if line.starts_with("* Try:") {
            self.in_error = false;
        } else if self.in_error && !line.trim().is_empty() && self.error.len() < ERROR_LINES {
            self.error.push(line.clone());
        }
        if self.last.len() == OUTPUT_LINES {
            self.last.pop_front();
        }
        self.last.push_back(line);
    }

    fn report(&self) -> Vec<String> {
        if self.error.is_empty() {
            self.last.iter().cloned().collect()
        } else {
            self.error.clone()
        }
    }
}

fn collect_output(source: impl Read + Send + 'static, output: Arc<Mutex<Output>>) {
    thread::spawn(move || {
        for line in BufReader::new(source).lines().map_while(Result::ok) {
            output.lock().unwrap().push(line);
        }
    });
}

/// Sets up the project's `build.gradle` and runs its simulation, telling every window with `simulator-started`, then
/// `simulator-exited` once it stops
#[tauri::command]
pub fn start_simulator<R: Runtime>(app: AppHandle<R>, path: String, state: State<Simulator>) -> Result<(), String> {
    let mut running = state.0.lock().unwrap();
    if running.is_some() {
        return Err("The simulator is already running".into());
    }
    let text = read_gradle(&path)?;
    let (changed, changes) = set_up_gradle(&text);
    if !changes.is_empty() {
        std::fs::write(Path::new(&path).join("build.gradle"), changed).map_err(|error| error.to_string())?;
    }

    #[cfg(windows)]
    let mut command = {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut command = Command::new("cmd");
        command.args(["/C", "gradlew.bat"]).creation_flags(CREATE_NO_WINDOW);
        command
    };
    // `sh` runs the wrapper even when it isn't executable, and it replaces itself with Gradle's client, which stops the
    // simulation when it's stopped
    #[cfg(not(windows))]
    let mut command = {
        let mut command = Command::new("sh");
        command.arg("gradlew");
        command
    };
    command
        .arg(simulate_task(&text))
        .current_dir(&path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(jdk) = wpilib_year(&text).and_then(wpilib_jdk) {
        command.env("JAVA_HOME", jdk);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("Couldn't run Gradle: {error}"))?;

    let output = Arc::new(Mutex::new(Output::default()));
    collect_output(child.stdout.take().unwrap(), output.clone());
    collect_output(child.stderr.take().unwrap(), output.clone());
    *running = Some(Running {
        pid: child.id(),
        path: path.clone(),
        stopped: false,
    });
    drop(running);
    let _ = app.emit("simulator-started", &path);

    thread::spawn(move || {
        let success = child.wait().is_ok_and(|status| status.success());
        let stopped = app
            .state::<Simulator>()
            .0
            .lock()
            .unwrap()
            .take()
            .is_some_and(|running| running.stopped);
        let output = output.lock().unwrap().report();
        let _ = app.emit(
            "simulator-exited",
            Exited {
                path,
                stopped,
                success,
                output,
            },
        );
    });
    Ok(())
}

/// Asks Gradle's client to stop, which cancels the build and stops the simulation. Killing it outright would leave the
/// simulation running in Gradle's daemon.
fn terminate(pid: u32) {
    #[cfg(windows)]
    let mut command = {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let mut command = Command::new("taskkill");
        command
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .creation_flags(CREATE_NO_WINDOW);
        command
    };
    #[cfg(not(windows))]
    let mut command = {
        let mut command = Command::new("kill");
        command.args(["-TERM", &pid.to_string()]);
        command
    };
    let _ = command.stdout(Stdio::null()).stderr(Stdio::null()).status();
}

#[tauri::command]
pub fn stop_simulator(state: State<Simulator>) {
    if let Some(running) = state.0.lock().unwrap().as_mut() {
        running.stopped = true;
        terminate(running.pid);
    }
}

/// Stops the simulation when Studio quits
pub fn stop_on_exit<R: Runtime>(app: &AppHandle<R>) {
    if let Some(running) = app.state::<Simulator>().0.lock().unwrap().as_ref() {
        terminate(running.pid);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEMPLATE: &str = "plugins {\n    id \"java\"\n    id \"org.wpilib.GradleRIO\" version \"2027.0.0-alpha-8\"\n}\n\nwpi.sim.addGui().defaultEnabled = true\nwpi.sim.addDriverstation()\n\napplication.mainClass = ROBOT_MAIN_CLASS\n";

    #[test]
    fn sets_up_the_template() {
        let (changed, changes) = set_up_gradle(TEMPLATE);
        assert_eq!(changes.len(), 2);
        assert_eq!(
            changed,
            "plugins {\n    id \"java\"\n    id \"org.wpilib.GradleRIO\" version \"2027.0.0-alpha-8\"\n}\n\nwpi.sim.addGui().defaultEnabled = false\nwpi.sim.addDriverstation()\nwpi.sim.addWebsocketsServer().defaultEnabled = true\n\napplication.mainClass = ROBOT_MAIN_CLASS\n"
        );
        assert!(set_up_gradle(&changed).1.is_empty());
    }

    #[test]
    fn turns_on_a_websocket_server_thats_off() {
        let (changed, changes) = set_up_gradle("wpi.sim.addWebsocketsServer().defaultEnabled = false\n");
        assert_eq!(changes.len(), 1);
        assert_eq!(changed, "wpi.sim.addWebsocketsServer().defaultEnabled = true\n");
    }

    #[test]
    fn picks_the_years_task() {
        assert_eq!(simulate_task(TEMPLATE), "run");
        assert_eq!(
            simulate_task("id \"edu.wpi.first.GradleRIO\" version \"2026.2.1\""),
            "simulateJava"
        );
        assert_eq!(
            simulate_task("id \"cpp\"\nid \"edu.wpi.first.GradleRIO\" version \"2026.2.1\""),
            "simulateNative"
        );
    }
}
