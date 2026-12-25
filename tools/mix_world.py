#!/usr/bin/env python3
"""The larger world with the hand-finished centre: a folder of links and one joined manifest.

    python3 tools/mix_world.py --centre ~/game-world --around ~/game-world-full-stable --out <folder>

Every tile, its houses and its streets come from `--around`, except the tiles that `--centre` has:
those, their bridges, and the centre's landmarks and fences, come from `--centre` (the world with the
bridges, landmarks and corrections made by hand); bridges of the other tiles and landmarks that only
`--around` has come from there. Both worlds must be baked in the same format; the script
stops if they are not. `--link-as` is the path the links name for the centre, when the folder read
now is moved afterwards (tools/stable.sh). Nothing is copied. An `--out` that this script made before is
deleted first; any other folder that is not empty stops it (tools/own_folder.py).

Three worlds (the rest of the city around the four southern districts around the centre): twice, the outer pair first:

    python3 tools/mix_world.py --centre <south copy> --around <city copy> --out <a>
    python3 tools/mix_world.py --centre ~/game-world --around <a> --out <folder>

Fences come from both when both have them. The far version (`overview/`) is joined per tile when both have one.
"""
import argparse
import json
import os
from pathlib import Path

import own_folder

ap = argparse.ArgumentParser()
ap.add_argument("--centre", type=Path, required=True)
ap.add_argument("--around", type=Path, required=True)
ap.add_argument("--out", type=Path, required=True)
ap.add_argument("--link-as", type=Path, default=None)
a = ap.parse_args()
centre_link = (a.link_as or a.centre).resolve() if a.link_as is None else a.link_as
c = json.loads((a.centre / "manifest.json").read_text())
f = json.loads((a.around / "manifest.json").read_text())
for k in ("version", "origin", "tileSize", "step", "samples", "surfaceClasses"):
    assert c.get(k) == f.get(k), f"the two worlds differ in `{k}`: not the same format"
kit = lambda w: sorted((p.name, p.stat().st_size) for p in (w / "houses" / "kit").iterdir())
assert kit(a.centre) == kit(a.around), "the two worlds have different house kits"

mine = {t["id"] for t in c["tiles"]}
own_folder.fresh(a.out, [a.centre, a.around], "mix_world")
for part in ("tiles", "houses", "roads"):
    (a.out / part).mkdir(parents=True)
    for d in sorted((a.around / part).iterdir()):
        if d.name not in mine:
            os.symlink(d.resolve(), a.out / part / d.name)
    for d in sorted((a.centre / part).iterdir()):
        if d.name in mine or d.name == "kit":
            if (a.out / part / d.name).is_symlink():
                (a.out / part / d.name).unlink()
            os.symlink(centre_link / part / d.name, a.out / part / d.name)
cf, ff = c.get("barriers"), f.get("barriers")
if cf and ff:
    (a.out / "barriers").mkdir()
    for t in ff["tiles"]:
        if t not in mine:
            os.symlink((a.around / ff["path"] / f"{t}.json").resolve(), a.out / "barriers" / f"{t}.json")
    for t in cf["tiles"]:
        os.symlink(centre_link / cf["path"] / f"{t}.json", a.out / "barriers" / f"{t}.json")
elif cf:
    os.symlink(centre_link / "barriers", a.out / "barriers")
# bridges per tile: the centre's own in its tiles, the larger bake's elsewhere; its list of decks covers both
cb, fb = c.get("bridges"), f.get("bridges")
if cb or fb:
    (a.out / "bridges").mkdir()
    for t in (fb or {}).get("tiles", []):
        if t["id"] not in mine:
            os.symlink((a.around / fb["path"] / t["id"]).resolve(), a.out / "bridges" / t["id"])
    for t in (cb or {}).get("tiles", []):
        os.symlink(centre_link / cb["path"] / t["id"], a.out / "bridges" / t["id"])
    lists = [json.loads(p.read_text()) for w, b in ((a.around, fb), (a.centre, cb)) if b and (p := w / b["path"] / "crossings.json").exists()]
    if len(lists) == 2 and "tubes" in lists[0]:  # the rest of the city around the southern districts: neither knows the other's decks
        key = lambda e: json.dumps(e.get("ways") or e.get("way") or e.get("structure") or e, sort_keys=True)
        both = dict(lists[0])
        for k, v in lists[1].items():
            if isinstance(v, list):
                seen = {key(e) for e in both.get(k, []) if isinstance(e, dict)}
                both[k] = both.get(k, []) + [e for e in v if not isinstance(e, dict) or key(e) not in seen]
        (a.out / "bridges" / "crossings.json").write_text(json.dumps(both, ensure_ascii=False))
    elif fb and (a.around / fb["path"] / "crossings.json").exists():
        os.symlink((a.around / fb["path"] / "crossings.json").resolve(), a.out / "bridges" / "crossings.json")
    elif cb and (a.centre / cb["path"] / "crossings.json").exists():
        os.symlink(centre_link / cb["path"] / "crossings.json", a.out / "bridges" / "crossings.json")
