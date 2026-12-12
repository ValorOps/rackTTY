mod hosts;
mod keep_awake;
mod probe;
mod scrollback;
mod pty;
mod shell_integration;
mod ssh_config;
mod tmux;

use keep_awake::KeepAwake;
use pty::PtyState;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager, RunEvent, State, WindowEvent};

/// Start a session: the local shell, or `ssh` to a saved host when `target`
/// is given, and return its id. The frontend calls this after it has measured
/// the terminal, so the PTY starts at the right size. Other sessions keep
/// running (RKTTY-29). `on_output` and `on_exit` are Tauri channels: streaming
/// pipes from Rust to one JS callback, cheaper than global events for
/// high-volume data like terminal output.
///
/// `State<PtyState>` is Tauri dependency injection: it looks up the value
/// we registered with `.manage()` and passes a reference in. `AppHandle` is
/// injected the same way; the reader thread keeps a clone of it.
#[tauri::command]
fn pty_spawn(
    app: AppHandle,
    state: State<PtyState>,
    target: Option<pty::SshTarget>,
    cwd: Option<String>,
    persist: Option<String>,
    restore: Option<String>,
    rows: u16,
    cols: u16,
    on_output: Channel<InvokeResponseBody>,
    on_exit: Channel<Option<u32>>,
) -> Result<pty::Spawned, String> {
    let id = state.new_id();
    // Hold the lock while spawning (a few milliseconds). If the shell exited
    // straight away, its reader thread would otherwise look for the entry
    // before we insert it, and the dead session would never be reaped.
    let mut map = state.sessions.lock().map_err(|e| e.to_string())?;
    let (session, reattached) = pty::spawn_session(
        app,
        id,
        target.as_ref(),
        cwd.as_deref(),
        persist.as_deref(),
        restore.as_deref(),
        rows,
        cols,
        on_output,
        on_exit,
    )
    .map_err(|e| e.to_string())?;
    let kept = matches!(session.backend, pty::Backend::Tmux(_));
    map.insert(id, session);
    Ok(pty::Spawned { id, reattached, kept })
}

/// Save a workspace's recent scrollback, to show again after a restart.
#[tauri::command]
async fn scrollback_save(app: AppHandle, key: String, data: String) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    scrollback::save(&base, &key, &data).map_err(|e| e.to_string())
}

/// Forget a workspace's saved scrollback (its session was ended).
#[tauri::command]
async fn scrollback_forget(app: AppHandle, key: String) {
    if let Ok(base) = app.path().app_data_dir() {
        scrollback::forget(&base, &key);
    }
}

/// Whether sessions can be kept running after quitting (tmux installed), and
/// how many are running now, for Settings > Workspaces.
#[tauri::command]
async fn kept_sessions_status() -> tmux::Status {
    tmux::status()
}

/// End every kept session that isn't open in this window (Settings >
/// Workspaces). Open ones end too: their panes show the session closed.
#[tauri::command]
async fn kept_sessions_end_all() {
    if let Some(path) = tmux::find() {
        tmux::kill_all(&path);
    }
}

/// Keystrokes from xterm.js (`term.onData`) are queued for the session's
/// writer thread, so this returns immediately even if the shell isn't reading.
#[tauri::command]
fn pty_write(state: State<PtyState>, id: pty::SessionId, data: String) -> Result<(), String> {
    let map = state.sessions.lock().map_err(|e| e.to_string())?;
    let session = map.get(&id).ok_or("session not running")?;
    session
        .input
        .send(data.into_bytes())
        .map_err(|_| "shell input closed".to_string())
}

/// Called whenever a session's xterm.js refits to a new size.
#[tauri::command]
fn pty_resize(
    state: State<PtyState>,
    id: pty::SessionId,
    rows: u16,
    cols: u16,
) -> Result<(), String> {
    let map = state.sessions.lock().map_err(|e| e.to_string())?;
    match map.get(&id) {
        Some(session) => pty::resize(session, rows, cols).map_err(|e| e.to_string()),
        None => Ok(()), // shell already exited; nothing to resize
    }
}

