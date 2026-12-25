# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["pillow", "numpy", "scipy", "resvg-py", "fonttools[woff]"]
# ///
"""German road signs and printed panels, drawn as vector pictures (own drawings after the
StVO sign catalogue; official traffic signs are not protected by copyright, UrhG §5).
usage: uv run signs.py --out <street folder> [--cache <folder>]"""
import argparse, base64, io, pathlib
import numpy as np
import resvg_py
from fontTools.ttLib import TTFont
from PIL import Image
from scipy import ndimage as nd
from cells import SIGNS, PRINTS

ap = argparse.ArgumentParser(); ap.add_argument("--out", required=True); ap.add_argument("--cache", default="/tmp")
a = ap.parse_args(); OUT = pathlib.Path(a.out); HERE = pathlib.Path(__file__).parent
FONTS = []
for w in (500, 600):
    p = pathlib.Path(a.cache) / f"barlow{w}.ttf"; f = TTFont(HERE / "fonts" / f"barlow-semi-condensed-latin-{w}-normal.woff2"); f.flavor = None; f.save(p); FONTS.append(str(p))

RED, BLUE, YEL, BLK, WHT = "#b5131c", "#0b5394", "#f2c200", "#17171a", "#eeeeea"
def T(x, y, s, t, fill=BLK, anchor="middle", w=600, extra=""):
    return f'<text x="{x}" y="{y}" font-family="Barlow Semi Condensed {"SemiBold" if w == 600 else "Medium"}" font-weight="{w}" font-size="{s}" fill="{fill}" text-anchor="{anchor}" {extra}>{t}</text>'
def L(pts, w, c=WHT, extra=""): return f'<polyline points="{pts}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round" {extra}/>'
def P(d, c): return f'<path d="{d}" fill="{c}"/>'
def C(x, y, r, c, sw=0, s="none"): return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{c}" stroke="{s}" stroke-width="{sw}"/>'
def R(x, y, w, h, c, r=0, s="none", sw=0): return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{c}" stroke="{s}" stroke-width="{sw}"/>'
def G(t, *c): return f'<g transform="{t}">{"".join(c)}</g>'
def bicycle(c, w=34):
    return (C(130, 330, 96, "none", w * .8, c) + C(470, 330, 96, "none", w * .8, c) + L("130,330 220,180 400,180 290,330 130,330", w, c)
            + L("290,330 205,140", w, c) + L("160,135 245,135", w, c) + L("470,330 390,110 330,110", w, c))
def walker(c, k=1):
    return (C(100, 40, 34, c) + L("100,100 92,205", 58, c) + L("92,205 135,290 150,390", 32, c) + L("88,205 62,300 14,372", 32, c)
            + L("104,100 160,160 196,196", 22, c) + L("94,100 44,160 26,212", 22, c))
def child(c): return C(60, 30, 26, c) + L("60,75 60,140", 42, c) + L("56,145 30,225", 20, c) + L("64,145 100,215", 20, c) + L("62,78 118,60", 16, c) + L("58,78 6,110", 16, c)

