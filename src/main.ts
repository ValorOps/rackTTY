import { Channel, invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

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

// Keystrokes (and pastes) go to the shell as-is.
term.onData((data) => {
  invoke("pty_write", { data }).catch((err) => console.error("pty_write", err));
});

invoke<number>("pty_spawn", { rows: term.rows, cols: term.cols, onOutput }).catch((err) =>
  term.writeln(`\x1b[31mFailed to start shell: ${err}\x1b[0m`),
);
