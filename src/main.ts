import { invoke } from "@tauri-apps/api/core";
import "@xterm/xterm/css/xterm.css";
import { Sidebar, Target } from "./sidebar";
import { StatusPoller } from "./status";
import { BeatReading, TICK_MS, paintLine } from "./heartbeat";
import { Session, SessionEvents, keyFor } from "./session";
import { Attention } from "./attention";
import { FindBar } from "./find";
import { KeepAwake } from "./awake";
import { Tool, ToolsDialog, loadTools, saveTools, toolForKey } from "./tools";
import { ImportDialog } from "./importer";
import { hostLabel } from "./hosts";

type Side = "bottom" | "right";
const SIDES: Side[] = ["bottom", "right"];

const workspaceEl = document.getElementById("workspace")!;
const mainPane = document.getElementById("terminal")!;
const mainLine = document.getElementById("heartbeat")!;
const panes: Record<Side, HTMLElement> = {
  bottom: document.getElementById("drawer-bottom")!,
  right: document.getElementById("drawer-right")!,
};
const floatEl = document.getElementById("float")!;
const floatBody = document.getElementById("float-body")!;

/**
 * Everything that belongs to one sidebar entry: its main session and its
 * drawers (RKTTY-45). Switching entries swaps the whole set; the hidden ones
 * keep running.
 */
interface Workspace {
  key: string;
  main: Session;
  drawers: Partial<Record<Side, Session>>;
  open: Record<Side, boolean>;
  /** The host's layout (RKTTY-46) has been applied. */
  laidOut: boolean;
}

/** Open workspaces by sidebar id ("local", "local-2" or a host id). */
const workspaces = new Map<string, Workspace>();
/** The workspace on screen. */
let current: Workspace | null = null;
/** Tool floats (RKTTY-47), by tool and where they run. */
const floats = new Map<string, { tool: Tool; session: Session }>();
/** The float on screen, if any. */
let floatShown: Session | null = null;
/** The scratch shell (⌘J), while open. Closing it throws it away. */
let scratch: Session | null = null;
/** The terminal that last had the keyboard: what ⌘F searches. */
let focused: Session | null = null;
let tools = loadTools();

function* allSessions(): Generator<Session> {
  for (const ws of workspaces.values()) {
    yield ws.main;
    for (const d of Object.values(ws.drawers)) if (d) yield d;
  }
  for (const f of floats.values()) yield f.session;
  if (scratch) yield scratch;
}

const events: SessionEvents = {
  onBeat: (s, r) => {
    const ws = workspaces.get(s.owner);
    if (ws?.main === s) {
      // Every main session lights up its entry in the sidebar (RKTTY-31);
      // the line on the pane edge follows the one on screen.
      sidebar.setGlow(s.key, r);
      if (ws === current) paintLine(mainLine, r);
    } else {
      paintOwnLine(s, r);
    }
    attention.onBeat(s, r);
  },
  onCommandFinished: (s, exit, ms) => attention.onCommandFinished(s, exit, ms),
  onFocus: (s) => {
    if (focused !== s && find.isOpen) find.close();
    focused = s;
  },
  onExit: (s) => {
    // `exit` in the scratch shell closes it.
    if (s === scratch) return hideFloat();
    // `exit` in a drawer closes it.
    for (const ws of workspaces.values()) {
      for (const side of SIDES) if (ws.drawers[side] === s && ws.open[side]) setDrawer(ws, side, false);
    }
  },
};

/** Drawers and floats have their own heartbeat line along their top edge. */
function paintOwnLine(s: Session, r: BeatReading): void {
  if (!s.visible) return;
  const el =
    s.el.parentElement === floatBody
      ? floatEl.querySelector<HTMLElement>(".beat-line")
      : s.el.parentElement?.querySelector<HTMLElement>(":scope > .beat-line");
  if (el) paintLine(el, r);
}

// ---- workspaces ----

/**
 * Show the workspace for a sidebar entry, starting it if needed. Other
 * workspaces keep running in the background (RKTTY-30).
 */
