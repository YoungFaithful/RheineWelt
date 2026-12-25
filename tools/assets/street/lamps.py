"""Lamps. Gas lamp shapes after photographs of the real Düsseldorf types (see SOURCES in CREDITS.txt)."""
import mapbox_earcut as ec
from base import *
KERB = "0.5 m behind the kerb"

def gas_mast(m, q, top, col=MG):
    """steel tube mast of the post-war gas lamps: thick foot, two steps, service door"""
    if not q: m.lathe([(.075, 0), (.055, 1.3), (.032, top)], 5, "paint", col); return
    m.lathe([(.088, -.05), (.088, .42), (.080, .45), (.080, 1.02), (.060, 1.10), (.058, 2.05), (.050, 2.10), (.046, 2.9), (.040, 2.94), (.034, top)], 10, "paint", col)
    m.lathe([(.093, .40), (.093, .46)], 10, "iron", col); m.lathe([(.056, 2.06), (.062, 2.08), (.062, 2.12), (.054, 2.14)], 10, "iron", col)
    m.box((0, .72, -.078), (.075, .26, .02), "iron", col, .006)
def mantles(m, y, q, n=4, r=.045, row=False):
    """incandescent mantles: small glowing thimbles below the burner"""
    for i in range(n if q else 1):
        a = i * 2 * math.pi / n; x, z = ((i % 2 - .5) * .05, (i // 2 - (n / 2 - 1) / 2) * .07) if row else (math.cos(a) * r, math.sin(a) * r)
        with m.at(x if q else 0, y, z if q else 0): m.lathe([(.004, -.055), (.016, -.045), (.017, -.01), (.011, 0)] if q else [(.02, -.07), (.05, -.03), (.02, 0)], 6 if q else 4, col=GAS, mat="glow")
def bowl(m, prof, q, seg=14): m.lathe(prof, seg if q else 6, mat="glass", tex="flat")
def hood(m, q):
    """green enamel hood of the round gas lamp head, white inside; origin = its lower rim"""
    s = 16 if q else 6
    m.lathe([(.235, -.012), (.240, 0), (.240, .035), (.228, .045), (.228, .085), (.205, .125), (.13, .19), (.095, .235), (.088, .27), (.112, .285), (.112, .305), (.075, .335), (.070, .36), (.045, .385), (0, .392)] if q else [(.24, 0), (.23, .09), (.09, .24), (.11, .29), (0, .39)], s, "paint", DG, crease=50)
    m.lathe([(0, .02), (.11, .018), (.215, -.002), (.235, -.012)] if q else [(0, .01), (.23, 0)], s, "flat", "#e4e2d6", crease=60)
    if q:
        m.lathe([(.243, .012), (.247, .02), (.243, .028)], s, "paint", DG)
        for a in (30, 150, 270):
            with m.at(ay=a): m.box((0, .06, .236), (.03, .06, .018), "iron", DG2)
G_BOWL = [(.012, -.215), (.03, -.195), (.075, -.12), (.102, -.05), (.100, 0), (.085, .015)]
light = lambda y, z, k="gas": {"at": [0, y, z], "color": "#ffd9a0" if k == "gas" else "#ffe0b8", "kelvin": 2900 if k == "gas" else 2700}

@model("lamp-gas-aufsatz", "Gas lamp 'Aufsatzleuchte': straight steel mast, fork, round enamel hood, 4 mantles", "highway=street_lamp + lamp_mount=straight_mast (lamp_model:de=Aufsatzleuchte)", cyl(.10, 4.2), KERB + "; no front side", light=light(4.03, 0))
def _(m, q):
    gas_mast(m, q, 3.62)
    if q: m.lathe([(.036, 3.55), (.055, 3.58), (.055, 3.64), (.03, 3.70), (0, 3.71)], 10, "iron", DG); m.lathe([(.05, 4.04), (.055, 4.09)], 8, "steel", "#cfcfc8")
    for s in (-1, 1): m.tube([(s * .02, 3.64, 0), (s * .10, 3.70, 0), (s * .185, 3.80, 0), (s * .205, 3.92, 0), (s * .205, 4.09, 0)][::1 if q else 2], .011, 6 if q else 3, "paint", DG, caps=False)
    with m.at(0, 4.08): hood(m, q); bowl(m, G_BOWL if q else G_BOWL[::2], q); mantles(m, -.02, q)

@model("lamp-gas-stuehlen", "Gas lamp 'Stühlen-Leuchte': early round head with a stepped chimney on a straight mast, 4 mantles", "highway=street_lamp + lamp_model_subtype:de=Stühlen-Leuchte", cyl(.10, 4.2), KERB + "; no front side", light=light(3.95, 0),
       guess="no openly licensed photograph found: the shape is a reasoned in-between of Alt-Düsseldorfer and Aufsatzleuchte, which is how the OSM project page describes the type")
def _(m, q):
    gas_mast(m, q, 3.55, DG)
    if q: m.lathe([(.034, 3.3), (.05, 3.33), (.034, 3.36), (.034, 3.46), (.065, 3.52), (.07, 3.56), (.04, 3.6)], 12, "iron", DG); m.tube([(0, 3.56, 0), (0, 3.95, 0)], .008, 6, "steel", "#b08d3c")
    for i in range(4 if q else 2):
        with m.at(ay=45 + i * (90 if q else 180)): m.tube([(.03, 3.56, 0), (.11, 3.62, 0), (.165, 3.74, 0), (.20, 4.04, 0)], .009, 5 if q else 3, "iron", DG, caps=False)
    with m.at(0, 4.04):
        s = 16 if q else 6
        m.lathe([(.27, -.03), (.275, -.015), (.235, .03), (.19, .06), (.15, .13), (.10, .19), (.10, .27), (.135, .285), (.135, .30), (.08, .34), (.05, .37), (.018, .385), (.018, .42), (.03, .435), (.018, .455), (0, .465)] if q else [(.27, -.02), (.15, .12), (.1, .26), (.13, .29), (0, .45)], s, "iron", DG, crease=50)
        m.lathe([(0, .01), (.2, 0), (.27, -.03)], s, "flat", "#e4e2d6", crease=60)
        bowl(m, [(.05, -.40), (.10, -.33), (.145, -.18), (.16, -.02)] if q else [(.05, -.4), (.16, -.02)], q); mantles(m, -.06, q)

@model("lamp-gas-ansatz", "Gas lamp 'Ansatzleuchte': round head on a gooseneck mast, pointed glass bowl, 4 mantles", "highway=street_lamp + lamp_mount=bent_mast (lamp_model:de=Ansatzleuchte)", cyl(.10, 4.8), KERB + ", arm (-z) over the carriageway", light=light(4.72, -.98))
def _(m, q):
    gas_mast(m, q, 4.05); a = arc(4.05, -.72, .72, 0, 80, 10 if q else 4); m.tube(a + [(0, a[-1][1] + .02, a[-1][2] - .16)], .024, 8 if q else 4, "paint", MG)
    y, z = a[-1][1], a[-1][2] - .38
    if q: m.tube([(0, y + .015, z + .27), (0, y + .02, z + .19)], .032, 8, "iron", DG2); m.tube([(.16, y - .04, z), (.16, y - .20, z), (.18, y - .23, z)], .003, 4, "steel", "#999999")
    with m.at(0, y - .03, z): hood(m, q); bowl(m, G_BOWL if q else G_BOWL[::2], q); mantles(m, -.02, q)

def reihen_head(m, q):
    """long 'row' head, reaching from z = 0 to -z: domed green sheet, flat underside, glass bowl, mantles in a row"""
    n = 15 if q else 6; out = lambda k: [(math.sin(t) * .135 * k, -.42 - math.cos(t) * .24 * k) for t in np.linspace(-1.9, 1.9, n)]
    rings = [(0, [(-.034, 0)] + out(1.0) + [(.034, 0)]), (.035, [(-.034, 0)] + out(1.0) + [(.034, 0)]), (.10, [(-.028, 0)] + out(.78) + [(.028, 0)]), (.125, [(-.012, -.02)] + out(.40) + [(.012, -.02)])]
    def loft(rs):
        k = len(rs[0][1]); P = np.array([(x, y, z) for y, r in rs for x, z in r])
        F = [f for i in range(len(rs) - 1) for j in range(k - 1) for f in ([i * k + j, i * k + j + 1, (i + 1) * k + j], [i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j])]
        N = np.zeros_like(P); I = np.array(F); g = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); g *= np.sign((g * (P[I].mean(1) - [0, .02, -.36])).sum(1))[:, None]
        for f, gg in zip(F, g): N[f] += gg
        m.add("kit", P, N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-9), m.uv("paint", P[:, 2], P[:, 0]), F, DG)
    loft(rings[:2]); loft(rings[1:])
    V = np.array([(x * .93, z) for x, z in rings[0][1]]); F = ec.triangulate_float64(V, np.array([len(V)], np.uint32)).reshape(-1, 3)
    m.add("kit", np.column_stack([V[:, 0], np.full(len(V), .006), V[:, 1]]), np.tile([0, -1, 0], (len(V), 1)), m.uv("flat", V[:, 0], V[:, 1]), F, "#c9c8bd")
    with m.at(0, 0, -.45):
        m.lathe([(.02, -.10), (.06, -.085), (.095, -.045), (.105, .005)] if q else [(.03, -.1), (.105, 0)], 14 if q else 6, mat="glass", tex="flat")
        p, nn, u, f, c = m.parts["glass"][-1]; R0, t0 = m.M[-1]; loc = (p - t0) @ R0; loc[:, 2] *= 1.45; m.parts["glass"][-1] = (loc @ R0.T + t0, nn, u, f, c)
        mantles(m, -.005, q, row=True)
