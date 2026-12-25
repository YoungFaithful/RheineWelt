"""The world around the player (second part of the pack, December 2026): rain in three strengths, wind, single birds,
thunder, town, water, night. Same rules as recipes.py, which imports this file at its end."""
import functools
import numpy as np
import dsp, synth
from dsp import SR, hp, lp, bp, mono, fade, denoise
import recipes as R
from recipes import add, cut, load, quilt, bedloop, scatter, air, bg, widen, layer

bed = functools.partial(add, group="place", kind="bed", ref=None, far=None)
P = functools.partial(add, group="place", kind="shot")


def song(src, a, b, low=1500, dn=16, high=None, fade_out=0.25):
    """One phrase of a bird, freed from the wind and the road behind it."""
    return cut(src, a, b, low=low, high=high, dn=dn, a_fade=0.05, b_fade=fade_out, below=38)


def swell(y, rate, depth, seed):
    """Gusts: the level wanders slowly (dB), on a circle."""
    s = len(y) / SR
    g = synth.wander(s, rate, depth, seed)[: len(y)]
    return y * (g if y.ndim == 1 else g[:, None])


# ---------------------------------------------------------------- rain and what it leaves
bed("bed_rain_light_2", make=lambda: quilt("fsd:395463", 34, 0.3, 14.4, 120, 5, 1.5, 4), src="fsd:395463", volume=0.35, family="bed_rain_light", weather="rain")
bed("bed_rain_street_1", make=lambda: bedloop("com:rainsfx", 38, 40, 90, 70, 4), src="com:rainsfx", volume=0.35, family="bed_rain_street", weather="rain")
bed("bed_rain_street_2", make=lambda: bedloop("com:rainsfx", 34, 300, 350, 70, 4), src="com:rainsfx", volume=0.35, family="bed_rain_street", weather="rain")
bed("bed_rain_heavy_1", make=lambda: quilt("fsd:360296", 34, 0.3, 29.2, 70, 7, 2, 2) * 1.0 + 0.55 * gain_like("com:rainsfx", 420, 470, 34, "fsd:360296"), src=["fsd:360296", "com:rainsfx"], volume=0.35, family="bed_rain_heavy", weather="rain")
bed("bed_rain_heavy_2", make=lambda: quilt("fsd:316894", 34, 0.3, 25.2, 70, 7, 2, 6), src="fsd:316894", volume=0.35, family="bed_rain_heavy", weather="rain")
bed("bed_rain_car", make=lambda: quilt("fsd:369492", 32, 0.3, 15.5, 90, 5, 1.5, 3), src="fsd:369492", volume=0.35, weather="rain")
bed("bed_drips", make=lambda: quilt("fsd:379757", 34, 0.3, 24.5, 350, 7, 1.0, 3), src="fsd:379757", volume=0.35, weather="after rain")


def gain_like(src, a, b, s, ref):
    """A stereo bed at the level of another recording."""
    y = bedloop(src, s, a, b, 70, 4)
    return y * 10 ** ((dsp.lufs(load(ref)) - dsp.lufs(y)) / 20)


def drops():
    x = denoise(hp(load("fsd:379757"), 600), bg(hp(load("fsd:379757"), 600)), 10)
    at = [t for t in dsp.onsets(x, 0.12, 14) if t > 0.05]
    c = [x[int(t * SR): int((t + 0.11) * SR)] for t in at]
    c = [y for y in c if len(y) == int(0.11 * SR)]
    lv = [dsp.peak100(y) for y in c]
    return [fade(c[i], 0.001, 0.05) for i in np.argsort(lv)[::-1][2:7]]


for k in range(5):
    P(f"drip_{k + 1}", make=lambda k=k: drops()[k], src="fsd:379757", ref=2, far=20, volume=0.5, family="drip")
for k, (a, b) in enumerate([(3.2, 3.65), (3.75, 4.35), (5.05, 5.6), (5.75, 6.3)]):
    P(f"step_puddle_{k + 1}", make=lambda a=a, b=b: cut("fsd:249911", a, b, low=150, dn=6, b_fade=0.15), src="fsd:249911", ref=2, far=25, volume=0.4, family="step_puddle")


def splash_car(k):
    """Two wheels through standing water: a thrown sheet of water with a hiss behind it."""
    a, b = [(0.0, 1.0), (0.0, 1.0)][k]
    y = cut("fsd:85599", a, b, low=120, b_fade=0.2)
    n = int(0.9 * SR)
    t = np.arange(n) / SR
    hiss = synth.shaped_noise(0.9, [(200, -12), (800, -3), (2500, 0), (7000, -5), (12000, -14)], 300 + k)[:n] * np.minimum(1, t / 0.05) * np.exp(-t * [5.5, 4.2][k])
    return layer((0, 0, y), (0.0, [3, 1][k], hiss / np.abs(hiss).max() * np.abs(y).max()))


