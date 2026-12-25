"""Bollards, fences, walls, gates, kerbs; road signs, street-name signs, traffic lights."""
from base import *
from cells import CUT, SIGNS
@model("bollard-steel", "Steel bollard, dark grey with domed top and white ring, 0.95 m", "barrier=bollard, bollard=fixed; bollard_row material=metal", cyl(.045, .95), "0.3 m behind the kerb, 1.5 m apart")
def _(m, q):
    m.lathe([(.045, -.03), (.045, .80), (.050, .805), (.050, .83), (.045, .835), (.045, .90), (.036, .93), (.018, .947), (0, .95)] if q else [(.045, 0), (.045, .92), (0, .95)], 12 if q else 5, "paint", "#474d4c", crease=45)
    if q: m.lathe([(.0455, .845), (.0455, .89)], 12, "flat", "#e8e8e2")
@model("bollard-redwhite", "Removable red-and-white post, 0.95 m", "barrier=bollard + bollard=removable / colour=white;red", cyl(.045, .95), "in the middle of the path or gate it closes")
def _(m, q):
    n = 12 if q else 5; r = .038
    for i in range(5): m.lathe([(r, .06 + i * .175), (r, .235 + i * .175)], n, "paint", "#e5e3dc" if i % 2 else "#b3231f")
    m.lathe([(r, .935), (.026, .955), (0, .96)], n, "paint", "#b3231f"); m.lathe([(.06, 0), (.06, .012), (.045, .06), (r, .062)], n, "galv", "#aaaaaa")
model("bollard-wood", "Round wooden post, 0.9 m", "bollard_row material=wood", cyl(.075, .9), "1.5 m apart along the line")(lambda m, q: m.lathe([(.075, -.03), (.073, .83), (.055, .88), (0, .895)], 10 if q else 5, "wood", "#7b6347", crease=30))
model("barrier-hoop", "Low steel hoop that keeps cars off verges, 0.45 m high", "no own tag: grass verges, beside bus stops (seen in the reference photo)", box(.75, .45, .08), "0.4 m behind the kerb along grass verges, 1.5 m apart, along x")(lambda m, q: m.tube([(-.36, -.02, 0), (-.36, .36, 0), (-.33, .425, 0), (-.27, .45, 0), (.27, .45, 0), (.33, .425, 0), (.36, .36, 0), (.36, -.02, 0)], .024, 8 if q else 4, "galv", "#e6e6e0"))
@model("cycle-barrier", "Staggered cycle barrier (Umlaufsperre), one half, red-white", "barrier=cycle_barrier", box(1.3, 1.0, .08), "two halves across the path, 1.5 m apart along it, from opposite sides")
def _(m, q):
    n = 8 if q else 4; w = "#e5e3dc"; m.tube([(-.60, -.03, 0), (-.60, .90, 0), (-.55, .98, 0), (-.47, 1.0, 0), (.47, 1.0, 0), (.55, .98, 0), (.60, .90, 0), (.60, -.03, 0)], .026, n, "paint", w); m.tube([(-.60, .50, 0), (.60, .50, 0)], .020, n, "paint", w)
    for x in (-.42, -.14, .14, .42): m.tube([(x - .07, 1.0, 0), (x + .07, 1.0, 0)], .0275, n, "paint", "#b3231f")

S_PL = "tile along the line: a segment starts at its origin and runs to +x; a post at every joint and end; street side is -z"
@segment("fence-panel", "Double-rod mesh panel fence, 1.6 m high, 2.5 m long, moss green", "barrier=fence + fence_type=metal, height >= 1.4", box(2.5, 1.6, .06, 1.25), S_PL, L=2.5, post="fence-panel-post")
def _(m, q):
    c = "#33503f"
    if q:
        for i in range(50): m.tube([(.025 + i * .05, .04, 0), (.025 + i * .05, 1.62, 0)], .003, 3, "paint", c, caps=False)
        for j in range(9):
            for z in (-.006, .006): m.tube([(0, .06 + j * .19, z), (2.5, .06 + j * .19, z)], .004, 3, "paint", c, caps=False)
    else:
        for i in range(1, 10): m.tube([(i * .25, .04, 0), (i * .25, 1.62, 0)], .006, 3, "paint", c, caps=False)
        for y in (.08, .6, 1.1, 1.6): m.box((1.25, y, 0), (2.5, .02, .008), "paint", c)
