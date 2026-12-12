import { invoke } from "@tauri-apps/api/core";
import "@xterm/xterm/css/xterm.css";
import { Sidebar, Target, tildify } from "./sidebar";
import { StatusPoller } from "./status";
import { BeatReading, TICK_MS, paintLine } from "./heartbeat";
import { Session, SessionEvents, keyFor } from "./session";
import { Attention } from "./attention";
import { FindBar } from "./find";
import { KeepAwake } from "./awake";
import { Tool, ToolsDialog, loadTools, saveTools, toolForKey } from "./tools";
import { ImportDialog } from "./importer";
import { hostLabel } from "./hosts";
import { PaneEvents, PaneView, SIDES, Side, SplitDir, Tiles, Workspace, makeFloating, parking, unfloat } from "./panes";
import { MenuItem, showMenu } from "./menu";

const tilesEl = document.getElementById("tiles")!;
const floatingLayer = document.getElementById("floating-panes")!;
const floatEl = document.getElementById("float")!;
const floatBody = document.getElementById("float-body")!;

/** Open workspaces by sidebar id ("local", "local-2" or a host id). */
const workspaces = new Map<string, Workspace>();
/** The pane the sidebar opens things in: the last one clicked or typed in. */
let focusedPane: PaneView;
/** The workspace in the focused pane. */
let current: Workspace | null = null;
/** Floating panes, in stacking order (last is on top). */
const floatingPanes: PaneView[] = [];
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

function allPanes(): PaneView[] {
  return [...tiles.panes(), ...floatingPanes];
}

