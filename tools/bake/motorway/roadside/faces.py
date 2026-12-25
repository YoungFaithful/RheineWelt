"""Motorway roadside: the faces of the signs, drawn here (shapes and colours of the German road signs, lettering D-DIN), and their atlas."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONTS = Path(__file__).resolve().parents[3] / "signs" / "fonts"
BLUE, WHITE, BROWN, YELLOW, BLACK = (0, 71, 133), (246, 246, 243), (112, 58, 26), (250, 200, 20), (18, 18, 20)
SS = 3  # drawn so much larger, then reduced
_fonts = {}


def font(px, narrow=False):
    k = (max(4, int(round(px))), narrow)
    if k not in _fonts:
        _fonts[k] = ImageFont.truetype(str(FONTS / ("D-DINCondensed-Bold.ttf" if narrow else "D-DIN-Bold.ttf")), k[0])
    return _fonts[k]


class Pad:
    """A board: metres in, picture out. `k` = pixels per metre."""

    def __init__(self, w, h, k, ground, edge=WHITE, rim=0.05, corner=0.12):
        self.w, self.h, self.k = w, h, k
        self.im = Image.new("RGBA", (round(w * k) * SS, round(h * k) * SS), (*ground, 0))
        self.d = ImageDraw.Draw(self.im)
        self.u = k * SS
        W, H = self.im.size
        self.d.rounded_rectangle((0, 0, W - 1, H - 1), corner * self.u, fill=(*edge, 255))
        if rim:
            a = 0.02 * self.u
            self.d.rounded_rectangle((0, 0, W - 1, H - 1), corner * self.u, fill=(*ground, 255))
            self.d.rounded_rectangle((a, a, W - 1 - a, H - 1 - a), (corner - 0.02) * self.u, outline=(*edge, 255), width=round(rim * self.u))

    def text(self, x, y, s, cap, fill=WHITE, anchor="ls", most=None):
        """`cap` = height of the capitals; `y` = the line they stand on."""
        f = font(cap / 0.71 * self.u)
        if most and f.getlength(s) > most * self.u:
            f = font(cap / 0.71 * self.u, True)
            if f.getlength(s) > most * self.u:
                f = font(cap / 0.71 * self.u * most * self.u / f.getlength(s), True)
        self.d.text((x * self.u, y * self.u), s, font=f, fill=(*fill, 255), anchor=anchor)
        return f.getlength(s) / self.u

    def poly(self, pts, fill=WHITE):
        self.d.polygon([(x * self.u, y * self.u) for x, y in pts], fill=(*fill, 255))

    def line(self, pts, w, fill=WHITE):
        q = [(x * self.u, y * self.u) for x, y in pts]
        self.d.line(q, fill=(*fill, 255), width=max(1, round(w * self.u)), joint="curve")

    def disc(self, x, y, r, fill=WHITE):
        self.d.ellipse([(x - r) * self.u, (y - r) * self.u, (x + r) * self.u, (y + r) * self.u], fill=(*fill, 255))

    def arrow(self, a, b, w, head=2.6):
        """Shaft from a to b with a head that ends in b."""
        a, b = np.array(a, float), np.array(b, float)
        d = (b - a) / np.hypot(*(b - a))
        n = np.array([-d[1], d[0]])
        c = b - d * w * head * 0.8
        self.poly([a + n * w / 2, c + n * w / 2, c - n * w / 2, a - n * w / 2])
        self.poly([b, c + n * w * head / 2, c - n * w * head / 2])

    def done(self):
        return self.im.resize((self.im.width // SS, self.im.height // SS), Image.LANCZOS)


def long(s, cap):
    return font(cap / 0.71 * 100).getlength(s) / 100


def shield_width(ref, cap):
    return long(ref.split()[-1], cap) + cap * (1.5 if ref[0] == "A" else 0.9)


def shield(p, x, y, ref, cap):
    """Number of a motorway (blue, white edge, six corners) or of a federal road (yellow), its letters standing on y. → width"""
    n = ref.split()[-1]
    w, a, b = shield_width(ref, cap), y - cap * 1.42, y + cap * 0.42
    if ref[0] == "A":
        c, m = cap * 0.5, (a + b) / 2
        six = lambda e: [(x + c + e * 0.4, a + e), (x + w - c - e * 0.4, a + e), (x + w - e * 1.2, m), (x + w - c - e * 0.4, b - e), (x + c + e * 0.4, b - e), (x + e * 1.2, m)]
        p.poly(six(0), WHITE)
        p.poly(six(cap * 0.13), BLUE)
        p.text(x + w / 2, y, n, cap, WHITE, "ms")
    else:
        p.d.rounded_rectangle([v * p.u for v in (x, a, x + w, b)], cap * 0.2 * p.u, fill=(*BLACK, 255))
        e = cap * 0.1
        p.d.rounded_rectangle([v * p.u for v in (x + e, a + e, x + w - e, b - e)], cap * 0.14 * p.u, fill=(*YELLOW, 255))
        p.text(x + w / 2, y, n, cap, BLACK, "ms")
    return w


def symbol(p, x, y, cap, kind):
    """The small picture before a junction's number: crossing, fork or exit."""
    w, t = cap * 1.5, cap * 0.3
    m = x + w / 2
    p.line([(m, y + cap * 0.1), (m, y - cap * 1.1)], t)
    if kind == "cross":
        p.line([(x, y - cap * 0.5), (x + w, y - cap * 0.5)], t)
    elif kind == "fork":
        p.line([(m, y - cap * 0.1), (x + w, y - cap * 1.0)], t)
    else:
        p.line([(m, y - cap * 0.2), (x + w * 0.95, y - cap * 0.75)], t * 0.8)
    return w


