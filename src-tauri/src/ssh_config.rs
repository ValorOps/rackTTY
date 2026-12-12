//! Hosts from ~/.ssh/config, for "Import from ssh config" (RKTTY-44).
//!
//! Only reads the file to list the aliases you can connect to; ssh itself
//! still applies the config when it connects (Vormux connects by alias), so
//! ProxyJump, IdentityFile and the rest keep working without Vormux knowing
//! about them. We read just enough to fill in the sidebar entry: HostName for
//! the status check, User and Port for display.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

/// One `Host` alias from the config.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshConfigHost {
    pub alias: String,
    /// `HostName`, or empty when the alias is itself the address.
    pub host_name: String,
    pub user: String,
    pub port: u16,
}

/// Include files can include others; stop at this depth (ssh uses 16).
const MAX_DEPTH: usize = 16;

/// Every alias in `~/.ssh/config` (and what it includes), in file order.
pub fn load() -> Vec<SshConfigHost> {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return Vec::new();
    };
    let ssh_dir = home.join(".ssh");
    let mut out = Vec::new();
    read_file(&ssh_dir.join("config"), &ssh_dir, &home, 0, &mut out);
    dedupe(out)
}

fn read_file(path: &Path, ssh_dir: &Path, home: &Path, depth: usize, out: &mut Vec<SshConfigHost>) {
    if depth > MAX_DEPTH {
        return;
    }
    if let Ok(text) = fs::read_to_string(path) {
        parse(&text, ssh_dir, home, depth, out);
    }
}

/// Parse one config file's text. `Include` paths are relative to ~/.ssh.
pub fn parse(text: &str, ssh_dir: &Path, home: &Path, depth: usize, out: &mut Vec<SshConfigHost>) {
    // Indexes into `out` of the entries the current `Host` block applies to.
    // Empty inside a `Match` block or a wildcard-only `Host` line.
    let mut current: Vec<usize> = Vec::new();
    for raw in text.lines() {
        let Some((key, value)) = split_line(raw) else {
            continue;
        };
        match key.as_str() {
            "host" => {
                current.clear();
                for pattern in words(&value) {
                    // Wildcards and negations aren't hosts you can connect to.
                    if pattern.contains(['*', '?', '!']) {
                        continue;
                    }
                    current.push(out.len());
                    out.push(SshConfigHost {
                        alias: pattern,
                        host_name: String::new(),
                        user: String::new(),
                        port: 22,
                    });
                }
            }
            "match" => current.clear(),
            "include" => {
                for pattern in words(&value) {
                    for file in expand_include(&pattern, ssh_dir, home) {
                        read_file(&file, ssh_dir, home, depth + 1, out);
                    }
                }
            }
            // ssh takes the first value it sees for each option, so only fill
            // a field that is still empty.
            "hostname" => {
                for &i in &current {
                    if out[i].host_name.is_empty() {
                        out[i].host_name = value.clone();
                    }
                }
            }
            "user" => {
                for &i in &current {
                    if out[i].user.is_empty() {
                        out[i].user = value.clone();
                    }
                }
            }
            "port" => {
                if let Ok(port) = value.parse::<u16>() {
                    for &i in &current {
                        if out[i].port == 22 {
                            out[i].port = port;
                        }
                    }
                }
            }
            _ => {}
        }
    }
}

/// "Key value", "Key=value" or "Key = value"; keys are case-insensitive.
/// None for blank lines and comments.
fn split_line(raw: &str) -> Option<(String, String)> {
    let line = raw.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let cut = line.find(|c: char| c.is_whitespace() || c == '=')?;
    let key = line[..cut].to_ascii_lowercase();
    let rest = line[cut..].trim_start_matches(|c: char| c.is_whitespace() || c == '=');
    let value = rest.trim().trim_matches('"').to_string();
    Some((key, value))
}

