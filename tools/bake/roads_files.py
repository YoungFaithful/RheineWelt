"""Writes the files of roads_geom.py and checks them. What each file is for: docs/contracts/world.md, 'Real streets'"""
import json
import struct
from collections import Counter, defaultdict

import numpy as np
import shapely
from PIL import Image, ImageDraw

import roads_common as rc
from roads_mesh import polys

CREDIT = "© OpenStreetMap contributors, ODbL 1.0; Geobasis NRW DGM1 2022, DOP10 2025, LoD2 (dl-de/zero-2-0)"
PATCH = {"road": 1, "pave": 2, "verge": 4, "gravel": 3, "ballast": 10}


def tile_of(x, z):
    return f"{int(min(max(x, 0), 999.99) // 500)}_{int(min(max(z, -1000), -0.01) // 500)}"


def here(x, z):
    """Streets are planned beyond the square kilometre; only what lies inside belongs to it."""
    return not rc.KM or (0 <= x < 1000 and -1000 <= z < 0)


def burn(img, geom, value, ox, oz):
    m = Image.new("L", img.size, 0)
    d = ImageDraw.Draw(m)
    f = lambda c: [((x - ox) * 1024 / 500, (z - oz) * 1024 / 500) for x, z in np.asarray(c)]
    for p in polys(geom.intersection(shapely.box(ox, oz, ox + 500, oz + 500))):
        d.polygon(f(p.exterior.coords), fill=1)
        for h in p.interiors:
            d.polygon(f(h.coords), fill=0)
    a = np.array(img)
    a[np.array(m) > 0] = value
    return Image.fromarray(a)


