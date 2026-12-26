"""The two Rhine bridges of the motorways outside the city: places of their piers, pylons and cables. Used by build.py.

Also the light masts of the Sonnborner Kreuz (52 of concrete, 30 to 54 m, there until 2017; their places are a guess).
Measures: German Wikipedia, "Flughafenbrücke" and "Rheinbrücke Leverkusen" (the bridge of 1965, which stood in 2005), "Autobahnkreuz Wuppertal-Sonnborn".
What those do not say (where a cable is tied to the deck, how far the V opens, colours) is a guess.
"""
import numpy as np
import shapely

UP = np.array([0, 1.0, 0])
#: `ways`: map ways of both carriageways; `spans`: metres, from west to east; `main`: the one over the river; heights over the road
KNOWN = [
    {"name": "Flughafenbrücke", "ways": {4725663, 4725664}, "spans": [63.0] * 7 + [287.5] + [63.0] * 8 + [54.0], "main": 7, "thick": 3.8,
     "pylon": "vee", "high": 34.0, "open": 24.0, "ties": [44, 61, 78, 95, 112, 129], "double": False},
    {"name": "Leverkusener Rheinbrücke", "ways": {909673375, 909673377}, "spans": [62.0] * 6 + [97.4, 106.26, 280.0, 106.26, 97.4], "main": 8, "thick": 4.2,
     "pylon": "mast", "high": 45.1, "ties": [53, 104], "double": True},
]


def known(c, s0, s1):
    ids = {int(w["id"][1:]) for w in c.ways if w["from"] < s1 and w["to"] > s0}
    return next((k for k in KNOWN if ids & k["ways"] and s1 - s0 > 0.8 * sum(k["spans"])), None)


def partner(st, c, k):
    return next((o for o in st.lines if o is not c and any(int(w["id"][1:]) in k["ways"] for w in o.ways)), None)


def places(self, c, s0, s1, k):
    """Distances of the piers on this carriageway, and of the two under the pylons. Both carriageways get theirs from the one with the smaller number."""
    o = partner(self.st, c, k)
    m = o if o is not None and o.i < c.i else c
    a, b = (s0, s1) if m is c else sorted(m.local(np.array([self.at(c, v)[0] for v in (s0, s1)]))[0])
    spans, main = k["spans"], k["main"]
    if self.at(m, b)[0][0] < self.at(m, a)[0][0]:  # the line runs west
        spans, main = spans[::-1], len(spans) - 1 - main
    f = (b - a) / sum(spans)
    # the main span keeps its true length, the others share what the map's bridge is longer or shorter
    rest = ((b - a) - spans[main]) / (sum(spans) - spans[main])
    at = a + np.cumsum([x if i == main else x * rest for i, x in enumerate(spans)])[:-1]
    if m is not c:
        at = np.sort(c.local(np.array([self.at(m, v)[0] for v in at]))[0])
        if self.at(c, at[-1])[0][0] - self.at(c, at[0])[0][0] < 0 < self.at(m, b)[0][0] - self.at(m, a)[0][0] or self.at(c, at[-1])[0][0] - self.at(c, at[0])[0][0] > 0 > self.at(m, b)[0][0] - self.at(m, a)[0][0]:
            main = len(spans) - 1 - main  # the two carriageways run against each other
    assert 0.9 < f < 1.1, (k["name"], f)
    return at, (at[main - 1], at[main])


def prism(soup, kind, a, b, u, wa, wb, v=None, solid=False):
    """A bar from a to b; half widths (along u, along the other direction) at both ends."""
    d = (b - a) / np.linalg.norm(b - a)
    v = np.cross(d, u) if v is None else v
    v = v / np.linalg.norm(v)
    ring = lambda p, w: [p + u * w[0] * i + v * w[1] * j for i, j in ((1, 1), (1, -1), (-1, -1), (-1, 1))]  # noqa: E731
    A, B = ring(a, wa), ring(b, wb)
    f = []
    for i in range(4):
        j = (i + 1) % 4
        f += [(A[i], A[j], B[i]), (B[i], A[j], B[j])]
    f = np.array(f + [(B[0], B[1], B[2]), (B[0], B[2], B[3])])
    out = f.mean(1) - (a + b) / 2
    out[-2:] = d
    turned = (np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]) * out).sum(1) < 0
    f[turned] = f[turned][:, ::-1]
    uv = np.stack([f @ d, f @ v], 2)
    soup.add(kind, f, uv, solid=solid)


