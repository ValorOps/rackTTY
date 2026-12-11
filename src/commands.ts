import { Terminal } from "@xterm/xterm";
import { isInteractive } from "./interactive";

/**
 * Where the shell is, from its OSC 133 markers (see the zsh shim in
 * src-tauri/shell-integration/zsh/.zshenv):
 * - "unknown": no marker seen yet (shell still starting, or no integration,
 *   e.g. an ssh session started from the sidebar)
 * - "prompt": the shell is showing a prompt and waiting for a command line
 * - "running": a command line is executing
 */
export type Phase = "unknown" | "prompt" | "running";

/**
 * Follows the shell's command markers and the time of the last output for the
 * session. Call `reset()` when the session restarts.
 */
export class CommandTracker {
  /** True once any marker arrived: this session has shell integration. */
  integrated = false;
  phase: Phase = "unknown";
  /** Exit status of the last finished command, if the shell reported one. */
  lastExit: number | null = null;
  /** The running (or last) command line, when the shell reported it. */
  command = "";
  /** The running command is interactive (see interactive.ts). */
  interactive = false;
  /** performance.now() when the current command started (0 if none). */
  commandStartedAt = 0;
  /** performance.now() of the last chunk of output from the PTY. */
  lastOutputAt = 0;
  /** Called when a command finishes, with its exit status and how long it ran. */
  onFinish: ((exit: number | null, ms: number) => void) | null = null;
  /** The shell's current folder, from OSC 7 (empty until it reports one). */
  cwd = "";
  /** Called each time the shell shows a prompt. */
  onPrompt: (() => void) | null = null;

  constructor(term: Terminal) {
    // OSC 133 is "semantic prompt" marking. Returning true tells xterm.js the
    // sequence is handled; it draws nothing either way.
    term.parser.registerOscHandler(133, (data) => {
      this.onMarker(data);
      return true;
    });
    // OSC 7 "file://host/path": the folder the shell is in.
    term.parser.registerOscHandler(7, (data) => {
      const path = parseOsc7(data);
      if (path) this.cwd = path;
      return true;
    });
  }

  reset(): void {
    this.integrated = false;
    this.cwd = "";
    this.phase = "unknown";
    this.lastExit = null;
    this.command = "";
    this.interactive = false;
    this.commandStartedAt = 0;
    this.lastOutputAt = 0;
  }

  /** Call for every chunk of PTY output. */
  noteOutput(now = performance.now()): void {
    this.lastOutputAt = now;
  }

  /** `data` is what follows "133;", e.g. "A", "C;cmdline=ls -l" or "D;1". */
  private onMarker(data: string): void {
    const cut = data.indexOf(";");
    const kind = cut < 0 ? data : data.slice(0, cut);
    const arg = cut < 0 ? undefined : data.slice(cut + 1);
    this.integrated = true;
    switch (kind) {
      case "A": // prompt about to be drawn
      case "B": // prompt done, user typing (not sent by our zsh hooks)
        this.phase = "prompt";
        this.commandStartedAt = 0;
        this.interactive = false;
        if (kind === "A") this.onPrompt?.();
        break;
      case "C": // command started; our hooks add "cmdline=<the command line>"
        this.phase = "running";
        this.commandStartedAt = performance.now();
        this.command = arg?.startsWith("cmdline=") ? arg.slice("cmdline=".length) : "";
        this.interactive = isInteractive(this.command);
        break;
      case "D": {
        // command finished; arg is its exit status when known
        const code = Number.parseInt(arg ?? "", 10);
        this.lastExit = Number.isNaN(code) ? null : code;
        const started = this.commandStartedAt;
        this.phase = "prompt";
        this.commandStartedAt = 0;
        this.interactive = false;
        if (started) this.onFinish?.(this.lastExit, performance.now() - started);
        break;
      }
    }
  }
}

/** The path from an OSC 7 "file://host/path" (percent-escapes decoded). */
export function parseOsc7(data: string): string {
  const m = /^file:\/\/[^/]*(\/.*)$/.exec(data);
  if (!m) return "";
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1]; // a raw path with a stray %
  }
}
