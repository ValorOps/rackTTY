// Shared entry point. `main.rs` calls `run()` on desktop; keeping the app in
// a library crate is the Tauri 2 convention so mobile targets can reuse it.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // `generate_context!` reads tauri.conf.json at compile time.
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
