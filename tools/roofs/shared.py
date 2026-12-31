# /// script
# requires-python = ">=3.12,<3.14"
# dependencies = ["numpy", "scipy", "shapely>=2.1", "laspy[lazrs]", "rasterio", "lxml", "pillow", "pyproj"]
# ///
"""What stands on the roofs, for a bake that takes some houses from the city's model: <square>.roof.json and .roof.npz beside the reader's <square>.json and .npz.

    uv run tools/roofs/shared.py --read <folder of the reader> --world <baked world> --out <folder> --tiles=0_-1

The reader's .npz has `tri` (n, 3, 3: x, y, z of the game), `house` (index into `ids`), `kind` (0 wall, 1 main roof, 2 body on the roof, 3 underside).
.roof.json: `of` (first 16 characters of the sha256 of `tri`: numbers of triangles hold for that file only) and, per house,
  parts: kind, at, y, turn, w, h, more, slope as in city.py, `body` (its number in `part`), `set` (our baked roof has a place for it), `why` not, `also` (the other house it stands on)
  asks: "city" if a part has no place on our roof (not where we draw no roof at all: hand-built houses); unset: how many
.roof.npz: `part` (per triangle: the number of the part it belongs to, cheeks and fronts too, or -1), `fill` and `fillHouse` (triangles that close the roof under each part:
the city's roofs are cut out there). A house with the city's roof is baked without the triangles of its parts and with `fill`; what no part has stays as the city drew it.
"""
import argparse
import collections
import hashlib
import json
from pathlib import Path

import numpy as np
import shapely
from shapely.geometry import Point, Polygon
from shapely.ops import unary_union

import city
from parts import E0, N0, Drawn, settle_city


NOT_OURS = "nothing drawn there"  # a hand-built house, or one we do not have: it never asks


def reason(q, drawn):
    """Why our roof has no place for a part."""
    up, tan = -np.array(q["turn"]), np.tan(np.radians(q["slope"]))
    p = q["at"] + up * 0.4 * q["h"] / max(tan, 0.3)
    faces = [(y, i) for y, i in drawn.at(p[0] - E0, N0 - p[1]) if drawn.mat[i] < 9]
    if not faces:
        return NOT_OURS
    y, i = min(faces, key=lambda f: abs(f[0] - q["y"] - 0.4 * q["h"]))
    rise = drawn.rise[i] * [1, -1]
    own = float(np.hypot(*rise))
    if q["kind"] in ("gable", "shed", "flat"):
        if abs(np.arctan(own) - np.arctan(tan)) > 0.25:
            return "pitch"
        if rise @ up < 0.966 * own:
            return "direction"
        if abs(y - q["y"] - 0.4 * q["h"]) > 1.5:
            return "height"
    return "edge"


def square(name, read, world, out):
    data = np.load(read / f"{name}.npz")
    tri, house, kind, ids = data["tri"], data["house"], data["kind"], [str(i) for i in data["ids"]]
    wide = tri.astype(float)
    flat = np.stack([wide[:, :, 0] + E0, N0 - wide[:, :, 2], wide[:, :, 1]], 2)  # east, north, height
    part, fills, fill_house, lost = np.full(len(tri), -1, "i4"), [], [], collections.Counter()
    order = np.argsort(house, kind="stable")
    at = np.unique(house[order], return_index=True)
    houses, of = [], {}
    for k, own in zip(at[0], np.split(order, at[1][1:])):
        own = own[(kind[own] == 1) | (kind[own] == 2)]
        faces = city.faces_of(flat[own], np.zeros((len(own), 3, 2)), own) if len(own) else []
        if faces:
            houses.append((ids[k], faces))
            of.update({id(f): k for f in faces})
    drawn = Drawn(world / "houses" / name / "near.glb")
    middle, foot = flat.mean(1), flat[:, :, 2].min(1)
    parts, n = collections.defaultdict(list), 0
    for q, host, roof, body in city.standing(houses, lost):
        shape = city.outline(q)
        mine = [f for f in body if f.shape.intersection(shape).area > 0.5 * f.area]
        if not mine:
            lost["no face of its own"] += 1
            continue
        owners = sorted({of[id(f)] for f in mine})
        for f in mine:
            part[f.look[1]] = n
        whole = unary_union([f.shape for f in mine])
        # cheeks, front and the undersides of its lid: upright or hanging over its outline, and nowhere below the roof
        near = np.flatnonzero(np.isin(house, owners) & (part < 0) & ((kind == 0) | (kind == 3)))
        near = near[shapely.dwithin(shapely.points(middle[near, :2]), whole, 0.12)]
        part[near[foot[near] > host.at(middle[near, :2]) - 0.35]] = n
        # the roof goes on under it
        for f in mine:
            for p in shapely.constrained_delaunay_triangles(f.shape.buffer(0.02, join_style=2).difference(roof)).geoms:
                if p.area > 1e-4:
                    c = np.array(shapely.geometry.polygon.orient(p).exterior.coords)[:3]
                    fills.append(np.c_[c[:, 0] - E0, host.at(c), N0 - c[:, 1]])
                    fill_house.append(of[id(f)])
        there = settle_city(q, drawn, collections.Counter())
        record = {k: q[k] if isinstance(q[k], str) else round(float(q[k]), 3) for k in ("kind", "source", "w", "h", "more", "slope", "y")}
        record |= dict(at=[round(float(q["at"][0] - E0), 3), round(float(N0 - q["at"][1]), 3)], turn=[round(float(q["turn"][0]), 4), round(float(-q["turn"][1]), 4)], body=n, set=bool(there))
        if "d" in q:
            record["deep"] = round(float(q["d"]), 3)
        if not there:
            record["why"] = reason(q, drawn)
        if len(owners) > 1:
            record["also"] = [ids[k] for k in owners if ids[k] != q["house"]]
        parts[q["house"]].append(record)
        n += 1
    made = {}
    for h, own in parts.items():
        off = [p for p in own if not p["set"] and p["why"] != NOT_OURS]
        made[h] = dict(asks="city" if off else None, why=sorted({p["why"] for p in off}), unset=len(off), parts=own)
    out.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(out / f"{name}.roof.npz", part=part, fill=np.array(fills, "f4").reshape(-1, 3, 3), fillHouse=np.array(fill_house, "i4"))
    text = dict(version=1, of=hashlib.sha256(tri.tobytes()).hexdigest()[:16], source="Landeshauptstadt Düsseldorf, Vermessungs- und Katasteramt, 3D-Stadtmodell, dl-de/zero-2-0", houses=made)
    (out / f"{name}.roof.json").write_text(json.dumps(text, ensure_ascii=False))
    print(name, text["of"], "parts", n, "set", sum(p["set"] for o in made.values() for p in o["parts"]), "houses", len(made), "asking", sum(bool(o["asks"]) for o in made.values()),
          dict(collections.Counter(p["why"] for o in made.values() for p in o["parts"] if not p["set"])), "on two houses", sum("also" in p for o in made.values() for p in o["parts"]), "fill", len(fills))


if __name__ == "__main__":
    a = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    for name in ("read", "world", "out"):
        a.add_argument(f"--{name}", type=Path, required=True)
    a.add_argument("--tiles", required=True)
    o = a.parse_args()
    for t in o.tiles.split(","):
        square(t, o.read, o.world, o.out)
