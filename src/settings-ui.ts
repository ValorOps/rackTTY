// The Settings window: a list of sections on the left, grouped rows on the
// right (like System Settings). Every control writes straight to the
// settings, which apply at once; there's no Save button.

import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { ACCENTS, FONTS, Settings, activeTheme, setSetting, settings, settingsRefresh } from "./settings";
import { BUILT_IN, Theme, allThemes, importedThemes, parseThemeFile, saveImported } from "./themes";

type Section = { id: string; title: string; build: (body: HTMLElement) => void };

const SHORTCUTS: [string, string][] = [
  ["⌘D", "New local shell in a split to the right"],
  ["⌘⇧D", "New local shell in a split below"],
  ["⌘B", "Bottom drawer (open, go to, close)"],
  ["⌘\\", "Right drawer (open, go to, close)"],
  ["⌘J", "Scratch shell"],
  ["⌘F", "Find in scrollback"],
  ["⌘⌥1–9", "Tools"],
  ["⌃⌘S", "Hide or show the sidebar"],
  ["⌘,", "Settings"],
];

const ISSUES_URL = "https://github.com/ValorOps/rackTTY/issues/new";

export class SettingsDialog {
  private dialog = document.createElement("dialog");
  private nav = document.createElement("nav");
  private body = document.createElement("div");
  private current = "appearance";
  private sections: Section[];

  constructor(private hooks: { importHosts: () => void }) {
    this.dialog.id = "settings-dialog";
    this.nav.className = "settings-nav";
    this.body.className = "settings-body";
    this.dialog.append(this.nav, this.body);
    document.body.append(this.dialog);
    // Click on the backdrop closes it.
    this.dialog.addEventListener("mousedown", (e) => {
      if (e.target === this.dialog) this.dialog.close();
    });
    this.sections = [
      { id: "appearance", title: "Appearance", build: (b) => this.appearance(b) },
      { id: "terminal", title: "Terminal", build: (b) => this.terminal(b) },
      { id: "heartbeat", title: "Heartbeat", build: (b) => this.heartbeat(b) },
      { id: "hosts", title: "Remote Hosts", build: (b) => this.hosts(b) },
      { id: "workspaces", title: "Workspaces", build: (b) => this.workspaces(b) },
      { id: "shortcuts", title: "Shortcuts", build: (b) => this.shortcuts(b) },
      { id: "about", title: "About", build: (b) => this.about(b) },
    ];
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  open(section?: string): void {
    if (section) this.current = section;
    this.render();
    if (!this.dialog.open) this.dialog.showModal();
  }

  close(): void {
    this.dialog.close();
  }

  private render(): void {
    const head = document.createElement("div");
    head.className = "settings-title";
    head.textContent = "Settings";
    this.nav.replaceChildren(head);
    for (const s of this.sections) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "settings-tab";
      b.dataset.section = s.id;
      b.textContent = s.title;
      b.classList.toggle("active", s.id === this.current);
      b.addEventListener("click", () => {
        this.current = s.id;
        this.render();
      });
      this.nav.append(b);
    }
    const close = document.createElement("button");
    close.type = "button";
    close.className = "settings-close";
    close.textContent = "Done";
    close.addEventListener("click", () => this.dialog.close());
    this.nav.append(Object.assign(document.createElement("span"), { className: "spacer" }), close);
    const scroll = this.body.scrollTop;
    this.body.replaceChildren();
    this.sections.find((s) => s.id === this.current)?.build(this.body);
    this.body.scrollTop = scroll;
  }

  // ---- sections ----

  private appearance(b: HTMLElement): void {
    const follow = settings.theme === "system";
    const g = group(b, "Theme");
    g.append(
      row(
        "Follow macOS light and dark",
        "Switch between a light and a dark theme with the system",
        toggle(follow, (on) => {
          setSetting("theme", on ? "system" : activeTheme().id);
          this.render();
        }),
      ),
    );
    if (follow) {
      const pick = (dark: boolean) =>
        select(
          allThemes().filter((x) => x.dark === dark).map((x) => [x.id, x.name]),
          dark ? settings.darkTheme : settings.lightTheme,
          (v) => setSetting(dark ? "darkTheme" : "lightTheme", v),
        );
      g.append(row("Light theme", "", pick(false)), row("Dark theme", "", pick(true)));
    } else {
      const grid = document.createElement("div");
      grid.className = "theme-grid";
      for (const th of allThemes()) grid.append(this.themeCard(th));
      g.append(grid);
    }
    g.append(
      row(
        "Import a theme",
        "An iTerm2 .itermcolors or Ghostty theme file",
        button("Choose File…", () => this.importTheme()),
      ),
    );
    const accent = group(b, "Accent");
    accent.append(
      row(
        "Accent color",
        "The cursor, focus rings and selected items",
        select(
          Object.entries(ACCENTS).map(([k, a]) => [k, a.name]),
          settings.accent,
          (v) => setSetting("accent", v),
        ),
      ),
    );
    const w = group(b, "Window");
    w.append(
      row(
        "Sidebar frost",
        "How much of the desktop shows through the sidebar",
        range(settings.frost, 0, 1, 0.05, (v) => setSetting("frost", v)),
      ),
    );
  }

