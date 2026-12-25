# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["pillow"]
# ///
"""The overview picture of the race courses: uv run tools/races/picture.py <work>/report.json <out.png>"""
import json
import sys
import unicodedata
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

r = json.load(open(sys.argv[1]))
COLOURS = {"sprint": "#1f77d0", "circuit": "#d62728", "checkpoint": "#2a9d4a", "speedtrap": "#e08a00", "duel": "#8e44ad", "drift": "#00a3a3"}
x0, x1 = min(t[0] for t in r["tiles"]), max(t[0] for t in r["tiles"]) + 500
z0, z1 = min(t[1] for t in r["tiles"]), max(t[1] for t in r["tiles"]) + 500
K = 0.3  # pixels per metre
M, TOP = 30, 130
im = Image.new("RGB", (int((x1 - x0) * K) + 2 * M, int((z1 - z0) * K) + TOP + M), "#dcdcd8")
d = ImageDraw.Draw(im)
at = lambda x, z: (M + (x - x0) * K, TOP + (z - z0) * K)
ARIAL = Path("/System/Library/Fonts/Supplemental/Arial.ttf")  # Pillow's own font has no umlauts
font = lambda n: ImageFont.truetype(str(ARIAL), n) if ARIAL.exists() else ImageFont.load_default(n)
for x, z in r["tiles"]:
    d.rectangle([*at(x, z), *at(x + 500, z + 500)], fill="#f7f7f4")
for a, b, c, e, bad in r["streetLines"]:
    d.line([*at(a, b), *at(c, e)], fill="#e3a9a9" if bad else "#c4c4c0", width=2)
for k, colour in COLOURS.items():
    for c in r["courses"]:
        if c["kind"] == k:
            d.line([p for q in c["line"] for p in at(*q)], fill=colour, width=8 if c.get("long") else 5, joint="curve")
for c in r["courses"]:
    x, y = at(*c["via"][0])
    d.ellipse([x - 9, y - 9, x + 9, y + 9], fill=COLOURS[c["kind"]], outline="white", width=3)
for e in r["existing"]:
    x, y = at(e["x"], e["z"])
    d.rectangle([x - 7, y - 7, x + 7, y + 7], fill="#222222" if e["why"] else "#ffffff", outline="#222222", width=3)
spots = {}
for c in r["courses"]:
    spots.setdefault(c["district"], []).append(c["via"][0])
for name, ps in spots.items():
    x, y = at(sum(p[0] for p in ps) / len(ps), sum(p[1] for p in ps) / len(ps))
    d.text((x, y), unicodedata.normalize("NFC", name), font=font(34), fill="#222222", anchor="mm", stroke_width=5, stroke_fill="white")
d.text((M, 18), f"{len(r['courses'])} race courses, {r['squares']} squares, {r['coverage'] * 100:.0f} % of the built streets within 800 m of a start", font=font(36), fill="#222222")
x = M
for k, colour in COLOURS.items():
    label = f"{k} {sum(c['kind'] == k for c in r['courses'])}"
    d.line([x, 92, x + 40, 92], fill=colour, width=9)
    d.text((x + 50, 92), label, font=font(28), fill="#222222", anchor="lm")
    x += 80 + d.textlength(label, font=font(28))
d.text((x + 10, 92), "square = today's races (black: fails the check); pale red = street not usable", font=font(28), fill="#222222", anchor="lm")
im.save(sys.argv[2])
print(im.size)
