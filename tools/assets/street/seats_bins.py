"""Benches, litter bins, household bins, recycling containers."""
from base import *
def slats(m, q, L, spec, col, th=.032):
    for y, z, w, ang in spec:
        with m.at(0, y, z, ax=ang): m.box((0, 0, 0), (L, th, w), "wood", tint(m, col, .10), .005 if q else 0)
def classic(m, q, wood):
    c = DG2; s = 6 if q else 3
    slats(m, q, 1.8, [(.43, z, .058, 0) for z in (-.20, -.13, -.06, .01, .08, .15)] + [(.54 + i * .085, .215 + i * .026, .062, -73) for i in range(5)] if q else [(.43, -.02, .42, 0), (.71, .265, .40, -73)], wood)
    for x in (-.74, 0, .74) if q else (-.74, .74):
        with m.at(x):
            m.tube([(0, 0, -.25), (0, .10, -.225), (0, .25, -.235), (0, .36, -.215), (0, .405, -.17)][::1 if q else 2], .019, s, "iron", c); m.tube([(0, 0, .30), (0, .12, .25), (0, .28, .20), (0, .40, .185), (0, .60, .235), (0, .92, .34)][::1 if q else 5], .019, s, "iron", c); m.box((0, .398, -.01), (.036, .026, .40), "iron", c)
            if q:
                m.tube([(0, .14, -.22), (0, .23, -.10), (0, .26, .02), (0, .22, .12), (0, .14, .23)], .012, 5, "iron", c)
                for z in (-.25, .30): m.box((0, .012, z), (.06, .024, .09), "iron", c, .006)
                if x: m.tube([(0, .40, -.22), (0, .55, -.255), (0, .635, -.21), (0, .645, -.05), (0, .63, .12), (0, .60, .235)], .017, 6, "iron", c)
B_PL = "facing the path or the view; 0.6 m behind the path edge, on a paved strip"
model("bench-classic", "Park bench, cast-iron legs and weathered wood slats, 1.8 m", "amenity=bench + backrest=yes, material=wood", box(1.8, .85, .62), B_PL)(lambda m, q: classic(m, q, "#8a6a4a"))
model("bench-lime", "The palace park's lime-green painted wood bench, 1.8 m", "amenity=bench + colour=lime (48 in the palace park)", box(1.8, .85, .62), B_PL + "; put out in summer only (tag seasonal=summer)")(lambda m, q: classic(m, q, "#a9bf4a"))
@model("bench-concrete", "Backless grey concrete bench, 1.8 m, three seats", "amenity=bench + material=concrete, backrest=no", box(1.8, .46, .48), "along walls and paths")
def _(m, q):
    m.box((0, .40, 0), (1.8, .12, .48), "concrete", "#c9c7c0", .018 if q else 0)
    for x in (-.62, .62): m.box((x, .165, 0), (.16, .37, .40), "concrete", "#bdbbb4", .012 if q else 0, skip="+y")
@model("bench-modern", "Modern bench, steel frame and hardwood slats with back, 2.0 m", "amenity=bench + backrest=yes without material; stations and squares", box(2.0, .82, .60), B_PL)
def _(m, q):
    c = "#a5aaad"; slats(m, q, 2.0, [(.445, z, .085, 0) for z in (-.205, -.105, -.005, .095)] + [(.60, .205, .085, -78), (.71, .23, .085, -78), (.80, .25, .065, -78)] if q else [(.445, -.055, .40, 0), (.70, .225, .30, -78)], "#97714c", .038)
    for x in (-.80, .80):
        for z in (-.16, .10): m.box((x, .205, z), (.05, .41, .012), "steel", c)
        m.box((x, .415, -.04), (.05, .014, .42), "steel", c)
        with m.at(x, .61, .235, ax=12): m.box((0, 0, 0), (.05, .42, .012), "steel", c)
        if q: m.box((x, .008, -.03), (.09, .016, .36), "steel", c, .004)
@model("bench-street", "Street bench of steel rods, 1.8 m, dark grey", "amenity=bench + material=metal; benches at stops without shelter", box(1.8, .80, .58), "back to the wall or hedge, facing the street")
def _(m, q):
    c = "#454b4e"; n = 34 if q else 5
    for i in range(n): x = -.88 + 1.76 * i / (n - 1); m.tube([(x, .44, -.25), (x, .445, .10), (x, .50, .19), (x, .80, .27)], .0042 if q else .03, 4 if q else 3, "paint", c, caps=False)
    for y, z in ((.44, -.25), (.435, -.08), (.435, .08), (.62, .215), (.80, .27)): m.tube([(-.90, y, z), (.90, y, z)], .012, 6 if q else 3, "paint", c)
    for x in (-.65, .65): m.tube([(x, 0, -.02), (x, .40, -.02)], .03, 8 if q else 4, "paint", c); m.tube([(x, .42, -.25), (x, .41, .10), (x, .60, .225), (x, .80, .28)], .016, 6 if q else 3, "paint", c); m.box((x, .008, -.02), (.16, .016, .16), "paint", c)

