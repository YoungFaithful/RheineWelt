"""Sounds made from nothing: tyre noise, signals, interface tones, a spring air rifle."""
import numpy as np
from scipy import signal as S
import dsp

SR = dsp.SR


def shaped_noise(seconds, points, seed, stereo=False):
    """Noise with a given spectrum [(Hz, dB) ...] that repeats exactly after `seconds`."""
    n = int(seconds * SR)
    rng = np.random.default_rng(seed)
    f = np.fft.rfftfreq(n, 1 / SR)
    fx, gx = np.log(np.array([p[0] for p in points])), np.array([p[1] for p in points], float)
    a = 10 ** (np.interp(np.log(np.maximum(f, 1)), fx, gx) / 20)
    a[f < 18] = 0

    def one():
        return np.fft.irfft(a * (rng.normal(size=len(f)) + 1j * rng.normal(size=len(f))), n)
    y = np.stack([one(), one()], 1) if stereo else one()
    return y / np.abs(y).max()


def wander(seconds, rate, depth, seed):
    """Slow random gain around 1 that repeats exactly after `seconds`."""
    n = int(seconds * SR)
    rng = np.random.default_rng(seed)
    k = np.arange(1, max(2, int(rate * seconds)) + 1)
    c = (rng.normal(size=len(k)) + 1j * rng.normal(size=len(k))) / np.sqrt(k)
    sp = np.zeros(n // 2 + 1, complex)
    sp[k] = c
    y = np.fft.irfft(sp, n)
    return 10 ** (depth * y / (np.abs(y).max() + 1e-9) / 20)


def grains(seconds, per_second, f_lo, f_hi, decay, seed, spread_db=18):
    """Many small knocks on a circle: gravel, setts, crunch."""
    n = int(seconds * SR)
    rng = np.random.default_rng(seed)
    out = np.zeros(n)
    for _ in range(int(per_second * seconds)):
        f = np.exp(rng.uniform(np.log(f_lo), np.log(f_hi)))
        d = decay * rng.uniform(0.5, 1.6) * (f_lo / f) ** 0.35
        m = int(min(0.12, d * 6) * SR)
        t = np.arange(m) / SR
        g = np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / d) + 0.6 * rng.normal(size=m) * np.exp(-t / (d * 0.4))
        g *= 10 ** (-rng.uniform(0, spread_db) / 20) * np.minimum(1, t / 0.0006)
        at = rng.integers(n)
        out[(at + np.arange(m)) % n] += g
    return out / np.abs(out).max()


def tyre_asphalt(s=4.0):
    y = shaped_noise(s, [(40, -26), (90, -12), (200, -8), (500, -3), (900, 0), (1400, -5), (2500, -14), (6000, -28), (16000, -46)], 11)
    return y * wander(s, 6, 1.6, 12)


def tyre_cobbles(s=4.0, rate=26):
    """Setts at walking-car speed: a knock per stone row, uneven, over a low rumble."""
    n = int(s * SR)
    rng = np.random.default_rng(21)
    k = int(rate * s)
    y = np.zeros(n)
    for i in range(k):
        at = int((i + rng.normal(0, 0.13)) * n / k)
        for f, d, a in ((62, 0.03, 1.0), (118, 0.022, 0.8), (260, 0.012, 0.5), (700, 0.005, 0.3), (1500, 0.003, 0.14)):
            m = int(d * 6 * SR)
            t = np.arange(m) / SR
            g = np.sin(2 * np.pi * f * rng.uniform(0.9, 1.1) * t + rng.uniform(0, 6.28)) * np.exp(-t / d) * np.minimum(1, t / 0.001)
            y[(at + np.arange(m)) % n] += a * g * 10 ** (rng.normal(0, 2.5) / 20)
    y /= np.abs(y).max()
    return y + 0.35 * shaped_noise(s, [(40, -6), (120, 0), (400, -6), (900, -9), (2500, -22), (8000, -40)], 22)


def tyre_gravel(s=4.0):
    return grains(s, 900, 700, 6500, 0.004, 31) + 0.3 * shaped_noise(s, [(50, -6), (160, 0), (600, -10), (3000, -14), (9000, -30)], 32)


