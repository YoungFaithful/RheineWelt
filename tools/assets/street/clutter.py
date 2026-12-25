"""Stops, bicycles, boxes, columns, play equipment, planters, ground decals."""
from base import *
from cells import CUT
@model("stop-sign", "Stop sign: green-yellow H panel 0.60 x 0.94 m on a post, 3.2 m; name and lines by stopPanelTexture()", "highway=bus_stop, railway=tram_stop", cyl(.04, 3.2), "0.6 m behind the kerb at the front end of the stop, panel across the road axis, readable from both directions")
def _(m, q):
    m.lathe([(.035, -.05), (.035, 3.20), (0, 3.21)], 10 if q else 4, "galv", "#e4e6e6"); m.box((.345, 2.70, 0), (.63, .98, .045), "paint", "#c9ccce", .01 if q else 0)
    for a, z in ((0, -.0232), (180, .0232)):
        with m.at(.345, 2.70, 0, ay=a): m.picture("stop", 0, 0, .60, .938, -.0232)
    if q: m.box((.0, 1.45, -.042), (.24, .34, .02), "steel", "#d0d0d0", .004); m.picture("timetable", 0, 1.45, .21, .30, -.0525)
@model("shelter", "Bus shelter 4.0 x 1.5 x 2.45 m: dark frame, glass walls, bench, timetable, poster case", "amenity=shelter + shelter_type=public_transport; bus_stop with shelter=yes", box(4.0, 2.45, 1.5), "open side (-z) towards the road, back wall 2.0-2.5 m behind the kerb; collision: only back wall, side case and posts are solid", parts=[box(4.0, 2.3, .08, 0, .66), box(.16, 2.3, 1.35, 1.9, 0)])
def _(m, q):
    c = "#46423d"; b = .012 if q else 0; m.box((0, 2.36, -.02), (4.0, .16, 1.55), "paint", c, b); m.box((0, 2.445, -.02), (3.9, .02, 1.45), "flat", "#bdbbb0")
    for x in (-1.92, -.64, .64, 1.92): m.box((x, 1.14, .66), (.07, 2.3, .07), "paint", c, .008 if q else 0)
    m.box((-1.92, 1.14, -.55), (.07, 2.3, .07), "paint", c, .008 if q else 0)
    for x0, x1 in ((-1.88, -.68), (-.60, .60), (.68, 1.88)):
        quad(m, "glass", [(x0, .22, .66), (x1, .22, .66), (x1, 2.2, .66), (x0, 2.2, .66)], (0, 0, -1)); m.box(((x0 + x1) / 2, .19, .66), (x1 - x0, .05, .04), "paint", c)
        if q: m.box(((x0 + x1) / 2, 1.25, .655), (x1 - x0, .035, .004), "flat", "#d8dad6")
    quad(m, "glass", [(-1.92, .22, -.50), (-1.92, .22, .62), (-1.92, 2.2, .62), (-1.92, 2.2, -.50)], (-1, 0, 0)); m.box((-1.92, .19, .05), (.04, .05, 1.1), "paint", c)
    m.box((1.92, 1.30, 0), (.16, 1.96, 1.36), "paint", c, b); m.box((1.92, .18, 0), (.10, .36, .8), "paint", c)
    for a, p in ((90, "poster1"), (-90, "poster3")):
        with m.at(1.92, 1.30, 0, ay=a): m.picture(p, 0, 0, 1.18, 1.76, -.083)
    slats(m, q)
    m.box((-1.30, 1.50, .62), (.50, .72, .03), "steel", "#cfcfcf", .004 if q else 0); m.picture("timetable", -1.30, 1.50, .46, .66, .603)
    if q: m.box((0, 2.27, -.1), (2.6, .02, .10), mat="glow", col=LED)
def slats(m, q):
    for z in (.30, .40, .50) if q else (.40,): m.box((.15, .46, z), (2.0, .035, .085 if q else .3), "wood", tint(m, "#8b7050", .1), .005 if q else 0)
    for x in (-.65, .95): m.box((x, .43, .45), (.05, .04, .40), "paint", "#46423d"); m.box((x, .22, .45), (.05, .44, .05), "paint", "#46423d")
