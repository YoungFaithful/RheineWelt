# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "mapbox-earcut"]
# ///
"""Builds every model of the kit: uv run build.py --out <street folder>"""
import argparse, json, pathlib
from base import K
import lamps, seats_bins, edges_signs, clutter  # noqa: F401  (they fill K)
from meshkit import Mesh, write_glb
ap = argparse.ArgumentParser(); ap.add_argument("--out", required=True); OUT = pathlib.Path(ap.parse_args().out); (OUT / "models").mkdir(parents=True, exist_ok=True)
for old in (OUT / "models").glob("*.glb"): old.unlink()
man = {"version": 1, "units": "metres, y up, origin on the ground, front towards -z", "textures": ["kit_color.jpg", "kit_orm.jpg", "kit_normal.jpg", "signs.jpg", "prints.jpg", "cutout.png", "decals.png"],
       "materials": {"street-kit": "all opaque parts; colour = atlas x vertex colour", "street-signs": "road sign faces", "street-prints": "labels, posters, panels", "street-cutout": "alpha-tested, double-sided", "street-decal": "blended ground pictures: polygonOffset -2, no shadow casting, depthWrite off", "street-glass": "transparent, no texture: depthWrite off", "street-glow": "light sources; colour = vertex colour; dark by day, at night draw unlit with intensity 3-8"},
       "sharing": "Every GLB names the same materials and points to the same texture files. Load the kit's materials once and replace by name, otherwise each model uploads its own copies.",
       "farDistance": {"default": 40, "lamps": 60, "note": "metres at which the far level may take over"}, "models": []}
bad = []
for i, (k, d) in enumerate(K.items()):
    e = {"id": k, "what": d["what"], "tags": d["tags"], "files": {}, "tris": {}}
    for lv, q in (("near", 1), ("far", 0)) if d["far"] else (("near", 1),):
        m = Mesh(seed=100 + i); d["fn"](m, q); f = f"models/{k}{'' if q else '.far'}.glb"; write_glb(m, OUT / f, k, dirt=not k.startswith("decal")); e["files"][lv] = f; e["tris"][lv] = m.tris()
        if q: lo, hi = m.bounds(); e["size"] = [round(float(v), 2) for v in hi - lo]; e["min"] = [round(float(v), 2) for v in lo]; e["materials"] = ["street-" + p for p in m.parts]
    if d["far"] and e["tris"]["far"] > .8 * e["tris"]["near"]: (OUT / e["files"].pop("far")).unlink(); e["tris"].pop("far")
    if e["tris"]["near"] > 3000 or e["tris"].get("far", 0) > 400: bad.append((k, e["tris"]))
    e["collision"] = d["collision"]; e["place"] = d["place"]
    for x in ("light", "length", "post", "swap", "stvo", "parts", "guess"):
        if d.get(x) is not None: e["collisionParts" if x == "parts" else x] = d[x]
    man["models"].append(e)
(OUT / "manifest.json").write_text(json.dumps(man, ensure_ascii=False, indent=1))
for e in man["models"]: print(f"{e['id']:24} {str(e['size']):20} {e['tris']}")
print(len(man["models"]), "models,", sum(p.stat().st_size for p in (OUT / "models").iterdir()) // 1024, "KB; heavy:", bad)
