# /// script
# requires-python = ">=3.12,<3.13"
# ///
"""Deletes the state-mesh nodes whose squares are all done (wall colours measured) from <full>/mesh-cache/nodes.
Nodes within 200 m of an unfinished square stay, so that nothing is fetched twice."""
import json

import common as c


def main():
    cache = c.FULL / "mesh-cache"
    todo = [tuple(int(v) for v in k.split("_")) for k in c.tiles_doc()["stateTiles"] if not (c.FULL / "facades" / f"{k}.json").exists()]
    # large pieces belong to several squares: whatever an unfinished one lists stays as well
    needed = {q["geometry"] for k in todo for f in [cache / "tiles" / f"{k[0]}_{k[1]}.json"] if f.exists() for q in json.loads(f.read_text())["nodes"]}
    n = size = 0
    for f in (cache / "tiles").glob("*.json"):
        for q in json.loads(f.read_text())["nodes"]:
            if q["geometry"] in needed:
                continue
            e, m = q["center"][:2]
            if any(k[0] * 1000 - 200 < e < k[0] * 1000 + 1200 and k[1] * 1000 - 200 < m < k[1] * 1000 + 1200 for k in todo):
                continue
            for p in (cache / "nodes" / f"{q['geometry']}.drc", cache / "nodes" / f"{q['texture']}.jpg"):
                if not p.exists():
                    continue
                size += p.stat().st_size
                p.unlink()
                n += 1
    print(f"mesh cache: {n} files deleted, {size / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
