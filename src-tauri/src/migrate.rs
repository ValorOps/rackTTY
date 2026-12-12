//! One-time move of saved data from the app's old identifier
//! (`com.valorops.racktty`) to the current one (`com.valorops.vormux`).
//!
//! The identifier names the folders that hold saved hosts and scrollback, and
//! the folder where the webview keeps settings, layout, workspaces, notes and
//! the rack layout. On the first launch under the new identifier those
//! folders are copied across, before any window exists, so the app opens
//! with everything in place. The old folders are left untouched, so going
//! back to an older build still finds its data.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const OLD_ID: &str = "com.valorops.racktty";
const NEW_ID: &str = "com.valorops.vormux";

/// The (old, new) folder pairs for `os` ("macos", "windows", anything else is
/// treated as Linux), with `env` looking up environment variables.
fn pairs(os: &str, env: impl Fn(&str) -> Option<PathBuf>) -> Vec<(PathBuf, PathBuf)> {
    let mut bases = Vec::new();
    match os {
        "macos" => {
            if let Some(home) = env("HOME") {
                // Hosts and scrollback; then the webview's own storage.
                bases.push(home.join("Library/Application Support"));
                bases.push(home.join("Library/WebKit"));
            }
        }
        "windows" => {
            // Roaming holds hosts and scrollback; Local holds the webview's storage.
            bases.extend(env("APPDATA"));
            bases.extend(env("LOCALAPPDATA"));
        }
        _ => {
            let data = env("XDG_DATA_HOME").or_else(|| env("HOME").map(|h| h.join(".local/share")));
            bases.extend(data);
        }
    }
    bases.dedup();
    bases.into_iter().map(|b| (b.join(OLD_ID), b.join(NEW_ID))).collect()
}

fn copy_tree(from: &Path, to: &Path) -> io::Result<()> {
    fs::create_dir_all(to)?;
    // Keep a private folder private (the scrollback folder is owner-only).
    fs::set_permissions(to, fs::metadata(from)?.permissions())?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            copy_tree(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), &target)?;
        }
        // Links and sockets are skipped: nothing we save is one.
    }
    Ok(())
}

/// Copy `old` to `new` when `old` exists and `new` doesn't. The copy is made
/// next to `new` and renamed into place, so a copy that was cut short is
/// never mistaken for a finished one. Returns whether a copy was made.
fn migrate_dir(old: &Path, new: &Path) -> io::Result<bool> {
    if !old.is_dir() || new.exists() {
        return Ok(false);
    }
    let mut name = new.file_name().unwrap_or_default().to_os_string();
    name.push(".migrating");
    let tmp = new.with_file_name(name);
    if tmp.exists() {
        fs::remove_dir_all(&tmp)?;
    }
    if let Err(err) = copy_tree(old, &tmp).and_then(|()| fs::rename(&tmp, new)) {
        let _ = fs::remove_dir_all(&tmp);
        return Err(err);
    }
    Ok(true)
}

