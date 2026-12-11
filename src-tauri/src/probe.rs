//! Reachability check for the sidebar badges.
//!
//! A TCP connect to the host's SSH port answers the question the badge asks
//! ("can I SSH there right now?") and, unlike ICMP ping, needs no special
//! privileges and isn't blocked by hosts that drop ping.
//!
//! Once connected, it reads the server's greeting (RKTTY-43). An SSH server
//! speaks first with a line like `SSH-2.0-OpenSSH_9.6`, before any login, so
//! reading it costs nothing and tells "sshd is answering" apart from "some
//! port is open" (a web server, a half-dead sshd, a load balancer).

use std::io::Read;
use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};

use serde::Serialize;

/// How long to wait for one address before calling it down.
const TIMEOUT: Duration = Duration::from_secs(2);
/// How long to wait for the SSH greeting once connected.
const GREETING_TIMEOUT: Duration = Duration::from_millis(1500);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub up: bool,
    /// Connect time in milliseconds when up.
    pub ms: Option<u64>,
    /// Why it's down (DNS failure, refused, timed out), for the tooltip.
    pub error: Option<String>,
    /// The port answered with an SSH greeting.
    pub ssh: bool,
    /// The greeting line, e.g. "SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13.5".
    pub banner: Option<String>,
}

/// Blocking: resolves the name (DNS can be slow) and tries each address in
/// turn. Run it on a blocking thread, never on the UI thread.
pub fn probe(host: &str, port: u16) -> ProbeResult {
    probe_with(host, port, GREETING_TIMEOUT)
}

fn probe_with(host: &str, port: u16, greeting_timeout: Duration) -> ProbeResult {
    let addrs = match (host, port).to_socket_addrs() {
        Ok(a) => a.collect::<Vec<_>>(),
        Err(e) => return down(format!("can't resolve {host}: {e}")),
    };
    if addrs.is_empty() {
        return down(format!("no address for {host}"));
    }
    let mut last_err = String::new();
    for addr in addrs {
        let start = Instant::now();
        match TcpStream::connect_timeout(&addr, TIMEOUT) {
            // Dropping the stream closes it; sshd just logs a connection
            // that closed before authenticating.
            Ok(stream) => {
                let ms = Some(start.elapsed().as_millis() as u64);
                let banner = read_greeting(stream, greeting_timeout);
                return ProbeResult {
                    up: true,
                    ms,
                    error: None,
                    ssh: banner.as_deref().is_some_and(|b| b.starts_with("SSH-")),
                    banner,
                };
            }
            Err(e) => last_err = format!("{addr}: {e}"),
        }
    }
    down(last_err)
}

/// The first line the server sends, if it sends one in time. RFC 4253 lets a
/// server print other lines before the `SSH-` one, so keep reading until a
/// line starts with `SSH-` or the buffer fills.
fn read_greeting(mut stream: TcpStream, timeout: Duration) -> Option<String> {
    stream.set_read_timeout(Some(timeout)).ok()?;
    let deadline = Instant::now() + timeout;
    let mut buf = Vec::new();
    let mut chunk = [0u8; 256];
    while buf.len() < 1024 && Instant::now() < deadline {
        match stream.read(&mut chunk) {
            Ok(0) | Err(_) => break,
            Ok(n) => buf.extend_from_slice(&chunk[..n]),
        }
        let text = String::from_utf8_lossy(&buf);
        if let Some(line) = text.lines().find(|l| l.starts_with("SSH-"))
            && (text.contains(&format!("{line}\n")) || text.contains(&format!("{line}\r")))
        {
            return Some(clean(line));
        }
    }
    let text = String::from_utf8_lossy(&buf);
    let text = text.trim();
    if text.is_empty() {
        return None;
    }
    let line = text
        .lines()
        .find(|l| l.starts_with("SSH-"))
        .unwrap_or_else(|| text.lines().next().unwrap_or(""));
    Some(clean(line))
}

/// Printable characters only, at most 120 of them: it goes in a tooltip.
fn clean(line: &str) -> String {
    line.chars().filter(|c| !c.is_control()).take(120).collect()
}

fn down(error: String) -> ProbeResult {
    ProbeResult {
        up: false,
        ms: None,
        error: Some(error),
        ssh: false,
        banner: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::net::TcpListener;

    /// A server that accepts one connection and writes `greeting` (if any),
    /// then holds the connection open for a moment.
    fn server(greeting: Option<&'static [u8]>) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            if let Some(g) = greeting {
                s.write_all(g).unwrap();
            }
            std::thread::sleep(Duration::from_millis(600));
        });
        port
    }

    #[test]
    fn up_when_something_listens() {
        let port = server(None);
        let r = probe_with("127.0.0.1", port, Duration::from_millis(200));
        assert!(r.up, "{r:?}");
        assert!(r.ms.is_some());
        assert!(!r.ssh);
        assert_eq!(r.banner, None);
    }

    #[test]
    fn reads_the_ssh_greeting() {
        let port = server(Some(b"SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13.5\r\n"));
        let r = probe("127.0.0.1", port);
        assert!(r.up && r.ssh, "{r:?}");
        assert_eq!(
            r.banner.as_deref(),
            Some("SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13.5")
        );
    }

    #[test]
    fn skips_lines_before_the_greeting() {
        let port = server(Some(b"Authorized use only\r\nSSH-2.0-dropbear_2022.83\r\n"));
        let r = probe("127.0.0.1", port);
        assert!(r.ssh, "{r:?}");
        assert_eq!(r.banner.as_deref(), Some("SSH-2.0-dropbear_2022.83"));
    }

    #[test]
    fn open_port_that_is_not_ssh() {
        let port = server(Some(b"HTTP/1.1 400 Bad Request\r\n\r\n"));
        let r = probe_with("127.0.0.1", port, Duration::from_millis(300));
        assert!(r.up && !r.ssh, "{r:?}");
        assert_eq!(r.banner.as_deref(), Some("HTTP/1.1 400 Bad Request"));
    }

    #[test]
    fn down_when_nothing_listens() {
        // Bind then drop to get a port that is (almost certainly) closed.
        let port = TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let r = probe("127.0.0.1", port);
        assert!(!r.up);
        assert!(r.error.is_some());
    }

    #[test]
    fn down_when_name_does_not_resolve() {
        let r = probe("no-such-host.invalid", 22);
        assert!(!r.up);
    }
}