def tyre_grass(s=4.0):
    y = shaped_noise(s, [(40, -4), (110, 0), (300, -8), (900, -18), (3000, -22), (7000, -26), (14000, -40)], 41)
    return y * wander(s, 9, 4, 42) + 0.12 * grains(s, 160, 1800, 7000, 0.003, 43)


def tone(freqs, amps, seconds, decay, attack=0.002, seed=0):
    t = np.arange(int(seconds * SR)) / SR
    d = decay if np.ndim(decay) else [decay] * len(freqs)
    y = sum(a * np.sin(2 * np.pi * f * t) * np.exp(-t / dd) for f, a, dd in zip(freqs, amps, d))
    return y * np.minimum(1, t / attack) * np.minimum(1, (seconds - t) / 0.02)


def mix(parts):
    """[(start seconds, gain, samples)]"""
    n = max(int(a * SR) + len(x) for a, _, x in parts)
    y = np.zeros(n)
    for a, g, x in parts:
        i = int(a * SR)
        y[i:i + len(x)] += g * x
    return y


def noise_burst(seconds, lo, hi, decay, seed, attack=0.0005):
    n = int(seconds * SR)
    t = np.arange(n) / SR
    x = np.random.default_rng(seed).normal(size=n)
    x = S.sosfilt(S.butter(2, [lo, min(hi, 22000)], "band", fs=SR, output="sos"), x)
    return x / (np.abs(x).max() + 1e-9) * np.exp(-t / decay) * np.minimum(1, t / attack)


def ui_click(k=0):
    f = [2100, 2350, 1900][k]
    return mix([(0, 0.7, tone([f, f * 2.7], [1, 0.25], 0.05, 0.007)), (0, 0.5, noise_burst(0.03, 1500, 9000, 0.004, 50 + k))])


def marimba(f, s=0.5):
    return tone([f, f * 3.93, f * 9.2], [1, 0.22, 0.05], s, [s * 0.32, s * 0.09, s * 0.03], 0.0015)


def ui_confirm():
    return mix([(0, 0.8, marimba(784, 0.4)), (0.07, 1, marimba(1175, 0.5))])


def ui_back():
    return mix([(0, 0.9, marimba(880, 0.35)), (0.07, 0.9, marimba(587, 0.45))])


def ui_deny():
    return mix([(0, 1, marimba(233, 0.3)), (0.11, 1, marimba(220, 0.4))])


def mission_start():
    v = [(0, 392), (0.12, 523.25), (0.24, 659.25), (0.42, 783.99)]
    return mix([(a, 0.8, marimba(f, 0.9)) for a, f in v] + [(a, 0.35, marimba(f / 2, 1.0)) for a, f in v[::3]])


def mission_done():
    v = [(0, 523.25), (0.1, 659.25), (0.2, 783.99), (0.34, 1046.5)]
    end = [(0.34, 0.45, marimba(f, 1.4)) for f in (523.25, 659.25, 783.99)]
    return mix([(a, 0.8, marimba(f, 1.2)) for a, f in v] + end)


def mission_failed():
    v = [(0, 440), (0.16, 392), (0.34, 293.66)]
    return mix([(a, 0.8, marimba(f, 1.0)) for a, f in v] + [(0.34, 0.5, marimba(146.83, 1.3))])


def martinshorn(cycles=6, loop=True):
    """German two-tone signal (DIN 14610): a fourth between about 440 and 585 Hz, each tone 0.75 s."""
    y = []
    ph = 0.0
    for i in range(cycles * 2):
        f = 440.0 if i % 2 == 0 else 585.0
        t = np.arange(int(0.75 * SR)) / SR
        w = sum(np.sin(2 * np.pi * f * k * t) / k ** 1.1 for k in range(1, 10))
        e = np.minimum(1, np.minimum(t / 0.012, (0.75 - t) / 0.012))
        y.append(w * e)
    y = np.concatenate(y)
    return y / np.abs(y).max()


