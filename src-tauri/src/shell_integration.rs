//! Shell integration: make the local shell report when commands start and
//! finish (OSC 133 markers), without editing the user's dotfiles.
//!
//! Local shells: zsh only for now. zsh reads `$ZDOTDIR/.zshenv` first, so we point
//! `ZDOTDIR` at a folder holding our own `.zshenv` (see
//! `shell-integration/zsh/.zshenv`). That file restores the user's real
//! `ZDOTDIR`, sources their `.zshenv`, and installs the hooks; every later
//! startup file comes from the user's own folder.
//!
//! SSH sessions (RKTTY-32): `remote_command` builds the command ssh runs on
//! the host instead of the plain login shell. It writes the zsh or bash
//! integration to a temporary folder there, starts the user's shell with it,
//! and the shell deletes the folder as soon as it has read the file, so
//! nothing stays behind on the host.

use base64::Engine;
use std::fs;
use std::path::{Path, PathBuf};

use portable_pty::CommandBuilder;

/// The shim, compiled into the binary so a release build needs no extra files.
const ZSHENV: &str = include_str!("../shell-integration/zsh/.zshenv");
const BASHRC: &str = include_str!("../shell-integration/bash/rc");

/// Set `VORMUX_SHELL_INTEGRATION=0` in the environment Vormux is started
/// from to get a plain shell. The name from before the rename still works.
const OPT_OUT_VARS: [&str; 2] = ["VORMUX_SHELL_INTEGRATION", "RACKTTY_SHELL_INTEGRATION"];

/// True when `shell` (a path like `/bin/zsh`) is zsh.
pub fn is_zsh(shell: &str) -> bool {
    Path::new(shell).file_name().is_some_and(|n| n == "zsh")
}

pub fn opted_out() -> bool {
    OPT_OUT_VARS.iter().any(|var| std::env::var(var).is_ok_and(|v| v == "0"))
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
    for var in OPT_OUT_VARS {
        cmd.env(var, "1");
    }
    true
}

/// The command ssh runs on the remote host to start the user's login shell
/// with integration (RKTTY-32).
///
/// sshd runs it with the user's shell (`$SHELL -c ...`), which may be bash,
/// zsh, fish or csh, so it only does `exec /bin/sh -c '<script>'`: a line all
/// of those read the same way. The script is POSIX sh. It contains no single
/// quotes or `!` (csh history), and the integration files travel inside it as
/// base64. When anything is missing (no mktemp or base64, or a shell other
/// than bash or zsh) it falls back to the plain login shell.
pub fn remote_command() -> String {
    let b64 = |s: &str| base64::engine::general_purpose::STANDARD.encode(s);
    // One line of sh, written out step by step. ZSH_B64 and BASH_B64 are
    // replaced with the encoded files below.
    let script = [
        r#"s=${SHELL:-/bin/sh};"#,
        // `base64 -d` on Linux and current macOS, `-D` on older macOS.
        r#"if base64 -d </dev/null >/dev/null 2>&1; then b=-d; else b=-D; fi;"#,
        r#"d=$(mktemp -d "${TMPDIR:-/tmp}/racktty.XXXXXX" 2>/dev/null) || exec "$s" -l;"#,
        r#"case ${s##*/} in"#,
        r#"zsh) if printf %s ZSH_B64 | base64 $b >"$d/.zshenv" 2>/dev/null; then"#,
        r#"if [ -n "${ZDOTDIR+x}" ]; then export RACKTTY_ZSH_ZDOTDIR="$ZDOTDIR"; fi;"#,
        r#"export ZDOTDIR="$d" RACKTTY_RM="$d"; exec "$s" -l; fi;;"#,
        r#"bash) if printf %s BASH_B64 | base64 $b >"$d/rc" 2>/dev/null; then"#,
        r#"export RACKTTY_RM="$d"; exec "$s" --rcfile "$d/rc" -i; fi;;"#,
        r#"esac;"#,
        r#"rm -rf "$d"; exec "$s" -l"#,
    ]
    .join(" ")
    .replace("ZSH_B64", &b64(ZSHENV))
    .replace("BASH_B64", &b64(BASHRC));
    debug_assert!(!script.contains('\'') && !script.contains('!'));
    format!("exec /bin/sh -c '{script}'")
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

    /// Run the remote command the way sshd would (`$SHELL -c ...`) on this
    /// machine, with a fake home, and check the integration loads and the
    /// temporary folder is gone afterwards.
    fn run_remote(shell: &str, home_files: &[(&str, &str)], script: &str) -> String {
        let tmp = std::env::temp_dir().join(format!(
            "racktty-remote-test-{}-{}",
            std::process::id(),
            Path::new(shell).file_name().unwrap().to_string_lossy()
        ));
        let home = tmp.join("home");
        let tmpdir = tmp.join("tmp");
        fs::create_dir_all(&home).unwrap();
        fs::create_dir_all(&tmpdir).unwrap();
        for (name, body) in home_files {
            fs::write(home.join(name), body).unwrap();
        }
        // The script runs as the interactive shell's input.
        let out = Command::new(shell)
            .arg("-c")
            .arg(remote_command())
            .env_clear()
            .env("HOME", &home)
            .env("SHELL", shell)
            .env("TMPDIR", &tmpdir)
            .env("PATH", "/usr/bin:/bin")
            .env("TERM", "dumb")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .and_then(|mut child| {
                use std::io::Write as _;
                child.stdin.take().unwrap().write_all(script.as_bytes())?;
                child.wait_with_output()
            })
            .unwrap();
        let left: Vec<_> = fs::read_dir(&tmpdir).unwrap().collect();
        fs::remove_dir_all(&tmp).ok();
        assert!(left.is_empty(), "temporary folder left behind");
        String::from_utf8_lossy(&out.stdout).into_owned()
    }

    #[test]
    fn remote_bash_loads_profile_and_hooks() {
        if !Path::new("/bin/bash").exists() {
            return;
        }
        let out = run_remote(
            "/bin/bash",
            &[(".bash_profile", "export FROM_PROFILE=yes\n")],
            "echo profile=$FROM_PROFILE; echo rm=${RACKTTY_RM-unset}; echo pc=$PROMPT_COMMAND\n",
        );
        assert!(out.contains("profile=yes"), "{out}");
        assert!(out.contains("rm=unset"), "{out}");
        assert!(out.contains("pc=_racktty_pre;_racktty_post"), "{out}");
    }

    #[test]
    fn remote_zsh_loads_user_config_and_hooks() {
        if !Path::new("/bin/zsh").exists() {
            return;
        }
        let out = run_remote(
            "/bin/zsh",
            &[(".zshenv", "export FROM_ZSHENV=yes\n")],
            "echo env=$FROM_ZSHENV; echo zdotdir=${ZDOTDIR-unset}; echo rm=${RACKTTY_RM-unset}\n",
        );
        assert!(out.contains("env=yes"), "{out}");
        assert!(out.contains("zdotdir=unset"), "{out}");
        assert!(out.contains("rm=unset"), "{out}");
    }

    #[test]
    fn remote_other_shell_falls_back() {
        let out = run_remote("/bin/sh", &[], "echo plain-shell\n");
        assert!(out.contains("plain-shell"), "{out}");
    }
}
