//! Reachability check for the sidebar badges.
//!
//! A TCP connect to the host's SSH port answers the question the badge asks
//! ("can I SSH there right now?") and, unlike ICMP ping, needs no special
//! privileges and isn't blocked by hosts that drop ping.

use std::net::{TcpStream, ToSocketAddrs};
use std::time::{Duration, Instant};

use serde::Serialize;

/// How long to wait for one address before calling it down.
const TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub up: bool,
    /// Connect time in milliseconds when up.
    pub ms: Option<u64>,
    /// Why it's down (DNS failure, refused, timed out), for the tooltip.
    pub error: Option<String>,
}

/// Blocking: resolves the name (DNS can be slow) and tries each address in
/// turn. Run it on a blocking thread, never on the UI thread.
pub fn probe(host: &str, port: u16) -> ProbeResult {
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
            // Dropping the stream closes it right away; sshd just logs a
            // connection that sent no identification string.
            Ok(_) => {
                return ProbeResult {
                    up: true,
                    ms: Some(start.elapsed().as_millis() as u64),
                    error: None,
                };
            }
            Err(e) => last_err = format!("{addr}: {e}"),
        }
    }
    down(last_err)
}

fn down(error: String) -> ProbeResult {
    ProbeResult {
        up: false,
        ms: None,
        error: Some(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn up_when_something_listens() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let r = probe("127.0.0.1", port);
        assert!(r.up, "{r:?}");
        assert!(r.ms.is_some());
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