function open(target: Target): void {
  const key = keyFor(target);
  let ws = workspaces.get(key);
  if (!ws) {
    ws = {
      key,
      main: new Session(target, mainPane, events),
      drawers: {},
      open: { bottom: false, right: false },
      laidOut: false,
    };
    workspaces.set(key, ws);
  } else if (!ws.main.running) {
    // Reconnecting after the session ended: pick up any edit to the host.
    ws.main.target = target;
  }
  show(ws);
  ws.main.start(); // no-op while it is running
  if (!ws.laidOut) {
    ws.laidOut = true;
    // Per-host layout (RKTTY-46): drawers marked "open on connect".
    const layout = target.kind === "host" ? target.host.layout : null;
    for (const side of SIDES) if (layout?.[side]?.open) setDrawer(ws, side, true, false);
  }
}

function show(ws: Workspace): void {
  if (current && current !== ws) {
    current.main.hide();
    for (const d of Object.values(current.drawers)) d?.hide();
  }
  current = ws;
  // A tool float belongs to the workspace you left; the scratch shell stays.
  if (floatShown !== scratch) hideFloat(false);
  layoutPanes();
  ws.main.show();
  for (const side of SIDES) {
    const d = ws.drawers[side];
    if (ws.open[side] && d) d.show(false);
  }
  sidebar.setActive(ws.key);
  paintLine(mainLine, ws.main.beat.current);
  attention.visited(ws.main);
  paintTitle();
}

/** Show the drawer panes the current workspace has open. */
function layoutPanes(): void {
  for (const side of SIDES) {
    const on = !!current?.open[side];
    panes[side].hidden = !on;
    workspaceEl.classList.toggle(`with-${side}`, on);
    const d = current?.drawers[side];
    if (on && d) paintLine(panes[side].querySelector(".beat-line")!, d.beat.current);
  }
  // Pane sizes changed: refit what's visible.
  requestAnimationFrame(refitAll);
}

function refitAll(): void {
  for (const s of allSessions()) s.refit();
}

/** Close a workspace from the sidebar's close button. */
function close(key: string): void {
  const ws = workspaces.get(key);
  if (!ws) return;
  workspaces.delete(key);
  for (const s of [ws.main, ...Object.values(ws.drawers)]) {
    if (!s) continue;
    find.forget(s);
    s.dispose();
  }
  // Tool floats that ran on this host go with it.
  for (const [k, f] of [...floats]) {
    if (f.session.owner === key && f.session.target.kind === "host") {
      if (floatShown === f.session) hideFloat(false);
      f.session.dispose();
      floats.delete(k);
    }
  }
  // An extra local shell disappears from the sidebar; the first one and
  // hosts stay listed so you can start them again.
  if (key.startsWith("local-")) sidebar.removeLocal(key);
  sidebar.setGlow(key, null);
  status.setConnected(key, false);
  attention.forget(key);
  if (ws === current) {
    current = null;
    // Fall back to another open workspace, or the local shell.
    const next = workspaces.values().next().value;
    if (next) show(next);
    else open({ kind: "local" });
  }
}

/** The sidebar's + on Local shell: open another local session, numbered
 * with the lowest free number ("Local shell 2", 3...). */
function newLocal(): void {
  let n = 2;
  while (workspaces.has(`local-${n}`)) n++;
  const id = `local-${n}`;
  const name = `Local shell ${n}`;
  sidebar.addLocal(id, name);
  open({ kind: "local", id, name });
}

// ---- drawers (RKTTY-45) ----

/** The drawer's session, created on first open from the host's layout. */
function drawerSession(ws: Workspace, side: Side): Session {
  let d = ws.drawers[side];
  if (d) return d;
  const target = ws.main.target;
  const spec = target.kind === "host" ? target.host.layout?.[side] : null;
  const onHost = !!spec?.onHost && target.kind === "host";
  d = new Session(onHost ? target : { kind: "local" }, panes[side], events, {
    key: `${ws.key}#${side}`,
    owner: ws.key,
    label: `${ws.main.name}, ${side} drawer`,
    command: spec?.command,
  });
  ws.drawers[side] = d;
  return d;
}

