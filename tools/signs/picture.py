# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["pillow", "numpy"]
# ///
"""Looks at finished sign posts without a browser: the real posts of the plan, drawn plate by plate with the
same measures as src/world/dressing/sign-layer.ts (no light, no weathering, no surroundings).

    WORLD=<world> SIGNS_DUMP=posts.json npx vitest run tests/unit/signs.test.ts
    uv run tools/signs/picture.py --posts posts.json --models public/models/signs --out docs/screenshots/signs/posts.png
"""
import argparse, json, math, pathlib
import numpy as np
from PIL import Image, ImageDraw

ap = argparse.ArgumentParser()
for n in ("posts", "models", "out"):
    ap.add_argument(f"--{n}", type=pathlib.Path, required=True)
a = ap.parse_args()
posts = json.loads(a.posts.read_text())
faces = json.loads((a.models / "signs.json").read_text())["faces"]
words = json.loads((a.models / "south/signs.json").read_text())["cells"]
pics = {k: Image.open(a.models / f).convert("RGBA") for k, f in ((0, "signs.webp"), (1, "south/words.webp"))}
S, W, H = 2, 480, 600


def euler(rx, ry, rz):  # YXZ like three.js
    cx, sx, cy, sy, cz, sz = (f(v) for v in (rx, ry, rz) for f in (math.cos, math.sin))
    return np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]) @ np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]) @ np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])


def panel(o, dist, side, behind=False, look=None):
    s = o["signs"]
    im = Image.new("RGB", (W * S, H * S), "#b9cbdc"); d = ImageDraw.Draw(im)
    front = np.array([-math.sin(o["rotation"]), 0, -math.cos(o["rotation"])]) * (-1 if behind else 1)
    across = np.array([front[2], 0, -front[0]])
    aim = np.array([0, look or 1.75, 0]) + (across * 0 if not s.get("arm") else np.array([math.cos(o["rotation"]), 0, -math.sin(o["rotation"])]) * s["arm"] * 0.5)
    eye = front * dist + across * side + np.array([0, 1.6, 0]) + (aim * [1, 0, 1])
    f = aim - eye; f /= np.linalg.norm(f); r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r); u = np.cross(r, f)

    def P(p):
        v = np.array(p) - eye; z = v @ f
        return (W * S / 2 + v @ r / z * W * S * 1.05, H * S / 2 - v @ u / z * W * S * 1.05)
    horizon = P(eye + np.array([f[0], 0, f[2]]) * 1000)[1]
    d.rectangle((0, horizon, W * S, H * S), fill="#8b8c86")
    R = euler(o.get("pitch", 0), o["rotation"], -o.get("roll", 0))
    todo = []
    tube = lambda p, q, rad, c: todo.append((np.linalg.norm((p + q) / 2 - eye), "tube", p, q, rad, c))
    for x in s["posts"]:
        for k in range(12):
            tube(R @ [x, -0.1 + (s["height"] + 0.1) * k / 12, 0], R @ [x, -0.1 + (s["height"] + 0.1) * (k + 1) / 12, 0], s["radius"], "#868b8d")
    if s.get("arm"):
        for k in (0, 1):
            tube(R @ [0, s["height"] - .25 - k * .7, 0], R @ [s["arm"], s["height"] - .25 - k * .7, 0], .05, "#868b8d")
    for q in s["faces"]:
        own = q["cell"] in words
        w, h, *uv = (words if own else faces)[q["cell"]]
        M = R @ euler(0, q["turn"], 0)
        c = [M @ [q["aside"] + sx * w / 2, q["y"] + sy * h / 2, -0.036 - s["radius"]] for sx, sy in ((1, 1), (-1, 1), (-1, -1), (1, -1))]
        n = M @ [0, 0, -1]
        todo.append((np.linalg.norm(sum(c) / 4 - eye), "plate", c, float(n @ (eye - sum(c) / 4)) > 0, own, uv, (w, h)))
    for t in sorted(todo, key=lambda t: (t[1] == "plate" and t[3], t[1] == "tube", -t[0])):
        if t[1] == "tube":
            p, q = P(t[2]), P(t[3]); d.line((*p, *q), fill=t[5], width=max(2, round(2 * t[4] / t[0] * W * S * 1.05)))
            continue
        _, _, c, shows, own, uv, (w, h) = t
        pic = pics[1 if own else 0]
        box = (uv[0] * pic.width, uv[1] * pic.height, uv[2] * pic.width, uv[3] * pic.height)
        src = [(box[0], box[1]), (box[2], box[1]), (box[2], box[3]), (box[0], box[3])]
        A, B = [], []
        for (X, Y), (x, y) in zip([P(p) for p in c], src):
            A += [[X, Y, 1, 0, 0, 0, -x * X, -x * Y], [0, 0, 0, X, Y, 1, -y * X, -y * Y]]; B += [x, y]
        warped = pic.transform(im.size, Image.PERSPECTIVE, np.linalg.solve(np.array(A), np.array(B)).tolist(), Image.BICUBIC)
        mask = Image.new("L", im.size, 0); ImageDraw.Draw(mask).polygon([P(p) for p in c], fill=255)
        alpha = Image.fromarray(((np.array(warped.getchannel("A")) > 127) & (np.array(mask) > 0)).astype(np.uint8) * 255)
        im.paste(warped.convert("RGB") if shows else Image.new("RGB", im.size, "#7e8385"), (0, 0), alpha)
    return im.resize((W, H), Image.LANCZOS)


def pick(*cells):
    return next(p for p in posts if all(any(f["cell"].startswith(c) for f in p["signs"]["faces"]) for c in cells))


views = [panel(pick("350", "205"), 5, 1.2), panel(pick("224", "stop:Benrath S"), 4.2, -1), panel(pick("310:Düsseldorf/Benrath"), 5, 1.5), panel(pick("267", "1022-10"), 4.6, -1.5),
         panel(pick("201"), 4.6, 1), panel(pick("274.1", "274.2"), 4.6, 1, True), panel(pick("418:1:D-Benrath"), 5.5, 1), panel(pick("438:"), 15, 0, look=3.6)]
sheet = Image.new("RGB", (W * 4 + 18, H * 2 + 6), "white")
for i, v in enumerate(views):
    sheet.paste(v, ((i % 4) * (W + 6), (i // 4) * (H + 6)))
a.out.parent.mkdir(parents=True, exist_ok=True); sheet.save(a.out)
