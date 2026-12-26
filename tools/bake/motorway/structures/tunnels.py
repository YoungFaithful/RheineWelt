"""Tunnels of the motorway corridors: walls, ceiling, lamps, doors and portals inside the trench that the carriageway layer
digs and covers with the hill (docs/dev/motorway.md, Tunnels). Used by build.py; `self` is its Builder."""
import numpy as np

UP = np.array([0, 1.0, 0])
WALL = 0.9  # metres from the paving to a wall
CEILING = 4.87  # over the road
COVER = 5.6  # the hill begins here
TILES = 3.1  # the light band of a wall ends here
WING, LEAD = 1.9, 30.0  # the wing's distance at its outer end, and how far that is before the portal: flat enough to slide along at speed
SIDE = 7.0  # metres the portal reaches into the bank


def spans(c):
    """Runs of a line in a tunnel, over the joints of its ways."""
    out = []
    for a, b in sorted((s["from"], s["to"]) for s in c.spans if s["kind"] == "tunnel"):
        if out and a - out[-1][1] < 12:
            out[-1][1] = max(b, out[-1][1])
        else:
            out.append([a, b])
    return out


def tag(c, s, key):
    return next((w["tags"].get(key) for w in c.ways if w["from"] <= s <= w["to"] and w["tags"].get(key)), None)


def build(self, c, a, b):
    st, soup = self.st, self.soup
    k = c.s[(c.s > a + 0.5) & (c.s < b - 0.5)]
    k = np.concatenate([[a], k[self.keep(c, k)], [b]])
    P, D = (np.stack([np.interp(k, c.s, v[:, i]) for i in (0, 1)], 1) for v in (c.p, c.d))
    D /= np.hypot(*D.T)[:, None]
    N = np.stack([-D[:, 1], D[:, 0]], 1)
    mid = (a + b) / 2
    gallery = tag(c, mid, "tunnel") == "avalanche_protector"
    # the open side of a gallery is the one towards the valley
    p, n, _ = self.at(c, mid)
    g = st.ground(np.stack([p - n * 30, p + n * 30]))
    valley = -1 if np.isfinite(g).all() and g[0] < g[1] else 1
    roof, wall_at = [], {}
    for sign, w in ((-1, c.val("wl", k)), (1, c.val("wr", k))):
        lr = (lambda x, y: (x, y)) if sign > 0 else (lambda x, y: (y, x))
        edge = P + N * (sign * w)[:, None]
        y = st.y(c, edge)
        gap, _ = st.gap(c, edge, y)
        e = np.where(gap < 2 * WALL + 0.3, np.clip(gap / 2 - 0.12, 0.02, WALL), WALL)
        solid = gap > 0.5  # nearer the two roads are one room
        pt = lambda o, dy, w=w, y=y, sign=sign: np.concatenate([P + N * (sign * (w + o))[:, None], (y + dy)[:, None]], 1)[:, [0, 2, 1]]  # noqa: E731,B023
        out = np.where(solid, e, np.clip(gap / 2, 0, None))
        kerb = np.minimum(0.12, e * 0.5)
        soup.quads("concrete_light", *lr(pt(0 * e, -0.02), pt(kerb, 0.12)), solid, s=k)
        soup.quads("concrete_light", *lr(pt(kerb, 0.12), pt(e, 0.12)), solid, s=k)
        foot = pt(e, 0)
        open_ = gallery and sign == valley
        if open_:  # columns on a low wall
            soup.quads("concrete_light", *lr(foot, foot + UP * 0.9), solid, s=k, both=True, solid=False)
            for s in np.arange(a + 1, b - 0.5, 5.0):
                q, m, d = self.at(c, s)
                q = q + m * sign * (float(np.interp(s, k, w)) + WALL + 0.35)
                yy = float(np.interp(s, k, y))
                soup.box("concrete", q, d, (0.25, 0.3), yy - 1.5, yy + CEILING)
        else:
            soup.quads("tunnel_tile", *lr(foot, foot + UP * TILES), solid, s=k, solid=False)
            soup.quads("soffit", *lr(foot + UP * TILES, foot + UP * CEILING), solid, s=k, solid=False)
            fittings(self, c, a, b, k, foot, D, solid, sign)
        slide(self, c, a, b, k, foot, N * sign, solid, sign)  # also between the columns: nobody falls out
        roof.append(pt(out, CEILING))
        wall_at[sign] = (w, e, y, gap)
    soup.quads("soffit", roof[1], roof[0], s=k)
    lamps(self, c, a, b, k, P, N, wall_at)
    portals = [portal(self, c, s, turn, gallery, valley) for s, turn in ((a, 1), (b, -1)) if is_mouth(self, c, s, turn)]
    limit = next((x["limit"] for x in c.limits if x["from"] <= mid <= x["to"]), None) or tag(c, mid, "maxspeed")
    way = next((w for w in c.ways if w["from"] <= mid <= w["to"]), c.ways[0])
    self.tunnels.append({"line": c.i, "way": int(way["id"][1:]), "kind": "gallery" if gallery else "tube", "from": round(a, 1), "to": round(b, 1), "length": round(b - a, 1),
                         "name": tag(c, mid, "tunnel:name") or (tag(c, mid, "name") if "unnel" in str(tag(c, mid, "name")) else None), "ref": c.ref, "limit": limit, "portals": portals})


