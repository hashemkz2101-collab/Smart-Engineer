// hide the console window in release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// The local server process; it is stopped when the application exits.
struct Backend(Mutex<Option<Child>>);

fn log_path() -> String {
    let base = std::env::var("APPDATA").unwrap_or_default();
    format!("{base}\\Smart Engineer\\logs\\backend.log")
}

fn find_backend(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let root = app.path().resource_dir().map_err(|e| e.to_string())?;
    for dir in [root.join("resources").join("backend"), root.join("backend")] {
        let exe = dir.join("smart-engineer-backend.exe");
        if exe.exists() {
            return Ok(exe);
        }
    }
    Err("smart-engineer-backend.exe was not found in the installation".into())
}

fn start_backend(app: &tauri::AppHandle) -> Result<(Child, u16), String> {
    let exe = find_backend(app)?;
    // the port is chosen here so the page can be told where the server is before it loads
    let port = TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map_err(|e| e.to_string())?
        .port();
    let mut command = Command::new(&exe);
    command
        .arg("--port").arg(port.to_string())
        .arg("--parent-pid").arg(std::process::id().to_string())
        .current_dir(exe.parent().unwrap_or(&PathBuf::from(".")))
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = command.spawn().map_err(|e| format!("start failed: {e}"))?;
    let address: SocketAddr = ([127, 0, 0, 1], port).into();
    let deadline = Instant::now() + Duration::from_secs(60);
    while Instant::now() < deadline {
        if TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok() {
            return Ok((child, port));
        }
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!("the local server stopped at start ({status})"));
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    let _ = child.kill();
    Err("the local server did not start in time".into())
}

fn js_string(text: &str) -> String {
    let escaped: String = text.chars().flat_map(|c| match c {
        '\\' => vec!['\\', '\\'],
        '\'' => vec!['\\', '\''],
        '\n' | '\r' => vec![' '],
        c => vec![c],
    }).collect();
    format!("'{escaped}'")
}

fn main() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let script = match start_backend(app.handle()) {
                Ok((child, port)) => {
                    app.manage(Backend(Mutex::new(Some(child))));
                    format!("window.__SE_API_URL__ = 'http://127.0.0.1:{port}';")
                }
                Err(reason) => {
                    let detail = format!("{reason} - {}", log_path());
                    format!("window.__SE_BACKEND_ERROR__ = {};", js_string(&detail))
                }
            };
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Smart Engineer")
                .inner_size(1280.0, 800.0)
                .initialization_script(&script)
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to start Smart Engineer");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = handle.try_state::<Backend>() {
                if let Ok(mut guard) = state.0.lock() {
                    if let Some(mut child) = guard.take() {
                        let _ = child.kill();
                    }
                }
            }
        }
    });
}