for k in range(2):
    P(f"splash_car_{k + 1}", make=lambda k=k: splash_car(k), src=["fsd:85599", "own"], ref=3, far=40, volume=0.5, family="splash_car")

# ---------------------------------------------------------------- wind
bed("bed_wind_bare_2", make=lambda: swell(air(36, [(60, -14), (150, -4), (350, 0), (700, -4), (1500, -12), (4000, -26), (10000, -46)], 401, 4), 0.12, 5, 403), src="own", volume=0.3, family="bed_wind_bare")
bed("bed_wind_leaves_2", make=lambda: swell(quilt("fsd:386667", 36, 0.2, 6.3, 200, 3, 1.0, 3), 0.15, 5, 405), src="fsd:386667", volume=0.3, family="bed_wind_leaves")
bed("wind_rush", make=lambda: air(24, [(40, -10), (90, -2), (200, 0), (450, -4), (1000, -11), (2500, -20), (6000, -32), (12000, -48)], 411, 3.5), src="own", volume=0.3)

# ---------------------------------------------------------------- thunder: struck near, further off, over the horizon
T = functools.partial(P, ref=800, far=6000, volume=1.0)
T("thunder_near_1", make=lambda: cut("fsd:243778", 0.6, 17, low=28, a_fade=0.004, b_fade=5, below=70), src="fsd:243778", family="thunder_near")
T("thunder_near_2", make=lambda: cut("fsd:361772", 7.7, 24, low=28, a_fade=0.02, b_fade=5, below=70), src="fsd:361772", family="thunder_near")
T("thunder_near_3", make=lambda: cut("fsd:17057", 2.9, 17, low=28, a_fade=0.02, b_fade=6, below=70), src="fsd:17057", family="thunder_near")
T("thunder_mid_1", make=lambda: cut("fsd:332118", 0.0, 18, low=28, high=3000, a_fade=0.15, b_fade=6, below=70), src="fsd:332118", family="thunder_mid")
T("thunder_mid_2", make=lambda: cut("fsd:426690", 1.2, 19, low=28, high=3000, a_fade=0.6, b_fade=6, below=70), src="fsd:426690", family="thunder_mid")
T("thunder_far_1", make=lambda: cut("fsd:414064", 0.2, 13.5, low=30, high=900, a_fade=0.4, b_fade=3, below=70), src="fsd:414064", family="thunder_far")
T("thunder_far_2", make=lambda: cut("fsd:243780", 0.5, 20, low=30, high=700, a_fade=2.5, b_fade=8, below=70), src="fsd:243780", family="thunder_far")
T("thunder_far_3", make=lambda: cut("com:storm5", 62, 82, low=30, high=900, a_fade=3, b_fade=7, below=70), src="com:storm5", family="thunder_far")

# ---------------------------------------------------------------- single birds
B = functools.partial(P, ref=10, far=120, volume=0.42)
SONGS = {
    "robin": [("fsd:32046", 0.0, 2.6), ("fsd:32046", 8.7, 11.8), ("fsd:32331", 9.4, 12.2), ("fsd:32331", 15.0, 18.6), ("fsd:32331", 23.2, 26.2), ("fsd:32247", 0.6, 3.6)],
    "great_tit": [("fsd:53702", 2.2, 4.8), ("fsd:53702", 8.2, 10.7), ("fsd:53702", 13.1, 15.2), ("fsd:429156", 0.0, 1.55)],
    "wren": [("fsd:31909", 0.0, 5.4), ("fsd:31909", 9.0, 12.8), ("fsd:31909", 17.0, 20.4)],
    "blackbird": [("fsd:347622", 1.4, 5.2), ("com:blackb", 0.3, 4.1), ("fsd:49983", 3.6, 6.4), ("fsd:49983", 9.8, 12.6)],
}
for name, parts in SONGS.items():
    for k, (s, a, b) in enumerate(parts):
        B(f"{name}_{k + 1}", make=lambda s=s, a=a, b=b, name=name: song(s, a, b, 1200 if name == "blackbird" else 2200, 18), src=s, family=name)