def slide(self, c, a, b, k, foot, out, ok, sign):
    """The wall's solid with the wings at both portals as one run: a car slides from the ramp into the tube."""
    e = np.flatnonzero(np.diff(np.concatenate([[0], ok.astype(int), [0]])))
    for i, j in zip(e[::2], e[1::2] - 1):
        if j <= i:
            continue
        run, n = foot[i:j + 1], np.stack([out[i:j + 1, 0], 0 * k[i:j + 1], out[i:j + 1, 1]], 1)
        for end, s, turn in ((0, a, 1), (-1, b, -1)):
            if not (i == 0 if end == 0 else j == len(k) - 1) or not is_mouth(self, c, s, turn):
                continue
            w, m = wing(self, c, s, turn, sign, WALL)
            if len(w) < 2:
                continue
            more = (w[:0:-1], m[:0:-1]) if end == 0 else (w[1:], m[1:])
            run, n = (np.concatenate([x, y] if end == 0 else [y, x]) for x, y in zip(more, (run, n)))
        self.slider(run, -n, -0.45, CEILING)


def wing(self, c, s, turn, sign, e):
    """Foot of the wall along the ramp from the portal outwards, and its directions away from the road."""
    far = min(LEAD, s if turn > 0 else c.L - s)
    p, n, _ = self.at(c, s)
    q = (p + n * sign * float(c.val("wl" if sign < 0 else "wr", s)))[None]
    if self.st.gap(c, q, np.array([float(c.val("h", s))]))[0][0] < 2 * (e + 2):
        far = 0  # the other carriageway is there
    q, m = [], []
    for x in np.linspace(0, far, max(2, int(far / 5) + 1)) if far > 2 else ():
        p, n, _ = self.at(c, float(s - turn * x))
        v = p + n * sign * (float(c.val("wl" if sign < 0 else "wr", s - turn * x)) + e + (WING - e) * x / LEAD)
        q.append([v[0], float(c.val("h", s - turn * x)), v[1]])
        m.append([n[0] * sign, 0, n[1] * sign])
    return np.array(q), np.array(m)


def strip(self, kind, at, along, wide, high, off, dirt=0.0):
    """A flat panel on a wall: middle of its foot, direction, half width, (y0, y1), the way it looks."""
    l, r = at - along * wide, at + along * wide
    q = [v + UP * h + off * 0.03 for v, h in ((l, high[0]), (r, high[0]), (l, high[1]), (r, high[1]))]
    f = np.array([(q[0], q[1], q[2]), (q[2], q[1], q[3])])
    if np.cross(f[0, 1] - f[0, 0], f[0, 2] - f[0, 0]) @ off < 0:
        f = f[:, ::-1]
    self.soup.add(kind, f, np.zeros((2, 3, 2)), np.broadcast_to([dirt, 1.0], (2, 3, 2)), solid=False)


def fittings(self, c, a, b, k, foot, D, ok, sign):
    """Emergency exits every 240 m, call boxes every 120 m, small green running lights every 24 m."""
    for s in np.arange(a + 24, b - 8, 24.0):
        j = int(np.clip(np.searchsorted(k, s), 1, len(k) - 1))
        if not (ok[j] and ok[j - 1]):
            continue
        q = np.array([np.interp(s, k, foot[:, i]) for i in range(3)])
        d = np.array([D[j, 0], 0, D[j, 1]])
        off = np.array([D[j, 1], 0, -D[j, 0]]) * sign  # towards the road
        m = int(round((s - a) / 24))
        if m % 10 == 5 and sign > 0:
            strip(self, "exit_green", q, d, 1.5, (0.12, 2.9), off)
            strip(self, "rail_white", q + off * 0.02, d, 0.62, (0.14, 2.2), off)
            strip(self, "exit_green", q + off * 0.04, d, 0.5, (0.2, 2.1), off)
        elif m % 5 == 0:
            strip(self, "sos_orange", q, d, 0.5, (0.6, 2.4), off)
        else:
            strip(self, "exit_green", q, d, 0.35, (0.75, 0.98), off)


