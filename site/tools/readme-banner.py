"""Builds docs/readme/banner.svg, the animated banner at the top of the README.

    pip install fonttools brotli
    python3 site/tools/readme-banner.py

GitHub shows README images through <img>, which runs no scripts and loads no
web fonts, but does run CSS animation inside an SVG. So text is drawn as paths
(Geist, OFL), the vortex comes from src-tauri/icons/icon.svg, and all motion is
CSS keyframes. banner-still.svg is the same picture without motion, which
the README shows to people who ask their system for reduced motion. Hosts and IPs are
made up (RFC 5737 documentation ranges), the same ones the website demo uses.
"""
import re
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = Path(__file__).resolve().parents[2]
FONTS = ROOT / "site/public/fonts"
OUT = ROOT / "docs/readme/banner.svg"

_cache = {}
def font(name, wght):
    key = (name, wght)
    if key not in _cache:
        f = TTFont(FONTS / name)
        _cache[key] = instantiateVariableFont(f, {"wght": wght})
    return _cache[key]

def text_path(s, x, y, size, name="Geist-Variable.woff2", wght=400, track=0.0, anchor="start"):
    """Returns (svg path data, advance width) for s with its baseline at y."""
    f = font(name, wght)
    gs, cmap, hmtx = f.getGlyphSet(), f.getBestCmap(), f["hmtx"]
    upm = f["head"].unitsPerEm
    k = size / upm
    width = 0.0
    for ch in s:
        width += hmtx[cmap[ord(ch)]][0] * k + track * size
    width -= track * size
    if anchor == "end":
        x -= width
    elif anchor == "middle":
        x -= width / 2
    pen = SVGPathPen(gs, ntos=lambda v: f"{v:.1f}".rstrip("0").rstrip("."))
    cx = x
    for ch in s:
        g = cmap[ord(ch)]
        tp = TransformPen(pen, (k, 0, 0, -k, cx, y))
        gs[g].draw(tp)
        cx += hmtx[g][0] * k + track * size
    return pen.getCommands(), width

def vortex():
    s = (ROOT / "src-tauri/icons/icon.svg").read_text()
    g = re.search(r'<g fill="url\(#vx\)">(.*?)</g>', s, re.S).group(1)
    # Round to whole units: invisible at banner size, a third of the bytes.
    return re.sub(r"(\d+)\.\d", lambda m: m.group(1), g)

W, H = 1280, 400
HOSTS = [
    ("web-01", "192.0.2.30", 0.0),
    ("db-01", "198.51.100.21", -7.5),
    ("pve-02", "203.0.113.12", -3.0),
    ("backup-nas", "198.51.100.40", -10.5),
]
CYCLE = 12  # seconds: green while output flows, amber when quiet, red when stuck

STATIC = {"web-01": "#30d158", "db-01": "#30d158", "pve-02": "#ff9f0a", "backup-nas": "#ff453a"}