  private themeCard(th: Theme): HTMLElement {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "theme-card";
    card.dataset.theme = th.id;
    card.classList.toggle("active", settings.theme === th.id);
    card.title = th.name;
    const preview = document.createElement("span");
    preview.className = "theme-preview";
    preview.style.background = th.term.background;
    preview.style.color = th.term.foreground;
    const sample = document.createElement("span");
    sample.className = "theme-sample";
    sample.textContent = "~ %";
    const dots = document.createElement("span");
    dots.className = "theme-dots";
    for (const c of th.term.ansi.slice(1, 7)) {
      const d = document.createElement("i");
      d.style.background = c;
      dots.append(d);
    }
    preview.append(sample, dots);
    const name = document.createElement("span");
    name.className = "theme-name";
    name.textContent = th.name;
    card.append(preview, name);
    card.addEventListener("click", () => {
      setSetting("theme", th.id);
      this.render();
    });
    if (th.imported) {
      const x = document.createElement("span");
      x.className = "theme-remove";
      x.title = "Remove this imported theme";
      x.textContent = "×";
      x.addEventListener("click", (e) => {
        e.stopPropagation();
        saveImported(importedThemes().filter((i) => i.id !== th.id));
        for (const k of ["theme", "lightTheme", "darkTheme"] as const) {
          if (settings[k] === th.id) setSetting(k, k === "lightTheme" ? "catppuccin-latte" : BUILT_IN[0].id);
        }
        settingsRefresh();
        this.render();
      });
      card.append(x);
    }
    return card;
  }

  private importTheme(): void {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".itermcolors,.conf,.txt,*";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const th = parseThemeFile(file.name, await file.text());
        saveImported([...importedThemes(), th]);
        setSetting("theme", th.id);
        settingsRefresh();
      } catch (err) {
        alert(`Couldn't import ${file.name}: ${err instanceof Error ? err.message : err}`);
      }
      this.render();
    });
    input.click();
  }

  private terminal(b: HTMLElement): void {
    const f = group(b, "Font");
    f.append(
      row("Font", "Fonts that aren't installed fall back to SF Mono", select(FONTS.map((x) => [x, x]), settings.fontFamily, (v) => setSetting("fontFamily", v))),
      row("Size", "", number(settings.fontSize, 9, 28, 1, (v) => setSetting("fontSize", v), "pt")),
      row("Line height", "", number(settings.lineHeight, 1, 2, 0.05, (v) => setSetting("lineHeight", v))),
    );
    const c = group(b, "Cursor");
    c.append(
      row(
        "Style",
        "",
        select(
          [
            ["block", "Block"],
            ["bar", "Bar"],
            ["underline", "Underline"],
          ],
          settings.cursorStyle,
          (v) => setSetting("cursorStyle", v as Settings["cursorStyle"]),
        ),
      ),
      row("Blink", "", toggle(settings.cursorBlink, (v) => setSetting("cursorBlink", v))),
    );
    const k = group(b, "Behavior");
    k.append(
      row("Scrollback", "Lines kept per terminal", number(settings.scrollback, 1000, 200000, 1000, (v) => setSetting("scrollback", v), "lines")),
      row("Copy on select", "Selecting text copies it", toggle(settings.copyOnSelect, (v) => setSetting("copyOnSelect", v))),
      row("Use Option as Meta", "For Emacs and shell word movement; turns off typing special characters with Option", toggle(settings.optionAsMeta, (v) => setSetting("optionAsMeta", v))),
    );
  }

  private heartbeat(b: HTMLElement): void {
    const l = group(b, "Line and glow");
    l.append(
      row("Amber after", "A running command that has printed nothing for this long", number(settings.quietSeconds, 1, 600, 1, (v) => setSetting("quietSeconds", v), "s")),
      row("Red after", "...and this long: it may be stuck", number(settings.stuckSeconds, 2, 3600, 1, (v) => setSetting("stuckSeconds", v), "s")),
      row("Glow around sidebar entries", "Each open session's heartbeat lights its entry", toggle(settings.glow, (v) => setSetting("glow", v))),
    );
    const n = group(b, "Needs you");
    n.append(
      row("A command may be stuck", "Its entry floats up; a notification if rackTTY is in the background", toggle(settings.notifyStuck, (v) => setSetting("notifyStuck", v))),
      row("A password is asked for", "", toggle(settings.notifyPassword, (v) => setSetting("notifyPassword", v))),
      row("A long command finishes", "", toggle(settings.notifyFinished, (v) => setSetting("notifyFinished", v))),
      row("Long means at least", "", number(settings.longCommandSeconds, 1, 3600, 1, (v) => setSetting("longCommandSeconds", v), "s")),
    );
  }

  private hosts(b: HTMLElement): void {
    const g = group(b, "New hosts");
    g.append(
      row("Default user", "Filled in when you add a host; empty uses your ssh config", text(settings.defaultUser, "root", (v) => setSetting("defaultUser", v))),
      row("Track commands", "Heartbeat and command tracking over SSH, nothing installed on the host", toggle(settings.trackCommands, (v) => setSetting("trackCommands", v))),
    );
    const i = group(b, "Import");
    i.append(
      row(
        "Import from ~/.ssh/config",
        "Pick hosts from your ssh config",
        button("Import…", () => {
          this.dialog.close();
          this.hooks.importHosts();
        }),
      ),
    );
  }

  private workspaces(b: HTMLElement): void {
    const g = group(b, "Workspaces");
    g.append(
      row("Reopen where you left off", "Panes, floats, drawers and folders come back when rackTTY starts", toggle(settings.reopenLast, (v) => setSetting("reopenLast", v))),
      row(
        "New shells start in",
        "For + and ⌘D",
        select(
          [
            ["home", "Your home folder"],
            ["current", "The current folder"],
          ],
          settings.newShellIn,
          (v) => setSetting("newShellIn", v as Settings["newShellIn"]),
        ),
      ),
    );
  }

  private shortcuts(b: HTMLElement): void {
    const g = group(b, "Keyboard shortcuts");
    for (const [keys, what] of SHORTCUTS) {
      const k = document.createElement("kbd");
      k.textContent = keys;
      g.append(row(what, "", k));
    }
  }

  private about(b: HTMLElement): void {
    const g = group(b, "rackTTY");
    const version = document.createElement("span");
    version.className = "settings-value";
    version.textContent = "…";
    getVersion().then(
      (v) => (version.textContent = v),
      () => (version.textContent = "dev"),
    );
    g.append(
      row("Version", "", version),
      row(
        "Report an Issue",
        "Opens a new issue on GitHub",
        button("Open GitHub", () => {
          invoke("open_issue_page").catch(() => window.open(ISSUES_URL, "_blank"));
        }),
      ),
    );
    const c = group(b, "Credits");
    const p = document.createElement("p");
    p.className = "settings-note";
    p.textContent =
      "Themes: Dracula, Nord, Catppuccin, Tokyo Night, Gruvbox, Solarized, One Dark and Rosé Pine, used under the MIT license (see THIRD-PARTY-NOTICES.md).";
    c.append(p);
  }
}