def reihen(m, q, sides):
    gas_mast(m, q, 4.3)
    for s in sides:
        with m.at(ay=s):
            a = arc(4.3, -.95, .95, 0, 72, 10 if q else 4); m.tube(a, np.linspace(.034, .024, len(a)), 8 if q else 4, "paint", MG)
            with m.at(0, a[-1][1], a[-1][2], ax=12): m.tube([(0, .03, .03), (0, .03, -.10)], .034, 8 if q else 4, "iron", DG2); reihen_head(m, q)
model("lamp-gas-reihen", "Gas lamp 'Reihenleuchte' (1950s): long flat head with a row of mantles on a bent mast", "highway=street_lamp + lamp_mount=bent_mast + lamp_model:de=Reihenleuchte", cyl(.10, 5.2), KERB + ", arm (-z) over the carriageway", light=light(5.2, -1.1))(lambda m, q: reihen(m, q, (0,)))
model("lamp-gas-reihen-twin", "Gas lamp 'Reihenleuchte' with two arms", "highway=street_lamp + lamp_mount=bent twin mast", cyl(.10, 5.2), "central islands and crossings; arms along -z and +z", light=light(5.2, 0))(lambda m, q: reihen(m, q, (0, 180)))

@model("lamp-gas-alt", "Gas lamp 'Alt-Düsseldorf': hexagonal glazed lantern on an ornate cast mast, 4 mantles", "highway=street_lamp + lamp_mount=cast steel mast (lamp_model:de=Alt-Düsseldorfer)", cyl(.17, 3.9), KERB + "; no front side", light=light(3.36, 0))
def _(m, q):
    c = DG2
    if q:
        m.lathe([(.17, -.03), (.17, .05), (.155, .07), (.155, .30), (.135, .34), (.15, .37), (.15, .41), (.115, .46)], 0, "iron", c, sides=8, phase=math.pi / 8)
        m.lathe([(.115, .46), (.10, .52), (.092, .95), (.105, .99), (.12, 1.02), (.12, 1.06), (.10, 1.09), (.075, 1.14), (.085, 1.22), (.092, 1.28), (.07, 1.35), (.052, 1.40), (.040, 2.44), (.052, 2.46), (.062, 2.50), (.062, 2.53), (.045, 2.56), (.040, 2.70), (.06, 2.76), (.085, 2.80), (.085, 2.83), (.05, 2.86), (.022, 2.90), (.02, 3.02)], 10, "iron", c, crease=45)
        for i in range(8):
            with m.at(ay=i * 45): m.box((0, .73, .094), (.022, .40, .014), "iron", c, .004)
        m.tube([(-.30, 2.62, 0), (.30, 2.62, 0)], .012, 6, "iron", c)
    else: m.lathe([(.16, 0), (.15, .4), (.1, .5), (.09, 1.2), (.045, 1.4), (.04, 2.7), (.07, 2.8), (.02, 3.0)], 5, "iron", c)
    y0, y1, r0, r1 = 2.98, 3.42, .125, .215; P = lambda r, y, i: np.array([math.sin(i * math.pi / 3) * r, y, math.cos(i * math.pi / 3) * r])
    m.lathe([(.10, y0 - .02), (r0 + .012, y0 - .012), (r0 + .012, y0 + .01), (.05, y0 + .01)], 0, "iron", c, sides=6)
    for i in range(6):
        a, b = P(r0, y0, i), P(r1, y1, i); m.tube([a, b], .010, 4 if q else 3, "iron", c, caps=False); m.tube([b, P(r1, y1, i + 1)], .013, 4 if q else 3, "iron", c, caps=False)
        g = [a, P(r0, y0, i + 1), P(r1, y1, i + 1), b]; n = np.cross(g[1] - g[0], g[3] - g[0]); quad(m, "glass", g, n * np.sign(n @ g[0]) / np.linalg.norm(n))
        if q:
            if i % 2 == 0: m.tube([P(.05, y0 - .10, i), P(.09, y0 - .06, i), a], .010, 4, "iron", c, caps=False)
            with m.at(*P(r1 + .008, y1, i)): m.lathe([(.014, -.02), (.022, .01), (.010, .03), (.02, .05), (0, .085)], 5, "iron", c, crease=60)
    m.lathe([(r1 + .014, y1 - .012), (r1 + .014, y1 + .018), (.14, y1 + .095), (.095, y1 + .125)], 0, "iron", c, sides=6); m.lathe([(0, y1 + .03), (r1, y1)], 0, "flat", "#e4e2d6", sides=6)
    m.lathe([(.095, y1 + .12), (.075, y1 + .15), (.072, y1 + .21), (.115, y1 + .225), (.125, y1 + .245), (.075, y1 + .27), (.035, y1 + .29), (.018, y1 + .31), (.03, y1 + .335), (.036, y1 + .36), (.02, y1 + .40), (0, y1 + .43)] if q else [(.09, y1 + .12), (.12, y1 + .24), (0, y1 + .42)], 10 if q else 5, "iron", c, crease=50)
    m.tube([(0, y0, 0), (0, y1 - .10, 0)], .009, 5 if q else 3, "steel", "#b8934a", caps=False)
    with m.at(0, y1 - .02): mantles(m, 0, q)
    if q: m.lathe([(.02, y1 - .05), (.075, y1 - .015), (.08, y1)], 10, "flat", "#dddccf")