@model("ticket-machine", "Ticket machine with screen, neutral, 1.75 m", "amenity=vending_machine + vending=public_transport_tickets", box(.75, 1.75, .55), "on the platform or at the stop, front (-z) to the waiting area")
def _(m, q):
    m.box((0, .90, 0), (.74, 1.70, .52), "paint", "#3c4a58", .025 if q else 0); m.box((0, .03, 0), (.66, .06, .44), "concrete", "#999999"); m.picture("ticket", 0, 1.02, .68, 1.17, -.263)
    if q: m.box((0, 1.70, -.29), (.74, .03, .14), "paint", "#3c4a58", .008)
@model("parking-meter", "Parking ticket machine on a post, 1.6 m", "amenity=vending_machine + vending=parking_tickets", cyl(.16, 1.6), "0.6 m behind the kerb, front (-z) to the pavement")
def _(m, q): m.box((0, .40, 0), (.20, .84, .16), "paint", "#29313a", .015 if q else 0); m.box((0, 1.18, 0), (.36, .74, .28), "paint", "#29313a", .03 if q else 0); m.picture("meter", 0, 1.18, .32, .50, -.143); m.box((0, 1.60, 0), (.30, .02, .24), "flat", "#16202c") if q else None

@model("bike-stand", "Bicycle stand, steel hoop 0.8 m high, 0.75 m long (along z)", "amenity=bicycle_parking + bicycle_parking=stands / safe_loops", box(.06, .8, .75), "hoops 1.0 m apart (two bicycles each), planes at right angles to the kerb or wall")
def _(m, q):
    r = .34; m.tube([(0, -.03, -r), (0, .46, -r)] + [(0, .46 + .32 * math.sin(t), -r * math.cos(t)) for t in np.linspace(.2, math.pi - .2, 9 if q else 4)] + [(0, .46, r), (0, -.03, r)], .024, 8 if q else 4, "steel", "#e6e8e8")
    for z in (-r, r) if q else ():
        with m.at(0, 0, z): m.lathe([(.055, 0), (.055, .008), (.03, .010)], 10, "steel", "#cccccc")
