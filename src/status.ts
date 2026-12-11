import { Host, ProbeResult, probeHost } from "./hosts";

/** How often every host is probed. */
const INTERVAL_MS = 5000;

/**
 * Keeps the sidebar badges live: probes every saved host's SSH port on an
 * interval and paints its badge green (up), red (down) or grey (not known yet).
 */
export class StatusPoller {
  private hosts: Host[] = [];
  /** Last result per host id, so a re-rendered list gets its colors back. */
  private results = new Map<string, ProbeResult>();
  /** Hosts with a probe still running; a slow host isn't probed twice at once. */
  private inFlight = new Set<string>();
  private timer: number | undefined;

  constructor(private badgeFor: (id: string) => HTMLElement | null) {}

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
      if (!current || current.host !== h.host || current.port !== h.port) return;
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
    badge.classList.toggle("up", r?.up === true);
    badge.classList.toggle("down", r?.up === false);
    badge.title = !r
      ? "Checking…"
      : r.up
        ? `Up, port ${h.port} answered in ${r.ms} ms`
        : `Down: ${r.error ?? "no answer"}`;
  }
}
