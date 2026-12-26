# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "scikit-image", "rasterio", "shapely>=2", "lxml"]
# ///
"""Trees and shrubs -> trees.json per game tile (bake.py packs it into trees.bin and shrubs.bin: docs/contracts/world.md).

    uv run tools/bake/trees.py --tiles 351_5669        (after osm_layer.py)

Height above ground (nDOM 0.5 m, 2023) minus buildings, bridges, masts, vehicles;
tree tops = local maxima, wider spacing for taller trees; crowns = watershed.
Then merged with single trees and tree rows from osm.json.
"""
import argparse
import json
import math
import time
from collections import Counter

import numpy as np
import rasterio
import shapely
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon
from skimage.segmentation import watershed

import layers_common as lc

RES, MARGIN = 0.5, 20
N = int((1000 + 2 * MARGIN) / RES)


def load_osm(ek, nk, outdir):
    return [json.loads((outdir / tid / "osm.json").read_text()) for tid, _, _ in lc.game_tiles(ek, nk)]


def pairs(flat):
    return np.reshape(flat, (-1, 2))


def area_poly(a):
    return Polygon(pairs(a["rings"][0]), [pairs(r) for r in a["rings"][1:]]).buffer(0)


def burn(shapes, x0, z0, touched=False):
    """Boolean mask on the working grid; shapes in world x/z."""
    shapes = [s for s in shapes if not s.is_empty]
    if not shapes:
        return np.zeros((N, N), bool)
    # row 0 = north = smallest z, so z grows downwards: use a flipped-y transform
    tf = rasterio.Affine(RES, 0, x0 - MARGIN, 0, RES, z0 - MARGIN)
    return rasterize(shapes, (N, N), transform=tf, all_touched=touched, dtype=np.uint8).astype(bool)


def photo_bands(ek, nk):
    """Red, green, blue, NIR at 0.5 m on the working grid (margin = edge values)."""
    with rasterio.open(lc.find(f"dop10rgbi_32_{ek}_{nk}_1_nw_*.jp2")) as r:
        a = r.read(out_shape=(4, 2000, 2000), resampling=Resampling.average).astype(np.float32)
    m = int(MARGIN / RES)
    return np.pad(a, ((0, 0), (m, m), (m, m)), mode="edge")


def spacing(h):
    """Smallest distance (m) between two tree tops, by height of the lower one."""
    return np.clip(1.6 + 0.19 * h, 2.0, 8.0)


