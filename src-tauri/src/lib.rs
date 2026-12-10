mod pty;

use pty::PtyState;
use tauri::State;

/// Start the shell. The frontend calls this once, after it has measured
/// the terminal, so the PTY starts at the right size.
///
/// `State<PtyState>` is Tauri dependency injection: it looks up the value
/// we registered with `.manage()` and passes a reference in.
#[tauri::command]
fn pty_spawn(state: State<PtyState>, rows: u16, cols: u16) -> Result<u32, String> {
    // Hold the lock for the whole check-and-spawn so two calls can't race.
    let mut slot = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(existing) = slot.as_ref() {
        // Already running (e.g. the page reloaded in dev): reuse it.
        return Ok(existing.child.process_id().unwrap_or(0));
    }
    let session = pty::spawn_shell(rows, cols).map_err(|e| e.to_string())?;
    let pid = session.child.process_id().unwrap_or(0);
    *slot = Some(session);
    Ok(pid)
}

// Shared entry point. `main.rs` calls `run()` on desktop; keeping the app in
// a library crate is the Tauri 2 convention so mobile targets can reuse it.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Register app-wide state; any command can ask for it via State<PtyState>.
        .manage(PtyState::default())
        .invoke_handler(tauri::generate_handler![pty_spawn])
        // `generate_context!` reads tauri.conf.json at compile time.
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
