import { invoke } from "@tauri-apps/api/core";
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
term.writeln("rackTTY: xterm.js renders. Typing echoes locally until the PTY is wired up (RKTTY-5).");

// Start the shell on a PTY sized to the terminal. Output isn't streamed yet.
invoke<number>("pty_spawn", { rows: term.rows, cols: term.cols })
  .then((pid) => term.writeln(`Shell started on a PTY (pid ${pid}).`))
  .catch((err) => term.writeln(`Failed to start shell: ${err}`))
  .finally(() => term.write("$ "));

// Temporary local echo to prove input + rendering work. Replaced in RKTTY-5.
term.onData((data) => {
  for (const ch of data) {
    if (ch === "\r") term.write("\r\n$ ");
    else if (ch === "\x7f") term.write("\b \b");
    else if (ch >= " ") term.write(ch);
  }
});
