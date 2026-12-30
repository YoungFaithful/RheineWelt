"""The timetable case on the post of a bus or tram stop: `blender -b -noaudio --python tools/assets/props/stop_case.py` writes
public/models/props/stop-case.glb. A shallow box of painted sheet steel, held to the post by two steel bands with a bolt on each side; before it
a door with a rounded, stepped frame, its seam all round, two hinges at the left and a lock at the right, a folded drip edge on top.
The sheet itself lies in the door's recess and is drawn by src/world/stops/look.ts, which has the same places; the pane before it is here.
After photographs of the cases in Düsseldorf (regions/de-0211-duesseldorf/docs/stops-2005.md): the back of 2011, the front of today's.
Looks: `flag` on the slim post, orange; `box` on the thick post, dark. Mesh names `<look>.<level>.<stuff>`: opaque and glass of the parked cars."""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from shapes import Part, box, export, lin, loft, mix, rough, turned_on  # noqa: E402

GRIME, PLAIN = 4, 0  # the dirt of the parked cars runs in streaks: right for the bands, on flat sheet it looks like corrugated iron
W, H, Y = 0.352, 0.506, 1.50  # outside of the door, its middle
OPEN_W, OPEN_H = 0.288, 0.438  # what is seen of the sheet, 0.29 by 0.44
STEEL, DARK, RUST, RUBBER = lin('#a3a8a8'), lin('#17181a'), lin('#6a4226'), lin('#1c1b1a')
# before the middle of the post: back of the box, its front, the door's back and front, and the sheet (CASE_SHEET in look.ts)
BACK, BODY, DOOR, FRONT, SHEET = 0.008, 0.052, 0.0545, 0.078, 0.062
LOOKS = {'flag': (0.032, (0.62, 0.17, 0.015)), 'box': (0.057, (0.1, 0.105, 0.11))}


def ring(w, h, r, z, n):
    """A rounded rectangle round (0, Y), n steps to each corner."""
    out = []
    for cx, cy, start in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for k in range(n + 1):
            a = math.radians(start + 90 * k / n)
            out.append((cx * (w / 2 - r) + r * math.cos(a), Y + cy * (h / 2 - r) + r * math.sin(a), z))
    return out


def painted(colour):
    def at(p, n):
        c = 0.93 + 0.08 * rough(p, 9) + 0.05 * rough(p, 40, 3)
        up = max(0, n[1])  # the sun has taken colour from what looks up
        base = mix([v * c for v in colour], [min(1, v * 1.15 + 0.05) for v in colour], 0.5 * up)
        # chipped at the lower corners and round the lock, where keys and hands are
        spot = max(0, 1 - math.hypot(p[0] + 0.15, p[1] - Y) / 0.05) + max(0, (Y - H / 2 + 0.03 - p[1]) / 0.03) * max(0, (abs(p[0]) - 0.12) / 0.05)
        chip = 1 if spot * 0.8 + 0.5 * rough(p, 95, 5) > 0.72 else 0
        # a little dirt low down and in the step round the pane
        inner = max(0, 1 - max(0, abs(p[0]) - OPEN_W / 2, abs(p[1] - Y) - OPEN_H / 2) / 0.014)
        base = mix(base, DARK, 0.28 * inner + 0.16 * max(0, (Y - p[1]) / H + 0.1) * (0.6 + 0.4 * rough(p, 20, 7)))
        return (*mix(base, RUST, 0.8 * chip), 0.4 + 0.12 * rough(p, 14, 2) + 0.35 * chip)
    return at


