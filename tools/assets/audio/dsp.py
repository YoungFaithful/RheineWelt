"""Small audio toolbox: filters, loudness, trimming, seamless loops, sheets. 48 kHz float, shape (n,) or (n, 2)."""
import numpy as np
from math import gcd
from scipy import signal as S

SR = 48000
EPS = 1e-12


def db(x):
    return 20 * np.log10(np.maximum(np.abs(x), EPS))


def mono(x):
    return x if x.ndim == 1 else x.mean(axis=1)


def resample(x, sr_in, sr_out=SR):
    if sr_in == sr_out:
        return x
    g = gcd(int(sr_in), int(sr_out))
    return S.resample_poly(x, int(sr_out) // g, int(sr_in) // g, axis=0)


def hp(x, f, order=2):
    return S.sosfiltfilt(S.butter(order, f, "high", fs=SR, output="sos"), x, axis=0)


def lp(x, f, order=2):
    return S.sosfiltfilt(S.butter(order, f, "low", fs=SR, output="sos"), x, axis=0)


def bp(x, a, b, order=2):
    return S.sosfiltfilt(S.butter(order, [a, b], "band", fs=SR, output="sos"), x, axis=0)


def bell(x, f, gain, q=1.0):
    """Peaking filter, gain in dB."""
    a = 10 ** (gain / 40)
    w = 2 * np.pi * f / SR
    al = np.sin(w) / (2 * q)
    b = [1 + al * a, -2 * np.cos(w), 1 - al * a]
    c = [1 + al / a, -2 * np.cos(w), 1 - al / a]
    return S.lfilter(np.array(b) / c[0], np.array(c) / c[0], x, axis=0)


# K-weighting (ITU-R BS.1770), coefficients for 48 kHz
_K = np.array([
    [1.53512485958697, -2.69169618940638, 1.19839281085285, 1, -1.69065929318241, 0.73248077421585],
    [1.0, -2.0, 1.0, 1, -1.99004745483398, 0.99007225036621],
])


def klevels(x, win=0.4, hop=0.1):
    """K-weighted level of each window, LKFS."""
    y = S.sosfilt(_K, x, axis=0) ** 2
    e = y if y.ndim == 1 else y.sum(axis=1)
    n = max(1, int(win * SR))
    if len(e) < n:
        e = np.pad(e, (0, n - len(e)))
    c = np.concatenate([[0], np.cumsum(e)])
    i = np.arange(0, len(e) - n + 1, max(1, int(hop * SR)))
    return -0.691 + 10 * np.log10(np.maximum((c[i + n] - c[i]) / n, EPS))


def lufs(x):
    """Integrated loudness with the two gates of BS.1770."""
    l = klevels(x)
    l = l[l > -70]
    if not len(l):
        return -99.0
    p = 10 ** (l / 10)
    keep = l > 10 * np.log10(p.mean()) - 10
    return float(10 * np.log10(p[keep].mean()))


def peak100(x):
    """Loudest 100 ms, K-weighted: the loudness measure for one-shots."""
    return float(klevels(x, 0.1, 0.01).max())


def true_peak(x):
    return float(db(np.max(np.abs(S.resample_poly(x, 4, 1, axis=0)))))


def limit(x, ceiling=-1.5, look=0.003, release=0.06):
    """Look-ahead peak limiter."""
    c = 10 ** (ceiling / 20)
    a = np.abs(x) if x.ndim == 1 else np.abs(x).max(axis=1)
    if a.max() <= c:
        return x
    need = np.minimum(1, c / np.maximum(a, EPS))
    n = int(look * SR)
    from scipy.ndimage import minimum_filter1d, uniform_filter1d
    g = minimum_filter1d(need, 2 * n + 1)
    r = np.exp(-1 / (release * SR))
    for i in range(1, len(g)):
        if g[i] > g[i - 1]:
            g[i] = 1 - (1 - g[i - 1]) * r if 1 - (1 - g[i - 1]) * r < g[i] else g[i]
    g = np.minimum(uniform_filter1d(g, n), need)
    return x * (g if x.ndim == 1 else g[:, None])


def fade(x, a=0.003, b=0.02):
    x = x.copy()
    na, nb = min(int(a * SR), len(x) // 2), min(int(b * SR), len(x) // 2)
    fa, fb = np.sin(np.linspace(0, np.pi / 2, na)) ** 2, np.cos(np.linspace(0, np.pi / 2, nb)) ** 2
    if x.ndim == 2:
        fa, fb = fa[:, None], fb[:, None]
    if na:
        x[:na] *= fa
    if nb:
        x[-nb:] *= fb
    return x


def env(x, win=0.01):
    from scipy.ndimage import uniform_filter1d
    return np.sqrt(np.maximum(uniform_filter1d(mono(x) ** 2, max(1, int(win * SR))), 0))


def trim(x, below=45, pre=0.004, post=0.03):
    """Cuts silence: everything before/after the first/last point within `below` dB of the peak."""
    e = db(env(x, 0.005))
    i = np.flatnonzero(e > e.max() - below)
    return x[max(0, i[0] - int(pre * SR)): min(len(x), i[-1] + int(post * SR))]


def onsets(x, gap=0.2, drop=16, rise=9):
    """Starts of separate events, seconds."""
    e = db(env(hp(mono(x), 80), 0.008))
    hop = int(0.002 * SR)
    e = e[::hop]
    top = np.percentile(e, 99)
    out, last = [], -9.0
    w = int(0.03 / 0.002)
    for i in range(w, len(e)):
        t = i * 0.002
        if e[i] > top - drop and e[i] - e[i - w:i].min() > rise and t - last > gap:
            out.append(t - 0.012)
            last = t
    return out


def denoise(x, noise, amount=12.0, n=2048):
    """Spectral gate; `noise` is a stretch that holds only the background."""
    if x.ndim == 2:
        return np.stack([denoise(x[:, c], noise[:, c] if noise.ndim == 2 else noise, amount, n) for c in range(2)], 1)
    kw = dict(fs=SR, nperseg=n, noverlap=n * 3 // 4)
    if len(noise) < n * 2:
        noise = np.tile(noise, int(np.ceil(n * 2 / max(1, len(noise)))))
    _, _, N = S.stft(noise, **kw)
    ref = np.sqrt((np.abs(N) ** 2).mean(axis=1))[:, None] * 1.6
    _, _, X = S.stft(x, **kw)
    m = np.abs(X)
    floor = 10 ** (-amount / 20)
    g = np.clip(1 - (ref / np.maximum(m, EPS)) ** 2, 0, 1) ** 0.5
    from scipy.ndimage import uniform_filter
    g = floor + (1 - floor) * uniform_filter(g, (3, 3))
    _, y = S.istft(X * g, **kw)
    return y[: len(x)] if len(y) >= len(x) else np.pad(y, (0, len(x) - len(y)))


def loop(x, length, xfade=0.5, search=True, start=None):
    """Cuts `length` seconds that repeat without a seam: the material after the end is faded
    over the beginning, so the last sample runs into the first. Picks the most even stretch."""
    n, f = int(length * SR), int(xfade * SR)
    m = mono(x)
    if len(x) < n + f:
        n = len(x) - f
    best, at = None, 0
    if start is not None:
        at = int(start * SR)
    elif search and len(x) > n + f:
        e = klevels(m, 0.2, 0.05)
        k = int((n + f) / SR / 0.05) - 3
        for i in range(0, max(1, len(e) - k), 2):
            w = e[i:i + k]
            half = len(w) // 4
            s = w.std() + 0.5 * abs(w[:half].mean() - w[-half:].mean()) + 0.25 * (w.max() - np.median(w))
            if best is None or s < best:
                best, at = s, int(i * 0.05 * SR)
        at = min(at, len(x) - n - f)
    y = x[at:at + n].copy()
    tail = x[at + n:at + n + f]
    head = y[:f]
    # equal power when the two ends are unrelated, equal gain when they are alike
    c = float(np.sum(mono(head) * mono(tail)) / (np.sqrt(np.sum(mono(head) ** 2) * np.sum(mono(tail) ** 2)) + EPS))
    c = max(0.0, c)
    t = np.linspace(0, 1, f, endpoint=False)
    a, b = np.sin(t * np.pi / 2), np.cos(t * np.pi / 2)
    norm = np.sqrt(a * a + b * b + 2 * c * a * b)
    a, b = a / norm, b / norm
    if x.ndim == 2:
        a, b = a[:, None], b[:, None]
    y[:f] = head * a + tail * b
    return y


def periodic_loop(x, length, period_hint, xfade_periods=4):
    """Loop for a strongly periodic sound: the length is tuned so that the wave lines up at the join."""
    f = int(xfade_periods * period_hint * SR)
    n0 = int(length * SR)
    m = mono(x)
    ref = m[:f]
    best = max(range(n0 - int(period_hint * SR), min(n0 + int(period_hint * SR), len(m) - f)),
               key=lambda n: float(np.dot(ref, m[n:n + f]) / (np.linalg.norm(m[n:n + f]) + EPS)))
    return loop(x[: best + f], best / SR, f / SR, start=0)


def seam(x):
    """How far the join of the loop stands out: step at the join against the usual steps (1 = unremarkable),
    and the level difference of the 50 ms before and after it in dB."""
    m = mono(x)
    d = np.abs(np.diff(np.concatenate([m[-4800:], m[:4800]]), 2))
    j = d[4796:4801].max()
    step = float(j / (np.percentile(d, 99.5) + EPS))
    a, b = m[-2400:], m[:2400]
    lv = db(np.sqrt((b ** 2).mean())) - db(np.sqrt((a ** 2).mean()))
    win = np.array([db(np.sqrt((m[i:i + 2400] ** 2).mean())) for i in range(0, len(m) - 2400, 2400)])
    usual = np.percentile(np.abs(np.diff(win)), 95) if len(win) > 3 else 6.0
    return step, float(lv), float(usual)


def clipped(x):
    """Share of samples sitting in flat tops."""
    m = np.abs(mono(x))
    p = m.max()
    flat = (m > 0.985 * p) & (np.abs(np.diff(m, prepend=0)) < 1e-4 * p)
    return float(flat.mean())


def noise_floor(x):
    return float(np.percentile(klevels(x, 0.05, 0.02), 5))


def centroid(x):
    f, p = S.welch(mono(x), SR, nperseg=min(4096, len(x)))
    return float((f * p).sum() / (p.sum() + EPS))
