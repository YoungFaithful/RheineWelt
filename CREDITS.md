# Credits and licences

Everything that ships with the game or is used to build it. New entries go in
here **before** the asset or library is used.

## World data

| What | Source | Licence |
|---|---|---|
| Terrain 1 m (DGM1), buildings LoD2, aerial photos 10 cm (DOP10, 2025) | Geobasis NRW, https://www.opengeodata.nrw.de/produkte/geobasis/ | Datenlizenz Deutschland – Zero – Version 2.0 (https://www.govdata.de/dl-de/zero-2-0) |
| Height above ground (nDOM50, 2023), used for trees | Geobasis NRW, https://www.opengeodata.nrw.de/produkte/geobasis/hm/ndom50_tiff/ | Datenlizenz Deutschland – Zero – Version 2.0 |
| Roads, paths, water, land use, street furniture, names (`osm.json`, parts of `trees.json` and `surface.png`) | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| Street geometry (`roads/` in the baked world), made by `tools/bake/roads_geom.py` | © OpenStreetMap contributors; terrain and aerial photos of Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Bridges, flyover, ramps, underpass and passages (`bridges/` in the baked world), made by `tools/bake/bridges.py`: own geometry from open measurements | © OpenStreetMap contributors (middle lines, levels, names); Geobasis NRW: airborne laser points (3D-Messdaten, 2022), terrain DGM1, aerial photos DOP10, buildings LoD2 | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Fences, walls, hedges, guard rails and gates (`barriers/` in the baked world), made by `tools/bake/barriers.py`: mapped ones and invented ones, marked in the file; the shapes are made in code (`src/world/barriers/`) | © OpenStreetMap contributors; Geobasis NRW (terrain, building outlines) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Motorway corridors around the city (squares with `bridges/`, ground, plants and map data beside A 1, A 3, A 44, A 46, A 57, A 59 and A 535), made by `tools/bake/motorway/`: own geometry from middle lines, lanes and levels of the map and the 1 m terrain; no aerial photos, no building models | © OpenStreetMap contributors (extracts by Geofabrik and Overpass API); terrain Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Motorway structures (`structures/` and parts of `bridges/` in the baked world), made by `tools/bake/motorway/structures/`: bridges, piers, parapets, tunnels, pylons with cables, wind turbines, all own geometry. Places, ways, heights of masts and names from the map; feet of the masts from the 1 m terrain; measures of the Flughafenbrücke and of the Leverkusener Rheinbrücke of 1965 (facts only) from the German Wikipedia | © OpenStreetMap contributors; Geobasis NRW | ODbL 1.0; dl-de/zero-2-0 |
| Motorway roadside (`roadside/` and parts of `bridges/` in the baked world), made by `tools/bake/motorway/roadside/`: guard rails, posts, kilometre boards (values from the mapped kilometre stones), beacons, blue and brown signs with their pictures, gantries, noise walls. The words on the signs come from the mapped destinations, junctions and tourist boards; brown boards without a mapped place are from general knowledge and marked so in `brown.json`; all faces and drawings are our own | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright; Geobasis NRW (terrain) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Place names and coordinates in `regions/de-0211-duesseldorf/docs/places.md` | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Bus lines of 2005 for the bus job (`regions/de-0211-duesseldorf/content/jobs/lines.json`), made by `tools/jobs/lines.py` | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Tram lines of the north (`regions/de-0211-duesseldorf/content/traffic/tram-lines.json`), made by `tools/traffic/rails.py`: today's lines 704 to 709, heights from the ground and the built bridges | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright; Geobasis NRW (heights) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Bus lines for the traffic of the whole city (`regions/de-0211-duesseldorf/content/traffic/city-lines.json`), made by `tools/traffic/city_lines.py` (the south: lines of 2005) and `tools/traffic/north_lines.py` (north of it: today's lines) | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Places the special delivery keeps away from (`regions/de-0211-duesseldorf/content/jobs/avoid.json`), made by `tools/jobs/avoid.py` | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Kitchens that offer deliveries (`regions/de-0211-duesseldorf/content/jobs/places.json`), made by `tools/jobs/places.py`; the names in `invented` are made up; the kitchens marked `special` carry only that one | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Race courses (`regions/de-0211-duesseldorf/content/races/`): `candidates.json` and `carriageway.json`, made by `tools/races/` from the baked road data; `hand.json`, set by hand on the same streets | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright; Geobasis NRW (heights) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Two baked tiles for the unit tests (`tests/fixtures/world/`), cut from the baked world by `tools/fixture/make.mjs` | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright; Geobasis NRW (terrain, buildings, trees) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Places of the Christmas markets (`regions/de-0211-duesseldorf/content/market/places.json`): set by hand on squares, clear of houses, lamps and trees; huts, tree, wooden pyramid, big wheel, carousel, goods, signs with invented names, winter clothes and their picture are made in code (`src/world/market/`); the people are the figures credited elsewhere in this list | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| River wall, casemates, steps and promenade (`regions/de-0211-duesseldorf/content/riverside/`): lines set by hand along the mapped walls and steps and the surveyed ground; walls, furniture, ship and their pictures are made in code (`src/world/riverside/`) | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de; ground: Land NRW | ODbL 1.0; dl-de/zero-2-0 |
| Names and outlines of districts, quarters, parks, woods and neighbouring towns (`regions/de-0211-duesseldorf/content/districts.json`, made by `tools/districts/bake.py`; quarters marked `real: false` have an outline derived from mapped points) | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| Levels of the Rhine (`regions/de-0211-duesseldorf/content/water/levels.json`, `docs/rhine-levels.md`): gauge zero and characteristic values of the gauge Düsseldorf; the days of flood and low water are invented | Wasserstraßen- und Schifffahrtsverwaltung des Bundes, PEGELONLINE, https://www.pegelonline.wsv.de; list of extremes: https://www.duesseldorf.de/rheinpegel.html (facts) | Datenlizenz Deutschland – Zero – Version 2.0 |
| Where the river gets to, its bed, roads under water and barriers (`regions/de-0211-duesseldorf/content/water/river.json`, `roads.json`), made by `tools/water/river.py` from the baked world; the bed is a rule, not a sounding | Geobasis NRW (terrain); © OpenStreetMap contributors, https://www.openstreetmap.org/copyright (roads, water) | Datenlizenz Deutschland – Zero – Version 2.0; ODbL 1.0 |
| Way of the ships on the Rhine (`regions/de-0211-duesseldorf/content/ships/fairway.json`), made by `regions/de-0211-duesseldorf/tools/ships/fairway.py` from the outline of the river and the terrain of the baked world; ships, landing stages, their lettering, foam, horn, engine and music are made in code (`src/water/ships/`), names of ships are invented | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright; terrain: Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |

