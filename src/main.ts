import { invoke } from "@tauri-apps/api/core";
import "@xterm/xterm/css/xterm.css";
import { Sidebar, Target } from "./sidebar";
import { StatusPoller } from "./status";
import { TICK_MS, paintLine } from "./heartbeat";
import { Session, keyFor } from "./session";
import { Attention } from "./attention";

const container = document.getElementById("terminal")!;
const line = document.getElementById("heartbeat")!;

/** Open sessions by sidebar id ("local" or a host id). */
const sessions = new Map<string, Session>();
/** The session on screen. */
let visible: Session | null = null;

function newSession(target: Target): Session {
  return new Session(target, container, {
    onBeat: (s, r) => {
      // Every session lights up its host in the sidebar (RKTTY-31); the line
      // on the pane edge follows the one on screen.
      sidebar.setGlow(s.key, r);
      if (s === visible) paintLine(line, r);
      attention.onBeat(s, r);
    },
    onCommandFinished: (s, exit, ms) => attention.onCommandFinished(s, exit, ms),
  });
}

/**
 * Show the session for a sidebar entry, starting it if needed. Other sessions
 * keep running in the background (RKTTY-30).
 */
function open(target: Target): void {
  const key = keyFor(target);
  let s = sessions.get(key);
  if (!s) {
    s = newSession(target);
    sessions.set(key, s);
  } else if (!s.running) {
    // Reconnecting after the session ended: pick up any edit to the host.
    s.target = target;
  }
  show(s);
  s.start(); // no-op while it is running
}

function show(s: Session): void {
  if (visible && visible !== s) visible.hide();
  visible = s;
  s.show();
  sidebar.setActive(s.key);
  paintLine(line, s.beat.current);
  attention.visited(s);
}

/** Close a session from the sidebar's close button. */
function close(key: string): void {
  const s = sessions.get(key);
  if (!s) return;
  sessions.delete(key);
  s.dispose();
  // An extra local shell disappears from the sidebar; the first one and
  // hosts stay listed so you can start them again.
  if (key.startsWith("local-")) sidebar.removeLocal(key);
  sidebar.setGlow(key, null);
  attention.forget(key);
  if (s === visible) {
    visible = null;
    // Fall back to another open session, or the local shell.
    const next = sessions.values().next().value;
    if (next) show(next);
    else open({ kind: "local" });
  }
}

/** The sidebar's + on Local shell: open another local session, numbered
 * with the lowest free number ("Local shell 2", 3...). */
function newLocal(): void {
  let n = 2;
  while (sessions.has(`local-${n}`)) n++;
  const id = `local-${n}`;
  const name = `Local shell ${n}`;
  sidebar.addLocal(id, name);
  open({ kind: "local", id, name });
}

// One timer drives every session's heartbeat.
window.setInterval(() => {
  for (const s of sessions.values()) s.beat.tick();
}, TICK_MS);

// Refit the visible terminal whenever the pane changes size. Hidden ones are
// refitted when shown.
new ResizeObserver(() => visible?.refit()).observe(container);

// Host sidebar: clicking an entry switches the terminal to it.
const sidebar = new Sidebar({
  onSelect: open,
  onClose: close,
  onNewLocal: newLocal,
  onHostsChanged: (hosts) => {
    status.setHosts(hosts);
    // A deleted host takes its session with it.
    const ids = new Set(hosts.map((h) => h.id));
    for (const key of [...sessions.keys()]) if (!key.startsWith("local") && !ids.has(key)) close(key);
  },
});
// Hosts that need you float up, and notify when rackTTY is in the background.
const attention = new Attention(sidebar, (s) => s === visible);
// Live up/down badges for the saved hosts.
const status = new StatusPoller((id) => sidebar.badgeFor(id));
status.start();
sidebar.load();

// A page reload (in dev) leaves the previous page's shells running in the
// backend with no terminal attached. Clear them before starting fresh.
invoke("pty_kill_all")
  .catch(() => {})
  .finally(() => open({ kind: "local" }));
