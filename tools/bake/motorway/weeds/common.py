"""Motorway weeds and graffiti: what both need. Chance comes from the place (OSM way, metres), never from a clock or a line number."""
import json
import sys
import zlib
from pathlib import Path

import numpy as np
import shapely  # noqa: F401

sys.path[:0] = [str(Path(__file__).resolve().parents[1] / "roadside")]
from way import Ways  # noqa: E402,F401

T = 500


def rng(*key):
    return np.random.default_rng(zlib.crc32(repr(key).encode()))


def noise(s, wave, *key):
    """0 to 1, smooth along `s`, one hill per `wave` metres."""
    s = np.asarray(s, float) / wave
    i = np.floor(s).astype(int)
    if not len(i):
        return s
    v = rng(*key).random(i.max() - min(i.min(), 0) + 2)
    i0 = i - min(i.min(), 0)
    f = s - i
    f = f * f * (3 - 2 * f)
    return v[i0] * (1 - f) + v[i0 + 1] * f


def clumps(s, *key, bare=0.38):
    """0 to 1 along `s`: thick clumps, thin stretches and nothing at all in between."""
    v = 0.45 * noise(s, 2.7, "small", *key) + 0.55 * noise(s, 11, "large", *key)
    return np.clip((v - bare) * 3.6, 0, 1)


def spots(q, wave, *key):
    """0 to 1, smooth over the ground at points (n, 2): what grows in one place looks alike."""
    q = np.asarray(q, float) / wave
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    k = zlib.crc32(repr(key).encode())

    def at(a, b):
        h = (i[:, 0] + a) * 73856093 ^ (i[:, 1] + b) * 19349663 ^ k
        h = (h ^ h >> 13) * 1274126177 & 0x7FFFFFFF
        return ((h ^ h >> 16) & 0xFFFF) / 65535
    return (at(0, 0) * (1 - f[:, 0]) + at(1, 0) * f[:, 0]) * (1 - f[:, 1]) + (at(0, 1) * (1 - f[:, 0]) + at(1, 1) * f[:, 0]) * f[:, 1]


def along(p):
    """Metres along a line of points (n, 2 or 3), level."""
    return np.concatenate([[0], np.cumsum(np.hypot(p[1:, 0] - p[:-1, 0], p[1:, -1] - p[:-1, -1]))])


def way_of(l):
    return l.d["ways"][0]["id"] if l.d.get("ways") else l.id


def read_lines(folder):
    f = folder / "roadside-lines.json"
    return json.loads(f.read_text()) if f.exists() else {"rails": [], "walls": [], "feet": [], "works": []}


# ---------------------------------------------------------------- faces of bridges
def faces(folder, ways):
    """→ (faces [(corner, along (3), up (3), normal (3))], round piers [(x, z, radius, top)]). Rectangles from `faces` of structures.json;
    where it has none they are read from the upright concrete of the layer files, as the round piers always are."""
    f = folder / "structures.json"
    told = json.loads(f.read_text()) if f.exists() else {}
    seen, piers = read_faces(folder, ways)
    if told.get("faces"):
        seen = [f for f in (rectangle(q) for q in told["faces"]) if f]
    return seen, piers


def rectangle(q):
    corner, u, v, n = (np.array(q[k], float) for k in ("at", "along", "up", "out"))
    if abs(u[1]) > abs(v[1]):
        u, v = v, u
    if v[1] < 0:
        corner, v = corner + v, -v
    if np.cross(u, v) @ n < 0:
        corner, u = corner + u, -u
    return (corner, u, v, n) if np.linalg.norm(u) > 1 and np.linalg.norm(v) > 1 else None


def read_faces(folder, ways):
    tris = []
    for t in ways.squares:
        for name in ("structures", "carriageway"):
            f = folder / "parts" / t / f"{name}.npz"
            if f.exists():
                z = np.load(f)
                if "draw:concrete" in z.files:
                    tris.append(z["draw:concrete"][:, :, :3].astype(float))
                    break
    if not tris:
        return [], []
    tris = np.concatenate(tris)
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    n /= np.linalg.norm(n, axis=1)[:, None] + 1e-12
    keep = np.abs(n[:, 1]) < 0.05
    tris, n = tris[keep], n[keep]
    edges, out, drums = {}, [], {}
    for i, t in enumerate(tris):
        k = [tuple(np.round(p, 2)) for p in t]
        for a in range(3):
            edges.setdefault((tuple(sorted((k[a], k[(a + 1) % 3])))), []).append(i)
    done = set()
    for e, who in edges.items():
        for i in who:
            for j in who:
                if i >= j or n[i] @ n[j] < 0.999 or (i, j) in done:
                    continue
                done.add((i, j))
                p = np.concatenate([tris[i], tris[j]])
                u = np.array([-n[i][2], 0, n[i][0]])
                u = u if np.cross(u, [0, 1, 0]) @ n[i] > 0 else -u
                a, y = p @ u, p[:, 1]
                mid = (a.min() + a.max()) / 2
                left, right = y[a < mid], y[a >= mid]
                if len(left) < 2 or len(right) < 2 or len(np.unique(np.round(p, 2), axis=0)) != 4:
                    continue
                lo, hi, w = max(left.min(), right.min()), min(left.max(), right.max()), a.max() - a.min()
                if hi - lo < 1:
                    continue
                c = p[0] - u * a[0]
                corner = np.array([c[0], lo, c[2]]) + u * a.min()
                if w < 0.6:
                    m = corner + u * w / 2 - n[i] * w / 2 / np.tan(np.pi / 8)
                    r = w / 2 / np.sin(np.pi / 8)
                    drums.setdefault(tuple(np.round([m[0], m[2]], 0)), []).append((m[0], m[2], r, hi))
                elif w > 1:
                    out.append((corner, u * w, np.array([0, hi - lo, 0]), n[i]))
    if out:
        # a wall that is drawn from both sides: the side counts that looks at open air
        g = ways.ground(np.array([(c + u / 2 + n * 3)[[0, 2]] for c, u, v, n in out]))
        best = {}
        for f, y in zip(out, g):
            k = tuple(np.round(f[0] + f[1] / 2 + f[2] / 2, 1))
            if y < f[0][1] + f[2][1] - 1.2 and (k not in best or y < best[k][1]):
                best[k] = (f, y)
        out = [f for f, _ in best.values()]
    return out, [v[0] for v in drums.values() if len(v) >= 5]