@model("fence-panel-post", "Post of the mesh panel fence", "", cyl(.04, 1.7), S_PL)
def _(m, q):
    m.box((0, .84, .03), (.06, 1.72, .04), "paint", "#33503f")
    for y in (.2, .8, 1.45) if q else (): m.box((0, y, -.004), (.05, .04, .03), "steel", "#888888")
@segment("fence-railing", "Garden railing, wrought-iron look with pointed bars, 1.0 m, 2.0 m long", "barrier=fence + fence_type=railing / material=metal, height about 1 m; front gardens (rule)", box(2, 1, .06, 1), S_PL, L=2.0, post="fence-railing-post")
def _(m, q):
    c = "#272b2b"; n = 17 if q else 9
    for y in (.14, .86): m.box((1, y, 0), (2, .035, .012), "iron", c)
    for i in range(n):
        x = (i + .5) * 2 / n; m.box((x, .54, 0), (.013, .94, .013), "iron", c, skip="-y +y")
        if q:
            with m.at(x, 1.0): m.lathe([(.007, 0), (.017, .02), (.012, .04), (0, .085)], 4, "iron", c, crease=20)
@model("fence-railing-post", "Post of the garden railing with a ball", "", cyl(.04, 1.15), S_PL)
def _(m, q): m.box((0, .54, 0), (.05, 1.12, .05), "iron", "#272b2b"); m.lathe([(.012, 1.10), (.03, 1.125), (.036, 1.15), (.026, 1.178), (0, 1.19)], 8 if q else 4, "iron", "#272b2b", crease=60)
@segment("fence-picket", "Wooden picket fence, 0.95 m high, 2.0 m long", "barrier=fence + material=wood; front gardens (rule)", box(2, .95, .08, 1), S_PL, L=2.0, post="fence-picket-post")
def _(m, q):
    n = 16 if q else 8; w = .075 if q else .14
    for y in (.25, .72): m.box((1, y, .028), (2, .07, .035), "wood", "#7d6448")
    for i in range(n):
        x = (i + .5) * 2 / n; h = .93 + m.rng.uniform(-.008, .008)
        if q: m.poly([(x - w / 2, .05), (x + w / 2, .05), (x + w / 2, h - .035), (x + w * .2, h), (x - w * .2, h), (x - w / 2, h - .035)], .02, "wood", tint(m, "#8d7353", .16), z=-.01)
        else: m.box((x, .49, 0), (w, .9, .02), "wood", "#8d7353")
model("fence-picket-post", "Square wooden fence post", "", cyl(.05, 1.0), S_PL)(lambda m, q: m.box((0, .49, .05), (.09, 1.02, .09), "wood", "#7d6448", .006 if q else 0, grain=1))
@segment("fence-chainlink", "Chain-link fence, 1.25 m high, 2.5 m long, with tension wires", "barrier=fence without type; sports grounds, allotments, railway", box(2.5, 1.25, .05, 1.25), S_PL, L=2.5, post="fence-chainlink-post")
def _(m, q):
    x0, y0, w, h = CUT["mesh"]; s = 2.5 / 6; uv = np.array([(x0, y0 + h), (x0 + w, y0 + h), (x0 + w, y0), (x0, y0)]) / SIZE
    for i in range(6):
        for j in range(3): x, y = i * s, .02 + j * .41; quad(m, "cutout", [(x, y, 0), (x + s, y, 0), (x + s, y + .41, 0), (x, y + .41, 0)], (0, 0, -1), uv, "#8fa896")
    for y in (.03, .64, 1.24): m.tube([(0, y, 0), (2.5, y, 0)], .003, 3, "paint", "#44604d", caps=False)