/// A session's input mode (line, password prompt or raw), polled by the
/// heartbeat. `None` when the session isn't running or it can't be read.
#[tauri::command]
fn pty_input_mode(state: State<PtyState>, id: pty::SessionId) -> Option<pty::InputMode> {
    let map = state.sessions.lock().ok()?;
    pty::input_mode(map.get(&id)?)
}

/// Close one session. Its `on_exit` channel still fires.
#[tauri::command]
fn pty_kill(state: State<PtyState>, id: pty::SessionId) {
    pty::kill(&state, id);
}

/// Close every session. The frontend calls this when it starts, so a page
/// reload in dev doesn't leave the previous page's shells running unseen.
#[tauri::command]
fn pty_kill_all(state: State<PtyState>) {
    pty::shutdown(&state);
}

/// Saved hosts for the sidebar (see hosts.rs).
#[tauri::command]
fn hosts_list(app: AppHandle) -> Result<Vec<hosts::Host>, String> {
    hosts::load(&app).map_err(|e| e.to_string())
}

#[tauri::command]
fn hosts_save(app: AppHandle, hosts: Vec<hosts::Host>) -> Result<(), String> {
    hosts::save(&app, hosts).map_err(|e| e.to_string())
}

/// TCP probe for a sidebar badge. `async` + `spawn_blocking` keeps the
/// (possibly 2 s) blocking connect off the main thread, and lets the frontend
/// probe many hosts at once.
#[tauri::command]
async fn host_probe(host: String, port: u16) -> Result<probe::ProbeResult, String> {
    tauri::async_runtime::spawn_blocking(move || probe::probe(&host, port))
        .await
        .map_err(|e| e.to_string())
}

/// Aliases from ~/.ssh/config for the import dialog (RKTTY-44).
#[tauri::command]
async fn ssh_config_hosts() -> Result<Vec<ssh_config::SshConfigHost>, String> {
    tauri::async_runtime::spawn_blocking(ssh_config::load)
        .await
        .map_err(|e| e.to_string())
}

/// Hold or release the Keep Awake power assertion (RKTTY-42). The frontend
/// decides when (always, or while commands run).
#[tauri::command]
fn keep_awake(state: State<KeepAwake>, on: bool) -> Result<(), String> {
    state.set(on).map_err(|e| e.to_string())
}

/// The local shell's name ("zsh"), shown in a pane's title while it idles.
#[tauri::command]
fn shell_name() -> String {
    pty::shell_name(&pty::user_shell())
}

/// A folder from a pane (its shell's OSC 7 path): must be an absolute path
/// to a folder that exists, so nothing else gets opened.
fn checked_folder(path: &str) -> Result<std::path::PathBuf, String> {
    let p = std::path::PathBuf::from(path);
    if !p.is_absolute() {
        return Err(format!("not an absolute path: {path}"));
    }
    if !p.is_dir() {
        return Err(format!("no such folder: {path}"));
    }
    Ok(p)
}

/// Open a pane's folder in Finder.
#[tauri::command]
fn reveal_folder(path: String) -> Result<(), String> {
    let p = checked_folder(&path)?;
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(not(target_os = "macos"))]
    let opener = "xdg-open";
    std::process::Command::new(opener)
        .arg(p)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Show Finder's Get Info window for a pane's folder. The path goes to the
/// script as an argument, never into the script text.
#[tauri::command]
fn folder_info(path: String) -> Result<(), String> {
    let p = checked_folder(&path)?;
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("osascript")
            .args([
                "-e",
                "on run argv",
                "-e",
                "tell application \"Finder\"",
                "-e",
                "open information window of (POSIX file (item 1 of argv) as alias)",
                "-e",
                "activate",
                "-e",
                "end tell",
                "-e",
                "end run",
            ])
            .arg(p)
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = p;
        Err("Get Info is only available on macOS so far.".into())
    }
}

