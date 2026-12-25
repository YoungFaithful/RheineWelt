# Regions

How to start a second one, and what is in the way: [docs/new-region.md](../docs/new-region.md).

RheineWelt is the engine; everything that belongs to one town or area lies in a folder here. The folder's name is the
region's id. There is one so far: `de-0211-duesseldorf`, shown to players as "0211".

## What a region folder contains

| Path | What |
|---|---|
| `region.json` | id, title, name, coordinate system (`crs`: a UTM zone on ETRS89, `EPSG:258…`), the world's origin, texts of the start screen, optional `saveKey`, the pin of the baked world (`world`, `null` = none). Type: `src/core/region.ts` |
| `content/` | all data the game loads: `game.json` (start place, vehicles), `places/`, `people/`, `shops/`, `pickups/`, `barriers.json`, `phone.json`, `districts.json`, `races/`, `jobs/`, `traffic/`, `air/`, `water/`, `market/`. Rules: `docs/contracts/content.md`; how to add to it: `docs/region-content.md` |
| `tools/` | inputs of the tools for this region (`tools/races/`: what the race search must find or avoid) |
| `tests/unit/` | tests that hold for this region only; they run with `pnpm test` |
| `docs/` | notes on its places, landmarks and sources |
| `CREDITS.md`, `LICENSE-ODbL.md` | whose data it is |

Numbers and things that are the same everywhere stay in the repository's own `content/` (`balance.json`, `career.json`,
`crash.json`, `items/`). Do not name a folder `data/`: the development server does not watch folders of that name.

## Choosing the region

The environment variable `REGION` holds the id; without it the default is `de-0211-duesseldorf`:

```
REGION=de-0221-koeln pnpm dev
```

- In the code `@region/…` stands for the folder of the chosen region (`tools/region.mjs`, set in `vite.config.ts`).
  Python tools ask `tools/region.py`. A tool that starts a Vite server of its own with `configFile: false` must pass
  `resolve: { alias: alias(root) }`.
- **TypeScript checks only the default region** (`paths` in `tsconfig.json` cannot follow a variable). Faults in the data of
  another region show when the game starts.
- `public/world` is a link that knows nothing of `REGION`: it must lead to the world of the same region.
- Some of Düsseldorf is still in the engine's code (landmark lists, camp sites, police places …), so a second region shows
  some of its names and places until that has moved.

## The smallest region

**From reading the code, not yet run.**

- `region.json`
- `content/game.json` with a start place and at least one vehicle (an empty list is refused)
- `content/places/`: the files of the start place and of the vehicle's place, one of them (or a third) with the id
  `siedlung-haustuer`; an arrest that ends at home fails without it
- `content/barriers.json` as `[]`
- every JSON the code imports, with its lists empty: `content/phone.json`, `content/districts.json`,
  `content/jobs/{places,lines,avoid}.json`, `content/traffic/{lines,city-lines,tram-lines}.json`,
  `content/traffic/rails/{lines,ends}.json`, `content/air/stands.json`, `content/water/moorings.json`,
  `content/market/places.json`, `content/races/{candidates,hand,motorway}.json`

Folders for people, shops and pick-ups may be missing. Whether the whole game starts without bus and tram lines, kitchens,
taxi ranks, hospitals and races has not been tried. The garage has a fixed place in the code that is not checked against the
edge of the world.