## Libraries in the game

| Library | Version | Source | Licence |
|---|---|---|---|
| three.js | 0.188 | https://threejs.org | MIT |
| Rapier (`@dimforge/rapier3d-compat`) | 0.21 | https://rapier.rs | Apache-2.0 |
| three.js add-ons shipped with three.js: sky with clouds (`Sky`), cascaded sun shadows (`CSM`), bloom and output passes | 0.188 | https://threejs.org (`examples/jsm`) | MIT |
| N8AO (ambient occlusion) | 2.1.2 | https://github.com/N8python/n8ao | CC0-1.0 |

## Tools used to build and test (not shipped)

| Tool | Source | Licence |
|---|---|---|
| Vite, Vitest | https://vite.dev, https://vitest.dev | MIT |
| TypeScript | https://www.typescriptlang.org | Apache-2.0 |
| Playwright | https://playwright.dev | Apache-2.0 |
| Layers: osmium (pyosmium), shapely, scipy, scikit-image | PyPI | BSD (see each package) |
| Bake: numpy, rasterio, lxml, mapbox-earcut, Pillow, pyproj | PyPI | BSD / MIT / ISC / HPND (see each package) |
| Coarser street collision (`tools/bake/coarse_collision.mjs`): meshoptimizer by Arseny Kapoulkine | https://github.com/zeux/meshoptimizer | MIT |

## Textures