def lamps(self, c, a, b, k, P, N, walls):
    """Two rows of lamp strips under the ceiling, closer together behind the portals."""
    (wl, _, yl, _), (wr, _, yr, _) = walls[-1], walls[1]
    at, s = [], a + 2
    while s < b - 5:
        at.append(s)
        s += 5.5 if min(s - a, b - s) < 60 else 10
    if not at:
        return
    f = []
    for s in at:
        for u in (0.28, 0.72):
            c4 = []
            for v in (s, s + 3.6):
                p, n = (np.array([np.interp(v, k, x[:, i]) for i in (0, 1)]) for x in (P, N))
                l, r = np.interp(v, k, wl), np.interp(v, k, wr)
                y = np.interp(v, k, yl) * (1 - u) + np.interp(v, k, yr) * u + CEILING - 0.05
                for o in (-0.16, 0.16):
                    q = p + n * (-l + (l + r) * u + o)
                    c4.append((q[0], y, q[1]))
            f += [(c4[0], c4[2], c4[1]), (c4[1], c4[2], c4[3])]
    f = np.array(f)
    down = np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0])[:, 1] < 0
    f[~down] = f[~down][:, ::-1]
    self.soup.add("tunnel_lamp", f, solid=False)


def is_mouth(self, c, s, turn):
    """False where the line ends or goes on inside another tube."""
    v = s - turn * 3
    if not 1 < v < c.L - 1:
        v = np.clip(v, 0, c.L)
        if min(s, c.L - s) > 4:
            return True
    p = self.at(c, float(v))[0]
    if min(s, c.L - s) <= 4:  # the line itself ends here: another one goes on
        p = p - self.at(c, s)[2] * turn * 4
    import shapely
    for o in self.st.near(shapely.Point(p), c):
        q, _, off = o.local(p[None])
        if off[0] < 3 and o.inside(p[None])[0] > -0.5 and o.flag("tunnel", q)[0]:
            return False
    return True


def portal(self, c, s, turn, gallery, valley):
    """Plain face in the hillside: a lintel, two cheeks that fall away outwards, and wings along the ramp."""
    st, soup = self.st, self.soup
    p, n, d = self.at(c, s)
    front = np.array([-d[0], 0, -d[1]]) * turn
    y = float(c.val("h", s))
    hill = min(float(c.val("g", np.clip(s + turn * 8, 0, c.L))), y + 9)
    top = max(hill, y + COVER) + 0.7
    f, uv = [], []
    v3 = lambda q, h: np.array([q[0], h, q[1]])  # noqa: E731

    def face(l, r, l0, r0, l1, r1, kind=None):  # corners: left, right; lower and upper heights
        q = [v3(l, l0), v3(r, r0), v3(l, l1), v3(r, r1)]
        t = [(q[0], q[1], q[2]), (q[2], q[1], q[3])]
        w = np.hypot(*(r - l))
        m = [((l0, 0), (r0, w), (l1, 0)), ((l1, 0), (r0, w), (r1, w))]
        f.extend(t)
        uv.extend(m)
        if kind:
            self.face(kind, c, v3(l, max(l0, y)), v3(r, max(r0, y)), min(l1, r1), front)

    inner = []
    for sign, w in ((-1, float(c.val("wl", s))), (1, float(c.val("wr", s)))):
        q = p + n * sign * w
        gap = float(st.gap(c, q[None], np.array([y]))[0][0])
        e = WALL if gap > 2 * WALL + 0.3 else max(0.02, gap / 2 - 0.12)
        i = p + n * sign * (w + e)
        inner.append(i)
        reach = min(SIDE, max(0.0, gap / 2 - e))
        fall = 2.4 * reach / SIDE
        o = i + n * sign * reach
        if reach > 0.1 and not (gallery and sign == valley):
            face(i, o, y - 1.5, y - 1.5, top, top - fall, "portal")
        if reach > 2 and not (gallery and sign == valley):  # wing beside the ramp
            w, m = wing(self, c, s, turn, sign, e)
            if len(w) > 1:
                x = np.linspace(0, 1, len(w))
                top_ = w + UP * (CEILING + (0.9 - CEILING) * x)[:, None]
                lr = (lambda u, v: (u, v)) if sign * turn < 0 else (lambda u, v: (v, u))
                soup.quads("concrete", *lr(w - UP, top_), s=x * LEAD, both=True, solid=False)
                self.face("wing", c, w[0], w[1], top_[1][1], -m[0])
    face(inner[0], inner[1], y + CEILING - 0.02, y + CEILING - 0.02, top, top)
    f, uv = np.array(f), np.array(uv, float)
    turned = np.einsum("ij,j->i", np.cross(f[:, 1] - f[:, 0], f[:, 2] - f[:, 0]), front) < 0
    f[turned], uv[turned] = f[turned][:, ::-1], uv[turned][:, ::-1]
    f = f + front * 0.05
    soup.add("concrete_light", f, uv)
    soup.add("concrete_light", f[:, ::-1] - front * 0.35, uv[:, ::-1], solid=False)
    # the thickness of the lintel, seen from below
    a, b = v3(inner[0], y + CEILING - 0.02), v3(inner[1], y + CEILING - 0.02)
    lip = np.array([(a, b, a + front * 0.05), (a + front * 0.05, b, b + front * 0.05)])
    soup.add("soffit", lip, solid=False)
    return {"at": round(s, 1), "x": round(float(p[0]), 1), "z": round(float(p[1]), 1), "y": round(y, 2), "top": round(top, 2), "into": [round(float(v), 3) for v in d * turn]}
