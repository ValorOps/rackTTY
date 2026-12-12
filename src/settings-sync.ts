// Settings live in their own window, so the main window and the Settings
// window keep each other up to date: each change is sent to the other window,
// which adopts it and restyles at once. Messages go over a Tauri event in the
// app and over a BroadcastChannel too (the browser, tests, and as a backup);
// a message seen twice is ignored.

import { emit, listen } from "@tauri-apps/api/event";
import type { Theme } from "./themes";
import type { Settings } from "./settings";

const EVENT = "racktty://sync";
const me = Math.random().toString(36).slice(2);
let seq = 0;
const seen = new Map<string, number>();

export type SyncMessage =
  | { type: "settings"; settings: Settings; imported: Theme[] }
  | { type: "section"; section: string }
  | { type: "import-hosts" };

type Envelope = { from: string; seq: number; msg: SyncMessage };

const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("racktty") : null;
const inTauri = "__TAURI_INTERNALS__" in window;

export function send(msg: SyncMessage): void {
  const env: Envelope = { from: me, seq: ++seq, msg };
  channel?.postMessage(env);
  if (inTauri) void emit(EVENT, env).catch(() => {});
}

export function receive(fn: (msg: SyncMessage) => void): void {
  const take = (env: Envelope | undefined) => {
    if (!env || env.from === me) return;
    if ((seen.get(env.from) ?? 0) >= env.seq) return;
    seen.set(env.from, env.seq);
    fn(env.msg);
  };
  channel?.addEventListener("message", (e) => take(e.data as Envelope));
  if (inTauri) void listen<Envelope>(EVENT, (e) => take(e.payload)).catch(() => {});
}
