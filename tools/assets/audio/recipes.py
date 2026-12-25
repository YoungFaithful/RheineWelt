"""What goes into the pack and how each sound is made. One `add` per file.

add(id, group, kind, make, sources, ...): kind is engine | loop | bed | shot | step | ui (pack.TARGET),
sources are `fsd:<id>`, `com:<key>` or `own`; credits and licence records follow from them.
"""
import functools
import numpy as np
import dsp, engines, synth, sources
from dsp import SR, hp, lp, bp, mono, fade, trim, loop, denoise

ITEMS = []
load = sources.load


def add(id, group, kind, make, src, ref, far, volume, family=None, **meta):
    ITEMS.append(dict(id=id, group=group, kind=kind, make=make, src=[src] if isinstance(src, str) else src,
                      ref=ref, far=far, volume=volume, family=family or id, meta=meta))


def bg(x, share=0.12):
    """The quietest moments of a recording, joined: its background."""
    m, w = mono(x), int(0.06 * SR)
    lv = np.array([(m[i:i + w] ** 2).mean() for i in range(0, len(m) - w, w)])
    lv[lv < 1e-11] = 9
    idx = np.sort(np.argsort(lv)[: max(4, int(len(lv) * share))])
    return np.concatenate([m[i * w:(i + 1) * w] for i in idx])


def snap(y, under=14):
    """Starts at the first loud moment, so that an impact sounds the instant it is triggered."""
    e = dsp.db(dsp.env(y, 0.004))
    i = int(np.flatnonzero(e > e.max() - under)[0])
    return y[max(0, i - int(0.006 * SR)):]


def cut(src, a, b, low=40, high=None, dn=0, a_fade=0.003, b_fade=0.04, below=45, stereo=False, hit=False):
    """One event out of a recording."""
    x = load(src)
    x = x if stereo else mono(x)
    y = x[int(a * SR): int(b * SR)]
    if dn:
        y = denoise(y, bg(x), dn)
    y = hp(y, low)
    if high:
        y = lp(y, high)
    y = trim(y, below)
    return fade(snap(y) if hit else y, a_fade, b_fade)


@functools.lru_cache(None)
def steps(src, count, gap, dur, low=60, high=None, dn=10, a=None, b=None, drop=16, prefer=0.0):
    """`count` clean single steps. Judged by even level and by a quiet moment before and after.
    `prefer` < 0 takes the softer ones, > 0 the harder ones."""
    x = mono(load(src, a, b))
    x = hp(x, low)
    if high:
        x = lp(x, high)
    if dn:
        x = denoise(x, bg(x), dn)
    at = dsp.onsets(x, gap, drop)
    cand = []
    for i, t in enumerate(at):
        nxt = at[i + 1] if i + 1 < len(at) else len(x) / SR
        d = min(dur, nxt - t - 0.015)
        if d < min(0.12, dur * 0.6) or t < 0:
            continue
        y = x[int(t * SR): int((t + d) * SR)]
        cand.append((dsp.peak100(y), dsp.klevels(y[-int(0.03 * SR):], 0.03).max(), d, y))
    if len(cand) < count:
        raise ValueError(f"{src}: only {len(cand)} steps for {count}")
    lv = np.array([c[0] for c in cand])
    want = np.median(lv) + prefer
    score = np.abs(lv - want) + 0.25 * np.array([c[1] - c[0] for c in cand]) - 6 * np.array([c[2] for c in cand])
    best = np.sort(np.argsort(score)[:count])
    return [fade(cand[i][3], 0.002, min(0.08, cand[i][2] * 0.35)) for i in best]


def step_set(id, srcs, ground, gait, volume=0.5, extra=None):
    """srcs: [(src, count, kwargs)]"""
    k = 0
    for src, n, kw in srcs:
        for j in range(n):
            f = (lambda src=src, n=n, kw=kw, j=j: (extra or (lambda y: y))(steps(src, n, **kw)[j]))
            k += 1
            add(f"step_{ground}_{gait}_{k}", "footsteps", "step", f, src, 2, 30, volume, f"step_{ground}_{gait}", ground=ground, gait=gait)


# ---------------------------------------------------------------- engines
@functools.lru_cache(None)
def tracked(src, lo, hi, harm, a, b):
    x = mono(load(src, a, b))
    return (x, *engines.track(x, lo, hi, harmonics=harm))


def rev(src, lo, hi, target, group=4, harm=10, seconds=3.0, a=None, b=None, low=28, spreads=(0.08, 0.12, 0.18, 0.26, 0.4, 0.6, 0.9), need=70):
    x, f0, c = tracked(src, lo, hi, harm, a, b)
    for sp in spreads:
        try:
            y, f, have = engines.rev_loop(x, target, f0, c, seconds=seconds, spread=sp, group=group)
        except ValueError:
            continue
        if have >= need:
            break
    n = len(y)
    y = hp(np.tile(y, 3), low)[n:2 * n]  # filter on the circle
    y.flags.writeable = True
    rev.last = dict(hz=round(f, 2), spread=sp, grains=have)
    return y


def engine(kind, src, lo, hi, per_rpm, speeds, volume, ref=5, far=120, **kw):
    """speeds: [(name, firing Hz, weak?)]; rpm = Hz * per_rpm"""
    for name, hz, stretched in speeds:
        add(f"engine_{kind}_{name}", "vehicle", "engine", lambda hz=hz: rev(src, lo, hi, hz, **kw), src, ref, far, volume,
            f"engine_{kind}", rpm=int(round(hz * per_rpm, -1)), firing_hz=hz, stretched=stretched)


