---
name: publishing-world-packs
description: Use when packing the baked world or sound pack for download, preparing a world release, changing the world pin in region.json, or taking a file or sound out of a published pack
---

# Publishing world packs

Format, commands and the address in the pin: `tools/world/README.md`, "Building a pack" and "Publishing". While `world` in `regions/<id>/region.json` is `null`, no release was ever made: call upload, pin and download from GitHub untried.

## The steps of every release

Also for one cured tile. Name every step in plan and hand-over, or say "not done".

1. **A maintainer's go-ahead** for upload, publishing and pin. An order to release is not one: ask if the person is a maintainer or has their yes. Without it stop after step 4 and offer the parts in an issue (`area: world`).
2. **The world joined anew.** A cure goes into a new copy of the world that owns the tile, never into the joined folder or a copy of it. Then join, make `far/` and `signs/`, and check the joined folder (skill `baking-the-world`).
3. **Pack** all sources under a new `--version`, with `--previous <last pack.json>` and `--linked <folder>` per world the city was joined from. Needs `tools/publish/blocklist.local.txt`; `--without-private-list` is never for a release.
4. **Try the parts before the upload**: `pnpm world:get --from <folder>` in a fresh clone, `--full` for the city (about 7 GB). Too little room: build each changed part with `--only` into its own `--out` and install with `--full --from`, `full-base` first, then the blocks; the other order deletes the block. Say "city not unpacked".
5. **Upload to a draft**, then the maintainer publishes it.
6. **Pin** only when it is public, or `pnpm world:get` stops for everybody. `sha256` is the sum of the `pack.json` **downloaded from the release**.
7. **`pnpm world:get` from the address** in a fresh clone, and the game started with it; `--full` if the change is in the city. Until that ran, the release is "uploaded, not tried".

## Rules

- **Never change a published release**, not even one part: the pin holds the checksum of its `pack.json`, and later packs point to its parts.
- **`--only` is for trying out.** Its `pack.json` lists only that selection: never upload, pin or reuse it as `--previous`.
- **Sources are read, never cured**, worlds and sound folder alike:
  - a sound must go: `replace` or `drop` in `tools/world/public-sounds.json`. `drop` only if no code asks for it (`grep -rn "<id>" src`); otherwise a sound with a confirmed licence. Published releases still contain it: tell the maintainers.
  - "… private things in …": cure the tool that wrote them, make the file again, go on at step 2. Leave the checks in `pack.py`.

## What to expect

- A changed tile changes its block; `full-base` too if the manifest, `crossings.json`, `far/`, `signs/` or `overview/` differ. If nearly all parts are new, stop: another Python or zlib, or another world.
- From a `tools/stable.sh` build take only `world-full`; the built game shows real names. The script deletes the joined folder of the build before: never run it while packing from it.
- `--upload` deletes each part here once sent. Keep `pack-state.json` until the release is out, to go on after a stop.
- `WORLD_CREDITS` in `pack.py` names North Rhine-Westphalia: wrong for other data.
