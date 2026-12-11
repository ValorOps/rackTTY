// UI checks for tests/e2e/run.cjs. Each gets a fresh page with the app loaded.
const assert = require("node:assert/strict");

/** Type into the visible terminal. */
async function type(page, text) {
  await page.locator(".term:not([hidden]) .xterm-helper-textarea").focus();
  await page.keyboard.type(text);
}
async function enter(page, cmd) {
  await type(page, cmd);
  await page.keyboard.press("Enter");
}
const entry = (page, id) => page.locator(`.host[data-id="${id}"]`);
/** Visible text of the visible terminal. */
const screen = (page) => page.locator(".term:not([hidden]) .xterm-rows").innerText();

module.exports = {
  async "local shell starts and runs a command"(page) {
    await enter(page, "echo hello");
    await page.waitForFunction(() => document.querySelector(".term:not([hidden]) .xterm-rows").innerText.includes("hello"));
  },

  async "background host glows and floats up when stuck"(page) {
    await entry(page, "h1").click();
    await page.waitForTimeout(100);
    await enter(page, "sleep 60");
    await page.waitForSelector('.host[data-id="h1"].beat-quiet', { timeout: 8000 });
    await entry(page, "local").click();
    await page.waitForSelector('.host[data-id="h1"].beat-stuck.needs-you', { timeout: 30000 });
    const order = await page.$$eval("#host-list .host", (els) => els.filter((e) => getComputedStyle(e).order === "-1").map((e) => e.dataset.id));
    assert.deepEqual(order, ["h1"]);
  },

  async "plus opens numbered local shells and reuses numbers"(page) {
    const plus = entry(page, "local").locator(".host-edit");
    await entry(page, "local").hover();
    await plus.click();
    await entry(page, "local-2").waitFor();
    await entry(page, "local").hover();
    await plus.click();
    await entry(page, "local-3").waitFor();
    await entry(page, "local-2").hover();
    await entry(page, "local-2").locator(".host-close").click();
    await entry(page, "local-2").waitFor({ state: "detached" });
    await entry(page, "local").hover();
    await plus.click();
    await entry(page, "local-2").waitFor();
  },
};
module.exports.helpers = { type, enter, entry, screen };
