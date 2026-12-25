# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "shapely>=2", "mapbox-earcut"]
# ///
"""Proof from the files: no triangle of the structures (drawn or solid) stands in the space above any paving.

    uv run tools/bake/motorway/structures/check.py <stretch folder> [<folder with the structures' parts>]

Reads parts/<square>/structures.npz, not what build.py thinks it made: every triangle is sampled at least every
0.4 m and each point asked against every line of the alignment (from 5 cm to 4.7 m above it, hard shoulder included).
"""
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lines import Stretch  # noqa: E402

LOW, HIGH = 0.05, 4.7


def points(tri, step=0.4):
    """Points on triangles (n, 3, 3), at most `step` apart."""
    out = []
    n = np.ceil(np.linalg.norm(tri - tri[:, [1, 2, 0]], axis=2).max(1) / step).astype(int).clip(1, 400)
    for k in np.unique(n):
        i, j = np.meshgrid(np.arange(k + 1), np.arange(k + 1))
        m = i + j <= k
        a, b = i[m] / k, j[m] / k
        t = tri[n == k]
        out.append((t[:, None, 0] * (1 - a - b)[None, :, None] + t[:, None, 1] * a[None, :, None] + t[:, None, 2] * b[None, :, None]).reshape(-1, 3))
    return np.concatenate(out)


def driving(st, P, each=None):
    """Which of the points P stand in the space above a paving, 5 cm to 4.7 m. `each(line, near, height, inside, bad)` is told about every line."""
    out, q = np.zeros(len(P), bool), P[:, [0, 2]]
    if not len(P):
        return out
    for c in st.near(shapely.box(*q.min(0), *q.max(0))):
        if c.kind == "rail":
            continue
        near = np.flatnonzero(np.isfinite(c.tree.query(q, distance_upper_bound=30)[0]))
        if not len(near):
            continue
        p = P[near]
        s, inside = c.local(p[:, [0, 2]])[0], c.inside(p[:, [0, 2]])
        on, dy = inside > 0.02, p[:, 1] - c.val("h", s)
        m = on & (dy > LOW - 0.5) & (dy < HIGH + 0.5)  # where the line runs into an earlier one its surface is that one's
        if m.any():
            dy[m] = p[m, 1] - st.y(c, p[m][:, [0, 2]])
        bad = on & (dy > LOW) & (dy < HIGH)
        out[near[bad]] = True
        if each:
            each(c, p, dy, inside, bad)
    return out


def cut(st, A):
    """Triangles (n, 3, 3 or more; x, y, z first) without what stands in the driving space, cut to pieces of about a metre there; and how many were cut."""
    keep, n = [], 0
    while len(A):
        k = np.ceil(np.linalg.norm(A[:, :, :3] - A[:, [1, 2, 0], :3], axis=2).max(1) / 0.4).astype(int).clip(1, 400)
        o = np.argsort(k, kind="stable")  # the order of `points`
        A, k = A[o], k[o]
        i = np.repeat(np.arange(len(A)), (k + 1) * (k + 2) // 2)
        hit = np.zeros(len(A), bool)
        hit[i[driving(st, points(A[:, :, :3]))]] = True
        keep.append(A[~hit])
        A = A[hit]
        n = n or len(A)
        e = np.linalg.norm(A[:, :, :3] - A[:, [1, 2, 0], :3], axis=2)
        A, e = A[e.max(1) > 1], e[e.max(1) > 1]  # the smaller ones are gone
        if len(A):
            j, r = e.argmax(1), np.arange(len(A))
            a, b, c = A[r, j], A[r, (j + 1) % 3], A[r, (j + 2) % 3]
            m = (a + b) / 2
            A = np.concatenate([np.stack([a, m, c], 1), np.stack([m, b, c], 1)])
    return np.concatenate(keep) if keep else A, n


def main():
    st = Stretch(Path(sys.argv[1]))
    parts = Path(sys.argv[-1])
    lowest, hits = defaultdict(lambda: 99.0), []
    for t in st.tiles:
        f, g = parts / "parts" / t / "structures.npz", parts / "structures" / f"{t}.json"
        P, what = [], []
        if f.exists():
            with np.load(f) as z:
                for k in z.files:
                    if len(z[k]):
                        P.append(points(z[k][:, :, :3].astype(float)))
                        what += [k.removeprefix("draw:")] * len(P[-1])
        for r in json.loads(g.read_text())["slide"] if g.exists() else []:
            l = np.array(r["line"][2:]).reshape(-1, 5)[:, :3]
            w = np.stack([l + [0, r["low"], 0], l + [0, r["high"], 0]], 1)
            P.append(points(np.concatenate([np.stack([w[:-1, 0], w[1:, 0], w[:-1, 1]], 1), np.stack([w[:-1, 1], w[1:, 0], w[1:, 1]], 1)])))
            what += ["slide"] * len(P[-1])
        if not P:
            continue
        P, what = np.concatenate(P), np.array(what)

        def each(c, p, dy, inside, bad):
            above = (inside > 0.02) & (dy > HIGH - 0.4)
            if above.any():
                lowest[c.kind] = min(lowest[c.kind], float(dy[above].min()))
            if bad.any():
                k = np.flatnonzero(bad)[np.argmax(np.minimum(dy[bad] - LOW, HIGH - dy[bad]))]
                w = what[np.isfinite(c.tree.query(P[:, [0, 2]], distance_upper_bound=30)[0])]
                hits.append((c.i, c.kind, t, int(bad.sum()), [round(float(v), 1) for v in p[k]], round(float(dy[k]), 2), round(float(inside[k]), 2), dict(Counter(w[bad].tolist()))))

        driving(st, P, each)
    print(f"{st.name}: lowest thing above a paving", {k: round(v, 2) for k, v in lowest.items()}, "-", len(hits), "places with something in the driving space")
    for h in hits:
        print("  line %d (%s) in %s: %d points, e.g. %s, %.2f m above the road, %.2f m inside the paving, %s" % h)


if __name__ == "__main__":
    main()
