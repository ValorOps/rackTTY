// Renders the link-preview card: node site/tools/og.cjs  (writes site/public/assets/og.png)
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const pub = path.resolve(__dirname, "../public");
const html = `<!doctype html><html><head><style>
@font-face{font-family:G;src:url(file://${pub}/fonts/Geist-Variable.woff2)}
@font-face{font-family:M;src:url(file://${pub}/fonts/GeistMono-Variable.woff2)}
body{margin:0;width:1200px;height:630px;background:#0b0909;color:#f3eeec;font-family:G;overflow:hidden;position:relative}
.g{position:absolute;left:520px;top:120px;width:1100px;height:700px;background:radial-gradient(closest-side,rgba(255,45,55,.35),transparent 70%)}
.t{position:absolute;left:72px;top:92px;width:520px}
.b{display:flex;align-items:center;gap:14px;font-weight:650;font-size:30px;letter-spacing:-.02em}
.b img{width:52px;height:52px;border-radius:10px}
h1{font-size:76px;line-height:.98;letter-spacing:-.05em;margin:56px 0 0;font-weight:700}
p{font-size:25px;color:#b3a9a7;margin:26px 0 0;line-height:1.4}
.u{font-family:M;font-size:19px;color:#8a807e;position:absolute;left:72px;bottom:56px}
.s{position:absolute;left:620px;top:96px;width:900px;border-radius:14px;border:1px solid rgba(255,45,55,.5);overflow:hidden;box-shadow:0 40px 120px -30px rgba(255,45,55,.6)}
.s img{width:100%;display:block}
</style></head><body><div class="g"></div>
<div class="t"><div class="b"><img src="file://${pub}/assets/icon-256.png">Vormux</div>
<h1>Every session has a pulse.</h1><p>A host-first terminal for sysadmins and netadmins and devs alike.</p></div>
<div class="s"><img src="file://${pub}/assets/shots/hero-1440.webp"></div><div class="u">vormux.app</div></body></html>`;
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  // Loaded from a file next to the assets so file:// fonts and images are allowed.
  const tmp = path.join(pub, "_og.html");
  fs.writeFileSync(tmp, html);
  await p.goto("file://" + tmp, { waitUntil: "load" });
  fs.unlinkSync(tmp);
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: path.join(pub, "assets/og.png") });
  await b.close();
})();