def bicycle(m, q, frame, city, seed=0):
    """28-inch bicycle along z, front towards -z, tyres on the ground, leaning a little on its stand"""
    R = .345; zr, zf = .52, -.56; s = 6 if q else 3; blk = "#1a1b1c"; x, y, w, h = CUT["spokes"]
    T = lambda p, r=.014, c=frame, t="paint", n=None: m.tube(p if q else [p[0], p[-1]], r, n or s, t, c, caps=False)
    with m.at(az=5):
        for z in (zr, zf):
            t = np.arange(24 if q else 9) * 2 * math.pi / (24 if q else 9); P = [(0, R + math.sin(a) * (R - .018), z + math.cos(a) * (R - .018)) for a in t]; m.tube(P, .019, 6 if q else 3, "rubber", "#202121", closed=True)
            if q: m.tube([(0, R + math.sin(a) * (R - .042), z + math.cos(a) * (R - .042)) for a in t], .010, 4, "steel", "#d2d4d4", closed=True)
            r = R - .04; quad(m, "cutout", [(0, R - r, z - r), (0, R - r, z + r), (0, R + r, z + r), (0, R + r, z - r)], (1, 0, 0), np.array([(x, y + h), (x + w, y + h), (x + w, y), (x, y)]) / SIZE)
            with m.at(0, R, z, az=90): m.lathe([(.016, -.05), (.022, -.03), (.022, .03), (.016, .05)], 6, "steel", "#bbbbbb")
        bb, seat, head, headl = (0, .29, .10), (0, .72, .26), (0, .86, -.40), (0, .74, -.43)
        T([bb, seat, (0, .93, .33)], .015); T([bb, headl], .019)
        T([(0, .50, .178), (0, .56, -.10), headl] if city else [seat, head], .015); T([head, headl], .019)
        for d in (-.055, .055) if q else (.0,):
            T([(d * .3, .70, .255), (d, R, zr)], .008); T([(d * .3, .29, .10), (d, R, zr)], .010); T([(d * .6, .70, -.445), (d, .56, -.47), (d, R, zf)], .011)
        T([headl, (0, 1.0, -.365)], .013, "#b9bcbd", "steel"); hb = 1.04 if city else .98
        m.tube([(-.30, hb - .02, -.20 if city else -.42), (-.24, hb + .02, -.33), (0, hb - .01, -.38), (.24, hb + .02, -.33), (.30, hb - .02, -.20 if city else -.42)], .011, s, "steel", "#c6c8c8")
        for d in (-1, 1): m.tube([(d * .30, hb - .02, -.20 if city else -.42), (d * .315, hb - .03, -.09 if city else -.52)], .016, s, "rubber", blk)
        with m.at(0, .95, .33): m.box((0, .01, .05), (.17, .05, .13), "rubber", "#2a2320", .022 if q else 0); m.box((0, .012, -.07), (.06, .04, .15), "rubber", "#2a2320", .015 if q else 0)
        with m.at(.045, .29, .10, az=90): m.lathe([(.085, -.004), (.085, .004)], 14 if q else 4, "steel", "#8a8c8c", caps=(True, True))
        for d in (-1, 1) if q else (): m.tube([(d * .06, .29, .10), (d * .08, .29 + d * .10, .10 - d * .13)], .008, 4 if q else 3, "steel", "#aaaaaa"); m.box((d * .12, .29 + d * .10, .10 - d * .13), (.085, .02, .06), "rubber", blk)
        if city:
            for z in (zr, zf):
                a = np.linspace(-.3 if z == zr else .5, 2.7 if z == zr else 2.55, 9 if q else 4)
                m.tube([(0, R + math.sin(t) * (R + .02), z + math.cos(t) * (R + .02)) for t in a], .017, 4 if q else 3, "paint", frame)
            m.box((0, .745, .50), (.13, .012, .36), "paint", blk)
            for d in (-.055, .055) if q else (): T([(d, .74, .62), (d, R, zr)], .005, blk)
            m.tube([(.05, .46, .12), (.05, .43, .33), (.05, R + .03, zr)], .022, 4, "plastic", blk) if q else None
            if seed % 2: b = "#6b5a44"; m.box((0, .84, -.58), (.36, .015, .27), "paint", blk); [m.box(c0, s0, "wood", b) for c0, s0 in (((0, .95, -.715), (.36, .21, .012)), ((0, .95, -.445), (.36, .21, .012)), ((-.175, .95, -.58), (.012, .21, .27)), ((.175, .95, -.58), (.012, .21, .27)))]
            m.box((0, .80, -.50), (.05, .05, .06), "flat", "#d8d8d0"); m.box((0, .70, .70), (.08, .04, .02), "flat", "#8f1512")
        m.tube([(-.03, .27, .14), (-.17, .012, .20)], .009, 4 if q else 3, "steel", "#999999")
C_PL = "at stands: beside a hoop, 0.18 m left or right of it, along z, every second one turned by 180 degrees, 60 % of the places taken; also against walls and fences"
for _i, (_id, _w, _c, _city) in enumerate((("bicycle-city", "City bicycle with step-through frame, mudguards and rack, dark green", "#2c4a44", True), ("bicycle-basket", "City bicycle with front basket, dark red", "#6d2424", True), ("bicycle-sport", "Diamond-frame bicycle without mudguards, blue-grey", "#40566e", False))):
    model(_id, _w, "at amenity=bicycle_parking; front gardens (rule)", box(.45, 1.0, 1.75), C_PL)((lambda c, y, i: lambda m, q: bicycle(m, q, c, y, i))(_c, _city, _i))

