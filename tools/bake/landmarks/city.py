"""Shared parts of the city's landmarks: surfaces of revolution, floodlit walls, lamps.

`LIT` surfaces use the material `glass` with a first texture coordinate of 4 or more. The game then shows the vertex
colour by day like a plain wall, and at night the light that falls on it or comes out of it:
    u = 4 white, 5 blue, 6 red, 7 warm (7.2 to 7.9: warm on a wall that rain and splashes have marked, more and more);  |v| = strength up to 7.9;  v < 0: the surface is shiny (tinted panes)."""
import numpy as np
from geom import UP, Frame, box, tri2d

WHITE, BLUE, RED, WARM = 4.0, 5.0, 6.0, 7.0
STEEL = 4.375  # polished metal that mirrors its surroundings


def lit(n, hue, strength):
    """Texture coordinates of n corners of a lit surface; strength is a number or one value per corner."""
    return np.column_stack([np.full(n, hue), np.broadcast_to(np.clip(strength, -7.9, 7.9), n)])


def revolve(m, mat, c, prof, seg, col, a0=0.0, a1=360.0, hue=None, power=0.0, crease=30, flat=False):
    """Turned skin round the vertical axis at c (x, y0, z), from angle a0 to a1 (degrees, anticlockwise from east on the map).
    prof: (radius, height) from bottom to top with the outside on the right hand going up. col: colour or f(ring index, segment
    index, height) -> colour. hue, power: lit surface; power may be f(height, angle in degrees)."""
    k = np.radians(np.linspace(a0, a1, seg + 1))
    if flat:  # facets: the given radius is the one of the flat sides' middle
        prof = [(r / np.cos((k[1] - k[0]) / 2), h) for r, h in prof]
    P = np.array([np.column_stack([c[0] + r * np.cos(k), np.full(seg + 1, c[1] + h), c[2] - r * np.sin(k)]) for r, h in prof])
    A = np.degrees(k)
    for i in range(len(prof) - 1):
        a, b = P[i], P[i + 1]
        T = np.stack([a[:-1], a[1:], b[1:], a[:-1], b[1:], b[:-1]], 1).reshape(-1, 3, 3)
        if callable(col):
            C = np.repeat(np.array([col(i, j, (prof[i][1] + prof[i + 1][1]) / 2) for j in range(seg)], float), 6, 0).reshape(-1, 3, 3)
        else:
            C = col
        uv = None
        if hue is not None:
            H = T[..., 1].reshape(-1) - c[1]
            G = np.stack([A[:-1], A[1:], A[1:], A[:-1], A[1:], A[:-1]], 1).reshape(-1)
            uv = lit(len(H), hue, np.array([power(h, g) for h, g in zip(H, G)]) if callable(power) else power)
        N = None
        if not flat:  # normals of the true round form
            dr, dh = prof[i + 1][0] - prof[i][0], prof[i + 1][1] - prof[i][1]
            q = np.stack([k[:-1], k[1:], k[1:], k[:-1], k[1:], k[:-1]], 1).reshape(-1)
            N = np.column_stack([np.cos(q) * dh, np.full(len(q), -dr), -np.sin(q) * dh])
            N = (N / max(np.hypot(dr, dh), 1e-9)).reshape(-1, 3, 3)
        m.add(mat, T, C, N=N, uv=uv, crease=crease if N is None else None)


def smooth_profile(prof, step):
    """More points on a profile, along a smooth curve through the given ones (monotone in height)."""
    from scipy.interpolate import PchipInterpolator
    r, h = np.array(prof, float).T
    f = PchipInterpolator(h, r)
    H = np.linspace(h[0], h[-1], max(2, int(round((h[-1] - h[0]) / step)) + 1))
    return [(float(f(x)), float(x)) for x in H]


