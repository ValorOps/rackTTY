import { Channel, invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Sidebar, Target } from "./sidebar";
import { hostLabel } from "./hosts";
import { StatusPoller } from "./status";
import { CommandTracker } from "./commands";
import { Heartbeat } from "./heartbeat";

const container = document.getElementById("terminal")!;

const term = new Terminal({
  fontFamily: 'Menlo, Monaco, "SF Mono", "Courier New", monospace',
  fontSize: 13,
  cursorBlink: true,
  // Placeholder dark theme; real theming comes later.
  theme: { background: "#000000", foreground: "#cccccc", cursor: "#cccccc" },
});

// FitAddon computes rows/cols from the container's pixel size.
const fit = new FitAddon();
term.loadAddon(fit);
term.open(container);
fit.fit();

// Refit whenever the container changes size (window resize, later split panes).
new ResizeObserver(() => fit.fit()).observe(container);
term.focus();

// Command start/finish markers from the shell integration (RKTTY-23).
const commands = new CommandTracker(term);
// The line on the pane's top edge showing working / quiet / stuck (RKTTY-26).
const heartbeat = new Heartbeat(document.getElementById("heartbeat")!, term, commands);

let running = false;
/**
 * Bumped on every new session. Channels from an earlier session can still
 * deliver (the old reader thread reports its exit after we kill it), so each
 * callback checks it still belongs to the current session.
 */
let generation = 0;
/** Sidebar id of the current session ("local" or a host id). */
let activeId = "";

/** Start (or switch to) a session: the local shell or ssh to a saved host. */
function connect(target: Target): void {
  const id = target.kind === "local" ? "local" : target.host.id;
  // Clicking the session that is already running just returns to it.
  if (id === activeId && running) {
    term.focus();
    return;
  }
  const gen = ++generation;
  running = false;
  activeId = id;
  sidebar.setActive(id);

  term.reset(); // fresh screen and modes for the new session
  commands.reset();
  heartbeat.setAlive(false);
  if (target.kind === "host") {
    term.write(`\x1b[2mConnecting to ${target.host.name} (${hostLabel(target.host)})…\x1b[0m\r\n`);
  }

  // PTY output arrives as raw bytes. Writing a Uint8Array lets xterm.js do the
  // UTF-8 decoding, including characters split across two chunks.
  const onOutput = new Channel<ArrayBuffer | number[]>();
  onOutput.onmessage = (chunk) => {
    if (gen !== generation) return;
    commands.noteOutput();
    // Render after xterm.js has parsed the chunk, so any OSC 133 marker in it
    // has updated the command state first.
    term.write(new Uint8Array(chunk), () => heartbeat.render());
  };

  // When the session ends, say so and stop sending input to it.
  const onExit = new Channel<number | null>();
  onExit.onmessage = (code) => {
    if (gen !== generation) return;
    running = false;
    heartbeat.setAlive(false);
    const detail = code ? ` (exit code ${code})` : "";
    const what = target.kind === "host" ? `connection to ${target.host.name} closed` : "process exited";
    term.write(`\r\n\x1b[2m[${what}${detail}; click an entry in the sidebar to start again]\x1b[0m\r\n`);
  };

  const sshTarget =
    target.kind === "host"
      ? { host: target.host.host, port: target.host.port, user: target.host.user }
      : null;
  invoke<number>("pty_spawn", { target: sshTarget, rows: term.rows, cols: term.cols, onOutput, onExit })
    .then(() => {
      if (gen !== generation) return;
      running = true;
      heartbeat.setAlive(true);
      // Catch a resize that happened while the session was starting.
      invoke("pty_resize", { rows: term.rows, cols: term.cols });
    })
    .catch((err) => {
      if (gen === generation) term.writeln(`\x1b[31mFailed to start: ${err}\x1b[0m`);
    });
  term.focus();
}

// Keystrokes (and pastes) go to the running session as-is.
term.onData((data) => {
  if (!running) return;
  invoke("pty_write", { data }).catch((err) => console.error("pty_write", err));
});

// fit() fires onResize when rows/cols change; tell the PTY so programs reflow.
term.onResize(({ rows, cols }) => {
  if (!running) return;
  invoke("pty_resize", { rows, cols }).catch((err) => console.error("pty_resize", err));
});

// Host sidebar: clicking an entry switches the terminal to it.
const sidebar = new Sidebar({
  onSelect: connect,
  onHostsChanged: (hosts) => status.setHosts(hosts),
});
// Live up/down badges for the saved hosts.
const status = new StatusPoller((id) => sidebar.badgeFor(id));
status.start();
sidebar.load();

connect({ kind: "local" });
