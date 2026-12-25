"""Packs the pictures of all parked cars (panel lines, trims, lamps, seats, number plates) into ONE picture,
so that every car can be drawn with one material. Writes public/models/vehicles/parked.webp and, next to it for
publish.mjs, car_atlas.json: { "<md5 of the picture in the model file>": [x, y, w, h] in parts of the whole }.

    uv run --with pillow python tools/assets/street/car_atlas.py [$GAME_DATA/assets] <out.json>
"""
import hashlib, io, json, struct, sys
from pathlib import Path
from PIL import Image

sys.path.append(str(Path(__file__).resolve().parents[2]))
from game_paths import GAME_DATA  # noqa: E402

SRC = Path(sys.argv[1] if len(sys.argv) > 2 else GAME_DATA / "assets")
OUT = Path(__file__).resolve().parents[3] / "public/models/vehicles/parked.webp"
SKIP = {"dirt", "tyre", "contact_shadow"}
W, H, CELL, PAD = 4096, 2048, 512, 8
LARGE = {"plates", "body_atlas"}  # 1024 px: lettering, and the only picture of a whole body

models = json.loads((SRC / "vehicles/manifest.json").read_text())["vehicles"]
pictures = {}
for name, v in models.items():
    if not (name.startswith("car_") or name == "van_delivery") or name in ("car_player", "car_sport"):
        continue
    b = (SRC / "vehicles" / v["files"]["near"]).read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    g, data = json.loads(b[20:20 + n]), b[28 + n:]
    for m in g["materials"]:
        t = m.get("pbrMetallicRoughness", {}).get("baseColorTexture")
        if not t or m["name"] in SKIP:
            continue
        tex = g["textures"][t["index"]]
        image = g["images"][tex.get("source", tex.get("extensions", {}).get("EXT_texture_webp", {}).get("source"))]
        view = g["bufferViews"][image["bufferView"]]
        raw = data[view.get("byteOffset", 0):view.get("byteOffset", 0) + view["byteLength"]]
        pictures[hashlib.md5(raw).hexdigest()] = (image.get("name", ""), raw)

atlas = Image.new("RGB", (W, H), (255, 255, 255))
used, rects = set(), {}
cells = [(x, y) for y in range(H // CELL) for x in range(W // CELL)]
for key, (name, raw) in sorted(pictures.items(), key=lambda p: (p[1][0] not in LARGE, p[1][0])):
    k = 2 if name in LARGE else 1
    x, y = next((x, y) for x, y in cells if x % k == 0 and y % k == 0 and x + k <= W // CELL and y + k <= H // CELL
                and not any((x + i, y + j) in used for i in range(k) for j in range(k)))
    used |= {(x + i, y + j) for i in range(k) for j in range(k)}
    side = CELL * k
    inner = side - 2 * PAD
    picture = Image.open(io.BytesIO(raw)).convert("RGB").resize((inner, inner), Image.LANCZOS)
    # the border repeats the edge, so that smaller texture levels do not mix in the neighbour
    for box, to in (((0, 0, 1, inner), (0, PAD, PAD, inner)), ((inner - 1, 0, inner, inner), (side - PAD, PAD, PAD, inner)),
                    ((0, 0, inner, 1), (PAD, 0, inner, PAD)), ((0, inner - 1, inner, inner), (PAD, side - PAD, inner, PAD))):
        atlas.paste(picture.crop(box).resize(to[2:]), (x * CELL + to[0], y * CELL + to[1]))
    atlas.paste(picture, (x * CELL + PAD, y * CELL + PAD))
    rects[key] = [(x * CELL + PAD) / W, (y * CELL + PAD) / H, inner / W, inner / H]
free = next(c for c in reversed(cells) if c not in used)
rects["white"] = [(free[0] + .5) * CELL / W, (free[1] + .5) * CELL / H, 0, 0]
atlas.save(OUT, quality=86, method=6)
Path(sys.argv[-1]).write_text(json.dumps(rects))
print(f"{len(pictures)} pictures, {len(used)} of {len(cells)} cells, {OUT.stat().st_size / 1e6:.2f} MB")
