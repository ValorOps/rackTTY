//! Local shell on a pseudo-terminal (PTY).
//!
//! portable-pty gives one interface over a Unix PTY (macOS/Linux) and ConPTY
//! (Windows). A PTY is a pair: the *slave* end looks like a real terminal to
//! the shell, and we hold the *master* end to read its output and write input.

use std::io::{Read, Write};
use std::sync::Mutex;
use std::thread;

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Manager};

/// The handles for one running shell.
pub struct PtySession {
    /// Master side of the PTY, kept for resizing.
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
pub fn spawn_shell(
    app: AppHandle,
    rows: u16,
    cols: u16,
    on_output: Channel<InvokeResponseBody>,
    on_exit: Channel<Option<u32>>,
) -> anyhow::Result<PtySession> {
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
    // xterm.js renders 24-bit color; tools check this to use it.
    cmd.env("COLORTERM", "truecolor");
    // Don't pass on the identity of whatever terminal launched us (e.g.
    // `npm run tauri dev` from Terminal.app). Otherwise macOS's
    // /etc/zshrc_Apple_Terminal kicks in and prints "Restored session".
    for var in ["TERM_PROGRAM", "TERM_PROGRAM_VERSION", "TERM_SESSION_ID"] {
        cmd.env_remove(var);
    }
    cmd.env("TERM_PROGRAM", "rackTTY");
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

    // The reader is a separate handle onto the same master fd, so the reader
    // thread can own it while the writer stays in managed state.
    let reader = pair.master.try_clone_reader()?;
    let pid = child.process_id().unwrap_or(0);
    spawn_reader(app, pid, reader, on_output, on_exit);

    let writer = pair.master.take_writer()?;
    Ok(PtySession {
        master: pair.master,
        writer,
        child,
    })
}

/// Start a background thread that copies PTY output to the frontend.
///
/// `read` blocks until the shell prints something, so it can't run on a Tauri
/// command thread or the UI thread; a dedicated OS thread is the simple fix.
/// `move` hands ownership of everything it uses to the thread.
///
/// When the shell exits the read hits EOF; the thread then reaps the shell and
/// reports its exit code on `on_exit`.
fn spawn_reader(
    app: AppHandle,
    pid: u32,
    mut reader: Box<dyn Read + Send>,
    on_output: Channel<InvokeResponseBody>,
    on_exit: Channel<Option<u32>>,
) {
    thread::spawn(move || {
        let mut buf = [0u8; 8192];
        loop {
            match reader.read(&mut buf) {
                // 0 bytes or an error means the shell side is gone.
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    // Send raw bytes, not a String: a UTF-8 character can be split
                    // across two reads, and xterm.js reassembles it correctly.
                    // `Raw` arrives in JS as an ArrayBuffer (no JSON encoding).
                    let chunk = InvokeResponseBody::Raw(buf[..n].to_vec());
                    if on_output.send(chunk).is_err() {
                        break; // frontend went away
                    }
                }
            }
        }

        // Reap the shell so it doesn't linger as a zombie. Only if it's still
        // *our* session: a dev reload or window close may already have
        // replaced or shut it down. `app.state()` is how a thread without a
        // command's `State<...>` argument reaches managed state.
        let state = app.state::<PtyState>();
        let mut session = {
            let mut slot = state.0.lock().unwrap_or_else(|e| e.into_inner());
            match slot.as_ref() {
                Some(s) if s.child.process_id() == Some(pid) => slot.take(),
                _ => None,
            }
            // The lock is released here, before the (possibly slow) wait below.
        };
        let code = session
            .as_mut()
            .and_then(|s| s.child.wait().ok())
            .map(|status| status.exit_code());
        let _ = on_exit.send(code);
    });
}

/// Resize the PTY so full-screen programs (vim, htop) redraw at the new size.
/// The kernel sends the shell's foreground job a SIGWINCH for us.
pub fn resize(session: &PtySession, rows: u16, cols: u16) -> anyhow::Result<()> {
    session.master.resize(PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    })
}

/// Stop the shell and wait for it, so no process outlives the window.
pub fn shutdown(state: &PtyState) {
    let session = state.0.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some(mut s) = session {
        // portable-pty sends SIGHUP (what a terminal closing normally does),
        // waits briefly, then SIGKILLs if the shell ignores it.
        let _ = s.child.kill();
        let _ = s.child.wait();
        // Dropping `s` closes the master, which hangs up anything else still
        // attached to the PTY (e.g. a vim the shell started).
    }
}