model("fence-chainlink-post", "Tube post of the chain-link fence with cap", "", cyl(.03, 1.35), S_PL)(lambda m, q: m.lathe([(.02, -.03), (.02, 1.33), (.024, 1.332), (.024, 1.352), (0, 1.36)], 8 if q else 4, "paint", "#44604d"))
@segment("railing-park", "Park and bridge railing with filling bars, 1.05 m, 2.0 m long", "barrier=handrail, guard_rail; railings at water and steps", box(2, 1.05, .06, 1), S_PL, L=2.0, post="railing-park-post")
def _(m, q):
    c = "#3c4a44"; d = .125 if q else .25; m.tube([(0, 1.05, 0), (2, 1.05, 0)], .024, 8 if q else 4, "paint", c, caps=False)
    for y in (.12, .93): m.box((1, y, 0), (2, .012, .04), "paint", c)
    for i in range(int(2 / d)): m.box(((i + .5) * d, .525, 0), (.014, .81, .014), "paint", c, skip="-y +y")
model("railing-park-post", "Post of the park railing", "", cyl(.03, 1.05), S_PL)(lambda m, q: (m.box((0, .52, 0), (.045, 1.07, .045), "paint", "#3c4a44"), m.box((0, .008, 0), (.14, .016, .14), "paint", "#3c4a44")))
segment("rail-low", "Knee-high wooden rail along park lawns, 0.45 m, 2.0 m long", "edges of lawns and car parks (rule)", box(2, .45, .1, 1), S_PL, L=2.0, post="rail-low-post")(lambda m, q: m.box((1, .40, 0), (2, .09, .09), "wood", "#86704f", .02 if q else 0))
model("rail-low-post", "Post of the knee rail", "", cyl(.06, .5), S_PL)(lambda m, q: m.lathe([(.06, -.03), (.058, .44), (.045, .47), (0, .48)], 8 if q else 5, "wood", "#7b6347", crease=30))

def wall(m, q, tex, col, H, T=.24, L=2.8):
    v = H / (.7 if tex == "brick" else 1.0); n = 4 if q else 1; d = L / n
    for i in range(2):
        for z, s in ((-T / 2, -1), (T / 2, 1)): quad(m, "kit", [(i * 1.4, 0, z), (i * 1.4 + 1.4, 0, z), (i * 1.4 + 1.4, H, z), (i * 1.4, H, z)], (0, 0, s), cell_uv(tex, 0, 1, 0, v), col)
    for x, s in ((0, -1), (L, 1)): quad(m, "kit", [(x, 0, -T / 2), (x, 0, T / 2), (x, H, T / 2), (x, H, -T / 2)], (s, 0, 0), cell_uv(tex, 0, T / 1.4, 0, v), col)
    for i in range(n): m.box((d * (i + .5), H + .03, 0), (d - (.006 if q else 0), .06, T + .08), "concrete", "#c4c2ba", .012 if q else 0)
WL = S_PL + "; on slopes step the segments; the wall may sink up to 0.2 m"
segment("wall-brick", "Low garden wall of red brick with concrete coping, 0.76 m, 2.8 m long", "barrier=wall, height <= 1 m; front gardens (rule)", box(2.8, .76, .24, 1.4), WL, L=2.8, post="wall-pier-brick")(lambda m, q: wall(m, q, "brick", "#ffffff", .70))
segment("wall-render", "Low rendered garden wall with coping, 0.86 m, 2.8 m long", "barrier=wall + colour=white; front gardens (rule)", box(2.8, .86, .24, 1.4), WL, L=2.8, post="wall-pier-brick")(lambda m, q: wall(m, q, "render", "#f2eee4", .80))
@model("wall-pier-brick", "Brick pier with cap, 1.1 m", "wall ends and garden gates (rule)", box(.38, 1.1, .38), "at the ends of a garden wall and beside gates")
def _(m, q):
    for a in range(4):
        with m.at(ay=a * 90):
            for y in (0, .52): quad(m, "kit", [(-.1825, y, -.1825), (.1825, y, -.1825), (.1825, y + .52, -.1825), (-.1825, y + .52, -.1825)], (0, 0, -1), cell_uv("brick", .26, 0, 0, .74))
    m.box((0, 1.07, 0), (.46, .06, .46), "concrete", "#c4c2ba", .012 if q else 0); m.lathe([(.30, 1.10), (0, 1.17)], 0, "concrete", "#c4c2ba", sides=4, phase=math.pi / 4)
