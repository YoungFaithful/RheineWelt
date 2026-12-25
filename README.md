# RheineWelt

RheineWelt is an open-world driving game engine for the browser, built on three.js, Rapier and TypeScript. It turns open map data of a real town into a world you can drive, walk, fly and swim in.

**0211** is its first region: Düsseldorf in the year 2005, made from OpenStreetMap and the open geodata of North Rhine-Westphalia. The texts in the game are German.

What you can do in it today:

- roam freely by car, bicycle, motorbike, bus, tram, boat, helicopter, small plane or on foot
- race: sprints, laps, drift, speed traps, checkpoints and duels, in a career of four levels led by messages on a phone
- work: food delivery, taxi, ambulance, bus and tram lines, getaway driver
- buy, repair, tune and paint vehicles; run from the police; camp by the water

## Requirements

- Node 22.12 or later in the 22 line, 24, or 26 and later, and pnpm 10
- `tar` (part of macOS, Linux and Windows 10 or later)
- a desktop browser with WebGL 2 and a real graphics card
- Python 3.12 through [uv](https://docs.astral.sh/uv/), only if you bake world data

It is developed on macOS. Linux and Windows are untested; on Windows we recommend WSL.

## Quick start

The code is in this repository. The baked 3D world is not: it is downloaded as a *world pack*.

```sh
pnpm install
pnpm world:get      # start set: 85 MB to download, 131 MB on disk
pnpm dev            # then open http://127.0.0.1:5174/
```

`pnpm world:get` fetches the pack that `regions/de-0211-duesseldorf/region.json` names, from the releases of [RheineWelt-worlds](https://github.com/YoungFaithful/RheineWelt-worlds). To install a pack from somewhere else, name it:

```sh
pnpm world:get --from <folder with pack.json and the parts>
pnpm world:get --manifest <address or path of a pack.json>
```

The start set is one square kilometre around Schloss Benrath plus a distant view of the city. The whole city (about 7 GB on disk) is not released as a pack yet; until it is, `pnpm world:get --full` stops with "this pack has no whole city".

Controls: W A S D to move or drive, E to talk and to get in or out, Space to jump or for the handbrake, M for the map, Esc for the pause menu, which lists every key. Game controllers work too.

If something fails: [docs/setup.md](docs/setup.md#troubleshooting).

## Documentation

| You want to | Read |
|---|---|
| set up, run, test, build | [docs/setup.md](docs/setup.md) |
| understand how it fits together | [docs/architecture.md](docs/architecture.md) |
| contribute | [CONTRIBUTING.md](CONTRIBUTING.md) |
| add places, races, jobs, shops | [docs/region-content.md](docs/region-content.md) |
| extend or re-bake the world | [docs/extending-the-world.md](docs/extending-the-world.md) |
| start another town | [docs/new-region.md](docs/new-region.md), [regions/README.md](regions/README.md) |
| work with coding agents | [CLAUDE.md](CLAUDE.md), [docs/working-with-agents.md](docs/working-with-agents.md) |
| look up a data format or interface | [docs/contracts/](docs/contracts/) |
| look up one part of the game | [docs/dev/](docs/dev/) |

Work is coordinated in [GitHub issues](https://github.com/YoungFaithful/RheineWelt/issues): claim one before you start, as described in [CONTRIBUTING.md](CONTRIBUTING.md).

## Licences

- Code: MIT, [LICENSE](LICENSE)
- Own content, art and documentation: CC BY 4.0, [LICENSE-CONTENT](LICENSE-CONTENT)
- Data derived from the map: ODbL 1.0, © OpenStreetMap contributors, with geodata of Geobasis NRW, [LICENSE-DATA](LICENSE-DATA)
- Third-party assets keep their own licences: [CREDITS.md](CREDITS.md); overview in [NOTICE.md](NOTICE.md)
