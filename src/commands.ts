import { Terminal } from "@xterm/xterm";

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
  /** performance.now() when the current command started (0 if none). */
  commandStartedAt = 0;
  /** performance.now() of the last chunk of output from the PTY. */
  lastOutputAt = 0;
  /** Called when a command finishes, with its exit status and how long it ran. */
  onFinish: ((exit: number | null, ms: number) => void) | null = null;

  constructor(term: Terminal) {
    // OSC 133 is "semantic prompt" marking. Returning true tells xterm.js the
    // sequence is handled; it draws nothing either way.
    term.parser.registerOscHandler(133, (data) => {
      this.onMarker(data);
      return true;
    });
  }

  reset(): void {
    this.integrated = false;
    this.phase = "unknown";
    this.lastExit = null;
    this.commandStartedAt = 0;
    this.lastOutputAt = 0;
  }

  /** Call for every chunk of PTY output. */
  noteOutput(now = performance.now()): void {
    this.lastOutputAt = now;
  }

  /** `data` is what follows "133;", e.g. "A", "C" or "D;1". */
  private onMarker(data: string): void {
    const [kind, arg] = data.split(";");
    this.integrated = true;
    switch (kind) {
      case "A": // prompt about to be drawn
      case "B": // prompt done, user typing (not sent by our zsh hooks)
        this.phase = "prompt";
        this.commandStartedAt = 0;
        break;
      case "C": // command started
        this.phase = "running";
        this.commandStartedAt = performance.now();
        break;
      case "D": {
        // command finished; arg is its exit status when known
        const code = Number.parseInt(arg ?? "", 10);
        this.lastExit = Number.isNaN(code) ? null : code;
        const started = this.commandStartedAt;
        this.phase = "prompt";
        this.commandStartedAt = 0;
        if (started) this.onFinish?.(this.lastExit, performance.now() - started);
        break;
      }
    }
  }
}
