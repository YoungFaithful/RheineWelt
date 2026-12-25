"""Engine loops at fixed revs from recordings that rev up and down.

1. `track` follows the firing frequency through the recording.
2. `rev_loop` collects single firing periods recorded near the wanted revs (the real timbre at
   that speed) and lays them on an exact grid that closes on itself (pitch-synchronous
   overlap-add). The result holds one speed exactly and has no join.
"""
import numpy as np
from scipy import signal as S
import dsp

SR = dsp.SR
HOP = 0.04


def track(x, lo, hi, win=0.25, jump=0.06, harmonics=10):
    """Firing frequency (Hz) every HOP seconds, and how clear it is."""
    m = S.decimate(dsp.hp(dsp.mono(x), 25), 8)
    sr = SR // 8
    n, h, nfft = int(win * sr), int(HOP * sr), 16384
    fs = np.exp(np.linspace(np.log(lo), np.log(hi), 220))
    w = np.hanning(n)
    frames = np.array([m[i:i + n] * w for i in range(0, len(m) - n, h)])
    M = np.abs(np.fft.rfft(frames, nfft))
    fr = np.fft.rfftfreq(nfft, 1 / sr)
    from scipy.ndimage import uniform_filter1d
    M = np.sqrt(M / (uniform_filter1d(M, int(150 / (fr[1])), axis=1) + 1e-9))
    sal = np.zeros((len(M), len(fs)))
    for j, f in enumerate(fs):
        k = np.arange(1, harmonics + 1)
        k = k[k * f < 1800]
        on = M[:, np.round(k * f / fr[1]).astype(int)]
        off = M[:, np.round((k - 0.5) * f / fr[1]).astype(int)]
        wt = k ** -0.4
        sal[:, j] = ((on - 0.8 * off) * wt).sum(1) / wt.sum()
    step = np.log(fs[1] / fs[0])
    r = max(1, int(jump / step))
    cost = -(np.abs(np.arange(-r, r + 1)) / r) * 0.12
    D = sal[0].copy()
    B = np.zeros(sal.shape, int)
    for i in range(1, len(sal)):
        c = np.stack([np.roll(D, s) + cost[s + r] for s in range(-r, r + 1)])
        for s in range(-r, r + 1):
            if s > 0: c[s + r, :s] = -1e9
            if s < 0: c[s + r, s:] = -1e9
        b = c.argmax(0)
        B[i] = np.arange(len(fs)) - (b - r)
        D = c.max(0) + sal[i]
    p = [int(D.argmax())]
    for i in range(len(sal) - 1, 0, -1):
        p.append(int(B[i][p[-1]]))
    p = np.array(p[::-1])
    return fs[p], sal[np.arange(len(p)), p]


def marks(m, f0, i0, i1):
    """Sample positions one firing period apart, each lined up with the one before by its wave."""
    t = int(i0 * HOP * SR)
    out, ref = [], None
    end = int(i1 * HOP * SR)
    while t < end:
        T = SR / f0[min(len(f0) - 1, int(t / SR / HOP))]
        n = int(T)
        if ref is not None:
            r = int(0.18 * T)
            seg = m[t - n // 2 - r: t + n // 2 + r]
            if len(seg) < 2 * (n // 2) + 2 * r or t - n // 2 - r < 0:
                break
            q = ref if len(ref) == 2 * (n // 2) else S.resample(ref, 2 * (n // 2))
            c = S.correlate(seg, q, "valid")
            t = t - r + int(c.argmax())
        g = m[max(0, t - n // 2): t + n // 2]
        if len(g) == 2 * (n // 2):
            ref = g if ref is None or len(ref) != len(g) else 0.6 * ref + 0.4 * g
            out.append((t, T))
        t += n
    return out


def rev_loop(x, target, f0, clear, seconds=3.0, spread=0.14, group=4, seed=1, minrun=8):
    """Loop whose firing frequency is exactly `target` Hz (rounded to whole periods)."""
    m = dsp.lp(dsp.mono(x), 2500)
    y = dsp.mono(x)
    ok = np.abs(np.log(f0 / target)) < spread
    ok &= clear > np.percentile(clear, 25)
    runs, i = [], 0
    while i < len(ok):
        if ok[i]:
            j = i
            while j < len(ok) and ok[j]:
                j += 1
            mk = marks(m, f0, i, j)
            if len(mk) >= minrun:
                runs.append(mk)
            i = j
        else:
            i += 1
    n = int(round(seconds * target / group)) * group
    L = int(round(n * SR / target))
    out = np.zeros(L)
    have = sum(len(r) for r in runs)
    if not have:
        raise ValueError(f"no material near {target:.1f} Hz")
    rng = np.random.default_rng(seed)
    # pieces whose treble differs much from the rest come from another situation: leave them out
    top = dsp.hp(y, 1200)
    pieces = [r[a:a + group * 4] for r in runs for a in range(0, len(r) - group + 1, group * 4)]
    tr = np.array([10 * np.log10(np.mean(top[p[0][0]:p[-1][0] + 1] ** 2) / (np.mean(y[p[0][0]:p[-1][0] + 1] ** 2) + 1e-12) + 1e-9) for p in pieces])
    kept = [p for p, v in zip(pieces, tr) if abs(v - np.median(tr)) < 3.5]
    order = []
    pool = []
    while len(order) < n:
        if not pool:
            pool = list(kept)
            rng.shuffle(pool)
        order += pool.pop()
    order = order[:n]
    # even out the level of the grains, keep a third of the natural variation
    lev = np.array([np.sqrt((y[t - int(T): t + int(T)] ** 2).mean()) + 1e-9 for t, T in order])
    gain = (np.median(lev) / lev) ** 0.7
    for k, (t, T) in enumerate(order):
        h = int(min(T, 1.25 * SR / target))
        g = y[max(0, t - h): t + h]
        if len(g) < 2 * h:
            continue
        g = g * np.hanning(2 * h) * gain[k]
        at = int(round(k * L / n)) - h
        np.add.at(out, (at + np.arange(2 * h)) % L, g)
    return out, n * SR / L, have