@model("post-box", "Yellow letter box on a post, neutral, 1.45 m", "amenity=post_box", box(.42, 1.45, .36), "at the house wall or 0.6 m behind the kerb, slot (-z) to the pavement")
def _(m, q):
    y = "#f0be0a"; m.box((0, .36, .02), (.10, .74, .10), "galv", "#a8a8a8"); m.box((0, 1.05, 0), (.42, .74, .30), "paint", y, .03 if q else 0); m.picture("postbox", 0, 1.03, .36, .45, -.153)
    with m.at(0, 1.41, -.01, ax=-7): m.box((0, .02, 0), (.46, .04, .36), "paint", y, .014 if q else 0)
@model("parcel-locker", "Parcel locker, yellow steel boxes with canopy, 3.0 x 2.1 m, neutral", "amenity=parcel_locker; near supermarkets and the station (rule)", box(3.0, 2.15, .65), "back to a wall, doors (-z) to the pavement")
def _(m, q): m.box((0, 1.06, .03), (3.0, 2.0, .58), "paint", "#c79a12", .015 if q else 0); m.box((0, .03, .03), (2.9, .06, .5), "concrete", "#888888"); m.picture("locker", 0, 1.06, 2.94, 1.94, -.2625); m.box((0, 2.12, -.12), (3.1, .07, .95), "paint", "#d8d8d4", .015 if q else 0)
def cabinet(w, h, d, n): 
    def f(m, q):
        m.box((0, .06, 0), (w - .02, .12, d - .02), "concrete", "#a8a69e"); m.box((0, h / 2 + .06, 0), (w, h - .10, d), "plastic", "#a3aaa6", .012 if q else 0); m.box((0, h + .02, -.01), (w + .05, .05, d + .06), "plastic", "#98a09b", .015 if q else 0)
        for i in range(n): m.picture("cabinet", (i - (n - 1) / 2) * w / n, h / 2 + .06, w / n - .03, h - .16, -d / 2 - .003)
    return f
CP = "back (+z) to a wall, fence or hedge, 1 per 60-80 m of street"
model("cabinet-power", "Electricity distribution cabinet, grey, 1.1 m wide, 1.2 m high", "man_made=street_cabinet; rule-based", box(1.12, 1.22, .34), CP)(cabinet(1.10, 1.18, .32, 1))
model("cabinet-telecom", "Telecom cabinet, grey, 1.45 m wide, two double doors", "man_made=street_cabinet; rule-based", box(1.47, 1.42, .42), CP)(cabinet(1.45, 1.38, .40, 2))
model("cabinet-small", "Small house connection pillar, grey, 0.55 x 0.95 m", "rule-based, at garden walls", box(.56, .95, .24), "back to the garden wall, 1 per 4-6 houses")(cabinet(.54, .92, .22, 1))
@model("hydrant-sign", "Hydrant sign, white with red rim, on a thin post, 1.9 m", "emergency=fire_hydrant + fire_hydrant:type=underground", cyl(.025, 1.9), "at the nearest wall or pavement edge, face (-z) to the road, within 5 m of the cover")
def _(m, q): m.lathe([(.022, -.03), (.022, 1.90), (0, 1.91)], 8 if q else 4, "galv", "#d5d8d8"); m.box((0, 1.74, -.026), (.25, .20, .004), "galv", "#cccccc"); m.picture("hydrant", 0, 1.74, .25, .20, -.029)
@model("litfass", "Advertising column (Litfaßsäule) with neutral posters, 1.2 m across, 3.4 m high", "advertising=column", cyl(.62, 3.4), "in the pavement, at least 1.5 m from the kerb")
def _(m, q):
    s = 25 if q else 10; m.lathe([(.64, -.03), (.64, .30), (.61, .36), (.60, .37)], s, "concrete", "#b4b2aa"); m.lathe([(.60, .37), (.60, 2.95)], s, "render", "#cfc9b6"); m.lathe([(.60, 2.95), (.70, 2.98), (.70, 3.06), (.66, 3.10), (.40, 3.26), (.12, 3.34), (0, 3.35)] if q else [(.60, 2.95), (.70, 3.0), (0, 3.35)], s, "paint", "#4a5a52")
    from cells import PRINTS
    for a0, yy, p, ww, hh in ((0, 1.25, "poster2", .74, 1.09), (75, 1.4, "poster1", .74, 1.09), (150, 1.15, "poster3", .74, 1.09), (225, 1.35, "poster5", .74, 1.09), (298, 1.2, "poster4", .74, 1.09), (20, 2.42, "poster3", .50, .735), (110, 2.45, "poster4", .50, .735), (190, 2.40, "poster2", .50, .735), (270, 2.44, "poster1", .50, .735)):
        if not q and yy > 2: continue
        n = 5 if q else 2; x, y, w, h = PRINTS[p]; r = .612 if q else .645; t = np.radians(a0) + np.linspace(-.5, .5, n + 1) * ww / r; P, N, U = [], [], []
        for i, tt in enumerate(t):
            for v in (0, 1): d = np.array([math.sin(tt), 0, math.cos(tt)]); P.append(d * r + [0, yy - hh / 2 + v * hh, 0]); N.append(d); U.append(((x + 1 + (w - 2) * i / n) / SIZE, (y + h - 1 - (h - 2) * v) / SIZE))
        m.add("prints", P, N, U, [f for i in range(n) for f in ([2 * i, 2 * i + 2, 2 * i + 1], [2 * i + 1, 2 * i + 2, 2 * i + 3])], "#ffffff")
