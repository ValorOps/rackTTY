# vormux.app

The website for Vormux. Plain HTML, CSS and one script, no build step. Everything that is served lives in `public/`.

## Preview locally

```bash
cd site/public && python3 -m http.server 4500
```

Then open http://localhost:4500.

## Deploy on Cloudflare Pages

Create a Pages project connected to this repository with:

- Production branch: `main`
- Build command: none
- Build output directory: `site/public`

Pages serves `public/_headers` as-is (a strict Content-Security-Policy: same-origin scripts, styles, fonts and images only). Add `vormux.app` under the project's Custom domains; since the domain is on Cloudflare, it sets up the DNS record itself.

## Screenshots

The app screenshots are real: `tools/shots.cjs` runs the Vormux frontend in Chromium against `tools/demo-backend.js`, a copy of the e2e test backend with invented hosts and documentation-range IPs (RFC 5737). Never use screenshots that show real hosts or addresses.

```bash
npm install                      # at the repo root, once
node site/tools/shots.cjs        # writes PNGs to /tmp/vormux-shots (takes about a minute)
python3 site/tools/encode.py     # WebP versions into site/public/assets/shots
node site/tools/og.cjs           # link-preview card, site/public/assets/og.png
```

When you change a CSS or JS file, bump its `?v=` in `index.html` so browsers pick up the new one.

## Design notes

`BRIEF.md` has the intent (journey, feeling curve, the heartbeat as the signature move); `design/FINGERPRINTS.md` logs the build; `design/preview/` holds the review screenshots.
