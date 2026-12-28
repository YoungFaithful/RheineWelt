# Finished tiles: pavements, drives and ground worked out before

Three steps turn a baked tile into what the player sees underfoot: pavements are mended (`src/world/mend/`), garage drives are planned (`src/world/drives/`) and the class picture of the ground is put in order (`src/world/ground-plan.ts`). They take 2 to 4 s of processor time per tile (M2 Pro; reading the result 0.12 to 0.16 s) and give every player the same result. So they are done once, by a tool, and the game reads the result (switch `finishedGround`).

Seconds until the game can be played, the whole city, M2 Pro on mains, tiles round the start finished: 100 and 110 without, 62 with (one run each, load 2.5 to 5.4 at the start, 28 December 2026).

## What is stored

A folder `world-ready/` **beside** `world-full/`. Where it lies is said in one place, `folderOf` in `src/world/finished/index.ts`.

| File | What | Zipped, four Benrath tiles, made from a cut world without their southern neighbours |
|---|---|---|
| `manifest.json` | format, rules number, checksum of the world's manifest, tiles with each file | |
| `<tile>/ground.bin` | four planes of 1024 × 1024 bytes (`classes`, `drawn`, `angle`, `distance`) and the drives | 170 to 345 KB |
| `<tile>/streets.bin` | the mended `roads.glb` as the difference to the baked one, and `terrain_hide.bin` | 255 to 343 KB |
| `inputs.json` | checksum of every file of the world that went in; for the tools, not read by the game | |

Both `.bin` files are gzip inside; the browser unpacks them itself in the worker. In `streets.bin` a corner is a number of a corner in the baked file, or new: nine of ten are not new. Every mesh comes back bit for bit. The lists that mending leaves unused in the file are left out, so the file as a whole is smaller than the one worked out.

`planTile` (`src/world/tiles/plan.ts`) is the only place that puts the steps together for the picture worker; the tool calls the same function. The worker of the street kit (`src/world/dressing/worker.ts`) reads the same files. The world of four tiles that is loaded as a whole (`src/world/world.ts`) still works everything out.

## When the game works it out itself

Always when something does not fit: no folder, another format or rules number, another world (its `manifest.json` differs), a tile that is not in the list, a file that is missing or damaged, a `roads.glb` other than the one `streets.bin` was made from, or one of `realPavements`, `cleanGround`, `garageDrives` off. It is slow then, never wrong.

One gap: if `edges.json`, `instances.bin` or `data.json` of the world change and its manifest does not, the game cannot notice. The packer does (`--ready` in `tools/world/pack.py`), and `--check`.

## Making it

After the world is joined and checked, and again after every change to it: drives look at the eight tiles round their own, so one changed tile concerns nine.

```sh
node tools/bake/finished_ground.mjs --world <joined world> --out <new folder>/world-ready --jobs=3
node tools/bake/finished_ground.mjs --world <joined world> --out <the folder> --check --tiles=0_-1,1_-1
```

It needs neither raw data nor a browser and only reads the world. It can be stopped and started again. Each process takes up to 1 GB. To try it, link the folder as `public/world-ready`. To publish: `pnpm world:pack … --ready <the folder>`, and upload it beside `world-full`.

## When you change pavements, drives or ground rules

`tests/unit/finished-rules.test.ts` fails as soon as the code behind the steps changes. Run `--check` on some tiles: town, suburb, countryside.

- They come out the same: put the new sum into the test.
- They do not: raise `RULES` in `src/world/finished/index.ts` too. Players then work everything out again until a new folder is online, so make it before the release.

While you work on these rules, start the game with `?off=finishedGround`, or you look at the old result.

## What to look at after a change

- The tool compares every tile it writes with what it reads back. "NOT made" and exit code 1 mean that tile is missing in the folder, not that it is wrong.
- Node and a browser of another age round `sin`, `cos` and `atan2` otherwise in the last digits (seen: Node 26 against Chromium 161). On eight tiles ground and streets came out the same byte for byte; numbers of the drives differed by 0.00000000003 m at most, and through that the street kit sets a few small weeds more or fewer (well below one in a hundred) and moves other things by less than a millimetre. Two browsers differ among themselves in the same way when they work it out. Compare again after a new version of Node or new mathematics in the steps.
- That the game reads the files shows in its requests: `ground.bin` is asked for and `surface.png` is not. The same picture proves nothing, a tile whose files do not fit is worked out without a word on the screen.
- `-0` is not `0`: plain JSON loses the sign and a direction can turn round. `jsonOf` keeps it.
