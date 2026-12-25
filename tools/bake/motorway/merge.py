# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "shapely>=2", "mapbox-earcut"]
# ///
"""Motorway corridors, last step: puts all layers of a stretch together (docs/dev/motorway.md).

    uv run tools/bake/motorway/merge.py <stretch folder>

Reads `parts/<square>/<layer>.npz` of every layer and writes bridges/<square>/bridges.glb and
tiles/<square>/buildings_col.bin; takes `layers/<layer>.json` (manifest entries of layers with files of their own) into the manifest.
"""
import json
import os
import sys
from pathlib import Path

import mesh as me

CREDIT = "Geobasis NRW, Datenlizenz Deutschland – Zero – 2.0; © OpenStreetMap contributors, ODbL 1.0"


def merge(out):
    m = json.loads((out / "manifest.json").read_text())
    models = []
    for t in m["tiles"]:
        soup = me.Soup([t["id"]])
        for f in sorted((out / "parts" / t["id"]).glob("*.npz")):
            soup.load(f, t["id"])
        glb, col = out / "bridges" / t["id"] / "bridges.glb", out / "tiles" / t["id"] / "buildings_col.bin"
        for f in (glb, col):
            f.unlink(missing_ok=True)
        tris = {k: n for k, n in soup.triangles(t["id"]).items() if k}
        if tris:
            soup.write_glb(glb, t["id"], CREDIT)
        data, n = soup.solids(t["id"])
        if n:
            col.write_bytes(data)
        t["tris"] = n
        t["files"] = {f.name: f.stat().st_size for f in sorted((out / "tiles" / t["id"]).iterdir())}
        models.append({"id": t["id"], "model": bool(tris)})
    m["bridges"] |= {"tiles": models, "bytes": sum(f.stat().st_size for f in (out / "bridges").rglob("*") if f.is_file())}
    for f in sorted((out / "layers").glob("*.json")) if (out / "layers").exists() else []:
        e = json.loads(f.read_text())
        m["credits"] = sorted(set(m["credits"]) | set(e.pop("credits", [])))
        m |= e
    if os.environ.get("BAKED_BY"):  # the commit of code and tools: a part is only served by a game that contains it
        m["motorwayBuild"] = os.environ["BAKED_BY"]
    (out / "manifest.json").write_text(json.dumps(m, ensure_ascii=False))
    print("merged", len(models), "squares:", sum(t["tris"] for t in m["tiles"]), "solid triangles,", round(m["bridges"]["bytes"] / 1e6, 1), "MB of models")


if __name__ == "__main__":
    merge(Path(sys.argv[1]))
