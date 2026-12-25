"""Writes manifest.json, licences.json, CREDITS-audio.md and listen.html from the build record: python publish.py <pack folder>"""
import subprocess
import json, os, shutil, sys
import recipes, sources

W = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
D = json.load(open(f"{sources.WORK}/state.json"))
rows = [D[i["id"]] for i in recipes.ITEMS]
MIX = {"bed": 2.4, "step": 1.7, "ui": 1.6}  # from the taste values in the recipes to the level beside a radio at -16 LUFS

SMALL_NO = ("bed_", "thunder", "plane_far", "tram_far", "geese", "ship_horn", "wind_rush", "engine_motorbike", "engine_diesel", "helicopter", "tyre_wet", "train_pass_long", "train_brake", "skid_long", "horn_loop", "tram_motor",
            "boat_hull", "bicycle_freewheel_slowing", "church_bell_2", "bed_city", "bed_night_road", "bed_rain_trees", "bed_motorway",
            "bed_sparrows", "bed_birds_summer", "bed_wind_leaves", "bed_river", "bed_snow", "siren_near", "fireworks_far_1", "fireworks_far_3", "playground", "till_keys",
            "step_metal", "step_forest", "bed_birds_spring", "bed_pond", "tram_door_close", "window", "bed_wind_bare", "train_brake_hiss", "bed_rain_light", "church_bell_peal", "train_pass")
UNSURE = {
    "engine_small_petrol_high": "stretched: the recording stops near 3300 rpm, this plays 4500",
    "engine_diesel_van_high": "stretched far beyond the recorded 1500 rpm; may sound hollow",
    "engine_bus_high": "stretched: recorded up to about 1250 rpm, this plays 1760",
    "engine_large_petrol_idle": "exhaust of an Audi 80, very bass-heavy; the step to `low` (a BMW) may be heard",
    "tyre_cobbles": "synthesised; no usable recording of a car on setts was found",
    "ball_kick_1": "synthesised; may sound like a drum",
    "air_rifle_1": "synthesised; checked only by its shape, not by ear",
    "step_metal_walk_1": "softer steps of a run, not a real walk; long ring",
    "step_snow_run_1": "made from walking steps",
    "wind_rush": "synthesised; whether it sounds like wind in the ears was judged by its spectrum alone",
    "bed_wind_bare_2": "synthesised noise in gusts",
    "bed_crickets": "synthesised crickets; may sound like a telephone",
    "splash_car_1": "half of it is made noise",
    "bed_wind_leaves_2": "built from only 6 s of rustling leaves; may repeat audibly",
    "crash_hard": "layered from four recordings; the order of events is guessed from the picture of the sound",
}
LISTEN = ["bed_rain_street_1", "bed_rain_heavy_1", "bed_rain_car", "bed_rain_trees", "bed_drips", "wipers", "bed_wind_leaves", "bed_wind_bare_2", "wind_rush", "bed_birds_winter", "robin_2", "great_tit_1", "wren_1", "blackbird_1", "jackdaw_1",
          "woodpecker_2", "owl_2", "thunder_near_1", "thunder_mid_1", "thunder_far_1", "bed_town_1", "bed_street_1", "bed_crickets", "tram_far_1", "plane_far_1", "ship_horn",
          "engine_large_petrol_idle", "engine_large_petrol_high", "engine_moped_mid", "engine_bus_low", "tyre_cobbles", "step_asphalt_walk_1", "step_gravel_walk_1",
          "step_snow_walk_1", "bed_birds_spring", "bed_birds_winter", "bed_night", "bed_motorway", "tram_wheels", "tram_bell", "crash_hard", "church_bell_peal",
          "air_rifle_1", "lamp_break_1", "ball_kick_1", "mission_done"]

sounds, lic, total, small = [], [], 0, 0
for r in rows:
    m = {k: v for k, v in r.items() if not k.startswith("_")}
    m["volume"] = round(min(1.0, m["volume"] * MIX.get(m["kind"], 1)), 2)
    size = {e: os.path.getsize(f"{W}/{p}") for e, p in m["files"].items()}
    m["bytes"] = size
    m["small"] = not m["id"].startswith(SMALL_NO)
    m["made"] = "synthesised" if all(f["source"] == "own" for f in r["_facts"]) else ("mixed" if any(f["source"] == "own" for f in r["_facts"]) else "recorded")
    if m["id"] in UNSURE:
        m["unsure"] = UNSURE[m["id"]]
    total += sum(size.values())
    small += sum(size.values()) if m["small"] else 0
    sounds.append(m)
    lic.append(dict(id=m["id"], files=list(m["files"].values()), changes="cut, filtered, levelled, looped or layered, re-encoded", sources=r["_facts"]))
known = {p for m in sounds for p in m["files"].values()}
for folder in ("vehicle", "steps", "place", "ui"):  # files of earlier builds that are no longer in the list
    for f in os.listdir(f"{W}/{folder}"):
        if f"{folder}/{f}" not in known:
            os.remove(f"{W}/{folder}/{f}")