def pylons(self, c, at, k):
    """Between the two carriageways; made once, by the line with the smaller number."""
    st, soup = self.st, self.soup
    o = partner(st, c, k)
    if o is None or o.i < c.i:
        return

    def axis(s):
        """Middle between the two pavings, how wide the space is, direction."""
        p, n, d = self.at(c, s)
        so, lat, _ = o.local(p[None])
        q, m, _ = self.at(o, float(so[0]))
        sign = np.sign((q - p) @ n)
        e = p + n * sign * c.val("wl" if sign < 0 else "wr", s)
        t = np.sign((p - q) @ m)
        g = q + m * t * o.val("wl" if t < 0 else "wr", so)[0]
        y = (c.val("h", s) + o.val("h", so)[0]) / 2
        return np.array([(e + g)[0] / 2, float(y), (e + g)[1] / 2]), float(np.hypot(*(e - g))), np.array([d[0], 0, d[1]])

    for s in at:
        foot, free, d = axis(s)
        side = np.array([-d[2], 0, d[0]])
        w = max(0.3, free / 2 - 0.03)
        top = []

        def leg(lean, along0, along1, wide):
            """Slim between the lanes, wider above the lorries."""
            q = lambda h: foot + UP * h + d * lean * h / k["high"]  # noqa: E731
            prism(soup, "concrete_light", q(-1.5), q(4.9), side, (w, along0), (w, along0), d, solid=True)
            prism(soup, "concrete_light", q(4.9), q(7.0), side, (w, along0), (wide, along0), d)
            prism(soup, "concrete_light", q(7.0), q(k["high"]), side, (wide, along0), (wide, along1), d)

        if k["pylon"] == "vee":
            for sign in (1, -1):
                leg(sign * k["open"], 1.5, 1.2, 1.1)
                top.append((sign, foot + UP * (k["high"] - 1.0) + d * sign * k["open"]))
            prism(soup, "concrete_light", top[1][1], top[0][1], UP, (0.9, 0.9), (0.9, 0.9), side)
        else:
            leg(0, 0.9, 1.25, 1.4)
            top = [(sign, foot + UP * k["high"]) for sign in (1, -1)]
        for sign, head in top:
            for i, x in enumerate(k["ties"]):
                e, _, _ = axis(s + sign * x)
                f = (len(k["ties"]) - 1 - i) / max(1, len(k["ties"]) - 1)
                h = head - UP * ((9.0 * f if k["pylon"] == "vee" else 14.0 * f) + 0.8)
                if k["pylon"] == "vee":
                    h = h - d * sign * k["open"] * (9.0 * f) / k["high"]
                for off in ((-0.55, 0.55) if k["double"] else (0,)):
                    up, low = (0, 0.16) if off else (0, 0.0)
                    prism(soup, "galvanised", e + side * np.sign(off) * low + UP * 0.3, h + side * off + UP * up, side, (0.13, 0.13), (0.13, 0.13))
    self.long.append({"name": k["name"], "pylons": [[round(float(v), 1) for v in axis(s)[0]] for s in at], "high": k["high"], "free": round(min(axis(s)[1] for s in at), 2)})


SONNBORN, REACH, MASTS = (15900.0, -9850.0), 620.0, 52


def masts(self):
    """High masts between the roads of the Sonnborner Kreuz: as far from each other as they can stand, never nearer than 4 m to a paving."""
    st = self.st
    if not st.region.intersects(shapely.Point(SONNBORN).buffer(REACH)):
        return
    g = np.arange(-REACH, REACH + 1, 20)
    q = np.stack(np.meshgrid(g, g), -1).reshape(-1, 2) + SONNBORN
    q = q[(np.hypot(*(q - SONNBORN).T) < REACH) & shapely.contains_xy(st.region, *q.T)]
    fast = shapely.union_all([shapely.LineString(c.p) for c in st.lines if c.kind in ("main", "link")])
    every = shapely.union_all([p for p, c in zip(st.pave, st.lines)])  # paving and 6 m
    p = shapely.points(q)
    q = q[(shapely.distance(p, fast) < 45) & ~shapely.intersects(every, p)]
    q = q[np.isfinite(st.ground(q))]
    if not len(q):
        return
    at, far = [int(np.argmin(np.hypot(*(q - SONNBORN).T)))], np.full(len(q), np.inf)
    while len(at) < MASTS:
        far = np.minimum(far, np.hypot(*(q - q[at[-1]]).T))
        if far.max() < 55:
            break
        at.append(int(np.argmax(far)))
    for k in at:
        y, high = float(st.ground(q[k:k + 1])[0]), 30 + (int(abs(q[k][0]) * 7 + abs(q[k][1]) * 3) % 5) * 6
        for a, b, r in ((-1, high * 0.4, 0.55), (high * 0.4, high * 0.75, 0.42), (high * 0.75, high, 0.3)):
            self.soup.drum("concrete_light", q[k], r, y + a, y + b, 8, solid=a < 0)
        self.soup.drum("steel_dark", q[k], 1.9, y + high - 0.4, y + high + 0.3, 8, solid=False)
    self.long.append({"name": "Sonnborner Kreuz", "masts": [[round(float(v), 1) for v in q[k]] for k in at]})
