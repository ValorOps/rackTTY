//! Shell integration: make the local shell report when commands start and
//! finish (OSC 133 markers), without editing the user's dotfiles.
//!
//! Only zsh for now. zsh reads `$ZDOTDIR/.zshenv` first, so we point
//! `ZDOTDIR` at a folder holding our own `.zshenv` (see
//! `shell-integration/zsh/.zshenv`). That file restores the user's real
//! `ZDOTDIR`, sources their `.zshenv`, and installs the hooks; every later
//! startup file comes from the user's own folder.

use std::fs;
use std::path::{Path, PathBuf};

use portable_pty::CommandBuilder;

/// The shim, compiled into the binary so a release build needs no extra files.
const ZSHENV: &str = include_str!("../shell-integration/zsh/.zshenv");

/// Set `RACKTTY_SHELL_INTEGRATION=0` in the environment rackTTY is started
/// from to get a plain shell.
const OPT_OUT_VAR: &str = "RACKTTY_SHELL_INTEGRATION";

/// True when `shell` (a path like `/bin/zsh`) is zsh.
pub fn is_zsh(shell: &str) -> bool {
    Path::new(shell).file_name().is_some_and(|n| n == "zsh")
}

fn opted_out() -> bool {
    std::env::var(OPT_OUT_VAR).is_ok_and(|v| v == "0")
}

/// Write the zsh shim under `base` (the app data folder) and return the folder
/// to use as `ZDOTDIR`. Rewritten on every spawn so an app update takes effect.
fn write_zsh_shim(base: &Path) -> std::io::Result<PathBuf> {
    let dir = base.join("shell-integration").join("zsh");
    fs::create_dir_all(&dir)?;
    let file = dir.join(".zshenv");
    // Skip the write when nothing changed (the common case).
    if fs::read_to_string(&file).ok().as_deref() != Some(ZSHENV) {
        fs::write(&file, ZSHENV)?;
    }
    Ok(dir)
}

/// Set up `cmd` (the user's login shell) to load the integration. Returns
/// whether it did; on any problem the shell simply starts without it.
pub fn apply(cmd: &mut CommandBuilder, shell: &str, data_dir: Option<&Path>) -> bool {
    if !is_zsh(shell) || opted_out() {
        return false;
    }
    let Some(base) = data_dir else { return false };
    let dir = match write_zsh_shim(base) {
        Ok(dir) => dir,
        Err(err) => {
            eprintln!("shell integration disabled: {err}");
            return false;
        }
    };
    // Keep the user's own ZDOTDIR (if any) for the shim to put back.
    if let Some(orig) = std::env::var_os("ZDOTDIR") {
        cmd.env("RACKTTY_ZSH_ZDOTDIR", orig);
    }
    cmd.env("ZDOTDIR", dir);
    cmd.env(OPT_OUT_VAR, "1");
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn detects_zsh() {
        assert!(is_zsh("/bin/zsh"));
        assert!(is_zsh("/opt/homebrew/bin/zsh"));
        assert!(!is_zsh("/bin/bash"));
        assert!(!is_zsh("/usr/local/bin/zsh5"));
    }

    /// Run an interactive zsh through the shim with a fake home folder and
    /// check that the user's .zshenv and .zshrc still load, ZDOTDIR is put
    /// back, and the hooks are installed.
    #[test]
    fn shim_restores_user_config() {
        if !Path::new("/bin/zsh").exists() {
            return;
        }
        let tmp = std::env::temp_dir().join(format!("racktty-shim-test-{}", std::process::id()));
        let home = tmp.join("home");
        fs::create_dir_all(&home).unwrap();
        fs::write(home.join(".zshenv"), "export FROM_ZSHENV=yes\n").unwrap();
        fs::write(home.join(".zshrc"), "alias fromrc='echo rc-loaded'\n").unwrap();
        let shim = write_zsh_shim(&tmp.join("data")).unwrap();

        let out = Command::new("/bin/zsh")
            .args(["-i", "-c"])
            .arg(
                "echo env=$FROM_ZSHENV; echo zdotdir=${ZDOTDIR-unset}; fromrc; \
                 echo hooks=$precmd_functions/$preexec_functions",
            )
            .env_clear()
            .env("HOME", &home)
            .env("ZDOTDIR", &shim)
            .env("TERM", "dumb")
            .output()
            .unwrap();
        let stdout = String::from_utf8_lossy(&out.stdout);
        fs::remove_dir_all(&tmp).ok();

        assert!(stdout.contains("env=yes"), "{stdout}");
        assert!(stdout.contains("zdotdir=unset"), "{stdout}");
        assert!(stdout.contains("rc-loaded"), "{stdout}");
        assert!(
            stdout.contains("hooks=_racktty_precmd/_racktty_preexec"),
            "{stdout}"
        );
    }
}
