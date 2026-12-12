# Turns the PNGs from shots.cjs into the WebP files the site serves:
# python3 site/tools/encode.py  (reads /tmp/vormux-shots, writes site/public/assets/shots)
import pathlib
from PIL import Image
src = pathlib.Path("/tmp/vormux-shots")
dst = pathlib.Path(__file__).resolve().parents[1] / "public/assets/shots"
dst.mkdir(parents=True, exist_ok=True)
# Feature shots are cropped to the part that matters (left, top, right, bottom at 2x).
CROPS = {"palette": (0, 0, 2160, 1050), "notes": (0, 0, 1700, 1250)}
for p in sorted(src.glob("*.png")):
    im = Image.open(p).convert("RGB")
    if p.stem in CROPS:
        im = im.crop(CROPS[p.stem])
    for w in (im.width, im.width // 2):
        out = dst / f"{p.stem}-{w}.webp"
        im.resize((w, round(im.height * w / im.width)), Image.LANCZOS).save(out, "WEBP", quality=84, method=6)
        print(out.name, out.stat().st_size // 1024, "KB")
