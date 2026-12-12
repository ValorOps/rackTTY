import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { Beat } from "./beat";
import { BeatReading } from "./heartbeat";
import { Session } from "./session";
import { Sidebar } from "./sidebar";
import { settings } from "./settings";

/** A command that ran at least this long gets a notice when it finishes. */
export const LONG_COMMAND_MS = 10_000;

/** Heartbeat states that mean "come and look". */
const ALARMS: Partial<Record<Beat, string>> = {
  stuck: "A command has gone quiet. It may be stuck.",
  waiting: "Waiting for a password.",
};

/**
 * "Needs you" (RKTTY-33). When a session gets stuck, asks for a password, or
 * finishes a long command, its host floats to the top of the sidebar until you
 * open it, and if rackTTY isn't the focused app, macOS shows a notification.
 * Nothing happens for the session you're looking at while the window is focused.
 */
export class Attention {
  /** Last heartbeat state per session, to react to changes only. */
  private last = new Map<string, Beat>();
  private permission: Promise<boolean> | null = null;

  constructor(
    private sidebar: Sidebar,
    private isVisible: (s: Session) => boolean,
  ) {}

  onBeat(s: Session, r: BeatReading): void {
    const prev = this.last.get(s.key);
    this.last.set(s.key, r.state);
    const alarm = ALARMS[r.state];
    const wanted = r.state === "stuck" ? settings.notifyStuck : settings.notifyPassword;
    if (alarm && wanted && prev !== r.state) this.flag(s, alarm);
  }

  onCommandFinished(s: Session, exit: number | null, ms: number): void {
    if (!settings.notifyFinished || ms < settings.longCommandSeconds * 1000) return;
    const took = formatDuration(ms);
    const cmd = s.commands.command ? `"${clip(s.commands.command)}"` : "Command";
    this.flag(s, exit ? `${cmd} failed (exit ${exit}) after ${took}.` : `${cmd} finished after ${took}.`);
  }

  /** You opened the session: put its host back in place. */
  visited(s: Session): void {
    this.sidebar.setNeedsYou(s.owner, false);
  }

  /** The session was closed. */
  forget(key: string): void {
    for (const k of [...this.last.keys()]) if (k === key || k.startsWith(`${key}#`)) this.last.delete(k);
    this.sidebar.setNeedsYou(key, false);
  }

  private flag(s: Session, message: string): void {
    const focused = document.hasFocus();
    if (focused && this.isVisible(s)) return; // you're already looking at it
    // A drawer or tool float lights up the sidebar entry it belongs to.
    if (!this.isVisible(s)) this.sidebar.setNeedsYou(s.owner, true);
    if (!focused) void this.notify(s.name, message);
  }

  private async notify(title: string, body: string): Promise<void> {
    // Ask once; macOS remembers the answer.
    this.permission ??= (async () =>
      (await isPermissionGranted()) || (await requestPermission()) === "granted")().catch(() => false);
    if (await this.permission) sendNotification({ title, body });
  }
}

function clip(text: string, max = 60): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