def halfbin(m, q, g, y=.52, h=.50, r=.19):
    """rounded green pole bin, open slot under the lid"""
    s = 12 if q else 6; pts = lambda k: [(math.cos(t) * r * k, -abs(math.sin(t)) * r * .95 * k) for t in np.linspace(0, math.pi, s)]
    def shell(pr):
        P, N, U, V = [], [], [], []
        for k, yy in pr:
            for x, z in pts(k): P.append((x, y + yy, z)); N.append((x / r, .001, z / r)); U.append(math.atan2(z, x) * r); V.append(-yy)
        F = [f for i in range(len(pr) - 1) for j in range(s - 1) for f in ([i * s + j, i * s + j + 1, i * s + j + s], [i * s + j + 1, i * s + j + s + 1, i * s + j + s])]
        m.add("kit", P, N, m.uv("plastic", U, V), F, g)
    shell([(.72, 0), (.92, .05), (1, .12), (1, h - .13)] if q else [(.8, 0), (1, .12), (1, h - .13)])
    m.lathe([(r * 1.05, y + h - .05), (r * 1.05, y + h - .02), (r * .8, y + h + .035), (0, y + h + .05)], 2 * s if q else 8, "plastic", g, crease=60)
    m.box((0, y + h / 2, .008), (2 * r, h, .016), "plastic", g); m.box((0, y + h - .09, -.07), (2 * r * .86, .07, .13), "flat", "#101211")
    if q: m.box((0, y + h - .20, -.183), (.12, .05, .008), "flat", "#b3231f")
def polebin(m, q, sides):
    m.lathe([(.03, -.03), (.03, 1.10), (0, 1.105)], 8 if q else 4, "galv", "#dfe2e1")
    for a in sides:
        with m.at(ay=a), m.at(z=-.05): halfbin(m, q, "#1f6b4a")
model("bin-green-pole", "Düsseldorf's old green 50 l bins, a pair back to back on one post", "amenity=waste_basket (default at stops)", cyl(.25, 1.05), "beside stops, 0.5 m behind the kerb; slots along -z and +z")(lambda m, q: polebin(m, q, (0, 180)))
model("bin-green-single", "Düsseldorf's old green 50 l bin, single", "amenity=waste_basket in parks, streets and beside benches", cyl(.22, 1.05), "beside the bench, 0.6 m from its end, slot towards the path (-z)")(lambda m, q: polebin(m, q, (0,)))
@model("bin-city", "The newer ribbed grey litter bin with light lid ring, 0.92 m", "amenity=waste_basket in shopping streets and squares; bins tagged waste=trash;cigarettes", cyl(.29, .92), "in the paving, beside lamps or trees")
def _(m, q):
    if q:
        n = 40; P, N, U, V, F = [], [], [], [], []
        for j in range(2 * n):
            t0, t1 = j * math.pi / n, (j + 1) * math.pi / n; d = [.007 * (k % 2) for k in (j, j + 1)]
            g = np.array([(math.sin(t) * (r - e), y, math.cos(t) * (r - e)) for r, y, w in ((.215, .02, 0), (.265, .76, 1)) for t, e in ((t0, d[0]), (t1, d[1]))]); nn = np.cross(g[1] - g[0], g[2] - g[0]); nn *= np.sign(nn @ g[0]) / np.linalg.norm(nn)
            b = len(P); P += list(g); N += [nn] * 4; U += [t0 * .24, t1 * .24] * 2; V += [0, 0, -.74, -.74]; F += [[b, b + 1, b + 2], [b + 1, b + 3, b + 2]]
        m.add("kit", P, N, m.uv("paint", U, V), F, "#7c7e80"); m.lathe([(.20, 0), (.20, .03)], 16, "paint", "#444444"); m.box((0, .52, -.250), (.10, .10, .004), "flat", "#b3231f")
    else: m.lathe([(.215, 0), (.265, .76)], 8, "paint", "#747678")
    s = 24 if q else 8; m.lathe([(.27, .75), (.285, .765), (.285, .855), (.275, .87), (.15, .875), (.145, .86), (.14, .70)], s, "steel", "#e2e3e0"); m.lathe([(0, .72), (.145, .72)], s, "flat", "#0d0e0e")