@model("clock", "Public clock on a post, dark green, two faces and poster panel, 4.0 m", "amenity=clock + support=pole", cyl(.10, 4.0), "squares and station forecourt; faces along -z and +z")
def _(m, q):
    c = "#21382f"; m.lathe([(.10, -.03), (.10, .25), (.055, .32), (.055, 2.05)], 10 if q else 4, "iron", c); m.lathe([(.06, 1.95), (.40, 2.22)], 0, "iron", c, sides=4, phase=math.pi / 4); m.box((0, 3.08, 0), (.60, 1.74, .60), "paint", c, .02 if q else 0); m.lathe([(.46, 3.95), (.06, 4.06), (0, 4.07)], 0, "iron", c, sides=4, phase=math.pi / 4)
    for a in range(4):
        with m.at(ay=a * 90): m.picture("clock", 0, 3.60, .50, .50, -.303); m.picture(f"poster{a + 1}", 0, 2.79, .50, .96, -.303)
@model("info-board", "Information board with park map, wood posts and small roof, 2.1 m", "tourism=information + information=board / map", box(1.5, 2.1, .16), "beside the path, facing it")
def _(m, q):
    for x in (-.68, .68): m.box((x, 1.0, 0), (.10, 2.06, .10), "wood", "#6f583e", .008 if q else 0, grain=1)
    m.box((0, 1.42, 0), (1.26, .98, .04), "wood", "#7d6448"); m.picture("map", 0, 1.42, 1.18, .90, -.0225)
    with m.at(0, 2.06, 0, ax=14): m.box((0, 0, 0), (1.56, .035, .34), "wood", "#6f583e")
@model("guidepost", "Cycle route guidepost, white arms with red text, 2.9 m", "information=guidepost / route_marker", cyl(.04, 2.9), "at the junction corner; arms along -x and +x")
def _(m, q):
    m.lathe([(.035, -.05), (.035, 2.9), (0, 2.91)], 10 if q else 4, "galv", "#dfe2e2")
    for s, y in ((1, 2.70), (-1, 2.45)):
        m.box((s * .54, y, 0), (1.0, .25, .012), "galv", "#cfd2d2")
        for a in (0, 180):
            with m.at(s * .54, y, 0, ay=a): m.picture("guide", 0, 0, .99, .245, -.0075)
def poolrim(m, q, r, h, wat=.12):
    s = 28 if q else 9; m.lathe([(r, -.05), (r, h - .10), (r + .06, h - .08), (r + .06, h), (r - .24, h), (r - .24, h - .07), (r - .16, h - .10), (r - .16, .02)], s, "granite", "#d8d3c6", crease=30); m.lathe([(0, .02), (r - .16, .02)], s, "granite", "#8d8b80"); m.lathe([(0, h - wat), (r - .16, h - wat)], s, "flat", "#ffffff", mat="glass")