# landmarks: the centre's own, and those only the larger bake has (churches outside the centre)
cl, fl = c.get("landmarks", []), f.get("landmarks", [])
more = [l for l in fl if l["name"] not in {x["name"] for x in cl}]
if cl or more:
    (a.out / "landmarks").mkdir()
    for l in cl:
        os.symlink(centre_link / l["path"], a.out / "landmarks" / l["name"])
    for l in more:
        os.symlink((a.around / l["path"]).resolve(), a.out / "landmarks" / l["name"])
oc, of = a.centre / "overview", a.around / "overview"
if oc.exists() and of.exists():  # the centre's far tiles where it has them, the other world's elsewhere
    (a.out / "overview").mkdir()
    mc, mf = (json.loads((o / "manifest.json").read_text()) for o in (oc, of))
    own = {t["id"] for t in mc["tiles"]}
    rest = [t for t in mf["tiles"] if t["id"] not in own]
    for src, link, ts in ((oc, (a.link_as or oc.parent.resolve()) / "overview", mc["tiles"]), (of, None, rest)):
        for t in ts:
            for e in ("bin", "webp"):
                n = f"{t['id']}.{e}"
                os.symlink(link / n if link else (src / n).resolve(), a.out / "overview" / n)
    wc, wf = (json.loads((o / "water.json").read_text()) for o in (oc, of))
    water = json.dumps(wc | {"water": wc["water"] + [w for w in wf["water"] if w["tile"] not in own]}, ensure_ascii=False, separators=(",", ":"))
    (a.out / "overview" / "water.json").write_text(water)
    ts = sorted(mc["tiles"] + rest, key=lambda t: (t["z0"], t["x0"]))
    (a.out / "overview" / "manifest.json").write_text(json.dumps(mf | {"tiles": ts, "bytes": sum(sum(t["bytes"].values()) for t in ts) + len(water.encode()), "credits": sorted(set(mc["credits"]) | set(mf["credits"]))}, ensure_ascii=False))
elif of.exists():
    os.symlink(of.resolve(), a.out / "overview")

m = dict(f)
m["tiles"] = [t for t in f["tiles"] if t["id"] not in mine] + c["tiles"]
for part in ("houses", "roads"):
    m[part] = dict(f[part]) | {"tiles": [t for t in f[part]["tiles"] if t not in mine] + [t for t in c[part]["tiles"]]}
if cf and ff:
    m["barriers"] = ff | {"path": "barriers", "tiles": [t for t in ff["tiles"] if t not in mine] + cf["tiles"], "bytes": ff["bytes"] + cf["bytes"]}
elif cf:  # fences only where the centre has them
    m["barriers"] = cf
else:
    m.pop("barriers", None)
m.pop("bridges", None)
if cb or fb:
    tiles = [t for t in (fb or {}).get("tiles", []) if t["id"] not in mine] + (cb or {}).get("tiles", [])
    m["bridges"] = dict(fb or cb) | {"path": "bridges", "tiles": tiles, "bytes": (fb or {}).get("bytes", 0) + (cb or {}).get("bytes", 0)}
m.pop("far", None)  # belongs to the tiles of one source: run tools/far.mjs on the joined world
m.pop("landmarks", None)
if cl or more:
    m["landmarks"] = [dict(l) | {"path": f"landmarks/{l['name']}"} for l in cl + more]
for part in ("roadside", "structures", "weeds", "graffiti"):  # the motorways' own layers (docs/dev/motorway.md): a folder of files per square and one entry each
    e = [(w, w_m[part]) for w, w_m in ((a.centre, c), (a.around, f)) if part in w_m]  # the centre's files win, as with its tiles
    if e:
        (a.out / part).mkdir()
        for w, q in e:
            for p in (w / q["path"]).iterdir():
                if not (a.out / part / p.name).exists():
                    os.symlink(p.resolve(), a.out / part / p.name)
        m[part] = {**e[0][1], "path": part, "tiles": sorted({t for _, q in e for t in q["tiles"]}), "bytes": sum(q["bytes"] for _, q in e)}
cbd, fbd = c.get("bounds"), f.get("bounds")
if cbd and fbd:  # the outline of both together: neither need lie inside the other
    m["bounds"] = {"x0": min(cbd["x0"], fbd["x0"]), "x1": max(cbd["x1"], fbd["x1"]), "z0": min(cbd["z0"], fbd["z0"]), "z1": max(cbd["z1"], fbd["z1"])}
m["credits"] = sorted(set(f.get("credits", [])) | set(c.get("credits", [])))
m["mixed"] = {"centre": sorted(mine), "about": "centre tiles, bridges and landmarks from the hand-finished world, the rest from the larger bake"}
(a.out / "manifest.json").write_text(json.dumps(m, ensure_ascii=False))
print(f"mixed world: {len(m['tiles'])} tiles, {len(mine)} of them from the centre, in {a.out}")