def plate(part, w, h, z, look):
    """A flat rectangle round (0, Y) that faces the reader; `look` = colour, kind (for glass a quarter of the opacity), roughness, metal."""
    first = len(part.points)
    part.points += [(sx * w / 2, Y + sy * h / 2, z, 0, 0, -1, *look) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    part.tris += [[first, first + 2, first + 1], [first, first + 3, first + 2]]


def case(look, q):
    post, colour = LOOKS[look]
    z = lambda out: -(post + out)
    paint = painted(colour)
    o, g = Part(f'{look}.{("mid", "near")[q]}.opaque'), Part(f'{look}.{("mid", "near")[q]}.glass')
    n = (1, 4)[q]
    # the box, rounded where the sheet is folded
    rows = [(W - 0.018, H - 0.018, 0.012, BACK), (W - 0.010, H - 0.010, 0.013, BACK + 0.004), (W - 0.010, H - 0.010, 0.013, BODY)] if q else [(W - 0.012, H - 0.012, 0.01, BACK), (W - 0.012, H - 0.012, 0.01, BODY)]
    o.put(loft([ring(w, h, r, z(d), n) for w, h, r, d in rows], low=True, high=True), paint, PLAIN, angle=35)
    # what one sees in the seam between box and door
    if q:
        o.put(loft([ring(W - 0.020, H - 0.020, 0.011, z(d), n) for d in (BODY - 0.002, DOOR + 0.002)]), (*DARK, 0.9), 0)
    # the door: round outer edge, flat face, a step, then the slope down to the rubber round the pane
    rows = [(W - 0.004, H - 0.004, 0.014, DOOR), (W, H, 0.016, DOOR + 0.003), (W, H, 0.016, FRONT - 0.006), (W - 0.003, H - 0.003, 0.0145, FRONT - 0.002), (W - 0.010, H - 0.010, 0.011, FRONT),
            (OPEN_W + 0.026, OPEN_H + 0.026, 0.014, FRONT), (OPEN_W + 0.023, OPEN_H + 0.023, 0.0125, FRONT - 0.003), (OPEN_W + 0.011, OPEN_H + 0.011, 0.009, FRONT - 0.0045)] if q else [
            (W, H, 0.014, DOOR), (W, H, 0.014, FRONT), (OPEN_W + 0.012, OPEN_H + 0.012, 0.01, FRONT)]
    o.put(loft([ring(w, h, r, z(d), n) for w, h, r, d in rows] + [ring(OPEN_W + 0.006, OPEN_H + 0.006, 0.008, z(SHEET + 0.006), n), ring(OPEN_W + 0.006, OPEN_H + 0.006, 0.008, z(SHEET - 0.003), n)], low=True), paint, PLAIN, angle=35)
    plate(o, OPEN_W + 0.006, OPEN_H + 0.006, z(SHEET - 0.003), (*lin('#c9c8c0'), 0, 0.7, 0))  # the board behind the sheet
    if not q:
        return [o]
    o.put(loft([ring(OPEN_W + 0.0065, OPEN_H + 0.0065, 0.008, z(SHEET + 0.0085), n), ring(OPEN_W, OPEN_H, 0.006, z(SHEET + 0.008), n), ring(OPEN_W - 0.001, OPEN_H - 0.001, 0.006, z(SHEET - 0.001), n)], around=True), (*RUBBER, 0.75), 0, angle=50)
    # drip edge: a thin folded strip over box and door, its front bent down a little
    top = Y + H / 2
    o.put(loft([[(x, top + 0.002, z(BACK)), (x, top + 0.0035, z(BODY)), (x, top + 0.0015, z(FRONT + 0.006)), (x, top - 0.0065, z(FRONT + 0.009)), (x, top - 0.0065, z(FRONT + 0.0078)), (x, top, z(FRONT + 0.005)), (x, top + 0.0015, z(BODY)), (x, top, z(BACK))] for x in (-W / 2 - 0.0015, W / 2 + 0.0015)], low=True, high=True), paint, PLAIN, angle=25)
    # hinges at the left for whoever stands before it (+x): three knuckles each on a pin
    for y in (Y - 0.165, Y + 0.165):
        for k in (-1, 0, 1):
            o.put(turned_on([(0.0052, -0.0085), (0.0062, -0.0075), (0.0062, 0.0075), (0.0052, 0.0085)], 10, (W / 2 + 0.004, y + k * 0.018, z(DOOR - 0.001)), 'y'), paint if k else (*STEEL, 0.4), PLAIN, metal=0 if k else 0.6)
    # lock in the frame at the right: a turned rosette, and in it the triangle a key fits on
    x = -W / 2 + 0.0165
    o.put(turned_on([(0.0088, 0.001), (0.0088, -0.0015), (0.0072, -0.0028), (0.0056, -0.0028), (0.0052, -0.0008)], 18, (x, Y, z(FRONT)), 'z'), (*STEEL, 0.32), GRIME, metal=0.7)
    o.put(turned_on([(0.0034, 0), (0.003, -0.0026)], 3, (x, Y, z(FRONT)), 'z', math.pi / 2), (*[v * 0.6 for v in STEEL], 0.35), GRIME, metal=0.7)
    # two bands round the post, each with a plate on the box and a bolt through its ears at both sides
    r = post - 0.0005
    for y in (Y - 0.10, Y + 0.10):
        o.put(turned_on([(r, y - 0.0125), (r + 0.0028, y - 0.0118), (r + 0.0028, y + 0.0118), (r, y + 0.0125)], 20, (0, 0, 0), 'y'), (*STEEL, 0.34), GRIME, metal=0.7)
        o.put(box((0.12, 0.034, 0.005), (0, y, z(BACK - 0.0025)), 0.0015), (*STEEL, 0.38), GRIME, metal=0.7)
        for s in (-1, 1):
            u = s * (r + 0.013)
            o.put(box((0.026, 0.0236, 0.0032), (u, y, -0.005), 0.0008), (*STEEL, 0.34), GRIME, metal=0.7)
            o.put(box((0.026, 0.0236, 0.0032), (u, y, 0.0035), 0.0008), (*STEEL, 0.34), GRIME, metal=0.7)
            u = s * (r + 0.016)
            o.put(turned_on([(0.0068, 0.0052), (0.0068, 0.0102), (0.0055, 0.0112)], 6, (u, y, 0), 'z'), (*STEEL, 0.3), GRIME, metal=0.8)
            o.put(turned_on([(0.0036, 0.006), (0.0036, z(BACK))], 8, (u, y, 0), 'z'), (*STEEL, 0.35), GRIME, metal=0.8)
    # the pane, hardly there: it catches the sky
    plate(g, OPEN_W + 0.004, OPEN_H + 0.004, z(SHEET + 0.0065), (*lin('#b9cbc6'), 0.012, 0.05, 0))
    return [o, g]


if __name__ == '__main__':
    export(os.path.join(HERE, '../../../public/models/props/stop-case.glb'), [p for q in (1, 0) for look in LOOKS for p in case(look, q)])
