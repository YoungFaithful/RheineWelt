# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "rasterio", "pillow", "shapely>=2", "lxml", "scipy"]
# ///
"""Draw the layers of a state tile over its aerial photo, to be looked at by a person.

    uv run tools/bake/layers_check.py --tile 351_5669 --out docs/research/layers
    uv run tools/bake/layers_check.py --tile 351_5669 --out /tmp/x --crop 0,-1000,250,250 --size 1500
"""
import argparse
import json

import numpy as np
import rasterio
from PIL import Image, ImageDraw, ImageFont
from rasterio.enums import Resampling
from rasterio.windows import Window

import layers_common as lc
from surface import CLASSES

ROADC = {"asphalt": (255, 70, 60), "concrete": (255, 70, 60), "paving_stones": (255, 200, 40), "sett": (255, 200, 40),
         "gravel": (255, 140, 0), "compacted": (255, 140, 0)}
AREAC = {"water": (60, 140, 255), "pool": (60, 140, 255), "fountain": (60, 140, 255), "grass": (120, 255, 90), "meadow": (190, 255, 60),
         "forest": (0, 200, 90), "scrub": (0, 200, 150), "parking": (200, 200, 255), "square": (255, 230, 150),
         "pitch": (255, 110, 255), "sports_track": (255, 110, 255), "playground": (255, 110, 255), "road_area": (255, 120, 110),
         "platform": (255, 255, 255), "garden": (150, 255, 150), "orchard": (150, 255, 150), "sand": (255, 220, 150)}
POINTC = {"bin": (255, 60, 60), "bench": (255, 170, 0), "lamp": (255, 255, 80), "bus_stop": (0, 255, 255), "tram_stop": (0, 255, 255),
          "station": (0, 255, 255), "traffic_signal": (60, 255, 60), "crossing": (255, 255, 255), "bollard": (200, 120, 255),
          "bicycle_parking": (90, 160, 255), "post_box": (255, 230, 0)}
GENC = {"lamp": (190, 190, 40), "bin": (200, 40, 130), "bench": (180, 110, 0)}


