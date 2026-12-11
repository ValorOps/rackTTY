import { invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { Beat, BeatInputs, InputMode, beat, silentFor } from "./beat";
import { CommandTracker } from "./commands";

/** How often the line is re-evaluated and the PTY's input mode is read. */
const TICK_MS = 250;

/**
 * The heartbeat line (RKTTY-26): a thin bar on the terminal pane's top edge
 * whose color and pulse show what the session is doing. It sits in the
 * terminal's padding, outside the character grid, so it never covers text.
 */
export class Heartbeat {
  private inputMode: InputMode = null;
  private alive = false;
  private polling = false;
  private shown: Beat | null = null;

  constructor(
    private el: HTMLElement,
    private term: Terminal,
    private commands: CommandTracker,
  ) {
    window.setInterval(() => this.tick(), TICK_MS);
    this.render();
  }

  /** Call when a session starts (true) or ends (false). */
  setAlive(alive: boolean): void {
    this.alive = alive;
    this.inputMode = null;
    this.render();
  }

  /** Re-evaluate now, e.g. right after output arrived. */
  render(): void {
    const inputs = this.inputs();
    const state = beat(inputs);
    if (state !== this.shown) {
      this.el.className = `beat-${state}`;
      this.shown = state;
    }
    this.el.title = describe(state, inputs, this.commands.lastExit);
  }

  private inputs(): BeatInputs {
    return {
      alive: this.alive,
      integrated: this.commands.integrated,
      phase: this.commands.phase,
      inputMode: this.inputMode,
      altScreen: this.term.buffer.active.type === "alternate",
      lastOutputAt: this.commands.lastOutputAt,
      commandStartedAt: this.commands.commandStartedAt,
      now: performance.now(),
    };
  }

  private tick(): void {
    this.render();
    // Read the PTY's termios for password / raw detection. Skip a round if the
    // previous call hasn't answered yet.
    if (!this.alive || this.polling) return;
    this.polling = true;
    invoke<InputMode>("pty_input_mode")
      .then((mode) => {
        if (!this.alive) return;
        this.inputMode = mode;
        this.render();
      })
      .catch(() => {})
      .finally(() => (this.polling = false));
  }
}

function seconds(ms: number): string {
  const s = Math.floor(ms / 1000);
  return s < 120 ? `${s} s` : `${Math.floor(s / 60)} min`;
}

/** Tooltip text: what the line means right now. */
function describe(state: Beat, i: BeatInputs, lastExit: number | null): string {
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
      return `Command running, no output for ${seconds(silentFor(i))}`;
    case "stuck":
      return `Command running, no output for ${seconds(silentFor(i))}. It may be stuck`;
    case "waiting":
      return "Waiting for a password";
    case "passive":
      return i.integrated
        ? "Interactive program (activity shown from output only)"
        : "No shell integration here (activity shown from output only)";
  }
}
