// Keyboard shortcuts, remappable in Settings > Shortcuts. Each action has a
// default combo; changed ones are saved in the settings (`keys`), so both
// windows see them. A combo is written "Ctrl+Alt+Shift+Meta+KeyD": the
// modifiers in that order, then the key's physical code.

import { settings } from "./settings";

export interface ShortcutAction {
  id: string;
  title: string;
  combo: string;
}

export const ACTIONS: ShortcutAction[] = [
  { id: "palette", title: "Command palette", combo: "Meta+KeyK" },
  { id: "split-right", title: "New local shell in a split to the right", combo: "Meta+KeyD" },
  { id: "split-down", title: "New local shell in a split below", combo: "Shift+Meta+KeyD" },
  { id: "drawer-bottom", title: "Bottom drawer (open, go to, close)", combo: "Meta+KeyB" },
  { id: "drawer-right", title: "Right drawer (open, go to, close)", combo: "Meta+Backslash" },
  { id: "scratch", title: "Scratch shell", combo: "Meta+KeyJ" },
  { id: "find", title: "Find in scrollback", combo: "Meta+KeyF" },
  { id: "sidebar", title: "Hide or show the sidebar", combo: "Ctrl+Meta+KeyS" },
  { id: "settings", title: "Settings", combo: "Meta+Comma" },
  { id: "rack", title: "Rack view (every session on one board)", combo: "Shift+Meta+KeyR" },
];

/** The combo for an action now ("" when unset). */
export function comboFor(id: string): string {
  const custom = settings.keys[id];
  if (typeof custom === "string") return custom;
  return ACTIONS.find((a) => a.id === id)?.combo ?? "";
}

/** The combo a key event spells, or "" for a bare modifier press. */
export function comboOf(e: KeyboardEvent): string {
  if (/^(Meta|Control|Alt|Shift)(Left|Right)$/.test(e.code) || !e.code) return "";
  const parts: string[] = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Meta");
  parts.push(e.code);
  return parts.join("+");
}

/** The action a key event triggers, if any. */
export function actionFor(e: KeyboardEvent): string | null {
  // Every shortcut needs ⌘ or ⌃, so plain typing is never looked up.
  if (!e.metaKey && !e.ctrlKey) return null;
  const combo = comboOf(e);
  if (!combo) return null;
  return ACTIONS.find((a) => comboFor(a.id) === combo)?.id ?? null;
}

/**
 * Why a combo can't be used for an action, or "" if it can. It needs ⌘ or ⌃
 * (so it can't swallow typing), can't be one the Mac or the terminal relies
 * on, and can't already belong to another action.
 */
export function comboProblem(id: string, combo: string): string {
  const parts = combo.split("+");
  const code = parts[parts.length - 1];
  if (!parts.includes("Meta") && !parts.includes("Ctrl")) return "Include ⌘ or ⌃ so it can't get in the way of typing.";
  if (!parts.includes("Meta") && !parts.includes("Alt") && /^Key[A-Z]$/.test(code)) {
    return "⌃ with a letter belongs to the shell (⌃C, ⌃D…). Add ⌘ or ⌥.";
  }
  if (RESERVED.has(combo)) return `${comboLabel(combo)} is used by macOS or the terminal.`;
  if (parts.includes("Meta") && parts.includes("Alt") && !parts.includes("Shift") && !parts.includes("Ctrl") && /^Digit[1-9]$/.test(code)) {
    return "⌘⌥1–9 open tools.";
  }
  const other = ACTIONS.find((a) => a.id !== id && comboFor(a.id) === combo);
  if (other) return `Already used by “${other.title}”.`;
  return "";
}

/** Copy, paste, quit and the like: never offered to an action. */
const RESERVED = new Set(
  ["KeyC", "KeyV", "KeyX", "KeyA", "KeyQ", "KeyW", "KeyH", "KeyM", "KeyZ", "Tab", "Space"].map((k) => `Meta+${k}`).concat(["Shift+Meta+KeyZ", "Alt+Meta+KeyH"]),
);

const KEY_LABELS: Record<string, string> = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Space: "Space",
  Enter: "↩",
  Escape: "Esc",
  Tab: "⇥",
  Backspace: "⌫",
  Delete: "⌦",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

/** A combo as the Mac writes it: "⇧⌘D". */
export function comboLabel(combo: string): string {
  if (!combo) return "";
  const parts = combo.split("+");
  const code = parts.pop()!;
  const mods = (["Ctrl", "Alt", "Shift", "Meta"] as const).filter((m) => parts.includes(m)).map((m) => ({ Ctrl: "⌃", Alt: "⌥", Shift: "⇧", Meta: "⌘" })[m]);
  const key = KEY_LABELS[code] ?? code.replace(/^Key/, "").replace(/^Digit/, "").replace(/^Numpad/, "Num ");
  return mods.join("") + key;
}

/** " (⌘D)" for a tooltip, or "" when the action has no shortcut. */
export function hint(id: string): string {
  const c = comboFor(id);
  return c ? ` (${comboLabel(c)})` : "";
}