// ---- building blocks ----

function group(parent: HTMLElement, title: string): HTMLElement {
  const h = document.createElement("h3");
  h.className = "settings-group-title";
  h.textContent = title;
  const box = document.createElement("div");
  box.className = "settings-group";
  parent.append(h, box);
  return box;
}

function row(label: string, hint: string, control: HTMLElement): HTMLElement {
  const r = document.createElement("label");
  r.className = "settings-row";
  const text = document.createElement("span");
  text.className = "settings-label";
  text.textContent = label;
  if (hint) {
    const h = document.createElement("small");
    h.textContent = hint;
    text.append(h);
  }
  r.append(text, control);
  return r;
}

function toggle(on: boolean, set: (v: boolean) => void): HTMLElement {
  const i = document.createElement("input");
  i.type = "checkbox";
  i.className = "switch";
  i.checked = on;
  i.addEventListener("change", () => set(i.checked));
  return i;
}

function select(options: [string, string][], value: string, set: (v: string) => void): HTMLElement {
  const s = document.createElement("select");
  for (const [v, label] of options) s.append(new Option(label, v, false, v === value));
  s.addEventListener("change", () => set(s.value));
  return s;
}

function number(value: number, min: number, max: number, step: number, set: (v: number) => void, unit = ""): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = "settings-number";
  const i = document.createElement("input");
  i.type = "number";
  Object.assign(i, { min: String(min), max: String(max), step: String(step), value: String(value) });
  i.addEventListener("change", () => {
    const v = Math.min(max, Math.max(min, Number(i.value)));
    if (!Number.isFinite(v)) return;
    i.value = String(v);
    set(v);
  });
  wrap.append(i);
  if (unit) wrap.append(Object.assign(document.createElement("span"), { textContent: unit }));
  return wrap;
}

function range(value: number, min: number, max: number, step: number, set: (v: number) => void): HTMLElement {
  const i = document.createElement("input");
  i.type = "range";
  Object.assign(i, { min: String(min), max: String(max), step: String(step), value: String(value) });
  i.addEventListener("input", () => set(Number(i.value)));
  return i;
}

function text(value: string, placeholder: string, set: (v: string) => void): HTMLElement {
  const i = document.createElement("input");
  i.type = "text";
  i.value = value;
  i.placeholder = placeholder;
  i.spellcheck = false;
  i.addEventListener("change", () => set(i.value.trim()));
  return i;
}

function button(label: string, act: () => void): HTMLElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "settings-button";
  b.textContent = label;
  b.addEventListener("click", (e) => {
    e.preventDefault();
    act();
  });
  return b;
}
