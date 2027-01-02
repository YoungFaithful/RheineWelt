# Credits and licences

Everything that ships with the game or is used to build it. New entries go in
here **before** the asset or library is used.

## World data

| What | Source | Licence |
|---|---|---|
| Terrain 1 m (DGM1), buildings LoD2, aerial photos 10 cm (DOP10, 2025) | Geobasis NRW, https://www.opengeodata.nrw.de/produkte/geobasis/ | Datenlizenz Deutschland – Zero – Version 2.0 (https://www.govdata.de/dl-de/zero-2-0) |
| Land of streets, ways and squares from the land register (ALKIS, simplified, October 2026), in `regions/de-0211-duesseldorf/content/ground/street-land/` | Geobasis NRW, https://www.opengeodata.nrw.de/produkte/geobasis/lk/akt/gru_vereinfacht_gpkg/ | Datenlizenz Deutschland – Zero – Version 2.0 |
| Height above ground (nDOM50, 2023), used for trees | Geobasis NRW, https://www.opengeodata.nrw.de/produkte/geobasis/hm/ndom50_tiff/ | Datenlizenz Deutschland – Zero – Version 2.0 |
| Roads, paths, water, land use, street furniture, names (`osm.json`, parts of `trees.json` and `surface.png`) | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| Cycle signposts: destinations, distances, route names and junction numbers (`regions/de-0211-duesseldorf/content/cycle.json`), made by `tools/signs/cycle.py` from the extract of 21 December 2026; the signs are drawn by the game | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| Cycle paths and lanes (`regions/de-0211-duesseldorf/content/traffic/cycle-paths.json`), made by `tools/traffic/cycle_paths.py`; the red is ours | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| Street geometry (`roads/` in the baked world), made by `tools/bake/roads_geom.py` | © OpenStreetMap contributors; terrain and aerial photos of Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Road marks of the start squares with the German line patterns (`public/models/street/lines/`), made by `tools/bake/roads_geom.py --line-patterns` and `tools/bake/lane_lines.py`; the lengths of strokes and gaps are facts from the marking guide of DVR and DSGS, 2014 | © OpenStreetMap contributors; terrain and aerial photos of Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Bridges, flyover, ramps, underpass and passages (`bridges/` in the baked world), made by `tools/bake/bridges.py`: own geometry from open measurements | © OpenStreetMap contributors (middle lines, levels, names); Geobasis NRW: airborne laser points (3D-Messdaten, 2022), terrain DGM1, aerial photos DOP10, buildings LoD2 | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Fences, walls, hedges, guard rails and gates (`barriers/` in the baked world), made by `tools/bake/barriers.py`: mapped ones and invented ones, marked in the file; the shapes are made in code (`src/world/barriers/`) | © OpenStreetMap contributors; Geobasis NRW (terrain, building outlines) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Motorway corridors around the city (squares with `bridges/`, ground, plants and map data beside A 1, A 3, A 44, A 46, A 57, A 59 and A 535, and the L 418 and L 419 in Wuppertal), made by `tools/bake/motorway/`: own geometry from middle lines, lanes and levels of the map and the 1 m terrain; no aerial photos, no building models | © OpenStreetMap contributors (extracts by Geofabrik and Overpass API); terrain Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Motorway structures (`structures/` and parts of `bridges/` in the baked world), made by `tools/bake/motorway/structures/`: bridges, piers, parapets, tunnels, pylons with cables, wind turbines, all own geometry. Places, ways, heights of masts and names from the map; feet of the masts from the 1 m terrain; measures of the Flughafenbrücke and of the Leverkusener Rheinbrücke of 1965 (facts only) from the German Wikipedia | © OpenStreetMap contributors; Geobasis NRW | ODbL 1.0; dl-de/zero-2-0 |
| Motorway roadside (`roadside/` and parts of `bridges/` in the baked world), made by `tools/bake/motorway/roadside/`: guard rails, posts, kilometre boards (values from the mapped kilometre stones), beacons, blue and brown signs with their pictures, gantries, noise walls. The words on the signs come from the mapped destinations, junctions and tourist boards; brown boards without a mapped place are from general knowledge and marked so in `brown.json`; all faces and drawings are our own. Corrected words for boards of already baked worlds: `regions/de-0211-duesseldorf/content/motorway/` (mapped destinations, extract of 2026-12-25) | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright; Geobasis NRW (terrain) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| History boards (`regions/de-0211-duesseldorf/content/history/boards/`): texts written for this project; only facts were taken, no sentences and no pictures. Each file names its articles and pages | German Wikipedia, https://de.wikipedia.org (text CC BY-SA 4.0); time line of the Stadtarchiv Düsseldorf, https://www.duesseldorf.de/stadtarchiv/stadtgeschichte/zeitleiste (no licence stated); Landtag Nordrhein-Westfalen, https://www.landtag.nrw.de, and Düsseldorf Tourismus, https://www.visitduesseldorf.de (no licence stated) | facts only |
| History boards on 1933 to 1945 (same folder, the boards marked `quiet`): texts written for this project; only facts were taken, no sentences and no pictures. Each file names its pages | Landeshauptstadt Düsseldorf with its Mahn- und Gedenkstätte and Stadtarchiv, https://www.duesseldorf.de; Hochschule Düsseldorf, https://hs-duesseldorf.de; Bundeszentrale für politische Bildung, https://www.bpb.de; KuLaDig of the Landschaftsverband Rheinland, https://www.kuladig.de; Ddorf-Aktuell, https://www.ddorf-aktuell.de; verbrannte-orte.de, https://verbrannte-orte.de; Gedenkbuch Düsseldorf, https://gedenkbuch-duesseldorf.de; NS-Gedenkstätten NRW, https://www.ns-gedenkstaetten.de; Gedenkstätte Buchenwald, https://aussenlager.buchenwald.de; Erinnerungsort Alter Schlachthof, https://www.erinnerungsort-duesseldorf.de; ERINNERN:AT, https://romasintigenocide.eu; Deutsches Historisches Museum, https://www.dhm.de; company history of Rheinmetall, https://rheinmetall.com; Visit Düsseldorf, https://www.visitduesseldorf.de; German Wikipedia, https://de.wikipedia.org; wording of the memorial plaque at Höherweg from © OpenStreetMap contributors, https://www.openstreetmap.org/copyright (no licence stated for the pages; OpenStreetMap ODbL 1.0) | facts only |
| History boards on democracy after 1945 (same folder: Rathaus, new state, state government, courts): texts written for this project; only facts were taken | Stadtarchiv Düsseldorf, https://www.duesseldorf.de; Land Nordrhein-Westfalen, https://www.land.nrw, with its constitution, https://recht.nrw.de; Justiz NRW, https://www.justiz.nrw; Grundgesetz, https://www.gesetze-im-internet.de; Haus der Geschichte NRW, https://www.hdgnrw.de; Architektenkammer NRW, https://www.aknw.de; Düsseldorf Tourismus, https://www.visitduesseldorf.de; German and English Wikipedia, https://wikipedia.org (no licence stated for the pages; laws are free of copyright; Wikipedia text CC BY-SA 4.0) | facts only |
| Picture on a history card: `regions/de-0211-duesseldorf/content/history/pictures/synagoge-kasernenstrasse.jpg` (scaled down, metadata removed) | unknown (postcard), about 1910, https://commons.wikimedia.org/wiki/File:D%C3%BCsseldorf._Synagoge_(01).jpg | public domain |
| Picture on a history card: `regions/de-0211-duesseldorf/content/history/pictures/oberlandesgericht.jpg` (scaled down, metadata removed) | Peter Lölgen, 1910, https://commons.wikimedia.org/wiki/File:Das_neue_Oberlandesgerichtsgeb%C3%A4ude_an_der_Cecilien-Allee_in_D%C3%BCsseldorf_(1910).jpg | public domain |
| Picture on a history card: `regions/de-0211-duesseldorf/content/history/pictures/stadthaus-muehlenstrasse.jpg` (scaled down, metadata removed) | Kürschner, 2016, https://commons.wikimedia.org/wiki/File:Mahn-_und_Gedenkst%C3%A4tte_der_Stadt_D%C3%BCsseldorf,_2016_(1).jpg | public domain (released by the author); cut at the bottom |
| Picture on a history card: `regions/de-0211-duesseldorf/content/history/pictures/buecherverbrennung.jpg` (scaled down, metadata removed) | Willy Pragher, Landesarchiv Baden-Württemberg, Staatsarchiv Freiburg, W 134 Nr. 076914a, 1965, https://commons.wikimedia.org/wiki/File:D%C3%BCsseldorf-_Rheinhalle_(Tonhalle)_-_LABW_-_Staatsarchiv_Freiburg_W_134_Nr._076914a.jpg | CC BY 4.0 |
| Picture on a history card: `regions/de-0211-duesseldorf/content/history/pictures/aktion-rheinland.jpg` (scaled down, metadata removed) | Kürschner, 2019, https://commons.wikimedia.org/wiki/File:Mahnmal_Aktion_Rheinland,_Anton-Betz-Stra%C3%9Fe,_D%C3%BCsseldorf_(03).jpg | public domain (released by the author) |
| Picture on a history card: `regions/de-0211-duesseldorf/content/history/pictures/staendehaus.jpg` (scaled down, metadata removed) | Julius Söhn, 1913, https://commons.wikimedia.org/wiki/File:R%C3%BCckfront_des_nach_dem_Entwurf_des_Architekten_Hermann_vom_Endt_umgebauten_Provinzial-St%C3%A4ndehauses,_Foto_Julius_S%C3%B6hn_in_1913.jpg | public domain |
| Picture on a history card: `regions/de-0211-duesseldorf/content/history/pictures/landtag.jpg` (scaled down, metadata removed) | Andreas Lischka, 2009, https://commons.wikimedia.org/wiki/File:Landtag_D%C3%BCsseldorf_(3573774726).jpg | CC BY 2.0 |
| Picture on a history card: `regions/de-0211-duesseldorf/content/history/pictures/schloss-benrath.jpg` (scaled down, metadata removed) | Robert von Oliva (naruciakk), 2022, https://commons.wikimedia.org/wiki/File:Benrath_Palace_in_D%C3%BCsseldorf-Benrath.jpg | CC0 |
| Positions of the history boards: set by hand, clear of houses, roads and tracks | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Lane and outline of the July fair (`regions/de-0211-duesseldorf/content/funfair/fair.json`); stands, names and shapes are ours | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Place names and coordinates in `regions/de-0211-duesseldorf/docs/places.md` | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Bus lines of 2005 for the bus job (`regions/de-0211-duesseldorf/content/jobs/lines.json`), made by `tools/jobs/lines.py` | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Lane arrows before junctions (`regions/de-0211-duesseldorf/content/traffic/lane-arrows.json`), made by `tools/traffic/lane_arrows.py` from `turn:lanes`, lanes, signals, one-way streets and turn bans | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| Tram lines of the north (`regions/de-0211-duesseldorf/content/traffic/tram-lines.json`), made by `tools/traffic/rails.py`: today's lines 704 to 709, heights from the ground and the built bridges | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright; Geobasis NRW (heights) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Bus lines for the traffic of the whole city (`regions/de-0211-duesseldorf/content/traffic/city-lines.json`), made by `tools/traffic/city_lines.py` (the south: lines of 2005) and `tools/traffic/north_lines.py` (north of it: today's lines) | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Texts of the stop signs (`regions/de-0211-duesseldorf/content/traffic/stop-signs.json`), made by `tools/traffic/stop_signs.py`: names, platforms and places of the poles from the map, lines from the lists above; the look is drawn by the game's own code after photographs named in `regions/de-0211-duesseldorf/docs/stops-2005.md`, none of which is in the game | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Timetables at the stops (`regions/de-0211-duesseldorf/content/traffic/timetables.json`), made by `tools/traffic/timetables.py` from the GTFS file of 3 December 2026 (feed version 20261201): departures of four days of January 2027, shortened to hours and minutes and joined to the poles of the map; what the file marks with a negative number is a timetable of 2005 moved by an estimated driving time (facts named in `regions/de-0211-duesseldorf/docs/transit-2005.md`) | Verkehrsverbund Rhein-Ruhr AöR (VRR AöR), dataset "Soll-Fahrplandaten VRR", https://www.opendata-oepnv.de; poles and stop ids: © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | CC BY (the publisher's page names no version), changes as said; ODbL 1.0 |
| Lane arrows (in `roads/*/markings.glb` of the baked world), made by `tools/bake/lane_arrows.py` from the map's turn lanes, turn restrictions and one-way streets | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Places the special delivery keeps away from (`regions/de-0211-duesseldorf/content/jobs/avoid.json`), made by `tools/jobs/avoid.py` | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Kitchens that offer deliveries (`regions/de-0211-duesseldorf/content/jobs/places.json`), made by `tools/jobs/places.py`; the names in `invented` are made up; the kitchens marked `special` carry only that one | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| Farm fields (`regions/de-0211-duesseldorf/content/fields.json`), made by `tools/bake/fields.py`: outlines simplified, cut where the aerial photo shows strips, crops turned into what stands there in winter | Aerial photos DOP10: Geobasis NRW (Datenlizenz Deutschland – Zero – Version 2.0). Fields: Landwirtschaftskammer NRW, "Beantragte und als förderfähig festgestellte Teilschläge in NRW", https://www.wfs.nrw.de/umwelt/lwk_eufoerderung | Datenlizenz Deutschland – Namensnennung – Version 2.0 (https://www.govdata.de/dl-de/by-2-0), data changed |
| Race courses (`regions/de-0211-duesseldorf/content/races/`): `candidates.json` and `carriageway.json`, made by `tools/races/` from the baked road data; `hand.json`, set by hand on the same streets | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright; Geobasis NRW (heights) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Two baked tiles for the unit tests (`tests/fixtures/world/`), cut from the baked world by `tools/fixture/make.mjs` | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright; Geobasis NRW (terrain, buildings, trees) | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 |
| Outlines, heights and colours of walls and the houses beside them in four squares for a unit test (`tests/fixtures/free-walls/`), cut from the baked world by `tools/fixture/free-walls.mjs` | Geobasis NRW (buildings LoD2; colours measured in the aerial photos); © OpenStreetMap contributors, https://www.openstreetmap.org/copyright (fountains) | Datenlizenz Deutschland – Zero – Version 2.0; ODbL 1.0 |
| Places of the Christmas markets (`regions/de-0211-duesseldorf/content/market/places.json`): set by hand on squares, clear of houses, lamps and trees; huts, tree, wooden pyramid, big wheel, carousel, goods, signs with invented names, winter clothes and their picture are made in code (`src/world/market/`); the people are the figures credited elsewhere in this list | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| Ski tracks, ranges and stands on the boulevard and the Rhine promenade (`regions/de-0211-duesseldorf/content/ski/boulevard.json`, `rhine.json`): set by hand between the mapped streets, trees and entrances; snow, barriers, banners, flags, skiers and their picture are made in code (`src/game/events/ski/`) | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| Pitches of the long-term campers (`regions/de-0211-duesseldorf/content/camp/pitches.json`, by the region's `tools/camp/pitches.py`): laid out by rule along the mapped lanes of the two camp sites, clear of mapped and measured houses and trees; caravans, gardens and their pictures are made in code (`src/world/campers/`) | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de; ground, houses and trees: Land NRW | ODbL 1.0; dl-de/zero-2-0 |
| Far land (`regions/de-0211-duesseldorf/content/far/`, by `tools/bake/far_land.py`): woods, built-up land and water of the wider area, 50 m a point | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de | ODbL 1.0 |
| River wall, casemates, steps and promenade (`regions/de-0211-duesseldorf/content/riverside/`): lines set by hand along the mapped walls and steps and the surveyed ground; walls, furniture, ship and their pictures are made in code (`src/world/riverside/`) | © OpenStreetMap contributors, extract by Geofabrik, https://download.geofabrik.de; ground: Land NRW | ODbL 1.0; dl-de/zero-2-0 |
| The avenue with its moat (`regions/de-0211-duesseldorf/content/boulevard/`): fronts measured from the city model; shop fronts, goods, toy animals, fountain figures, and all pictures and letters are made in code (`src/world/boulevard/`). Photos looked at: `regions/de-0211-duesseldorf/docs/koenigsallee.md` | building model LoD2 and ground: Land NRW, https://www.bezreg-koeln.nrw.de/geobasis-nrw | dl-de/zero-2-0 |
| Banks, bridges, promenade and arcades of the avenue (`regions/de-0211-duesseldorf/content/{canal-street,arcade-house}/`): water's edge, bridges and trees © OpenStreetMap contributors, ODbL 1.0; walls, heights and aerial photo looked at: Geobasis NRW, dl-de/zero-2-0; everything drawn is made in code (`src/world/{canal-street,arcade-house}/`). Photos looked at: `regions/de-0211-duesseldorf/docs/koenigsallee.md` |
| The house fronts of the Kasernenstraße (`regions/de-0211-duesseldorf/content/street-fronts/`): walls and heights measured from the city model, addresses and uses from OpenStreetMap, storeys, materials and window rhythm read off free photographs on Wikimedia Commons (listed with authors and licences in `regions/de-0211-duesseldorf/docs/kasernenstrasse.md`); no photograph is contained | OpenStreetMap (ODbL 1.0); Geobasis NRW (dl-de/zero-2-0); own work |
| The harbour footbridge with its pavilion and the bridge at the harbour mouth (`regions/de-0211-duesseldorf/content/harbour-bridges/`) and four houses of the media harbour (`regions/de-0211-duesseldorf/content/harbour-houses/`): plans and heights measured from the building model and the aerial photo, grids of the fronts counted in the textured city model; shapes and colours are made in code, no pictures of the model are used, no names or signs | © OpenStreetMap contributors; Geobasis NRW; Landeshauptstadt Düsseldorf, Vermessungs- und Katasteramt, 3D-Stadtmodell, https://www.duesseldorf.de/vermessung/3d-impressum | ODbL 1.0; Datenlizenz Deutschland – Zero – Version 2.0 (https://www.govdata.de/dl-de/zero-2-0) |
| The shops of the Immermannstraße (`regions/de-0211-duesseldorf/content/shop-rows/`): which kind of shop stands where from OpenStreetMap, walls and heights from the city model; names invented, fronts, goods and lettering made in code (`src/world/shop-rows/`), looks after free photographs on Wikimedia Commons (listed with authors and licences in `regions/de-0211-duesseldorf/docs/immermannstrasse.md`); no photograph is contained | OpenStreetMap (ODbL 1.0); Geobasis NRW (dl-de/zero-2-0); own work |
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

## Figures the driving is measured against (`tests/unit/driving/targets.ts`, not shipped)

Single published figures were read, no texts and no pictures taken: ADAC, way to stop by kind of vehicle, https://www.adac.de/rund-ums-fahrzeug/autokatalog/autotest/bremswege-vergleich/; Auto Bild, brake test of 15 cars, https://www.autobild.de/artikel/15-autos-im-bremsentest-56709.html; Wheels, ring of 60 m, https://www.pressreader.com/australia/wheels-australia/20210913/282497186768522; friction of tyres, https://hpwizard.com/tire-friction-coefficient.html; roll of saloons (after Milliken), https://showcase.uhi.ac.uk; times and top speeds of compact cars of 2004, https://www.anwb.nl/auto and https://www.adac.de/rund-ums-fahrzeug/autokatalog.

## Textures

| What | Source | Licence |
|---|---|---|
| Ground and street materials near the camera (`public/textures/ground/`: asphalt, paving, gravel, lawn, meadow, forest floor, soil, ballast, patched and new asphalt, setts, herringbone and block paving), resized and packed by `tools/assets/ground_textures.py` | Poly Haven, https://polyhaven.com — Worn Asphalt, Square Concrete Pavers, Gravel Floor 02, Sparse Grass, Leafy Grass, Forest Leaves 02, Park Sand, Gravel Stones, Road Damaged Clean, Clean Asphalt, Cobblestone Floor 08, Herringbone Pavement, Interlocking Concrete Pavers; authors and pages in `public/textures/ground/SOURCES.txt` | CC0 1.0 |
| Road markings (`public/textures/streets/marks.webp`), drawn by `tools/assets/street_marks.py` | generated for this game | own work |
| Dirt on buses and trams (`public/textures/vehicles/grime.png`), four overlay pictures packed into one mask by `tools/assets/vehicles/grime_mask.py` | generated with Gemini 2.5 Flash Image by the contributor (GitHub: Rheingebaut), 2026-12-26, used with the project owner's agreement of 2026-12-27 | generated, no third-party picture used |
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
| Model trees (`public/vegetation/trees/`): trunks, boughs and branches grown by our own Blender script `tools/assets/trees/grow.py`; where trunk and boughs run (`tools/assets/trees/skeletons.json`) was measured by `trace.py` from pictures of bare trees GENERATED with Gemini 2.5 Flash Image on 2026-12-27, which are not in this repository; bark reckoned by `bark.py`, that of the plane over a GENERATED picture (`tools/assets/trees/plane_flakes.webp`); the pictures of leaves and twigs (`textures/`) are cut from pictures GENERATED with Gemini 2.5 Flash Image on 2026-12-26, by `tools/assets/trees/pictures.py` | generated for this game | geometry: own work; pictures: AI-generated |
| — leaves, flowers, seed heads and barks in them (LeafSet001, 003, 004, 005, 010, 011, 012, 014, 016, 018, 022, 024, 029, Foliage002, FlowerSet001, Bark001, 002, 009, 011, 014) | ambientCG, https://ambientcg.com, https://docs.ambientcg.com/license/ | CC0-1.0 |
| — barks (bark_willow_02, pine_bark, sakura_bark) | Poly Haven, https://polyhaven.com/license | CC0-1.0 |
| Figures of people and most of their movements (`public/models/people/*.glb`), converted to glTF with reduced textures and a second detail level | Microsoft Rocketbox Avatar Library, Copyright (c) 2020 Microsoft, https://github.com/microsoft/Microsoft-Rocketbox (commit 0943055) | MIT — the notice ships as `public/models/people/LICENSE-Microsoft-Rocketbox.txt` |
| Movements jump, pickup, use, throw (in `clips_m.glb`, `clips_f.glb`), carried over to the Rocketbox skeleton | Mesh2Motion, https://github.com/Mesh2Motion/mesh2motion-app (commit 342da14) | CC0 1.0 |
| Teenagers (`teen_*.glb`): heads and bodies of several library figures combined, faces and proportions made younger, clothes repainted; hats, glasses, bags and prints made by this project. The faces are library figures and invented mixtures, not portraits | Microsoft Rocketbox, as above; changes: own work | MIT, same notice |
| The player's non-binary figure (`player_alex.near.glb`, `player_alex.far.glb`): the head of the library's Sports_Female_02 with the long hair left out, on the body made for `teen_mo`, clothes and hands in other colours (`tools/assets/people/compose.py`); and the pictures of the three figures on the choice screen (`public/models/people/portraits/*.webp`), drawn from the figures by `tools/assets/people/portraits.mjs` | Microsoft Rocketbox, as above; changes: own work | MIT, same notice |
| Other faces for four figures (`public/models/people/faces/*.webp`, switch `photoFaces`): front views of invented people, no portraits, generated with Gemini 2.5 Flash Image by the contributor (GitHub: Rheingebaut), 2026-12-26, used with the project owner's agreement of 2026-12-27, laid into the figures' own head pictures by `tools/assets/people/photo_faces.py`; the points of the face are found with MediaPipe (Apache-2.0, only in the tool) | generated for this game; head pictures: Microsoft Rocketbox, as above | own work on a MIT base, same notice |
| Movements crouch_idle (Rocketbox) and throw_snowball, crouch_walk, stagger_fall, get_up, sit_ground, the kneeling legs of aim_rifle_kneel and the folded arms of lean_wall (Mesh2Motion) in `clips_extra.glb`; aim_rifle, aim_rifle_kneel, hang_on, shove and lean_wall posed by this project on a Rocketbox idle | Microsoft Rocketbox and Mesh2Motion, as above | MIT / CC0 1.0 — both licence files ship in `public/models/people/` |

| The player's car (`public/models/vehicles/car_player.near.glb`) — modified: maker badges and plates removed; new wheels, plates, interior parts, dirt, lamps split; resized; reduced levels | "Audi A4 B5.5 Avant" (https://sketchfab.com/3d-models/2f6aea1435bd4ad093146c019c8e0fb6) by Tomaso | CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/) — attribution lines for all vehicles ship as `public/models/vehicles/CREDITS.txt` and must be shown on the game's credits page when it is published |
| The estate every game starts in, new body (`public/models/vehicles/own/car_player.glb`, switch `ownBodies`): a design of this project, no real car, made by the scripts in `tools/assets/vehicles/cars/`; the picture on its plates is the one made for the car's older file | made by script for this game, no outside material; proportions after photographs | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Street furniture (`public/models/street/`: lamps, signals, signs, bins, benches, shelters, fences, bicycles, covers and cracks), made by `tools/assets/street` and packed by its `publish.mjs` | generated for this game; notes in `public/models/street/CREDITS.txt` | own work |
| — planks, concrete, brick and plaster in its pictures (Weathered Planks, Concrete Wall 001, Red Brick, White Plaster 02) | Poly Haven, https://polyhaven.com — Dimitrios Savva, Dario Barresi, Rico Cilliers, Rob Tuytel | CC0 1.0 |
| — lettering on street-name signs: Barlow Semi Condensed SemiBold (`barlow-semi-condensed-600.woff2`) | Copyright 2017 The Barlow Project Authors | SIL Open Font License 1.1, ships as `public/models/street/OFL-Barlow.txt` |
| Railing at the moat and the Itter, two street lamps, wheelie and litter bins, letter boxes, bell plates, plant tubs, traffic lights, hedges, garden shrubs and two small trees (`public/models/finer/`), modelled with Blender by the scripts in `tools/assets/finer/`; vertex colours, hedges and trees wear the leaf pictures of `public/vegetation/`, the shrubs a sheet of leaves modelled and pictured by `shrubs.py` | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Benrath station: platform canopies with columns, glass screens and lamps (`public/models/station-benrath/canopy.glb`), modelled with Blender by `tools/assets/station-benrath/canopy.py`; vertex colours, boards painted in code | made by script for this game, no outside material; proportions after photographs, outlines from Geobasis NRW (dl-de/zero-2-0) | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Benrath station: railings round the stairs, round clocks, lamp masts (`public/models/station-benrath/openings.glb`), modelled with Blender by `tools/assets/station-benrath/openings.py` | made by script for this game, no outside material; proportions after photographs | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Benrath station: housings of the platform lifts (`public/models/station-benrath/lifts.glb`), modelled with Blender by `tools/assets/station-benrath/lifts.py`; concrete painted in code | made by script for this game, no outside material; shape after a photograph | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Benrath station: green entrance with stairs, roof and rails, tunnel, ramp (`public/models/station-benrath/entrance.glb`), modelled with Blender by `tools/assets/station-benrath/entrance.py` and `rooms.py`; concrete painted in code | made by script for this game, no outside material; shape after photographs and a local's description, outlines from Geobasis NRW (dl-de/zero-2-0) and OpenStreetMap contributors (ODbL) | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Benrath station: station building with open hall, restaurant and passage (`public/models/station-benrath/building.glb`), modelled with Blender by `tools/assets/station-benrath/building.py` and `shell.py`; invented shop, blank boards; brickwork painted in code | made by script for this game, no outside material; outline Geobasis NRW (dl-de/zero-2-0), shape after photographs | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Ticket machines and stamping posts for stations (part of `building.glb` and `entrance.glb` in `public/models/station-benrath/`), modelled with Blender by `tools/assets/station-benrath/machines.py`; boards and screens are blank fields painted in code | made by script for this game, no outside material; form and colours after the machines usual at German stations, no logo, no lettering | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Seats for stations: slatted hardwood on cast legs, rows of perforated steel (`public/models/station-benrath/seats.glb`), modelled with Blender by `tools/assets/station-benrath/seats.py`; wood grain and holes painted in code | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Benrath station: kiosk in the hall (`public/models/station-benrath/kiosk.glb`), modelled with Blender by `tools/assets/station-benrath/kiosk.py`; invented, blank boards | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Carport `timber`: flat felt roof on timber posts with braces (`src/world/carports/`, parts and pictures in `public/models/carports/`) | made by code for this game (`tools/assets/carports/build.py`); its form follows a generated picture that is not part of the game | own work |
| Carport `gable`: dark timber under a tiled saddle roof, with a shed (`src/world/carports/`, parts and pictures in `public/models/carports/`) | made by code for this game (`tools/assets/carports/build.py`); its form follows a generated picture that is not part of the game | own work |
| Carport `steel`: flat roof on steel tubes with frosted panes (`src/world/carports/`, parts and pictures in `public/models/carports/`) | made by code for this game (`tools/assets/carports/build.py`); its form follows a generated picture that is not part of the game | own work |
| Carport `arch`: corrugated plastic over galvanised bows (`src/world/carports/`, parts and pictures in `public/models/carports/`) | made by code for this game (`tools/assets/carports/build.py`); its form follows a generated picture that is not part of the game | own work |
| Carport `concrete`: ribbed precast concrete of the 1970s (`src/world/carports/`, parts and pictures in `public/models/carports/`) | made by code for this game (`tools/assets/carports/build.py`); its form follows a generated picture that is not part of the game | own work |
| Carport `green`: timber under a roof of stonecrop (`src/world/carports/`, parts and pictures in `public/models/carports/`) | made by code for this game (`tools/assets/carports/build.py`); its form follows a generated picture that is not part of the game | own work |
| House bins (`public/models/props/bins.glb`), modelled with Blender by `tools/assets/props/bins.py`; vertex colours, no lettering, no maker's marks | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Traffic lights and stop posts (`public/models/props/signals.glb`, `stops.glb`), modelled with Blender by `tools/assets/props/signals.py` and `stops.py` after published descriptions and photos looked at for their form; vertex colours, no maker's marks | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Timetable cases on the posts of the stops (`public/models/props/stop-case.glb`), modelled with Blender by `tools/assets/props/stop_case.py` after freely licensed photos looked at for their form; vertex colours, no lettering, no maker's marks | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Shelters and litter bin (`public/models/props/shelters.glb`), modelled with Blender by `tools/assets/props/shelters.py` after a description in words; no lettering, no maker's marks | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Backs, clamps, posts and feet of the signs (`public/models/props/signs.glb`), modelled with Blender by `tools/assets/props/signs.py`; no lettering, no maker's marks | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Boards of the stops (`public/models/signs/south/flags.webp`, `flags.json`), made by `tools/signs/flags.py`: names and lines of the stops; no operator's logo | © OpenStreetMap contributors, https://www.openstreetmap.org/copyright | ODbL 1.0 |
| — lettering on them: D-DIN Bold, D-DIN Condensed Bold (used to make the picture) | Copyright 2017 Datto Inc. | SIL Open Font License 1.1, text in `tools/signs/fonts/OFL-D-DIN.txt` |
| Railings beside water, streets and paths and on stairs (`public/models/finer/railings.glb`), modelled with Blender by `tools/assets/finer/railings.py`; vertex colours only | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Where the railings run (`regions/de-0211-duesseldorf/content/railings.json`), made by `tools/bake/railings.py` from the baked world | © OpenStreetMap contributors; Geobasis NRW | ODbL 1.0; dl-de/zero-2-0 |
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
| Trams (`public/models/vehicles/trams.glb`: a silver low-floor car, a later low-floor car, an old high-floor car, their bellows), drawn by script in Blender with `tools/assets/vehicles/trams/build.py`; no logo, no lettering, blank boards | generated for this game, no outside material | own work |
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
| Light rail below the town (`regions/de-0211-duesseldorf/content/underground/`, by `tools/traffic/underground.py`): mapped tracks, platforms, stairs (also those of stops the game has no line for), lifts and lines, heights worked out from the ground and the levels in the map; shapes and pictures are drawn in code (`src/world/underground/`) | © OpenStreetMap contributors (https://www.openstreetmap.org/copyright); heights from Geobasis NRW | ODbL 1.0; Datenlizenz Deutschland Zero 2.0 |
| Bertha-von-Suttner-Platz (`regions/de-0211-duesseldorf/content/suttner-platz/`, map part by `tools/traffic/suttner_platz.py`): mapped basins and plinths, outlines and heights of the houses; shapes, pictures and the figures of steel are drawn in code (`src/world/suttner-platz/`) | © OpenStreetMap contributors; houses: Geobasis NRW (LoD2) | ODbL 1.0; dl-de/zero-2-0; drawings: own work |
| Main station (`regions/de-0211-duesseldorf/content/main-station/`, roofs by `tools/traffic/main_station.py`; shops and timetable are invented): mapped roofs, pillars and lifts; shapes and pictures are drawn in code (`src/world/main-station/`) | © OpenStreetMap contributors; outline of the hall: Geobasis NRW (LoD2) | ODbL 1.0; dl-de/zero-2-0; drawings: own work |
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

Japanese signs on shops: Noto Serif JP Black (`public/fonts/shop-signs-jp.woff2`), changed: cut down to the signs used.
Copyright 2017-2024 Adobe, with Reserved Font Name 'Source', https://github.com/notofonts/noto-cjk — SIL Open Font License 1.1,
ships as `public/fonts/OFL-NotoSerifJP.txt`.

## Landmark models (`<world>/landmarks/`)

| What | Source | Licence |
|---|---|---|
| Schloss Benrath (main house, wings, gatehouse, steps, sculpture, railings) | Own work, generated by `tools/bake/landmarks/` — no third-party geometry. Plans and heights: Geobasis NRW (3D building model LoD2, terrain, aerial photo) | own work; data dl-de/zero-2-0 |
| Stone edges of the pond and the lawns at Schloss Benrath (`public/models/landmarks/schloss-edges.glb`) | Own work, generated by `tools/bake/landmarks/palace_edges.py` — no third-party geometry. Outlines: © OpenStreetMap contributors; heights: Geobasis NRW (terrain) | own work; data ODbL 1.0 and dl-de/zero-2-0 |
| Stones of the outside stairs at Schloss Benrath (`public/models/landmarks/schloss-steps.glb`) | Own work, generated by `tools/bake/landmarks/palace_steps.py` — no third-party geometry | own work |
| Playground in the park of Schloss Benrath (`public/models/landmarks/schloss-playground.glb`) | Own work, generated by `tools/bake/landmarks/palace_playground.py` — no third-party geometry. Outlines of the sands: © OpenStreetMap contributors; heights: Geobasis NRW (terrain) | own work; data ODbL 1.0 and dl-de/zero-2-0 |
| Things before the museum shop at Schloss Benrath (`public/models/landmarks/schloss-shop.glb`) | Own work, generated by `tools/bake/landmarks/palace_shop.py`; books, cards and board are invented, without names or pictures — no third-party geometry | own work |
| Monument to Jan Wellem on the Marktplatz (`public/models/landmarks/jan-wellem.glb`, `jan-wellem-near.glb`) | Own work, generated by `tools/bake/landmarks/jan_wellem.py` and `jan_wellem_form.py` — no third-party geometry, no texture. The original (Gabriel Grupello, 1711) is in the public domain. Proportions and details were read off free photographs on Wikimedia Commons (by Frank Vincentz, Nakonana, Janericloebe, Kürschner, Johann H. Addicks, acediscovery, Robot8A); no photograph is contained | own work |
| Castle tower at the Burgplatz (`public/models/landmarks/schlossturm-near.glb`, `schlossturm-far.glb`) | Own work, generated by `tools/bake/landmarks/schlossturm.py` — no third-party geometry. Plan and heights: Geobasis NRW (building model, terrain, aerial picture). Proportions and colours looked at in open photos of Wikimedia Commons, category "Schlossturm (Düsseldorf)"; none is part of the model | own work; data dl-de/zero-2-0 |
| Detached house with a slate gable at (901, 634) (`public/models/house-models/`) and its slate picture (`public/textures/house-models/scales/`) | Own work, generated by `tools/assets/house-models/slate_gable.py` — no third-party geometry or picture. Plan and place: Geobasis NRW (LoD2, land register, terrain); heights and looks after own photographs, none of which is contained; back and far ends assumed | own work; data dl-de/zero-2-0 |
| Old town hall on the Marktplatz (`public/models/landmarks/town-hall.glb`, `town-hall-near.glb`) | Own work, generated by `tools/bake/landmarks/town_hall.py` — no third-party geometry, no texture; plan and heights from Geobasis NRW (as `rathaus.py`), proportions after free photographs from Wikimedia Commons, none of which is part of the game | own work |
| Lanterns round the monument on the Marktplatz (`public/models/landmarks/marktplatz-lamps.glb`, `marktplatz-lamps-near.glb`) | Own work, generated by `tools/bake/landmarks/marktplatz_lamps.py` — no third-party geometry, no texture; places as in `marktplatz.py` (© OpenStreetMap contributors), proportions after free photographs from Wikimedia Commons, none of which is part of the game | own work; places ODbL 1.0 |
| Lions at Schloss Benrath (`public/models/props/lion.glb`, pictures `public/models/props/stone/`), modelled by script in Blender (`tools/assets/props/lion.py`), the stone drawn by numbers (`stone_pictures.py`), after works of the 18th century; free photographs from Wikimedia Commons were looked at for pose, size and weathering, none is part of the game | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Garden figures at Schloss Benrath and their plinth (`public/models/props/figure-pan.glb`, `garland-plinth.glb`), modelled by script in Blender (`tools/assets/props/figures.py`), after works of the 18th century; free photographs from Wikimedia Commons were looked at for pose, size and weathering, none is part of the game | made by script for this game, no outside material | own work, CC BY 4.0 (`LICENSE-CONTENT`) |
| Orangerie of Schloss Benrath | Own work, generated by `tools/bake/landmarks/orangerie.py` — no third-party geometry. Plan and heights: Geobasis NRW (LoD2, terrain, aerial photo). Window layout observed in the City of Düsseldorf's textured 3D city model (looked at only) | own work; data dl-de/zero-2-0 |
| School site (buildings, yard, steps, outside cellar stairs) | Own work, generated by `tools/bake/landmarks/annette.py` — no third-party geometry. Plans and heights: Geobasis NRW (LoD2, terrain, aerial photo). Window layout observed in the City of Düsseldorf's textured 3D city model (looked at only). Steps, furniture, bicycle stands, walls: © OpenStreetMap contributors | own work; data dl-de/zero-2-0 and ODbL 1.0 |
| St. Cäcilia in Benrath, outside and inside, with the market square | Own work, generated by `tools/bake/landmarks/caecilia.py`, `caecilia_inside.py` and `gothic.py` — no third-party geometry; the coloured glass is an invented pattern. Plans and heights: Geobasis NRW (LoD2, terrain, aerial photo). Windows and roof corners: City of Düsseldorf's textured 3D city model (looked at and measured only). Lamps, steps, fountain, furniture: © OpenStreetMap contributors | own work; data dl-de/zero-2-0 and ODbL 1.0 |
| St. Antonius in Hassels with its forecourt | Own work, generated by `tools/bake/landmarks/antonius.py` — no third-party geometry. Plan and heights: Geobasis NRW (LoD2, terrain, surface heights, aerial photo). Corner points and windows: City of Düsseldorf's textured 3D city model (looked at and measured only) | own work; data dl-de/zero-2-0 |
| Rheinkniebrücke, Oberkasseler Brücke, Theodor-Heuss-Brücke, Fleher Brücke, Südbrücke and Hammer Eisenbahnbrücke (pylons, cables, arch, truss, girders, piers) | Own work, generated by `tools/bake/landmarks/rheinkniebruecke.py`, `oberkasseler.py`, `theodor_heuss.py`, `fleher.py`, `suedbruecke.py` and `hammer.py` — no third-party geometry. Positions and heights: Geobasis NRW (surface heights nDOM50, terrain). Course of the decks: © OpenStreetMap contributors | own work; data dl-de/zero-2-0 and ODbL 1.0 |
| Rheinturm: places of the lamps and width (`src/world/light-clock.ts`, `content/landmarks/finish.json` of the region) | Own measurements; nothing copied, no photo is in the repository. Looked at: Wikimedia Commons, "Düsseldorf Rheinturm - Lichtzeitpegel.jpg" (2011) and "Düsseldorf, Rheinturm -- 2015 -- 8212.jpg" (Dietmar Rabich). Published measures: German Wikipedia, "Rheinturm" and "Lichtzeitpegel". Aerial photo: Geobasis NRW | photos CC BY-SA 3.0 and CC BY-SA 4.0, looked at only; aerial photo dl-de/zero-2-0 |
| Girardetbrücke on the Königsallee; quay wall, railing and floating jetties at the Zollhof | Own work, generated by `tools/bake/landmarks/girardet.py` and `zollhof_quay.py` — no third-party geometry. Lines: © OpenStreetMap contributors. Heights: Geobasis NRW (terrain) | own work; data dl-de/zero-2-0 and ODbL 1.0 |
| Railway station Benrath (station building, canopy, name signs drawn in the script, no company logos) | Own work, generated by `tools/bake/landmarks/bahnhof.py` — no third-party geometry, no font. Plans and heights: Geobasis NRW (LoD2, terrain) | own work; data dl-de/zero-2-0 |
| Old town hall with the rider Jan Wellem, and the market square in front of it (wing, archway, Grupello house, lamps, paving) | Own work, generated by `tools/bake/landmarks/rathaus.py` and `marktplatz.py` — no third-party geometry; backs of the houses are assumed. Plans and heights: Geobasis NRW (LoD2, terrain); places of the lamps: © OpenStreetMap contributors | own work; data dl-de/zero-2-0 and ODbL 1.0 |
| K20 on the Grabbeplatz and the opera house on the Heinrich-Heine-Allee | Own work, generated by `tools/bake/landmarks/k20.py` and `opernhaus.py` — no third-party geometry, no posters, no lettering of the houses; the rear of the opera house is assumed. Plans and heights: Geobasis NRW (LoD2, terrain, aerial photo). Open pictures from Wikimedia Commons were looked at only | own work; data dl-de/zero-2-0 |
| Former Reichsbank, Kunsthalle, Carsch-Haus, music pavilion, steel columns and nos. 7, 12 and 14 on the Heinrich-Heine-Allee | Own work, generated by `tools/bake/landmarks/{reichsbank,kunsthalle,carsch_haus,musikpavillon,allee_saeulen,allee12}.py` — no third-party geometry, no posters, no sculptures, no lettering of shops; carvings and the bronze net of the Kunsthalle are own simple shapes. Plans and heights: Geobasis NRW (LoD2, terrain, aerial photo). Open pictures from Wikimedia Commons (Jula2812, Frank Vincentz, Fred Romero, Johann H. Addicks, Robot8A, Alexey M. and one in the public domain; CC BY 2.0, BY-SA 3.0 and BY-SA 4.0) were looked at only | own work; data dl-de/zero-2-0 |
| Schloss Jägerhof, the two guard houses of the Ratinger Tor, Kaiser-Wilhelm-Denkmal | Own work, generated by `tools/bake/landmarks/jaegerhof.py`, `ratinger_tor.py` and `kaiser_wilhelm.py` — no third-party geometry; sides and back of the palace and its coat of arms are assumed. Plans and heights: Geobasis NRW (LoD2, terrain); what the monument is: © OpenStreetMap contributors | own work; data dl-de/zero-2-0 and ODbL 1.0 |

Looked at for the house fronts of the old town, Schloss Jägerhof and the Ratinger Tor, not shipped; all on Wikimedia Commons:
"Düsseldorf-Altstadt Bolkerstraße" (Marek Gehrmann, CC BY-SA 3.0), "Düsseldorf - Bolkerstraße 01 ies" (Frank Vincentz, CC BY-SA 3.0),
"Düsseldorf, Ratinger Straße 23 (2017)" (Kürschner, public domain), "Schloss Jaegerhof in Duesseldorf-Pempelfort, von Westen" and
"Ratinger Tor in Duesseldorf-Stadtmitte, von Suedwesten" (Jörg Wiegels, CC BY-SA 3.0), "Schloss Jägerhof, Goethe Museum"
(LotharHakelberg, CC BY-SA 4.0), "Ddf 11-2011 Ratinger Tor" (A.Savin, CC BY-SA 3.0), "Ratinger Tor von oben" (Jula2812, CC BY-SA 4.0);
for the Kaiser-Wilhelm-Denkmal "Düsseldorf (DerHexer) 2010-08-13 003" and "005" (DerHexer, CC BY-SA 3.0).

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

## Birds in the bushes (`src/world/startled`)

The birds are own shapes made in code. Their wings are `pigeons_take_off` of the pack above, its source and licence stand in `licences.json`.

## Trains (`src/traffic/rails/sound/`)

Motors, inverters, gears, wheels, brakes, fans, compressor, horn, door warning, chime, the crackle at the wire and the echo of tubes and halls are own
synthesis in code, no recordings. Doors, door beeps and the tram's bell come from the pack above.

## Horns (`src/vehicles/horns.ts`)

The horns of cars, vans, lorries, buses, motorbikes and motorboats are own synthesis in code, no recordings. Only the
moped's buzzer and the bicycle bell still come from the pack above.

## Helicopter and plane (`src/vehicles/air`)

Both machines are own designs made in code, without marks of any maker. The propeller engine is own synthesis in code
(`src/vehicles/air/sound.ts`), and so is the slap of the rotor blades; the rotor itself is `helicopter_loop` of the pack above, its source and licence stand in `licences.json`.

## The church fire (`src/game/events/fire`, `src/vehicles/models/fire-engine.ts`)

The church, its fire, smoke and water, and both fire engines are own designs made in code, without crests or marks of any maker.

## Japan day (`src/game/events/japan-day`)

Drums, rim clicks, shouts, cheering and the blows of the firework are own synthesis in code, no recordings. The three drum pieces are
composed for the game. Stage, stalls, lanterns, clothes and firework are own work made in code; the figures are those of the people pack.
Sources of the facts: `regions/de-0211-duesseldorf/docs/japan-day.md`.

## Word mark and favicon (`public/brand`)

The word mark "RheineWelt" and the favicon are own drawings of the project, made in code, under the project's licence.

## Sponsor mark on the website (`docs/website-concept/img/sponsor-rizm.svg`)

The word mark of RIZM, handed over by the company for its sponsor band on the website. It stays the company's own mark and is not under the project's licence: do not reuse it elsewhere. It appears on the website only, not in the game.

## Carnival (`src/game/events/carnival`, `src/game/events/shared`)

Stage, mustard pot, grandstands, wagons, tractors, costumes, hats and confetti are own designs made in code, without marks
of any maker or society. The people are figures of the pack named under "Models, sounds, fonts", dressed in code.

The crowds of the town's feasts (`src/game/events/shared/`): bodies from the people pack named above; costumes, hats, wigs, confetti and all movements are own designs made in code, under the project's licence.

## Rock concert in the arena (`src/game/events/concert`, `regions/de-0211-duesseldorf/content/concert`)

Hall, stage, instruments, crowd, flags, lettering and light are own work, made in code; the band and the guests close to the
camera are figures of the people pack listed above and no likenesses of real persons. The letters on the cloths are set in the
typeface of the interface. No emblem or word mark of a band, no music, lyrics, cover art or film.

## Event crowd (`src/game/events/shared`) and winter clothes (`src/game/events/ski/crowd.ts`)

Costumes, hats, winter clothes and confetti are own designs made in code. The people are figures of the pack named under "Models, sounds, fonts", dressed in code.
The ski racers (`src/game/events/ski/body.ts`) are figures of the same pack; suits, bibs, caps, glasses, skis, poles and rifles are own designs made in code.

## St Martin's procession (`src/game/events/feasts`, `regions/de-0211-duesseldorf/content/feasts`)

Horse, riders' clothes, lanterns, fire, stone and table are own work, made in code; the people are figures of the people pack listed
above. The band's music and the hooves are own synthesis in code, no recordings. It plays three traditional tunes, without words:
"Ich geh mit meiner Laterne" (known since 1818), "Laterne, Laterne, Sonne, Mond und Sterne" (traditional, listed as public domain at
https://www.cpdl.org) and "Sankt Martin ritt durch Schnee und Wind" (author unknown, Rhineland, around 1900). Where the notes were read:
`regions/de-0211-duesseldorf/docs/benrath-feasts.md`.

## Marksmen's fair in Benrath (`src/game/events/feasts/fair.ts`, `regions/de-0211-duesseldorf/content/feasts`)

Bird, pole, rifle, stalls, carousel, coach, uniforms and flags are own work, made in code, without emblems. Both marches of the band are own
compositions for this game, played by own synthesis in code.
## Layers of house fronts (`public/textures/fronts`, `src/world/fronts`)
Walls, socles, windows, doors, bands, shutters and dirt (`public/textures/fronts/`): generated with Gemini 2.5 Flash Image by the contributor (GitHub: Rheingebaut), 2026-12-26,
used with the project owner's agreement of 2026-12-27; cut out, evened out and stacked by `tools/assets/front_layers.py`; no real house, no brand, no text.
The plain painted band (`c_plain`) is drawn by that script.

## Taken over from ruhrside.com (`src/vendor/ruhrside`)

Code and models of the browser game ruhrside.com (https://ruhrside.com), taken over with the author's permission given to the project owner; list and changes in `src/vendor/ruhrside/README.md`.

- Water: how the amphibious car swims, its spray, splash and wake (`src/vendor/ruhrside/water`).
- Body of the amphibious car (`public/vendor/ruhrside/amphibie`).
- Bodies and wheels of cars (`public/vendor/ruhrside/cars`), without badges, lettering and number plates.
- Parachute: free fall, canopy, lines and the pose of the jumper (`src/vendor/ruhrside/parachute`).
- Birds: shape, plumage and how a flock scatters, lands and leaves (`src/vendor/ruhrside/birds`).
- Sky: heaped clouds and the colours of dusk and dawn (`src/vendor/ruhrside/sky`, `public/vendor/ruhrside/sky`). The vendor's list of licences does not name the origin of the cloud shapes in `cumulus.bin`; to be asked.
- Rain: drops and running water on vehicles and windscreens (`src/vendor/ruhrside/rain`).
- Far land: shader code for fields, woods and towns (`src/vendor/ruhrside/land`).
- Upload queue: what a mesh weighs on its way to the graphics card and how much goes in one picture (`src/vendor/ruhrside/uploads`).
- Animals: bodies, coats, steps and behaviour of farm animals, deer, rabbits, horses, dogs and water birds (`src/vendor/ruhrside/animals`, `public/vendor/ruhrside/animals`); the author's own work, used with his permission given to the project owner, 27 December 2026.
- Mirrors of the cars: optics and glass (`src/vendor/ruhrside/mirrors`).
- The jet: its airframe, built by the site's own code and written into one file (`public/vendor/ruhrside/jet`), without its printed warnings and lettering, painted in colours of this game; lamps and how its surfaces and gear move (`src/vendor/ruhrside/jet`); used with the author's permission given to the project owner, 28 December 2026. Neither sound nor font nor picture comes with it.
- Loading ahead of a fast car: order along the course, share of a picture, slowing before missing ground (`src/vendor/ruhrside/loading`).
