import { Channel, invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Sidebar } from "./sidebar";
import { StatusPoller } from "./status";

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

// PTY output arrives as raw bytes. Writing a Uint8Array lets xterm.js do the
// UTF-8 decoding, including characters split across two chunks.
const onOutput = new Channel<ArrayBuffer | number[]>();
onOutput.onmessage = (chunk) => {
  term.write(chunk instanceof ArrayBuffer ? new Uint8Array(chunk) : new Uint8Array(chunk));
};

let running = false;

// When the shell exits, say so and stop sending input to it.
const onExit = new Channel<number | null>();
onExit.onmessage = (code) => {
  running = false;
  const detail = code ? ` (exit code ${code})` : "";
  term.write(`\r\n\x1b[2m[process exited${detail}]\x1b[0m\r\n`);
};

// Keystrokes (and pastes) go to the shell as-is.
term.onData((data) => {
  if (!running) return;
  invoke("pty_write", { data }).catch((err) => console.error("pty_write", err));
});

// fit() fires onResize when rows/cols change; tell the PTY so programs reflow.
term.onResize(({ rows, cols }) => {
  if (!running) return;
  invoke("pty_resize", { rows, cols }).catch((err) => console.error("pty_resize", err));
});

invoke<number>("pty_spawn", { rows: term.rows, cols: term.cols, onOutput, onExit })
  .then(() => {
    running = true;
    // Catch a resize that happened while the shell was starting.
    invoke("pty_resize", { rows: term.rows, cols: term.cols });
  })
  .catch((err) => term.writeln(`\x1b[31mFailed to start shell: ${err}\x1b[0m`));

// Host sidebar. Connecting to a host comes in RKTTY-19; for now a click
// only highlights the entry.
const sidebar = new Sidebar({
  onSelect: (target) => sidebar.setActive(target.kind === "local" ? "local" : target.host.id),
  onHostsChanged: (hosts) => status.setHosts(hosts),
});
// Live up/down badges for the saved hosts.
const status = new StatusPoller((id) => sidebar.badgeFor(id));
status.start();
sidebar.load();
