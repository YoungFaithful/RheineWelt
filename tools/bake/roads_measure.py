# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy==2.3.5", "scipy==1.16.3", "rasterio==1.4.4", "pillow==12.0.0", "shapely==2.1.2"]
# ///
"""Street widths from the 10 cm aerial photo -> <out>/measure.json, read by roads_geom.py.

    uv run tools/bake/roads_measure.py [--debug picture-folder]

For every chunk of about 40 m of car road the photo is read in strips across the
road. Kerbs run along the road and shadows mostly do not, so brightness steps are
averaged ALONG the road: what is left are the lines parallel to it. The best pair of
steps, with the map's class width as a mild preference, is the carriageway. Outside it
the same strips say where grass or soil (tree strips) and paving lie, and where a
driveway cuts through the tree strip. Rules and limits: docs/research/roads/README.md
"""
import argparse
import json
from pathlib import Path

import numpy as np
import rasterio
from scipy import ndimage as ndi

import roads_common as rc
from game_paths import GAME_RAW

DT = 0.1           # metres between samples across the road
TMAX = 13.0
CHUNK = 40.0
# class: (expected width, how freely it may differ, least, most)
PRIOR = {"residential": (7.4, 2.4, 4.0, 11.0), "living_street": (5.5, 1.2, 3.5, 7.5), "tertiary": (7.0, 1.3, 5.5, 10.0),
         "service": (4.0, 1.0, 2.8, 6.5)}


def prior(r):
    c = r["class"].replace("_link", "")
    if c in PRIOR:
        w0, s, lo, hi = PRIOR[c]
        if c == "residential" and r.get("oneway"):
            return (5.5, 1.6, 3.5, 9.0)
        return w0, s, lo, hi
    w = r["width"]
    if r["class"] == "motorway":  # with its hard shoulder, which the map does not count
        return w + 3.0, 1.2, w, w + 5
    return w + 0.3, 1.2, max(3.2, w - 1.2), w + 2.8