def detect(ek, nk, osm):
    x0, z0 = lc.state_origin(ek, nk)
    ndom = np.nan_to_num(lc.mosaic("ndom50", ek, nk, RES, MARGIN), nan=0.0)
    blds = lc.buildings(ek, nk)
    houses = [(g, h) for _, fn, h, g in blds if not lc.is_bridge(fn)]
    new = [area_poly(b) for d in osm for b in d["missingBuildings"]]  # built after the state's survey
    houses += [(g, float(b["measuredHeight"])) for g, b in zip(new, (b for d in osm for b in d["missingBuildings"]))]
    house = burn([g.buffer(1.0) for g, _ in houses], x0, z0)
    # canopy that clearly stands above the neighbouring roof is still tree
    roof = np.zeros((N, N), np.float32)
    tf = rasterio.Affine(RES, 0, x0 - MARGIN, 0, RES, z0 - MARGIN)
    rasterize([(g.buffer(1.0), h) for g, h in sorted(houses, key=lambda t: t[1])], out=roof, transform=tf)
    over = house & (ndom > roof + 4) & ~burn([g.buffer(-1.0) for g, _ in houses], x0, z0)

    deck = [LineString(pairs(r["line"])).buffer(r["width"] / 2 + 1.5, cap_style="flat")
            for d in osm for r in d["roads"] + d["rails"] if r.get("bridge") and r["class"] not in ("abandoned", "disused")]
    deck += [g.buffer(1.0) for _, fn, _, g in blds if lc.is_bridge(fn)]
    tracks = [LineString(pairs(r["line"])).buffer(3.0) for d in osm for r in d["rails"]
              if r["class"] in ("rail", "light_rail", "tram") and not r.get("tunnel")]
    water = [area_poly(a) for d in osm for a in d["areas"] if a["kind"] in ("water", "pool")]
    play = [area_poly(a).buffer(-1.0) for d in osm for a in d["areas"] if a["kind"] in ("pitch", "sports_track", "pool")]
    build = [area_poly(a) for d in osm for a in d["areas"] if a["kind"] == "construction"]
    lanes = [LineString(pairs(r["line"])).buffer(r["width"] / 2) for d in osm for r in d["roads"]
             if r["class"] in ("trunk", "primary", "secondary", "tertiary", "residential", "living_street", "unclassified", "service")]

    r, g, b, nir = photo_bands(ek, nk)
    ndvi = (nir - r) / (nir + r + 1)
    green = ndi.maximum_filter(ndi.uniform_filter(ndvi, 3), 5)
    # crowns are rough, roofs of vehicles and sheds are flat
    m1, m2 = ndi.uniform_filter(ndom, 5), ndi.uniform_filter(ndom ** 2, 5)
    rough = np.sqrt(np.maximum(m2 - m1 ** 2, 0))
    gy, gx = np.gradient(ndom)
    flatness = ndi.uniform_filter((np.hypot(gx, gy) < 0.12).astype(np.float32), 5)

    leafy = (ndi.uniform_filter(ndvi, 7) > 0.05) & (ndom > 4)  # a crown leaning over a ramp
    yard = burn([area_poly(a) for d in osm for a in d["areas"] if a["kind"] == "industrial"], x0, z0)
    veto = (house & ~over) | (burn(deck, x0, z0) & ~leafy) | (yard & (ndom < 6) & (ndi.uniform_filter(ndvi, 7) < 0.05)) | burn(tracks, x0, z0) | burn(play, x0, z0)
    veto |= burn([w.buffer(-3) for w in water], x0, z0)
    # noise walls and railings beside a deck, crane tracks and gantries in a yard: nothing green around them
    bare = ndi.uniform_filter(ndvi, 7)
    veto |= burn([g.buffer(3) for g in deck], x0, z0) & (bare < 0.02) | yard & (bare < -0.04)
    # sheds, containers, vehicles, cranes: flat top and nothing green
    veto |= (flatness > 0.6) & (green < 0.12)
    building_site = burn(build, x0, z0)
    veto |= building_site & (green < 0.15)
    veto |= burn(lanes, x0, z0) & (ndom < 4.2) & (green < 0.1)  # vans and buses

    chm = np.where(veto, 0, np.clip(ndom, 0, 45))
    # thin things (masts, catenary, lamp posts, cranes) vanish in an opening of 1.5 m
    opened = ndi.grey_opening(chm, size=(3, 3))
    chm = np.where(chm - opened > 6, opened, chm)
    # fruit trees are often below 3 m, on grass the height model lifts by about 1 m: judge by their rise
    capped = np.clip(ndom, 0, 6)
    rise = capped - ndi.grey_opening(capped, size=(21, 21))
    orchard = burn([area_poly(a) for d in osm for a in d["areas"] if a["kind"] == "orchard"], x0, z0) & ~veto
    lift = np.median(ndom[orchard]) if orchard.any() else 0
    chm = np.where(orchard, np.where(rise > 0.7, np.maximum(ndom - lift, 2.5), 0), chm)
    canopy = (chm > 3.0) | (orchard & (chm > 0))
    canopy = ndi.binary_opening(canopy, np.ones((3, 3))) | (ndi.binary_opening(canopy, np.ones((2, 2))) & orchard)
    # trees below ~8 m need some sign of life in the photo, or a clearly rough crown
    lab, n = ndi.label(canopy)
    idx = np.arange(1, n + 1)
    hmax = np.r_[0, ndi.maximum(chm, lab, idx)]
    gmax = np.r_[0, ndi.mean(green, lab, idx)]
    rmean = np.r_[0, ndi.mean(rough, lab, idx)]
    size = np.r_[0, ndi.sum(canopy, lab, idx)] * RES * RES
    ok = (size >= 3) & ((hmax > 8) & (rmean > 0.35) | (gmax > 0.05) & (rmean > 0.2) | (rmean > 0.9))
    canopy &= ok[lab] | orchard

    s = np.where(canopy, ndi.gaussian_filter(chm, 1.2), 0)
    peak = (s == ndi.maximum_filter(s, 5)) & canopy
    py, px = np.nonzero(peak)
    ph = ndi.maximum_filter(chm, 5)[py, px]
    order = np.argsort(-ph)
    py, px, ph = py[order], px[order], ph[order]
    tree = cKDTree(np.column_stack([px, py]) * RES)
    dead = np.zeros(len(px), bool)
    for i in range(len(px)):  # tallest first; suppress lower tops that stand too close
        if dead[i]:
            continue
        for j in tree.query_ball_point((px[i] * RES, py[i] * RES), 10.0):
            if j <= i or dead[j]:
                continue
            d, need = math.dist((px[i], py[i]), (px[j], py[j])) * RES, spacing(ph[j])
            if d < need:
                dead[j] = True
            elif d < 1.45 * need:  # two bumps of one crown: no real dip between them
                t = np.linspace(0, 1, 12)
                dip = s[np.round(py[i] + t * (py[j] - py[i])).astype(int), np.round(px[i] + t * (px[j] - px[i])).astype(int)].min()
                dead[j] = dip > 0.93 * s[py[j], px[j]]
    py, px, ph = py[~dead], px[~dead], ph[~dead]
    markers = np.zeros((N, N), np.int32)
    markers[py, px] = np.arange(1, len(px) + 1)
    seg = watershed(-s, markers, mask=canopy)
    ids = np.arange(1, len(px) + 1)
    area = ndi.sum(canopy, seg, ids) * RES * RES
    med = lambda im: ndi.median(im, seg, ids)
    vi, val, gg, rr, bb = med(ndvi), med((r + g + b) / 3), med(g), med(r), med(b)
    crown = np.sqrt(area / math.pi)
    crown = np.clip(crown, 0.8, np.minimum(9.0, 0.6 + 0.45 * ph))
    trees = []
    for k in range(len(px)):
        trees.append({"x": x0 - MARGIN + (px[k] + 0.5) * RES, "z": z0 - MARGIN + (py[k] + 0.5) * RES,
                      "h": float(ph[k]), "r": float(crown[k]), "ndvi": float(vi[k]), "val": float(val[k]),
                      "green": float(gg[k] - (rr[k] + bb[k]) / 2), "source": "height"})
    trees = [t for t in trees if t["r"] >= 0.8]

    # ---- shrubs and hedges: 0.5-3 m, green, not on roads or buildings
    # the height model floats 0.5-1.5 m above rough grass and stream banks: count only what
    # rises above its surroundings (10 m), and nothing beside water unless mapped as scrub
    scrub = burn([area_poly(a) for d in osm for a in d["areas"] if a["kind"] == "scrub"], x0, z0)
    bank = burn([w.buffer(7) for w in water] + [LineString(pairs(w["line"])).buffer(w["width"] / 2 + 7) for d in osm for w in d["waterways"]], x0, z0)
    proud = scrub | ((rise > 0.55) & ~bank)
    low = np.where(veto | burn(lanes, x0, z0), 0, np.clip(ndom, 0, 45))
    sh = (low > 0.6) & (low <= 3.2) & proud & (ndi.uniform_filter(ndvi, 3) > 0.05) & (seg == 0)
    sh = ndi.binary_opening(sh, np.ones((2, 2)))
    return trees, sh, low, ndom, (x0, z0)


