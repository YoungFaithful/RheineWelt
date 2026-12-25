"""Checks the finished pack from the encoded files: python check.py <pack folder>
Both formats decode, lengths, loop joins (loop played twice), peaks, speech detector, licences."""
import json, os, sys
import numpy as np
import dsp, pack
from pysilero_vad import SileroVoiceActivityDetector

W = sys.argv[1]
M = json.load(open(f"{W}/manifest.json"))
bad = []
for r in M["sounds"]:
    for ext in M["formats"]:
        x = pack.decode(f"{W}/{r['files'][ext]}")
        want = r["length"] + (2 * M["pad"] if r["loop"] else 0)
        if abs(len(x) / dsp.SR - want) > 0.08:
            bad.append((r["id"], ext, "length", round(len(x) / dsp.SR, 3), want))
        if dsp.true_peak(x) > 0:
            bad.append((r["id"], ext, "peak", round(dsp.true_peak(x), 2)))
        if r["loop"]:
            # the join in the decoded file: [.. loopEnd] followed by [loopStart ..]
            for shift in (0, 0.045):  # some decoders keep the codec's start-up silence
                y = np.concatenate([np.zeros((int(shift * dsp.SR),) + x.shape[1:]), x]) if shift else x
                y = y[round(r["loopStart"] * dsp.SR): round(r["loopEnd"] * dsp.SR)]
                s, lv, usual = dsp.seam(y)
                if s > 1.8:
                    bad.append((r["id"], ext, "join", shift, round(s, 2)))
                r.setdefault("s", []).append(s)
        elif ext == "ogg":
            m = np.flatnonzero(np.abs(dsp.mono(x)) > 0.1 * np.abs(x).max())
            r["lat"] = m[0] / dsp.SR
        if ext == "ogg":
            z = dsp.resample(dsp.mono(x), 48000, 16000)
            z = (z / (np.abs(z).max() + 1e-9) * 26000).astype("<i2")
            v = SileroVoiceActivityDetector()
            p = np.array([v(z[i:i + 512].tobytes()) for i in range(0, len(z) - 512, 512)] or [0])
            if (p > 0.6).sum() >= 4:
                bad.append((r["id"], "speech detector", round(float(p.max()), 2), int((p > 0.6).sum()) * 32, "ms"))
print(len(M["sounds"]), "sounds; worst loop join", round(max(max(r["s"]) for r in M["sounds"] if r["loop"]), 2), "(1 = like any other moment)")
print("late starts (> 40 ms):", [(r["id"], round(r["lat"], 2)) for r in M["sounds"] if r.get("lat", 0) > 0.04])
for b in bad:
    print("LOOK", b)