const events: SessionEvents = {
  onBeat: (s, r) => {
    const ws = workspaces.get(s.owner);
    // Every main session lights up its entry in the sidebar (RKTTY-31).
    if (ws?.main === s) sidebar.setGlow(s.key, r);
    paintOwnLine(s, r);
    attention.onBeat(s, r);
  },
  onCommandFinished: (s, exit, ms) => attention.onCommandFinished(s, exit, ms),
  onFocus: (s) => {
    if (focused !== s && find.isOpen) find.close();
    focused = s;
    const pane = workspaces.get(s.owner)?.pane;
    if (pane && paneHas(pane, s)) focusPane(pane, false);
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

function paneHas(p: PaneView, s: Session): boolean {
  return !!p.ws && (p.ws.main === s || Object.values(p.ws.drawers).includes(s));
}

/** Each pane, drawer and float has its own heartbeat line. */
function paintOwnLine(s: Session, r: BeatReading): void {
  if (!s.visible) return;
  const el =
    s.el.parentElement === floatBody
      ? floatEl.querySelector<HTMLElement>(".beat-line")
      : (workspaces.get(s.owner)?.pane?.lineFor(s) ?? null);
  if (el) paintLine(el, r);
}

// ---- panes ----

const paneEvents: PaneEvents = {
  onFocus: (p) => focusPane(p, false),
  onClose: (p) => closePane(p),
  onSplit: (p, dir) => {
    focusPane(p, false);
    newLocal(dir);
  },
  onToggleFloat: (p) => toggleFloat(p),
};

const tiles = new Tiles(tilesEl, (focusedPane = new PaneView(paneEvents)));
focusedPane.setFocused(true);

/** Make a pane the one the sidebar and the hotkeys act on. */
function focusPane(p: PaneView, giveKeyboard = true): void {
  if (focusedPane !== p) {
    focusedPane.setFocused(false);
    focusedPane = p;
    p.setFocused(true);
  }
  if (p.floating) {
    // Bring it to the front.
    const i = floatingPanes.indexOf(p);
    if (i >= 0 && i !== floatingPanes.length - 1) {
      floatingPanes.splice(i, 1);
      floatingPanes.push(p);
      floatingLayer.append(p.el);
    }
  }
  current = p.ws;
  syncSidebar();
  if (p.ws) {
    attention.visited(p.ws.main);
    paintLine(p.line, p.ws.main.beat.current);
    if (giveKeyboard) p.ws.main.focus();
  }
  paintTitles();
}

function syncSidebar(): void {
  if (current) sidebar.setActive(current.key);
  sidebar.setShown(allPanes().flatMap((p) => (p.ws && p !== focusedPane ? [p.ws.key] : [])));
}

function getWorkspace(target: Target): Workspace {
  const key = keyFor(target);
  let ws = workspaces.get(key);
  if (!ws) {
    ws = {
      key,
      main: new Session(target, parking, events),
      drawers: {},
      open: { bottom: false, right: false },
      laidOut: false,
      pane: null,
    };
    workspaces.set(key, ws);
  } else if (!ws.main.running) {
    // Reconnecting after the session ended: pick up any edit to the host.
    ws.main.target = target;
  }
  return ws;
}

type Where = "here" | SplitDir | "float";

/**
 * Show the workspace for a sidebar entry, starting it if needed: in the
 * focused pane ("here"), in a new pane split off it, or in a floating pane.
 * Other workspaces keep running in the background (RKTTY-30).
 */
function open(target: Target, where: Where = "here"): void {
  const ws = getWorkspace(target);
  if (where === "here") {
    if (ws.pane) {
      // Already on screen somewhere: go there.
      focusPane(ws.pane);
    } else {
      // A tool float belongs to the workspace you left; the scratch shell stays.
      if (floatShown !== scratch) hideFloat(false);
      focusedPane.attach(ws);
      focusPane(focusedPane);
    }
  } else {
    // Moving it out of another pane: that pane closes if it would be empty.
    const old = ws.pane;
    if (old) {
      old.detach();
      if (!closePaneIfEmpty(old)) refillPane(old);
    }
    const p = new PaneView(paneEvents);
    observe(p);
    if (where === "float") {
      makeFloating(p, floatingLayer, floatingPanes.length);
      floatingPanes.push(p);
    } else {
      // Split the focused tiled pane (a floating one can't be split).
      const base = focusedPane.floating ? (tiles.panes().slice(-1)[0] ?? focusedPane) : focusedPane;
      tiles.split(base, p, where);
    }
    p.attach(ws);
    focusPane(p);
  }
  ws.main.start(); // no-op while it is running
  if (!ws.laidOut) {
    ws.laidOut = true;
    // Per-host layout (RKTTY-46): drawers marked "open on connect".
    const layout = target.kind === "host" ? target.host.layout : null;
    for (const side of SIDES) if (layout?.[side]?.open) setDrawer(ws, side, true, false);
  }
  requestAnimationFrame(refitAll);
}

/** Close a floating or extra tiled pane once nothing is in it. */
function closePaneIfEmpty(p: PaneView): boolean {
  if (p.ws) return false;
  return removePane(p);
}

function removePane(p: PaneView): boolean {
  if (p.floating) {
    floatingPanes.splice(floatingPanes.indexOf(p), 1);
    p.el.remove();
  } else if (!tiles.remove(p)) {
    return false; // the last tiled pane stays
  }
  resized.unobserve(p.body);
  if (focusedPane === p) focusPane(tiles.panes()[0]);
  else syncSidebar();
  requestAnimationFrame(refitAll);
  return true;
}

/** Give an empty pane something to show: a background workspace, or the local shell. */
function refillPane(p: PaneView): void {
  const next = [...workspaces.values()].find((w) => !w.pane);
  if (next) p.attach(next);
  else {
    const was = focusedPane;
    focusedPane = p;
    open({ kind: "local" });
    if (was !== p && allPanes().includes(was)) focusPane(was, false);
  }
}

/** The × on a pane's title bar: its workspace keeps running in the background. */
function closePane(p: PaneView): void {
  if (!p.floating && tiles.panes().length === 1) return;
  if (p.ws) for (const s of [p.ws.main, ...Object.values(p.ws.drawers)]) if (s) find.forget(s);
  p.detach();
  removePane(p);
}

/** Float a tiled pane, or dock a floating one to the right of the focused tiles. */
function toggleFloat(p: PaneView): void {
  if (p.floating) {
    floatingPanes.splice(floatingPanes.indexOf(p), 1);
    unfloat(p);
    const base = tiles.panes().slice(-1)[0];
    tiles.split(base, p, "right");
  } else {
    if (tiles.panes().length === 1) {
      // The last tiled pane can't leave; float its workspace in a new pane.
      if (p.ws) open(p.ws.main.target, "float");
      return;
    }
    tiles.remove(p);
    makeFloating(p, floatingLayer, floatingPanes.length);
    floatingPanes.push(p);
  }
  focusPane(p);
  requestAnimationFrame(refitAll);
}

function refitAll(): void {
  for (const p of allPanes()) p.refit();
  floatShown?.refit();
}

/** Close a workspace from the sidebar: ends its sessions. */
function close(key: string): void {
  const ws = workspaces.get(key);
  if (!ws) return;
  const pane = ws.pane;
  pane?.detach();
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
  else if (key === "local") sidebar.setFolder(key, "");
  sidebar.setGlow(key, null);
  status.setConnected(key, false);
  attention.forget(key);
  if (pane && !closePaneIfEmpty(pane)) {
    refillPane(pane);
    if (pane === focusedPane) focusPane(pane);
  }
  if (focusedPane === pane || !current || current === ws) {
    current = focusedPane.ws;
    syncSidebar();
  }
}

/** The sidebar's + on Workspaces (or ⌘D / ⌘⇧D): open another local
 * session, numbered with the lowest free number ("Local shell 2", 3...). */
function newLocal(where: Where = "here"): void {
  let n = 2;
  while (workspaces.has(`local-${n}`)) n++;
  const id = `local-${n}`;
  const name = `Local shell ${n}`;
  sidebar.addLocal(id, name);
  open({ kind: "local", id, name }, where);
}

/** Right-click on a sidebar entry. */
function entryMenu(target: Target, x: number, y: number): void {
  const key = keyFor(target);
  const ws = workspaces.get(key);
  const items: MenuItem[] = [
    { label: ws?.pane ? "Show" : "Open", action: () => open(target) },
    { label: "Open in Split Right", action: () => open(target, "right") },
    { label: "Open in Split Down", action: () => open(target, "down") },
    { label: "Open in Floating Pane", action: () => open(target, "float") },
  ];
  if (ws?.pane) items.push("-", { label: "Close Pane", action: () => closePane(ws.pane!), disabled: !ws.pane.floating && tiles.panes().length === 1 });
  if (ws || target.kind === "host") items.push("-");
  if (ws) items.push({ label: "End Session", action: () => close(key) });
  if (target.kind === "host") items.push({ label: "Edit Host…", action: () => sidebar.editHost(target.host.id) });
  showMenu(x, y, items);
}

// ---- drawers (RKTTY-45) ----

/** The drawer's session, created on first open from the host's layout. */
function drawerSession(ws: Workspace, side: Side): Session {
  let d = ws.drawers[side];
  if (d) return d;
  const target = ws.main.target;
  const spec = target.kind === "host" ? target.host.layout?.[side] : null;
  const onHost = !!spec?.onHost && target.kind === "host";
  d = new Session(onHost ? target : { kind: "local" }, parking, events, {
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
  if (on) d?.start();
  if (!ws.pane) return;
  // Show the drawer first: a terminal in a hidden pane can't take focus.
  ws.pane.layout();
  if (on && d) {
    if (focus) d.focus();
  } else if (d) {
    find.forget(d);
    if (focused === d) ws.main.focus();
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
    } else if (e.code === "KeyD" && !e.altKey) {
      // ⌘D: a new local shell in a pane to the right; ⌘⇧D: below.
      newLocal(e.shiftKey ? "down" : "right");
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

// ---- title bars ----

/** The local shell's name ("zsh"), shown while a local pane is idle. */
let shellName = "zsh";
invoke<string>("shell_name").then(
  (n) => {
    shellName = n;
    paintTitles();
  },
  () => {},
);

/**
 * Each pane's title bar, like a Mac terminal tab: what is running (the
 * command, or the shell while idle; a host's name) and where (the folder, or
 * the host). Local shells' sidebar entries follow their folder too. Along the
 * top edge of the window the title bar also drags the window.
 */
function paintTitles(): void {
  for (const ws of workspaces.values()) {
    const s = ws.main;
    if (s.target.kind === "local" && s.commands.cwd) sidebar.setFolder(ws.key, s.commands.cwd);
  }
  for (const p of allPanes()) {
    const s = p.ws?.main;
    if (!s) continue;
    const c = s.commands;
    const local = s.target.kind === "local";
    const idle = local ? shellName : s.name;
    const name = s.running && c.phase === "running" && c.command ? c.command : idle;
    const where = s.target.kind === "host" ? hostLabel(s.target.host) : c.cwd ? tildify(c.cwd) : "";
    p.setTitle(name, where);
  }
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
  paintTitles();
  for (const ws of workspaces.values()) {
    if (ws.main.target.kind === "host") status.setConnected(ws.key, ws.main.running);
  }
}, TICK_MS);

// Refit visible terminals whenever a pane changes size. Hidden ones are
// refitted when shown.
const resized = new ResizeObserver(() => requestAnimationFrame(refitAll));
function observe(p: PaneView): void {
  resized.observe(p.body);
}
for (const p of tiles.panes()) observe(p);
resized.observe(floatBody);

// Host sidebar: clicking an entry switches the terminal to it.
const sidebar = new Sidebar({
  onSelect: open,
  onClose: close,
  onNewLocal: () => newLocal(),
  onContextMenu: entryMenu,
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