@model("gate-garden", "Garden gate, iron look, 1.0 m wide", "barrier=gate at garden width; front doors (rule)", box(1.0, 1.0, .05), "between two piers or posts, on the line of the fence")
def _(m, q):
    c = "#272b2b"
    for x in (-.48, .48): m.box((x, .55, 0), (.035, .98, .035), "iron", c)
    for y in (.12, .55, .98): m.box((0, y, 0), (.95, .03, .02), "iron", c)
    for i in range(8 if q else 4): m.box((-.42 + i * (.12 if q else .28), .55, 0), (.013, .86, .013), "iron", c, skip="-y +y")
    if q: m.box((.42, .62, 0), (.05, .16, .035), "iron", c); m.tube([(.42, .66, -.02), (.42, .66, -.06), (.33, .66, -.06)], .008, 5, "steel", "#bbbbbb")
@model("gate-field", "Tubular steel gate, 3 m", "barrier=gate on ways; stand-in for lift_gate", box(3.0, 1.1, .08), "across the way, centred on it")
def _(m, q):
    n = 8 if q else 4; c = "#dcdcd6"; m.tube([(-1.42, .22, 0), (-1.42, 1.10, 0), (1.42, 1.10, 0), (1.42, .22, 0)], .024, n, "galv", c)
    for y in (.22, .52, .80): m.tube([(-1.42, y, 0), (1.42, y, 0)], .018, n, "galv", c)
    for x in (-1.52, 1.52):
        with m.at(x): m.lathe([(.05, -.03), (.05, 1.25), (0, 1.27)], n, "galv", c)
kerb = lambda dy: lambda m, q: m.box((.5, dy, .075), (.992, .24, .15), "concrete", "#cfcdc6", .014 if q else 0, skip="-y")
segment("kerb", "Concrete kerb stone, 1.0 m, 15 cm wide, 12 cm showing", "both edges of the carriageway in built-up areas", none, "origin at road level, carriageway side is -z, the pavement starts at z = 0.15 m, 0.12 m higher", L=1.0, post=None)(kerb(0))
segment("kerb-low", "Lowered kerb at crossings and driveways, 1.0 m, 3 cm showing", "crossings with kerb=lowered; driveways", none, "replaces 'kerb' over 2-4 m", L=1.0, post=None)(kerb(-.09))

