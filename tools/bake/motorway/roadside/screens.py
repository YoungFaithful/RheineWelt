"""Motorway roadside: noise walls. Mapped ones where OpenStreetMap has them, generated ones where people live close to a carriageway."""
import re
import zlib

import numpy as np
import shapely
from scipy import ndimage as ndi

import rails as ra

PANEL = 4.0  # metres from post to post
OFF = 2.6  # metres from the paving to a generated wall: behind the rail, before the slope
NEAR = 75.0  # metres from the wall to a housing area
LOOKS = ("noise_green", "noise_grey", "noise_beige", "noise_green")


def pick(q, n):
    """The same number every time for the same place, and for all of a wall 1 km around."""
    return zlib.crc32(f"{int(q[0] // 1000)} {int(q[1] // 1000)}".encode()) % n


def panels(R, q, base, h, look, face_to, solid=True, glass=False, tapers=(True, True)):
    """A wall along points `q` one panel apart, foot at `base`. Tops are level per panel and step by half a metre."""
    soup = R.soup
    n = len(q) - 1
    if n < 2:
        return 0.0
    foot = np.minimum(base[:-1], base[1:])
    level = ndi.gaussian_filter1d((base[:-1] + base[1:]) / 2, 4, mode="nearest")
    top = np.ceil((level + h) * 2) / 2
    for i in range(min(3, n // 3)):  # its ends come down in steps
        if tapers[0]:
            top[i] -= (3 - i) * 0.5
        if tapers[1]:
            top[n - 1 - i] -= (3 - i) * 0.5
    d = np.diff(q, axis=0)
    long = np.hypot(*d.T)
    d /= long[:, None] + 1e-9
    side = np.stack([-d[:, 1], d[:, 0]], 1)
    side *= np.sign(((face_to - (q[:-1] + q[1:]) / 2) * side).sum(1))[:, None]  # towards the road
    s = np.concatenate([[0], np.cumsum(long)])
    P = lambda p, y: np.array([p[0], y, p[1]])
    i = 0
    while i < n:  # panels with one top that lie in a line are one piece
        j = i + 1
        while j < n and j - i < 6 and top[j] == top[i] and (d[j] @ d[i]) > 0.9998 and abs(foot[j] - foot[i]) < 0.6:
            j += 1
        low, t = foot[i:j].min() - 0.5, top[i]
        N = np.array([side[i][0], 0, side[i][1]])
        a, b = q[i], q[j]
        rows = [low, *np.arange(t - max(1, int((t - low) / 1.0)) + 0.0, t - 0.5, 1.0), t]
        rows = [r for k, r in enumerate(rows) if k == 0 or r > low + 0.3]
        for k in range(len(rows) - 1):
            kind = "noise_glass" if glass or (k == len(rows) - 2 and look == "glass") else look
            dirt = (0.8 if k == 0 else 0.15 + 0.35 * (k % 2))
            for sg in (1, -1):
                c = [P(a, rows[k]), P(b, rows[k]), P(b, rows[k + 1]), P(a, rows[k + 1])]
                c = [p + N * sg * 0.06 for p in c]
                f = np.array([(c[0], c[1], c[2]), (c[0], c[2], c[3])])
                uv = np.array([((rows[k], s[i]), (rows[k], s[j]), (rows[k + 1], s[j])), ((rows[k], s[i]), (rows[k + 1], s[j]), (rows[k + 1], s[i]))])
                if np.cross(f[0][1] - f[0][0], f[0][2] - f[0][0]) @ N * sg < 0:
                    f, uv = f[:, ::-1], uv[:, ::-1]
                soup.add(kind, f, uv, np.broadcast_to([dirt, 1.0], (2, 3, 2)), solid=False)
        c = [P(a, t) - N * 0.08, P(b, t) - N * 0.08, P(b, t) + N * 0.08, P(a, t) + N * 0.08]
        soup.add("galvanised" if glass else "concrete_light", np.array([(c[0], c[1], c[2]), (c[0], c[2], c[3])]), solid=False, up=True)
        if solid:
            f = np.array([(P(a, low), P(b, low), P(b, t)), (P(a, low), P(b, t), P(a, t))])
            soup.add("", f, draw=False)
        i = j
    for i in range(n + 1):  # posts
        k = min(i, n - 1)
        t = max(top[max(0, i - 1)], top[k])
        soup.box("galvanised", q[i], d[k], (0.09, 0.13), base[i] - 0.3, t + 0.04, solid=False)
    for i in range(18, n - 6, 75):  # a door every 300 m
        m = (q[i] + q[i + 1]) / 2
        soup.box("steel_red" if look != "noise_wall" else "fascia_blue", m, d[i], (0.55, 0.1), base[i] - 0.1, base[i] + 2.1, solid=False)
    return float(s[-1])


def along(p, step=PANEL):
    g = shapely.LineString(p)
    return shapely.get_coordinates(shapely.line_interpolate_point(g, np.linspace(0, g.length, max(2, int(round(g.length / step)) + 1))))


def build(R):
    """→ metres mapped, metres generated"""
    W = R.w
    fast = [l for l in W.paved if l.fast]
    tree = shapely.STRtree([l.geom for l in fast])
    metres = {"mapped": 0.0, "generated": 0.0}

    def put(q, base, h, look, sort, glass=False, solid=True, tapers=(True, True)):
        """A wall, open wherever it would stand in a road: also in one that runs under this one."""
        hit = np.zeros(len(q) - 1, bool)
        for f in np.linspace(0, 1, 9):
            y = base[:-1] * (1 - f) + base[1:] * f
            hit |= W.taken(q[:-1] * (1 - f) + q[1:] * f, y - 0.9, y + h + 0.5)
        if hit.any():
            R.notes.append(f"noise wall open over {float(np.hypot(*np.diff(q, axis=0).T)[hit].sum()):.0f} m for a road at {q[int(hit.argmax())].round().astype(int).tolist()}")
        for u, v in ra.runs_of(~hit):
            if v - u > 2:
                stand(q[u:v + 1], base[u:v + 1], h, look, sort, glass, solid, (tapers[0] or u > 0, tapers[1] or v < len(hit)))

    def stand(q, base, h, look, sort, glass, solid, tapers):
        near = fast[int(tree.nearest(shapely.Point(*q[len(q) // 2])))]
        face_to = shapely.get_coordinates(shapely.line_interpolate_point(near.geom, shapely.line_locate_point(near.geom, shapely.points((q[:-1] + q[1:]) / 2))))
        inside = np.array([W.square(p) is not None for p in q])
        if not inside.any():
            return
        panels(R, q, base, h, look, face_to, solid, glass, tapers)
        metres[sort] += float(np.hypot(*np.diff(q, axis=0).T)[inside[:-1]].sum())
        v = face_to[len(q) // 2 - 1] - q[len(q) // 2 - 1]
        v = v / (np.hypot(*v) + 1e-9)
        R.screens.append({"points": np.round(np.stack([q[:, 0], base, q[:, 1]], 1), 2).tolist(), "height": h, "from": sort, "type": "glass" if glass else "concrete" if look == "noise_wall" else "panel", "face": [round(float(x), 3) for x in v]})

    mapped = []
    for i, t, p, _ in R.strip["ways"]:
        if t.get("wall") != "noise_barrier" and t.get("barrier") != "noise_barrier" or len(p) < 2:
            continue
        g = shapely.LineString(p)
        if g.length < 12 or not len(tree.query(g, "dwithin", distance=70)):
            continue
        mapped.append(g)
        q = along(p)
        m = re.match(r"[\d.]+", t.get("height", ""))
        h = float(m[0]) if m else 3.5 + 0.5 * pick(q[0], 4)
        look = {"concrete": "noise_wall", "metal": "noise_grey", "wood": "noise_beige"}.get(t.get("material")) or LOOKS[pick(q[0], len(LOOKS))]
        y = W.ground(q)
        over = np.zeros(len(q), bool)
        for k in tree.query(g, "dwithin", distance=25):  # on a bridge it stands on its edge
            l = fast[k]
            s, lat, off = l.local(q)
            m = l.span("bridge", s, 2) & (off < 1) & (np.abs(lat) < l.v("right", s) + 4)
            y[m] = l.v("y", s)[m]
            over |= m
        y = np.where(np.isnan(y), np.nanmean(y) if (~np.isnan(y)).any() else np.nan, y)
        if np.isnan(y).any():
            y = fast[int(tree.nearest(g))].v("y", fast[int(tree.nearest(g))].local(q)[0])
        ok = W.room(q, y, (), 4.0) > 0.7
        for part, glass in ((ok & ~over, False), (ok & over, True)):
            for u, v in ra.runs_of(part):
                if v - u > 2:
                    put(q[u:v], y[u:v], h if not glass else min(h, 3.0), look, "mapped", glass)
    known = shapely.STRtree(mapped)
    homes = shapely.STRtree([g for _, t, g in R.strip["areas"] if t.get("landuse") == "residential"])
    for l in W.paved:
        if l.kind != "main":
            continue
        s = np.arange(0, l.L, PANEL)
        off = ra.even(l.v("right", s), PANEL) + OFF
        q, y = l.at(s, off), l.v("y", s)
        far = l.at(s, off + 14)
        pts = shapely.points(q)
        lived = np.zeros(len(s), bool)
        lived[np.unique(homes.query(shapely.points(l.at(s, off + 25)), "dwithin", distance=NEAR - 25)[0])] = True
        if len(mapped):
            lived[np.unique(known.query(pts, "dwithin", distance=45)[0])] = False
        g = W.ground(q)
        deep = np.nan_to_num(W.ground(far) - y, nan=0) > 3.5  # a cutting is wall enough
        bridge = l.span("bridge", s, 4)
        for a, *_ in l.under:
            lived &= np.abs(s - a) > 10
        want = ndi.binary_opening(ndi.binary_closing(np.pad(lived & ~deep, 40), np.ones(21)), np.ones(41))[40:-40]
        ok = want & (W.room(q, y, (l.id,), 4.0) > 1.0) & ~l.span("tunnel", s, 20)
        for u, v in ra.runs_of(ok):
            if (v - u) * PANEL < 60:
                continue
            look, h = LOOKS[pick(q[u], len(LOOKS))], 3.5 + 0.5 * pick(q[u], 4)
            foot = np.where(np.isnan(g), y - 0.3, g)
            cut = [u, *(np.flatnonzero(np.diff(bridge[u:v].astype(int))) + u + 1), v]
            for a, b in zip(cut, cut[1:]):
                over = bool(bridge[a])
                e = min(b + 1, v)  # pieces share a post
                if e - a < 3:
                    continue
                p = l.at(s[a:e], off[a:e] - (OFF - 0.75)) if over else q[a:e]
                put(p, y[a:e] if over else foot[a:e], 2.5 if over else h, look, "generated", over, not over, (a == u, b == v))
            R.need[l.id, 1].append((s[u] - 40, s[v - 1] + 20))
    return metres["mapped"], metres["generated"]