function setDrawer(ws: Workspace, side: Side, on: boolean, focus = true): void {
  ws.open[side] = on;
  const d = on ? drawerSession(ws, side) : ws.drawers[side];
  if (ws !== current) return;
  // Show the pane first: a terminal in a hidden pane can't take focus.
  layoutPanes();
  if (on && d) {
    d.show(focus);
    d.start();
  } else if (d) {
    d.hide();
    find.forget(d);
    ws.main.focus();
  }
}

/**
 * ⌘B / ⌘\: open the drawer, or if it's open, move to it; from inside the
 * drawer, close it. It keeps running while closed.
 */
function toggleDrawer(side: Side): void {
  const ws = current;
  if (!ws) return;
  const d = ws.drawers[side];
  if (!ws.open[side]) setDrawer(ws, side, true);
  else if (focused === d) setDrawer(ws, side, false);
  else d?.focus();
}

// ---- tool floats (RKTTY-47) ----

function toggleTool(tool: Tool): void {
  const ws = current;
  if (!ws) return;
  const target = ws.main.target;
  const onHost = tool.onHost && target.kind === "host";
  const where = onHost ? ws.key : "local";
  const key = `tool:${tool.id}@${where}`;
  let f = floats.get(key);
  // An edited tool gets a fresh session.
  if (f && (f.tool.command !== tool.command || f.tool.onHost !== tool.onHost)) {
    if (floatShown === f.session) hideFloat(false);
    f.session.dispose();
    floats.delete(key);
    f = undefined;
  }
  if (f && floatShown === f.session) return hideFloat();
  if (!f) {
    const whereName = onHost ? ws.main.name : "this Mac";
    f = {
      tool,
      session: new Session(onHost ? target : { kind: "local" }, floatBody, events, {
        key,
        owner: onHost ? ws.key : "local",
        label: `${tool.name} on ${whereName}`,
        command: tool.command,
      }),
    };
    floats.set(key, f);
  }
  f.tool = tool;
  showFloat(
    f.session,
    tool.name,
    f.session.target.kind === "host" ? `on ${f.session.target.host.name}` : "on this Mac",
    tool.key ? `⌘⌥${tool.key}` : "",
  );
}

// ---- scratch shell ----

/**
 * ⌘J: a throwaway local shell in a float, opened in the folder the current
 * terminal is in. Handy when the main shell is busy (say, running
 * `npm run tauri dev`) and you need a quick `git pull`. Closing it (⌘J,
 * ×, a click outside or `exit`) ends the shell.
 */
function toggleScratch(): void {
  if (scratch) return hideFloat();
  const from = focused?.visible ? focused : current?.main;
  // Only a local shell's folder means anything on this Mac.
  const cwd = from && from.target.kind === "local" ? from.commands.cwd : "";
  scratch = new Session({ kind: "local" }, floatBody, events, {
    key: "scratch",
    owner: current?.key ?? "local",
    label: "Scratch",
    cwd: cwd || undefined,
  });
  showFloat(scratch, "Scratch", cwd ? `in ${tildify(cwd)}` : "in your home folder", "⌘J closes it");
}

/** /Users/name/x as ~/x, for display. */
function tildify(path: string): string {
  return path.replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, "~");
}

function showFloat(s: Session, title: string, where: string, keyHint: string): void {
  if (floatShown && floatShown !== s) hideFloat(false);
  floatShown = s;
  document.getElementById("float-title")!.textContent = title;
  document.getElementById("float-where")!.textContent = where;
  document.getElementById("float-key")!.textContent = keyHint;
  floatEl.classList.toggle("scratch", s === scratch);
  document.getElementById("float-close")!.title = s === scratch ? "Close (ends the shell)" : "Hide (keeps running)";
  floatEl.hidden = false;
  s.show();
  s.start();
  paintLine(floatEl.querySelector(".beat-line")!, s.beat.current);
}

/** Hide the float; a tool keeps running for next time, the scratch shell ends. */
function hideFloat(refocus = true): void {
  if (!floatShown) return;
  find.forget(floatShown);
  floatShown.hide();
  if (floatShown === scratch) {
    scratch.dispose();
    scratch = null;
  }
  floatShown = null;
  floatEl.hidden = true;
  if (refocus) current?.main.focus();
}

document.getElementById("float-close")!.addEventListener("click", () => hideFloat());
document.getElementById("scratch-btn")!.addEventListener("click", toggleScratch);
// Clicking outside the card hides it too.
floatEl.addEventListener("mousedown", (e) => {
  if (e.target === floatEl) hideFloat();
});

