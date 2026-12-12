// The Settings window (settings.html), opened by the gear or ⌘, in the main
// window. It's a separate native window so it can be moved aside while
// themes and fonts change live in the main window.

import "./migrate";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { adoptSettings, applyAppearance, onSettingsChange } from "./settings";
import { SettingsPanel } from "./settings-ui";
import { receive, send } from "./settings-sync";
import { isMac, isWindows } from "./platform";

const inTauri = "__TAURI_INTERNALS__" in window;
if (inTauri && isMac) document.documentElement.classList.add("mac");
document.documentElement.classList.toggle("win", isWindows);

const panel = new SettingsPanel(document.getElementById("settings-root")!, {
  // The import list is in the main window.
  importHosts: () => send({ type: "import-hosts" }),
});

function restyle(): void {
  const theme = applyAppearance();
  if (inTauri) void getCurrentWindow().setTheme(theme.dark ? "dark" : "light").catch(() => {});
}

onSettingsChange((key) => {
  restyle();
  // A change from elsewhere (the other window, macOS light/dark): redraw the controls.
  if (key === null) panel.show();
});

receive((msg) => {
  if (msg.type === "settings") adoptSettings(msg.settings, msg.imported);
  else if (msg.type === "section") panel.show(msg.section);
});

function closeWindow(): void {
  if (inTauri) void getCurrentWindow().close().catch(() => window.close());
  else window.close();
}

window.addEventListener("keydown", (e) => {
  // Recording a shortcut: every key belongs to the recorder.
  if (panel.recording) return;
  const typing = e.target instanceof HTMLInputElement && e.target.type !== "checkbox" && e.target.type !== "range";
  if ((e.key === "Escape" && !typing) || ((isMac ? e.metaKey : e.ctrlKey) && e.code === "KeyW")) {
    e.preventDefault();
    closeWindow();
  }
});

restyle();
panel.show(location.hash.slice(1) || undefined);