def spot(c, r, a, y):
    """Frame that looks outward at angle a (degrees) on radius r, height y above c."""
    k = np.radians(a)
    return Frame((c[0] + r * np.cos(k), c[1] + y, c[2] - r * np.sin(k)), (-np.sin(k), 0, -np.cos(k)))


def disc(m, fr, r, n, col, hue, power, seg=10, lean=0.0):
    """Round lamp or porthole: `lean` tilts the outward side down by this slope (dr/dh of the wall behind it)."""
    k = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    p = np.column_stack([r * np.cos(k), r * np.sin(k)])
    pts, idx = tri2d([p])
    V = fr(pts[:, 0], pts[:, 1], n + lean * pts[:, 1])[idx]
    if hue is None:
        m.add("trim", V, col)
    else:
        m.add("glass", V, col, uv=lit(idx.size, hue, power))


def clock_lamp(m, fr, r, n, col, index, seg=10, lean=0.0):
    """Lamp of the light clock (src/world/light-clock.ts): the game lights it when its place in the line, 0 to 61, is due."""
    disc(m, fr, r, n, col, 4.25, index / 8, seg, lean)


def ball(m, p, r, col, hue=None, power=0.0, seg=8, rows=4):
    """Globe; with a hue it glows at night."""
    k = np.linspace(-np.pi / 2, np.pi / 2, rows + 1)
    revolve(m, "trim" if hue is None else "glass", (p[0], p[1], p[2]), [(max(r * np.cos(a), 1e-4), r * np.sin(a)) for a in k], seg, col, hue=hue, power=power)


def post(m, x, z, y0, y1, w, col, seg=4):
    """Slim upright of round (seg > 4) or square section, open at both ends."""
    revolve(m, "trim", (x, 0, z), [(w / 2, y0), (w / 2, y1)], seg, col, 45, 405, flat=seg <= 4)


def lit_parts(m, hue, power):
    """`with lit_parts(m, WHITE, .4) as q:` everything built into q with any material becomes a lit surface of m; power: number or f(height)."""
    from contextlib import contextmanager

    from geom import Mesh

    @contextmanager
    def go():
        q = Mesh(m.far)
        yield q
        for parts in q.b.values():
            for P, N, _uv, C, _a in parts:
                h = P[..., 1].reshape(-1)
                m.add("glass", P, C, N=N, uv=lit(len(h), hue, power(h) if callable(power) else power))
    return go()


