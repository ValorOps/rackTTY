import { invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { Beat, BeatInputs, InputMode, beat, looksLikeSecretPrompt, silentFor } from "./beat";
import { CommandTracker } from "./commands";

/** How often every session's heartbeat is re-evaluated and its PTY input mode read. */
export const TICK_MS = 250;

/** What a session's heartbeat shows right now, and the tooltip explaining it. */
export interface BeatReading {
  state: Beat;
  tooltip: string;
}

/**
 * One session's heartbeat (RKTTY-25/26, per session since RKTTY-30). It owns
 * no DOM: it works out the state and reports changes to `onChange`, which
 * paints the line on the pane edge (for the visible session) and the glow
 * around the host in the sidebar (for every session, RKTTY-31).
 */
export class BeatMonitor {
  private inputMode: InputMode = null;
  /** PTY session id while a session runs, else null. */
  private ptyId: number | null = null;
  private polling = false;
  current: BeatReading = { state: "ended", tooltip: describe("ended", null, null) };

  constructor(
    private term: Terminal,
    private commands: CommandTracker,
    private onChange: (r: BeatReading) => void,
    /** An SSH session (see `remote` in beat.ts). */
    private remote: boolean,
  ) {}

  /** Call when a session starts (its PTY id) or ends (null). */
  setSession(ptyId: number | null): void {
    this.ptyId = ptyId;
    this.inputMode = null;
    this.render();
  }

  /** Re-evaluate now, e.g. right after output arrived. */
  render(): void {
    const inputs = this.inputs();
    const state = beat(inputs);
    const tooltip = describe(state, inputs, this.commands.lastExit);
    if (state === this.current.state && tooltip === this.current.tooltip) return;
    this.current = { state, tooltip };
    this.onChange(this.current);
  }

  /** Called every TICK_MS by the app. */
  tick(): void {
    this.render();
    // Read the PTY's termios for password / raw detection. Skip a round if the
    // previous call hasn't answered yet.
    const id = this.ptyId;
    if (id === null || this.polling) return;
    this.polling = true;
    invoke<InputMode>("pty_input_mode", { id })
      .then((mode) => {
        if (this.ptyId !== id) return; // session changed meanwhile
        this.inputMode = mode;
        this.render();
      })
      .catch(() => {})
      .finally(() => (this.polling = false));
  }

  /** The text on the cursor's line up to the cursor. */
  /** Text on the cursor's line, left of the cursor. */
  beforeCursor(): string {
    const buf = this.term.buffer.active;
    const line = buf.getLine(buf.baseY + buf.cursorY);
    return line ? line.translateToString(false, 0, buf.cursorX) : "";
  }

  private inputs(): BeatInputs {
    return {
      alive: this.ptyId !== null,
      integrated: this.commands.integrated,
      phase: this.commands.phase,
      inputMode: this.inputMode,
      altScreen: this.term.buffer.active.type === "alternate",
      remote: this.remote,
      interactive: this.commands.interactive,
      secretPrompt: this.commands.phase === "running" && looksLikeSecretPrompt(this.beforeCursor()),
      lastOutputAt: this.commands.lastOutputAt,
      commandStartedAt: this.commands.commandStartedAt,
      now: performance.now(),
    };
  }
}

/**
 * The heartbeat line (RKTTY-26): a thin bar on the terminal pane's top edge
 * showing the visible session's heartbeat. It sits in the terminal's padding,
 * outside the character grid, so it never covers text.
 */
export function paintLine(el: HTMLElement, r: BeatReading | null): void {
  for (const c of [...el.classList]) if (c.startsWith("beat-") && c !== "beat-line") el.classList.remove(c);
  el.classList.add(`beat-${r?.state ?? "ended"}`);
  el.title = r?.tooltip ?? "";
}

function seconds(ms: number): string {
  const s = Math.floor(ms / 1000);
  return s < 120 ? `${s} s` : `${Math.floor(s / 60)} min`;
}

/** Tooltip text: what the line means right now. */
function describe(state: Beat, i: BeatInputs | null, lastExit: number | null): string {
  switch (state) {
    case "ended":
      return "No session running";
    case "idle":
      return lastExit === null ? "At the prompt" : `At the prompt (last command exited ${lastExit})`;
    case "active":
      return "Producing output";
    case "busy":
      return "Command running";
    case "quiet":
      return `Command running, no output for ${seconds(silentFor(i!))}`;
    case "stuck":
      return `Command running, no output for ${seconds(silentFor(i!))}. It may be stuck`;
    case "waiting":
      return "Waiting for a password";
    case "passive":
      return i?.integrated
        ? "Interactive program (activity shown from output only)"
        : "No shell integration here (activity shown from output only)";
  }
}