engine("small_petrol", "com:nsu", 22, 160, 30, [("idle", 27, False), ("low", 60, False), ("mid", 100, False), ("high", 150, True)], 0.5)
# idle from an Audi 80, driving from a four-cylinder BMW 330i; each speed from one even stretch
engine("large_petrol", "com:audi80", 20, 120, 30, [("idle", 34.3, False)], 0.5, a=28, b=50)
engine("large_petrol", "com:bmw330", 28, 220, 30, [("low", 50, False)], 0.5, a=77, b=87.5)
engine("large_petrol", "com:bmw330", 28, 220, 30, [("mid", 88, False)], 0.5, a=104, b=116)
engine("large_petrol", "com:bmw330", 28, 220, 30, [("high", 150, False)], 0.5, a=140, b=173)
engine("diesel_van", "fsd:274910", 18, 110, 30, [("idle", 27, False), ("low", 38.5, False), ("mid", 49, False), ("high", 80, True)], 0.55, ref=6, harm=16)
engine("moped", "com:tomos9", 30, 190, 60, [("idle", 32, True), ("low", 62, False), ("mid", 100, False), ("high", 150, False)], 0.42, group=1)
engine("motorbike", "com:polmoto", 30, 110, 60, [("low", 46, False), ("mid", 66, False), ("high", 100, False)], 0.5, group=2, a=5)
add("engine_motorbike_idle", "vehicle", "engine", lambda: hp(loop(mono(load("fsd:119455", 1, 18)), 6, 0.4), 30), "fsd:119455", 5, 120, 0.42, "engine_motorbike", rpm=1100, firing_hz=None, stretched=False)
engine("bus", "com:manbus", 22, 62, 20, [("idle", 26.5, False), ("low", 42, False), ("mid", 60, False), ("high", 88, True)], 0.6, ref=8, far=160, group=6, harm=20)

add("engine_small_petrol_start", "vehicle", "shot", lambda: cut("com:lada1", 4.4, 8.2, b_fade=0.8, below=60), "com:lada1", 5, 80, 0.55, ends_in="idle")
add("engine_small_petrol_stop", "vehicle", "shot", lambda: cut("com:lada2", 26.2, 29.3, a_fade=0.25, b_fade=0.2, below=55), "com:lada2", 5, 80, 0.45, starts_from="idle")
add("engine_large_petrol_start", "vehicle", "shot", lambda: cut("com:audi80", 26.0, 29.5, b_fade=0.9, below=60), "com:audi80", 5, 80, 0.55, ends_in="idle")
add("engine_large_petrol_stop", "vehicle", "shot", lambda: cut("fsd:119449", 16.6, 19.0, a_fade=0.3, b_fade=0.15, below=55), "fsd:119449", 5, 80, 0.45, starts_from="idle")
add("engine_diesel_van_start", "vehicle", "shot", lambda: cut("fsd:274909", 0.3, 5.2, b_fade=1.2, below=60), "fsd:274909", 6, 90, 0.6, ends_in="idle")
add("engine_diesel_van_stop", "vehicle", "shot", lambda: cut("fsd:398416", 10.2, 13.2, a_fade=0.3, b_fade=0.3, below=50), "fsd:398416", 6, 90, 0.5, starts_from="idle")
add("engine_moped_start", "vehicle", "shot", lambda: cut("fsd:148855", 2.9, 6.4, low=70, b_fade=0.8, below=60), "fsd:148855", 5, 80, 0.5, ends_in="idle")
add("engine_moped_stop", "vehicle", "shot", lambda: cut("fsd:148855", 21.3, 24.0, low=70, a_fade=0.2, b_fade=0.3, below=50), "fsd:148855", 5, 80, 0.45, starts_from="idle")
add("engine_motorbike_start", "vehicle", "shot", lambda: cut("fsd:107228", 0.2, 4.2, b_fade=1.0, below=60), "fsd:107228", 5, 90, 0.55, ends_in="idle")
add("engine_motorbike_stop", "vehicle", "shot", lambda: cut("fsd:107228", 19.8, 22.9, a_fade=0.3, b_fade=0.2, below=50), "fsd:107228", 5, 90, 0.5, starts_from="idle")
add("engine_bus_start", "vehicle", "shot", lambda: cut("com:tarp1", 0.4, 4.6, b_fade=1.2, below=60), "com:tarp1", 8, 100, 0.6, ends_in="idle")
add("helicopter_loop", "vehicle", "loop", lambda: helicopter(), "fsd:172667", 15, 500, 0.7)


def helicopter():
    x = mono(load("fsd:172667"))
    y = np.tile(x, 4)
    return hp(np.tile(y, 3), 30)[len(y):2 * len(y)]


