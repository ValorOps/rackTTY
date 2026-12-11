import { Channel, invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Target } from "./sidebar";
import { hostLabel } from "./hosts";
import { CommandTracker } from "./commands";
import { BeatMonitor, BeatReading } from "./heartbeat";

export interface SessionEvents {
  /** The session's heartbeat changed. */
  onBeat: (s: Session, r: BeatReading) => void;
  /** A command finished, with its exit status and how long it ran. */
  onCommandFinished: (s: Session, exit: number | null, ms: number) => void;
}

/** The sidebar id for a target: "local" or the host's id. */
export function keyFor(target: Target): string {
  return target.kind === "local" ? (target.id ?? "local") : target.host.id;
}

/**
 * One terminal session (RKTTY-30): its own xterm.js instance in its own
 * element, its own command tracker and heartbeat, and the PTY it talks to.
 * Sessions keep running while hidden, so a long command on one host carries
 * on while you work on another.
 */
export class Session {
  readonly key: string;
  readonly el: HTMLElement;
  readonly term: Terminal;
  readonly commands: CommandTracker;
  readonly beat: BeatMonitor;
  private fit = new FitAddon();
  /** PTY session id while the shell runs, else null. */
  private ptyId: number | null = null;
  /**
   * Bumped on every (re)start. Channels from an earlier run can still deliver
   * (the old reader thread reports its exit after we kill it), so each
   * callback checks it still belongs to the current run.
   */
  private generation = 0;
  private starting = false;

  constructor(
    public target: Target,
    container: HTMLElement,
    private events: SessionEvents,
  ) {
    this.key = keyFor(target);
    this.el = document.createElement("div");
    this.el.className = "term";
    this.el.hidden = true;
    container.append(this.el);

    this.term = new Terminal({
      fontFamily: 'Menlo, Monaco, "SF Mono", "Courier New", monospace',
      fontSize: 13,
      cursorBlink: true,
      // Placeholder dark theme; real theming comes later.
      theme: { background: "#000000", foreground: "#cccccc", cursor: "#cccccc" },
    });
    // FitAddon computes rows/cols from the element's pixel size.
    this.term.loadAddon(this.fit);
    this.term.open(this.el);

    // Command start/finish markers from the shell integration (RKTTY-23).
    this.commands = new CommandTracker(this.term);
    this.commands.onFinish = (exit, ms) => this.events.onCommandFinished(this, exit, ms);
    this.beat = new BeatMonitor(
      this.term,
      this.commands,
      (r) => this.events.onBeat(this, r),
      target.kind === "host",
    );

    // Keystrokes (and pastes) go to this session's PTY as-is.
    this.term.onData((data) => {
      if (this.ptyId === null) return;
      invoke("pty_write", { id: this.ptyId, data }).catch((err) => console.error("pty_write", err));
    });
    // fit() fires onResize when rows/cols change; tell the PTY so programs reflow.
    this.term.onResize(({ rows, cols }) => {
      if (this.ptyId === null) return;
      invoke("pty_resize", { id: this.ptyId, rows, cols }).catch((err) => console.error("pty_resize", err));
    });
  }

  get running(): boolean {
    return this.ptyId !== null;
  }

  get name(): string {
    return this.target.kind === "local" ? (this.target.name ?? "Local shell") : this.target.host.name;
  }

  /** Make this the visible session. */
  show(): void {
    this.el.hidden = false;
    this.refit();
    this.term.focus();
  }

  hide(): void {
    this.el.hidden = true;
  }

  /** Match the terminal to its element's size. A hidden element has none, so skip. */
  refit(): void {
    if (!this.el.hidden) this.fit.fit();
  }

  /** Start the shell or ssh, unless it is already running or starting. */
  start(): void {
    if (this.running || this.starting) return;
    const gen = ++this.generation;
    this.starting = true;
    const target = this.target;

    this.term.reset(); // fresh screen and modes for the new run
    this.commands.reset();
    this.beat.setSession(null);
    if (target.kind === "host") {
      this.term.write(`\x1b[2mConnecting to ${target.host.name} (${hostLabel(target.host)})…\x1b[0m\r\n`);
    }

    // PTY output arrives as raw bytes. Writing a Uint8Array lets xterm.js do the
    // UTF-8 decoding, including characters split across two chunks.
    const onOutput = new Channel<ArrayBuffer | number[]>();
    onOutput.onmessage = (chunk) => {
      if (gen !== this.generation) return;
      this.commands.noteOutput();
      // Re-evaluate after xterm.js has parsed the chunk, so any OSC 133 marker
      // in it has updated the command state first.
      this.term.write(new Uint8Array(chunk), () => this.beat.render());
    };

    // When the session ends, say so and stop sending input to it.
    const onExit = new Channel<number | null>();
    onExit.onmessage = (code) => {
      if (gen !== this.generation) return;
      this.starting = false;
      this.ptyId = null;
      this.beat.setSession(null);
      const detail = code ? ` (exit code ${code})` : "";
      const what = target.kind === "host" ? `connection to ${target.host.name} closed` : "process exited";
      this.term.write(`\r\n\x1b[2m[${what}${detail}; click it in the sidebar to start again]\x1b[0m\r\n`);
    };

    const sshTarget =
      target.kind === "host"
        ? {
            host: target.host.host,
            port: target.host.port,
            user: target.host.user,
            integration: target.host.shellIntegration,
          }
        : null;
    invoke<number>("pty_spawn", {
      target: sshTarget,
      rows: this.term.rows,
      cols: this.term.cols,
      onOutput,
      onExit,
    })
      .then((id) => {
        if (gen !== this.generation) {
          // Closed while starting: don't leave the shell running unseen.
          void invoke("pty_kill", { id });
          return;
        }
        this.starting = false;
        this.ptyId = id;
        this.beat.setSession(id);
        // Catch a resize that happened while the session was starting.
        void invoke("pty_resize", { id, rows: this.term.rows, cols: this.term.cols });
      })
      .catch((err) => {
        if (gen !== this.generation) return;
        this.starting = false;
        this.term.writeln(`\x1b[31mFailed to start: ${err}\x1b[0m`);
      });
  }

  /** End the shell (if running) and free the terminal. */
  dispose(): void {
    this.generation++; // ignore anything the old run still sends
    if (this.ptyId !== null) void invoke("pty_kill", { id: this.ptyId });
    this.ptyId = null;
    this.beat.setSession(null);
    this.term.dispose();
    this.el.remove();
  }
}