B("chaffinch", make=lambda: song("fsd:50494", 0.4, 2.8, 1800, 14), src="fsd:50494")
for k, (a, b) in enumerate([(0.7, 2.6), (5.3, 7.0), (7.3, 9.0)]):
    B(f"jackdaw_{k + 1}", make=lambda a=a, b=b: song("fsd:268565", a, b, 1300, 18, 8000), src="fsd:268565", family="jackdaw")
for k, (a, b) in enumerate([(1.2, 3.4), (4.6, 7.0), (10.0, 12.4)]):
    B(f"sparrow_{k + 1}", make=lambda a=a, b=b: cut("com:sparrow", 20 + a, 20 + b, low=1900, dn=6, a_fade=0.15, b_fade=0.4), src="com:sparrow", family="sparrow")
B("woodpecker_1", make=lambda: bp(cut("fsd:434196", 3.3, 5.6, low=350, dn=10, b_fade=0.3), 400, 1500), src="fsd:434196", family="woodpecker")
B("woodpecker_2", make=lambda: cut("fsd:64063", 0.1, 2.9, low=700, b_fade=0.4), src="fsd:64063", family="woodpecker")
for k, (a, b) in enumerate([(2.2, 6.2), (11.2, 14.8)]):
    B(f"swift_{k + 1}", make=lambda a=a, b=b: song("fsd:395629", a, b, 2800, 10, None, 0.8), src="fsd:395629", family="swift")
B("geese_1", make=lambda: cut("fsd:424094", 8.75, 15.5, low=300, dn=8, a_fade=0.25, b_fade=2.5), src="fsd:424094", family="geese")
B("geese_2", make=lambda: cut("fsd:425488", 0.0, 20, low=350, dn=10, a_fade=2.0, b_fade=6), src="fsd:425488", family="geese")
for k, (a, b) in enumerate([(4.3, 7.4), (7.4, 10.9)]):
    B(f"gull_{k + 1}", make=lambda a=a, b=b: cut("fsd:32330", a, b, low=900, high=9000, dn=10, a_fade=0.2, b_fade=0.5), src="fsd:32330", family="gull")


def winter_choir(seed, crow=True):
    """A mild winter's day in a park: robins, tits, a wren, sparrows in a hedge, crows and jackdaws further off, over a breath of air."""
    b = 0.0028 * air(48, [(80, -14), (200, -5), (500, 0), (1200, -5), (3000, -14), (8000, -30)], seed)
    far = lambda x, c, e=0.35: synth.distance(x, c, echo=e)
    pick = lambda n, k: song(*SONGS[n][k], 1800, 18)
    calls = [(far(pick("robin", k), 8000), -25, 3, 9000) for k in ((0, 2, 3) if crow else (1, 4, 5))]
    calls += [(far(pick("great_tit", 0 if crow else 1), 7000), -26, 4, 8000), (far(pick("wren", 1 if crow else 2), 7000), -29, 2, 8000)]
    calls += [(cut("fsd:207120", 0.5, 3.6, low=1800, b_fade=0.4), -31, 4, 8000), (far(song("fsd:268565", 5.3, 7.0, 1300, 18, 8000), 4000, 0.5), -32, 2, 5000)]
    if crow:
        calls += [(far(cut("fsd:94924", 1.4, 5.0, low=500, dn=14, b_fade=0.3), 4000, 0.5), -28, 2, 5000)]
    return scatter(b, calls, seed)


WINTER = ["fsd:32046", "fsd:32331", "fsd:32247", "fsd:53702", "fsd:31909", "fsd:207120", "fsd:268565", "own"]
bed("bed_birds_winter", make=lambda: winter_choir(501), src=WINTER + ["fsd:94924"], volume=0.35, season="winter", time="day")
bed("bed_birds_winter_2", make=lambda: winter_choir(502, False), src=WINTER, volume=0.35, family="bed_birds_winter", season="winter", time="day")


# ---------------------------------------------------------------- town, night
def crickets():
    """A summer meadow at night: a dozen field crickets, each with its own pitch, beat and place."""
    s, n = 36, 36 * SR
    rng = np.random.default_rng(77)
    y = 0.004 * air(s, [(100, -10), (300, 0), (900, -8), (3000, -20), (8000, -36)], 78)
    for i in range(12):
        f, beat, near = rng.uniform(4100, 4900), s / round(s / rng.uniform(0.36, 0.62)), rng.uniform(0.15, 1) ** 2
        pan = rng.uniform(0.05, 0.95)
        t = np.arange(int(0.13 * SR)) / SR
        pulses = sum(np.where((t > k * 0.036) & (t < k * 0.036 + 0.024), np.sin(np.pi * (t - k * 0.036) / 0.024) ** 2, 0) for k in range(3 + i % 2))
        chirp = np.sin(2 * np.pi * f * t + 6 * np.sin(2 * np.pi * 3 * t)) * pulses
        silent = rng.uniform(0, s)
        for j in range(int(round(s / beat))):
            at = j * beat + rng.uniform(-0.012, 0.012)
            if (at - silent) % s < rng.uniform(4, 9):
                continue
            idx = (int(at * SR) + np.arange(len(chirp))) % n
            v = 0.05 * near * rng.uniform(0.8, 1)
            y[idx, 0] += v * np.cos(pan * np.pi / 2) * chirp
            y[idx, 1] += v * np.sin(pan * np.pi / 2) * chirp
    return y