def qa(layers, ek, nk):
    """Numbers that should stay near zero on every tile."""
    names = {v: n for v, n, _ in CLASSES}
    for t, tx, tz in lc.game_tiles(ek, nk):
        s = np.array(Image.open(layers / t / "surface.png"))
        osm, tr, gen = (json.loads((layers / t / f"{f}.json").read_text()) for f in ("osm", "trees", "generated"))

        def on(pts):
            out = {}
            for x, z in pts:
                c = names[int(s[min(1023, int((z - tz) * 2.048)), min(1023, int((x - tx) * 2.048))])]
                out[c] = out.get(c, 0) + 1
            return out
        bad = ("asphalt", "water", "building", "sports", "ballast")
        tt = on([(p["x"], p["z"]) for p in tr["trees"]])
        ll = on([p.get("place", [p["x"], p["z"]]) for p in osm["points"] if p["kind"] in ("lamp", "bin", "bench")])
        gg = on([(p["x"], p["z"]) for p in gen["points"]])
        print(t, f"trees {len(tr['trees'])} on", {b: tt[b] for b in bad if b in tt}, "| mapped lamps/bins/benches on", {b: ll[b] for b in bad if b in ll},
              "| generated on", {b: gg[b] for b in bad if b in gg}, f"| unknown ground {(s == 0).mean():.1%}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tile", default="351_5669")
    ap.add_argument("--layers", type=lc.Path, default=lc.LAYERS)
    ap.add_argument("--out", type=lc.Path, required=True)
    ap.add_argument("--crop", help="x,z,width,height in world metres (default: whole state tile)")
    ap.add_argument("--size", type=int, default=2000)
    ap.add_argument("--only", default="ways,trees,surface,points")
    ap.add_argument("--suffix", default="")
    a = ap.parse_args()
    ek, nk = lc.parse_keys(a.tile)[0]
    x0, z0 = lc.state_origin(ek, nk)
    cx, cz, cw, ch = [float(v) for v in a.crop.split(",")] if a.crop else (x0, z0, 1000, 1000)
    s = a.size / cw
    w, h = a.size, int(ch * s)
    with rasterio.open(lc.find(f"dop10rgbi_32_{ek}_{nk}_1_nw_*.jp2")) as r:
        im = r.read([1, 2, 3], window=Window((cx - x0) * 10, (cz - z0) * 10, cw * 10, ch * 10), out_shape=(3, h, w), resampling=Resampling.average)
    photo = Image.fromarray(np.clip(im.transpose(1, 2, 0).astype(np.float32) * 1.25 + 8, 0, 255).astype(np.uint8))
    a.out.mkdir(parents=True, exist_ok=True)
    tiles = [t for t, _, _ in lc.game_tiles(ek, nk)]
    docs = [json.loads((a.layers / t / "osm.json").read_text()) for t in tiles]
    try:
        font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", max(12, a.size // 120))
    except OSError:
        font = ImageFont.load_default(max(12, a.size // 120))
    legend_items = []
    P = lambda f: [((f[i] - cx) * s, (f[i + 1] - cz) * s) for i in range(0, len(f), 2)]

    def dot(d, x, z, r, col, outline=(0, 0, 0)):
        px, pz = (x - cx) * s, (z - cz) * s
        d.ellipse([px - r, pz - r, px + r, pz + r], fill=col, outline=outline)

    def legend(d, items):
        legend_items[:] = items

    def strip(img, items):  # legend beside the picture, never on it
        wide = Image.new("RGB", (img.width + a.size // 10, img.height), (0, 0, 0))
        wide.paste(img, (a.size // 10, 0))
        d = ImageDraw.Draw(wide)
        y = 8
        for name, col in items:
            d.rectangle([8, y + 2, 24, y + 14], fill=col)
            d.text((32, y), name, fill=(255, 255, 255), font=font)
            y += a.size // 80
        return wide

    def save(img, name):
        img = strip(img, legend_items)
        p = a.out / f"{name}{a.suffix}.jpg"
        img.save(p, quality=84)
        print(p)

    qa(a.layers, ek, nk)
    only = a.only.split(",")
    lw = max(1, a.size // 1000)
    if "ways" in only:
        img = photo.copy()
        d = ImageDraw.Draw(img)
        for doc in docs:
            for ar in doc["areas"]:
                if ar["kind"] in AREAC:
                    for ring in ar["rings"]:
                        d.line(P(ring + ring[:2]), fill=AREAC[ar["kind"]], width=lw)
            for r in doc["roads"]:
                from shapely.geometry import LineString
                col = (0, 255, 255) if r.get("bridge") else (160, 160, 160) if r.get("tunnel") else ROADC.get(r["surface"], (255, 140, 0))
                g = LineString(np.reshape(r["line"], (-1, 2))).buffer(r["width"] / 2, cap_style="flat")
                for q in getattr(g, "geoms", [g]):
                    d.line(P([v for c in q.exterior.coords for v in c]), fill=col, width=lw)
            for r in doc["rails"]:
                d.line(P(r["line"]), fill=(255, 0, 255) if r["class"] != "abandoned" else (150, 90, 150), width=lw + 1)
            for ln in doc["lines"]:
                d.line(P(ln["line"]), fill={"hedge": (0, 255, 160), "tree_row": (0, 160, 0)}.get(ln["kind"], (230, 230, 230)), width=lw)
        legend(d, [("asphalt way", ROADC["asphalt"]), ("paved way", ROADC["sett"]), ("gravel way", ROADC["gravel"]), ("bridge", (0, 255, 255)),
                   ("rails", (255, 0, 255)), ("grass", AREAC["grass"]), ("forest", AREAC["forest"]), ("water", AREAC["water"]),
                   ("parking", AREAC["parking"]), ("sport / play", AREAC["pitch"]), ("hedge", (0, 255, 160))])
        save(img, "a-ways-and-areas")
    if "trees" in only:
        img = photo.copy()
        d = ImageDraw.Draw(img)
        col = {"broadleaf": (255, 230, 0), "conifer": (0, 255, 255), "unknown": (255, 255, 255)}
        for t in tiles:
            doc = json.loads((a.layers / t / "trees.json").read_text())
            for p in doc["shrubs"]:
                dot(d, p["x"], p["z"], lw, (255, 80, 200) if p.get("hedge") else (255, 150, 90), None)
            for p in doc["trees"]:
                px, pz, r = (p["x"] - cx) * s, (p["z"] - cz) * s, p["r"] * s
                c = (255, 60, 60) if p["source"].startswith("osm") else col[p["kind"]]
                d.ellipse([px - r, pz - r, px + r, pz + r], outline=c, width=lw)
        legend(d, [("broadleaf", col["broadleaf"]), ("conifer", col["conifer"]), ("unknown", col["unknown"]), ("only in OSM", (255, 60, 60)),
                   ("shrub", (255, 150, 90)), ("hedge", (255, 80, 200))])
        save(img, "b-trees")
    if "surface" in only:
        lut = np.zeros((256, 3), np.uint8)
        for v, _, c in CLASSES:
            lut[v] = c
        full = np.zeros((2048, 2048), np.uint8)
        for t, tx, tz in lc.game_tiles(ek, nk):
            c, r = int((tx - x0) / 500) * 1024, int((tz - z0) / 500) * 1024
            full[r:r + 1024, c:c + 1024] = np.array(Image.open(a.layers / t / "surface.png"))
        k = 2.048
        sf = Image.fromarray(lut[full]).crop((int((cx - x0) * k), int((cz - z0) * k), int((cx - x0 + cw) * k), int((cz - z0 + ch) * k))).resize((w, h), Image.NEAREST)
        legend(ImageDraw.Draw(sf), [(nm, tuple(c)) for _, nm, c in CLASSES])
        both = Image.new("RGB", (2 * w + 8, h))
        both.paste(photo, (0, 0))
        both.paste(sf, (w + 8, 0))
        save(both.resize((both.width * 3 // 4, both.height * 3 // 4), Image.LANCZOS), "c-surface")
    if "points" in only:
        img = photo.copy()
        d = ImageDraw.Draw(img)
        for t, doc in zip(tiles, docs):
            g = a.layers / t / "generated.json"
            if g.exists():
                for p in json.loads(g.read_text())["points"]:
                    px, pz, r = (p["x"] - cx) * s, (p["z"] - cz) * s, lw * 2
                    d.rectangle([px - r, pz - r, px + r, pz + r], outline=GENC[p["kind"]], width=max(1, lw))
            for p in doc["points"]:
                if p["kind"] in POINTC and not p.get("underground"):
                    dot(d, p["x"], p["z"], lw * 2.5, POINTC[p["kind"]])
                if p["kind"] in ("bus_stop", "tram_stop") and p.get("name"):
                    d.text(((p["x"] - cx) * s + 8, (p["z"] - cz) * s - 8), p["name"], fill=(0, 255, 255), font=font)
        legend(d, list(POINTC.items()) + [("rule: " + k, v) for k, v in GENC.items()])
        save(img, "d-points")


if __name__ == "__main__":
    main()
