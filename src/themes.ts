// Color themes. Each theme is a terminal palette; the window's colors (title
// bars, sidebar, menus) are worked out from it, so a new theme only needs its
// 16 ANSI colors, background, foreground, cursor and selection.
//
// The palettes below come from each theme's published colors. They are MIT
// licensed; see THIRD-PARTY-NOTICES.md for the notices.

export interface TermColors {
  background: string;
  foreground: string;
  cursor: string;
  selection: string;
  /** black, red, green, yellow, blue, magenta, cyan, white, then the bright ones. */
  ansi: string[];
}

export interface Theme {
  id: string;
  name: string;
  dark: boolean;
  term: TermColors;
  /** The theme's own accent (Settings > Accent > Theme's own accent); else its cursor color. */
  accent?: string;
  /** Window colors to use as-is instead of working them out (rackTTY Charcoal). */
  ui?: Partial<Record<string, string>>;
  /** Imported from a file (can be removed). */
  imported?: boolean;
}

const t = (
  id: string,
  name: string,
  dark: boolean,
  background: string,
  foreground: string,
  cursor: string,
  selection: string,
  ansi: string,
): Theme => ({ id, name, dark, term: { background, foreground, cursor, selection, ansi: ansi.split(" ") } });

export const BUILT_IN: Theme[] = [
  {
    ...t(
      "charcoal",
      "rackTTY Charcoal",
      true,
      "#1c1c1e",
      "#e5e5e7",
      "#0a84ff",
      "#3a4a63",
      "#2c2c2e #ff6961 #63d17f #f2c55c #5aa9ff #c38bef #5fd4d8 #d1d1d6 #6e6e73 #ff8a84 #86e29b #ffd97a #82bfff #d6aaf7 #86e5e8 #f5f5f7",
    ),
    ui: { titlebar: "#212123", panel: "#252527", "panel-raised": "#2c2c2e", muted: "#98989d" },
  },
  t("dracula", "Dracula", true, "#282a36", "#f8f8f2", "#f8f8f2", "#44475a",
    "#21222c #ff5555 #50fa7b #f1fa8c #bd93f9 #ff79c6 #8be9fd #f8f8f2 #6272a4 #ff6e6e #69ff94 #ffffa5 #d6acff #ff92df #a4ffff #ffffff"),
  t("nord", "Nord", true, "#2e3440", "#d8dee9", "#d8dee9", "#434c5e",
    "#3b4252 #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #88c0d0 #e5e9f0 #4c566a #bf616a #a3be8c #ebcb8b #81a1c1 #b48ead #8fbcbb #eceff4"),
  t("catppuccin-latte", "Catppuccin Latte", false, "#eff1f5", "#4c4f69", "#dc8a78", "#acb0be",
    "#5c5f77 #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #acb0be #6c6f85 #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #bcc0cc"),
  t("catppuccin-frappe", "Catppuccin Frappé", true, "#303446", "#c6d0f5", "#f2d5cf", "#626880",
    "#51576d #e78284 #a6d189 #e5c890 #8caaee #f4b8e4 #81c8be #b5bfe2 #626880 #e78284 #a6d189 #e5c890 #8caaee #f4b8e4 #81c8be #a5adce"),
  t("catppuccin-macchiato", "Catppuccin Macchiato", true, "#24273a", "#cad3f5", "#f4dbd6", "#5b6078",
    "#494d64 #ed8796 #a6da95 #eed49f #8aadf4 #f5bde6 #8bd5ca #b8c0e0 #5b6078 #ed8796 #a6da95 #eed49f #8aadf4 #f5bde6 #8bd5ca #a5adcb"),
  t("catppuccin-mocha", "Catppuccin Mocha", true, "#1e1e2e", "#cdd6f4", "#f5e0dc", "#585b70",
    "#45475a #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #bac2de #585b70 #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #a6adc8"),
  t("tokyo-night", "Tokyo Night", true, "#1a1b26", "#c0caf5", "#c0caf5", "#33467c",
    "#15161e #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #a9b1d6 #414868 #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #c0caf5"),
  t("gruvbox-dark", "Gruvbox Dark", true, "#282828", "#ebdbb2", "#ebdbb2", "#504945",
    "#3c3836 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #a89984 #928374 #fb4934 #b8bb26 #fabd2f #83a598 #d3869b #8ec07c #ebdbb2"),
  t("gruvbox-light", "Gruvbox Light", false, "#fbf1c7", "#3c3836", "#3c3836", "#d5c4a1",
    "#ebdbb2 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #7c6f64 #928374 #9d0006 #79740e #b57614 #076678 #8f3f71 #427b58 #3c3836"),
  // Bright black is base01 rather than base03, so dimmed text (shell
  // autosuggestions) stays visible on the dark background.
  t("solarized-dark", "Solarized Dark", true, "#002b36", "#839496", "#93a1a1", "#073642",
    "#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #eee8d5 #586e75 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #fdf6e3"),
  t("solarized-light", "Solarized Light", false, "#fdf6e3", "#657b83", "#586e75", "#eee8d5",
    "#073642 #dc322f #859900 #b58900 #268bd2 #d33682 #2aa198 #eee8d5 #002b36 #cb4b16 #586e75 #657b83 #839496 #6c71c4 #93a1a1 #fdf6e3"),
  t("one-dark", "One Dark", true, "#282c34", "#abb2bf", "#528bff", "#3e4451",
    "#3f4451 #e06c75 #98c379 #e5c07b #61afef #c678dd #56b6c2 #abb2bf #5c6370 #e06c75 #98c379 #e5c07b #61afef #c678dd #56b6c2 #ffffff"),
  t("rose-pine", "Rosé Pine", true, "#191724", "#e0def4", "#524f67", "#403d52",
    "#26233a #eb6f92 #31748f #f6c177 #9ccfd8 #c4a7e7 #ebbcba #e0def4 #6e6a86 #eb6f92 #31748f #f6c177 #9ccfd8 #c4a7e7 #ebbcba #e0def4"),
  t("rose-pine-moon", "Rosé Pine Moon", true, "#232136", "#e0def4", "#59546d", "#44415a",
    "#393552 #eb6f92 #3e8fb0 #f6c177 #9ccfd8 #c4a7e7 #ea9a97 #e0def4 #6e6a86 #eb6f92 #3e8fb0 #f6c177 #9ccfd8 #c4a7e7 #ea9a97 #e0def4"),
  t("rose-pine-dawn", "Rosé Pine Dawn", false, "#faf4ed", "#575279", "#9893a5", "#dfdad9",
    "#f2e9e1 #b4637a #286983 #ea9d34 #56949f #907aa9 #d7827e #575279 #9893a5 #b4637a #286983 #ea9d34 #56949f #907aa9 #d7827e #575279"),

  // rackTTY's own design themes: window and terminal colors built around a
  // design palette (surfaces, hairlines, ink and one accent). The ANSI
  // colors are derived to sit with each palette.
  {
    ...t("midnight", "Midnight Hairline", true, "#07080a", "#cdcdcd", "#57c1ff", "#242728",
      "#121212 #ff6161 #59d499 #ffc533 #57c1ff #c58cff #5ed6d6 #cdcdcd #434345 #ff8585 #7ee2b0 #ffd666 #85d2ff #d6adff #8ae4e4 #f4f4f6"),
    accent: "#57c1ff",
    ui: { titlebar: "#0d0d0d", panel: "#101111", "panel-raised": "#121212", text: "#f4f4f6", muted: "#9c9c9d", "sidebar-rgb": "13 13 13" },
  },
  {
    ...t("ember", "Ember Den", true, "#2b2622", "#c9c0ad", "#e8a065", "#4a433d",
      "#383330 #e06c5e #a3b86c #e5b567 #7fa2c7 #c792a8 #84b5a5 #c9c0ad #6b635b #f08a7c #bcd08a #f2cc85 #9dbbdc #dbadc0 #a2cdbd #f7f5f0"),
    accent: "#e8a065",
    ui: { titlebar: "#2f2a26", panel: "#383330", "panel-raised": "#3f3a36", text: "#f7f5f0", muted: "#aea69c", "sidebar-rgb": "47 42 38" },
  },
  {
    ...t("indigo", "Indigo Grid", true, "#010102", "#d0d6e0", "#5e6ad2", "#23252a",
      "#18191a #eb5757 #27a644 #f2c94c #5e6ad2 #b38bff #4cb7c9 #d0d6e0 #62666d #ff7a7a #4cc764 #ffdb70 #828fff #c9a8ff #70cfe0 #f7f8f8"),
    accent: "#5e6ad2",
    ui: { titlebar: "#0f1011", panel: "#141516", "panel-raised": "#191a1b", text: "#f7f8f8", muted: "#8a8f98", "sidebar-rgb": "15 16 17" },
  },
  {
    // The emerald accent is bluer than the heartbeat's green, so a working
    // session's pulse still reads as the heartbeat and not as the accent.
    ...t("void", "Void Emerald", true, "#101010", "#bdbdbd", "#00d992", "#3d3a39",
      "#1a1a1a #f2555a #2fd6a1 #e6c15a #5b9cf5 #b48cf2 #3fc9d4 #bdbdbd #5c5958 #ff7a7e #5ef0bd #f5d47e #82b6ff #cba9ff #6fdde6 #f2f2f2"),
    accent: "#00d992",
    ui: { titlebar: "#141414", panel: "#1a1a1a", "panel-raised": "#222121", text: "#f2f2f2", muted: "#8b949e", "sidebar-rgb": "26 26 26" },
  },
  {
    ...t("paper", "Paper Mono", false, "#fdfcfc", "#201d1d", "#007aff", "#e4dfdf",
      "#302c2c #e0352b #248a3d #b25000 #007aff #8e44ad #0e7c86 #9a9898 #646262 #ff3b30 #30a14e #c96a00 #3395ff #a55dc4 #1597a3 #424245"),
    accent: "#007aff",
    ui: { titlebar: "#f8f7f7", panel: "#f8f7f7", "panel-raised": "#f1eeee", text: "#201d1d", muted: "#646262", "sidebar-rgb": "248 247 247" },
  },
];