| What | Source | Licence |
|---|---|---|
| Ground and street materials near the camera (`public/textures/ground/`: asphalt, paving, gravel, lawn, meadow, forest floor, soil, ballast, patched and new asphalt, setts, herringbone and block paving), resized and packed by `tools/assets/ground_textures.py` | Poly Haven, https://polyhaven.com — Worn Asphalt, Square Concrete Pavers, Gravel Floor 02, Sparse Grass, Leafy Grass, Forest Leaves 02, Park Sand, Gravel Stones, Road Damaged Clean, Clean Asphalt, Cobblestone Floor 08, Herringbone Pavement, Interlocking Concrete Pavers; authors and pages in `public/textures/ground/SOURCES.txt` | CC0 1.0 |
| Road markings (`public/textures/streets/marks.webp`), drawn by `tools/assets/street_marks.py` | generated for this game | own work |
| Wall and roof materials of the houses (`public/textures/buildings/`: render, brick, clinker, concrete, roof tiles, slate, gravel, bitumen), resized by `tools/assets/building_materials.py` | ambientCG, https://ambientcg.com — Plaster001, Bricks101, Bricks054, Concrete034, RoofingTiles006, RoofingTiles003, Gravel022; Poly Haven, https://polyhaven.com — white_stucco_02, bitumen; a `SOURCE.md` in each folder | CC0 1.0 |
| Lettering on generated shop signs (`houses/kit/signs.webp` in the baked world; general words only, no business names) | Aileron typeface by Dot Colon | CC0 1.0 (as stated on the designer's page) |

## Screenshots

| What | Source | Licence |
|---|---|---|
| Pictures on the loading screen (`public/loading/`) | pictures of the running game, made for this project; they show the map data, models and textures listed on this page | CC BY 4.0; what they show keeps its own licence. Map data © OpenStreetMap contributors (ODbL 1.0), Geobasis NRW (dl-de/zero-2-0) |
| Pictures of the running game (`docs/screenshots/`) | made for this project; they show the map data, models and textures listed on this page | CC BY 4.0; what they show keeps its own licence. Map data © OpenStreetMap contributors (ODbL 1.0), Geobasis NRW (dl-de/zero-2-0) |

## Models, sounds, fonts

| What | Source | Licence |
|---|---|---|
| Trees, shrubs, hedges, ground plants (`public/vegetation/`): models, leaf pictures and far cards made by our own tool `tools/assets/vegetation-viewer` | generated for this game | own work |
| Winter twigs and their far cards (`public/vegetation/textures/impostors_twigs.webp`, `impostors_twigs_n.webp`): drawn by `src/world/vegetation/bare.ts`, baked by `tools/assets/vegetation-viewer/bare.mjs` | generated for this game | own work |
| Model trees (`public/vegetation/trees/`): trunks, boughs and branches grown by our own Blender script `tools/assets/trees/grow.py`; the pictures of bark, leaves and twigs (`textures/`) are cut from pictures GENERATED with Gemini 2.5 Flash Image on 2026-12-26, by `tools/assets/trees/pictures.py` | generated for this game | geometry: own work; pictures: AI-generated |
| — leaves, flowers, seed heads and barks in them (LeafSet001, 003, 004, 005, 010, 011, 012, 014, 016, 018, 022, 024, 029, Foliage002, FlowerSet001, Bark001, 002, 009, 011, 014) | ambientCG, https://ambientcg.com, https://docs.ambientcg.com/license/ | CC0-1.0 |
| — barks (bark_willow_02, pine_bark, sakura_bark) | Poly Haven, https://polyhaven.com/license | CC0-1.0 |
| Figures of people and most of their movements (`public/models/people/*.glb`), converted to glTF with reduced textures and a second detail level | Microsoft Rocketbox Avatar Library, Copyright (c) 2020 Microsoft, https://github.com/microsoft/Microsoft-Rocketbox (commit 0943055) | MIT — the notice ships as `public/models/people/LICENSE-Microsoft-Rocketbox.txt` |
| Movements jump, pickup, use, throw (in `clips_m.glb`, `clips_f.glb`), carried over to the Rocketbox skeleton | Mesh2Motion, https://github.com/Mesh2Motion/mesh2motion-app (commit 342da14) | CC0 1.0 |
| Teenagers (`teen_*.glb`): heads and bodies of several library figures combined, faces and proportions made younger, clothes repainted; hats, glasses, bags and prints made by this project. The faces are library figures and invented mixtures, not portraits | Microsoft Rocketbox, as above; changes: own work | MIT, same notice |
| Movements crouch_idle (Rocketbox) and throw_snowball, crouch_walk, stagger_fall, get_up, sit_ground, the kneeling legs of aim_rifle_kneel and the folded arms of lean_wall (Mesh2Motion) in `clips_extra.glb`; aim_rifle, aim_rifle_kneel, hang_on, shove and lean_wall posed by this project on a Rocketbox idle | Microsoft Rocketbox and Mesh2Motion, as above | MIT / CC0 1.0 — both licence files ship in `public/models/people/` |

| The player's car (`public/models/vehicles/car_player.near.glb`) — modified: maker badges and plates removed; new wheels, plates, interior parts, dirt, lamps split; resized; reduced levels | "Audi A4 B5.5 Avant" (https://sketchfab.com/3d-models/2f6aea1435bd4ad093146c019c8e0fb6) by Tomaso | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution lines for all vehicles ship as `public/models/vehicles/CREDITS.txt` and must be shown on the game's credits page when it is published |
| Street furniture (`public/models/street/`: lamps, signals, signs, bins, benches, shelters, fences, bicycles, covers and cracks), made by `tools/assets/street` and packed by its `publish.mjs` | generated for this game; notes in `public/models/street/CREDITS.txt` | own work |
| — planks, concrete, brick and plaster in its pictures (Weathered Planks, Concrete Wall 001, Red Brick, White Plaster 02) | Poly Haven, https://polyhaven.com — Dimitrios Savva, Dario Barresi, Rico Cilliers, Rob Tuytel | CC0 1.0 |
| — lettering on street-name signs: Barlow Semi Condensed SemiBold (`barlow-semi-condensed-600.woff2`) | Copyright 2017 The Barlow Project Authors | SIL Open Font License 1.1, ships as `public/models/street/OFL-Barlow.txt` |
| Gardens (`src/world/dressing/gardens/`): terrace furniture, sheds, greenhouse, dryers, swing, sandbox and the rest, bed plants, lawn edges and paving, all drawn in code | made by code for this game, no outside material | own work |
| Lettering on the motorway signs (`roadside/signs-*.webp` in the baked world): D-DIN Bold, D-DIN Condensed Bold (used to make the pictures) | Copyright 2017 Datto Inc. | SIL Open Font License 1.1, text in `tools/signs/fonts/OFL-D-DIN.txt` |
| — which gas lamp stands where (`street.json`) | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Controller symbols in the hints (four plain shapes, d-pad, lettered buttons), drawn in code in `src/ui/symbols.ts`; no maker's logo or icon art | generated for this game | own work |
| Traffic sign faces (`public/models/signs/signs.webp`), packed by `tools/signs/atlas.py` | Official signs of the StVO, drawings on Wikimedia Commons; page, author and licence line of each in `tools/signs/sources.json`. 201 and 278 are own drawings | public domain; own work |
| — lettering on town signs, direction signs and stop plates (`public/models/signs/south/words.webp`) and on sign 278: D-DIN Bold, D-DIN Condensed Bold (used to make the pictures) | Copyright 2017 Datto Inc. | SIL Open Font License 1.1, text in `tools/signs/fonts/OFL-D-DIN.txt` |
| — which signs stand where, destinations, districts, stops (`public/models/signs/south/signs.json`), made by `tools/signs/facts.py`; the rest follows from the street network | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Parked cars (`public/models/vehicles/parked.glb`, `parked.webp`), joined from the models below by `tools/assets/street/publish.mjs` and `car_atlas.py`: tyre and dirt pictures left out, pictures put together into one, far outlines added | see the next lines; also in `public/models/vehicles/CREDITS.txt` | CC BY 4.0 |
| — car_estate_a, car_estate_box: modified: maker badges and plates removed; new wheels, plates, interior parts, dirt, lamps split; resized; reduced levels. | "Audi A4 B5.5 Avant" (https://sketchfab.com/3d-models/2f6aea1435bd4ad093146c019c8e0fb6) by Tomaso | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |
| — car_hatch_b, car_small_a, car_suv_a, car_suv_b, car_van_a, van_delivery: modified: three bodies used; reshaped in proportion, repainted, windows opened, new wheels, interior, plates, dirt; reduced levels. | "Generic passenger car pack" (https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) by Comrade1280 | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |
| — car_small_b: modified: badges, plates and engine removed; new wheels, plates, dirt, lamps split; resized; reduced levels. | "Milano '95 - Low poly model" (https://sketchfab.com/3d-models/122a22d210234596ad23623588d0d166) by Daniel Zhabotinsky | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |
| — car_hatch_a: modified: plates removed; new wheels, plates, dirt, lamps split; resized; reduced levels. | "Ace '11 - Low Poly model" (https://sketchfab.com/3d-models/055ff8a21b8d4d279debca089e2fafcd) by Daniel Zhabotinsky | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |
| — car_estate_b, car_taxi: modified: inside-out parts turned; floor, new wheels, plates, dirt, taxi sign, lamps split; reduced levels. | "Generic USA/EU Station wagon" (https://sketchfab.com/3d-models/c14f271c9d414b8e8d25e7cec3bb44f5) by Anserkon | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |
| — car_saloon_a: modified: maker badges, lettering and grille removed and replaced, also in the lamp picture; new wheels, plates, dirt, lamps split; resized; reduced levels. | "BMW 320i E90 Low Polly" (https://sketchfab.com/3d-models/28f0bc2f0083417a8e521150529034d6) by rifdanzz | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |
| The patrol car (`public/models/vehicles/car_estate_a.near.glb`), same source; the green and white paint, lettering and light bar are made in code | "Audi A4 B5.5 Avant" by Tomaso, link above | CC BY 4.0 |
| The sports car (`public/models/vehicles/car_sport.near.glb`) — modified: maker badges, lettering and grille removed and replaced, also in the lamp picture; new wheels, plates, dirt, lamps split; resized; reduced levels | "BMW 320i E90 Low Polly" (https://sketchfab.com/3d-models/28f0bc2f0083417a8e521150529034d6) by rifdanzz | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| The small car (`public/models/vehicles/car_hatch_a.near.glb`) — modified: plates removed; new wheels, plates, dirt, lamps split; resized; reduced levels | "Ace '11 - Low Poly model" (https://sketchfab.com/3d-models/055ff8a21b8d4d279debca089e2fafcd) by Daniel Zhabotinsky | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| The off-roader (`public/models/vehicles/car_suv_a.near.glb`) — modified: reshaped in proportion, repainted, windows opened, new wheels, interior, plates, dirt; reduced levels | "Generic passenger car pack" (https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) by Comrade1280 | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| The delivery van (`public/models/vehicles/van_delivery.near.glb`) — modified as above | "Generic passenger car pack" (https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) by Comrade1280 | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| Parked cars the player has taken, near shape (`car_small_a`, `car_suv_b` in `public/models/vehicles`) — modified: three bodies used; reshaped in proportion, repainted, windows opened, new wheels, interior, plates, dirt; reduced levels. | "Generic passenger car pack" (https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) by Comrade1280 | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |
| Parked cars the player has taken, near shape (`car_estate_b` in `public/models/vehicles`) — modified: inside-out parts turned; floor, new wheels, plates, dirt, taxi sign, lamps split; reduced levels. | "Generic USA/EU Station wagon" (https://sketchfab.com/3d-models/c14f271c9d414b8e8d25e7cec3bb44f5) by Anserkon | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |
| Parked cars the player has taken, near shape (`car_estate_box` in `public/models/vehicles`) — modified: maker badges and plates removed; new wheels, plates, interior parts, dirt, lamps split; resized; reduced levels. | "Audi A4 B5.5 Avant" (https://sketchfab.com/3d-models/2f6aea1435bd4ad093146c019c8e0fb6) by Tomaso | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) |
| The city bicycle (`public/models/vehicles/bicycle_city.near.glb`); BMX, mopeds, motorbike, lorries, articulated bus, boats, helicopter and the cars of `models/cars.ts` and `models/cars-2005.ts` (big off-roader, rear-engined sports car, two old saloons, ten cars of the years around 2005) and the racing cars of `models/racers.ts` (no badges, no lettering, no start numbers) (`src/vehicles/models/`) | made by code for this game, no outside material | own work |
| Moving traffic, near and far shape (`car_hatch_b`, `car_van_a`, `van_delivery` in `public/models/vehicles`) — modified: reshaped in proportion, repainted, windows opened, new wheels, interior, plates, dirt; reduced levels | "Generic passenger car pack" (https://sketchfab.com/3d-models/20f9af9b8a404d5cb022ac6fe87f21f5) by Comrade1280 | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| Moving traffic, near and far shape (`car_small_b` in `public/models/vehicles`) — modified: badges, plates and engine removed; new wheels, plates, dirt, lamps split; resized; reduced levels | "Milano '95 - Low poly model" (https://sketchfab.com/3d-models/122a22d210234596ad23623588d0d166) by Daniel Zhabotinsky | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| Moving traffic, near and far shape (`car_hatch_a` in `public/models/vehicles`) — modified: plates removed; new wheels, plates, dirt, lamps split; resized; reduced levels | "Ace '11 - Low Poly model" (https://sketchfab.com/3d-models/055ff8a21b8d4d279debca089e2fafcd) by Daniel Zhabotinsky | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| Moving traffic, near and far shape (`car_estate_a` in `public/models/vehicles`) — modified: maker badges and plates removed; new wheels, plates, interior parts, dirt, lamps split; resized; reduced levels | "Audi A4 B5.5 Avant" (https://sketchfab.com/3d-models/2f6aea1435bd4ad093146c019c8e0fb6) by Tomaso | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| Moving traffic, near and far shape (`car_saloon_a` in `public/models/vehicles`) — modified: maker badges, lettering and grille removed and replaced, also in the lamp picture; new wheels, plates, dirt, lamps split; resized; reduced levels | "BMW 320i E90 Low Polly" (https://sketchfab.com/3d-models/28f0bc2f0083417a8e521150529034d6) by rifdanzz | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| Moving traffic, near and far shape (`car_taxi` in `public/models/vehicles`) — modified: inside-out parts turned; floor, new wheels, plates, dirt, taxi sign, lamps split; reduced levels | "Generic USA/EU Station wagon" (https://sketchfab.com/3d-models/c14f271c9d414b8e8d25e7cec3bb44f5) by Anserkon | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution line as above |
| The bus (`public/models/vehicles/bus_12m.near.glb`, `.far.glb`) | made by code for this game, no outside material | own work |
| Bus and tram lines with stops (`regions/de-0211-duesseldorf/content/traffic/lines.json`, cut from the 2005 timetable lines by `tools/traffic/lines.py`) | © OpenStreetMap contributors (https://www.openstreetmap.org/copyright) | ODbL 1.0 |
| Tracks, stops and speeds of tram 701 and S-Bahn S6 (`regions/de-0211-duesseldorf/content/traffic/rails/lines.json`, by `tools/traffic/rails.py`) | © OpenStreetMap contributors (https://www.openstreetmap.org/copyright); heights from Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland Zero 2.0 |
| Platforms of the S-Bahn stations (`regions/de-0211-duesseldorf/content/traffic/rails/stations.json`, by `tools/traffic/stations.py`): mapped outlines and heights, furniture placed by rule; shapes and pictures are drawn in code (`src/world/stations/`) | © OpenStreetMap contributors (https://www.openstreetmap.org/copyright); heights from Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland Zero 2.0 |
| Ways into the S-Bahn stations (`regions/de-0211-duesseldorf/content/traffic/rails/ways-in.json`, by `tools/traffic/ways_in.py`): mapped underpasses, stairs and lifts, heights worked out from the ground and the platforms; shapes are drawn in code (`src/world/stations/`) | © OpenStreetMap contributors (https://www.openstreetmap.org/copyright); heights from Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland Zero 2.0 |
| Beside the tracks (`regions/de-0211-duesseldorf/content/traffic/rails/trackside.json`, by `tools/traffic/trackside.py`): mapped signals and kilometre boards; cable troughs, bushes and birches placed by rule; shapes and pictures are drawn in code (`src/world/trackside/`) | © OpenStreetMap contributors (https://www.openstreetmap.org/copyright); heights from Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland Zero 2.0 |
| Tracks behind the last stops of the trams: loops and track ends (`regions/de-0211-duesseldorf/content/traffic/rails/ends.json`, by `tools/traffic/rail_ends.mjs`) | © OpenStreetMap contributors (https://www.openstreetmap.org/copyright); heights from Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland Zero 2.0 |
| Trams, S-Bahn and buses that drive (`src/traffic/stock/`) | made by code for this game after free reference photographs that are not part of it | own work |
| Doorbells, buzzer and door of the Klingelstreich (`src/game/street/streich/sound.ts`), its lit hallway and windows (`view.ts`) | generated for this game | own work |

The game is not affiliated with any vehicle maker; a make appears only where a model's
original title, which its licence asks to be named, contains one.

People and vehicles without an entry in `public/models/manifest.json` are placeholder shapes
built in code (`src/core/placeholders.ts`).

Which picture went into which plant: `public/vegetation/CREDITS.txt`; full licence text:
`public/vegetation/licences/CC0-1.0.txt`. The simple street furniture shapes
of worlds without real streets are built in code (`src/world/shapes/index.ts`).

## Typeface of the interface

Barlow Semi Condensed, Medium 500 and SemiBold 600, Latin letters (`public/fonts/barlow-semi-condensed-latin-500-normal.woff2`,
`public/fonts/barlow-semi-condensed-latin-600-normal.woff2`), unchanged. Everything a player reads is set in it: start screen,
menus, display while playing, maps.

Copyright 2017 The Barlow Project Authors, https://github.com/jpt/barlow — SIL Open Font License 1.1, ships as
`public/fonts/OFL-Barlow.txt`.

## Landmark models (`<world>/landmarks/`)

| What | Source | Licence |
|---|---|---|
| Schloss Benrath (main house, wings, gatehouse, steps, sculpture, railings) | Own work, generated by `tools/bake/landmarks/` — no third-party geometry. Plans and heights: Geobasis NRW (3D building model LoD2, terrain, aerial photo) | own work; data dl-de/zero-2-0 |
| Orangerie of Schloss Benrath | Own work, generated by `tools/bake/landmarks/orangerie.py` — no third-party geometry. Plan and heights: Geobasis NRW (LoD2, terrain, aerial photo). Window layout observed in the City of Düsseldorf's textured 3D city model (looked at only) | own work; data dl-de/zero-2-0 |
| School site (buildings, yard, steps, outside cellar stairs) | Own work, generated by `tools/bake/landmarks/annette.py` — no third-party geometry. Plans and heights: Geobasis NRW (LoD2, terrain, aerial photo). Window layout observed in the City of Düsseldorf's textured 3D city model (looked at only). Steps, furniture, bicycle stands, walls: © OpenStreetMap contributors | own work; data dl-de/zero-2-0 and ODbL 1.0 |
| St. Cäcilia in Benrath, outside and inside, with the market square | Own work, generated by `tools/bake/landmarks/caecilia.py`, `caecilia_inside.py` and `gothic.py` — no third-party geometry; the coloured glass is an invented pattern. Plans and heights: Geobasis NRW (LoD2, terrain, aerial photo). Windows and roof corners: City of Düsseldorf's textured 3D city model (looked at and measured only). Lamps, steps, fountain, furniture: © OpenStreetMap contributors | own work; data dl-de/zero-2-0 and ODbL 1.0 |
| St. Antonius in Hassels with its forecourt | Own work, generated by `tools/bake/landmarks/antonius.py` — no third-party geometry. Plan and heights: Geobasis NRW (LoD2, terrain, surface heights, aerial photo). Corner points and windows: City of Düsseldorf's textured 3D city model (looked at and measured only) | own work; data dl-de/zero-2-0 |
| Railway station Benrath (station building, canopy, name signs drawn in the script, no company logos) | Own work, generated by `tools/bake/landmarks/bahnhof.py` — no third-party geometry, no font. Plans and heights: Geobasis NRW (LoD2, terrain) | own work; data dl-de/zero-2-0 |

The models use the shared house textures listed above. Photos on Wikimedia Commons were looked
at for comparison only; nothing of them is in the files (names of the photographers:
`<world>/landmarks/<name>/CREDITS.txt`). Pictures that set a
model beside such a photo (`*_vs_photo.jpg`) contain share-alike photos and are not published with
the game.

## Music on the car radio (`public/radio/`)

Licences checked on each track's own page on 22 December 2026; copies of the pages are kept
outside the repository in `$GAME_DATA/assets/audio/licences/`. All tracks were changed
in the same way: near-silent beginnings and ends cut, set to one loudness, re-compressed to MP3 (`tools/radio/encode.mjs`). The
game shows this list in the pause menu. Tape click and cabin echo are generated in code.

| Track | Artist | Source | Licence | Notes |
|---|---|---|---|---|
| Mr. Wozzie | Robbero | https://ccmixter.org/files/Robbero/51883 | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | uses "Mysterium" and "Nocturnal" by Doxent Zsigmond (CC BY 3.0) |
| This Beat | Robbero feat. Donnie Ozone | https://ccmixter.org/files/Robbero/48909 | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | vocals "This Beat" by Donnie Ozone (CC BY 3.0) |
| Unknown Things | Robbero | https://ccmixter.org/files/Robbero/53070 | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | uses "Fading Things" by charlie_charles (CC BY 3.0) |
| Spheres | Robbero | https://ccmixter.org/files/Robbero/43483 | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | uses "Spheres" by Doxent Zsigmond (CC BY 3.0) |
| Bounce | Reiswerk feat. Duco | https://ccmixter.org/files/Reiswerk/53117 | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | vocals "Bounce!" by Duco feat. NorbertSN, Freefade (CC BY 3.0) |
| Griphop | Kevin MacLeod | https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100413 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |  |
| Got Funk | Kevin MacLeod | https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1200005 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |  |
| Night Owl | Broke For Free | https://archive.org/details/DirectionlessEP | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | from Directionless EP; the artist's own page (https://brokeforfree.bandcamp.com/album/directionless-ep) states CC BY 4.0 |
| Chillin' with a drink at the club | Loyalty Freak Music | https://loyaltyfreakmusic.com/music/to-chill-and-stay-awake/ | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |  |
| Sunglasses | Loyalty Freak Music | https://loyaltyfreakmusic.com/music/instrumental-rb-beats-to-sing-or-rap-on/ | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |  |
| Dirtbag | Robbero feat. Brad Sucks | https://ccmixter.org/files/Robbero/59244 | [CC BY 2.5](https://creativecommons.org/licenses/by/2.5/) | vocals "Dirtbag" by Brad Sucks (CC BY 2.5) |
| Semi-Funk | Kevin MacLeod | https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100083 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |  |
| Let's Go Shopping | Purrple Cat | https://purrplecat.itch.io/up-all-night | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |  |
| This Feeling | Purrple Cat | https://purrplecat.itch.io/indigo-dreams | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |  |
| Saturday Morning | Purrple Cat | https://purrplecat.itch.io/indigo-dreams | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |  |

## World sounds

In the game behind the switch `worldSounds` (steps, engines, tyres, horn, places, interface; `src/audio/world/`), served from
`public/audio/world`. The full pack is the folder `world-2` in `$GAME_DATA/assets/audio/`, built by `tools/assets/audio`:
355 sounds from Freesound recordings (through FSD50K, https://zenodo.org/records/4060432), and Wikimedia Commons,
all CC0 1.0 or CC BY 3.0 / 4.0, and own synthesis. The full list with the credit lines that CC BY requires is
`CREDITS-audio.md` in the pack; it ships with the sounds, and the game's credits page shows its lines.
Facts per file: `licences.json`, same place.

The **public** pack (`pnpm world:get`) leaves out the five loops `engine_large_petrol_{idle,low,mid,high,start}`, because
the licence of their source is not confirmed: the game plays the small petrol engine in their place. What the public
pack leaves out or replaces is listed in `tools/world/public-sounds.json`.

## Horns (`src/vehicles/horns.ts`)

The horns of cars, vans, lorries, buses, motorbikes and motorboats are own synthesis in code, no recordings. Only the
moped's buzzer, the bicycle bell and the train's horn still come from the pack above.

## Helicopter and plane (`src/vehicles/air`)

Both machines are own designs made in code, without marks of any maker. The propeller engine is own synthesis in code
(`src/vehicles/air/sound.ts`), and so is the slap of the rotor blades; the rotor itself is `helicopter_loop` of the pack above, its source and licence stand in `licences.json`.

## Japan day (`src/game/events/japan-day`)

Drums, rim clicks, shouts, cheering and the blows of the firework are own synthesis in code, no recordings. The three drum pieces are
composed for the game. Stage, stalls, lanterns, clothes and firework are own work made in code; the figures are those of the people pack.
Sources of the facts: `regions/de-0211-duesseldorf/docs/japan-day.md`.

## Word mark and favicon (`public/brand`)

The word mark "RheineWelt" and the favicon are own drawings of the project, made in code, under the project's licence.

## Carnival (`src/game/events/carnival`, `src/game/events/shared`)

Stage, mustard pot, grandstands, wagons, tractors, costumes, hats and confetti are own designs made in code, without marks
of any maker or society. The people are figures of the pack named under "Models, sounds, fonts", dressed in code.

The crowds of the town's feasts (`src/game/events/shared/`): bodies from the people pack named above; costumes, hats, wigs, confetti and all movements are own designs made in code, under the project's licence.

## Rock concert in the arena (`src/game/events/concert`, `regions/de-0211-duesseldorf/content/concert`)

Hall, stage, instruments, crowd, flags, lettering and light are own work, made in code; the band and the guests close to the
camera are figures of the people pack listed above and no likenesses of real persons. The letters on the cloths are set in the
typeface of the interface. No emblem or word mark of a band, no music, lyrics, cover art or film.
