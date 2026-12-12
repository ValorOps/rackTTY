// The app as the Windows build sees it (RKTTY-10): run by tests/e2e/run.cjs
// with a Windows user agent. Each check gets a fresh page.
const assert = require("node:assert/strict");

const entry = (page, id) => page.locator(`.host[data-id="${id}"]`);

module.exports = {
  async "windows: Ctrl+Shift shortcuts and Ctrl-style labels"(page) {
    await page.keyboard.press("Control+Shift+KeyD");
    await entry(page, "local-2").waitFor();
    await page.keyboard.press("Control+Shift+KeyB");
    await page.locator("#tiles .pane-drawer.bottom:not([hidden])").waitFor();
    // A Ctrl+letter the shell owns is left alone.
    assert.match(await page.locator("#settings-btn").getAttribute("title"), /\(Ctrl\+,\)/);
    assert.match(await page.locator("#new-local").getAttribute("title"), /Ctrl\+Shift\+D/);
    const head = page.locator(".pane-view.focused .pane-head");
    await head.hover();
    assert.match(await head.locator(".pane-btn.split-right").getAttribute("title"), /\(Ctrl\+Shift\+D\)/);
  },

  async "windows: File Explorer, Properties and Windows paths"(page) {
    await page.waitForFunction(() => document.documentElement.classList.contains("win"));
    await page.waitForFunction(() => document.documentElement.classList.contains("vibrant"));
    const head = page.locator(".pane-view.focused .pane-head");
    await head.hover();
    assert.equal(await head.locator(".pane-btn.finder").getAttribute("title"), "Open this folder in File Explorer");
    assert.equal(await head.locator(".pane-btn.info").getAttribute("title"), "Properties");
    await head.locator(".pane-btn.finder").click();
    await page.waitForFunction(() => window.__mock.revealed === "C:\\Users\\alex");
    await head.locator(".pane-btn.info").click();
    await page.waitForFunction(() => window.__mock.infoFor === "C:\\Users\\alex");
    // The sidebar shows the folder the Windows way, home as ~.
    await entry(page, "local").click({ button: "right" });
    await page.locator(".context-menu .menu-item", { hasText: "Show in File Explorer" }).waitFor();
    await page.locator(".context-menu .menu-item", { hasText: "Properties" }).waitFor();
    await page.keyboard.press("Escape");
    assert.match(await page.locator(".pane-view.focused .pane-head").innerText(), /pwsh|~/);
  },

  async "windows: Settings offers the installed shells and explains kept sessions"(page) {
    const popup = page.waitForEvent("popup");
    await page.keyboard.press("Control+Comma");
    const s = await popup;
    await s.locator(".settings-body .settings-group").first().waitFor();
    await s.locator(".settings-nav button", { hasText: "Terminal" }).click();
    const pick = s.locator(".settings-row", { hasText: "Local shell" }).locator("select");
    await s.waitForFunction(() => document.querySelectorAll(".settings-row select option[value=pwsh]").length === 1);
    assert.deepEqual(await pick.locator("option").evaluateAll((os) => os.map((o) => o.value)), ["auto", "pwsh", "powershell", "cmd"]);
    await pick.selectOption("cmd");
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("racktty.settings") ?? "{}").windowsShell === "cmd");
    assert.equal(await s.locator(".settings-row", { hasText: "Use Option as Meta" }).count(), 0);
    // New local shells ask for the chosen shell.
    await page.locator("#new-local").click();
    await page.waitForFunction(() => window.__mock.lastSpawn?.shell === "cmd");
    await s.locator(".settings-nav button", { hasText: "Workspaces" }).click();
    await s.getByText("Not available on Windows yet").waitFor();
  },
};
