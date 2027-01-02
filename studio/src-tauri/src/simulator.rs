//! Runs a robot project's simulation for the simulator controls, see the simulator-controls spec's start the simulator

use serde::Serialize;
use std::{
    collections::VecDeque,
    io::{BufRead, BufReader, Read},
    net::{IpAddr, Ipv4Addr, Ipv6Addr, TcpStream},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant},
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
    restart_window: Option<String>,
}

/// The simulation Studio started, at most one for every window
#[derive(Default)]
pub struct Simulator(Mutex<Option<Running>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Exited {
    path: String,
    stopped: bool,
    restart_window: Option<String>,
    module: Option<String>,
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
    let after = text
        .lines()
        .find(|line| line.contains("GradleRIO") && line.contains("version"))?;
    let digits = after
        .split(|c: char| !c.is_ascii_digit())
        .find(|part| part.len() == 4)?;
    digits.parse().ok()
}

/// The Gradle task that runs the simulation: WPILib 2027 runs Java with `run`
fn simulate_task(text: &str, year: Option<u32>) -> &'static str {
    let cpp = text.contains("id \"cpp\"") || text.contains("id 'cpp'");
    if cpp {
        "simulateNative"
    } else if year.is_some_and(|year| year >= 2027) {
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

#[derive(Serialize)]
pub struct SimulationTarget {
    module: Option<String>,
    changes: Vec<&'static str>,
    #[serde(skip)]
    build_file: PathBuf,
    #[serde(skip)]
    changed: String,
    #[serde(skip)]
    task: String,
    #[serde(skip)]
    year: Option<u32>,
}

impl SimulationTarget {
    fn apply_changes(&self) -> Result<(), String> {
        if !self.changes.is_empty() {
            std::fs::write(&self.build_file, &self.changed).map_err(|error| error.to_string())?;
        }
        Ok(())
    }
}

fn simulation_target(
    build_file: PathBuf,
    text: &str,
    module: Option<String>,
    root_year: Option<u32>,
) -> Option<SimulationTarget> {
    let applies_plugin = text.lines().any(|line| {
        let line = line.trim_start();
        (line.starts_with("id") || line.starts_with("apply plugin"))
            && line.contains(".GradleRIO")
            && !line.split_whitespace().collect::<String>().contains("applyfalse")
    });
    if !applies_plugin {
        return None;
    }
    let year = wpilib_year(text).or(root_year);
    let task = simulate_task(text, year);
    let (changed, changes) = set_up_gradle(text);
    Some(SimulationTarget {
        task: module
            .as_ref()
            .map_or_else(|| task.to_owned(), |name| format!(":{name}:{task}")),
        module,
        changes,
        build_file,
        changed,
        year,
    })
}

/// A commented-out include or projectDir must never select a build file for editing.
fn settings_code(settings: &str) -> String {
    let mut code = String::new();
    let mut chars = settings.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '/' if chars.next_if_eq(&'/').is_some() => {
                chars.find(|&c| c == '\n');
                code.push('\n');
            }
            '/' if chars.next_if_eq(&'*').is_some() => {
                while chars.find(|&c| c == '*').is_some() {
                    if chars.next_if_eq(&'/').is_some() {
                        break;
                    }
                }
                code.push(' ');
            }
            '\'' | '"' => {
                code.push(c);
                while let Some(next) = chars.next() {
                    code.push(next);
                    if next == c {
                        break;
                    }
                    if next == '\\' {
                        code.extend(chars.next());
                    }
                }
            }
            _ => code.push(c),
        }
    }
    code
}

fn literal(value: &str) -> Option<&str> {
    let quote = value.chars().next()?;
    let text = value.strip_prefix(quote)?.strip_suffix(quote)?;
    (matches!(quote, '\'' | '"') && !text.contains([quote, '$', '\\'])).then_some(text)
}

/// Resolve literal projectDir assignments without running the project's settings script.
fn module_build_file(root: &Path, settings: &str, name: &str) -> Option<PathBuf> {
    let mapping = settings.lines().rev().find_map(|line| {
        let (left, right) = line.trim().strip_prefix("project")?.split_once('=')?;
        let project = left.trim().strip_suffix("projectDir")?.trim_end().strip_suffix('.')?;
        let module = literal(project.trim().strip_prefix('(')?.strip_suffix(')')?.trim())?;
        (module.trim_start_matches(':') == name).then_some(right)
    });
    let directory = if let Some(value) = mapping {
        let value = value.trim().trim_end_matches(';').trim_end();
        let (function, args) = value.strip_suffix(')')?.split_once('(')?;
        let path = match function.trim() {
            "file" => args,
            "new File" => {
                let (base, path) = args.split_once(',')?;
                if !matches!(base.trim(), "rootDir" | "settingsDir") {
                    return None;
                }
                path
            }
            _ => return None,
        };
        literal(path.trim())?
    } else {
        name
    };

    // Setup can write this file. Stay inside the project and reject symlinks at every level.
    let mut folder = root.to_owned();
    for component in Path::new(directory).components() {
        match component {
            std::path::Component::CurDir => continue,
            std::path::Component::Normal(part) => folder.push(part),
            _ => return None,
        }
        if folder.is_symlink() {
            return None;
        }
    }
    let file = folder.join("build.gradle");
    (folder != root && !file.is_symlink()).then_some(file)
}