# --------------------------------------------------------------------------- signs and signals
def outline(shape, w, h, q):
    if shape == "round": return circle(w / 2, 28 if q else 10)
    if shape == "octagon": k = w / 2; r = k * math.tan(math.pi / 8); return [(k, -r), (k, r), (r, k), (-r, k), (-k, r), (-k, -r), (-r, -k), (r, -k)]
    if shape == "triangle-down": return [(-w / 2 + .03, h / 2), (w / 2 - .03, h / 2), (w / 2 - .005, h / 2 - .03), (.02, -h / 2 + .01), (-.02, -h / 2 + .01), (-w / 2 + .005, h / 2 - .03)]
    return rrect(w, h, .04, 3) if q else [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
def plate(m, q, sid, y, z=-.045):
    (cx, cy, cw, ch), shape, w, h, _n = SIGNS[sid]; i = 1.5
    f = lambda V: np.stack([cx + i + (.5 - V[:, 0] / w) * (cw - 2 * i), cy + i + (.5 - V[:, 1] / h) * (ch - 2 * i)], 1) / SIZE
    with m.at(0, y, z, az=45 if shape == "diamond" else 0): m.poly(outline(shape, w, h, q), .012 if q else .003, mat="signs", uvmap=f, edge=("kit", "galv", "#c9cccb"))
def clamp(m, y, r=.034): m.lathe([(r, y - .015), (r, y + .015)], 10, "galv", "#bfc3c3", caps=(True, True)); m.box((0, y, -.030), (.10, .025, .012), "galv", "#c3c7c7")
SGN = "0.5 m behind the kerb, on the right of the traffic it speaks to, face (-z) towards that traffic; lower edge at 2.1 m"
WHERE = {"stop": "highway=stop", "give-way": "highway=give_way; a minor road where it meets a priority road", "priority": "before junctions on primary/secondary/tertiary roads", "speed-30": "maxspeed=30 on through roads, where it begins", "zone-30": "maxspeed=30 on residential streets: every entrance into the zone", "zone-30-end": "every exit from the zone",
         "no-entry": "far end of a one-way street", "parking": "amenity=parking entrance; parking=lane", "crossing": "crossing=zebra, both sides", "dead-end": "entrance of streets that end", "no-stopping": "parking=no on main roads", "no-parking": "narrow residential streets", "cycleway": "highway=cycleway", "shared-path": "highway=path/footway + bicycle=designated",
         "play-street": "highway=living_street, at each entrance", "one-way": "oneway=yes, at its start"}
def roadsign(sid, shape, h):
    def f(m, q):
        half = h * (2**.5 if shape == "diamond" else 1) / 2; y = 2.1 + half; m.lathe([(.030, -.05), (.030, y + half * .92), (0, y + half * .92 + .01)], 10 if q else 4, "galv", "#dfe2e2"); plate(m, q, sid, y)
        for d in (-.5, .5) if q else (): clamp(m, y + d * half)
    return f
for _s, (_c, _sh, _w, _h, _n) in SIGNS.items():
    model("sign-" + _s, f"Road sign {_n} ({_s.replace('-', ' ')}), {_w * 1000:.0f} x {_h * 1000:.0f} mm on a galvanised post", WHERE[_s], cyl(.04, 2.8), SGN, stvo=_n)(roadsign(_s, _sh, _h))
def supp(cell): return lambda m, q: (m.box((0, 1.96, -.036), (.42, .23, .006), "galv", "#c9cccb"), m.picture(cell, 0, 1.96, .42, .23, -.0405))
model("sign-bikes-free", "Supplementary plate 'bicycles free', 420 x 230 mm, without post", "no-entry or no-through signs where cycling is allowed", none, "same position and heading as the sign's post; hangs at 1.95 m below the main sign", far=False)(supp("bikesfree"))
model("sign-residents-free", "Supplementary plate 'residents free', 420 x 230 mm, without post", "access=destination", none, "same position and heading as the sign's post; hangs at 1.95 m below the main sign", far=False)(supp("residents"))
@model("sign-street-post", "Post for street-name signs, grey-green, 3.0 m", "junctions of named streets (rule)", cyl(.04, 3.0), "junction corner, 0.5 m behind both kerbs; gas-lamp masts at a corner carry the signs instead")
def _(m, q):
    m.lathe([(.038, -.05), (.038, 2.98), (.042, 2.985), (.042, 3.02), (0, 3.035)], 10 if q else 4, "paint", "#5f6a64")
    for y in (2.55, 2.85) if q else (): m.lathe([(.043, y - .02), (.043, y + .02)], 10, "galv", "#aaaaaa", caps=(True, True))
@model("sign-street-blade", "Street-name sign: near-black enamel, white rim line, tube frame; text by streetNameTexture()", "names[] kind=street; roads[].name", none, "origin = post axis at the blade's centre height: hang at y = 2.55 and 2.85 m; runs along +x, parallel to the street it names; see street-name.js for the text", far=False)
def _(m, q):
    w, h, x0, c = .70, .175, .10, "#dcdcd6"
    for a in (0, 180):
        with m.at(x0 + w / 2, ay=a): m.picture("street", 0, 0, w, h, -.005)
    y = h / 2; m.tube([(.03, y + .018, 0), (x0 + w - .04, y + .018, 0), (x0 + w + .012, y - .01, 0), (x0 + w + .024, y - .05, 0), (x0 + w + .024, -y + .05, 0), (x0 + w + .012, -y + .01, 0), (x0 + w - .04, -y - .018, 0), (.03, -y - .018, 0)], .010, 6, "paint", c); m.tube([(x0 - .02, -y - .018, 0), (x0 - .02, y + .018, 0)], .009, 6, "paint", c)

RD, YE, GN = ("#ff2a1a", "#3a0f0c"), ("#ffb000", "#3a2a08"), ("#20ff9a", "#0a3022")
def signal(m, q, y, lamps, lit, r=.10, z=-.16):
    H = len(lamps) * .27 + .03; c = "#2a3230"; m.box((0, y + H / 2, z), (.27, H, .16), "plastic", c, .02 if q else 0); m.box((0, y + H / 2, z / 2), (.05, .06, abs(z)), "galv", "#aaaaaa")
    for i, (col, dark) in enumerate(lamps):
        cy = y + H - .15 - i * .27
        if i == lit: m.disc(0, cy, z - .083, r, 16 if q else 6, col)
        else: m.poly(circle(r, 14 if q else 6, 0, cy), 0, "flat", dark, z=z - .083, back=False)
        if q:                                                # hood above the lens
            P, N = [], []
            for a in np.linspace(-.35, math.pi + .35, 9): d = np.array([math.cos(a), math.sin(a), 0]); e = np.array([0, cy, z - .08]); P += [e + d * .112, e + d * .112 - [0, 0, .13 * (.35 + .65 * max(math.sin(a), 0))]]; N += [d, d]
            F = [f for j in range(8) for f in ([2 * j, 2 * j + 1, 2 * j + 2], [2 * j + 1, 2 * j + 3, 2 * j + 2])]; uv = m.uv("plastic", [p[2] for p in P], [p[1] for p in P])
            m.add("kit", P, N, uv, F, c); m.add("kit", P, -np.array(N), uv, F, "#121514")
def tl(m, q, lit, plit):
    m.lathe([(.055, -.05), (.055, 3.25), (0, 3.27)], 12 if q else 5, "galv", "#cfd4d2"); signal(m, q, 2.35, [RD, YE, GN], lit)
    with m.at(ay=90): signal(m, q, 2.25, [RD, GN], plit)
    if q: m.box((0, 1.05, -.085), (.10, .17, .07), "plastic", "#e0b400", .012); m.disc(0, 1.05, -.122, .028, 10, "#c02020"); m.box((0, .55, -.055), (.08, .30, .02), "galv", "#c0c4c2")
T_PL = "at the stop line, 0.5 m behind the kerb on the right; the cars' signal (-z) towards the oncoming car, the pedestrians' signal (-x) along the crossing; swap the two models to change the light"
model("traffic-light-red", "Traffic light with pedestrian signal and push button, 3.3 m: cars red, pedestrians green", "highway=traffic_signals; crossing=traffic_signals", cyl(.06, 3.3), T_PL, swap="traffic-light-green")(lambda m, q: tl(m, q, 0, 1))
model("traffic-light-green", "The same traffic light: cars green, pedestrians red", "highway=traffic_signals; crossing=traffic_signals", cyl(.06, 3.3), T_PL, swap="traffic-light-red")(lambda m, q: tl(m, q, 2, 0))