def number(p, x, y, n, cap):
    """The junction's number in its frame."""
    w = long(n, cap) + cap * 1.0
    p.d.rounded_rectangle([v * p.u for v in (x, y - cap * 1.4, x + w, y + cap * 0.4)], cap * 0.55 * p.u, outline=(*WHITE, 255), width=round(cap * 0.13 * p.u))
    p.text(x + w / 2, y, n, cap, WHITE, "ms")
    return w


def sort_of(name):
    return "cross" if (name or "").startswith("Kreuz") or "Kreuz" in (name or "").split()[-1:] else "fork" if (name or "").startswith("Dreieck") else "exit"


CAP = 0.32
K = 60  # pixels per metre of the large boards


def announce(name, num, metres):
    """1000 m before (sign 448)."""
    words = split_name(name)
    w = min(6.2, max(2.9, max(long(t, CAP) for t in words) + 0.7))
    h = 0.95 + 0.58 * len(words) + 0.62
    p = Pad(w, h, K, BLUE)
    kind = sort_of(name)
    ws = CAP * 1.5 + (0.2 + long(num, CAP) + CAP if num else 0)
    x = w / 2 - ws / 2
    x += symbol(p, x, 0.66, CAP, kind) + 0.2
    if num:
        number(p, x, 0.66, num, CAP)
    y = 0.66
    for t in words:
        y += 0.58
        p.text(w / 2, y, t, CAP, WHITE, "ms", w - 0.4)
    p.text(w / 2, y + 0.6, f"{metres} m", CAP, WHITE, "ms")
    return p


def split_name(name):
    if len(name) <= 14:
        return [name]
    first, _, rest = name.partition(" ")
    if first in ("Kreuz", "Dreieck") and rest:
        return [first, rest] if len(rest) > 3 else [name]
    for sep in ("-", " "):
        cut = [i for i, c in enumerate(name) if c == sep and 3 <= i <= len(name) - 4]
        if cut:
            i = min(cut, key=lambda i: abs(i - len(name) / 2))
            return [name[:i + 1].strip(), name[i + 1:].strip()]
    return [name]


def rows_of(refs, places):
    """Lines of a direction: the numbers first, then up to three places."""
    return ([("refs", refs[:2])] if refs else []) + [("text", t) for t in places[:3]]


def rows_width(rows, cap):
    return max([sum(shield_width(r, cap) + 0.15 for r in v) if k == "refs" else long(v, cap) for k, v in rows] or [0.5])


def put_rows(p, x, y, rows, cap, most, right=False):
    for k, v in rows:
        if k == "refs":
            q = x if not right else x + most - rows_width([(k, v)], cap) + 0.15
            for r in v:
                q += shield(p, q, y, r, cap) + 0.15
        else:
            p.text(x + (most if right else 0), y, v, cap, WHITE, "rs" if right else "ls", most)
        y += cap * 1.75


def ahead(out, on, metres):
    """500 m before (sign 449): the way on and the exit, and what each leads to."""
    a, b = rows_width(on, CAP), rows_width(out, CAP)
    a, b = min(a, 3.2), min(b, 3.4)
    w = 0.35 + a + 1.55 + b + 0.35
    lines = max(len(out), 1)
    h = max(2.6, 0.95 + lines * 0.56 + (len(on) * 0.56 if on else 0))
    p = Pad(w, h, K, BLUE)
    x = 0.35 + a + 0.35
    p.arrow((x, h - 0.3), (x, 0.3), 0.24)
    p.line([(x, h - 0.75), (x + 0.32, h - 1.1)], 0.18)
    p.arrow((x + 0.27, h - 1.05), (x + 0.95, h - 1.75), 0.18)
    put_rows(p, 0.35, 0.72, on, CAP, a, True)
    put_rows(p, w - 0.35 - b, h - 0.45 - (lines - 1) * 0.56 - 0.45, out, CAP, b)
    p.text(w - 0.35, h - 0.28, f"{metres} m", CAP * 0.8, WHITE, "rs")
    return p