def kind_of(t):
    """broadleaf / conifer / unknown from the April photo. Leafless = broadleaf for certain;
    dark, strongly infrared and tall = evergreen, almost always a conifer here."""
    if t["ndvi"] < 0.10:
        return "broadleaf"
    if t["ndvi"] > 0.28 and t["val"] < 62 and t["green"] < 9 and t["h"] > 5:
        return "conifer"
    if t["green"] > 14:
        return "broadleaf"
    return "unknown"


CONIFER = {"Taxus", "Pinus", "Picea", "Abies", "Larix", "Metasequoia", "Sequoiadendron", "Taxodium", "Cedrus", "Thuja",
           "Chamaecyparis", "Juniperus", "Pseudotsuga", "Sequoia", "Cupressus", "Tsuga", "Ginkgo"}


def leaf_of(p):
    if p.get("leaf"):
        return {"needleleaved": "conifer", "broadleaved": "broadleaf"}.get(p["leaf"], "unknown")
    if p.get("species"):
        return "conifer" if p["species"].split()[0] in CONIFER else "broadleaf"
    return None


def merge_osm(trees, osm, ndom, origin):
    x0, z0 = origin

    def height(x, z, rad=1.5):
        c, r = int((x - x0 + MARGIN) / RES), int((z - z0 + MARGIN) / RES)
        k = int(rad / RES)
        w = ndom[max(r - k, 0): r + k + 1, max(c - k, 0): c + k + 1]
        return float(w.max()) if w.size else 0.0

    stats = Counter()
    pts = [p for d in osm for p in d["points"] if p["kind"] == "tree"]
    xy = np.array([(t["x"], t["z"]) for t in trees])
    kd = cKDTree(xy)
    used = set()
    pairs_ = []
    for i, p in enumerate(pts):
        for j in kd.query_ball_point((p["x"], p["z"]), 6.0):
            d = math.dist((p["x"], p["z"]), xy[j])
            if d <= max(2.5, min(5.0, trees[j]["r"] * 0.9)):
                pairs_.append((d, i, j))
    done = set()
    for d, i, j in sorted(pairs_):
        if i in done or j in used:
            continue
        done.add(i)
        used.add(j)
        p, t = pts[i], trees[j]
        # the mapper marks the trunk, the height model the top: trust the mapper within 2.5 m
        if d <= 2.5:
            t["x"], t["z"] = p["x"], p["z"]
        t.update(source="height+osm", osm=p["id"])
        annotate(t, p)
        stats["osm matched"] += 1
    for i, p in enumerate(pts):
        if i in done:
            continue
        h = height(p["x"], p["z"])
        t = {"x": p["x"], "z": p["z"], "source": "osm", "osm": p["id"], "ndvi": 0, "val": 99, "green": 0}
        if p.get("height"):
            t["h"] = p["height"]
        elif h >= 2.0 and h < 35:
            t["h"] = h
        else:  # mapped, but nothing (or only a sapling) stood here in 2023
            t["h"], t["guess"] = 4.0, True
        t["r"] = (p["crown"] / 2) if p.get("crown") else max(0.9, min(0.22 * t["h"], 5))
        near = [j for j in kd.query_ball_point((p["x"], p["z"]), 3.0) if j not in used]
        annotate(t, p)
        trees.append(t)
        stats["osm added" + (" (height guessed)" if t.get("guess") else "")] += 1
    # tree rows: fill gaps where the height model shows canopy but no top was kept
    rows = {}
    for d in osm:
        for r in d["lines"]:
            if r["kind"] == "tree_row":
                rows.setdefault(r["id"], []).append(r)
    for rid, parts in rows.items():
        for r in parts:
            line = LineString(pairs(r["line"]))
            kd = cKDTree(np.array([(t["x"], t["z"]) for t in trees]))
            for j in {j for s in np.arange(0, line.length + 1, 2) for j in kd.query_ball_point(line.interpolate(s).coords[0], 3.0)}:
                t = trees[j]
                if line.distance(Point(t["x"], t["z"])) <= 3.0:
                    t["row"] = rid
                    annotate(t, r, weak=True)
                    stats["in a tree row"] += 1
            for s in np.arange(1.0, line.length, 1.0):
                x, z = line.interpolate(s).coords[0]
                h = height(x, z, 1.0)
                if h < 2.5 or h > 35:
                    continue
                near = min(math.dist((x, z), (t["x"], t["z"])) for t in trees)
                if near >= max(4.0, spacing(h) * 1.1):
                    t = {"x": x, "z": z, "h": h, "r": min(max(1.0, 0.25 * h), 4), "source": "osm-row", "row": rid,
                         "ndvi": 0, "val": 99, "green": 0}
                    annotate(t, r, weak=True)
                    trees.append(t)
                    stats["added in a tree row"] += 1
    return trees, stats