def write_all(out, bag, marks, col, runs, backs, items, parking, crossings, skipped, C, raised, V, level, bed, rail_bed, everything, ground, T, junc, raillen, solid_u, problems, ways, lift_road):
    report = {"tiles": {}}
    # ---- which terrain triangles lie completely under the new surfaces
    ii, jj = np.meshgrid(np.arange(500) * 2.0, np.arange(500) * 2.0 - 1000)
    org = np.stack([ii.ravel(), jj.ravel()], 1)
    cover = everything.buffer(0.01).buffer(-0.04)
    shapely.prepare(cover)
    hide = []
    for t in ([[0, 0], [0, 2], [2, 0]], [[2, 0], [0, 2], [2, 2]]):
        tri = np.array(t, float)[None] + org[:, None]
        inside = np.all([shapely.contains_xy(cover, tri[:, k, 0], tri[:, k, 1]) for k in range(3)], 0)
        inside[inside] = shapely.contains(cover, shapely.polygons(tri[inside]))
        hide.append(inside.reshape(500, 500))
    # ---- collision, by tile
    P = np.concatenate(col) if col else np.zeros((0, 3, 3))  # nothing but field tracks
    c = P.mean(1)
    ct = np.array([tile_of(x, z) for x, z in c[:, [0, 2]]], str)
    tri_total = 0
    for t in rc.TILES:
        ix, iz = map(int, t.split("_"))
        d = out / rc.real(t)
        d.mkdir(parents=True, exist_ok=True)
        bag.write(d / "roads.glb", t, {"credit": CREDIT, "uv0": "metres", "uv1": "x dirt towards the gutter, y opacity"})
        marks.write(d / "markings.glb", t, {"credit": CREDIT, "uv1": "y opacity", "depthOffset": "0.004 m above the road plus polygonOffset -2/-2"})
        q = P[ct == t].reshape(-1, 3)
        _, first, inv = np.unique(np.round(q, 3), axis=0, return_index=True, return_inverse=True) if len(q) else (0, np.zeros(0, int), np.zeros(0, int))
        idx = inv.reshape(-1, 3)
        idx = idx[(idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2])]
        v = np.round(q[first] + [rc.SHIFT[0], 0, rc.SHIFT[1]], 3).astype("<f4")
        (d / "collision.bin").write_bytes(struct.pack("<II", len(v), len(idx)) + v.tobytes() + idx.astype("<u4").tobytes())
        n, m = bag.tris(t), marks.tris(t)
        tri_total += sum(n.values()) + sum(m.values())
        # ---- kerb lines
        edges = []
        for k, r in enumerate(runs):
            s, p, nn = r.stations()
            mid = (p[1:] + p[:-1]) / 2
            own = np.array([tile_of(*x) == t for x in mid])
            if not own.any():
                continue
            h = r.k(s)
            depth = np.zeros(len(p))
            for o in np.arange(0.4, 7, 0.4):
                depth[shapely.contains_xy(raised, *(p + nn * o).T) & (depth >= o - 0.5)] = o + 0.2
            e = np.flatnonzero(np.diff(np.concatenate([[0], own.astype(int), [0]])))
            for part, (a, b) in enumerate(zip(e[::2], e[1::2])):
                edges.append({"id": f"k{rc.KM}_{k}" if rc.KM else f"k{k}", "part": part, "road": r.way.r["id"], "class": r.way.cls, "name": r.way.name or None, "behind": r.behind,
                              "line": [round(float(x), 2) for x in rc.moved(p[a:b + 1], 1)], "top": [round(float(x), 3) for x in h[a:b + 1]],
                              "depth": [round(float(x), 1) for x in depth[a:b + 1]],
                              "drops": [[round(float(max(x0, s[a]) - s[a]), 1), round(float(min(x1, s[b]) - s[a]), 1), why] for x0, x1, why in r.drops if x1 > s[a] and x0 < s[b]]})
        pk = [x | {"line": [round(q, 2) for q in rc.moved(x["line"], 1)]} for x in parking if here(*np.mean(rc.pairs(x["line"]), 0)) and tile_of(*np.mean(rc.pairs(x["line"]), 0)) == t]
        (d / "edges.json").write_text(json.dumps({"version": 1, "tile": rc.real(t), "credit": CREDIT, "side": "the pavement lies to the RIGHT of the line direction", "kerbs": edges, "parking": pk}, ensure_ascii=False, separators=(",", ":")))
        mk = []
        for it in items:
            if here(*it["at"]) and tile_of(*it["at"]) == t:
                mk.append({k: v for k, v in it.items() if k != "poly"} | {"at": [round(q, 2) for q in rc.moved(it["at"], 1)], "y": round(float(T.at(*it["at"])), 2)})
        (d / "markings.json").write_text(json.dumps({"version": 1, "tile": rc.real(t), "credit": CREDIT, "note": "size = metres across, along; dir = degrees clockwise from north, along the marking", "markings": mk}, separators=(",", ":")))
        # ---- ground-class corrections
        ox, oz = ix * 500, iz * 500
        old = np.array(Image.open(rc.LAYERS / rc.real(t) / "surface.png"))
        img = Image.fromarray(np.zeros((1024, 1024), np.uint8))
        for k, g in level.items():
            img = burn(img, g.buffer(0.15), 3 if "gravel" in k else 7 if "earth" in k else 1 if "asphalt" in k else 2, ox, oz)
        img = burn(img, rail_bed, 10, ox, oz)
        img = burn(img, bed.buffer(0.2), 2, ox, oz)
        img = burn(img, raised.buffer(0.35), 2, ox, oz)
        img = burn(img, V.intersection(raised).buffer(-0.1), 4, ox, oz)
        img = burn(img, C.buffer(0.2), 1, ox, oz)
        new = np.array(img)
        new[(new == old) | (old == 11)] = 0
        Image.fromarray(new).save(d / "surface_patch.png", optimize=True)
        bits = np.stack([h[(iz + 2) * 250:(iz + 3) * 250, ix * 250:(ix + 1) * 250] for h in hide], 2)
        (d / "terrain_hide.bin").write_bytes(np.packbits(bits.reshape(-1), bitorder="little").tobytes())
        kinds = Counter(x["kind"] for x in mk)
        report["tiles"][rc.real(t)] = {"triangles": sum(n.values()), "byKind": n, "markingTriangles": sum(m.values()), "collisionTriangles": int(len(idx)), "markings": dict(kinds),
                              "kerbMetres": round(sum(float(np.hypot(*np.diff(rc.pairs(e["line"]), axis=0).T).sum()) for e in edges)), "parkingMetres": round(sum(x["length"] for x in pk)),
                              "hiddenTerrainTriangles": int(bits.sum()), "patchedShare": round(float((new > 0).mean()), 4),
                              "bytes": {f.name: f.stat().st_size for f in sorted(d.iterdir())}}

    # ---------------------------------------------------------------- checks
    for (t, name), l in bag.d.items():
        k = name.rsplit("_", 1)[0]
        if k.startswith("road_"):
            q = np.concatenate(l)[:, :, :3].reshape(-1, 3)
            dy = q[:, 1] - T.at(q[:, 0], q[:, 2])
            lo, hi = float(dy.min()), float(dy.max())
            a, b = report.setdefault("roadAboveTerrain", [9, -9])
            report["roadAboveTerrain"] = [round(min(a, lo), 3), round(max(b, hi), 3)]
            if lo < -0.001 or hi > 0.06:
                problems.append(f"{t} {name}: road {lo:.3f} to {hi:.3f} m off the terrain")
            # inside long kerb strips the terrain may bend between two stations
            tri = np.concatenate(l)[:, :, :3]
            c = tri.mean(1)
            gap = c[:, 1] - T.at(c[:, 0], c[:, 2])
            # one spot beside the brook drops 40 cm within a metre; other squares have banks of 3 m right at a road
            if gap.min() < (-0.3 if rc.KM else -0.12):
                w = np.argmin(gap)
                problems.append(f"{t} {name}: terrain {-gap.min():.3f} m above the road inside a triangle at {np.round(tri[w], 2).tolist()}")
            report["roadLowestInsideTriangle"] = round(min(report.get("roadLowestInsideTriangle", 9), float(gap.min())), 3)
            report["shareUnderTerrain"] = round(max(report.get("shareUnderTerrain", 0), float((gap < 0).mean())), 4)
    over = float(shapely.union_all([C, raised]).intersection(solid_u).area)
    report["overlapWithBuildings_m2"] = round(over, 3)
    if over > 0.5:
        problems.append(f"{over:.1f} m2 of street inside building footprints")
    lap = {"carriageway/pavement": C.intersection(raised).area} | {k: g.intersection(shapely.union_all([C, raised])).area for k, g in level.items()} | {"tram_bed": bed.intersection(shapely.union_all([C, raised, rail_bed, *level.values()])).area}
    report["overlapOfSurfaces_m2"] = {k: round(float(v), 3) for k, v in lap.items()}
    if max(v for k, v in lap.items() if not k.startswith("path_")) > 1 or max(lap.values()) > (5 if rc.KM else 1):  # m2 per state square; a path half over a kerb is not worth a stop
        problems.append(f"surfaces overlap: {lap}")
    # borders: every draped surface must have the same points on both sides
    miss = {}
    for axis, at, pairs_ in ((0, 500.0, (("0_-2", "1_-2"), ("0_-1", "1_-1"))), (2, -500.0, (("0_-2", "0_-1"), ("1_-2", "1_-1")))):
        for ta, tb in pairs_:
            sets = []
            for t in (ta, tb):
                pts = set()
                for (tt, name), l in bag.d.items():
                    if tt == t and name.startswith(("road_", "pave_", "verge_", "drive_", "path_", "ballast")) and "edge" not in name:
                        q = np.concatenate(l)[:, :, :3].reshape(-1, 3)
                        q = q[np.abs(q[:, axis] - at) < 1e-4]
                        pts |= {(name.rsplit("_", 1)[0], round(float(x[2 - axis]), 2), round(float(x[1]), 2)) for x in q}
                sets.append(pts)
            A, B = sets
            lonely = sum(not any((k, round(u + du, 2), round(y + dy, 2)) in o for du in (-.01, 0, .01) for dy in (-.01, 0, .01)) for s, o in ((A, B), (B, A)) for k, u, y in s)
            miss[f"{ta}|{tb}"] = [len(A), len(B), lonely]
            if lonely > 0.04 * max(1, len(A) + len(B)):
                problems.append(f"border {ta}|{tb}: {lonely} of {len(A) + len(B)} points have no partner")
    report["borderPoints[a,b,withoutPartner]"] = miss
    report |= {"trianglesTotal": tri_total, "kerbKm": round(sum(r.s[-1] for r in runs) / 1000, 2), "junctions": len(junc), "crossings": len(crossings),
               "crossingKinds": dict(Counter(x["kind"] for x in crossings)), "droppedKerbs": dict(Counter(w for r in runs for *_, w in r.drops)),
               "carriageway_m2": round(C.area), "raised_m2": round(raised.area), "parkingMetres": round(sum(x["length"] for x in parking)), "railMetres": {k: round(v) for k, v in raillen.items()},
               "carRoadKm": round(sum(v.L for v in ways) / 1000, 2), "leftOut": skipped}
    if tri_total > max(500000, 32000 * sum(v.L for v in ways) / 1000):  # the first square has 29,000 for each km of street
        problems.append(f"{tri_total} triangles")
    (out / (f"report_{rc.KM}.json" if rc.KM else "report.json")).write_text(json.dumps(report, indent=1, ensure_ascii=False))
    print(json.dumps({k: v for k, v in report.items() if k not in ("leftOut", "tiles")}, indent=1, ensure_ascii=False))
    for t, r in report["tiles"].items():
        print(t, r["triangles"], r["byKind"], "marks", r["markingTriangles"], r["markings"], "col", r["collisionTriangles"], "kerb", r["kerbMetres"], "bytes", r["bytes"])