/// Space-separated words, honoring double quotes.
fn words(value: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut quoted = false;
    for c in value.chars() {
        match c {
            '"' => quoted = !quoted,
            c if c.is_whitespace() && !quoted => {
                if !cur.is_empty() {
                    out.push(std::mem::take(&mut cur));
                }
            }
            c => cur.push(c),
        }
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

/// The files an `Include` names: `~` expands to home, relative paths are in
/// ~/.ssh, and `*` / `?` in the file name match like a shell glob. Matches
/// come back sorted, as ssh reads them.
fn expand_include(pattern: &str, ssh_dir: &Path, home: &Path) -> Vec<PathBuf> {
    let path = if let Some(rest) = pattern.strip_prefix("~/") {
        home.join(rest)
    } else if Path::new(pattern).is_absolute() {
        PathBuf::from(pattern)
    } else {
        ssh_dir.join(pattern)
    };
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if !name.contains(['*', '?']) {
        return vec![path];
    }
    let Some(dir) = path.parent() else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut files: Vec<PathBuf> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter(|e| e.file_name().to_str().is_some_and(|n| glob_match(name, n)))
        .map(|e| e.path())
        .collect();
    files.sort();
    files
}

/// Shell-style match of one file name: `*` is any run, `?` one character.
fn glob_match(pattern: &str, name: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let n: Vec<char> = name.chars().collect();
    let (mut pi, mut ni) = (0, 0);
    let (mut star, mut mark) = (None, 0);
    while ni < n.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi] == n[ni]) {
            pi += 1;
            ni += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star = Some(pi);
            mark = ni;
            pi += 1;
        } else if let Some(s) = star {
            pi = s + 1;
            mark += 1;
            ni = mark;
        } else {
            return false;
        }
    }
    p[pi..].iter().all(|&c| c == '*')
}

/// Keep the first entry for each alias, as ssh would.
fn dedupe(hosts: Vec<SshConfigHost>) -> Vec<SshConfigHost> {
    let mut seen = std::collections::HashSet::new();
    hosts
        .into_iter()
        .filter(|h| seen.insert(h.alias.clone()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse_str(text: &str) -> Vec<SshConfigHost> {
        let mut out = Vec::new();
        parse(
            text,
            Path::new("/nonexistent/.ssh"),
            Path::new("/nonexistent"),
            0,
            &mut out,
        );
        dedupe(out)
    }

    fn h(alias: &str, host_name: &str, user: &str, port: u16) -> SshConfigHost {
        SshConfigHost {
            alias: alias.into(),
            host_name: host_name.into(),
            user: user.into(),
            port,
        }
    }

    #[test]
    fn reads_hosts_and_their_settings() {
        let hosts = parse_str(
            "# lab\n\
             Host web-01\n\
             \x20 HostName 192.0.2.30\n\
             \x20 User root\n\
             Host jump-fw fw\n\
             \x20 hostname=fw.example.net\n\
             \x20 Port = 2222\n\
             Host *\n\
             \x20 User nobody\n\
             \x20 AddKeysToAgent yes\n",
        );
        assert_eq!(
            hosts,
            vec![
                h("web-01", "192.0.2.30", "root", 22),
                h("jump-fw", "fw.example.net", "", 2222),
                h("fw", "fw.example.net", "", 2222),
            ]
        );
    }

    #[test]
    fn skips_wildcards_and_match_blocks() {
        let hosts = parse_str(
            "Host *.lan !bad nas\n  User admin\nMatch host foo\n  User ignored\nHost 198.51.100.?\n  User x\n",
        );
        assert_eq!(hosts, vec![h("nas", "", "admin", 22)]);
    }

    #[test]
    fn first_value_wins_and_first_alias_wins() {
        let hosts = parse_str("Host a\n  User one\n  User two\nHost a\n  HostName later\n");
        assert_eq!(hosts, vec![h("a", "", "one", 22)]);
    }

    #[test]
    fn follows_includes_with_globs() {
        let dir = std::env::temp_dir().join(format!("racktty-sshcfg-{}", std::process::id()));
        let ssh = dir.join(".ssh");
        fs::create_dir_all(ssh.join("config.d")).unwrap();
        fs::write(
            ssh.join("config.d/10-lab"),
            "Host lab1\n  HostName 10.1.0.1\n",
        )
        .unwrap();
        fs::write(ssh.join("config.d/20-work"), "Host work1\n  Port 2200\n").unwrap();
        fs::write(ssh.join("config.d/README.md"), "Host nope\n").unwrap();
        fs::write(ssh.join("extra"), "Host extra1\n").unwrap();
        let mut out = Vec::new();
        parse(
            "Include config.d/*-* ~/.ssh/extra\nHost main\n",
            &ssh,
            &dir,
            0,
            &mut out,
        );
        let aliases: Vec<_> = dedupe(out).into_iter().map(|h| h.alias).collect();
        assert_eq!(aliases, vec!["lab1", "work1", "extra1", "main"]);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn globs() {
        assert!(glob_match("*.conf", "a.conf"));
        assert!(glob_match("1?-*", "10-lab"));
        assert!(!glob_match("*.conf", "a.conf.bak"));
        assert!(glob_match("*", "anything"));
    }
}
