// UI tests against a fake backend: node tests/e2e/run.cjs
// Starts Vite, loads the app in Chromium with tests/e2e/mock-tauri.js standing
// in for Tauri, and runs the checks in tests/e2e/checks.cjs.
const { spawn } = require("node:child_process");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "../..");
const PORT = 1499;
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)";
const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0";

async function main() {
  // Run vite directly (not through npx) so kill() stops the server itself.
  const vite = spawn(process.execPath, [path.join(root, "node_modules/vite/bin/vite.js"), "--port", String(PORT), "--strictPort"], { cwd: root, stdio: "pipe" });
  await new Promise((res, rej) => {
    vite.stdout.on("data", (d) => String(d).includes("Local") && res());
    vite.on("exit", (c) => rej(new Error(`vite exited ${c}`)));
  });
  const browser = await chromium.launch();
  let failed = 0;
  try {
    // The checks are written for the Mac app; windows-checks.cjs runs the
    // same app as the Windows build sees it (RKTTY-10).
    const suites = [
      [require("./checks.cjs"), MAC_UA],
      [require("./windows-checks.cjs"), WINDOWS_UA],
    ];
    const only = process.argv[2];
    for (const [checks, userAgent] of suites)
    for (const [name, fn] of Object.entries(checks)) {
      if (typeof fn !== "function") continue;
      if (only && !name.includes(only)) continue;
      const page = await browser.newPage({ viewport: { width: 1000, height: 640 }, userAgent });
      // On the context, so the Settings window (a popup here) gets it too.
      await page.context().addInitScript({ path: path.join(__dirname, "mock-tauri.js") });
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.context().on("page", (p) => p.on("pageerror", (e) => errors.push(`settings window: ${e}`)));
      await page.goto(`http://localhost:${PORT}/`);
      await page.waitForSelector(".term:not([hidden]) .xterm");
      try {
        await fn(page);
        if (errors.length) throw new Error(errors.join("\n"));
        console.log(`ok    ${name}`);
      } catch (e) {
        failed++;
        console.log(`FAIL  ${name}\n      ${String(e.message || e).split("\n").join("\n      ")}`);
        await page.screenshot({ path: `/tmp/e2e-${name}.png` });
      }
      await page.close();
    }
  } finally {
    await browser.close();
    vite.kill();
  }
  process.exit(failed ? 1 : 0);
}
main();
