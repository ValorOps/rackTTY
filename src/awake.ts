import { invoke } from "@tauri-apps/api/core";
import { THIS_COMPUTER } from "./platform";

/**
 * Keep Awake (RKTTY-42), from the button at the foot of the sidebar. Clicking
 * cycles through:
 * - off: the Mac sleeps as usual
 * - on: no idle sleep while Vormux is open
 * - while running: no idle sleep while any session is running a command, so
 *   a long firmware push or rsync isn't cut off, and the Mac can sleep after
 * The backend holds a power assertion (caffeinate) and drops it on quit.
 */
export type AwakeMode = "off" | "on" | "running";

const ORDER: AwakeMode[] = ["off", "on", "running"];
const STORE = "racktty.keepAwake";
/** Short label beside the cup icon; off shows the icon alone. */
const LABEL: Record<AwakeMode, string> = { off: "", on: "Awake", running: "While running" };
const TIP: Record<AwakeMode, string> = {
  off: `Keep ${THIS_COMPUTER} awake: off. Click to keep it awake while Vormux is open.`,
  on: `Keeping ${THIS_COMPUTER} awake while Vormux is open. Click for: only while commands run.`,
  running: `Keeping ${THIS_COMPUTER} awake while any command runs. Click to turn off.`,
};

export class KeepAwake {
  private btn = document.getElementById("awake-btn") as HTMLButtonElement;
  private mode: AwakeMode;
  /** Whether any session is running a command, from the app's tick. */
  private busy = false;
  /** What we last told the backend (null: nothing yet). */
  private held: boolean | null = null;

  constructor() {
    const saved = localStorage.getItem(STORE) as AwakeMode | null;
    this.mode = saved && ORDER.includes(saved) ? saved : "off";
    this.btn.addEventListener("click", () => this.setMode(ORDER[(ORDER.indexOf(this.mode) + 1) % ORDER.length]));
    this.paint();
    this.apply();
  }

  setMode(mode: AwakeMode): void {
    this.mode = mode;
    localStorage.setItem(STORE, mode);
    this.paint();
    this.apply();
  }

  /** Call on every tick with whether any session is running a command. */
  setBusy(busy: boolean): void {
    if (busy === this.busy) return;
    this.busy = busy;
    this.paint();
    this.apply();
  }

  private get wanted(): boolean {
    return this.mode === "on" || (this.mode === "running" && this.busy);
  }

  private paint(): void {
    this.btn.querySelector(".awake-label")!.textContent = LABEL[this.mode];
    this.btn.className = `icon-btn awake-${this.mode}${this.wanted ? " holding" : ""}`;
    this.btn.title = TIP[this.mode];
  }

  private apply(): void {
    const on = this.wanted;
    if (on === this.held) return;
    this.held = on;
    invoke("keep_awake", { on }).catch((err) => {
      console.error("keep_awake", err);
      this.held = null;
      this.btn.title = `Keep Awake failed: ${err}`;
    });
  }
}
