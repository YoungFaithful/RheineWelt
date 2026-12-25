#!/usr/bin/env python3
"""The whole chain for one ring of the city (city.py), as a list of small steps that can be stopped and started again.

    AREA_HOME=<home> AREA_WORLD=<world> AREA_LIVE=<kit> BAKE_RAW=<home>/raw-links python3 tools/bake/full_area/chain.py --ring 1 [--jobs 4] [--squares E_N,E_N]

A finished step leaves <home>/status/{step}.ok, its output is <home>/logs/{step}.log; a failed step is tried twice, then the
steps that need it are left out and the others go on. <home>/status.txt tells the state in one look.
Order per square kilometre: raw files, map layer, trees, ground classes, wall colours, first bake (ground, outlines), street
widths, streets; then the decks of the ring at once (they need all ground and streets), house fronts, second bake, barriers.
"""
import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
F, W = Path(os.environ["AREA_HOME"]), Path(os.environ["AREA_WORLD"])
RAW, OK, LOG = F / "raw-links", F / "status", F / "logs"
MIN_GB = float(os.environ.get("AREA_MIN_FREE", 60e9)) / 1e9


def near(k, r=1):
    e, n = map(int, k.split("_"))
    return [f"{e + a}_{n + b}" for a in range(-r, r + 1) for b in range(-r, r + 1) if a or b]


def plan(doc, ring, squares, redo=()):
    """{step: (command, steps before it, exclusive resource or None)}"""
    all_ = {k: r for r, ks in doc["rings"].items() for k in ks}
    new = [k for k in doc["rings"][str(ring)] if not squares or k in squares]
    here = set(new)
    halo = sorted({q for k in new for q in near(k) if q in all_} - here)  # their map layer is needed at the border
    old = [k for k in all_ if int(all_[k]) < ring and (k in halo or k in redo)]  # built before: bridges over the border are finished there now
    uv = lambda script, *a: ["uv", "run", "-q", str(REPO / "tools/bake" / script), *map(str, a)]
    lay, roads, decks, world = F / "layers", F / "roads", F / "bridges", W / "tiles"
    tag = f"ring{ring}" if not squares else "trial"
    S = {}

    def add(name, cmd, deps=(), only=None):
        S[name] = (cmd, [d for d in deps], only)

    for k in [*new, *halo]:
        add(f"fetch-{k}", uv("full_area/fetch.py", "--tiles", k), only="net")
    for k in [*new, *halo]:
        add(f"osm-{k}", uv("osm_layer.py", "--tiles", k, "--pickle", F / "osm_all.pkl", "--out", lay), [f"fetch-{q}" for q in [k, *near(k)] if f"fetch-{q}" in S])
    add(f"lids-{tag}", uv("full_area/lids.py"), [f"fetch-{k}" for k in [*new, *halo]])  # changes ground files: before anything reads them
    for k in new:
        fetched = [f"lids-{tag}"]
        add(f"trees-{k}", uv("trees.py", "--tiles", k, "--out", lay), [f"osm-{k}", *fetched])
        add(f"surface-{k}", uv("surface.py", "--tiles", k, "--out", lay), [f"osm-{k}", *fetched])
        add(f"gaps-{k}", uv("fill_gaps.py", "--tiles", k, "--out", lay), [f"trees-{k}", f"surface-{k}"])
        add(f"mesh-{k}", uv("mesh_fetch.py", "--tile", k, "--cache", F / "mesh-cache", "--parallel", 2, "--buildings", RAW / f"LoD2_32_{k}_1_NW.gml"), [f"fetch-{k}"], "mesh")
        add(f"colours-{k}", uv("facades.py", "--tile", k, "--raw", RAW, "--cache", F / "mesh-cache", "--out", F / "facades"), [f"mesh-{k}"])
        add(f"base1-{k}", uv("bake.py", "--raw", RAW, "--tiles", k, "--out", W, "--layers", lay, "--facades", F / "facades", "--parts-later"), [f"gaps-{k}"], "world")
    for k in new:
        around = [f"base1-{q}" for q in [k, *near(k)] if q in here] + [f"osm-{q}" for q in near(k) if f"osm-{q}" in S]
        photo = doc["raw"][k]["dop_jp2_f10"]["name"]
        add(f"measure-{k}", uv("roads_measure.py", "--km", k, "--photo", RAW / photo, "--out", roads, "--layers", lay, "--world", world), around)
        add(f"overview-{k}", uv("full_area/overview.py", "--tiles", k), [f"lids-{tag}"], "overview")
    for k in new:
        e, n = map(int, k.split("_"))
        first = [f"{e + 1}_{n}", f"{e - 1}_{n}", f"{e}_{n + 1}", f"{e}_{n - 1}"] if (e + n) % 2 else []  # of two neighbours one takes over the other's street ends
        add(f"streets-{k}", uv("roads_geom.py", "--note-small", "--km", k, "--out", roads, "--layers", lay, "--world", world),
            [f"measure-{q}" for q in [k, *near(k)] if q in here] + [f"streets-{q}" for q in first if q in here])
    for k in redo:  # squares of an earlier ring whose ground or streets have changed
        e, n = map(int, k.split("_"))
        add(f"base1-{k}-redo{ring}", uv("bake.py", "--raw", RAW, "--tiles", k, "--out", W, "--layers", lay, "--facades", F / "facades", "--parts-later"), [f"lids-{tag}"], "world")  # not before the neighbours' heights are there: the borders are shared
        first = [f"{e + 1}_{n}", f"{e - 1}_{n}", f"{e}_{n + 1}", f"{e}_{n - 1}"] if (e + n) % 2 else []
        add(f"streets-{k}-redo{ring}", uv("roads_geom.py", "--note-small", "--km", k, "--out", roads, "--layers", lay, "--world", world),
            [f"base1-{q}-redo{ring}" for q in [k, *near(k)] if q in redo] + [f"streets-{q}-redo{ring}" for q in first if q in redo])
    parts = ["--raw", RAW, "--out", W, "--layers", lay, "--facades", F / "facades", "--roads", roads]
    full = [*parts, "--houses", F / "buildings-detail", "--bridges", decks]
    earlier = ["--houses", F / "buildings-detail", "--bridges", decks] if ring > 1 else []
    add(f"attach1-{tag}", uv("bake.py", "--attach", *parts, *earlier, "--no-barriers"), [f"streets-{k}" for k in new] + [f"streets-{k}-redo{ring}" for k in redo], "world")
    add(f"decks-{tag}", uv("full_area/decks.py", "--near", F / "near-none", "--squares", ",".join([*new, *old]), f"--tag=-{tag}", "--plots", F / "plots" / tag), [f"attach1-{tag}"], "world")
    again = f"-after{ring}"
    for k in [*new, *old]:
        n = "" if k in here else again
        add(f"houses-{k}{n}", uv("facade_gen.py", "--raw", RAW, "--state-tile", k, "--out", F / "houses-km" / k, "--facades", F / "facades", "--layers", lay, "--landmarks", decks), [f"decks-{tag}"] + ([f"colours-{k}"] if k in here else []))
    add(f"collect-{tag}", uv("full_area/houses.py"), [f"houses-{k}{'' if k in here else again}" for k in [*new, *old]], "world")
    for k in [*new, *old]:
        n = "" if k in here else again
        add(f"base2-{k}{n}", uv("bake.py", "--tiles", k, *full, "--parts-later"), [f"collect-{tag}", f"decks-{tag}"], "world")
    add(f"attach2-{tag}", uv("bake.py", "--attach", *full, "--no-barriers"), [f"base2-{k}{'' if k in here else again}" for k in [*new, *old]], "world")
    e0 = lambda k: ((int(k[:3]) - 351) * 2, (5669 - int(k[4:])) * 2 - 2)
    for k in [*new, *old]:
        fence = [f"{e0(k)[0] + i}_{e0(k)[1] + j}" for i in (0, 1) for j in (0, 1)]
        add(f"barriers-{k}{'' if k in here else again}", uv("barriers.py", "--world", W, "--parts", "--tiles=" + ",".join(fence)), [f"attach2-{tag}"])  # guard rails, walls, fences: from the finished world
    add(f"barriers-{tag}", uv("barriers.py", "--world", W, "--list"), [f"barriers-{k}{'' if k in here else again}" for k in [*new, *old]], "world")
    return S