/// Literal includes in a Gradle settings file.
fn included_modules(settings: &str) -> impl Iterator<Item = &str> {
    settings
        .lines()
        .filter_map(|line| {
            let rest = line.trim_start().strip_prefix("include")?;
            rest.starts_with([' ', '\t', '(']).then_some(rest)
        })
        .flat_map(|rest| rest.split(','))
        .filter_map(|part| {
            let part = part.trim_matches(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | ';'));
            let name = literal(part)?.trim_start_matches(':');
            (!name.is_empty() && name.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '_'))).then_some(name)
        })
}

#[tauri::command]
pub fn simulator_targets(path: String) -> Result<Vec<SimulationTarget>, String> {
    let root = Path::new(&path);
    let build_file = root.join("build.gradle");
    let text = std::fs::read_to_string(&build_file).map_err(|_| "missing-build-file")?;
    if let Some(target) = simulation_target(build_file, &text, None, None) {
        return Ok(vec![target]);
    }
    if text.lines().any(|line| same_line(line, WEBSOCKET_ON)) {
        return Err("root-websocket-server".into());
    }
    let year = wpilib_year(&text);
    let settings = std::fs::read_to_string(root.join("settings.gradle")).unwrap_or_default();
    let settings = settings_code(&settings);
    let mut targets = Vec::new();
    for name in included_modules(&settings) {
        let Some(build_file) = module_build_file(root, &settings, name) else {
            continue;
        };
        let Ok(build) = std::fs::read_to_string(&build_file) else {
            continue;
        };
        // Shared libraries can apply GradleRIO too.
        if (build.contains("wpi.sim.") || build.contains("wpi.java.configureExecutableTasks"))
            && let Some(target) = simulation_target(build_file, &build, Some(name.to_owned()), year)
        {
            targets.push(target);
        }
    }
    if targets.is_empty() {
        return Err("missing-robot-build".into());
    }
    Ok(targets)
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

const SIMULATOR_PORTS: [u16; 2] = [5810, 3300]; // NetworkTables and simulator controls

/// Check for listeners without opening a WebSocket and taking control of another simulation.
fn check_simulator_ports(ports: &[u16], wait: Duration) -> Result<(), String> {
    let deadline = Instant::now() + wait;
    let hosts = [IpAddr::V4(Ipv4Addr::LOCALHOST), IpAddr::V6(Ipv6Addr::LOCALHOST)];
    for &port in ports {
        while hosts
            .iter()
            .any(|&host| TcpStream::connect_timeout(&(host, port).into(), Duration::from_millis(100)).is_ok())
        {
            if Instant::now() >= deadline {
                return Err(format!("Port {port} is in use. Stop the other app and try again."));
            }
            thread::sleep(Duration::from_millis(50));
        }
    }
    Ok(())
}

/// Sets up the project's `build.gradle` and runs its simulation, telling every window with `simulator-started`, then
/// `simulator-exited` once it stops
#[tauri::command]
pub fn start_simulator<R: Runtime>(
    app: AppHandle<R>,
    path: String,
    module: Option<String>,
    changes: Vec<String>,
    state: State<Simulator>,
) -> Result<(), String> {
    let mut running = state.0.lock().unwrap();
    if running.is_some() {
        return Err("The simulator is already running".into());
    }
    // Studio would otherwise connect to the existing server while Gradle builds the new robot.
    check_simulator_ports(&SIMULATOR_PORTS, Duration::ZERO)?;
    let target = simulator_targets(path.clone())?
        .into_iter()
        .find(|target| target.module == module && target.changes == changes)
        .ok_or("The Gradle project changed. Start the simulator again.")?;
    target.apply_changes()?;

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
        .arg(target.task)
        .current_dir(&path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(jdk) = target.year.and_then(wpilib_jdk) {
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
        restart_window: None,
    });
    drop(running);
    let _ = app.emit("simulator-started", &path);

    thread::spawn(move || {
        let success = child.wait().is_ok_and(|status| status.success());
        let state = app.state::<Simulator>();
        // Gradle's daemon can still be shutting down the robot after the client exits.
        // Start checks again and reports any remaining conflict.
        let restarting = state.0.lock().unwrap().as_ref().unwrap().restart_window.is_some();
        if restarting {
            let _ = check_simulator_ports(&SIMULATOR_PORTS, Duration::from_secs(2));
        }
        let running = state.0.lock().unwrap().take().unwrap();
        let output = output.lock().unwrap().report();
        let _ = app.emit(
            "simulator-exited",
            Exited {
                path,
                stopped: running.stopped,
                restart_window: running.restart_window,
                module,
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
pub fn stop_simulator<R: Runtime>(window: tauri::Window<R>, state: State<Simulator>, restart: bool) {
    if let Some(running) = state.0.lock().unwrap().as_mut() {
        if !running.stopped {
            running.restart_window = restart.then(|| window.label().to_owned());
            running.stopped = true;
            terminate(running.pid);
        } else if !restart {
            running.restart_window = None;
        }
    }
}

/// Stops the simulation when Studio quits
pub fn stop_on_exit<R: Runtime>(app: &AppHandle<R>) {
    let state = app.state::<Simulator>();
    if let Some(running) = state.0.lock().unwrap().as_ref().filter(|running| !running.stopped) {
        terminate(running.pid);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEMPLATE: &str = "plugins {\n    id \"java\"\n    id \"org.wpilib.GradleRIO\" version \"2027.0.0-alpha-8\"\n}\n\nwpi.sim.addGui().defaultEnabled = true\nwpi.sim.addDriverstation()\n\napplication.mainClass = ROBOT_MAIN_CLASS\n";

    #[test]
    fn retries_after_an_external_simulator_exits() {
        let server = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = server.local_addr().unwrap().port();
        assert!(
            check_simulator_ports(&[port], Duration::ZERO)
                .unwrap_err()
                .contains(&port.to_string())
        );
        drop(server);
        assert!(check_simulator_ports(&[port], Duration::ZERO).is_ok());
    }

    #[test]
    fn waits_for_the_previous_robot_to_exit_on_restart() {
        let server = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = server.local_addr().unwrap().port();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(100));
            drop(server);
        });
        assert!(check_simulator_ports(&[port], Duration::from_secs(2)).is_ok());
    }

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
        assert_eq!(simulate_task(TEMPLATE, wpilib_year(TEMPLATE)), "run");
        assert_eq!(simulate_task("", Some(2026)), "simulateJava");
        assert_eq!(simulate_task("id 'cpp'", Some(2026)), "simulateNative");
    }

    #[test]
    fn runs_only_the_selected_robot_with_the_roots_plugin_version() {
        let root = r#"id "edu.wpi.first.GradleRIO" version "2026.2.1" apply false"#;
        assert!(simulation_target("build.gradle".into(), root, None, None).is_none());
        let settings = "include 'shared', ':comp-bot'\ninclude(\"offseason-bot\")\nincludeBuild 'tools'";
        assert_eq!(
            included_modules(settings).collect::<Vec<_>>(),
            ["shared", "comp-bot", "offseason-bot"]
        );
        let robot = "id 'edu.wpi.first.GradleRIO'\nwpi.sim.addGui().defaultEnabled = true";
        let target = simulation_target(
            "comp-bot/build.gradle".into(),
            robot,
            Some("comp-bot".into()),
            wpilib_year(root),
        )
        .unwrap();
        assert_eq!(target.task, ":comp-bot:simulateJava");
        assert_eq!(target.year, Some(2026));
        assert_eq!(target.changes.len(), 2);
    }

    #[test]
    fn sets_up_the_mapped_robot_and_runs_its_logical_task() {
        use std::fs;
        let root = std::env::temp_dir().join(format!("doglog-robots-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        fs::create_dir_all(root.join("robots/competition")).unwrap();
        fs::create_dir(root.join("comp")).unwrap();
        fs::write(
            root.join("build.gradle"),
            "id 'edu.wpi.first.GradleRIO' version '2026.2.1' apply false",
        )
        .unwrap();
        fs::write(
            root.join("settings.gradle"),
            r#"include 'comp', 'shared'
            project(":comp").projectDir = file("robots/competition") // custom folder
            // project(':comp').projectDir = file('comp')
            /*
            include 'comp'
            project(':comp').projectDir = file('comp')
            */"#,
        )
        .unwrap();
        let robot = "id 'edu.wpi.first.GradleRIO'\nwpi.sim.addGui().defaultEnabled = true";
        let mapped = root.join("robots/competition/build.gradle");
        let original = root.join("comp/build.gradle");
        fs::write(&mapped, robot).unwrap();
        fs::write(&original, robot).unwrap();

        let targets = simulator_targets(root.to_str().unwrap().to_owned()).unwrap();
        assert_eq!(targets.len(), 1);
        let target = &targets[0];
        assert_eq!(target.module.as_deref(), Some("comp"));
        assert_eq!(target.task, ":comp:simulateJava");
        assert_eq!(fs::read_to_string(&mapped).unwrap(), robot);
        target.apply_changes().unwrap();
        assert!(fs::read_to_string(mapped).unwrap().contains(WEBSOCKET_ON));
        assert_eq!(fs::read_to_string(original).unwrap(), robot);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn resolves_only_local_literal_project_directories() {
        let root = Path::new("root");
        let resolve = |value: &str| module_build_file(root, &format!("project('bot').projectDir = {value}"), "bot");
        assert_eq!(
            resolve("new File(rootDir, 'robots/bot')").unwrap(),
            root.join("robots/bot/build.gradle")
        );
        assert_eq!(
            module_build_file(root, "", "bot").unwrap(),
            root.join("bot/build.gradle")
        );
        for value in ["file('../outside')", "file('/outside')", "file(variable)", "file('.')"] {
            assert!(resolve(value).is_none());
        }
    }
}