def svg_signs():
    ring = lambda bg, rim, w: R(0, 0, 600, 600, rim) + C(300, 300, 300 - w, bg)
    F = {}
    r = 1 / (1 + 2**.5) / 2 * 900; n = lambda k: " ".join(f"{450 + k * x:.1f},{450 + k * y:.1f}" for x, y in [(-450, -r), (-r, -450), (r, -450), (450, -r), (450, r), (r, 450), (-r, 450), (-450, r)])
    F["stop"] = (900, 900, R(0, 0, 900, 900, WHT) + f'<polygon points="{n(.955)}" fill="{RED}"/>' + T(450, 566, 330, "STOP", WHT, extra='textLength="720" lengthAdjust="spacingAndGlyphs"'))
    F["give-way"] = (900, 780, R(0, 0, 900, 780, WHT) + f'<polygon points="16,9 884,9 450,762" fill="{RED}"/><polygon points="155,88 745,88 450,600" fill="{WHT}"/>')
    F["priority"] = (600, 600, R(0, 0, 600, 600, WHT) + R(8, 8, 584, 584, "none", 40, BLK, 9) + R(92, 92, 416, 416, YEL, 14, BLK, 9))
    F["speed-30"] = (600, 600, R(0, 0, 600, 600, WHT) + C(300, 300, 294, RED) + C(300, 300, 214, WHT) + T(300, 402, 296, "30"))
    zone = lambda red, ink: R(0, 0, 600, 600, WHT) + R(12, 12, 576, 576, "none", 32, ink, 8) + C(300, 232, 188, red) + C(300, 232, 138, WHT) + T(300, 298, 188, "30", ink) + T(300, 552, 138, "ZONE", ink)
    F["zone-30"] = (600, 600, zone(RED, BLK))
    F["zone-30-end"] = (600, 600, zone("#a3a3a0", "#8b8b88") + "".join(L(f"{70 + i * 26},{560 + 0 * i} {470 + i * 26},40", 9, BLK) for i in range(-1, 4)))
    F["no-entry"] = (600, 600, R(0, 0, 600, 600, WHT) + C(300, 300, 290, RED) + R(80, 243, 440, 114, WHT))
    blue = R(0, 0, 600, 600, WHT) + R(12, 12, 576, 576, BLUE, 34)
    F["parking"] = (600, 600, blue + T(300, 470, 500, "P", WHT))
    bars = "".join(P(f"M{150 + i * 62} 470 L{182 + i * 62} 470 L{196 + i * 74} 520 L{142 + i * 74 - 18 + i * 0} 520 Z", BLK) for i in range(0))
    F["crossing"] = (600, 600, blue + f'<polygon points="300,62 548,514 52,514" fill="{WHT}"/>' + G("translate(222 158) scale(.80)", walker(BLK)) + "".join(P(f"M{x} 470 h34 l10 30 h-50 Z", BLK) for x in (130, 206, 282, 358, 434)))
    F["dead-end"] = (600, 600, blue + R(252, 230, 96, 290, WHT) + R(150, 120, 300, 110, RED, 0, WHT, 14))
    rb = R(0, 0, 600, 600, WHT) + C(300, 300, 292, RED) + C(300, 300, 226, BLUE)
    F["no-stopping"] = (600, 600, rb + L("142,142 458,458", 66, RED, 'style="stroke-linecap:butt"') + L("458,142 142,458", 66, RED))
    F["no-parking"] = (600, 600, rb + L("142,142 458,458", 66, RED))
    disc = R(0, 0, 600, 600, WHT) + C(300, 300, 290, BLUE)
    F["cycleway"] = (600, 600, disc + G("translate(72 112) scale(.76)", bicycle(WHT)))
    F["shared-path"] = (600, 600, disc + G("translate(216 56) scale(.60)", child(WHT)) + G("translate(276 44) scale(.60)", walker(WHT)) + R(70, 296, 460, 10, WHT) + G("translate(120 300) scale(.60)", bicycle(WHT)))
    F["play-street"] = (1000, 650, R(0, 0, 1000, 650, WHT) + R(12, 12, 976, 626, BLUE, 34) + P("M660 560 V280 L790 160 L920 280 V560 Z", WHT) + R(760, 420, 70, 140, BLUE) + R(700, 310, 60, 60, BLUE) + R(830, 310, 60, 60, BLUE)
        + G("translate(170 90) scale(1.08)", walker(WHT)) + G("translate(400 250) scale(.9)", child(WHT)) + C(560, 540, 26, WHT) + G("translate(60 430) scale(.9)", P("M0 110 V70 L40 60 L70 20 H150 L185 60 L215 70 V110 Z", WHT) + C(50, 112, 22, WHT, 8, BLUE) + C(165, 112, 22, WHT, 8, BLUE)))
    F["one-way"] = (800, 300, R(0, 0, 800, 300, WHT) + R(10, 10, 780, 280, BLUE, 26) + P("M70 100 H560 V50 L740 150 L560 250 V200 H70 Z", WHT) + T(300, 174, 74, "Einbahnstraße", BLUE))
    return F