# ---------------------------------------------------------------- tyres, brakes, crashes
add("tyre_asphalt", "vehicle", "loop", lambda: synth.tyre_asphalt(4), "own", 4, 60, 0.35, ground="asphalt")
add("tyre_cobbles", "vehicle", "loop", lambda: synth.tyre_cobbles(4), "own", 5, 70, 0.45, ground="cobbles", made_for_ms=8)
add("tyre_gravel", "vehicle", "loop", lambda: loop(hp(mono(load("fsd:97605")), 120), 8, 0.6), "fsd:97605", 4, 60, 0.4, ground="gravel")
add("tyre_grass", "vehicle", "loop", lambda: synth.tyre_grass(4), "own", 4, 45, 0.35, ground="grass")
add("tyre_wet_road", "vehicle", "loop", lambda: loop(hp(mono(load("fsd:396488")), 100), 6, 0.8), "fsd:396488", 4, 70, 0.3, ground="asphalt", weather="rain")
add("skid_long", "vehicle", "shot", lambda: cut("fsd:178889", 3.6, 7.0, low=250, a_fade=0.04, b_fade=0.5), "fsd:178889", 6, 120, 0.6, "skid")
add("skid_stop", "vehicle", "shot", lambda: cut("fsd:367434", 3.1, 5.4, low=250, a_fade=0.05, b_fade=0.3), "fsd:367434", 6, 120, 0.6, "skid")
add("skid_loop", "vehicle", "loop", lambda: loop(hp(mono(load("fsd:178889", 4.2, 6.9)), 250), 1.8, 0.35), "fsd:178889", 6, 120, 0.5)
add("handbrake", "vehicle", "shot", lambda: cut("fsd:126043", 0.12, 0.6, dn=8), "fsd:126043", 1.5, 12, 0.4)
add("handbrake_ratchet", "vehicle", "shot", lambda: cut("fsd:117574", 0, 0.34), "fsd:117574", 1.5, 12, 0.4, "handbrake")
add("kerb_bump_1", "vehicle", "shot", lambda: cut("fsd:344149", 0, 0.32, b_fade=0.1, hit=True), "fsd:344149", 3, 40, 0.5, "kerb_bump")
add("kerb_bump_2", "vehicle", "shot", lambda: cut("fsd:344151", 0, 0.6, b_fade=0.2, hit=True), "fsd:344151", 3, 40, 0.5, "kerb_bump")
add("kerb_bump_3", "vehicle", "shot", lambda: cut("fsd:344152", 0, 0.7, b_fade=0.2, dn=8, hit=True), "fsd:344152", 3, 40, 0.5, "kerb_bump")


def layer(*parts):
    """[(start, gain dB, samples)], each part first set to equal loudness."""
    return synth.mix([(a, 10 ** ((g - 16 - dsp.peak100(x)) / 20), x) for a, g, x in parts])


add("crash_light", "vehicle", "shot", lambda: layer((0, 0, cut("fsd:344153", 0, 0.7, hit=True)), (0.004, -7, cut("fsd:96134", 0, 0.3))), ["fsd:344153", "fsd:96134"], 5, 90, 0.55, "crash")
add("crash_medium", "vehicle", "shot", lambda: layer((0, 0, cut("fsd:171996", 0, 2.4, b_fade=0.5)), (0, -2, cut("fsd:344150", 0.25, 1.2))), ["fsd:171996", "fsd:344150"], 7, 160, 0.7, "crash")
add("crash_hard", "vehicle", "shot", lambda: layer((0, -5, cut("fsd:136629", 5.3, 9.6, b_fade=2.6)), (0, 5, lp(cut("fsd:344149", 0, 0.7, hit=True), 1500)), (0, 2, cut("fsd:171996", 0, 2.4, b_fade=1.0)), (0.09, -4, cut("fsd:155620", 1.3, 2.6))), ["fsd:136629", "fsd:344149", "fsd:171996", "fsd:155620"], 9, 220, 0.85, "crash")
add("scrape_loop", "vehicle", "loop", lambda: loop(hp(mono(load("fsd:278138")), 120), 2.6, 0.4), "fsd:278138", 4, 70, 0.45)
add("scrape_short", "vehicle", "shot", lambda: cut("fsd:368258", 1.2, 3.2, low=120, b_fade=0.25), "fsd:368258", 4, 60, 0.45)
add("horn_small", "vehicle", "shot", lambda: cut("com:vwhorn", 0.6, 1.9, low=150, b_fade=0.05, below=30), "com:vwhorn", 8, 200, 0.6, "horn")
add("horn_mid", "vehicle", "shot", lambda: cut("fsd:118070", 0.3, 0.9, low=150, dn=10, below=35), "fsd:118070", 8, 200, 0.6, "horn")
add("horn_large", "vehicle", "shot", lambda: cut("fsd:118807", 0.1, 1.15, low=150, below=35), "fsd:118807", 8, 220, 0.6, "horn")
add("horn_bus", "vehicle", "shot", lambda: cut("com:bushorn", 0.38, 1.58, low=150, below=30), "com:bushorn", 10, 260, 0.6, "horn")
add("horn_moped", "vehicle", "shot", lambda: cut("fsd:198612", 0.55, 1.55, low=700, below=25), "fsd:198612", 6, 120, 0.45, "horn")
add("horn_loop", "vehicle", "loop", lambda: loop(hp(mono(load("fsd:54187", 1, 12)), 150), 2.0, 0.3), "fsd:54187", 8, 200, 0.5)
add("car_door_open", "vehicle", "shot", lambda: np.concatenate([cut("fsd:383748", 0, 0.14), cut("fsd:383748", 0.2, 0.64)]), "fsd:383748", 2, 30, 0.4)
add("car_door_close_1", "vehicle", "shot", lambda: cut("fsd:208695", 0.08, 0.62, hit=True), "fsd:208695", 2.5, 45, 0.5, "car_door_close")
add("car_door_close_2", "vehicle", "shot", lambda: cut("fsd:345066", 0.15, 1.0, hit=True), "fsd:345066", 2.5, 45, 0.5, "car_door_close")
add("indicator_tick", "vehicle", "shot", lambda: relay(0), "own", 1, 6, 0.25, "indicator")
add("indicator_tock", "vehicle", "shot", lambda: relay(1), "own", 1, 6, 0.25, "indicator")


