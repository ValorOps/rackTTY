//! Local shell on a pseudo-terminal (PTY).
//!
//! portable-pty gives one interface over a Unix PTY (macOS/Linux) and ConPTY
//! (Windows). A PTY is a pair: the *slave* end looks like a real terminal to
//! the shell, and we hold the *master* end to read its output and write input.

use std::io::Write;
use std::sync::Mutex;

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};

/// The handles for one running shell.
// `master` and `writer` get used in RKTTY-5/6; silence the unused warning until then.
#[allow(dead_code)]
pub struct PtySession {
    /// Master side of the PTY. Kept for resizing (RKTTY-6) and for cloning a
    /// reader (RKTTY-5).
    pub master: Box<dyn MasterPty + Send>,
    /// Write end: bytes written here arrive at the shell as keystrokes.
    pub writer: Box<dyn Write + Send>,
    /// The shell process, so we can wait on it or kill it later.
    pub child: Box<dyn Child + Send>,
}

/// App-wide PTY state, registered with `app.manage(...)`.
///
/// Tauri hands managed state to commands as a shared reference (`&PtyState`),
/// and commands can run on several threads at once. A `Mutex` gives us safe
/// mutable access from any of them: `lock()` waits until no one else holds it.
/// `Option` because there is no shell until the frontend asks for one.
#[derive(Default)]
pub struct PtyState(pub Mutex<Option<PtySession>>);

/// The user's shell: `$SHELL`, falling back to zsh (the macOS default).
fn user_shell() -> String {
    std::env::var("SHELL")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/bin/zsh".to_string())
}

/// Open a PTY at the given size and start the user's login shell on it.
pub fn spawn_shell(rows: u16, cols: u16) -> anyhow::Result<PtySession> {
    let pair = native_pty_system().openpty(PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    })?;

    let mut cmd = CommandBuilder::new(user_shell());
    // `-l` = login shell, so ~/.zprofile etc. run like in Terminal.app.
    cmd.arg("-l");
    cmd.env("TERM", "xterm-256color");
    // Apps launched from Finder/Dock may have no LANG; without it zsh treats
    // input as ASCII and mangles UTF-8 (accents, box-drawing, emoji).
    if std::env::var_os("LANG").is_none() {
        cmd.env("LANG", "en_US.UTF-8");
    }
    if let Some(home) = std::env::var_os("HOME") {
        cmd.cwd(home);
    }

    let child = pair.slave.spawn_command(cmd)?;
    // Drop our copy of the slave end now that the shell owns it. Otherwise the
    // master never sees EOF when the shell exits (needed in RKTTY-6).
    drop(pair.slave);

    let writer = pair.master.take_writer()?;
    Ok(PtySession {
        master: pair.master,
        writer,
        child,
    })
}