def poster(k):
    W, H = 680, 1000
    if k == 1: return W, H, R(0, 0, W, H, "#e8c65a") + C(340, 420, 230, "#d2592f") + R(0, 520, W, 480, "#2d5f63") + L("0,560 170,500 340,560 510,500 680,560", 40, "#e8c65a") + T(340, 760, 112, "Parkkonzert", WHT) + T(340, 860, 58, "Sonntag, 15 Uhr · Eintritt frei", WHT, w=500)
    if k == 2: return W, H, R(0, 0, W, H, "#efe9dd") + "".join(R(60 + (i % 4) * 145, 90 + (i // 4) * 145, 125, 125, c) for i, c in enumerate(["#335c81", "#d1495b", "#edae49", "#66a182"] * 4)) + T(60, 790, 120, "Flohmarkt", "#222", "start") + T(60, 880, 60, "jeden 1. Samstag im Monat", "#222", "start", 500)
    if k == 3: return W, H, R(0, 0, W, H, "#1f2a44") + "".join(C(340, 380, 60 + i * 48, "none", 14, c) for i, c in enumerate(["#f4d58d", "#e07a5f", "#81b29a", "#f4d58d", "#e07a5f"])) + T(340, 800, 130, "Lange Nacht", WHT) + T(340, 890, 64, "der Bücher", WHT, w=500)
    if k == 4: return W, H, R(0, 0, W, H, "#7fa98b") + P("M0 1000 V620 L170 400 L300 560 L460 330 L680 640 V1000 Z", "#2f5d50") + C(520, 210, 80, "#f6e7b4") + T(340, 140, 96, "Wandertag", "#17332b") + T(340, 930, 60, "am Rhein entlang", WHT, w=500)
    return W, H, R(0, 0, W, H, "#c8443c") + R(50, 50, 580, 900, "#f3ead8") + T(340, 330, 220, "Tanz", "#c8443c") + T(340, 500, 120, "in den Mai", "#333") + R(140, 600, 400, 10, "#c8443c") + T(340, 740, 64, "Festzelt · 20 Uhr", "#333", w=500)

def svg_prints():
    F = {}
    H = lambda x, y, r: C(x, y, r, "#1e8a3c") + C(x, y, r * .79, "#f5d211") + L(f"{x - r * .32},{y - r * .46} {x - r * .32},{y + r * .46}", r * .22, "#1e8a3c", 'style="stroke-linecap:butt"') + L(f"{x + r * .32},{y - r * .46} {x + r * .32},{y + r * .46}", r * .22, "#1e8a3c", 'style="stroke-linecap:butt"') + L(f"{x - r * .32},{y} {x + r * .32},{y}", r * .22, "#1e8a3c", 'style="stroke-linecap:butt"')
    F["stop"] = (600, 938, R(0, 0, 600, 938, "#e9eaea") + H(190, 190, 150) + R(28, 380, 100, 108, "#24507c") + T(78, 465, 92, "1", WHT) + R(136, 380, 436, 108, "#4a5661") + T(156, 455, 66, "Haltestelle", WHT, "start")
        + "".join(R(28, 520 + i * 84, 112, 60, "#d9c93a") + T(84, 567 + i * 84, 50, n) + T(160, 565 + i * 84, 44, d, BLK, "start", 500) for i, (n, d) in enumerate([("779", "Ortsmitte · Bahnhof"), ("788", "Rheinfähre")])))
    rows = "".join(T(30, 190 + i * 38, 26, f"{5 + i:02d}", BLK, "start") + T(90, 190 + i * 38, 24, "  ".join(f"{m:02d}" for m in ((4, 24, 44) if i % 3 else (9, 29, 49, 59))), "#333", "start", 500) + R(24, 199 + i * 38, 450, 1.5, "#bbb") for i in range(13))
    F["timetable"] = (500, 703, R(0, 0, 500, 703, "#f1f1ec") + R(0, 0, 500, 90, "#24507c") + T(30, 62, 50, "779  Fahrplan", WHT, "start") + T(30, 140, 28, "montags – freitags", BLK, "start") + rows)
    ticks = "".join(G(f"rotate({i * 6} 250 250)", R(250 - (9 if i % 5 == 0 else 3), 22, 18 if i % 5 == 0 else 6, 52 if i % 5 == 0 else 24, BLK)) for i in range(60))
    F["clock"] = (500, 500, R(0, 0, 500, 500, "#f3f3ee") + ticks + G("rotate(312 250 250)", R(238, 120, 24, 160, BLK)) + G("rotate(56 250 250)", R(241, 50, 18, 230, BLK)) + C(250, 250, 18, BLK))
    for k in range(1, 6): F[f"poster{k}"] = poster(k)
    door = "".join(R(x, y, w, h, "#e9b915", 6, "#7d6a1c", 5) for x, w, hs in [(20, 270, [150] * 6), (300, 270, [230, 230, 230, 230]), (930, 270, [150] * 6), (1210, 270, [310, 310, 310])] for y, h in zip(np.cumsum([30] + [q + 5 for q in hs]), hs))
    F["locker"] = (1500, 1000, R(0, 0, 1500, 1000, "#c79a12") + door + R(590, 30, 320, 930, "#3b3e42", 10) + R(640, 150, 220, 150, "#8fb6c4", 8, "#16181a", 10) + R(690, 340, 120, 90, "#202225", 6) + T(750, 100, 56, "Paketfächer", WHT) + R(640, 480, 220, 420, "#4b4f54", 6))
    F["ticket"] = (640, 1100, R(0, 0, 640, 1100, "#3c4a58") + R(30, 30, 580, 100, "#24507c") + T(320, 105, 84, "Fahrkarten", WHT) + R(90, 180, 460, 340, "#101418", 14) + R(112, 202, 416, 296, "#86b3c9") + R(140, 240, 160, 70, WHT, 8) + R(330, 240, 160, 70, WHT, 8) + R(140, 340, 160, 70, WHT, 8) + R(330, 340, 160, 70, WHT, 8)
        + R(90, 570, 190, 140, "#1b2025", 10) + R(120, 600, 130, 16, "#7c8790") + R(330, 570, 220, 140, "#a9b2b8", 10) + "".join(C(365 + (i % 4) * 50, 600 + (i // 4) * 40, 13, "#39424a") for i in range(12)) + R(150, 830, 340, 170, "#14181b", 14) + R(170, 850, 300, 60, "#59646c", 8))
    F["meter"] = (400, 625, R(0, 0, 400, 625, "#29313a") + R(50, 40, 300, 110, "#a9bf9c", 8, "#111", 8) + T(200, 115, 60, "12:40", "#1e2b1e") + R(50, 190, 140, 130, "#c9ccce", 8) + "".join(C(78 + (i % 4) * 28, 215 + (i // 4) * 27, 9, "#333") for i in range(16)) + R(230, 200, 110, 24, "#0c0f12", 6) + C(285, 280, 26, "#3c9c4a") + R(60, 400, 280, 130, "#0f1316", 12) + T(200, 595, 44, "Parkschein", WHT))
    paths = L("0,560 240,520 460,600 700,470 1000,520", 26, "#f7f3e6") + L("300,0 340,300 460,600 430,742", 22, "#f7f3e6") + L("700,470 640,200 760,0", 18, "#f7f3e6") + L("0,250 340,300 640,200 1000,260", 14, "#f7f3e6")
    F["map"] = (1000, 742, R(0, 0, 1000, 742, "#f1eee4") + R(30, 130, 940, 580, "#a9c796") + '<svg x="30" y="130" width="940" height="580" viewBox="0 0 1000 742" preserveAspectRatio="none">' + P("M0 640 C250 600 300 742 520 742 H0 Z", "#8bb7d0") + R(480, 280, 120, 90, "#dc9d8c") + paths + R(400, 380, 280, 34, "#8bb7d0", 16) + C(460, 600, 22, RED) + "</svg>" + T(40, 92, 78, "Schlosspark · Übersicht", "#3a4632", "start"))
    F["hydrant"] = (500, 400, R(0, 0, 500, 400, WHT) + R(12, 12, 476, 376, "none", 24, RED, 22) + T(250, 165, 130, "H 100") + L("250,200 250,350", 9, BLK) + L("60,268 440,268", 9, BLK) + T(130, 350, 84, "1,4") + T(370, 350, 84, "3,2"))
    F["postbox"] = (560, 700, R(0, 0, 560, 700, "#f0be0a") + R(40, 60, 480, 70, "#2a2413", 10) + T(280, 230, 78, "Briefkasten", "#2a2413") + R(170, 270, 220, 140, "none", 8, "#2a2413", 14) + L("176,278 280,350 384,278", 14, "#2a2413") + R(120, 470, 320, 170, "#f6f3e4", 6, "#6b5a16", 5) + T(280, 530, 44, "Leerung") + T(280, 585, 38, "Mo–Fr 16:45 · Sa 10:30", "#333", w=500))
    vents = lambda y: "".join(R(120 + j * 190, y + i * 24, 150, 9, "#5b6260", 4) for i in range(5) for j in (0, 1))
    F["cabinet"] = (560, 700, R(0, 0, 560, 700, "#a3aaa6") + R(18, 14, 258, 672, "#abb2ae", 4, "#7b8380", 5) + R(284, 14, 258, 672, "#abb2ae", 4, "#7b8380", 5) + vents(50) + vents(540) + R(292, 330, 22, 70, "#4a504e", 6) + R(70, 250, 70, 60, "#f0c800") + P("M108 256 L92 286 H104 L98 306 L120 276 H107 Z", BLK))
    F["guide"] = (1000, 250, R(0, 0, 1000, 250, WHT) + T(40, 110, 84, "Schloss", "#b5131c", "start") + T(735, 110, 80, "0,8 km", "#b5131c", "end") + T(40, 214, 84, "Rheinfähre", "#b5131c", "start") + T(735, 214, 80, "4,2 km", "#b5131c", "end") + G("translate(768 30) scale(.36)", bicycle("#b5131c", 40)))
    plate = lambda *c: (600, 330, R(0, 0, 600, 330, WHT) + R(10, 10, 580, 310, "none", 26, BLK, 9) + "".join(c))
    F["bikesfree"] = plate(G("translate(185 -8) scale(.38)", bicycle(BLK, 36)), T(300, 288, 112, "frei"))
    F["residents"] = plate(T(300, 145, 118, "Anlieger"), T(300, 275, 118, "frei"))
    F["street"] = (1400, 350, R(0, 0, 1400, 350, "#14181f") + R(22, 22, 1356, 306, "none", 0, WHT, 9) + "".join(C(x, y, 44, "#14181f") + f'<path d="M{x + (44 if x < 700 else -44)} {y} A44 44 0 0 {1 if (x < 700) == (y < 175) else 0} {x} {y + (44 if y < 175 else -44)}" fill="none" stroke="{WHT}" stroke-width="9"/>' for x in (22, 1378) for y in (22, 328)) + T(700, 246, 236, "Schlossallee", WHT))
    F["igloo"] = (500, 500, R(0, 0, 500, 500, "#e8ebe4") + T(250, 120, 100, "Altglas", "#1d5a34") + P("M215 430 V290 L235 240 V170 H265 V240 L285 290 V430 Z", "#1d5a34") + T(250, 478, 40, "werktags 7 – 19 Uhr", "#333", w=500))
    F["paper"] = (500, 500, R(0, 0, 500, 500, "#e8ebee") + T(250, 120, 100, "Altpapier", "#1b4f8a") + R(150, 180, 160, 210, "#1b4f8a", 6) + R(190, 210, 160, 210, WHT, 6, "#1b4f8a", 10) + "".join(R(215, 245 + i * 34, 110, 12, "#1b4f8a") for i in range(5)))
    F["clothes"] = (500, 500, R(0, 0, 500, 500, "#ecebe6") + T(250, 110, 92, "Altkleider", "#8a3b1b") + P("M170 200 L215 170 Q250 200 285 170 L330 200 L380 260 L335 295 L320 275 V420 H180 V275 L165 295 L120 260 Z", "#8a3b1b"))
    F["housenr"] = (400, 200, R(0, 0, 400, 200, "#1c3f78") + R(10, 10, 380, 180, "none", 8, WHT, 8) + T(200, 150, 140, "24", WHT))
    F["aboard"] = (600, 900, R(0, 0, 600, 900, "#23282a") + T(300, 170, 110, "Heute", "#f3efe2") + L("120,215 480,215", 6, "#e6b84c") + "".join(T(300, 330 + i * 105, 64, t, c, w=500) for i, (t, c) in enumerate([("frischer Kuchen", "#f3efe2"), ("Suppe mit Brot", "#e6b84c"), ("Kaffee zum", "#f3efe2"), ("Mitnehmen", "#f3efe2")])) + P("M230 740 H350 V790 Q350 840 290 840 Q230 840 230 790 Z", "#f3efe2") + C(362, 780, 24, "none", 10, "#f3efe2"))
    return F

def render(F, cells, S, bg):
    atlas = Image.new("RGB", (S, S), bg); (OUT / "signs-svg").mkdir(parents=True, exist_ok=True)
    for name, (w, h, body) in F.items():
        svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" preserveAspectRatio="none">{body}</svg>'
        if cells is not PRINTS: (OUT / "signs-svg" / f"{name}.svg").write_text(svg)
        r = resvg_py.svg_to_bytes(svg_string=svg, font_files=FONTS, skip_system_fonts=True)
        im = Image.open(io.BytesIO(bytes(r))).convert("RGBA"); x, y, cw, ch = cells[name]
        im = Image.alpha_composite(Image.new("RGBA", im.size, (235, 235, 231, 255)), im).convert("RGB").resize((cw, ch), Image.LANCZOS)
        atlas.paste(im, (x, y))
    return atlas
def weather(im, seed, k):
    """dust, faint streaks and small scratches, so that nothing looks factory-new"""
    v = np.asarray(im, np.float32) / 255; h, w, _ = v.shape; rs = np.random.default_rng(seed)
    n = lambda sx, sy: (lambda q: (q - q.min()) / (q.max() - q.min()))(nd.gaussian_filter(rs.standard_normal((h, w)), (sy, sx), mode="wrap"))
    d = np.clip(n(18, 26) - .42, 0, 1) * .8 + np.clip(n(1.2, 26) - .5, 0, 1) * .6; d = np.clip(d * k, 0, .5)[..., None]
    v = v * (1 - d) + np.array([.47, .45, .40]) * d + .035 * (v < .3)
    return Image.fromarray((np.clip(v, 0, 1) * 255).astype(np.uint8))
(OUT / "textures").mkdir(parents=True, exist_ok=True)
weather(render(svg_signs(), {k: v[0] for k, v in SIGNS.items()}, 1024, (200, 200, 196)), 3, .26).save(OUT / "textures" / "signs.jpg", quality=92)
weather(render(svg_prints(), PRINTS, 1024, (170, 172, 172)), 5, .28).save(OUT / "textures" / "prints.jpg", quality=91)
