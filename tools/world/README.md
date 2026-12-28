# World packs

The code is in this repository, the baked 3D world is not: it is downloaded per region as a **world pack**, a set of `.tar.gz` parts and a list of them, `pack.json`. The packs are release files of [RheineWelt-worlds](https://github.com/YoungFaithful/RheineWelt-worlds).

## Getting a world

```sh
pnpm world:get                                  # start set: four tiles, the far view, the sounds (85 MB, 131 MB unpacked)
pnpm world:get --full                           # the whole city too (about 7 GB unpacked, roughly 3 GB to download)
pnpm world:get --region <id>                    # another region; without it: de-0211-duesseldorf
pnpm world:get --manifest <url or file>         # another pack than the one the region names
pnpm world:get --from <folder>                  # parts that already lie on this computer, beside their pack.json
pnpm world:get --replace                        # also replace a world in worlds/ that this program did not install
```

It needs Node and `tar`, which macOS, Linux and Windows 10 or later come with. On Windows we recommend WSL; without it the program is untested.

- The world lands in `worlds/<region>/`, with a list of what is there in `installed.json`. Run the command again after `git pull`: only parts that changed are fetched.
- A download that breaks off goes on where it stopped when you run the command again. Only https addresses are used. A part is unpacked only if its checksum is right and it holds nothing but plain files and folders with names that stay inside its own folder.
- If something lies where a part belongs and `installed.json` has no entry for it, for example a world you baked, the program stops before it downloads or deletes anything. Move the folder away, or add `--replace` to have it deleted and replaced. An install that broke off goes on without the option.
- **Bake into a folder of your own, not into `worlds/<region>/`.** What you bake there after a `world:get` is not protected: the list has an entry for that part, and the next version of the pack replaces the folder.
- The game finds the world through links: `public/world`, `public/world-full`, `public/overview` and `public/audio/world`. A folder, or a link that leads out of `worlds/`, is never replaced; the program says so and the game uses yours.
- While the city is being changed its `manifest.json` is called `manifest.json.off`. If the update breaks off, the game plays the four tiles until you finish it.
- The start set is four tiles of 500 m. Many jobs and races lie outside them; how those behave without the city has not been tested.
- `pnpm build` does not copy the city into `dist/`, it links it, so that `pnpm preview` has it. **To put a build online, upload `worlds/<region>/world-full` beside it as `world-full`,** and `world-ready` beside that: without it the game runs, but every tile costs the player seconds of work ([baked-ground.md](../../docs/dev/baked-ground.md)).

To remove a world, delete `worlds/<region>/` and the links in `public/` that lead there.

## The format

`regions/<id>/region.json` pins the world that fits the code; `null` means there is none yet. Without `sha256` the pin is refused:

```json
"world": {"version": "2026.12.31", "manifest": "https://github.com/…/pack.json", "sha256": "<checksum of pack.json>"}
```

`pack.json`:

| Field | Meaning |
|---|---|
| `packFormat` | 1; `get.mjs` refuses any other |
| `id`, `region`, `version` | region id, its name for people, version of this pack |
| `worldFormat`, `origin` | `version` and `origin` of the world's `manifest.json` (`docs/contracts/world.md`) |
| `licence`, `attribution` | of the world data; whoever shows or passes on the world must name these sources |
| `builtFrom` | names of the source folders and the commit of the code |
| `sets` | `start` and, if there is a city, `full`: part ids, `*` at the end stands for any ending |
| `parts` | the archives, see below |

Each part:

| Field | Meaning |
|---|---|
| `id`, `file` | name of the part and of its archive |
| `url` | where it is; may be an older release. Without it: beside `pack.json` |
| `bytes`, `sha256` | of the archive |
| `files`, `unpackedBytes` | of its contents |
| `root` | folder in `worlds/<region>/` it is unpacked into: `world`, `world-full`, `world-ready`, `overview` or `audio` |
| `block`, `tiles` | city blocks only: the block and the tiles in it |
| `contains`, `licence` | for people; `licence` only where it differs from the pack's |

**City blocks.** The city is cut into blocks of 8 × 8 tiles, so that a change to one street means one new download. Tile `ix_iz` belongs to block `floor(ix/8)_floor(iz/8)`, part `full-b<block>`: tile `-9_-17` is in `full-b-2_-3`. A block holds that tile's files from `tiles/`, `houses/`, `roads/`, `bridges/` and `barriers/`. All the rest (manifest, `far/`, `signs/`, `overview/`, landmarks, house kit) is `full-base`, unpacked last.

## Building a pack

How the world itself is baked, joined and checked: [docs/extending-the-world.md](../../docs/extending-the-world.md). Pack only what passed the checks there.

```sh
pnpm world:pack --id de-0211-duesseldorf --version 2026.12.31 --region-name Düsseldorf \
  --centre <the four tiles> --overview <far view> --sounds <sound pack> --full <joined city> \
  --linked <a world the city was joined from> --previous <pack.json of the release before> --out <folder>
```

It needs Python 3 only. Add `--dry-run` to see the parts and their raw sizes without writing anything, or `--only 'full-b0_*'` to try out a few.

- `--ready` is the folder of `tools/bake/finished_ground.mjs`, made from exactly the city in `--full`; the packer compares the checksums of its sources and stops if one differs. It becomes the part `full-ready`.
- `--full` is the **joined** city as `tools/stable.sh` leaves it (`.stable/dist/world-full`), with `far/` and `signs/`. It consists of links, and the packer follows a link only into a folder you named: give `--linked <folder>` for each world it was joined from that is not itself a source. Any other link that leads out stops it. Leave out any source to leave out its parts.
- Sources are only read. The same files give the same checksums (with the same Python and zlib; another zlib may compress differently), and a part equal to the one in `--previous` keeps its old address and need not be uploaded.
- It searches names and files for private content with `tools/publish/scan.py`, and needs the private list `tools/publish/blocklist.local.txt` for that. That folder is not part of the public repository. **To pack for yourself without it, add `--without-private-list`**: then little more than paths of this computer (`/Users/`) is looked for, and `--upload` is refused.
- It stops at a link that leads back or nowhere, at private content, at a kind of file a world does not have (`KINDS` in `pack.py`), if a source changes meanwhile, and before less than 1.5 GB of disk would be free. Run it again to go on: finished parts are kept (`pack-state.json`).
- The sound part is a public variant: `public-sounds.json` lists what is left out and which sound stands in. The source folder stays as it is.

Tests: `python3 -m unittest discover -s tools/world` for the packer, `pnpm test:world` for `get.mjs`

## Publishing

One release per region and version in `RheineWelt-worlds`, tag `<region>/v<version>`, with the parts that are new and `pack.json`:

```
de-0211-duesseldorf/v2026.12.31    pack.json  centre.tar.gz  overview.tar.gz  sounds.tar.gz  full-b-2_-3.tar.gz …  full-base.tar.gz
```

Never delete an old release or change a published one: newer packs may point to its parts.

1. Build the parts as above and try them in a fresh clone: `pnpm world:get --from <folder>`.
2. Upload to a **draft** release. Either by hand on GitHub (create the tag exactly as above, attach every part whose `url` names this release, attach `pack.json` last), or with the [GitHub command line](https://cli.github.com) and `gh auth login`: the command above plus `--upload YoungFaithful/RheineWelt-worlds`. That sends one part at a time, checks its size, deletes it here, and sends `pack.json` last. It refuses a release that is public already.
3. Publish the draft on GitHub. Before that nobody else can download it.
4. Commit a copy of `pack.json` in `RheineWelt-worlds`.
5. Set the pin in `regions/<id>/region.json`: `version`, `manifest` (address of `pack.json` in the release; the `/` of the tag is written `%2F`) and `sha256` (the packer prints it, or `shasum -a 256 pack.json`).
6. In a fresh clone run `pnpm world:get` and start the game.
