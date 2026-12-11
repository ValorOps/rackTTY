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
  /**
   * Address the status check connects to, when `host` is an ssh config alias
   * that doesn't resolve on its own (RKTTY-44). Empty means `host`.
   */
  checkHost?: string;
  /** Drawers to open with this host (RKTTY-46). */
  layout?: Layout | null;
}

/** What a host's drawers run (RKTTY-46). Matches `Layout` in hosts.rs. */
export interface Layout {
  bottom?: DrawerSpec | null;
  right?: DrawerSpec | null;
}

export interface DrawerSpec {
  /** Typed at the drawer's first prompt; empty leaves a plain shell. */
  command: string;
  /** Run on the host over its own connection, instead of this Mac. */
  onHost: boolean;
  /** Open the drawer when you first connect to the host. */
  open: boolean;
}

/** An alias from ~/.ssh/config. Matches `SshConfigHost` in ssh_config.rs. */
export interface SshConfigHost {
  alias: string;
  hostName: string;
  user: string;
  port: number;
}

export function sshConfigHosts(): Promise<SshConfigHost[]> {
  return invoke<SshConfigHost[]>("ssh_config_hosts");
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
  /** The port answered with an SSH greeting (RKTTY-43). */
  ssh: boolean;
  /** The greeting, e.g. "SSH-2.0-OpenSSH_9.6p1 Ubuntu-3ubuntu13.5". */
  banner: string | null;
}

export function probeHost(h: Host): Promise<ProbeResult> {
  return invoke<ProbeResult>("host_probe", { host: probeAddress(h), port: h.port });
}

/** Where the status check connects. */
export function probeAddress(h: Host): string {
  return h.checkHost?.trim() || h.host;
}