def distance(x, cutoff, echo_s=1.2, echo=0.35, seed=5, circular=False):
    """Far away outdoors: treble lost in the air, a diffuse late echo from house fronts."""
    n = int(echo_s * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(seed)
    ir = rng.normal(size=n) * np.exp(-t / (echo_s / 4)) * np.minimum(1, t / 0.05)
    ir = dsp.lp(ir, cutoff * 0.8)
    ir *= echo / np.sqrt((ir ** 2).sum())
    ir[0] += 1 - echo
    if circular:
        y = np.fft.irfft(np.fft.rfft(x) * np.fft.rfft(np.concatenate([ir, np.zeros(max(0, len(x) - n))])[: len(x)]), len(x))
        z = dsp.lp(np.tile(y, 3), cutoff, 2)
        return z[len(x): 2 * len(x)]
    return dsp.lp(S.fftconvolve(x, ir), cutoff, 2)


def bell(f0, seconds=6.0, bright=1.0):
    """Church bell: hum, prime, tierce, quint, nominal and higher partials with slow beating."""
    r = [0.5, 1.0, 1.183, 1.506, 2.0, 2.514, 2.662, 3.011, 4.166, 5.433]
    a = [0.5, 0.45, 0.55, 0.2, 1.0, 0.35 * bright, 0.3 * bright, 0.4 * bright, 0.25 * bright, 0.12 * bright]
    d = [4.2, 2.2, 2.0, 1.3, 1.1, 0.7, 0.6, 0.5, 0.3, 0.2]
    f = [f0 * q for q in r] + [f0 * q * 1.0016 for q in r[:5]]
    y = tone(f, a + [0.5 * v for v in a[:5]], seconds, d + d[:5], 0.001)
    return mix([(0, 1, y), (0, 0.25, noise_burst(0.05, 800, 6000, 0.008, 9))])


def air_rifle(k=0):
    """Spring air rifle: trigger click, piston slap with a short spring twang, thin air crack. No firearm bang."""
    s = 70 + k
    v = [1.0, 1.05, 0.94][k]
    twang = tone([410 * v, 623 * v, 1040 * v, 1710 * v], [0.5, 0.35, 0.3, 0.2], 0.16, [0.03, 0.026, 0.02, 0.014], 0.001)
    thud = tone([118 * v, 176 * v, 255 * v], [1, 0.7, 0.4], 0.12, [0.018, 0.014, 0.01], 0.0008)
    return mix([(0, 0.18, noise_burst(0.02, 2000, 9000, 0.002, s)), (0.012, 1.0, thud), (0.012, 0.8, noise_burst(0.09, 500, 5200, 0.011, s + 10)),
                (0.0135, 0.45, noise_burst(0.05, 3500, 15000, 0.005, s + 20)), (0.016, 0.4, twang)])


def train_door_beeps(n=8):
    b = tone([1900, 3800], [1, 0.15], 0.14, 10, 0.004)
    b[-240:] *= np.linspace(1, 0, 240)
    return mix([(i * 0.28, 1, b) for i in range(n)])


def helicopter(s=4.0, blades=11.0):
    """Light helicopter: blade slap at `blades` Hz, tail rotor whine, turbine hiss; exact loop."""
    n = int(s * SR)
    k = int(round(blades * s))
    y = np.zeros(n)
    rng = np.random.default_rng(61)
    for i in range(k):
        m = int(0.07 * SR)
        t = np.arange(m) / SR
        g = (np.sin(2 * np.pi * (95 - 380 * t) * t) * np.exp(-((t - 0.022) / 0.013) ** 2)) * rng.uniform(0.9, 1.1)
        g += 0.25 * rng.normal(size=m) * np.exp(-((t - 0.022) / 0.012) ** 2)
        y[(int(i * n / k) + np.arange(m)) % n] += g
    y = y / np.abs(y).max()
    t = np.arange(n) / SR
    q = round(63 * s) / s
    tail = sum(np.sin(2 * np.pi * q * j * t) / j for j in range(1, 9))
    wash = shaped_noise(s, [(30, -4), (90, 0), (300, -8), (1200, -16), (5000, -24), (12000, -34)], 62)
    return y + 0.09 * tail + 0.5 * wash * (0.55 + 0.45 * np.cos(2 * np.pi * (k / s) * t))
