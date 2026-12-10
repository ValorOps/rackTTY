// Heartbeat state machine (RKTTY-25). A pure function of the inputs below and
// the current time, kept free of DOM and Tauri imports so it can be unit
// tested with plain Node (see tests/beat.test.ts).

/** Output within this long counts as "producing output right now". */
export const ACTIVE_MS = 1000;
/** Silence while a command runs: amber after this long... */
export const QUIET_MS = 5000;
/** ...and red after this long. */
export const STUCK_MS = 30000;

/**
 * What the heartbeat line shows:
 * - idle:    at the shell prompt, nothing running
 * - active:  output arrived in the last second (the line pulses)
 * - busy:    a command runs and went quiet only briefly
 * - quiet:   a command runs but has printed nothing for QUIET_MS (amber)
 * - stuck:   ...for STUCK_MS (red)
 * - waiting: a password prompt is waiting for you
 * - passive: can't tell working from idle (no shell markers, or a
 *            full-screen / raw-mode program like vim, htop or ssh), so the
 *            line only reacts to output and never turns amber or red
 * - ended:   no session running
 */
export type Beat = "idle" | "active" | "busy" | "quiet" | "stuck" | "waiting" | "passive" | "ended";

/** The PTY's input mode from the backend (`null` when unknown). */
export type InputMode = "line" | "password" | "raw" | null;

export interface BeatInputs {
  /** A session is running. */
  alive: boolean;
  /** The shell sent OSC 133 markers in this session. */
  integrated: boolean;
  /** Shell phase from the markers. */
  phase: "unknown" | "prompt" | "running";
  inputMode: InputMode;
  /** The terminal is on the alternate screen (vim, htop, less, ...). */
  altScreen: boolean;
  /** Time of the last PTY output, and of the current command's start (0 = none). */
  lastOutputAt: number;
  commandStartedAt: number;
  now: number;
}

export function beat(i: BeatInputs): Beat {
  if (!i.alive) return "ended";
  // Echo off in line mode: someone is asking for a secret. This works even
  // without shell markers (ssh's own password prompt from the sidebar).
  if (i.inputMode === "password") return "waiting";

  const recent = i.now - i.lastOutputAt < ACTIVE_MS;

  if (i.integrated && i.phase === "prompt") return "idle";

  // Only a command we know is running, in a plain line-mode program, gets
  // the amber/red escalation. Everything else is output-only.
  const watched = i.integrated && i.phase === "running" && i.inputMode !== "raw" && !i.altScreen;
  if (!watched) return recent ? "active" : "passive";

  if (recent) return "active";
  // Silence is counted from the last output, or from the command's start if
  // it has printed nothing yet.
  const silentFor = i.now - Math.max(i.lastOutputAt, i.commandStartedAt);
  if (silentFor >= STUCK_MS) return "stuck";
  if (silentFor >= QUIET_MS) return "quiet";
  return "busy";
}

/** Milliseconds of silence to show in a tooltip. */
export function silentFor(i: BeatInputs): number {
  return Math.max(0, i.now - Math.max(i.lastOutputAt, i.commandStartedAt));
}