# ---------------------------------------------------------------- bicycle, rail, boat
def ring(src, a, b, dn=14, low=700):
    return cut(src, a, b, low=low, dn=dn, b_fade=0.25, below=50)


# a man speaks in the first 8 s of this recording: keep clear of it
add("bicycle_chain", "vehicle", "loop", lambda: loop(hp(mono(load("fsd:328087", 9, 26)), 150), 6, 0.5), "fsd:328087", 2, 25, 0.3)
add("bicycle_freewheel", "vehicle", "loop", lambda: loop(hp(mono(load("fsd:274481")), 300), 1.6, 0.25), "fsd:274481", 2, 25, 0.3)
add("bicycle_freewheel_slowing", "vehicle", "shot", lambda: cut("fsd:156996", 6.0, 13.6, low=300, dn=8, a_fade=0.1, b_fade=1.0), "fsd:156996", 2, 25, 0.3)
add("bicycle_bell_1", "vehicle", "shot", lambda: ring("fsd:32320", 0.5, 3.0), "fsd:32320", 4, 90, 0.45, "bicycle_bell")
add("bicycle_bell_2", "vehicle", "shot", lambda: ring("fsd:134688", 1.9, 3.8), "fsd:134688", 4, 90, 0.45, "bicycle_bell")
add("bicycle_bell_3", "vehicle", "shot", lambda: ring("fsd:88528", 0.2, 1.4, dn=0), "fsd:88528", 4, 90, 0.45, "bicycle_bell")
add("tram_wheels", "vehicle", "loop", lambda: loop(hp(mono(load("com:tram2", 20, 105)), 30), 12, 1.0), "com:tram2", 10, 220, 0.6, made_for_ms=10)
add("tram_motor", "vehicle", "loop", lambda: loop(hp(mono(load("com:trammot", 20, 160)), 60), 10, 1.0), "com:trammot", 8, 150, 0.45)
add("tram_bell", "vehicle", "shot", lambda: tram_bell(), "own", 8, 220, 0.55)
add("tram_door", "vehicle", "shot", lambda: cut("com:tramdoor4", 0.4, 3.0, low=80, dn=8), "com:tramdoor4", 4, 45, 0.45, "tram_door")
add("tram_door_close", "vehicle", "shot", lambda: cut("com:tramdoor4", 5.0, 8.3, low=80, dn=8), "com:tramdoor4", 4, 45, 0.45, "tram_door")
add("tram_brake_hiss", "vehicle", "shot", lambda: cut("com:busdoor", 6.0, 8.4, low=250, b_fade=0.3), "com:busdoor", 6, 90, 0.4, "brake_hiss")
add("bus_door", "vehicle", "shot", lambda: cut("com:busdoor", 10.3, 14.4, low=80, b_fade=0.4), "com:busdoor", 5, 60, 0.45)
add("train_brake_hiss", "vehicle", "shot", lambda: cut("fsd:178900", 0.9, 4.8, low=200, dn=8, b_fade=0.8), "fsd:178900", 8, 140, 0.45, "brake_hiss")
add("train_pass", "vehicle", "shot", lambda: cut("fsd:26213", 0.3, 16.5, a_fade=1.5, b_fade=2.5, below=60), "fsd:26213", 15, 400, 0.7)
add("train_pass_long", "vehicle", "shot", lambda: cut("fsd:17204", 0.5, 20.5, a_fade=1.5, b_fade=3, below=60), "fsd:17204", 15, 400, 0.7, "train_pass")
add("train_brake", "vehicle", "shot", lambda: cut("fsd:87376", 2.0, 12.3, a_fade=0.8, b_fade=0.6, below=55), "fsd:87376", 12, 260, 0.6)
add("train_door_beeps", "vehicle", "shot", lambda: synth.train_door_beeps(8), "own", 4, 60, 0.35)
add("train_door", "vehicle", "shot", lambda: cut("fsd:110106", 2.1, 5.6, low=80, dn=8, b_fade=0.3), "fsd:110106", 4, 60, 0.45)
add("boat_rowing", "vehicle", "loop", lambda: loop(hp(denoise(mono(load("fsd:424785")), bg(mono(load("fsd:424785"))), 6), 80), 7.4, 0.5), "fsd:424785", 3, 45, 0.4)
add("boat_hull_water", "vehicle", "loop", lambda: loop(hp(mono(load("com:waves")), 60), 20, 1.0), "com:waves", 3, 45, 0.35)


def relay(k):
    """Flasher relay behind the dashboard: a dry click, the release a little lower."""
    v = [1, 0.8][k]
    return synth.mix([(0, 1, synth.tone([2350 * v, 3900 * v, 720 * v], [0.6, 0.35, 0.8], 0.05, [0.004, 0.003, 0.007], 0.0004)),
                      (0, 0.5, synth.noise_burst(0.02, 1200, 8000, 0.002, 80 + k)), (0.006, 0.25, synth.noise_burst(0.02, 900, 5000, 0.003, 84 + k))])


