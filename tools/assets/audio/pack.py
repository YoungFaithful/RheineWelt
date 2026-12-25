"""Finishes sounds and writes the pack: loudness, seam check, encoding, manifest, credits, licences.

Loops are stored with PAD seconds of themselves before and after ([end][loop][start]), and the
manifest names loopStart / loopEnd. Compressed formats add a little silence at the edges that
decoders cut differently; with the padding the loop points never touch an edge.
"""
import datetime, json, os, re, subprocess
import imageio_ffmpeg
import numpy as np
import av
import soundfile as sf
import dsp, sources

PAD = 0.12
OGG = {"mono": 56, "stereo": 72, "shot": 64}
M4A = {"mono": 72, "stereo": 88, "shot": 80}
FF = imageio_ffmpeg.get_ffmpeg_exe()
# loudness targets: loops and beds integrated LUFS (BS.1770), one-shots loudest 100 ms (K-weighted)
TARGET = {"engine": -20, "loop": -22, "bed": -30, "shot": -16, "step": -25, "ui": -22}
CEILING = -1.5
BED_CEILING = -10  # single hard drops or clicks must not stick out of a quiet bed


def finish(x, kind, loop, trim_level=None):
    if loop:
        now = dsp.lufs(np.concatenate([x, x]) if len(x) < dsp.SR * 6 else x)
    else:
        now = dsp.peak100(x)
    y = x * 10 ** ((TARGET[kind] - now) / 20)
    if loop:
        # limit on the circle, so that the join stays intact
        n = len(y)
        y = dsp.limit(np.concatenate([y, y, y]), BED_CEILING if kind == "bed" else CEILING)[n:2 * n]
        got = dsp.lufs(np.concatenate([y, y]) if n < dsp.SR * 6 else y)
    else:
        over = dsp.true_peak(y) - CEILING
        if over > 6:  # very sharp sounds: do not crush more than 6 dB
            y = y * 10 ** (-(over - 6) / 20)
        y = dsp.limit(y, CEILING)
        got = dsp.peak100(y)
    y = y * min(1.0, 10 ** ((CEILING - dsp.true_peak(y)) / 20))
    return y, round(got, 1)


def encode(y, base, kind):
    os.makedirs(os.path.dirname(base), exist_ok=True)
    tmp = base + ".tmp.wav"
    sf.write(tmp, y.astype(np.float32), dsp.SR, subtype="FLOAT")
    q = "stereo" if y.ndim == 2 else ("mono" if kind in ("engine", "loop", "bed") else "shot")
    common = [FF, "-v", "error", "-y", "-i", tmp, "-map_metadata", "-1", "-fflags", "+bitexact"]
    subprocess.run(common + ["-c:a", "libopus", "-b:a", f"{OGG[q]}k", "-vbr", "on", "-application", "audio", base + ".ogg"], check=True)
    subprocess.run(common + ["-c:a", "aac", "-b:a", f"{M4A[q]}k", "-movflags", "+faststart", base + ".m4a"], check=True)
    os.remove(tmp)


def decode(path):
    with av.open(path) as c:
        s = c.streams.audio[0]
        rs = av.AudioResampler(format="fltp", layout=s.layout.name, rate=dsp.SR)
        p = [f.to_ndarray() for fr in c.decode(s) for f in rs.resample(fr)] + [f.to_ndarray() for f in rs.resample(None)]
    x = np.concatenate(p, axis=1).astype(float)
    return x[0] if x.shape[0] == 1 else x.T


def padded(y):
    p = int(PAD * dsp.SR)
    return np.concatenate([y[-p:], y, y[:p]])


LIC = {"zero/1.0": ("CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/"),
       "by/3.0": ("CC BY 3.0", "https://creativecommons.org/licenses/by/3.0/")}


class Rights:
    def __init__(self):
        self.fsd, self.com = sources.fsd_info(), sources.com_info()

    def of(self, src):
        if src == "own":
            return dict(source="own", title="made by the build script (tools/assets/audio)", author="this project", licence="own work", licence_url=None, url=None)
        kind, key = src.split(":")
        if kind == "fsd":
            m = self.fsd[key]
            hit = [v for k, v in LIC.items() if k in m["license"]]
            if len(hit) != 1:
                raise SystemExit(f"{src}: licence not usable: {m['license']}")
            return dict(source="FSD50K / Freesound", id=int(key), title=m["title"].strip(), author=m["uploader"],
                        licence=hit[0][0], licence_url=hit[0][1], url=f"https://freesound.org/s/{key}/")
        m = self.com[key]
        lic = m["lic"].strip()
        if not re.fullmatch(r"CC0|CC BY [234]\.0", lic):
            raise SystemExit(f"{src}: licence not usable: {lic}")
        url = "https://creativecommons.org/publicdomain/zero/1.0/" if lic == "CC0" else f"https://creativecommons.org/licenses/by/{lic[-3:]}/"
        return dict(source="Wikimedia Commons", title=m["title"][5:], author=m["artist"] or m.get("attr") or "", licence="CC0 1.0" if lic == "CC0" else lic,
                    licence_url=url, url=m["page"], credit=m.get("credit", "")[:200], checked=str(datetime.date.today()))