@model("fountain", "Fountain basin, stone, 3.2 m across, with a bowl on a baluster, 1.6 m", "amenity=fountain (area kind=fountain)", cyl(1.66, .55), "centre of the mapped area; scale to its size; replace the water by the game's own")
def _(m, q):
    poolrim(m, q, 1.6, .50); s = 16 if q else 6; m.lathe([(.34, 0), (.34, .20), (.20, .28), (.12, .50), (.17, .70), (.13, .95), (.20, 1.12), (.55, 1.28), (.72, 1.42), (.72, 1.46), (.64, 1.45), (.45, 1.36), (0, 1.33)], s, "granite", "#d8d3c6", crease=40); m.lathe([(0, 1.42), (.62, 1.42)], s, mat="glass"); m.lathe([(.06, 1.33), (.05, 1.55), (.09, 1.60), (0, 1.66)], 8 if q else 4, "granite", "#d8d3c6")

G = "#6e7f3c"; RP = "#b03a2a"
@model("play-swing", "Double swing, wood frame, 2.3 m high, 3.6 m wide", "leisure=playground (one per playground)", box(3.7, 2.3, 1.6), "in sand or bark, 2 m free in front and behind")
def _(m, q):
    n = 8 if q else 4; w = "#a07f55"; m.tube([(-1.75, 2.25, 0), (1.75, 2.25, 0)], .06, n, "wood", w)
    for x in (-1.7, 1.7):
        for z in (-.8, .8): m.tube([(x * 1.03, -.05, z), (x, 2.25, 0)], .055, n, "wood", w)
    for x in (-.75, .75):
        for d in (-.22, .22): m.tube([(x + d, 2.2, 0), (x + d, .48, 0)], .006, 4 if q else 3, "galv", "#c8c8c8")
        m.box((x, .46, 0), (.46, .035, .18), "rubber", "#2a2a2a", .01 if q else 0)
@model("play-slide", "Slide with ladder and platform, 2.2 m high, 3.6 m long", "leisure=playground (one per playground)", box(.7, 2.2, 3.6), "slide end (-z) towards open ground")
def _(m, q):
    n = 8 if q else 4; p = [(0, 1.42, .55), (0, 1.40, .30), (0, .42, -1.35), (0, .30, -1.65), (0, .28, -1.95)]
    for a, b in zip(p[:-1], p[1:]):
        a, b = np.array(a), np.array(b); d = b - a; nn = np.array([0, -d[2], d[1]]) / np.linalg.norm(d); W = np.array([.23, 0, 0]); quad(m, "kit", [a - W, a + W, b + W, b - W], nn, m.uv("steel", [0, .46, .46, 0], [0, 0, np.linalg.norm(d)] + [np.linalg.norm(d)]), "#ffffff"); quad(m, "kit", [a - W - nn * .02, a + W - nn * .02, b + W - nn * .02, b - W - nn * .02], -nn, m.uv("steel", [0, .46, .46, 0], [0, 0, 1, 1]), "#cccccc")
    for x in (-.25, .25): m.tube([(x, y + .10, z) for _x, y, z in p], .03, n, "paint", RP); [m.tube([(x, -.03, z), (x, h, z)], .035, n, "paint", G) for z, h in ((.55, 2.15), (1.05, 2.15), (-1.7, .3))]; m.tube([(x, 2.12, .5), (x, 2.12, 1.1)], .025, n, "paint", RP); m.tube([(x, -.03, 1.75), (x, 1.42, 1.08)], .028, n, "paint", G)
    m.box((0, 1.40, .80), (.52, .04, .54), "wood", "#a07f55")
    for i in range(6): t = (i + .7) / 6.4; m.tube([(-.25, 1.42 * t, 1.75 - .67 * t), (.25, 1.42 * t, 1.75 - .67 * t)], .016, 6 if q else 3, "galv", "#dddddd")