def tram_bell():
    """Two foot-gong strokes, as on German trams: short bright partials around 1.1 kHz."""
    s = lambda k: synth.mix([(0, 1, synth.tone([880 * k, 1126 * k, 2230 * k, 3410 * k, 4870 * k], [0.7, 1, 0.6, 0.35, 0.2], 1.6, [0.5, 0.42, 0.25, 0.14, 0.08], 0.001)),
                             (0, 0.4, synth.noise_burst(0.03, 1500, 9000, 0.004, 71))])
    return synth.mix([(0, 1, s(1)), (0.24, 0.9, s(1.002))])


# ---------------------------------------------------------------- footsteps
step_set("a", [("fsd:219673", 7, dict(gap=0.35, dur=0.3, low=70, dn=16))], "asphalt", "walk")
step_set("a", [("fsd:418545", 8, dict(gap=0.2, dur=0.17, low=60, dn=0))], "asphalt", "run", 0.6)
step_set("a", [("fsd:272380", 4, dict(gap=0.3, dur=0.32, low=70, dn=16)), ("fsd:272381", 3, dict(gap=0.3, dur=0.32, low=70, dn=16))], "paving", "walk")
step_set("a", [("fsd:257700", 8, dict(gap=0.2, dur=0.19, low=60, dn=8))], "paving", "run", 0.6)
step_set("a", [("fsd:364702", 7, dict(gap=0.4, dur=0.5, low=90, dn=10))], "gravel", "walk", 0.55)
step_set("a", [("fsd:174936", 8, dict(gap=0.2, dur=0.3, low=90, dn=0))], "gravel", "run", 0.65)
step_set("a", [("fsd:167157", 4, dict(gap=0.35, dur=0.45, low=60, dn=0)), ("fsd:413036", 2, dict(gap=0.35, dur=0.45, low=60, dn=8, drop=22))], "grass", "walk", 0.4)
step_set("a", [("fsd:426315", 8, dict(gap=0.2, dur=0.3, low=60, dn=6))], "grass", "run", 0.45)
step_set("a", [("fsd:264470", 7, dict(gap=0.25, dur=0.4, low=70, dn=6))], "forest_floor", "walk", 0.45)
step_set("a", [("fsd:427684", 7, dict(gap=0.25, dur=0.32, low=50, dn=6, drop=9))], "wood", "walk", 0.5)
step_set("a", [("fsd:392483", 7, dict(gap=0.2, dur=0.27, low=45, dn=0, drop=20))], "wood", "run", 0.6)
step_set("a", [("fsd:219303", 7, dict(gap=0.2, dur=0.36, low=60, dn=0, prefer=-5))], "metal", "walk", 0.45)
step_set("a", [("fsd:219303", 7, dict(gap=0.2, dur=0.3, low=60, dn=0, prefer=2))], "metal", "run", 0.6)
step_set("a", [("fsd:231852", 7, dict(gap=0.35, dur=0.36, low=80, dn=8, drop=9))], "snow", "walk", 0.45)


def quicker(y):
    """A walking step made into a running one: shorter tail, a dull push underneath."""
    n = min(len(y), int(0.26 * SR))
    y = fade(y[:n], 0.001, 0.12)
    t = np.arange(n) / SR
    return y + 0.35 * np.abs(y).max() * np.sin(2 * np.pi * 85 * t) * np.exp(-t / 0.03) * np.minimum(1, t / 0.004)


step_set("a", [("fsd:231852", 7, dict(gap=0.35, dur=0.36, low=80, dn=8, drop=9))], "snow", "run", 0.55, quicker)
add("jump_1", "footsteps", "step", lambda: layer((0, 0, cut("fsd:154757", 1.1, 1.5, low=120, dn=8, b_fade=0.15)), (0, -3, steps("fsd:418545", 8, 0.2, 0.17, 60, None, 0)[1])), ["fsd:154757", "fsd:418545"], 2, 25, 0.4, "jump")
add("jump_2", "footsteps", "step", lambda: layer((0, 0, cut("fsd:154757", 2.3, 2.7, low=120, dn=8, b_fade=0.15)), (0, -3, steps("fsd:418545", 8, 0.2, 0.17, 60, None, 0)[4])), ["fsd:154757", "fsd:418545"], 2, 25, 0.4, "jump")
add("landing_1", "footsteps", "step", lambda: cut("fsd:203086", 0.32, 0.62, low=40, below=60, b_fade=0.08), "fsd:203086", 2, 35, 0.65, "landing")
add("landing_2", "footsteps", "step", lambda: cut("fsd:203086", 1.38, 1.7, low=40, below=60, b_fade=0.08), "fsd:203086", 2, 35, 0.65, "landing")
for k, (a, b) in enumerate([(0.9, 1.6), (1.7, 2.4), (2.6, 3.4)]):
    add(f"cloth_{k + 1}", "footsteps", "step", lambda a=a, b=b: cut("fsd:154757", a, b, low=150, dn=10, a_fade=0.06, b_fade=0.2), "fsd:154757", 1, 8, 0.2, "cloth")


# ---------------------------------------------------------------- places: beds
def st(x):
    return x if x.ndim == 2 else np.stack([x, x], 1)