def busy():
    free = os.statvfs(F).f_bavail * os.statvfs(F).f_frsize / 1e9
    mem = int("".join(ch for ch in subprocess.run(["memory_pressure"], capture_output=True, text=True).stdout.strip().splitlines()[-1] if ch.isdigit()))
    if free < MIN_GB:
        return f"disk {free:.0f} GB free, {MIN_GB:.0f} must stay"
    if mem < 30:
        return f"memory {mem} % free"
    if os.getloadavg()[0] > 12:
        return f"load {os.getloadavg()[0]:.1f}"
    return None


def crowded():
    """A side run gives way: at most four of my programs at once, and none beside the steps that run four wide."""
    n = subprocess.run(["pgrep", "-f", "^uv run -q .*tools/bake/"], capture_output=True, text=True).stdout.count("\n")
    main = (F / "status.txt").read_text() if (F / "status.txt").exists() else ""
    if n >= 3 or "attach2-" in main.partition("running")[2].partition("\n")[0] or "barriers-" in main.partition("running")[2].partition("\n")[0]:
        return "the main run needs the room"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--ring", type=int, required=True)
    ap.add_argument("--jobs", type=int, default=4)
    ap.add_argument("--squares", type=lambda t: t.split(","))
    ap.add_argument("--redo", type=lambda t: t.split(","), default=[], help="squares of earlier rings to build again")
    ap.add_argument("--hold", help="stop before steps whose name starts like this")
    ap.add_argument("--only", type=lambda t: tuple(t.split(",")), help="side run beside the chain of an earlier ring: only steps of these kinds (mesh), one at a time")
    a = ap.parse_args()
    side = "-side" if a.only else ""
    for d in (OK, LOG, F / "raw", F / "roads", F / "layers", F / "facades", F / "overview", F / "houses-km", F / "near-none"):
        d.mkdir(parents=True, exist_ok=True)
    (F / "near-none/crossings.json").write_text(json.dumps({"version": 1, "crossings": [], "upperLines": []}))
    (F / "near-none/manifest.json").write_text(json.dumps({"replaces": []}))
    S = plan(json.loads((F / "tiles.json").read_text()), a.ring, a.squares, a.redo)
    while a.hold and (gone := {s for s, (_, deps, _) in S.items() if s.startswith(a.hold) or any(d not in S for d in deps)}):
        S = {s: v for s, v in S.items() if s not in gone}
    if a.only:
        a.jobs = 1
        S = {s: v for s, v in S.items() if s.split("-")[0] in a.only and all((OK / f"{d}.ok").exists() or d.split("-")[0] in a.only for d in v[1])}
        S = {s: (cmd, [d for d in deps if d in S], only) for s, (cmd, deps, only) in S.items()}
        if a.only == ("mesh",):  # the building file alone is enough; new height files would change the borders of the ring that is being baked
            S = {}
            for k in json.loads((F / "tiles.json").read_text())["rings"][str(a.ring)]:
                S[f"lod2-{k}"] = (["uv", "run", "-q", str(REPO / "tools/bake/full_area/fetch.py"), "--tiles", k, "--only", "lod2_gml"], [], None)
                S[f"mesh-{k}"] = (["uv", "run", "-q", str(REPO / "tools/bake/mesh_fetch.py"), "--tile", k, "--cache", str(F / "mesh-cache"), "--parallel", "2", "--buildings", str(RAW / f"LoD2_32_{k}_1_NW.gml")], [f"lod2-{k}"], None)
    done = {s for s in S if (OK / f"{s}.ok").exists()}
    for k in a.redo:  # its ground is baked anew: what the last bridges changed there is gone
        if f"base1-{k}-redo{a.ring}" not in done:
            e, n = map(int, k.split("_"))
            for i, j in ((0, 0), (0, 1), (1, 0), (1, 1)):
                f = F / "bridges" / f"{(e - 351) * 2 + i}_{(5669 - n) * 2 - 2 + j}" / "terrain_edit.json"
                if f.parent.is_dir():
                    f.write_text(json.dumps({"points": [], "hideRoadTriangles": {"polygons": []}}))
    failed, tries, running, t0 = set(), {}, {}, time.time()
    (F / f"chain{side}.pid").write_text(str(os.getpid()))

    def say(*q):
        with open(F / f"chain{side}.log", "a") as f:
            print(time.strftime("%d.%m. %H:%M"), *q, file=f)

    say(f"ring {a.ring}: {len(S)} steps, {len(done)} done before")
    while len(done) + len(failed) < len(S) or running:
        for s, (p, t, f) in list(running.items()):
            if p.poll() is None:
                continue
            f.close()
            del running[s]
            if p.returncode == 0:
                (OK / f"{s}.ok").write_text(f"{time.time() - t:.0f}\n")
                done.add(s)
            elif tries[s] >= 2:
                failed.add(s)
                say("FAILED", s, *(LOG / f"{s}.log").read_text(errors="replace").strip().splitlines()[-1:])
        for s, (_, deps, _) in S.items():  # what needs a failed step cannot run
            if s not in done | failed and s not in running and failed & set(deps):
                failed.add(s)
                say("left out", s, "needs", sorted(failed & set(deps))[:3])
        held = {S[s][2] for s in running}
        wait = busy() or (a.only and not running and crowded())
        for s, (cmd, deps, only) in S.items():
            if wait or len(running) >= a.jobs:
                break
            if s in done or s in failed or s in running or only and only in held or not done.issuperset(deps):
                continue
            tries[s] = tries.get(s, 0) + 1
            f = open(LOG / f"{s}.log", "w")
            running[s] = (subprocess.Popen(["nice", "-n", "15", *cmd], stdout=f, stderr=subprocess.STDOUT, cwd=REPO), time.time(), f)
            held.add(only)
        (F / f"status{side}.txt").write_text(f"{time.strftime('%F %T')} ring {a.ring}: {len(done)}/{len(S)} done, {len(failed)} failed, {(time.time() - t0) / 3600:.1f} h, running {sorted(running)}{', waiting: ' + wait if wait else ''}\nfailed: {sorted(failed)}\n")
        time.sleep(2)
    say(f"END ring {a.ring}: {len(done)} done, failed {sorted(failed)}, {(time.time() - t0) / 3600:.1f} h")
    sys.exit(bool(failed))


if __name__ == "__main__":
    main()
