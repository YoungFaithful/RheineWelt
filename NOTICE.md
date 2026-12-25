# Notice: what is licensed how

Copyright (c) 2026 Lucas Elias Kuepper Siebel

This repository holds material under several licences. This page is the map;
[CREDITS.md](CREDITS.md) names every third-party source.

## The project's own work

| Folder or pattern | Licence | Details |
|---|---|---|
| `src/`, `tools/`, `tests/`, configuration files | MIT | [LICENSE](LICENSE) |
| `content/`, `regions/*/content/` (texts, people, shops, balance), `docs/`, own models, textures and pictures | CC BY 4.0 | [LICENSE-CONTENT](LICENSE-CONTENT) |
| Map-derived data files: districts, lines, jobs, race courses, places, moorings, sign and lamp positions, the baked test tiles | ODbL 1.0 | [LICENSE-DATA](LICENSE-DATA), and per region `regions/<id>/LICENSE-ODbL.md` |

Where a more specific entry below or in LICENSE-DATA applies to a file, it
takes precedence over the folder's general licence.

## Third-party material

It keeps its own licence. The MIT and CC BY 4.0 grants above do not replace it.

| Group | Where | Licence | Details |
|---|---|---|---|
| Vehicle models (Sketchfab authors), modified | `public/models/vehicles/` | CC BY 4.0 | `public/models/vehicles/CREDITS.txt` |
| People and movements: Microsoft Rocketbox, Copyright (c) 2020 Microsoft | `public/models/people/` | MIT | `LICENSE-Microsoft-Rocketbox.txt` in that folder |
| Movements: Mesh2Motion | `public/models/people/` | CC0 1.0 | `LICENSE-Mesh2Motion-CC0.txt` in that folder |
| Music on the car radio, modified | `public/radio/` | CC BY 4.0, 3.0, 2.5; CC0 1.0 | CREDITS.md, "Music on the car radio" |
| World sounds (distributed with the world packs) | `public/audio/world/` | CC0 1.0, CC BY 3.0 and 4.0, own work | `CREDITS-audio.md` and `licences.json` in the pack |
| Barlow Semi Condensed font, Copyright 2017 The Barlow Project Authors | `public/models/street/`, `tools/assets/street/fonts/` | SIL OFL 1.1 | `OFL-Barlow.txt` beside the font |
| D-DIN fonts, Copyright (C) 2017 Datto Inc. | `tools/signs/fonts/` | SIL OFL 1.1 | `OFL-D-DIN.txt` beside the fonts |
| Ground, wall and roof textures: Poly Haven, ambientCG | `public/textures/` | CC0 1.0 | `SOURCES.txt`, `SOURCE.md` files |
| Source pictures of the vegetation and street furniture | `public/vegetation/`, `public/models/street/` | CC0 1.0 | the `CREDITS.txt` in each folder |
| Traffic sign faces (official StVO signs, Wikimedia Commons) | `public/models/signs/` | public domain | `tools/signs/sources.json` |

## Libraries included in a built game

| Library | Licence |
|---|---|
| three.js, including its add-ons | MIT |
| Rapier (`@dimforge/rapier3d-compat`) | Apache-2.0 |
| N8AO | CC0 1.0 |

Anyone who distributes a built game must include the licence texts of these
libraries as their licences require.

## Map and geodata

(c) OpenStreetMap contributors (ODbL 1.0,
https://www.openstreetmap.org/copyright). Terrain, buildings and aerial photos:
Geobasis NRW (dl-de/zero-2-0). Baked worlds are distributed from the separate
`RheineWelt-worlds` repository with their own attribution.

## Names and marks

Place and street names come from OpenStreetMap. Brand, company and product
names that may appear are the property of their owners and are used
descriptively; the default build uses invented names. The project includes no
logos. It is not affiliated with or endorsed by any company named, including
any vehicle maker; a make appears in the credits where a model's original
title, which its licence asks to be named, contains one.