// ---- imported themes ----

const IMPORTED_KEY = "racktty.importedThemes";

export function importedThemes(): Theme[] {
  try {
    const list = JSON.parse(localStorage.getItem(IMPORTED_KEY) ?? "[]") as Theme[];
    return list.filter((x) => x?.term?.ansi?.length === 16).map((x) => ({ ...x, imported: true }));
  } catch {
    return [];
  }
}

export function saveImported(list: Theme[]): void {
  localStorage.setItem(IMPORTED_KEY, JSON.stringify(list));
}

export function allThemes(): Theme[] {
  return [...BUILT_IN, ...importedThemes()];
}

export function themeById(id: string): Theme {
  return allThemes().find((x) => x.id === id) ?? BUILT_IN[0];
}

/**
 * Read an iTerm2 (.itermcolors, a property list) or Ghostty theme file.
 * Throws with a readable message when the file isn't one.
 */
export function parseThemeFile(fileName: string, text: string): Theme {
  const name = fileName.replace(/\.(itermcolors|conf|txt)$/i, "").trim() || "Imported theme";
  const colors = text.trimStart().startsWith("<") ? parseIterm(text) : parseGhostty(text);
  const missing = colors.ansi.findIndex((c) => !c);
  if (!colors.background || !colors.foreground || missing >= 0) {
    throw new Error("This file doesn't have a full set of colors (background, foreground and 16 ANSI colors).");
  }
  const term: TermColors = {
    background: colors.background,
    foreground: colors.foreground,
    cursor: colors.cursor || colors.foreground,
    selection: colors.selection || mix(colors.background, colors.foreground, 0.25),
    ansi: colors.ansi as string[],
  };
  return { id: `imported-${slug(name)}-${Date.now().toString(36)}`, name, dark: luminance(term.background) < 0.5, term, imported: true };
}