def exit_board(rows):
    """Where the exit lane begins: the places and the arrow (sign 332)."""
    b = min(3.8, rows_width(rows, CAP))
    w, h = b + 1.75, max(1.5, 0.45 + len(rows) * 0.56)
    p = Pad(w, h, K, BLUE)
    put_rows(p, 0.3, 0.3 + CAP + max(0, h - 0.45 - len(rows) * 0.56) / 2, rows, CAP, b)
    p.arrow((w - 1.15, h - 0.35), (w - 0.3, 0.35), 0.24)
    return p


def nose(ausfahrt):
    """In the gore (sign 333)."""
    if ausfahrt:
        p = Pad(2.5, 0.75, K, BLUE)
        p.text(0.2, 0.51, "Ausfahrt", 0.28)
        p.arrow((1.78, 0.58), (2.3, 0.16), 0.13)
    else:
        p = Pad(1.1, 1.1, K, BLUE)
        p.arrow((0.25, 0.85), (0.86, 0.24), 0.2)
    return p


def overhead(rows, lanes, lane, to_right, junction=None):
    """One board of a gantry, as wide as its lanes; `junction` = (name, number, metres) on those before a junction."""
    refs = [r for k, v in rows if k == "refs" for r in v][:2]
    places = [v for k, v in rows if k == "text"][:2 if junction else 3]
    cap = 0.34
    name, num, metres = junction or (None, None, None)
    most = max([long(t, cap) for t in places] + [long(name or "", cap) + 1.6])
    w = max(min(lanes * lane - 0.3, 11.0), min(5.2, most + 0.7), 3.2)
    h = 0.4 + (0.62 if name else 0) + (0.62 * max(1, len(places)) if refs or places else 0) + (0.35 if metres else 0.55)
    p = Pad(w, h, K, BLUE)
    y = 0.2
    if name:
        y += 0.5
        x = 0.3 + symbol(p, 0.3, y, cap * 0.85, sort_of(name)) + 0.15
        if num:
            x += number(p, x, y, num, cap * 0.85) + 0.2
        p.text(x, y, name, cap * 0.9, WHITE, "ls", w - x - 0.3)
        y += 0.12
    x = 0.3
    y += 0.5
    for r in refs:
        x += shield(p, x, y, r, cap) + 0.15
    room = 1.0 if to_right else 0
    for i, t in enumerate(places):
        if i:
            y += 0.6
        p.text(x + (0.1 if refs else 0), y, t, cap, WHITE, "ls", w - x - 0.4 - room)
    if metres:
        p.text(w - 0.3, h - 0.2, f"{metres} m", cap * 0.9, WHITE, "rs")
    elif to_right:
        p.arrow((w - 1.05, h - 0.25), (w - 0.3, h - 1.0), 0.2)
    else:
        for i in range(max(1, lanes)):
            c = w / 2 + (i - (lanes - 1) / 2) * min(lane, w / lanes)
            p.arrow((c, h - 0.5), (c, h - 0.08), 0.13)
    return p


RED, GREY, ORANGE = (190, 22, 30), (150, 152, 154), (235, 105, 15)


def disc(size=1.0, k=90):
    """A round sign: nothing but a white disc on clear ground."""
    p = Pad(size, size, k, WHITE, rim=0, corner=0)
    p.im.paste((*WHITE, 0), (0, 0, *p.im.size))
    p.disc(size / 2, size / 2, size / 2 - 0.004)
    return p


def ring(size=1.0, k=90):
    p = disc(size, k)
    p.disc(size / 2, size / 2, size * 0.485, RED)
    p.disc(size / 2, size / 2, size * 0.375)
    return p


def limit(v):
    """Sign 274."""
    p = ring()
    p.text(0.5, 0.5, str(v), 0.36 if v < 100 else 0.31, BLACK, "mm", 0.66)
    return p


