---
name: baking-the-world
description: Use when baking, extending, repairing, joining or switching over the baked 3D world, or when a bridge, tunnel, street or tile of it is wrong, cannot be driven or looks unchanged after a fix
---

# Baking the world

The procedures are in `docs/extending-the-world.md`. Read "What to do for which wish" there, then only the section it names. Here is what goes wrong all the same.

## The order that holds for every change

1. **Name the base.** Find out which world the game uses now: `ls -l public/world public/world-full`, and follow the links. Without `public/world-full/manifest.json` it plays the four centre tiles only.
2. **Change a copy with a new name** (section c5). The base, a downloaded pack and a joined folder stay as they are: a joined folder consists of links, and writing into it changes the base of everybody. Put the sizes of files you changed by hand into the copy's `manifest.json`.
3. **Finished files from earlier count only on their own base.** Compare the checksums of the files they replace (`FILES.txt`) with the world of today. If one differs, or there is no list, make the change again on today's world. Copying old files over it undid other repairs.
4. **Join into a new folder**, then make `far/` and `signs/` anew (c4). `far/` stores which streets a wall closes: a stale one keeps a closed street open. A copy of a downloaded city brings its old `far/` along too.
5. **Check the joined folder** (below), with the drive.
6. **Switch the world others play last**, when nobody is loading; for the checks link the joined folder in a checkout of your own. Keep the old folder. Then prove what is served.

## What a good result does not prove

| You have | It does not prove | So |
|---|---|---|
| `full_area/drive_check.py`: "0 faults" | that anything was checked: the ways come from the map cut in `$AREA_HOME`, not from the world | read "N checked" for `under`, `over` and `through`; your place must be among them. Without a map cut and `tiles.json` in `AREA_HOME` the check cannot run: report "not run" |
| the same, with N > 0 | that a bus fits: its box is 2.5 m wide and ends 2.3 m above the road | built road tunnels: `full_area/tunnel_survey.py` measures the headroom over the whole carriageway. Any passage: drive it with a bus (below) |
| `full_area/ride_check.py` ends without an error | that the streets are good: its exit code is always 0 | read its list |
| a check of your part of the world | the seam, and tiles the join replaces | run it on the joined folder |
| a fault in a check's list | that there is a fault: undersides of decks were taken for steps | look at one picture (`full_area/picture.py`) or cross-section there |
| status 200 for `/world-full/manifest.json` | that your world is served: for a missing file the dev server answers 200 with the start page | compare the content, see below |
| the chain has stopped | a finished ring: "END … failed […]" left out every step after the failed one | read `logs/<step>.log`, cure the cause, run the chain again |

`full_area/` is `tools/bake/full_area/`. `--near X Z R` limits `drive_check.py` to a place, `--json` lists every way it checked.

**Served world:** both sums must be equal, on your own port:

```sh
curl -s http://127.0.0.1:<port>/world-full/manifest.json | shasum
shasum <your joined folder>/manifest.json
```

**Drive with car and bus, in both directions,** against the world behind `public/world-full` (it must be the whole city, or the tool stops):

```sh
uv run tools/bake/full_area/tunnel_routes.py --world <joined folder> --out routes.json    # road tunnels only
PORT=<own port> node tools/bake/full_area/tunnel_drive.mjs --routes=routes.json --out=<folder> --vehicles=estate,bus --speeds=30,50
```

For an underpass or a bridge write the file yourself: `[{"name": "…", "line": [[x, z], [x, z], …]}]`, from open road to open road, and the same line reversed. "STOPPED after" is a fault, and so is a number other than 0 after "set back".

If the drive was not possible, say "not driven", never that the place is cured.

## Bridges: only the chain starts `decks.py`

Started by hand, it ended more than once without an error, with squares wrong or empty. Without `--squares` it takes ground that bridges have already lowered for raw ground, and it rewrites the bridges of **all** tiles in `$AREA_HOME`, earlier rings included.

- Stopped ring: cure the cause named in `logs/decks-….log`, then start `chain.py` again with the same arguments.
- `decks.py` was already started by hand: do not use its output. Ask with which `AREA_HOME`; without one it wrote into `$GAME_DATA/full`. In a home without earlier rings move `bridges/` aside, or old entries of its `crossings.json` are merged in again. If no `base2` ran after the hand start, delete the marks of the trial squares as in c2, step 8, and start the chain. If one did, delete the marks of `base1` and every later step for those squares, and the ring's own steps after it; in ring 1 first remove `houses/` and `bridges/` from the baked world (c2, "Reading the chain"), or `attach1` stops.
- The chain repeats a step only if its own `.ok` is gone.
- `--redo` is for squares of an **earlier** ring.

## Hand over

Base world and new folder · tiles changed (a new square always with all four tiles) · each check with its "N checked" and faults · **faults that remain, with (x, z)** · streets closed · what was driven, with which vehicle · what nobody has seen.

A main road that cannot be driven is cured; a small street may be closed (c3).