interface Partial16 {
  background?: string;
  foreground?: string;
  cursor?: string;
  selection?: string;
  ansi: (string | undefined)[];
}

function parseIterm(xml: string): Partial16 {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror")) throw new Error("This .itermcolors file couldn't be read.");
  const out: Partial16 = { ansi: new Array(16).fill(undefined) };
  const top = doc.querySelector("plist > dict");
  if (!top) throw new Error("This isn't an iTerm2 color file.");
  const kids = [...top.children];
  for (let i = 0; i < kids.length - 1; i++) {
    if (kids[i].tagName !== "key" || kids[i + 1].tagName !== "dict") continue;
    const key = kids[i].textContent ?? "";
    const color = itermColor(kids[i + 1]);
    const ansi = /^Ansi (\d+) Color$/.exec(key);
    if (ansi && Number(ansi[1]) < 16) out.ansi[Number(ansi[1])] = color;
    else if (key === "Background Color") out.background = color;
    else if (key === "Foreground Color") out.foreground = color;
    else if (key === "Cursor Color") out.cursor = color;
    else if (key === "Selection Color") out.selection = color;
  }
  return out;
}

function itermColor(dict: Element): string {
  const kids = [...dict.children];
  const part = (name: string): number => {
    const i = kids.findIndex((k) => k.tagName === "key" && k.textContent === name);
    return i >= 0 ? Number(kids[i + 1]?.textContent ?? 0) : 0;
  };
  return hex([part("Red Component"), part("Green Component"), part("Blue Component")].map((v) => v * 255));
}