def widen(x, seed=3):
    """Mono recording to a wide bed: the second channel is the same loop half a turn later."""
    x = mono(x)
    return np.stack([x, np.roll(x, len(x) // 2)], 1)


def air(s, points, seed, depth=2.5):
    return synth.shaped_noise(s, points, seed, True) * np.stack([synth.wander(s, 0.25, depth, seed + 1), synth.wander(s, 0.25, depth, seed + 2)], 1)


def bedloop(src, s, a=None, b=None, low=40, xf=3.0, high=None):
    x = load(src, a, b)
    x = hp(x, low)
    if high:
        x = lp(x, high)
    y = loop(x, s, xf)
    return y if y.ndim == 2 else widen(y)


def quilt(src, s, a=None, b=None, low=40, chunk=6.0, xf=2.0, seed=1):
    """Long bed from a short even recording: overlapping pieces from changing places, laid on a circle."""
    x = hp(load(src, a, b), low)
    x = x if x.ndim == 2 else np.stack([x, np.roll(x, len(x) // 2)], 1)
    rng = np.random.default_rng(seed)
    k = int(round(s / (chunk - xf)))
    n, hop, f = int(s * SR), s / k, int(xf * SR)
    m = int(hop * SR) + f
    w = np.ones(m)
    w[:f] = np.sin(np.linspace(0, np.pi / 2, f))
    w[-f:] = np.cos(np.linspace(0, np.pi / 2, f))
    y, last = np.zeros((n, 2)), -1e9
    room = len(x) - m
    for i in range(k):
        for _ in range(20):
            at = int(rng.integers(0, max(1, room)))
            if abs(at - last) > room * 0.25:
                break
        last = at
        y[(int(i * hop * SR) + np.arange(m)) % n] += x[at:at + m] * w[:, None]
    return y


def scatter(base, calls, seed):
    """Lays single calls on a looping bed: (samples, level dB under the bed's own level +, count, treble limit)."""
    rng = np.random.default_rng(seed)
    n = len(base)
    y = base.copy()
    for x, gain, count, top in calls:
        for i in range(count):
            z = lp(x, top * rng.uniform(0.7, 1.1)) * 10 ** ((gain + rng.uniform(-7, 0)) / 20) / (np.abs(x).max() + 1e-9)
            p = rng.uniform(0.15, 0.85)
            at = int((i + rng.uniform(0.1, 0.9)) * n / count)
            idx = (at + np.arange(len(z))) % n
            y[idx, 0] += z * np.cos(p * np.pi / 2)
            y[idx, 1] += z * np.sin(p * np.pi / 2)
    return y


CITY_FAR = [(30, -10), (60, -2), (120, 0), (300, -8), (700, -16), (2000, -32), (8000, -58)]


def night_quiet():
    """A town asleep: a far breath of streets, nothing near."""
    return air(60, [(60, -9), (120, -2), (250, 0), (600, -5), (1500, -14), (4000, -28), (10000, -48)], 111, 4)


def snow_air():
    return air(40, [(30, -8), (60, 0), (110, -3), (220, -14), (600, -30), (3000, -48), (9000, -58)], 121, 3)


bed = functools.partial(add, group="place", kind="bed", ref=None, far=None)
bed("bed_birds_spring", make=lambda: bedloop("com:forest", 60, 5, None, 150, 4), src="com:forest", volume=0.35, season="spring", time="day")
bed("bed_birds_summer", make=lambda: bedloop("com:foret", 48, 1, 53.8, 120, 4), src="com:foret", volume=0.3, season="summer", time="day")
bed("bed_sparrows", make=lambda: bedloop("com:sparrow", 45, 5, None, 150, 4), src="com:sparrow", volume=0.3, season="summer", time="morning")
bed("bed_city_spring", make=lambda: bedloop("com:berlin", 60, 5, None, 60, 4), src="com:berlin", volume=0.35, season="spring", time="day")
bed("bed_night", make=night_quiet, src="own", volume=0.3, season="any", time="night")
bed("bed_night_road", make=lambda: loop(hp(load("com:night", 604, 680), 40), 60, 4, start=2), src="com:night", volume=0.25, season="any", time="night")
bed("bed_wind_bare", make=lambda: quilt("fsd:424740", 36, 0.8, 16.0, 60), src="fsd:424740", volume=0.3, season="winter", time="any")
bed("bed_wind_leaves", make=lambda: quilt("fsd:319700", 36, 0.3, 13.6, 80), src="fsd:319700", volume=0.3, season="summer", time="any")
bed("bed_pond", make=lambda: quilt("fsd:364694", 34, 0.3, 21.3, 80), src="fsd:364694", volume=0.3, season="any", time="any")
bed("bed_river", make=lambda: quilt("fsd:402993", 36, 0.3, 29, 40), src="fsd:402993", volume=0.3, season="any", time="any")
bed("bed_motorway", make=lambda: bedloop("com:a6", 45, 5, None, 35, 4), src="com:a6", volume=0.3, season="any", time="any")
bed("bed_rain_light", make=lambda: quilt("fsd:157433", 34, 0.3, 24.2, 60), src="fsd:157433", volume=0.35, season="any", time="any", weather="rain")
bed("bed_rain_trees", make=lambda: bedloop("com:rainforest", 45, 5, 60, 150, 4), src="com:rainforest", volume=0.35, season="summer", time="any", weather="rain")
bed("bed_snow_air", make=snow_air, src="own", volume=0.25, season="winter", time="any", weather="snow")
add("playground_far", "place", "loop", lambda: loop(hp(lp(mono(load("fsd:84359")), 5000), 200), 16, 2.5), "fsd:84359", 25, 180, 0.35)
add("kiosk_fridge", "place", "loop", lambda: loop(hp(mono(load("com:fridge")), 45), 12, 1.5), "com:fridge", 1.5, 12, 0.3)

# ---------------------------------------------------------------- places: one-shots
P = functools.partial(add, group="place", kind="shot")
P("church_bell_1", make=lambda: cut("fsd:321628", 0.0, 10.5, low=100, dn=14, b_fade=3), src="fsd:321628", ref=30, far=900, volume=0.55, family="church_bell")
P("church_bell_2", make=lambda: cut("fsd:336830", 0.0, 13.0, low=100, dn=8, b_fade=4), src="fsd:336830", ref=30, far=900, volume=0.55, family="church_bell")
P("church_bell_peal", make=lambda: cut("fsd:341866", 1.9, 18.4, low=60, b_fade=2, below=60), src="fsd:341866", ref=30, far=900, volume=0.6)
for k, (a, b) in enumerate([(1.1, 2.6), (5.7, 7.3), (11.8, 13.6)]):
    P(f"dog_near_{k + 1}", make=lambda a=a, b=b: cut("fsd:379170", a, b, low=150, dn=10, b_fade=0.1, hit=True), src="fsd:379170", ref=6, far=160, volume=0.5, family="dog_near")
P("dog_far_1", make=lambda: cut("fsd:379181", 0.9, 2.6, low=200, dn=14, b_fade=0.3), src="fsd:379181", ref=25, far=400, volume=0.4, family="dog_far")
P("dog_far_2", make=lambda: synth.distance(cut("fsd:274471", 0.5, 2.9, low=200, dn=8), 1500, echo=0.5), src="fsd:274471", ref=25, far=400, volume=0.4, family="dog_far")
P("crow_1", make=lambda: cut("fsd:418181", 0.5, 2.6, low=400, dn=12, b_fade=0.1), src="fsd:418181", ref=10, far=250, volume=0.45, family="crow")
P("crow_2", make=lambda: cut("fsd:418181", 6.0, 7.5, low=400, dn=12, b_fade=0.1), src="fsd:418181", ref=10, far=250, volume=0.45, family="crow")
P("crow_3", make=lambda: cut("fsd:361470", 0, 0.45, low=400), src="fsd:361470", ref=10, far=250, volume=0.45, family="crow")
P("owl", make=lambda: cut("fsd:415153", 0.3, 5.6, low=350, dn=12, b_fade=0.3), src="fsd:415153", ref=15, far=300, volume=0.35)
P("pigeon_coo", make=lambda: cut("fsd:319512", 0.8, 6.3, low=200, dn=8, b_fade=0.15), src="fsd:319512", ref=6, far=90, volume=0.35)
P("pigeons_take_off", make=lambda: cut("fsd:104954", 0, 2.4, low=200, dn=6, b_fade=0.5), src="fsd:104954", ref=4, far=60, volume=0.45)
P("ball_kick_1", make=lambda: kick(0), src="own", ref=4, far=90, volume=0.5, family="ball_kick")
P("ball_kick_2", make=lambda: kick(1), src="own", ref=4, far=90, volume=0.5, family="ball_kick")
P("bottle_clink_1", make=lambda: cut("fsd:210241", 0, 1.0, low=300, b_fade=0.3), src="fsd:210241", ref=2, far=30, volume=0.35, family="bottle_clink")
P("bottle_clink_2", make=lambda: cut("fsd:271655", 0.45, 1.5, low=500, dn=16, b_fade=0.3), src="fsd:271655", ref=2, far=30, volume=0.35, family="bottle_clink")
P("bottle_crate", make=lambda: crate(), src=["fsd:209979", "fsd:369710"], ref=2.5, far=40, volume=0.45)
P("shop_door_bell", make=lambda: cut("fsd:397621", 0, 4.4, low=300, b_fade=1.2), src="fsd:397621", ref=2.5, far=30, volume=0.4)
P("till", make=lambda: cut("com:till1", 10.3, 14.6, low=150, dn=8, b_fade=0.2), src="com:till1", ref=1.5, far=15, volume=0.35)
P("till_keys", make=lambda: cut("com:till1", 6.4, 10.3, low=250, dn=10, b_fade=0.1), src="com:till1", ref=1.5, far=15, volume=0.3)
P("till_drawer", make=lambda: cut("fsd:202531", 0.9, 2.3, low=100, dn=6), src="fsd:202531", ref=1.5, far=18, volume=0.4)
P("coins_1", make=lambda: cut("fsd:162192", 0, 1.0, low=300), src="fsd:162192", ref=1.5, far=15, volume=0.35, family="coins")
P("coins_2", make=lambda: cut("fsd:154410", 1.7, 2.7, low=300, dn=10), src="fsd:154410", ref=1.5, far=15, volume=0.35, family="coins")
P("bicycle_passing", make=lambda: cut("fsd:327906", 3.4, 7.6, low=300, a_fade=0.4, b_fade=0.8), src="fsd:327906", ref=3, far=40, volume=0.35)
P("siren_far", make=lambda: fade(synth.distance(synth.martinshorn(6), 1500, echo=0.45), 1.5, 3), src="own", ref=60, far=1200, volume=0.35)
P("siren_near", make=lambda: cut("com:siren", 0.8, 14.8, low=250, a_fade=0.3, b_fade=1.0), src="com:siren", ref=15, far=700, volume=0.55)
P("fireworks_far_1", make=lambda: cut("fsd:161678", 0.3, 9.8, low=35, a_fade=0.1, b_fade=1.5), src="fsd:161678", ref=60, far=1500, volume=0.5, family="fireworks_far")
P("fireworks_far_2", make=lambda: cut("fsd:161683", 0.3, 7.5, low=35, a_fade=0.1, b_fade=1.0), src="fsd:161683", ref=60, far=1500, volume=0.5, family="fireworks_far")
P("fireworks_far_3", make=lambda: lp(cut("com:fireworks", 46, 58, low=40, a_fade=0.2, b_fade=2), 2500), src="com:fireworks", ref=60, far=1500, volume=0.5, family="fireworks_far")
P("school_bell", make=lambda: cut("fsd:323238", 3.6, 9.8, low=200, a_fade=0.004, b_fade=1.0), src="fsd:323238", ref=15, far=250, volume=0.5)


def kick(k):
    """Leather ball: a dull push, a short slap."""
    v = [1, 0.92][k]
    body = synth.tone([92 * v, 141 * v, 231 * v], [1, 0.7, 0.35], 0.25, [0.045, 0.03, 0.016], 0.0015)
    return synth.mix([(0, 1, body), (0, 0.55, synth.noise_burst(0.08, 350, 3200, 0.009, 90 + k)), (0.002, 0.12, synth.noise_burst(0.12, 1500, 7000, 0.03, 95 + k))])


def crate():
    c = cut("fsd:209979", 1.2, 5.5, low=250, dn=8)
    return layer((0, -3, cut("fsd:369710", 0, 0.5)), (0.01, 0, fade(c[: int(1.3 * SR)], 0.002, 0.4)))


# ---------------------------------------------------------------- interface and arcade
U = functools.partial(add, group="interface", kind="ui", ref=None, far=None)
for k in range(3):
    U(f"ui_click_{k + 1}", make=lambda k=k: synth.ui_click(k), src="own", volume=0.3, family="ui_click")
U("ui_confirm", make=synth.ui_confirm, src="own", volume=0.4)
U("ui_back", make=synth.ui_back, src="own", volume=0.35)
U("ui_deny", make=synth.ui_deny, src="own", volume=0.35)
U("money_gained", make=lambda: layer((0, 0, cut("fsd:154410", 1.7, 2.6, low=400, dn=12)), (0.05, -4, synth.ui_confirm())), src=["fsd:154410", "own"], volume=0.45)
U("money_spent", make=lambda: layer((0, 0, cut("fsd:162192", 1.0, 1.5, low=400, b_fade=0.12)), (0.04, -7, synth.ui_back())), src=["fsd:162192", "own"], volume=0.4)
U("mission_start", make=synth.mission_start, src="own", volume=0.5)
U("mission_done", make=synth.mission_done, src="own", volume=0.5)
U("mission_failed", make=synth.mission_failed, src="own", volume=0.45)
A = functools.partial(add, group="interface", kind="shot")
for k in range(3):
    A(f"air_rifle_{k + 1}", make=lambda k=k: synth.air_rifle(k), src="own", ref=3, far=80, volume=0.5, family="air_rifle")
A("pellet_glass", make=lambda: cut("fsd:978", 0, 0.9, low=300, b_fade=0.2), src="fsd:978", ref=3, far=50, volume=0.45)
A("pellet_metal", make=lambda: cut("fsd:96134", 0, 0.3, low=250, b_fade=0.08, hit=True), src="fsd:96134", ref=3, far=50, volume=0.45)
A("pellet_wood_1", make=lambda: cut("fsd:186401", 0, 0.4), src="fsd:186401", ref=3, far=40, volume=0.45, family="pellet_wood")
A("pellet_wood_2", make=lambda: cut("fsd:186405", 0, 0.4), src="fsd:186405", ref=3, far=40, volume=0.45, family="pellet_wood")
A("lamp_break_1", make=lambda: cut("fsd:171994", 0.15, 1.3, low=250, dn=10, b_fade=0.3), src="fsd:171994", ref=4, far=80, volume=0.55, family="lamp_break")
A("lamp_break_2", make=lambda: cut("fsd:171998", 0.25, 1.5, low=250, dn=12, b_fade=0.4), src="fsd:171998", ref=4, far=80, volume=0.55, family="lamp_break")
A("lamp_break_3", make=lambda: cut("fsd:97669", 0.2, 1.2, low=250, dn=8, b_fade=0.3), src="fsd:97669", ref=4, far=80, volume=0.55, family="lamp_break")
A("window_break", make=lambda: cut("fsd:112213", 0.4, 2.9, low=80, b_fade=0.4), src="fsd:112213", ref=5, far=120, volume=0.6)
A("snowball_throw", make=lambda: cut("fsd:268227", 0.25, 0.9, low=200, dn=14, a_fade=0.03, b_fade=0.2), src="fsd:268227", ref=2, far=25, volume=0.35)
for k, (a, b) in enumerate([(1.4, 2.1), (2.4, 3.2), (0.25, 1.0)]):
    A(f"snowball_hit_{k + 1}", make=lambda a=a, b=b: snowhit(a, b), src=["fsd:65925", "fsd:231852"], ref=3, far=40, volume=0.45, family="snowball_hit")


def snowhit(a, b):
    crunch = steps("fsd:231852", 7, 0.35, 0.36, 80, None, 8, drop=9)[2]
    return layer((0, 0, cut("fsd:65925", a, b, dn=6, b_fade=0.2)), (0.003, -5, fade(crunch[: int(0.16 * SR)], 0.001, 0.1)))


import recipes_ambient  # noqa: E402  the world around: rain, wind, birds, thunder, town, night