def wheelie(m, q, body, lid, w=.48, d=.55, h=1.06):
    """two-wheeled 120 l bin, handle and wheels at +z"""
    y0, y1 = .10, h - .09
    lo = [np.array([x * w * 1.10, y0, z * d]) for x, z in ((-.36, -.40), (.36, -.40), (.36, .30), (-.36, .30))]; hi = [np.array([x * w, y1, z * d]) for x, z in ((-.5, -.5), (.5, -.5), (.5, .42), (-.5, .42))]
    for i in range(4):
        j = (i + 1) % 4; g = [lo[i], lo[j], hi[j], hi[i]]; n = np.cross(g[1] - g[0], g[3] - g[0]); n = n * np.sign(n @ ((lo[i] + lo[j]) * [1, 0, 1])) / np.linalg.norm(n); L = np.linalg.norm(hi[j] - hi[i]); quad(m, "kit", g, n, m.uv("plastic", [0, L, L, 0], [0, 0, -.87, -.87]), body)
    b = .012 if q else 0; m.box((0, y0, -.02 * d), (.70 * w, .02, .66 * d), "plastic", body); m.box((0, y1, -.04 * d), (w * 1.05, .04, d * .97), "plastic", body, b)
    with m.at(0, y1 + .025, .44 * d, ax=-3):
        m.box((0, .025, -.50 * d), (w * 1.07, .035, d * 1.04), "plastic", lid, b)
        if q: m.box((0, .047, -.46 * d), (w * .80, .018, d * .72), "plastic", lid, .008); m.box((0, .03, -1.03 * d), (w * .55, .022, .03), "plastic", lid, .008)
    m.tube([(-.20, y1, .50 * d), (.20, y1, .50 * d)], .014, 6 if q else 3, "plastic", body); m.tube([(-.24, .10, .21), (.24, .10, .21)], .012, 5 if q else 3, "galv", "#999999")
    for x in (-.235, .235):
        if q: m.box((x * .8, y1 - .02, .46 * d), (.03, .05, .09), "plastic", body)
        with m.at(x, .10, .21, az=90): m.lathe([(0, -.022), (.075, -.022), (.10, -.018), (.10, .018), (.075, .022), (0, .022)], 14 if q else 6, "rubber", "#242424")
    if q:                                                    # house-number sticker, moulded band
        with m.at(0, .80, -.262, ax=3.6): m.picture("housenr", 0, 0, .12, .06)
W_PL = "front gardens and house sides, handle side (+z) to the wall; one set per house, on collection day at the kerb"
GB = "#35393b"
for _id, _w, _b, _l in (("wheelie-rest", "residual waste, dark grey", GB, "#3d4143"), ("wheelie-paper", "paper, dark grey with blue lid", GB, "#1f4f94"), ("wheelie-bio", "organic waste, brown", "#5b4030", "#573b2b"), ("wheelie-yellow", "packaging and recyclables, dark grey with yellow lid", GB, "#dcb410")):
    model(_id, f"Household wheelie bin 120 l: {_w}", "no map tag: rule-based dressing", box(.50, 1.06, .58), W_PL)((lambda b, l: lambda m, q: wheelie(m, q, b, l))(_b, _l))

@model("recycling-glass", "Bottle bank (glass container), 1.5 m wide bell on a steel base", "amenity=recycling + recycling:glass_bottles=yes", box(1.5, 1.75, 1.5), "groups of 2-3 with 0.3 m gaps, holes (-z) to the pavement")
def _(m, q):
    g = "#5f7f5f"; s = 20 if q else 8; m.lathe([(.66, .08), (.72, .14), (.74, .60), (.72, 1.05), (.62, 1.36), (.42, 1.58), (.18, 1.68), (0, 1.69)] if q else [(.68, .05), (.74, .6), (.62, 1.36), (0, 1.69)], s, "plastic", g, crease=50); m.lathe([(.60, 0), (.62, .09)], s, "galv", "#a0a0a0")
    if q:
        m.tube([(-.10, 1.66, 0), (-.10, 1.78, 0), (.10, 1.78, 0), (.10, 1.66, 0)], .014, 6, "galv", "#cccccc")
        for a in (0, 180):
            with m.at(ay=a):
                with m.at(0, 1.20, -.665, ax=-20): m.poly(circle(.11, 16), .06, "rubber", "#151515", z=-.052); m.poly(circle(.15, 16), .06, "rubber", "#2f3a33", z=-.035)
                m.picture("igloo", 0, .70, .46, .46, -.752)
@model("recycling-paper", "Paper container, steel box with slot", "amenity=recycling + recycling:paper=yes", box(1.75, 1.75, 1.3), "beside the bottle banks, slot (-z) to the pavement")
def _(m, q):
    c = "#3f5f86"; m.box((0, .92, 0), (1.72, 1.55, 1.25), "paint", c, .05 if q else 0); m.box((0, .08, 0), (1.5, .16, 1.0), "galv", "#888888"); m.box((0, 1.36, -.62), (1.2, .20, .03), "flat", "#111315"); m.picture("paper", 0, .82, .56, .56, -.632)
    with m.at(0, 1.50, -.67, ax=22): m.box((0, 0, 0), (1.3, .20, .012), "paint", c)
    for x in (-.72, .72) if q else (): m.box((x, .92, -.63), (.05, 1.4, .02), "paint", c)
@model("recycling-clothes", "Clothes container, white steel box with drawer", "amenity=recycling + recycling:clothes=yes", box(1.15, 2.0, 1.15), "at the end of a container group, drawer (-z) to the pavement")
def _(m, q):
    m.box((0, 1.03, 0), (1.15, 1.92, 1.10), "paint", "#d8d8d2", .03 if q else 0); m.box((0, 1.52, -.57), (.86, .42, .05), "paint", "#b8b8b2", .01 if q else 0); m.tube([(-.25, 1.40, -.62), (.25, 1.40, -.62)], .012, 6 if q else 3, "steel", "#cccccc"); m.picture("clothes", 0, .85, .56, .56, -.556)
