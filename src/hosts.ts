import { invoke } from "@tauri-apps/api/core";

/** A saved host. Matches `Host` in src-tauri/src/hosts.rs. */
export interface Host {
  id: string;
  name: string;
  host: string;
  port: number;
  /** Empty means "let ssh decide" (ssh config or the local user name). */
  user: string;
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