def bars(p, size=1.0):
    """The slanting grey bars of all signs that end something."""
    q = p.im.copy()
    for d in (-0.14, -0.07, 0, 0.07, 0.14):
        p.line([((0.12 + d) * size, (0.9 + d * 0.4) * size), ((0.88 + d) * size, (0.1 + d * 0.4) * size)], 0.032 * size, (70, 72, 75))
    r = p.im.size[0]
    from PIL import ImageChops
    inside = Image.new("L", p.im.size, 0)
    ImageDraw.Draw(inside).ellipse((r * 0.03, r * 0.03, r * 0.97, r * 0.97), fill=255)
    p.im.paste(q, (0, 0), ImageChops.invert(inside))
    return p


def limit_end():
    """Sign 282: the end of all limits."""
    return bars(disc())


def _truck(p, x, y, u, fill):
    """A lorry from behind the side: box, cab, wheels; u = its length."""
    R = lambda a, b, c, d: p.poly([(x + a * u, y + b * u), (x + c * u, y + b * u), (x + c * u, y + d * u), (x + a * u, y + d * u)], fill)
    R(0, -0.52, 0.66, -0.1)
    p.poly([(x + 0.7 * u, y - 0.1 * u), (x + 0.7 * u, y - 0.42 * u), (x + 0.88 * u, y - 0.42 * u), (x + u, y - 0.24 * u), (x + u, y - 0.1 * u)], fill)
    for w in (0.16, 0.84):
        p.disc(x + w * u, y - 0.07 * u, 0.085 * u, fill)


def _pair(p, left):
    _truck(p, 0.18, 0.62, 0.32, left)
    p.poly([(0.55, 0.62), (0.55, 0.5), (0.6, 0.5), (0.64, 0.42), (0.76, 0.42), (0.8, 0.5), (0.83, 0.5), (0.83, 0.62)], BLACK if left != GREY else GREY)


def no_lorry():
    """Sign 277."""
    p = ring()
    _pair(p, RED)
    return p


def no_lorry_end():
    """Sign 281."""
    p = disc()
    _pair(p, GREY)
    return bars(p)


def no_entry():
    """Sign 267."""
    p = disc()
    p.disc(0.5, 0.5, 0.485, RED)
    p.poly([(0.14, 0.41), (0.86, 0.41), (0.86, 0.59), (0.14, 0.59)])
    return p


def motorway(ends):
    """Signs 330.1 and 330.2: two carriageways under a bridge."""
    p = Pad(1.05, 1.05, 80, BLUE, rim=0.03, corner=0.06)
    for m in (-1, 1):
        p.poly([(0.525 + m * 0.03, 0.2), (0.525 + m * 0.1, 0.2), (0.525 + m * 0.36, 0.92), (0.525 + m * 0.06, 0.92)])
    p.poly([(0.13, 0.36), (0.92, 0.36), (0.92, 0.47), (0.13, 0.47)], BLUE)
    p.poly([(0.13, 0.385), (0.92, 0.385), (0.92, 0.445), (0.13, 0.445)])
    if ends:
        p.line([(0.12, 0.95), (0.93, 0.1)], 0.075, RED)
    return p


def roadworks():
    """Sign 123: a man with a shovel and his heap, our own drawing."""
    p = Pad(1.15, 1.02, 90, WHITE, rim=0, corner=0)
    p.im.paste((*WHITE, 0), (0, 0, *p.im.size))
    for a, fill in ((0.0, WHITE), (0.015, RED), (0.125, WHITE)):
        p.poly([(0.575, 0.0 + a * 1.9), (1.15 - a * 1.7, 1.02 - a), (0.0 + a * 1.7, 1.02 - a)], fill)
    p.disc(0.56, 0.42, 0.048, BLACK)
    p.line([(0.53, 0.49), (0.47, 0.66), (0.54, 0.75), (0.5, 0.86)], 0.07, BLACK)
    p.line([(0.47, 0.66), (0.4, 0.86)], 0.06, BLACK)
    p.line([(0.53, 0.52), (0.62, 0.62), (0.68, 0.6)], 0.045, BLACK)
    p.line([(0.5, 0.58), (0.78, 0.76)], 0.025, BLACK)
    p.poly([(0.68, 0.87), (0.8, 0.72), (0.93, 0.87)], BLACK)
    return p


def works_beacon():
    """Sign 605: slanting stripes that fall towards the traffic, on the left of what is closed."""
    p = Pad(0.28, 1.0, 100, WHITE, edge=WHITE, rim=0, corner=0.02)
    for i in range(-1, 6):
        y = i * 0.25
        p.poly([(0, y), (0.28, y + 0.16), (0.28, y + 0.285), (0, y + 0.125)], RED)
    return p