@model("lamp-gas-frankfurter", "Gas lamp 'Frankfurter': conical open lantern with a wide flat hat on a straight mast, 4 mantles", "highway=street_lamp + lamp_model:de=Frankfurter", cyl(.10, 4.0), KERB + "; no front side", light=light(3.85, 0))
def _(m, q):
    gas_mast(m, q, 3.45); s = 14 if q else 6; n = 8 if q else 4
    m.lathe([(.034, 3.42), (.06, 3.45), (.075, 3.50), (.02, 3.51)], s, "iron", DG)
    for i in range(n):
        with m.at(ay=i * 360 / n): m.tube([(.065, 3.49, 0), (.19, 3.93, 0)], .007, 4 if q else 3, "iron", DG, caps=False)
    bowl(m, [(.06, 3.50), (.175, 3.92)], q)
    m.lathe([(.33, 3.925), (.335, 3.935), (.33, 3.95), (.20, 3.975), (.12, 4.0), (.11, 4.05), (.14, 4.06), (.13, 4.08), (.05, 4.10), (0, 4.105)] if q else [(.33, 3.93), (.12, 4.0), (0, 4.1)], s, "paint", DG, crease=50)
    m.lathe([(0, 3.94), (.33, 3.925)], s, "flat", "#e4e2d6"); mantles(m, 3.89, q)
    if q: m.tube([(0, 3.5, 0), (0, 3.80, 0)], .009, 6, "steel", "#b8934a")