def build(static=False):
    p = []
    p.append(f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="Vormux: every session has a pulse. Four hosts in a sidebar, each glowing green, amber or red as its session runs, goes quiet or gets stuck.">')
    if not static:
        p.append("""<style>
@keyframes hb { 0%,52% { stroke:#30d158 } 55%,74% { stroke:#ff9f0a } 77%,95% { stroke:#ff453a } 98%,100% { stroke:#30d158 } }
@keyframes led { 0%,52% { fill:#30d158 } 55%,74% { fill:#ff9f0a } 77%,95% { fill:#ff453a } 98%,100% { fill:#30d158 } }
@keyframes run { from { stroke-dashoffset: 0 } to { stroke-dashoffset: -1080 } }
@keyframes flow { 0%,52% { opacity:1 } 54%,97% { opacity:0 } 99%,100% { opacity:1 } }
@keyframes spin { to { transform: rotate(360deg) } }
@keyframes breathe { 0%,100% { opacity:.55 } 50% { opacity:.95 } }
@keyframes trace { from { stroke-dashoffset: 1900 } to { stroke-dashoffset: 0 } }
.row .edge, .row .glow { animation: hb 12s linear infinite; }
.row .led { animation: led 12s linear infinite; }
.row .run { animation: run 2.2s linear infinite, flow 12s linear infinite; }
.vx { transform-origin: 512px 512px; animation: spin 28s linear infinite; }
.ring { animation: breathe 3.2s ease-in-out infinite; }
.ecg { stroke-dasharray: 520 1380; animation: trace 5s linear infinite; }
@media (prefers-reduced-motion: reduce) {
  *, .row .edge, .row .glow, .row .led, .row .run, .vx, .ring, .ecg { animation: none !important; }
  .ecg { stroke-dasharray: none; }
}
</style>""")
    p.append("""<defs>
<radialGradient id="bgl" cx="22%" cy="45%" r="60%"><stop offset="0" stop-color="#2a0a0c"/><stop offset=".55" stop-color="#0b0909"/></radialGradient>
<radialGradient id="ibg" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="#1a0507"/><stop offset=".55" stop-color="#070303"/><stop offset="1" stop-color="#000"/></radialGradient>
<radialGradient id="vx" gradientUnits="userSpaceOnUse" cx="512" cy="512" r="290"><stop offset="0" stop-color="#ffd0cc"/><stop offset=".18" stop-color="#ff5a52"/><stop offset=".6" stop-color="#ff2d37"/><stop offset="1" stop-color="#c2101f"/></radialGradient>
<filter id="blur" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="6"/></filter>
<filter id="iblur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="22"/></filter>
<linearGradient id="panel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1819"/><stop offset="1" stop-color="#141112"/></linearGradient>
<linearGradient id="fade" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff2d37" stop-opacity="0"/><stop offset=".25" stop-color="#ff2d37"/><stop offset=".75" stop-color="#ff2d37"/><stop offset="1" stop-color="#ff2d37" stop-opacity="0"/></linearGradient>
</defs>""")
    p.append(f'<rect width="{W}" height="{H}" rx="20" fill="url(#bgl)"/>')
    p.append(f'<rect x=".5" y=".5" width="{W-1}" height="{H-1}" rx="19.5" fill="none" stroke="#ffffff" stroke-opacity=".08"/>')

    # Icon: the app's own vortex, turning slowly inside a breathing red border.
    s = 112 / 824
    tx, ty = 62 - 100 * s, 58 - 100 * s
    p.append(f'<g transform="translate({tx:.2f} {ty:.2f}) scale({s:.5f})">')
    p.append('<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#ibg)"/>')
    p.append('<rect class="ring" x="118" y="118" width="788" height="788" rx="168" fill="none" stroke="#ff2d37" stroke-width="44" filter="url(#iblur)"/>')
    p.append('<rect x="118" y="118" width="788" height="788" rx="168" fill="none" stroke="#ff4a4f" stroke-width="10"/>')
    p.append(f'<g class="vx" fill="url(#vx)">{vortex()}</g>')
    p.append("</g>")

    d, _ = text_path("Vormux", 194, 138, 68, wght=640, track=-0.035)
    p.append(f'<path d="{d}" fill="#f4eeec"/>')
    d, _ = text_path("Every session has a pulse.", 64, 238, 40, wght=560, track=-0.025)
    p.append(f'<path d="{d}" fill="#f4eeec"/>')
    lines = ["A host-first terminal for sysadmins, netadmins and devs.", "Every session keeps running, and each one shows whether", "it's busy, quiet or stuck."]
    for i, ln in enumerate(lines):
        d, _ = text_path(ln, 65, 280 + i * 27, 18.5, wght=400)
        p.append(f'<path d="{d}" fill="#a79d9a"/>')

    # The sidebar: four hosts, each cycling through the heartbeat states.
    px, py, pw = 760, 52, 460
    p.append(f'<rect x="{px}" y="{py}" width="{pw}" height="296" rx="16" fill="url(#panel)" stroke="#ffffff" stroke-opacity=".08"/>')
    d, _ = text_path("REMOTE HOSTS", px + 24, py + 34, 12, name="GeistMono-Variable.woff2", wght=500, track=0.08)
    p.append(f'<path d="{d}" fill="#7d7371"/>')
    for i, (name, ip, delay) in enumerate(HOSTS):
        y = py + 52 + i * 58
        x, w, h = px + 16, pw - 32, 48
        st = "" if static else f' style="animation-delay:{delay}s"'
        c = STATIC[name] if static else "#30d158"
        p.append(f'<g class="row">')
        p.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="11" fill="#201b1c"/>')
        p.append(f'<rect class="glow" x="{x}" y="{y}" width="{w}" height="{h}" rx="11" fill="none" stroke-width="5" stroke="{c}" opacity=".55" filter="url(#blur)"{st}/>')
        p.append(f'<rect class="edge" x="{x}" y="{y}" width="{w}" height="{h}" rx="11" fill="none" stroke-width="1.6" stroke="{c}"{st}/>')
        # A bright segment runs around the border while output is flowing.
        if not static:
          p.append(f'<rect class="run" x="{x}" y="{y}" width="{w}" height="{h}" rx="11" fill="none" stroke="#c9ffd6" stroke-width="2" stroke-linecap="round" stroke-dasharray="70 1010" style="animation-delay:0s,{delay}s"/>')
        p.append(f'<circle class="led" cx="{x + 24}" cy="{y + 24}" r="6" fill="{c}"{st}/>')
        d, _ = text_path(name, x + 44, y + 21, 15, name="GeistMono-Variable.woff2", wght=560)
        p.append(f'<path d="{d}" fill="#efe8e6"/>')
        d, _ = text_path(ip, x + 44, y + 38, 11.5, name="GeistMono-Variable.woff2", wght=400)
        p.append(f'<path d="{d}" fill="#8a807e"/>')
        p.append("</g>")

    # The heartbeat trace along the bottom edge.
    pts, x0, base = [], 40, 372
    beat = [(0, 0), (40, 0), (48, -6), (56, 0), (64, 0), (70, 10), (78, -34), (86, 14), (92, 0), (120, 0), (130, -8), (142, 0), (200, 0)]
    xx = x0
    while xx < W - 40:
        for bx, by in beat:
            if xx + bx > W - 40:
                break
            pts.append(f"{xx + bx},{base + by}")
        xx += 200
    p.append(f'<polyline class="{"" if static else "ecg"}" points="{" ".join(pts)}" fill="none" stroke="url(#fade)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" opacity=".8"/>')
    p.append("</svg>")
    return "\n".join(p)

if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(build())
    STILL = OUT.with_name("banner-still.svg")
    STILL.write_text(build(static=True))
    for f in (OUT, STILL):
        print(f, f.stat().st_size, "bytes")