def lane_ends(n, side):
    """Sign 531: as many arrows as lanes, the one that ends bends into its neighbour."""
    w, h = 0.55 + n * 0.55, 2.0
    p = Pad(w, h, K, BLUE)
    x = [0.55 + i * 0.55 for i in range(n)]
    out = n - 1 if side == "right" else 0
    to = out - 1 if side == "right" else 1
    for i in range(n):
        if i != out:
            p.arrow((x[i], h - 0.25), (x[i], 0.3), 0.15)
    p.line([(x[out], h - 0.25), (x[out], h - 0.75), (x[to] + (0.1 if side == "right" else -0.1), h - 1.2)], 0.15)
    return p


def phone():
    p = Pad(0.42, 0.62, 100, ORANGE, edge=ORANGE, rim=0, corner=0.04)
    p.text(0.21, 0.24, "SOS", 0.12, WHITE, "ms")
    p.line([(0.13, 0.5), (0.13, 0.36), (0.29, 0.36), (0.29, 0.5)], 0.05)
    return p


def distances(ref, rows):
    """Sign 453."""
    b = min(4.2, max(long(t, CAP) for t, _ in rows))
    w, h = b + 0.35 + 0.5 + long("888", CAP) + 0.35, 0.95 + 0.56 * len(rows) + 0.15
    p = Pad(w, h, K, BLUE)
    shield(p, w / 2 - shield_width(ref, CAP) / 2, 0.68, ref, CAP)
    y = 0.72
    for t, v in rows:
        y += 0.56
        p.text(0.35, y, t, CAP, WHITE, "ls", b)
        p.text(w - 0.35, y, str(v), CAP, WHITE, "rs")
    return p


def station(ref, km):
    p = Pad(0.95, 0.72, 90, BLUE, rim=0.025, corner=0.05)
    p.text(0.475, 0.31, ref, 0.17, WHITE, "ms")
    p.text(0.475, 0.62, f"{km:.1f}".replace(".", ","), 0.225, WHITE, "ms", 0.85)
    return p


def beacon(n):
    """300, 200, 100 m before the exit: as many stripes, coming down towards the road (sign 450)."""
    w, h = 0.6, 1.6
    p = Pad(w, h, K, BLUE, rim=0.03, corner=0.04)
    for i in range(n):
        y = 1.18 - i * 0.42
        p.poly([(0.05, y + 0.36), (0.05, y + 0.18), (w - 0.05, y - 0.16), (w - 0.05, y + 0.02)])
    return p


def tourist(name, shape):
    """Brown board (sign 386.3): a drawing of our own and the name."""
    words = name if isinstance(name, list) else split_name(name)
    w, h = 3.6, 1.75 + 0.42 * len(words) + 0.15
    p = Pad(w, h, K, BROWN)
    from drawings import SHAPES
    SHAPES[shape](p, w / 2, 1.62)
    y = 1.68
    for t in words:
        y += 0.42
        p.text(w / 2, y, t, 0.27, WHITE, "ms", w - 0.35)
    return p


class Atlas:
    """All faces of a stretch on as few pictures as they need."""

    def __init__(self, size=2048):
        self.size, self.faces, self.order = size, {}, []

    def add(self, key, make):
        if key not in self.faces:
            p = make()
            self.faces[key] = (p.done(), p.w, p.h)
            self.order.append(key)
        return key

    def pack(self, folder, name):
        """→ {key: (page, w, h, [u0, v0, u1, v1])}, file names"""
        S, gap, spots, pages = self.size, 6, {}, [[]]
        x = y = row = 0
        for k in sorted(self.order, key=lambda k: -self.faces[k][0].height):
            w, h = (v + 2 * gap for v in self.faces[k][0].size)
            if x + w > S:
                x, y, row = 0, y + row, 0
            if y + h > S:
                pages.append([])
                x = y = row = 0
            spots[k] = (len(pages) - 1, x + gap, y + gap)
            pages[-1].append(k)
            x, row = x + w, max(row, h)
        out, files = {}, []
        for n, keys in enumerate(pages):
            if not keys:
                continue
            low = max(spots[k][2] + self.faces[k][0].height + gap for k in keys)
            H = next(v for v in (128, 256, 512, 1024, 2048) if v >= low)
            im = Image.new("RGBA", (S, H), (*BLUE, 0))
            for k in keys:
                f, (_, x, y) = self.faces[k][0], spots[k]
                im.paste(f, (x, y))
                out[k] = (n, self.faces[k][1], self.faces[k][2], [round(v, 5) for v in (x / S, y / H, (x + f.width) / S, (y + f.height) / H)])
            files.append(f"signs-{name}-{n}.webp")
            im.save(folder / files[-1], quality=88, method=6, exact=True)
        return out, files