function parseGhostty(text: string): Partial16 {
  const out: Partial16 = { ansi: new Array(16).fill(undefined) };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#")) continue; // a comment
    const m = /^([a-z-]+)\s*=\s*(.+)$/i.exec(line);
    if (!m) continue;
    const [, key, value] = m;
    if (key === "palette") {
      const p = /^(\d+)\s*=\s*#?([0-9a-f]{6})/i.exec(value);
      if (p && Number(p[1]) < 16) out.ansi[Number(p[1])] = `#${p[2].toLowerCase()}`;
      continue;
    }
    const c = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    if (!c) continue;
    const color = `#${c[1].toLowerCase()}`;
    if (key === "background") out.background = color;
    else if (key === "foreground") out.foreground = color;
    else if (key === "cursor-color") out.cursor = color;
    else if (key === "selection-background") out.selection = color;
  }
  return out;
}

// ---- window colors from a palette ----

/** CSS variables for the window (title bars, sidebar, menus) in this theme. */
export function uiVars(theme: Theme): Record<string, string> {
  const { background: bg, foreground: fg } = theme.term;
  const d = theme.dark;
  const vars: Record<string, string> = {
    bg,
    titlebar: mix(bg, fg, d ? 0.03 : 0.04),
    panel: mix(bg, fg, d ? 0.05 : 0.06),
    "panel-raised": mix(bg, fg, d ? 0.08 : 0.03),
    text: fg,
    muted: mix(fg, bg, 0.4),
    "fg-rgb": d ? "255 255 255" : "0 0 0",
    // Frosted sidebar tint: the background, see-through.
    "sidebar-rgb": rgbTriplet(mix(bg, fg, 0.04)),
    // The heartbeat colors stay Apple's system colors, a shade deeper on
    // light themes so the glow still reads (RKTTY-31).
    "beat-active": d ? "#30d158" : "#24a148",
    "beat-quiet": d ? "#ff9f0a" : "#d97706",
    "beat-stuck": d ? "#ff453a" : "#d70015",
    "beat-waiting": d ? "#bf5af2" : "#8944ab",
    up: d ? "#30d158" : "#24a148",
    down: d ? "#ff453a" : "#d70015",
  };
  for (const [k, v] of Object.entries(theme.ui ?? {})) if (v) vars[k] = v;
  return vars;
}

function parse(c: string): number[] {
  const h = c.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

function hex(rgb: number[]): string {
  return `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** `a` moved `amount` of the way toward `b`. */
export function mix(a: string, b: string, amount: number): string {
  const x = parse(a);
  const y = parse(b);
  return hex(x.map((v, i) => v + (y[i] - v) * amount));
}

function rgbTriplet(c: string): string {
  return parse(c).join(" ");
}

export function luminance(c: string): number {
  const [r, g, b] = parse(c).map((v) => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "theme";
}