@model("play-sandbox", "Sandbox edge of round timber, 3 x 3 m", "leisure=playground, natural=sand", none, "around mapped sand areas or free; the sand inside is a ground texture of the game")
def _(m, q):
    for a in range(4):
        with m.at(ay=a * 90): m.tube([(-1.55, .16, -1.5), (1.55, .16, -1.5)], .09, 8 if q else 4, "wood", "#9a7d56"); m.box((-1.33, .28, -1.33), (.5, .04, .5), "wood", "#a3855c", .008 if q else 0)
@model("play-table-tennis", "Outdoor table-tennis table, concrete, 2.74 x 1.52 m", "leisure=pitch + sport=table_tennis", box(1.52, .8, 2.74), "long side along z; 2 m free all round")
def _(m, q): m.box((0, .73, 0), (1.52, .07, 2.74), "concrete", "#5f7d6c", .012 if q else 0); m.box((0, .84, 0), (1.62, .15, .012), "galv", "#d5d5d5"); [m.box((0, .35, z), (.9, .70, .14), "concrete", "#b9b7af", .015 if q else 0, skip="+y") for z in (-.8, .8)]; q and [m.box((0, .7655, 0), (.02, .002, 2.7), "flat", "#e5e5e0"), m.box((.74, .7655, 0), (.02, .002, 2.7), "flat", "#e5e5e0"), m.box((-.74, .7655, 0), (.02, .002, 2.7), "flat", "#e5e5e0")]
@model("picnic-table", "Picnic table with two benches, wood, 1.8 m", "leisure=picnic_table", box(1.8, .76, 1.5), "on grass or gravel beside a path")
def _(m, q):
    w = "#8f7450"
    for z in (-.31, -.155, 0, .155, .31) if q else (0,): m.box((0, .74, z), (1.8, .04, .145 if q else .76), "wood", tint(m, w, .1), .006 if q else 0)
    for s in (-1, 1):
        for z in (.58, .71) if q else (.645,): m.box((0, .44, s * z), (1.8, .04, .12 if q else .26), "wood", tint(m, w, .1), .006 if q else 0)
        x = s * .62; m.box((x, .41, 0), (.045, .09, 1.45), "wood", w, grain=2); m.box((x, .68, 0), (.045, .09, .72), "wood", w, grain=2); [m.tube([(x * .94, 0, t * .58), (x * .94, .70, t * .22)], .035, 4, "wood", w) for t in (-1, 1)]
@model("grit-bin", "Grit bin for winter service, green with sloping lid, 1.2 m", "amenity=grit_bin", box(1.2, .75, .7), "against a wall or hedge near steps, bridges and hills")
def _(m, q):
    m.box((0, .28, 0), (1.10, .56, .62), "plastic", "#4a6b4e", .03 if q else 0)
    with m.at(0, .64, 0, ax=-12): m.box((0, 0, 0), (1.2, .10, .72), "plastic", "#53755a", .03 if q else 0)

F_PL = "shopping streets and squares, in rows of 2-3 with 2 m gaps, or beside shop doors; not closer than 1.8 m to a wall opposite"
@model("planter-round", "Round concrete flower tub with summer flowers, 0.9 m across", "rule-based: shopping streets and squares", cyl(.46, .55), F_PL)
def _(m, q): m.lathe([(.36, 0), (.45, .42), (.47, .44), (.47, .52), (.40, .52), (.40, .44)], 18 if q else 8, "concrete", "#c2c0b8", crease=35); m.lathe([(0, .46), (.41, .46)], 10, "rubber", "#3a2c20"); m.cross("flowers", .86, .50, 4 if q else 2, .42)
@model("planter-box", "Rectangular planter of wood and steel with grasses and flowers, 1.4 x 0.5 m", "rule-based: shopping streets, outdoor seating", box(1.4, .6, .5), F_PL)
def _(m, q):
    for i in range(4 if q else 1): h = .125 if q else .5; m.box((0, .07 + h * (i + .5), 0), (1.36, h - .006, .48), "wood", tint(m, "#7a6247", .1), .006 if q else 0)
    for x in (-.68, .68):
        for z in (-.24, .24): m.box((x, .30, z), (.05, .60, .05), "paint", "#3b4245")
    m.box((0, .56, 0), (1.3, .02, .44), "rubber", "#3a2c20")
    for i, x in enumerate((-.42, 0, .42)):
        with m.at(x, .0, 0, ay=i * 37): m.cross("flowers" if i != 1 else "grass", .55, .42, 3 if q else 1, .54)