class Photo:
    def __init__(self, path):
        with rasterio.open(path) as r:
            red, grn, blu, nir = (r.read(i) for i in (1, 2, 3, 4))
        lum = (red.astype(np.uint16) + grn + blu) // 3
        self.lum = lum.astype(np.uint8)
        self.ndvi = ((nir.astype(np.int16) - red) * 100 // (nir.astype(np.int16) + red + 1)).astype(np.int8)
        self.warm = ((red.astype(np.int16) - blu) * 100 // (lum.astype(np.int16) + 1)).clip(-128, 127).astype(np.int8)

    def strip(self, a, x, z):
        c = [(z + 1000) * 10 - 0.5, x * 10 - 0.5]
        return ndi.map_coordinates(a, c, order=1, mode="nearest", output=np.float32)


def sample(ph, line, s0, s1):
    """Rows along the road (0.5 m), columns across (t > 0 is right of the line)."""
    ss = np.arange(s0, s1, 0.5)
    t = np.arange(-TMAX, TMAX + DT / 2, DT)
    p, n = rc.points_normals(line, ss)
    x = p[:, 0:1] + n[:, 0:1] * t
    z = p[:, 1:2] + n[:, 1:2] * t
    return ss, t, x, z


def ti(v):
    return int(round((v + TMAX) / DT))


def read_chunks(ph, r, jn):
    line = r["geom"]
    L = line.length
    n = max(1, round(L / CHUNK))
    out = []
    for k in range(n):
        s0, s1 = L * k / n, L * (k + 1) / n
        ss, t, x, z = sample(ph, line, s0, s1)
        # leave out rows inside junctions and at the edge of the photo
        ok = np.array([min((np.hypot(px - jx, pz - jz) for jx, jz in jn), default=99) > 9 for px, pz in zip(x[:, len(t) // 2], z[:, len(t) // 2])])
        ok &= (x.min(1) > 1) & (x.max(1) < 999) & (z.min(1) > -999) & (z.max(1) < -1)
        c = {"s": round((s0 + s1) / 2, 1), "rows": int(ok.sum()), "at": rc.moved(line.interpolate((s0 + s1) / 2).coords[0], 1)}
        out.append(c)
        if ok.sum() < 16:
            continue
        x, z = x[ok], z[ok]
        lum = np.log(ph.strip(ph.lum, x, z) + 12)
        nd = ph.strip(ph.ndvi, x, z) / 100
        wm = ph.strip(ph.warm, x, z) / 100
        g = ndi.gaussian_filter1d(lum, 1.5, axis=1, order=1) / DT
        e = np.abs(np.clip(g, -0.7, 0.7).mean(0)) + 0.25 * np.abs(ndi.gaussian_filter1d(np.clip(nd, -0.3, 0.3), 2, axis=1, order=1).mean(0) / DT)
        c["e"] = e / (np.median(e) + 0.02)
        c["green"] = ((nd > -0.02) | ((wm > 0.12) & (nd > -0.3))).mean(0)
    return out


def fit(c, w0, sw, lo, hi, shift=0.0, ss=0.9):
    """Best pair of edges: (score, left, right) with t < 0 on the left."""
    e, green = c["e"], np.concatenate([[0], np.cumsum(c["green"])])
    best = (-99, -w0 / 2, w0 / 2)
    far = min(hi * 0.72, TMAX - 1.2)  # the comparison looks 1 m past an edge: very wide motorways end at the samples
    for a in np.arange(-far, -1.2, DT):
        for b in np.arange(max(1.2, a + lo), min(a + hi, far), DT):
            i, j = ti(a + 0.3), ti(b - 0.3)
            gi = (green[j] - green[i]) / max(1, j - i)
            # grass or soil that begins right behind the edge speaks for a kerb there
            step = sum(max(0.0, (green[p1 + 10] - green[p1 + 2]) / 8 - (green[p0 + 10] - green[p0 + 2]) / 8) for p0, p1 in ((ti(a), ti(a) - 12), (ti(b) - 12, ti(b))))
            sc = 5 * step + min(e[ti(a)], 7) + min(e[ti(b)], 7) - 2 * ((b - a - w0) / sw) ** 2
            sc -= (((a + b) / 2 - shift) / ss) ** 2 + 10 * gi
            if sc > best[0]:
                best = (sc, a, b)
    return best


def wmedian(v, w):
    o = np.argsort(v)
    c = np.cumsum(np.asarray(w, float)[o])
    return float(np.asarray(v)[o][np.searchsorted(c, c[-1] / 2)])


def side_profiles(c, a, b):
    """Share of grass/soil every half metre outwards from both kerbs."""
    out = {}
    for side, sg, edge in (("L", -1, -a), ("R", 1, b)):
        out["g" + side] = [round(float(c["green"][ti(sg * (edge + d)) - 2:ti(sg * (edge + d)) + 3].mean()), 2) for d in np.arange(0.25, 8.0, 0.5) if edge + d < TMAX - 0.4]
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--photo", default=str(GAME_RAW / "dop10rgbi_32_351_5669_1_nw_2025.jp2"))
    ap.add_argument("--out", type=Path, default=rc.OUT)
    ap.add_argument("--km", help="another state tile, E_N; needs --photo, --out, --layers and --world")
    ap.add_argument("--layers", type=Path)
    ap.add_argument("--world", type=Path, help="tiles folder of a baked world: heights and building outlines")
    a = ap.parse_args()
    if a.km:
        rc.configure(a.km, a.layers, a.world, a.out)
    w = rc.load_world()
    ph = Photo(a.photo)
    jn = rc.junctions(w["roads"])
    chunks, groups = {}, {}
    for r in w["roads"]:
        if not rc.is_car(r) or r.get("bridge") or r.get("tunnel") or (r["class"] == "service" and r["geom"].length < 25):
            continue
        near = [j for j in jn if r["geom"].distance(rc.Point(j)) < 10]
        k = rc.way_key(r)
        chunks[k] = (r, read_chunks(ph, r, near))
        groups.setdefault((r.get("name", k) if r["class"] != "service" else k, r["class"], bool(r.get("oneway")), r.get("lanes")), []).append(k)
    res = {}
    for g, keys in groups.items():
        # one street has one width: first every chunk alone, then all with the street's width
        fits = [fit(c, *prior(chunks[k][0])) for k in keys for c in chunks[k][1] if "e" in c]
        street = prior(chunks[keys[0]][0])[0]
        if fits:
            street = wmedian([f[2] - f[1] for f in fits], [max(0.3, f[0]) for f in fits])
        for k in keys:
            r, cs = chunks[k]
            w0, sw, lo, hi = prior(r)
            good = [c for c in cs if "e" in c]
            own = [fit(c, *prior(r)) for c in good]
            # a long stretch speaks for itself, a short one takes the width of its street
            width = wmedian([f[2] - f[1] for f in own], [max(0.3, f[0]) for f in own]) if len(own) >= 3 else street
            mids = [fit(c, width, 0.35, lo, hi) for c in good]
            shift = wmedian([(f[1] + f[2]) / 2 for f in mids], [max(0.3, f[0]) for f in mids]) if mids else 0.0
            rec = []
            for c in cs:
                q = {"s": c["s"], "rows": c["rows"], "at": c["at"]}
                if "e" in c:
                    sc, a_, b_ = fit(c, width, 0.35, lo, hi, shift, 0.35)
                    q |= {"l": round(float(-a_), 2), "r": round(float(b_), 2), "score": round(float(sc), 1)} | side_profiles(c, a_, b_)
                rec.append(q)
            res[k] = {"width": round(width, 2) if fits else None, "map": r["width"], "chunks": rec}
        if g[1] != "service" and fits:
            print(f"{g[0]:28s} {g[1]:14s} map {chunks[keys[0]][0]['width']:5.1f}  photo {street:5.1f}  ({len(fits)} chunks)")
    a.out.mkdir(parents=True, exist_ok=True)
    (a.out / (f"measure_{a.km}.json" if a.km else "measure.json")).write_text(json.dumps({"version": 1, "about": "carriageway edge left (l) and right (r) of the map line, metres", "ways": res}))


if __name__ == "__main__":
    main()
