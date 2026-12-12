//! Scrollback that comes back after a restart (RKTTY-11).
//!
//! No process survives a reboot, so each workspace's recent scrollback is
//! saved to a file in the app data folder while Vormux runs. The next time
//! that workspace starts with a fresh shell, the saved text is shown first,
//! with a line marking where Vormux was closed. A session picked up from
//! tmux doesn't need it: tmux still has the real thing.

use std::fs;
use std::path::{Path, PathBuf};

/// Larger saves are cut from the front (a few thousand lines is plenty).
const MAX_BYTES: usize = 2 * 1024 * 1024;

/// Shown under restored scrollback.
const MARK: &str = "\x1b[0m\r\n\x1b[2m── restored: Vormux was closed here ──\x1b[0m\r\n";

fn file(base: &Path, key: &str) -> PathBuf {
    // The same safe name as the tmux session, so a key can't leave the folder.
    base.join("scrollback").join(format!("{}.ansi", crate::tmux::session_name(key)))
}

/// Save a workspace's scrollback (terminal text with its colors).
pub fn save(base: &Path, key: &str, data: &str) -> std::io::Result<()> {
    let path = file(base, key);
    fs::create_dir_all(path.parent().unwrap_or(base))?;
    let mut bytes = data.as_bytes();
    if bytes.len() > MAX_BYTES {
        // Keep the end, starting at a line break.
        let from = bytes.len() - MAX_BYTES;
        let cut = bytes[from..].iter().position(|&b| b == b'\n').map_or(from, |i| from + i + 1);
        bytes = &bytes[cut..];
    }
    // Write beside it and rename, so a crash never leaves half a file.
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // Terminal output can hold anything: readable by the user only.
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    }
    fs::rename(tmp, path)
}

/// The saved scrollback with the "closed here" line, if there is any.
pub fn load(base: &Path, key: &str) -> Option<Vec<u8>> {
    let mut bytes = fs::read(file(base, key)).ok()?;
    if bytes.iter().all(u8::is_ascii_whitespace) {
        return None;
    }
    bytes.extend_from_slice(MARK.as_bytes());
    Some(bytes)
}

/// Forget a workspace's scrollback (its session was ended or removed).
pub fn forget(base: &Path, key: &str) {
    let _ = fs::remove_file(file(base, key));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_loads_and_forgets() {
        let base = std::env::temp_dir().join(format!("racktty-scrollback-test-{}", std::process::id()));
        assert!(load(&base, "local").is_none());
        save(&base, "local", "$ make\r\ndone\r\n$ ").unwrap();
        let text = String::from_utf8(load(&base, "local").unwrap()).unwrap();
        assert!(text.starts_with("$ make\r\ndone\r\n$ "), "{text:?}");
        assert!(text.contains("Vormux was closed here"), "{text:?}");
        // A key can't escape the folder.
        save(&base, "../../evil", "x").unwrap();
        assert!(base.join("scrollback").join("rk-______evil.ansi").is_file());
        // Empty saves restore nothing.
        save(&base, "blank", " \r\n").unwrap();
        assert!(load(&base, "blank").is_none());
        forget(&base, "local");
        assert!(load(&base, "local").is_none());
        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn long_saves_keep_the_end() {
        let base = std::env::temp_dir().join(format!("racktty-scrollback-long-{}", std::process::id()));
        let line = "0123456789abcdef0123456789abcdef\n";
        let data = line.repeat(MAX_BYTES / line.len() + 1000) + "last line";
        save(&base, "big", &data).unwrap();
        let bytes = fs::read(file(&base, "big")).unwrap();
        assert!(bytes.len() <= MAX_BYTES);
        assert!(bytes.starts_with(b"0123456789abcdef"));
        assert!(bytes.ends_with(b"last line"));
        fs::remove_dir_all(&base).ok();
    }
}