def trunks_on_ground(trees, osm):
    """A crown's top may hang over a street or pond; the trunk stands beside it. Moves at most 4 m,
    drops tops from the height model that would need more."""
    lanes = lc.carriageways([(r, LineString(pairs(r["line"]))) for d in osm for r in d["roads"]])
    wet = shapely.unary_union([area_poly(a) for d in osm for a in d["areas"] if a["kind"] in ("water", "pool")]
                              + [LineString(pairs(w["line"])).buffer(w["width"] / 2) for d in osm for w in d["waterways"] if not w.get("tunnel")])
    kept, moved, dropped = [], 0, 0
    for g in (lanes, wet):
        shapely.prepare(g)
    for t in trees:
        x, z = t["x"], t["z"]
        for _ in range(2):
            for g in (lanes, wet):
                if g.contains(Point(x, z)):
                    x, z = lc.push_out(x, z, g, 0.7)
        d = math.dist((x, z), (t["x"], t["z"]))
        if d > 0:
            stuck = d > 4 or lanes.contains(Point(x, z)) or wet.contains(Point(x, z))
            if stuck and t["source"] in ("height", "osm-row"):
                dropped += 1
                continue
            if not stuck:
                t["x"], t["z"], t["moved"] = x, z, round(d, 1)
                moved += 1
        kept.append(t)
    return kept, moved, dropped


