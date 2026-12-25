"""Builds the sound pack: python build.py <out folder> [id prefix ...]"""
import json, os, sys, time
import numpy as np
import dsp, pack, recipes

out = sys.argv[1]
only = sys.argv[2:]
rights = pack.Rights()
state = os.path.join(sources_work := pack.sources.WORK, "state.json")
done = json.load(open(state)) if os.path.exists(state) else {}
FOLDER = {"vehicle": "vehicle", "footsteps": "steps", "place": "place", "interface": "ui"}
for it in recipes.ITEMS:
    if only and not any(it["id"].startswith(p) for p in only):
        continue
    if not only and it["id"] in done:
        continue
    facts = [rights.of(s) for s in it["src"]]  # stops on an unusable licence
    try:
        x = it["make"]()
    except Exception as e:
        print("FAILED", it["id"], repr(e))
        continue
    is_loop = it["kind"] in ("engine", "loop", "bed")
    if it["kind"] != "bed":
        x = dsp.mono(x)
    y, level = pack.finish(x, it["kind"], is_loop)
    base = os.path.join(out, FOLDER[it["group"]], it["id"])
    pack.encode(pack.padded(y) if is_loop else y, base, it["kind"])
    rel = os.path.relpath(base, out)
    row = dict(id=it["id"], group=it["group"], kind=it["kind"], files={"ogg": rel + ".ogg", "m4a": rel + ".m4a"}, loop=is_loop,
               length=round(len(y) / dsp.SR, 4), channels=1 if y.ndim == 1 else 2, loudness=level, volume=it["volume"],
               refDistance=it["ref"], maxDistance=it["far"], variantOf=it["family"], **it["meta"])
    if is_loop:
        row.update(loopStart=pack.PAD, loopEnd=round(pack.PAD + len(y) / dsp.SR, 6))
        s, lv, usual = dsp.seam(y)
        row["_seam"] = [round(s, 2), round(lv, 2), round(usual, 2)]
    row["_peak"] = round(dsp.true_peak(y), 2)
    if it["kind"] == "engine" and hasattr(recipes.rev, "last"):
        row["_rev"] = recipes.rev.last
        del recipes.rev.last
    row["_facts"] = facts
    done[it["id"]] = row
    json.dump(done, open(state, "w"))
    print(it["id"], row["length"], level, row["_peak"], row.get("_seam", ""), row.get("_rev", ""), flush=True)
print("finished", len(done), "of", len(recipes.ITEMS))
