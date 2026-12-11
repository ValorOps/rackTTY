//! Keep Awake (RKTTY-42): stop the Mac from idle-sleeping while you want it
//! awake, e.g. through a long firmware update or a big rsync.
//!
//! Uses macOS's own `caffeinate`, which holds a power assertion for as long as
//! it runs: `-i` prevents idle sleep (the display can still turn off), and
//! `-w <pid>` ends it when rackTTY exits, even if rackTTY crashes. Closing the
//! lid still sleeps a laptop; that is macOS policy, not something an app
//! should override.

use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

#[derive(Default)]
pub struct KeepAwake(Mutex<Option<Child>>);

/// The command that holds the assertion while it runs.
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
        // A caffeinate that died on its own no longer holds anything.
        if let Some(child) = held.as_mut()
            && child.try_wait().ok().flatten().is_some()
        {
            *held = None;
        }
        match (on, held.is_some()) {
            (true, false) => {
                if !cfg!(target_os = "macos") {
                    anyhow::bail!("Keep Awake needs macOS");
                }
                *held = Some(command(std::process::id()).spawn()?);
            }
            (false, true) => {
                if let Some(mut child) = held.take() {
                    let _ = child.kill();
                    let _ = child.wait();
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

    #[test]
    fn off_when_nothing_is_held_is_fine() {
        KeepAwake::default().set(false).unwrap();
    }
}
