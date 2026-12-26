# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2", "mapbox-earcut"]
# ///
"""Proof from the files: nothing of the roadside stands in the space above any road, track or path, whichever road it belongs to.

    uv run tools/bake/motorway/roadside/space.py <stretch folder> [<folder with the roadside's files>]

Reads parts/<square>/roadside.npz and roadside/<square>.json, not what roadside.py thinks it made. Only the closed lanes of
roadworks may hold something. Prints `IN A ROAD'S SPACE` with the place and ends with 1 where something is found; roadside.py
runs it at its end, for its log.
"""
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "structures"))
from check import LOW  # noqa: E402
from lines import Stretch  # noqa: E402

CLEAR = 4.5  # metres over a road that must be clear: the limit of ../check.py. What is put up keeps to a little more (`ROOM` in way.py)
INSIDE = 0.2  # metres into a paving that count: rails stand on its very edge


def points(tri, step=0.4):
    """Points on triangles (n, 3, 3), at most `step` apart: rows along the longest side. Strips of a rail are long and thin, and a grid
    as fine across as along would be a thousand points for each."""
    r, e = np.arange(len(tri)), np.linalg.norm(tri - tri[:, [1, 2, 0]], axis=2)
    j = e.argmax(1)
    a, b, c = tri[r, j], tri[r, (j + 1) % 3], tri[r, (j + 2) % 3]
    long = e[r, j]
    high = np.linalg.norm(np.cross(b - a, c - a), axis=1) / np.maximum(long, 1e-9)
    n, m = (np.ceil(v / step).astype(int).clip(1, 400) for v in (long, high))
    out = [np.zeros((0, 3))]
    for u, v in np.unique(np.stack([n, m], 1), axis=0):
        k = (n == u) & (m == v)
        f, g = (x.ravel()[None, :, None] for x in np.meshgrid(np.linspace(0, 1, u + 1), np.linspace(0, 1, v + 1)))
        A, B, C = a[k, None], b[k, None], c[k, None]
        out.append(((A * (1 - f) + B * f) * (1 - g) + C * g).reshape(-1, 3))
    return np.concatenate(out)


def upright(x, z, lo, hi):
    y = np.append(np.arange(lo, hi, 0.4), hi)
    return np.stack([np.full(len(y), x), y, np.full(len(y), z)], 1)


def things(folder, t):
    """Points on everything of a square, and what each belongs to."""
    P, what = [np.zeros((0, 3))], []

    def add(p, name):
        P.append(p)
        what.extend([name] * len(p))

    f, g = folder / "parts" / t / "roadside.npz", folder / "roadside" / f"{t}.json"
    if f.exists():
        with np.load(f) as z:
            for k in z.files:
                if len(z[k]):
                    add(points(z[k][:, :, :3].astype(float)), k.removeprefix("draw:"))
    d = json.loads(g.read_text()) if g.exists() else {}
    for s in d.get("signs", []):
        c, n = np.cos(s["r"]), np.sin(s["r"])
        for a, high, _ in s["posts"]:
            add(upright(s["x"] + c * a, s["z"] - n * a, s["y"], s["y"] + high), "sign post")
        _, mid, w, h = s["face"][:4]
        for a in np.linspace(-w / 2, w / 2, max(2, int(w / 0.4) + 1)):
            add(upright(s["x"] + c * a, s["z"] - n * a, s["y"] + mid - h / 2, s["y"] + mid + h / 2), "sign")
    for x, y, z, *_ in np.array(d.get("delin", []), float).reshape(-1, 6):
        add(upright(x, z, y, y + 1.0), "delineator")
    return np.concatenate(P), np.array(what)


def main(stretch, folder):
    st, found = Stretch(stretch), []
    f = folder / "roadside-lines.json"
    works = json.loads(f.read_text())["works"] if f.exists() else []
    for t in st.tiles:
        P, what = things(folder, t)

        if not len(P):
            continue
        q = P[:, [0, 2]]
        for c in st.near(shapely.box(*q.min(0), *q.max(0))):
            if c.kind == "rail":
                continue
            # the cheap questions first: most points lie beside every road, and few of the rest at its height
            d, i = c.tree.query(q, distance_upper_bound=max(c.wl.max(), c.wr.max()) + 2 * c.ds)
            k = np.flatnonzero(np.isfinite(d))
            k = k[np.abs(P[k, 1] - c.h[i[k]] - CLEAR / 2) < CLEAR / 2 + 3]
            if len(k):
                inside = c.inside(q[k])
                k, inside = k[inside > INSIDE], inside[inside > INSIDE]
            if not len(k):
                continue
            s, lat, _ = c.local(q[k])
            dy = P[k, 1] - c.val("h", s)
            m = (dy > LOW - 0.5) & (dy < CLEAR + 0.5)  # where the line runs into an earlier one its surface is that one's
            if m.any():
                dy[m] = P[k[m], 1] - st.y(c, q[k[m]])
            bad = (dy > LOW) & (dy < CLEAR)
            for w in works:
                if w["line"] == c.i:
                    bad &= ~((s > w["taperFrom"] - 5) & (s < w["openAt"] + 5) & (lat > 0))
            if bad.any():
                j = np.flatnonzero(bad)[int(inside[bad].argmax())]
                found.append((c.i, c.kind, t, round(float(s[j])), P[k[j]].round(1).tolist(), float(dy[j]), float(inside[j]), dict(Counter(what[k[bad]].tolist()))))
    for h in found:
        print("  IN A ROAD'S SPACE: line %d (%s) in %s at %d m, e.g. %s, %.2f m above it, %.2f m inside, %s" % h)
    print(f"space above the roads of {st.name}: {len(found)} places with something of the roadside")
    return len(found)


if __name__ == "__main__":
    sys.exit(1 if main(Path(sys.argv[1]), Path(sys.argv[-1])) else 0)
