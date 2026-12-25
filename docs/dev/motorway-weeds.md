# Weeds and paint along the motorways

`tools/bake/motorway/weeds/`, drawn by `src/world/motorway/weeds.ts` and `graffiti.ts`. The folders of a stretch: `docs/dev/motorway.md`.
Nothing of it is solid. Everything is worked out anew from the stretch at bake time; chance comes from places and OSM way ids, so it is the same every run.

```
uv run tools/bake/motorway/weeds/atlas.py [folder for a look]            only when the paint itself changes
uv run tools/bake/motorway/weeds/weeds.py <stretch>                      after structures and roadside
uv run tools/bake/motorway/weeds/graffiti.py <stretch> <strip.pkl>
uv run tools/bake/motorway/merge.py <stretch>
```

| Reads | For |
|---|---|
| `alignment.json`, `tiles/*/height.bin` | edge of the paving, middle, slope; no plants in tunnels, on bridges or in any paving |
| `roadside-lines.json` (`rails`, `walls`, `feet`, `works[].faces`) | bands under the rails, skirts, paint on noise walls and gantry legs. Without `rails` the alignment's `railLeft`/`railRight` |
| `roadside/<square>.json` | the posts of the rails, the backs of signs |
| `structures.json` (`faces`: `at`, `along`, `up`, `out`) | paint on abutments, piers, wings, portals. Round piers are read from `parts/`, they have no entry |

## weeds/<square>.bin

Head: `WEED`, version 2, number of plants, of dirt stations, of band stations (u32 each), lowest height (f32). Then

- plants, 10 bytes: x, z (500 m / 65535), y (mm over the lowest) u16; kind (tuft, rosette, stalks, clump, bramble, sapling, leaves), size / 100, turn, colour u8.
  In random order: the last ones are the first to go with distance and with the quality setting.
- dirt, 12 bytes: x + 5 m, z + 5 m (510 m / 65535), y u16; direction outward (/ 127) i8 × 2; metres inward / 200, outward / 200, strength, 1 = last of its strip u8.
- bands, 10 bytes: x, z, y as dirt; height / 200, hue, 1 = last, 0 u8. An upright strip cut into blades by the shader: the plants as seen from 7 to 380 m.

Limits: 12,000 plants per square in the file, 3,600 drawn at once within 78 m (`WEEDS_AT_ONCE`, `REACH`); on low quality 40 % of them within 59 m, bands to 209 m. No pictures.

## graffiti/<square>.json

`{v: 1, paint: [[cell, colour set, age 0–1, foot, head, x, z, u, x, z, u, …]]}`: heights above sea level, then the places along the wall
from left to right as one reads it, `u` = share of the width; it bends at every place. Later ones lie over earlier ones. 160 per square at most.

The atlas `public/textures/graffiti/graffiti.webp` (1024 × 512, two channels, 1.4 MB on the graphics card) and `graffiti.json` (cells by kind: `piece`, `throw`,
`tag`, `scrawl`, `patch`) are made by `atlas.py`. Red = how much paint, green = which paint of a colour set (`COLOURS` in `graffiti.ts`). Silly invented words only:
no names of real writers or crews, no signs of any group. Anybody may use atlas, `paintGeometry` and `paintMaterial` for walls elsewhere.