@model("lamp-led-street", "Modern LED street lamp for main roads, conical galvanised mast 8 m, 1 m arm", "highway=street_lamp without lamp_type on primary/secondary/tertiary; generated lamps there", cyl(.10, 8), "0.6 m behind the kerb, arm (-z) over the carriageway, one per 30-35 m", light=light(7.95, -1.1, "led"))
def _(m, q):
    c = "#e8ebea"; m.lathe([(.098, -.05), (.098, .02), (.085, 1.0), (.045, 7.75)] if q else [(.09, 0), (.045, 7.75)], 10 if q else 4, "galv", c)
    m.tube([(0, 7.70, 0)] + arc(7.75, -.22, .22, 8, 84, 6 if q else 2) + [(0, 7.99, -.85)], .032, 8 if q else 4, "galv", c)
    with m.at(0, 8.0, -.80, ax=4):
        m.box((0, .01, -.30), (.27, .055, .56), "paint", "#70777b", .022 if q else 0); m.box((0, -.02, -.34), (.21, .012, .36), "flat", "#dfe3e2"); m.box((0, -.029, -.34), (.17, .008, .30), mat="glow", col=LED)
        for x in (-.08, -.04, 0, .04, .08) if q else (): m.box((x, .045, -.22), (.008, .025, .30), "paint", "#70777b")
    if q: m.box((0, .75, -.088), (.09, .32, .016), "galv", "#cfd3d2", .005)
