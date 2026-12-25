"""Finds and decodes source recordings: `fsd:<id>` from the extracted FSD50K clips, `com:<key>` from Wikimedia Commons."""
import glob, json, os
import av
import numpy as np
import dsp

WORK = os.environ.get("SOUND_WORK", "")  # folder holding sel/ (FSD50K clips) and com/ (Wikimedia Commons files)
_cache = {}


def path(src):
    if not WORK:
        raise SystemExit("set SOUND_WORK to the folder that holds the source recordings (sel/ and com/)")
    kind, key = src.split(":")
    if kind == "fsd":
        return f"{WORK}/sel/{key}.wav"
    return glob.glob(f"{WORK}/com/{key}.*")[0]


def load(src, a=None, b=None):
    """48 kHz float array; seconds a..b."""
    if src not in _cache:
        with av.open(path(src)) as c:
            s = c.streams.audio[0]
            rs = av.AudioResampler(format="fltp", layout="mono" if s.codec_context.channels == 1 else "stereo", rate=dsp.SR)
            parts = []
            try:
                for fr in c.decode(s):
                    parts += [f.to_ndarray() for f in rs.resample(fr)]
            except av.error.InvalidDataError:
                pass  # only the first part of a very long recording was fetched: its last frame is cut
            parts += [f.to_ndarray() for f in rs.resample(None)]
        x = np.concatenate(parts, axis=1).astype(np.float64)
        _cache[src] = x[0] if x.shape[0] == 1 else x.T
        if len(_cache) > 12:
            _cache.pop(next(iter(_cache)))
    x = _cache[src]
    x = x[int((a or 0) * dsp.SR): None if b is None else int(b * dsp.SR)]
    return x - x.mean(axis=0)


def fsd_info():
    d = f"{WORK}/meta/x_metadata/FSD50K.metadata"
    return json.load(open(f"{d}/dev_clips_info_FSD50K.json")) | json.load(open(f"{d}/eval_clips_info_FSD50K.json"))


def com_info():
    return json.load(open(f"{WORK}/comsel.json"))