bed("bed_crickets", make=crickets, src="own", volume=0.3, season="summer", time="night")
bed("bed_town_1", make=lambda: bedloop("com:street3", 40, 95, 145, 70, 4, 1100), src="com:street3", volume=0.3, family="bed_town")
bed("bed_town_2", make=lambda: bedloop("com:street3", 36, 40, 85, 70, 4, 1100), src="com:street3", volume=0.3, family="bed_town")


def wiper_strokes():
    """Eight strokes at the wiper's own beat, joined where it rests."""
    x = denoise(hp(mono(load("fsd:349188")), 60), bg(hp(mono(load("fsd:349188")), 60)), 8)[int(2.6 * SR):]
    e = dsp.env(x, 0.02)[::480]
    e = e - e.mean()
    c = np.correlate(e, e, "full")[len(e):]
    beat = (60 + int(np.argmax(c[60:180])) + 1) * 480
    n = 8 * beat
    quiet = int(np.argmin(dsp.env(x, 0.08)[: beat]))
    return dsp.loop(x[quiet:], n / SR, 0.08, start=0)


add("wipers", "place", "loop", wiper_strokes, "fsd:349188", None, None, 0.35)
bed("bed_street_1", make=lambda: quilt("fsd:425077", 34, 5.4, 18.8, 60, 5.5, 2.0, 3), src="fsd:425077", volume=0.3, family="bed_street")
bed("bed_street_2", make=lambda: quilt("fsd:376994", 36, 0.3, 18.3, 60, 7, 2.5, 5), src="fsd:376994", volume=0.3, family="bed_street")
add("playground_far_2", "place", "loop", lambda: mono(quilt("fsd:49777", 24, 0.6, 9.4, 350, 4.5, 1.2, 3)), "fsd:49777", 25, 180, 0.35, "playground_far")
P("owl_2", make=lambda: song("fsd:59517", 0.8, 3.4, 600, 10, 9000), src="fsd:59517", ref=15, far=300, volume=0.35, family="owl")
P("owl_3", make=lambda: song("fsd:59517", 4.8, 6.9, 600, 10, 9000), src="fsd:59517", ref=15, far=300, volume=0.35, family="owl")
for k, (a, b) in enumerate([(12.0, 14.3), (16.8, 19.0), (25.3, 27.4)]):
    P(f"pigeon_coo_{k + 2}", make=lambda a=a, b=b: cut("fsd:29607", a, b, low=250, high=2500, dn=14, a_fade=0.05, b_fade=0.2), src="fsd:29607", ref=6, far=90, volume=0.35, family="pigeon_coo")
P("plane_far_1", make=lambda: cut("fsd:216150", 0.5, 24, low=60, high=2200, a_fade=5, b_fade=8, below=70), src="fsd:216150", ref=300, far=3000, volume=0.6, family="plane_far")
P("plane_far_2", make=lambda: synth.distance(cut("fsd:251958", 1.5, 17, low=60, a_fade=3, b_fade=6, below=70), 1300, echo=0.6), src="fsd:251958", ref=300, far=3000, volume=0.6, family="plane_far")
P("tram_far_1", make=lambda: cut("fsd:398683", 1.0, 20.0, low=60, high=4000, a_fade=2.5, b_fade=4, below=70), src="fsd:398683", ref=30, far=300, volume=0.6, family="tram_far")
P("tram_far_2", make=lambda: cut("com:tramlyon", 48.5, 66, low=60, high=5000, a_fade=2.5, b_fade=5, below=70), src="com:tramlyon", ref=30, far=300, volume=0.6, family="tram_far")
P("ship_horn", make=lambda: synth.distance(cut("fsd:325542", 0.6, 5.6, low=60, b_fade=0.8), 1600, echo=0.55, echo_s=2.5), src="fsd:325542", ref=200, far=3000, volume=0.6)
