import { Channel, invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Target } from "./sidebar";
import { hostLabel } from "./hosts";
import { CommandTracker } from "./commands";
import { BeatMonitor, BeatReading } from "./heartbeat";
import { looksLikeSecretPrompt } from "./beat";

export interface SessionEvents {
  /** The session's heartbeat changed. */
  onBeat: (s: Session, r: BeatReading) => void;
  /** A command finished, with its exit status and how long it ran. */
  onCommandFinished: (s: Session, exit: number | null, ms: number) => void;
  /** The terminal got keyboard focus. */
  onFocus?: (s: Session) => void;
  /** The shell or ssh exited. */
  onExit?: (s: Session) => void;
}

export interface SessionOptions {
  /** Unique key; defaults to the sidebar id (`keyFor`). Drawers and floats set their own. */
  key?: string;
  /** Sidebar entry this session belongs to; defaults to the key. */
  owner?: string;
  /** Name in notifications; defaults to the target's name. */
  label?: string;
  /** Typed at the first prompt (drawers and tool floats, RKTTY-45/47). */
  command?: string;
  /** Folder a local shell starts in (the scratch shell). */
  cwd?: string;
}

/**
 * "Quiet native Mac" colors: a soft charcoal background that matches the
 * window, gentle ANSI colors, and Apple's system blue for the cursor.
 */
const THEME = {
  background: "#1c1c1e",
  foreground: "#e5e5e7",
  cursor: "#0a84ff",
  cursorAccent: "#1c1c1e",
  selectionBackground: "#3a4a63",
  black: "#2c2c2e",
  red: "#ff6961",
  green: "#63d17f",
  yellow: "#f2c55c",
  blue: "#5aa9ff",
  magenta: "#c38bef",
  cyan: "#5fd4d8",
  white: "#d1d1d6",
  brightBlack: "#6e6e73",
  brightRed: "#ff8a84",
  brightGreen: "#86e29b",
  brightYellow: "#ffd97a",
  brightBlue: "#82bfff",
  brightMagenta: "#d6aaf7",
  brightCyan: "#86e5e8",
  brightWhite: "#f5f5f7",
};

/** With no shell integration there's no prompt marker: type the command once
 * output has been quiet this long. */
const COMMAND_QUIET_MS = 1500;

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
  readonly owner: string;
  readonly el: HTMLElement;
  readonly search = new SearchAddon();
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
  /** Command still to type for this run (see SessionOptions.command). */
  private pending = "";
  private pendingTimer: number | undefined;

  constructor(
    public target: Target,
    container: HTMLElement,
    private events: SessionEvents,
    private opts: SessionOptions = {},
  ) {
    this.key = opts.key ?? keyFor(target);
    this.owner = opts.owner ?? this.key;
    this.el = document.createElement("div");
    this.el.className = "term";
    this.el.hidden = true;
    container.append(this.el);

    this.term = new Terminal({
      fontFamily: '"SF Mono", SFMono-Regular, Menlo, Monaco, monospace',
      fontSize: 13,
      lineHeight: 1.15,
      cursorBlink: true,
      // Search highlights (RKTTY-41) use the decoration API.
      allowProposedApi: true,
      theme: THEME,
    });
    // FitAddon computes rows/cols from the element's pixel size.
    this.term.loadAddon(this.fit);
    this.term.loadAddon(this.search);
    this.term.open(this.el);
    this.term.textarea?.addEventListener("focus", () => this.events.onFocus?.(this));

    // Command start/finish markers from the shell integration (RKTTY-23).
    this.commands = new CommandTracker(this.term);
    this.commands.onFinish = (exit, ms) => this.events.onCommandFinished(this, exit, ms);
    this.commands.onPrompt = () => this.typePending();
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
    if (this.opts.label) return this.opts.label;
    return this.target.kind === "local" ? (this.target.name ?? "Local shell") : this.target.host.name;
  }

  get visible(): boolean {
    return !this.el.hidden && this.el.isConnected && !!this.el.offsetParent;
  }

  /** Make this the visible session in its pane. */
  show(focus = true): void {
    this.el.hidden = false;
    this.refit();
    if (focus) this.term.focus();
  }

  focus(): void {
    this.term.focus();
  }

  /** Type the pending command (once), when the shell is ready for it. */
  private typePending(): void {
    window.clearTimeout(this.pendingTimer);
    if (!this.pending || this.ptyId === null) return;
    const cmd = this.pending;
    this.pending = "";
    void invoke("pty_write", { id: this.ptyId, data: `${cmd}\r` });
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
    this.pending = this.opts.command?.trim() ?? "";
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
      // A host without shell integration sends no prompt marker: type the
      // command once output goes quiet instead, unless it's asking for a
      // password (ssh's own prompt, before the login shell starts).
      if (this.pending && target.kind === "host" && !target.host.shellIntegration) {
        window.clearTimeout(this.pendingTimer);
        this.pendingTimer = window.setTimeout(() => {
          if (gen !== this.generation) return;
          if (looksLikeSecretPrompt(this.beat.beforeCursor()) || /\(yes\/no[^)]*\)\?\s*$/.test(this.beat.beforeCursor())) return;
          this.typePending();
        }, COMMAND_QUIET_MS);
      }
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
      this.events.onExit?.(this);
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
      cwd: this.opts.cwd ?? null,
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
    window.clearTimeout(this.pendingTimer);
    if (this.ptyId !== null) void invoke("pty_kill", { id: this.ptyId });
    this.ptyId = null;
    this.beat.setSession(null);
    this.term.dispose();
    this.el.remove();
  }
}
