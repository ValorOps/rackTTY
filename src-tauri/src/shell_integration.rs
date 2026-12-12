//! Shell integration: make the local shell report when commands start and
//! finish (OSC 133 markers), without editing the user's dotfiles.
//!
//! Local shells on macOS and Linux: zsh only for now. zsh reads `$ZDOTDIR/.zshenv` first, so we point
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
//!
//! Windows (RKTTY-10): PowerShell gets `shell-integration/powershell/vormux.ps1`
//! as `-NoExit -EncodedCommand`, which runs after the user's profile and
//! needs no file on disk (and so no execution policy change). cmd.exe gets a
//! `PROMPT` that reports the current folder (OSC 7) and nothing else.

use base64::Engine;
use std::fs;
use std::path::{Path, PathBuf};

use portable_pty::CommandBuilder;

/// The shim, compiled into the binary so a release build needs no extra files.
const ZSHENV: &str = include_str!("../shell-integration/zsh/.zshenv");
const BASHRC: &str = include_str!("../shell-integration/bash/rc");
const POWERSHELL: &str = include_str!("../shell-integration/powershell/vormux.ps1");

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

/// What kind of local shell a Windows shell path is, from its file name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowsShell {
    /// pwsh.exe (PowerShell 7) or powershell.exe (Windows PowerShell 5.1).
    PowerShell,
    Cmd,
    Wsl,
    Other,
}

pub fn windows_shell_kind(shell: &str) -> WindowsShell {
    let name = shell.rsplit(['/', '\\']).next().unwrap_or(shell).to_ascii_lowercase();
    match name.strip_suffix(".exe").unwrap_or(&name) {
        "pwsh" | "powershell" => WindowsShell::PowerShell,
        "cmd" => WindowsShell::Cmd,
        "wsl" => WindowsShell::Wsl,
        _ => WindowsShell::Other,
    }
}

/// PowerShell's `-EncodedCommand` argument: base64 of the UTF-16LE text.
fn encoded_command(script: &str) -> String {
    let bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// The arguments for a local shell on Windows, with the integration loaded
/// unless `integration` is false.
pub fn windows_args(shell: &str, integration: bool) -> Vec<String> {
    match windows_shell_kind(shell) {
        WindowsShell::PowerShell if integration => vec![
            "-NoLogo".into(),
            "-NoExit".into(),
            "-EncodedCommand".into(),
            encoded_command(POWERSHELL),
        ],
        WindowsShell::PowerShell => vec!["-NoLogo".into()],
        // Start WSL in the Linux home folder, like a new Ubuntu tab would.
        WindowsShell::Wsl => vec!["--cd".into(), "~".into()],
        WindowsShell::Cmd | WindowsShell::Other => vec![],
    }
}

/// cmd.exe's prompt with the current folder reported first (OSC 7, ended by
/// ESC \ since PROMPT has no code for BEL). `current` is the user's PROMPT.
pub fn cmd_prompt(current: Option<&str>) -> String {
    let rest = current.filter(|p| !p.is_empty()).unwrap_or("$P$G");
    format!("$E]7;file://localhost/$P$E\\{rest}")
}

/// Set up a local Windows shell: its arguments and, for cmd, its prompt.
pub fn apply_windows(cmd: &mut CommandBuilder, shell: &str) {
    let integration = !opted_out();
    for arg in windows_args(shell, integration) {
        cmd.arg(arg);
    }
    if integration && windows_shell_kind(shell) == WindowsShell::Cmd {
        let current = std::env::var("PROMPT").ok();
        cmd.env("PROMPT", cmd_prompt(current.as_deref()));
    }
    if integration {
        for var in OPT_OUT_VARS {
            cmd.env(var, "1");
        }
    }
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
    fn windows_shell_kinds() {
        use WindowsShell::*;
        assert_eq!(windows_shell_kind(r"C:\Program Files\PowerShell\7\pwsh.exe"), PowerShell);
        assert_eq!(windows_shell_kind(r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"), PowerShell);
        assert_eq!(windows_shell_kind(r"C:\WINDOWS\system32\CMD.EXE"), Cmd);
        assert_eq!(windows_shell_kind("wsl.exe"), Wsl);
        assert_eq!(windows_shell_kind(r"C:\msys64\usr\bin\bash.exe"), Other);
    }

    #[test]
    fn powershell_gets_the_encoded_script() {
        let args = windows_args("pwsh.exe", true);
        assert_eq!(args[..3], ["-NoLogo", "-NoExit", "-EncodedCommand"]);
        let bytes = base64::engine::general_purpose::STANDARD.decode(&args[3]).unwrap();
        let units: Vec<u16> = bytes.chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        assert_eq!(String::from_utf16(&units).unwrap(), POWERSHELL);
        // Well under Windows' 32,767-character command line limit.
        assert!(args[3].len() < 16_000, "{}", args[3].len());
        assert_eq!(windows_args("pwsh.exe", false), ["-NoLogo"]);
        assert_eq!(windows_args("cmd.exe", true), Vec::<String>::new());
    }

    #[test]
    fn cmd_prompt_reports_the_folder_first() {
        assert_eq!(cmd_prompt(None), "$E]7;file://localhost/$P$E\\$P$G");
        assert_eq!(cmd_prompt(Some("$T $P$G")), "$E]7;file://localhost/$P$E\\$T $P$G");
    }

    /// Run the PowerShell integration non-interactively and call its prompt:
    /// it must parse in both PowerShell 7 and Windows PowerShell 5.1 and
    /// report the folder.
    #[cfg(windows)]
    #[test]
    fn powershell_prompt_reports_the_folder() {
        for shell in ["powershell.exe", "pwsh.exe"] {
            let script = format!("{POWERSHELL}\nprompt");
            let Ok(out) = Command::new(shell)
                .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", &encoded_command(&script)])
                .current_dir(std::env::temp_dir())
                .output()
            else {
                continue; // that PowerShell isn't installed
            };
            let stdout = String::from_utf8_lossy(&out.stdout);
            let stderr = String::from_utf8_lossy(&out.stderr);
            assert!(out.status.success() && stderr.trim().is_empty(), "{shell}: {stderr}");
            assert!(stdout.contains("\x1b]7;file://"), "{shell}: {stdout:?}");
            assert!(stdout.contains(":/"), "{shell}: {stdout:?}");
        }
    }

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
        if !Path::new("/bin/sh").exists() {
            return;
        }
        let out = run_remote("/bin/sh", &[], "echo plain-shell\n");
        assert!(out.contains("plain-shell"), "{out}");
    }
}
