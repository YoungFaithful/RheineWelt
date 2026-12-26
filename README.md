<h1 align="center">RheineWelt</h1>

<p align="center">
An open-world driving game for the browser, and the engine behind it.<br>
It turns open map data of a real town into a world you can drive, walk, fly and swim in.
</p>

<p align="center">
<img src="docs/images/hero-palace.jpg" width="100%" alt="Schloss Benrath, a pink palace, seen across its pond in evening light">
</p>

| | |
|---|---|
| **First region** | "0211": Düsseldorf in the year 2005, from OpenStreetMap and the open geodata of North Rhine-Westphalia |
| **Built with** | TypeScript, three.js, Rapier, Vite |
| **Licence** | Code MIT, own content CC BY 4.0, map-derived data ODbL 1.0 ([details](#data-licences-credits)) |
| **Status** | Playable. Developed on macOS; Linux and Windows are untested. The texts in the game are German. |
| **Community** | [Discord](https://discord.gg/YuFnGA62p9), in German and English |

**[Quick start](#quick-start) · [What you can do](#what-you-can-do) · [Bring your town](#bring-your-town) · [Build on it](#build-on-it) · [Contribute](#contribute) · [Discord](https://discord.gg/YuFnGA62p9) · [Licences](#data-licences-credits)**

**Düsseldorf is where it starts, not where it ends.** The engine builds a town from open map data, so every town with open data can become a region. If you want to drive through yours, [build it with us](#bring-your-town).

## What you can do

<table>
<tr>
<td width="50%"><img src="docs/images/race.jpg" alt="A red sports car in a street race beside a tram"><br><b>Race.</b> Sprints, laps, drift, speed traps, checkpoints and duels, in a career of four levels.</td>
<td width="50%"><img src="docs/images/night-rain.jpg" alt="A car on a wet street at night, windows and shops lit"><br><b>Drive at any hour.</b> A calendar with day and night, seasons, rain, snow and fog.</td>
</tr>
<tr>
<td><img src="docs/images/trams.jpg" alt="An old and a newer tram in front of the main station"><br><b>Share the road.</b> Trams, buses, cars, cyclists and people on foot are on their way too.</td>
<td><img src="docs/images/helicopter.jpg" alt="A helicopter over the Rhine with the Rhine Tower behind it"><br><b>Leave the road.</b> Helicopter, small plane, boats, bicycles and motorbikes.</td>
</tr>
<tr>
<td><img src="docs/images/christmas-market.jpg" alt="A figure on foot at a Christmas market in the snow"><br><b>Get out and walk.</b> A new game begins on Christmas Day 2005.</td>
<td><img src="docs/images/motorway.jpg" alt="A sports car on a motorway"><br><b>Open it up.</b> The first stretch of motorway, with its signs and guard rails.</td>
</tr>
<tr>
<td><img src="docs/images/map.jpg" alt="The map of the old town with races, jobs, stops and a marked route"></td>
<td><b>Find something to do.</b> The map shows races, jobs, dealers, stops and camp sites. You can<br><br>
· work: food delivery, taxi, ambulance, bus and tram lines, getaway driver<br>
· buy, repair, tune and paint vehicles<br>
· run from the police<br>
· camp by the water<br><br>
The map starts covered and opens up as you get around.</td>
</tr>
</table>

The pictures were taken in the game with the whole city installed. The places in the first two, the palace and the race, are in the start set; the others need [the whole city](#quick-start).

## Quick start

You need:

- Node 22.12 or later in the 22 line, 24, or 26 and later, and pnpm 10
- `tar` (part of macOS, Linux and Windows 10 or later)
- a desktop browser with WebGL 2 and a real graphics card

In a clone of this repository:

```sh
pnpm install
pnpm world:get      # the 3D world, start set: 85 MB to download, 131 MB on disk
pnpm dev            # then open http://127.0.0.1:5174/
```

**The start set** is one square kilometre around Schloss Benrath, plus a distant view of the city. Many jobs and races lie outside it; how they behave without the full city has not been tested.

**The whole city** is `pnpm world:get --full`: about 3.4 GB to download in 26 parts, 7.4 GB on disk. It is the city of the game's version 110; data for parts that came later, such as further motorways, follows with the next pack. Each part was unpacked and compared with its source; the whole download in one go was not tried before the release.

| Key | Does |
|---|---|
| W A S D | move or drive |
| E | talk, get in or out |
| Space | jump, or the handbrake |
| M | map |
| Esc | pause menu, which lists every key |

Game controllers work too. If something fails, see [troubleshooting](docs/setup.md#troubleshooting). On Windows we recommend WSL.

<details>
<summary>Install a world pack from somewhere else</summary>

`pnpm world:get` fetches the pack that `regions/de-0211-duesseldorf/region.json` names. To install another one, name it:

```sh
pnpm world:get --from <folder with pack.json and the parts>
pnpm world:get --manifest <address or path of a pack.json>
```

More: [tools/world/README.md](tools/world/README.md).

</details>

## Bring your town

RheineWelt is meant to grow beyond its first region: one engine, many towns, each built by people who know it. A region is a folder with its places, races, jobs and lines, plus a world baked from open data. Its id names country, dialling code and town, like `de-0211-duesseldorf`.

What you need: open map data of the town (OpenStreetMap everywhere; terrain and building models where the state or the country gives them away freely, as North Rhine-Westphalia does), a computer that can bake for some hours, and patience. What is there: the bake tools, the format of a world pack, and [docs/new-region.md](docs/new-region.md), which says honestly what still ties the tools and the engine to Düsseldorf. Nobody has built a second town yet, so the first one will also clear the way for the others: the open work on the tools is in [issue #10](https://github.com/YoungFaithful/RheineWelt/issues/10).

Say which town you are thinking of on the [Discord server](https://discord.gg/YuFnGA62p9) or in an issue, and we help you start.

## Build on it

The engine, the town and the baked 3D world are kept apart. Code and region content are in this repository; the world is too large for git and is downloaded.

| Part | Where | Holds |
|---|---|---|
| Engine | `src/`, `content/` | driving, traffic, weather, races, interface; rules for every region |
| Region | `regions/de-0211-duesseldorf/` | places, people, shops, races, jobs, bus and tram lines of one town |
| World | `worlds/`, from [RheineWelt-worlds](https://github.com/YoungFaithful/RheineWelt-worlds) | terrain, streets, houses, landmarks, sounds |
| Tools | `tools/` | bake a world from open data, pack it, measure it |

There is one region so far, and some of Düsseldorf is still in the engine's code. Nobody has built a second town yet; [docs/new-region.md](docs/new-region.md) lists what is in the way.

| You want to | Read |
|---|---|
| set up, run, test, build | [docs/setup.md](docs/setup.md) |
| understand how it fits together | [docs/architecture.md](docs/architecture.md) |
| add places, races, jobs, shops | [docs/region-content.md](docs/region-content.md) |
| extend or re-bake the world | [docs/extending-the-world.md](docs/extending-the-world.md) |
| start another town | [docs/new-region.md](docs/new-region.md), [regions/README.md](regions/README.md) |
| look up a data format or interface | [docs/contracts/](docs/contracts/) |
| look up one part of the game | [docs/dev/](docs/dev/) |

Baking world data also needs Python 3.12 through [uv](https://docs.astral.sh/uv/).

## Contribute

Work in progress is tracked in [GitHub issues](https://github.com/YoungFaithful/RheineWelt/issues), so that people and agents do not edit the same files. Claim an issue before you start: [CONTRIBUTING.md](CONTRIBUTING.md) says how.

**Talk to us:** questions, ideas, pictures and first impressions are welcome on the [RheineWelt Discord server](https://discord.gg/YuFnGA62p9). German and English are both fine. What should last, a fault or a wish, becomes an issue.

**With coding agents:** the repository carries its own instructions for them, [CLAUDE.md](CLAUDE.md), and step-by-step skills for common work in [.claude/skills/](.claude/skills/). If you run several at once, read [docs/working-with-agents.md](docs/working-with-agents.md).

## Data, licences, credits

| What | Licence | Text |
|---|---|---|
| Code | MIT | [LICENSE](LICENSE) |
| Own content, art and documentation | CC BY 4.0 | [LICENSE-CONTENT](LICENSE-CONTENT) |
| Data derived from the map | ODbL 1.0, © OpenStreetMap contributors | [LICENSE-DATA](LICENSE-DATA) |
| Terrain, buildings, aerial photos | Geobasis NRW, dl-de/zero-2-0 | [NOTICE.md](NOTICE.md) |
| Models, sounds, music, textures, fonts and libraries by others | each keeps its own | [CREDITS.md](CREDITS.md) |

[NOTICE.md](NOTICE.md) is the overview. Businesses and cars in the game have invented names, and there are no logos. The project is not affiliated with any company.
