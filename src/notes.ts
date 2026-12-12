// Sticky notes: a short note pinned to a host or workspace ("UPS on circuit
// B", "don't reboot before 6 PM"). Kept on this Mac only, in localStorage,
// by sidebar id.

const KEY = "racktty.notes";
const MAX = 2000;

function load(): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, unknown>;
    const out: Record<string, string> = {};
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      for (const [id, text] of Object.entries(saved)) if (typeof text === "string" && text.trim()) out[id] = text;
    }
    return out;
  } catch {
    return {};
  }
}

const notes = load();
const listeners: ((id: string) => void)[] = [];

export function noteFor(id: string): string {
  return notes[id] ?? "";
}

/** Set a note (empty removes it). */
export function setNote(id: string, text: string): void {
  const t = text.trim().slice(0, MAX);
  if ((notes[id] ?? "") === t) return;
  if (t) notes[id] = t;
  else delete notes[id];
  localStorage.setItem(KEY, JSON.stringify(notes));
  for (const fn of listeners) fn(id);
}

export function onNoteChange(fn: (id: string) => void): void {
  listeners.push(fn);
}

/** The first line of a note, for places with one line of room. */
export function noteSummary(id: string): string {
  return noteFor(id).split("\n")[0].trim();
}

let card: HTMLElement | null = null;

export function closeNoteEditor(): void {
  card?.remove();
  card = null;
}

/**
 * A sticky note to read and edit, next to (x, y). Saves as you type; Esc or
 * a click elsewhere closes it, and Delete Note removes the note.
 */
export function editNote(id: string, title: string, x: number, y: number, done?: () => void): void {
  closeNoteEditor();
  const el = document.createElement("div");
  el.className = "note-card";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", `Note for ${title}`);
  const head = document.createElement("div");
  head.className = "note-head";
  const label = document.createElement("span");
  label.textContent = `Note: ${title}`;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "note-delete";
  remove.textContent = "Delete Note";
  head.append(label, remove);
  const area = document.createElement("textarea");
  area.className = "note-text";
  area.value = noteFor(id);
  area.maxLength = MAX;
  area.placeholder = "UPS on circuit B. Don't reboot before 6 PM.";
  area.spellcheck = true;
  area.setAttribute("aria-label", "Note");
  el.append(head, area);
  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(6, Math.min(x, window.innerWidth - r.width - 6))}px`;
  el.style.top = `${Math.max(6, Math.min(y, window.innerHeight - r.height - 6))}px`;
  card = el;
  const close = () => {
    if (card !== el) return;
    closeNoteEditor();
    window.removeEventListener("mousedown", outside, true);
    done?.();
  };
  const outside = (e: MouseEvent) => {
    if (!el.contains(e.target as Node)) close();
  };
  area.addEventListener("input", () => setNote(id, area.value));
  remove.hidden = !noteFor(id);
  area.addEventListener("input", () => (remove.hidden = !area.value.trim()));
  remove.addEventListener("click", () => {
    setNote(id, "");
    close();
  });
  el.addEventListener("keydown", (e) => {
    e.stopPropagation(); // typing here never reaches the app's shortcuts
    if (e.key === "Escape" || (e.key === "Enter" && e.metaKey)) {
      e.preventDefault();
      close();
    }
  });
  // It opens on a click or a key, after that click's mousedown, so listening
  // from now on can't catch the press that opened it.
  window.addEventListener("mousedown", outside, true);
  area.focus();
  area.setSelectionRange(area.value.length, area.value.length);
}
