//! Discover simulations owned by the local wpilib-simulator CLI.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{Read, Write},
    net::{Ipv4Addr, TcpStream},
    path::Path,
    time::Duration,
};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    id: String,
    name: String,
    project: String,
    nt_port: u16,
    hal_sim_port: u16,
    #[serde(skip_serializing)]
    control_port: u16,
}

impl Session {
    // Check the owner, not the HALSim socket. Opening that socket would claim the robot's controls.
    fn active(&self) -> bool {
        let timeout = Duration::from_millis(500);
        let Ok(mut socket) = TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, self.control_port).into(), timeout)
        else {
            return false;
        };
        let mut reply = String::new();
        socket.set_read_timeout(Some(timeout)).is_ok()
            && writeln!(socket, "ready {}", self.id).is_ok()
            && socket.take(100).read_to_string(&mut reply).is_ok()
            && reply == format!("{}\n", self.id)
    }
}

fn discover(root: &Path) -> Vec<Session> {
    let mut sessions = Vec::new();
    for project in fs::read_dir(root).into_iter().flatten().flatten() {
        for entry in fs::read_dir(project.path()).into_iter().flatten().flatten() {
            let file = entry.path();
            if !file.extension().is_some_and(|ext| ext == "json") {
                continue;
            }
            if let Some(session) = fs::read(file)
                .ok()
                .and_then(|data| serde_json::from_slice::<Session>(&data).ok())
                && session.active()
            {
                sessions.push(session);
            }
        }
    }
    sessions.sort_by(|a, b| (&a.name, &a.project).cmp(&(&b.name, &b.project)));
    sessions
}

#[tauri::command]
pub async fn simulator_sessions() -> Result<Vec<Session>, String> {
    let home = std::env::home_dir().ok_or("Could not find the home folder.")?;
    tauri::async_runtime::spawn_blocking(move || discover(&home.join(".wpilib-simulator/sessions")))
        .await
        .map_err(|error| error.to_string())
}