def annotate(t, p, weak=False):
    for a, b in (("species", "species"), ("speciesDe", "speciesDe"), ("cycle", "cycle")):
        if p.get(a) and not (weak and t.get(b)):
            t[b] = p[a]
    lf = leaf_of(p)
    if lf and lf != "unknown" and not (weak and t.get("kind")):
        t["kind"] = lf
    if p.get("height") and not weak:
        t["h"] = p["height"]


def shrub_list(sh, low, origin, osm, trees):
    """Low green vegetation as blobs on a 1.5 m raster: hedges come out as chains of blobs."""
    x0, z0 = origin
    skip = []
    for d in osm:
        skip += [LineString(pairs(l["line"])).buffer(1.2) for l in d["lines"] if l["kind"] == "hedge"]
        skip += [area_poly(a).buffer(0.8) for a in d["areas"] if a["kind"] == "hedge_area"]
        skip += [LineString(pairs(r["line"])).buffer(r["width"] / 2 + 0.2) for r in d["roads"]]
    sh = sh & ~burn(skip, x0, z0)
    forest = burn([area_poly(a) for d in osm for a in d["areas"] if a["kind"] == "forest"], x0, z0)
    k = 3
    m = (N // k) * k
    cover = sh[:m, :m].reshape(N // k, k, N // k, k).mean((1, 3))
    hh = np.where(sh, low, 0)[:m, :m].reshape(N // k, k, N // k, k).max((1, 3))
    fo = forest[:m, :m].reshape(N // k, k, N // k, k).mean((1, 3)) > 0.5
    lab, n = ndi.label(cover >= 0.55, np.ones((3, 3)))
    out = []
    for i, sl in enumerate(ndi.find_objects(lab), 1):
        rr, cc = np.nonzero(lab[sl] == i)
        rr, cc = rr + sl[0].start, cc + sl[1].start
        if len(rr) < 2:
            continue
        # elongated and narrow = hedge
        c = np.column_stack([cc, rr]).astype(float) * RES * k
        ev = np.sqrt(np.maximum(np.linalg.eigvalsh(np.cov(c.T)), 0)) if len(c) > 2 else np.array([0, 1])
        hedge = len(c) >= 4 and ev[1] > 1.6 and ev[0] < 0.75
        for a, b in zip(rr, cc):
            if fo[a, b] and (a + b) % 2:
                continue
            out.append({"x": x0 - MARGIN + (b + 0.5) * RES * k, "z": z0 - MARGIN + (a + 0.5) * RES * k,
                        "h": float(np.clip(hh[a, b], 0.5, 3.0)), "hedge": bool(hedge)})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tiles", default="351_5669")
    ap.add_argument("--out", type=lc.Path, default=lc.LAYERS)
    a = ap.parse_args()
    for ek, nk in lc.parse_keys(a.tiles):
        t0 = time.time()
        osm = load_osm(ek, nk, a.out)
        trees, sh, low, ndom, origin = detect(ek, nk, osm)
        n0 = len(trees)
        trees, stats = merge_osm(trees, osm, ndom, origin)
        trees, moved, dropped = trunks_on_ground(trees, osm)
        stats["trunks moved off road or water"], stats["dropped there"] = moved, dropped
        shrubs = shrub_list(sh, low, origin, osm, trees)
        ground = lc.Ground(ek, nk)
        print(f"{ek}_{nk}: {n0} tops from height, {dict(stats)}, {time.time() - t0:.1f}s")
        for tid, tx, tz in lc.game_tiles(ek, nk):
            here = [t for t in trees if lc.tile_of(t["x"], t["z"]) == tid]
            here.sort(key=lambda t: (t["z"], t["x"]))
            rows = []
            for i, t in enumerate(here):
                row = {"id": t.get("osm") or f"t{round((t['x'] + 1e5) * 2)}_{round((t['z'] + 1e5) * 2)}",
                       "x": round(t["x"], 1), "z": round(t["z"], 1), "y": round(float(ground.at(t["x"], t["z"])), 2),
                       "h": round(t["h"], 1), "r": round(t["r"], 1), "kind": t.get("kind") or kind_of(t), "source": t["source"]}
                for k in ("species", "speciesDe", "cycle", "row", "guess", "moved"):
                    if t.get(k):
                        row[k] = t[k]
                rows.append(row)
            srows = [{"x": round(s["x"], 1), "z": round(s["z"], 1), "y": round(float(ground.at(s["x"], s["z"])), 2),
                      "h": round(s["h"], 1), **({"hedge": True} if s["hedge"] else {})}
                     for s in shrubs if lc.tile_of(s["x"], s["z"]) == tid]
            doc = {"version": 1, "tile": tid, "x0": tx, "z0": tz,
                   "credit": "Geobasis NRW nDOM50 2023 / DOP10 2025 (dl-de/zero-2-0); © OpenStreetMap contributors, ODbL 1.0",
                   "shrubSize": 1.5, "trees": rows, "shrubs": srows}
            (a.out / tid / "trees.json").write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
            print(" ", tid, len(rows), "trees", dict(Counter(r["kind"] for r in rows)), dict(Counter(r["source"] for r in rows)),
                  f"median h {np.median([r['h'] for r in rows] or [0]):.1f} max {max((r['h'] for r in rows), default=0)}; shrubs {len(srows)}, hedge {sum('hedge' in s for s in srows)}")
        print(f"  {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()