/// The Settings window (gear or Cmd+,): its own window, so it can sit beside
/// the main one while themes change live. Opens it, or brings it to the front.
/// Async so the window is built off the main thread's command handler.
#[tauri::command]
async fn open_settings(app: AppHandle, section: Option<String>) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.unminimize();
        w.show().map_err(|e| e.to_string())?;
        return w.set_focus().map_err(|e| e.to_string());
    }
    let page = match section_anchor(section.as_deref()) {
        Some(s) => format!("settings.html#{s}"),
        None => "settings.html".to_string(),
    };
    let builder = tauri::WebviewWindowBuilder::new(&app, "settings", tauri::WebviewUrl::App(page.into()))
        .title("Settings")
        .inner_size(780.0, 560.0)
        .min_inner_size(620.0, 420.0);
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);
    builder.build().map(|_| ()).map_err(|e| e.to_string())
}

/// A settings section name is a short lowercase word; anything else is dropped.
fn section_anchor(section: Option<&str>) -> Option<&str> {
    section.filter(|s| !s.is_empty() && s.len() <= 32 && s.bytes().all(|b| b.is_ascii_lowercase()))
}

/// Settings > About > Report an Issue: open the issue page in the browser.
/// The URL is fixed here, so the frontend can't open anything else.
#[tauri::command]
fn open_issue_page() -> Result<(), String> {
    const URL: &str = "https://github.com/ValorOps/rackTTY/issues/new";
    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(not(target_os = "macos"))]
    let opener = "xdg-open";
    std::process::Command::new(opener)
        .arg(URL)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

// Shared entry point. `main.rs` calls `run()` on desktop; keeping the app in
// a library crate is the Tauri 2 convention so mobile targets can reuse it.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // macOS notifications for sessions that need you (RKTTY-33).
        .plugin(tauri_plugin_notification::init())
        // Register app-wide state; any command can ask for it via State<PtyState>.
        .manage(PtyState::default())
        .manage(KeepAwake::default())
        .invoke_handler(tauri::generate_handler![
            pty_spawn,
            pty_write,
            pty_resize,
            pty_input_mode,
            pty_kill,
            pty_kill_all,
            kept_sessions_status,
            kept_sessions_end_all,
            scrollback_save,
            scrollback_forget,
            hosts_list,
            hosts_save,
            host_probe,
            ssh_config_hosts,
            keep_awake,
            shell_name,
            open_issue_page,
            open_settings,
            reveal_folder,
            folder_info
        ])
        // `generate_context!` reads tauri.conf.json at compile time.
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        // `run` takes a callback for app lifecycle events. Kill the shells when
        // the window is destroyed and again (a no-op by then) on app exit, so
        // closing the window or quitting with Cmd+Q both clean up.
        .run(|app, event| match event {
            // Closing the main window closes Settings too, so the app quits.
            RunEvent::WindowEvent {
                label,
                event: WindowEvent::Destroyed,
                ..
            } if label == "main" => {
                if let Some(w) = app.get_webview_window("settings") {
                    let _ = w.close();
                }
                pty::shutdown(&app.state::<PtyState>());
                let _ = app.state::<KeepAwake>().set(false);
            }
            RunEvent::Exit => {
                pty::shutdown(&app.state::<PtyState>());
                // Release Keep Awake; caffeinate's -w would too, a moment later.
                let _ = app.state::<KeepAwake>().set(false);
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::{checked_folder, section_anchor};

    #[test]
    fn settings_sections_are_plain_words() {
        assert_eq!(section_anchor(Some("hosts")), Some("hosts"));
        assert_eq!(section_anchor(Some("")), None);
        assert_eq!(section_anchor(Some("../x")), None);
        assert_eq!(section_anchor(None), None);
    }

    #[test]
    fn folders_must_be_absolute_and_exist() {
        assert!(checked_folder("/").is_ok());
        assert!(checked_folder("relative/path").is_err());
        assert!(checked_folder("/no/such/folder/racktty-test").is_err());
        // A file is not a folder.
        let file = std::env::temp_dir().join("racktty-checked-folder-test");
        std::fs::write(&file, b"x").unwrap();
        assert!(checked_folder(file.to_str().unwrap()).is_err());
        let _ = std::fs::remove_file(file);
    }
}
