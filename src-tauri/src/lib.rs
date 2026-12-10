mod pty;

use std::io::Write;

use pty::PtyState;
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::State;

/// Start the shell. The frontend calls this once, after it has measured
/// the terminal, so the PTY starts at the right size. `on_output` is a Tauri
/// channel: a streaming pipe from Rust to one JS callback, cheaper than
/// global events for high-volume data like terminal output.
///
/// `State<PtyState>` is Tauri dependency injection: it looks up the value
/// we registered with `.manage()` and passes a reference in.
#[tauri::command]
fn pty_spawn(
    state: State<PtyState>,
    rows: u16,
    cols: u16,
    on_output: Channel<InvokeResponseBody>,
) -> Result<u32, String> {
    // Hold the lock for the whole check-and-spawn so two calls can't race.
    let mut slot = state.0.lock().map_err(|e| e.to_string())?;
    // A page reload in dev calls this again with a fresh channel. Drop the old
    // session first: closing its master hangs up the old shell.
    if let Some(mut old) = slot.take() {
        let _ = old.child.kill();
    }
    let session = pty::spawn_shell(rows, cols, on_output).map_err(|e| e.to_string())?;
    let pid = session.child.process_id().unwrap_or(0);
    *slot = Some(session);
    Ok(pid)
}

/// Keystrokes from xterm.js (`term.onData`) go straight to the shell.
#[tauri::command]
fn pty_write(state: State<PtyState>, data: String) -> Result<(), String> {
    let mut slot = state.0.lock().map_err(|e| e.to_string())?;
    let session = slot.as_mut().ok_or("no shell running")?;
    session
        .writer
        .write_all(data.as_bytes())
        .and_then(|_| session.writer.flush())
        .map_err(|e| e.to_string())
}

// Shared entry point. `main.rs` calls `run()` on desktop; keeping the app in
// a library crate is the Tauri 2 convention so mobile targets can reuse it.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Register app-wide state; any command can ask for it via State<PtyState>.
        .manage(PtyState::default())
        .invoke_handler(tauri::generate_handler![pty_spawn, pty_write])
        // `generate_context!` reads tauri.conf.json at compile time.
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