@model("lamp-led-side", "LED replacement lamp for side streets, 5 m, slim green mast with short arm", "highway=street_lamp + lamp_status=removed (gas lamp taken out); generated lamps in residential streets", cyl(.08, 5), KERB + ", arm (-z) over the carriageway", light=light(4.98, -.5, "led"))
def _(m, q):
    m.lathe([(.07, -.05), (.07, 1.1), (.05, 1.18), (.038, 4.9)] if q else [(.07, 0), (.038, 4.9)], 10 if q else 4, "paint", MG); m.tube([(0, 4.86, 0), (0, 4.94, -.03), (0, 4.98, -.12), (0, 5.0, -.30)][::1 if q else 3], .026, 8 if q else 4, "paint", MG)
    with m.at(0, 5.0, -.26, ax=4): m.box((0, .012, -.22), (.22, .045, .46), "paint", "#4b5a53", .02 if q else 0); m.box((0, -.014, -.25), (.15, .008, .28), mat="glow", col=LED)
    if q: m.box((0, .7, -.068), (.07, .28, .014), "paint", MG, .004)
@model("lamp-box", "Box lamp with inclined square head, as in the Benrath shopping streets (Weststraße), 5.2 m", "highway=street_lamp in pedestrian and shopping streets", cyl(.09, 5.2), KERB + " or in the paving, head (-z) towards the street", light=light(4.98, -.3, "led"))
def _(m, q):
    c = "#46524b"; m.lathe([(.078, -.05), (.078, 1.0), (.058, 1.06), (.058, 4.85)] if q else [(.07, 0), (.055, 4.85)], 12 if q else 4, "paint", c)
    if q: m.lathe([(.064, 4.68), (.070, 4.70), (.070, 4.82), (.062, 4.84)], 12, "iron", c)
    m.tube([(0, 4.84, 0), (0, 4.96, -.03), (0, 5.0, -.10)], .045, 8 if q else 4, "paint", c)
    with m.at(0, 5.05, -.30, ax=-16):
        m.box((0, 0, 0), (.46, .20, .46), "paint", "#2b3330", .012 if q else 0, skip="-y"); m.lathe([(.05, .05), (.20, -.07), (.31, -.098)], 0, "steel", "#cfcfca", sides=4, phase=math.pi / 4); m.lathe([(0, .02), (.10, .01)], 8 if q else 4, mat="glow", col=LED)
        quad(m, "glass", [(-.22, -.098, -.22), (.22, -.098, -.22), (.22, -.098, .22), (-.22, -.098, .22)], (0, -1, 0))
@model("lamp-park", "Park path lamp, post-top glass cylinder with flat hat, 3.6 m", "highway=street_lamp in parks; generated 'lit path' lamps", cyl(.07, 3.6), "0.4 m beside the path; no front side", light=light(3.32, 0, "led"))
def _(m, q):
    c = "#33413a"; s = 12 if q else 5; m.lathe([(.09, -.03), (.09, .06), (.055, .09), (.05, 1.0), (.038, 1.04), (.038, 3.12), (.07, 3.15), (.09, 3.17), (.02, 3.18)] if q else [(.055, 0), (.038, 3.12), (.09, 3.17)], s, "paint", c)
    bowl(m, [(.085, 3.17), (.115, 3.48)], q, 12); m.lathe([(.035, 3.19), (.04, 3.44)], 8 if q else 4, mat="glow", col=LED); m.lathe([(.05, 3.47), (.235, 3.475), (.24, 3.485), (.235, 3.50), (.06, 3.55), (0, 3.555)], s, "paint", c, crease=50)
    for i in range(3 if q else 0):
        with m.at(ay=i * 120): m.tube([(.088, 3.16, 0), (.12, 3.49, 0)], .006, 4, "paint", c, caps=False)