@model("pavement-board", "Folding pavement sign with neutral café text, 0.62 x 1.05 m", "rule-based: in front of shop=*, amenity=cafe/restaurant", box(.62, 1.05, .55), "0.8 m in front of the shop front beside the door, faces along the street (-z / +z)")
def _(m, q):
    for a in (0, 180):
        with m.at(0, 0, 0, ay=a), m.at(0, 0, -.25, ax=13): m.box((0, .53, 0), (.62, 1.04, .025), "wood", "#6b4c30", .006 if q else 0); m.picture("aboard", 0, .56, .55, .85, -.0135)
model("weeds", "Weed tuft with yellow flowers, 0.35 m wide", "wear: joints at walls, posts and kerbs", none, "along walls, fence feet, kerb backs and around posts, 1 per 3-6 m, random turn, scale 0.5-1.2", far=False)(lambda m, q: m.cross("weed", .36, .20, 2))
model("grass-tuft", "Grass tuft, 0.4 m wide", "wear: edges of paving", none, "as weeds; denser along fences", far=False)(lambda m, q: m.cross("grass", .42, .22, 2))

for _id, _c, _w, _d, _what, _t, _p in (
    ("decal-manhole", "manhole", .64, .64, "Manhole cover, round, 625 mm with frame", "man_made=manhole; rule: carriageway middle, one per 40-50 m", "lane middle; turn at random"),
    ("decal-drain", "drain", .50, .50, "Gully grate 500 x 500 mm", "rule: gutter on both sides, one per 25-30 m", "against the kerb face, slots across the road"),
    ("decal-hydrant", "hydrant", .42, .26, "Underground hydrant cover, oval", "emergency=fire_hydrant + type=underground", "at the mapped point"),
    ("decal-valve", "valve", .18, .18, "Small gas or water valve cap", "rule: one per house connection", "pavement, 1-2 m from the kerb"),
    ("decal-stain", "stain", .9, .9, "Oil and dirt stain", "wear: parking lanes, stops", "parking bays and bus stops; scale 0.5-1.5"),
    ("decal-crack-long", "crack1", 3.0, 1.5, "Long crack in asphalt", "wear: asphalt", "along the road, 1 per 20 m"),
    ("decal-crack-cross", "crack2", 1.5, 3.0, "Crack across the asphalt", "wear: asphalt", "across the lane, 1 per 25 m"),
    ("decal-patch", "patch", 2.4, 1.2, "Asphalt repair patch with sealed seam", "wear: asphalt", "near covers and house connections, 1 per 25 m; scale 0.6-1.6"),
    ("decal-leaves", "leaves", 1.6, 1.6, "Fallen leaves", "wear: near street trees", "gutter and pavement under trees, 2-3 per tree in autumn"),
    ("decal-litter", "litter", 1.2, 1.2, "Paper scraps and cigarette ends", "wear: stops, bins, shops", "within 2 m of bins, benches and stops"),
    ("decal-gum", "gum", 1.5, 1.5, "Chewing-gum spots", "wear: paving in shopping streets and stops", "shopping street paving, 1 per 10 m"),
    ("decal-moss", "moss", 1.6, .4, "Moss strip", "wear: shaded wall feet and joints", "foot of north walls, long side along the wall"),
    ("decal-puddle", "puddle", 1.4, 1.4, "Damp spot", "wear: gutters after rain", "gutter, low points")):
    model(_id, _what, _t, none, _p + "; lay it on the ground (polygon offset), keep to the slope", far=False)((lambda c, w, d: lambda m, q: m.ground(c, w, d))(_c, _w, _d))
