// hide the console window in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::{Child, Command};
use std::sync::Mutex;

use tauri::{Manager, RunEvent};

/// The local backend (SQLite database, one local user) that runs next to the window.
struct Backend(Mutex<Option<Child>>);

fn start_backend(app: &tauri::AppHandle) -> Result<Child, String> {
    let exe = app
        .path()
        .resource_dir()
        .map_err(|e| e.to_string())?
        .join("se-backend")
        .join("se-backend.exe");
    // %APPDATA%\com.smartengineer.desktop: the database and the log live here
    let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let mut command = Command::new(&exe);
    command
        .arg("--data-dir")
        .arg(&data)
        .arg("--parent-pid")
        .arg(std::process::id().to_string());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    command
        .spawn()
        .map_err(|e| format!("cannot start {}: {e}", exe.display()))
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            match start_backend(app.handle()) {
                Ok(child) => {
                    app.manage(Backend(Mutex::new(Some(child))));
                }
                // development: run the backend by hand (python -m app.local_server)
                Err(error) => eprintln!("{error}"),
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to start Smart Engineer")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(backend) = app.try_state::<Backend>() {
                    if let Some(mut child) = backend.0.lock().unwrap().take() {
                        let _ = child.kill();
                    }
                }
            }
        });
}
