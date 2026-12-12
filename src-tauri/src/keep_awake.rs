//! Keep Awake (RKTTY-42): stop the computer from idle-sleeping while you want
//! it awake, e.g. through a long firmware update or a big rsync.
//!
//! macOS: the system's own `caffeinate`, which holds a power assertion for as
//! long as it runs: `-i` prevents idle sleep (the display can still turn off),
//! and `-w <pid>` ends it when Vormux exits, even if Vormux crashes.
//!
//! Windows (RKTTY-10): `SetThreadExecutionState(ES_SYSTEM_REQUIRED)` on a
//! thread of our own that waits until it's released. The request belongs to
//! that thread and ends with it, or with the process.
//!
//! Closing a laptop's lid still sleeps it; that is the system's policy, not
//! something an app should override.

use std::process::{Command, Stdio};
use std::sync::Mutex;

#[derive(Default)]
pub struct KeepAwake(Mutex<Option<Hold>>);

/// What keeps the computer awake while it exists.
enum Hold {
    /// A running `caffeinate` (macOS).
    #[allow(dead_code)]
    Caffeinate(std::process::Child),
    /// A thread holding the execution state; dropping the sender releases it.
    #[allow(dead_code)]
    Thread(std::sync::mpsc::Sender<()>, std::thread::JoinHandle<()>),
}

impl Hold {
    fn start() -> anyhow::Result<Hold> {
        #[cfg(target_os = "macos")]
        {
            Ok(Hold::Caffeinate(command(std::process::id()).spawn()?))
        }
        #[cfg(windows)]
        {
            use windows_sys::Win32::System::Power::{
                ES_CONTINUOUS, ES_SYSTEM_REQUIRED, SetThreadExecutionState,
            };
            let (tx, rx) = std::sync::mpsc::channel::<()>();
            let (ok_tx, ok_rx) = std::sync::mpsc::channel::<bool>();
            let thread = std::thread::spawn(move || {
                // SAFETY: plain flag calls on this thread's own state.
                let held = unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) } != 0;
                let _ = ok_tx.send(held);
                // Wait until the sender is dropped (released, or app exiting).
                let _ = rx.recv();
                unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
            });
            if ok_rx.recv().unwrap_or(false) {
                Ok(Hold::Thread(tx, thread))
            } else {
                drop(tx);
                let _ = thread.join();
                anyhow::bail!("Windows didn't accept the request to stay awake")
            }
        }
        #[cfg(not(any(target_os = "macos", windows)))]
        {
            anyhow::bail!("Keep Awake needs macOS or Windows")
        }
    }

    /// Still holding? A caffeinate that died on its own no longer does.
    fn alive(&mut self) -> bool {
        match self {
            Hold::Caffeinate(child) => child.try_wait().ok().flatten().is_none(),
            Hold::Thread(_, thread) => !thread.is_finished(),
        }
    }

    fn release(self) {
        match self {
            Hold::Caffeinate(mut child) => {
                let _ = child.kill();
                let _ = child.wait();
            }
            Hold::Thread(tx, thread) => {
                drop(tx);
                let _ = thread.join();
            }
        }
    }
}

/// The command that holds the assertion while it runs (macOS).
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn command(pid: u32) -> Command {
    let mut cmd = Command::new("caffeinate");
    cmd.args(["-i", "-w", &pid.to_string()]);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    cmd
}

impl KeepAwake {
    /// Hold (`true`) or release (`false`) the assertion. Idempotent.
    pub fn set(&self, on: bool) -> anyhow::Result<()> {
        let mut held = self.0.lock().map_err(|e| anyhow::anyhow!("{e}"))?;
        if held.as_mut().is_some_and(|h| !h.alive()) {
            *held = None;
        }
        match (on, held.is_some()) {
            (true, false) => *held = Some(Hold::start()?),
            (false, true) => {
                if let Some(h) = held.take() {
                    h.release();
                }
            }
            _ => {}
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caffeinate_is_tied_to_our_process() {
        let cmd = command(4242);
        let args: Vec<_> = cmd
            .get_args()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(cmd.get_program(), "caffeinate");
        assert_eq!(args, ["-i", "-w", "4242"]);
    }

    #[cfg(any(target_os = "macos", windows))]
    #[test]
    fn hold_and_release() {
        let k = KeepAwake::default();
        k.set(true).unwrap();
        k.set(true).unwrap();
        k.set(false).unwrap();
    }

    #[test]
    fn off_when_nothing_is_held_is_fine() {
        KeepAwake::default().set(false).unwrap();
    }
}