def panes(m, a, b, y0, y1, n, wide, rng, tints, on, power=(.35, 1.1), hue=WHITE, off=.03):
    """A row of window panes from a to b (plan points, left to right seen from outside), set back by -n. tints: colours by chance;
    on: share of lit ones at night, in runs of neighbours (rooms), with strength between the two powers. Returns the pane borders (t)."""
    fr = Frame.edge(a, b, 0)[0]
    L = float(np.hypot(b[0] - a[0], b[1] - a[1]))
    k = max(1, int(round(L / wide)))
    t = np.linspace(0, L, k + 1)
    Y0, Y1 = np.full(k, y0), np.full(k, y1)
    V = np.stack([fr(t[:-1], Y0, n), fr(t[1:], Y0, n), fr(t[1:], Y1, n), fr(t[:-1], Y0, n), fr(t[1:], Y1, n), fr(t[:-1], Y1, n)], 1).reshape(-1, 3, 3)
    room = np.repeat(rng.random(k // 3 + 1), 3)[:k]
    bright = np.repeat(rng.uniform(*power, k // 3 + 1), 3)[:k]
    p = np.where(room < on, bright * rng.uniform(.85, 1.15, k), off)
    c = np.array(tints)[rng.integers(0, len(tints), k)] * rng.uniform(.88, 1.12, (k, 1))
    m.add("glass", V, np.repeat(c, 6, 0).reshape(-1, 3, 3), uv=np.column_stack([np.full(k * 6, hue), -np.repeat(p, 6)]))
    return t


def litbox(m, fr, t0, t1, y0, y1, n0, n1, col, hue, power, faces="flrtd"):
    """`box` whose faces are lit; power: number or f(height)."""
    from geom import Mesh
    q = Mesh()
    box(q, "x", fr, t0, t1, y0, y1, n0, n1, col, faces)
    for P, N, _uv, C, _a in q.b.get((q.group, "x"), []):
        h = P[..., 1].reshape(-1)
        m.add("glass", P, C, N=N, uv=lit(len(h), hue, np.array([power(v - fr.o[1]) for v in h]) if callable(power) else power))


CAPITALS = {"A": ([[(0, 0), (.32, 1), (.64, 0)], [(.12, .36), (.52, .36)]], .64), "B": ([[(0, 0), (0, 1), (.34, 1), (.48, .88), (.48, .64), (.34, .53), (0, .53)], [(.34, .53), (.54, .4), (.54, .14), (.38, 0), (0, 0)]], .54),
            "D": ([[(0, 0), (0, 1), (.3, 1), (.56, .74), (.56, .26), (.3, 0), (0, 0)]], .56), "E": ([[(.46, 1), (0, 1), (0, 0), (.46, 0)], [(0, .52), (.4, .52)]], .46),
            "F": ([[(.46, 1), (0, 1), (0, 0)], [(0, .52), (.4, .52)]], .46), "H": ([[(0, 0), (0, 1)], [(.54, 0), (.54, 1)], [(0, .52), (.54, .52)]], .54),
            "K": ([[(0, 0), (0, 1)], [(.52, 1), (0, .42)], [(.17, .61), (.56, 0)]], .56), "L": ([[(0, 1), (0, 0), (.44, 0)]], .44), "N": ([[(0, 0), (0, 1), (.54, 0), (.54, 1)]], .54),
            "O": ([[(.2, 0), (0, .24), (0, .76), (.2, 1), (.44, 1), (.64, .76), (.64, .24), (.44, 0), (.2, 0)]], .64), "P": ([[(0, 0), (0, 1), (.36, 1), (.52, .86), (.52, .62), (.36, .48), (0, .48)]], .52),
            "R": ([[(0, 0), (0, 1), (.36, 1), (.52, .86), (.52, .62), (.36, .48), (0, .48)], [(.3, .48), (.56, 0)]], .56), "S": ([[(.5, .84), (.36, 1), (.15, 1), (0, .86), (0, .67), (.14, .55), (.38, .45), (.52, .33), (.52, .15), (.37, 0), (.14, 0), (0, .16)]], .52), "T": ([[(0, 1), (.6, 1)], [(.3, 1), (.3, 0)]], .6),
            "U": ([[(0, 1), (0, .24), (.2, 0), (.38, 0), (.58, .24), (.58, 1)]], .58)}


def name(m, fr, t, y, n, text, h, col, power=1.0, hue=WHITE, wide=.075, limit=5.0):
    """Plain capital letters centred on t, lit at night; not the lettering of any brand. limit: longest corner points, for large letters."""
    from geom import fill
    from shapely.geometry import LineString, Point
    from shapely.geometry.polygon import orient
    from shapely.ops import unary_union
    P, x = [], 0.0
    for ch in text:
        if ch == " ":
            x += .45
            continue
        lines, w = CAPITALS["O" if ch == "Ö" else ch]
        g = [LineString(q).buffer(wide, cap_style=2, join_style=2, mitre_limit=limit) for q in lines] + ([Point(d, 1.24).buffer(.09, 2) for d in (.18, .46)] if ch == "Ö" else [])
        u = unary_union(g)
        P += [[(np.array(r.coords)[:-1] + (x, 0)) * h for r in (o.exterior, *o.interiors)] for q in getattr(u, "geoms", [u]) for o in [orient(q)]]
        x += w + .26
    with lit_parts(m, hue, power) as q:
        for r in P:
            fill(q, "x", fr.at(t - (x - .26) * h / 2, y), r, n, col)


_ = UP