json.dump(dict(version=1, formats=["ogg", "m4a"], pad=0.12,
               loudness={"engine": "-20 LUFS", "loop": "-22 LUFS", "bed": "-30 LUFS", "shot": "-16, loudest 100 ms (K-weighted)", "step": "-25, loudest 100 ms", "ui": "-22, loudest 100 ms"},
               bytes=total, smallBytes=small, sounds=sounds), open(f"{W}/manifest.json", "w"), indent=1)
json.dump(dict(licences=lic), open(f"{W}/licences.json", "w"), indent=1, ensure_ascii=False)

src = {}
for r in rows:
    for s, f in zip(next(i for i in recipes.ITEMS if i["id"] == r["id"])["src"], r["_facts"]):
        src.setdefault(s, (f, []))[1].append(r["id"])
fsd = {k: v for k, v in src.items() if k.startswith("fsd:")}
com = {k: v for k, v in src.items() if k.startswith("com:")}
by = sorted((f for f, _ in fsd.values() if f["licence"] != "CC0 1.0"), key=lambda f: f["id"])
cc0 = sorted((f for f, _ in fsd.values() if f["licence"] == "CC0 1.0"), key=lambda f: f["id"])
c = ["# Sound credits", "", "All recordings were changed: cut, filtered, levelled, looped or layered, and re-encoded. Which file uses which recording: `licences.json`.", "",
     "## Freesound recordings under Creative Commons Attribution (credit required)", ""]
c += [f"- \"{f['title']}\" by {f['author']} ( {f['url']} ) licensed under {f['licence'].replace('CC BY', 'CCBY')} ( {f['licence_url']} ), modified" for f in by]
c += ["", "## Wikimedia Commons recordings under Creative Commons Attribution (credit required)", ""]
c += [f"- \"{f['title']}\" by {f['author']} ( {f['url']} ) licensed under {f['licence']} ( {f['licence_url']} ), modified" for f, _ in com.values() if f["licence"] != "CC0 1.0"]
c += ["", "## Public domain dedication (CC0 1.0): no credit required, given with thanks", "",
      "Freesound: " + ", ".join(f"{f['id']} ({f['author']})" for f in cc0) + ".", "",
      "Wikimedia Commons: " + ", ".join(f"\"{f['title']}\" ({f['author']}, {f['url']})" for f, _ in com.values() if f["licence"] == "CC0 1.0") + ".", "",
      "## The dataset", "", "The Freesound recordings were taken from FSD50K (evaluation set, https://zenodo.org/records/4060432; the collection as a whole is CC BY 4.0, each clip has its own licence, and only CC0 and CC BY clips were used). Citation asked for by its authors:", "",
      "> Eduardo Fonseca, Xavier Favory, Jordi Pons, Frederic Font, Xavier Serra. \"FSD50K: an Open Dataset of Human-Labeled Sound Events\", arXiv 2020.", "",
      "## Own work", "", "Synthesised by `tools/assets/audio/synth.py`: " + ", ".join(m["id"] for m in sounds if m["made"] == "synthesised") + ".", ""]
open(f"{W}/CREDITS-audio.md", "w").write("\n".join(c))
shutil.copy(f"{HERE}/INTEGRATION.md", f"{W}/INTEGRATION.md")

# the situations come from the rules of the game itself
situations = subprocess.run(["node", f"{HERE}/situations.ts"], capture_output=True, text=True, check=True).stdout.strip()
page = open(f"{HERE}/listen.template.html").read()
slim = [{k: m.get(k) for k in ("id", "group", "files", "loop", "length", "loopStart", "loopEnd", "rpm", "variantOf", "made", "unsure", "volume")} for m in sounds]
open(f"{W}/listen.html", "w").write(page.replace("/*DATA*/", "const S=" + json.dumps(slim, separators=(",", ":")) + ",L=" + json.dumps(LISTEN) + ",T=" + situations + ";"))
ids = {m["id"] for m in sounds}
assert set(LISTEN) <= ids and set(UNSURE) <= ids
print(f"whole pack {total/1e6:.1f} MB (ogg {sum(m['bytes']['ogg'] for m in sounds)/1e6:.1f}), small {small/1e6:.1f} MB ({sum(m['small'] for m in sounds)} sounds)")
for g in ("vehicle", "footsteps", "place", "interface"):
    q = [m for m in sounds if m["group"] == g]
    print(g, len(q), "sounds", round(sum(sum(m["bytes"].values()) for m in q) / 1e6, 1), "MB", {k: sum(m["made"] == k for m in q) for k in ("recorded", "mixed", "synthesised")})
print("source recordings: Freesound CC0", len(cc0), "CC BY", len(by), "| Commons CC0", sum(f["licence"] == "CC0 1.0" for f, _ in com.values()), "CC BY", sum(f["licence"] != "CC0 1.0" for f, _ in com.values()))