/// Run before the app is built. Failures are reported and otherwise ignored:
/// the app then starts empty, with the old data still where it was.
pub fn run() {
    let env = |name: &str| std::env::var_os(name).filter(|v| !v.is_empty()).map(PathBuf::from);
    for (old, new) in pairs(std::env::consts::OS, env) {
        if let Err(err) = migrate_dir(&old, &new) {
            eprintln!("could not carry over {}: {err}", old.display());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vormux-migrate-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write(path: &Path, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    #[test]
    fn folders_per_platform() {
        let env = |name: &str| Some(PathBuf::from(format!("/{name}")));
        assert_eq!(
            pairs("macos", env),
            vec![
                ("/HOME/Library/Application Support/com.valorops.racktty".into(), "/HOME/Library/Application Support/com.valorops.vormux".into()),
                ("/HOME/Library/WebKit/com.valorops.racktty".into(), "/HOME/Library/WebKit/com.valorops.vormux".into()),
            ]
        );
        assert_eq!(
            pairs("windows", env),
            vec![
                ("/APPDATA/com.valorops.racktty".into(), "/APPDATA/com.valorops.vormux".into()),
                ("/LOCALAPPDATA/com.valorops.racktty".into(), "/LOCALAPPDATA/com.valorops.vormux".into()),
            ]
        );
        assert_eq!(
            pairs("linux", |name| (name == "HOME").then(|| PathBuf::from("/home/alex"))),
            vec![("/home/alex/.local/share/com.valorops.racktty".into(), "/home/alex/.local/share/com.valorops.vormux".into())]
        );
        assert!(pairs("windows", |_| None).is_empty());
    }

    /// A Mac with saved hosts, scrollback and web storage keeps all of it.
    #[test]
    fn mac_data_carries_over() {
        let home = scratch("mac");
        let support = home.join("Library/Application Support").join(OLD_ID);
        let webkit = home.join("Library/WebKit").join(OLD_ID);
        write(&support.join("hosts.json"), r#"[{"name":"web-01"}]"#);
        write(&support.join("scrollback/rk-a.ansi"), "old output");
        write(&webkit.join("WebsiteData/Default/salt"), "salt");
        write(&webkit.join("WebsiteData/Default/a/b/LocalStorage/localstorage.sqlite3"), "db");

        for (old, new) in pairs("macos", |_| Some(home.clone())) {
            assert!(migrate_dir(&old, &new).unwrap());
        }
        let support = home.join("Library/Application Support").join(NEW_ID);
        let webkit = home.join("Library/WebKit").join(NEW_ID);
        assert_eq!(fs::read_to_string(support.join("hosts.json")).unwrap(), r#"[{"name":"web-01"}]"#);
        assert_eq!(fs::read_to_string(support.join("scrollback/rk-a.ansi")).unwrap(), "old output");
        assert_eq!(fs::read_to_string(webkit.join("WebsiteData/Default/salt")).unwrap(), "salt");
        assert_eq!(fs::read_to_string(webkit.join("WebsiteData/Default/a/b/LocalStorage/localstorage.sqlite3")).unwrap(), "db");
        // The old folders are still there.
        assert!(home.join("Library/Application Support").join(OLD_ID).join("hosts.json").exists());
        fs::remove_dir_all(home).unwrap();
    }

    /// The Windows layout: hosts under Roaming, web storage under Local.
    #[test]
    fn windows_data_carries_over() {
        let base = scratch("win");
        let env = |name: &str| Some(base.join(name));
        write(&base.join("APPDATA").join(OLD_ID).join("hosts.json"), "[]");
        write(&base.join("LOCALAPPDATA").join(OLD_ID).join("EBWebView/Default/Local Storage/leveldb/000003.log"), "log");

        for (old, new) in pairs("windows", env) {
            assert!(migrate_dir(&old, &new).unwrap());
        }
        assert!(base.join("APPDATA").join(NEW_ID).join("hosts.json").exists());
        let log = base.join("LOCALAPPDATA").join(NEW_ID).join("EBWebView/Default/Local Storage/leveldb/000003.log");
        assert_eq!(fs::read_to_string(log).unwrap(), "log");
        fs::remove_dir_all(base).unwrap();
    }

    /// Data already saved under the new identifier is never overwritten, and
    /// a fresh install with nothing to carry over does nothing.
    #[test]
    fn existing_new_data_is_left_alone() {
        let base = scratch("keep");
        let (old, new) = (base.join(OLD_ID), base.join(NEW_ID));
        assert!(!migrate_dir(&old, &new).unwrap());
        assert!(!new.exists());

        write(&old.join("hosts.json"), "old");
        write(&new.join("hosts.json"), "new");
        assert!(!migrate_dir(&old, &new).unwrap());
        assert_eq!(fs::read_to_string(new.join("hosts.json")).unwrap(), "new");
        fs::remove_dir_all(base).unwrap();
    }

    /// A copy that was cut short last time is thrown away and redone.
    #[test]
    fn half_finished_copy_is_redone() {
        let base = scratch("half");
        let (old, new) = (base.join(OLD_ID), base.join(NEW_ID));
        write(&old.join("hosts.json"), "old");
        write(&base.join(format!("{NEW_ID}.migrating")).join("junk"), "partial");
        assert!(migrate_dir(&old, &new).unwrap());
        assert!(!new.join("junk").exists());
        assert!(!base.join(format!("{NEW_ID}.migrating")).exists());
        assert_eq!(fs::read_to_string(new.join("hosts.json")).unwrap(), "old");
        fs::remove_dir_all(base).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn private_files_stay_private() {
        use std::os::unix::fs::PermissionsExt;
        let base = scratch("mode");
        let (old, new) = (base.join(OLD_ID), base.join(NEW_ID));
        write(&old.join("scrollback/rk-a.ansi"), "x");
        fs::set_permissions(old.join("scrollback"), fs::Permissions::from_mode(0o700)).unwrap();
        fs::set_permissions(old.join("scrollback/rk-a.ansi"), fs::Permissions::from_mode(0o600)).unwrap();
        assert!(migrate_dir(&old, &new).unwrap());
        assert_eq!(fs::metadata(new.join("scrollback")).unwrap().permissions().mode() & 0o777, 0o700);
        assert_eq!(fs::metadata(new.join("scrollback/rk-a.ansi")).unwrap().permissions().mode() & 0o777, 0o600);
        fs::remove_dir_all(base).unwrap();
    }
}