// ---- keys ----

// Capture phase, so these never reach the terminal (and the shell).
window.addEventListener(
  "keydown",
  (e) => {
    if (!e.metaKey || e.ctrlKey) return;
    let handled = true;
    if (e.code === "KeyF" && !e.altKey && !e.shiftKey) {
      const s = focused?.visible ? focused : current?.main;
      if (s) find.open(s);
    } else if (e.code === "KeyB" && !e.altKey && !e.shiftKey) {
      toggleDrawer("bottom");
    } else if (e.code === "KeyJ" && !e.altKey && !e.shiftKey) {
      toggleScratch();
    } else if (e.code === "Backslash" && !e.altKey && !e.shiftKey) {
      toggleDrawer("right");
    } else if (e.altKey && /^Digit[1-9]$/.test(e.code)) {
      const tool = toolForKey(tools, Number(e.code.slice(5)));
      if (tool) toggleTool(tool);
    } else {
      handled = false;
    }
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  },
  true,
);

// ---- title bar ----

const titleName = document.getElementById("title-name")!;
const titleDetail = document.getElementById("title-detail")!;

/**
 * The bar above the terminal: what the visible session is doing (the running
 * command, or its name) and where (its folder, or the host). Like a Mac
 * window title, it also drags the window.
 */
function paintTitle(): void {
  const s = current?.main;
  if (!s) return;
  const c = s.commands;
  const name = s.running && c.phase === "running" && c.command ? c.command : s.name;
  const where =
    s.target.kind === "host" ? hostLabel(s.target.host) : c.cwd ? tildify(c.cwd) : "";
  if (titleName.textContent !== name) titleName.textContent = name;
  if (titleDetail.textContent !== where) titleDetail.textContent = where;
}

// Vibrancy (the frosted sidebar) only exists in the Mac app.
if ("__TAURI_INTERNALS__" in window && /Mac/.test(navigator.userAgent)) {
  document.documentElement.classList.add("vibrant");
}

// ---- the rest of the app ----

const find = new FindBar();
const awake = new KeepAwake();

// One timer drives every session's heartbeat, the Keep Awake "while
// running" mode and the sidebar's Connected rings.
window.setInterval(() => {
  let busy = false;
  for (const s of allSessions()) {
    s.beat.tick();
    if (s.running && s.commands.phase === "running") busy = true;
  }
  awake.setBusy(busy);
  paintTitle();
  for (const ws of workspaces.values()) {
    if (ws.main.target.kind === "host") status.setConnected(ws.key, ws.main.running);
  }
}, TICK_MS);

// Refit visible terminals whenever a pane changes size. Hidden ones are
// refitted when shown.
const resized = new ResizeObserver(refitAll);
for (const el of [mainPane, panes.bottom, panes.right, floatBody]) resized.observe(el);

// Host sidebar: clicking an entry switches the terminal to it.
const sidebar = new Sidebar({
  onSelect: open,
  onClose: close,
  onNewLocal: newLocal,
  onRender: () => status.repaint(),
  onHostsChanged: (hosts) => {
    status.setHosts(hosts);
    // A deleted host takes its session with it.
    const ids = new Set(hosts.map((h) => h.id));
    for (const key of [...workspaces.keys()]) if (!key.startsWith("local") && !ids.has(key)) close(key);
  },
});
// Hosts that need you float up, and notify when rackTTY is in the background.
const attention = new Attention(sidebar, (s) => s.visible);
// Live up/down badges for the saved hosts.
const status = new StatusPoller((id) => sidebar.badgeFor(id));
status.start();
new ImportDialog(
  () => sidebar.getHosts(),
  (hosts) => sidebar.addHosts(hosts),
);
new ToolsDialog(
  () => tools,
  (next) => {
    tools = next;
    saveTools(next);
  },
  toggleTool,
);
void sidebar.load();

// A page reload (in dev) leaves the previous page's shells running in the
// backend with no terminal attached. Clear them before starting fresh.
invoke("pty_kill_all")
  .catch(() => {})
  .finally(() => open({ kind: "local" }));
