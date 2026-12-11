import { invoke } from "@tauri-apps/api/core";

/** A saved host. Matches `Host` in src-tauri/src/hosts.rs. */
export interface Host {
  id: string;
  name: string;
  host: string;
  port: number;
  /** Empty means "let ssh decide" (ssh config or the local user name). */
  user: string;
  /**
   * Load rackTTY's shell integration on login (RKTTY-32), so the heartbeat
   * can tell a running command from an idle prompt. Turn off for switches,
   * firewalls and other devices whose login isn't a Unix shell.
   */
  shellIntegration: boolean;
}

export function loadHosts(): Promise<Host[]> {
  return invoke<Host[]>("hosts_list");
}

export function saveHosts(hosts: Host[]): Promise<void> {
  return invoke("hosts_save", { hosts });
}

/** "user@host:port" for display, leaving out the parts that are defaults. */
export function hostLabel(h: Host): string {
  const user = h.user ? `${h.user}@` : "";
  const port = h.port && h.port !== 22 ? `:${h.port}` : "";
  return `${user}${h.host}${port}`;
}

/** Result of one reachability probe. Matches `ProbeResult` in probe.rs. */
export interface ProbeResult {
  up: boolean;
  ms: number | null;
  error: string | null;
}

export function probeHost(h: Host): Promise<ProbeResult> {
  return invoke<ProbeResult>("host_probe", { host: h.host, port: h.port });
}
