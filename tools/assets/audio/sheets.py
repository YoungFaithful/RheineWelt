"""Contact sheet: level curve and spectrogram of many files, to judge by eye what cannot be heard here.
Usage: sheets.py out.png item [item ...]   item = fsd:<id> | com:<key> | path [@from-to]"""
import sys
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from scipy import signal as S
import dsp, sources


def sheet(items, out, cols=4, secs=None):
    """items: (label, samples)"""
    rows = int(np.ceil(len(items) / cols))
    fig, ax = plt.subplots(rows * 2, cols, figsize=(cols * 4.4, rows * 2.6), squeeze=False,
                           gridspec_kw=dict(height_ratios=[1, 2.6] * rows, hspace=0.35, wspace=0.12))
    for a in ax.flat:
        a.axis("off")
    for k, (label, x) in enumerate(items):
        r, c = divmod(k, cols)
        m = dsp.mono(x)
        t = len(m) / dsp.SR
        a = ax[r * 2][c]
        a.axis("on")
        h = max(1, len(m) // 1200)
        e = np.abs(m[: len(m) // h * h]).reshape(-1, h).max(axis=1)
        a.fill_between(np.linspace(0, t, len(e)), dsp.db(e), -80, color="#357")
        a.set_ylim(-80, 0); a.set_xlim(0, t); a.set_xticks([]); a.set_yticks([-60, -30]); a.tick_params(labelsize=6)
        a.set_title(label, fontsize=7.5, loc="left", pad=2)
        a = ax[r * 2 + 1][c]
        a.axis("on")
        n = 1024 if t < 3 else 2048
        f, tt, p = S.spectrogram(m, dsp.SR, nperseg=min(n, len(m)), noverlap=min(n, len(m)) // 2 if t < 20 else 0)
        s = max(1, p.shape[1] // 900)
        d = 10 * np.log10(p[:, ::s] + 1e-14)
        a.pcolormesh(tt[::s], np.maximum(f, 30), d, vmin=d.max() - 85, vmax=d.max(), shading="nearest", cmap="magma", rasterized=True)
        a.set_yscale("log"); a.set_ylim(40, 20000); a.set_yticks([100, 1000, 10000]); a.set_yticklabels(["100", "1k", "10k"]); a.tick_params(labelsize=6)
    fig.savefig(out, dpi=72, bbox_inches="tight")
    plt.close(fig)


if __name__ == "__main__":
    items = []
    for q in sys.argv[2:]:
        s, _, w = q.partition("@")
        a, b = (float(v) for v in w.split("-")) if w else (None, None)
        x = sources.load(s, a, b)
        print(f"{q:22} {len(x)/dsp.SR:6.1f}s {x.ndim}ch lufs {dsp.lufs(x):6.1f} max100 {dsp.peak100(x):6.1f} floor {dsp.noise_floor(x):6.1f} clip {dsp.clipped(x):.4f} centroid {dsp.centroid(x):6.0f}")
        items.append((f"{q} {len(x)/dsp.SR:.1f}s", x))
    sheet(items, sys.argv[1])
