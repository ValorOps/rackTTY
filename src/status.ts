import { Host, ProbeResult, probeAddress, probeHost } from "./hosts";

/** How often every host is probed. */
const INTERVAL_MS = 5000;

/**
 * Keeps the sidebar badges live: probes every saved host's SSH port on an
 * interval and paints its badge:
 * - green: sshd answered with its greeting (RKTTY-43)
 * - amber: the port is open but no SSH greeting came back (a web server on
 *   that port, an sshd too busy to answer, a load balancer with no backend)
 * - red: down; grey: not known yet
 * - a ring around it: you have a session open to it right now
 * It probes again straight away when the Mac wakes or rackTTY comes to the
 * front, so the badges aren't minutes stale after a lid close.
 */
export class StatusPoller {
  private hosts: Host[] = [];
  /** Last result per host id, so a re-rendered list gets its colors back. */
  private results = new Map<string, ProbeResult>();
  /** Hosts with a probe still running; a slow host isn't probed twice at once. */
  private inFlight = new Set<string>();
  private timer: number | undefined;
  /** Hosts with a running session (the "connected" ring). */
  private connected = new Set<string>();

  constructor(private badgeFor: (id: string) => HTMLElement | null) {
    window.addEventListener("focus", () => this.pollNow());
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) this.pollNow();
    });
  }

  /** Call after the host list changes (and the sidebar has re-rendered). */
  setHosts(hosts: Host[]): void {
    this.hosts = hosts;
    const ids = new Set(hosts.map((h) => h.id));
    for (const id of this.results.keys()) if (!ids.has(id)) this.results.delete(id);
    for (const h of hosts) this.paint(h);
    this.pollNow();
  }

  start(): void {
    if (this.timer === undefined) this.timer = window.setInterval(() => this.pollNow(), INTERVAL_MS);
  }

  /** Mark a host as having a running session, or not. */
  setConnected(id: string, on: boolean): void {
    if (on === this.connected.has(id)) return;
    if (on) this.connected.add(id);
    else this.connected.delete(id);
    const h = this.hosts.find((x) => x.id === id);
    if (h) this.paint(h);
  }

  /** Repaint every badge, e.g. after the sidebar re-rendered. */
  repaint(): void {
    for (const h of this.hosts) this.paint(h);
  }

  /** Probe every host now (e.g. right after an edit changed its address). */
  pollNow(): void {
    for (const h of this.hosts) void this.probe(h);
  }

  private async probe(h: Host): Promise<void> {
    if (this.inFlight.has(h.id)) return;
    this.inFlight.add(h.id);
    try {
      const r = await probeHost(h);
      // Skip the result if the host was deleted or edited while we waited.
      const current = this.hosts.find((x) => x.id === h.id);
      if (!current || probeAddress(current) !== probeAddress(h) || current.port !== h.port) return;
      this.results.set(h.id, r);
      this.paint(current);
    } catch (err) {
      console.error("host_probe", err);
    } finally {
      this.inFlight.delete(h.id);
    }
  }

  private paint(h: Host): void {
    const badge = this.badgeFor(h.id);
    if (!badge) return;
    const r = this.results.get(h.id);
    const connected = this.connected.has(h.id);
    badge.classList.toggle("up", r?.up === true && r.ssh);
    badge.classList.toggle("open", r?.up === true && !r.ssh);
    badge.classList.toggle("down", r?.up === false);
    badge.classList.toggle("connected", connected);
    badge.title = (connected ? "Connected. " : "") + describe(h, r);
  }

  /** The host's status in words, as on its badge (for the info popover). */
  statusOf(h: Host): string {
    return describe(h, this.results.get(h.id));
  }
}

/** Badge tooltip. */
export function describe(h: Host, r: ProbeResult | undefined): string {
  if (!r) return "Checking…";
  if (!r.up) return `Down: ${r.error ?? "no answer"}`;
  const via = probeAddress(h) !== h.host ? ` (checked ${probeAddress(h)})` : "";
  if (r.ssh) return `SSH up in ${r.ms} ms${via}: ${r.banner?.replace(/^SSH-[\d.]+-/, "") ?? ""}`;
  return r.banner
    ? `Port ${h.port} is open but isn't SSH${via}. It answered: ${r.banner}`
    : `Port ${h.port} is open but sent no SSH greeting${via}`;
}
