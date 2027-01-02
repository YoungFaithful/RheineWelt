# Landmarks of the city: order of work

Order = how much a driver sees of it: height and free banks of the Rhine first, then what closes a street or stands on a large square.
Positions: x, z in the game (from `game-data/city/LANDMARKS.md`, measured again when a model is built). "Ground" says whether the square
exists in the published city world (`city-2f`: rings 1 and 2) or comes with ring 3 (baked on 24 Dec, not joined yet).
Photos lie in `game-data/reference-photos/landmarks/<name>/` (reference only, never shipped), models in `game-data/landmarks/<name>/`.

| # | Landmark | Tile | x, z | Ground | State |
|---|---|---|---|---|---|
| 1 | Rheinturm | -15_-15 | -7318, -7444 | there | in the world (3c) |
| 2 | Rheinkniebrücke: pylons, cables, girder, columns, pier | -15_-16 | -7253, -7909 | there | near + far done, ground under it mended, addition on 3u |
| 3 | Oberkasseler Brücke: pylon, cables, girder, columns, pier | -14_-18 | -6886, -8950 | there | near + far done, ground under it mended, addition on 3u |
| 4 | Stadttor | -15_-15 | -7354, -7172 | there | in the world (3c), foot open for the road tunnels |
| 5 | Neuer Zollhof, three houses | -16_-15 | -7596, -7262 | there | done, addition on 3c; quay wall, railing and jetties (`zollhof_quay`), addition on 3u |
| 6 | Fleher Brücke: pylon, cables, river girder, pier | -14_-8 | -6520, -3631 | there | near + far done, addition on 3t |
| 7 | Südbrücke: haunched girder, four stone piers | -20_-11 | -9533, -5372 | there | near + far done, addition on 3t; the masts of the tram wires are open |
| 8 | Landtag | -15_-15 | -7163, -7473 | there | done with its four passages, addition on 3c |
| 9 | Mannesmann-Hochhaus and Behrensbau | -14_-16 | -6848, -7717 | there | tower done, addition on 3c; Behrensbau still the plain house |
| 10 | Schlossturm | -14_-17 | -6628, -8473 | there | done, addition on 3c |
| 11 | St. Lambertus | -14_-18 | -6590, -8567 | there | done, addition on 3c |
| 12 | Tonhalle | -14_-18 | -6509, -9000 | there | near + far done with the golden Pallas Athene, addition on 3g |
| 13 | Dreischeibenhaus | -12_-18 | -5842, -8513 | there | near + far done, addition on 3f |
| 14 | Tausendfüßler: piers and railings | -12_-18 | near -5900, -8450 | ring 3 | not built: the road data of 2005 in our world has no flyover here |
| 15 | Wilhelm-Marx-Haus | -13_-17 | -6237, -8185 | there | near + far done, clock to the north, addition on 3l |
| 16 | Hauptbahnhof with clock tower | -11_-16 | -5168, -7656 | there | near + far done, addition on 3g; its clocks stand still |
| 17 | Johanneskirche | -12_-17 | -5851, -8128 | there | near + far done, addition on 3l |
| 18 | Schauspielhaus | -12_-18 | -5759, -8535 | there | near + far done, the passage under the house is open, addition on 3f |
| 19 | Hammer Eisenbahnbrücke: arch, truss, girder, piers | -19_-13 | -9472, -6474 | there | near + far done, track lowered off the truss, addition on 3t; the old bridge towers are open |
| 20 | Theodor-Heuss-Brücke: four pylons, cables, girders, piers | -15_-22 | -7395, -10669 | there | near + far done, addition on 3t |
| 21 | Arena (new in 2005) with its hotel | -19_-25 | -9159, -12361 | ring 3 | near + far done (roof closed, plain word ARENA), stands in its own seven squares of the city world |
| 22 | Königsallee: canal, bridges, Triton | -13_-16 | -6102, -7938 | partly | Triton group and the Kaufhof at its north end done, addition on 3g; Girardetbrücke done, addition on 3u; bridges at Bastionstraße and Benrather Straße, banks, promenade and the Schadow-Arkaden done in code (`src/world/canal-street/`, `src/world/arcade-house/`); Kö-Bogen, Kö-Galerie, Sevens and Parkhotel open |
| 23 | Pegeluhr, Rathaus, Jan-Wellem rider | -14_-17 | -6703, -8263 | there | old Rathaus with stair tower and rider in `rathaus.py`; the rest of the square (brown wing, link with archway, Grupello house, four red lamps, paving) in `marktplatz.py`; Pegeluhr open |
| 24 | ARAG tower | -9_-22 | -4494, -10917 | there | near + far done, no company sign, addition on 3l |
| 25 | Ehrenhof | -13_-19 | -6461, -9314 | there | art museum, court, pool and forum done, the two drive-through gates are open, addition on 3g |
| 26 | Schloss Jägerhof | -11_-18 | -5456, -8832 | there | near + far done, sides and back assumed |
| 27 | Schloss Eller | -3_-10 | -1270, -4722 | there | |
| 28 | Flughafenbrücke, airport, Kaiserpfalz, St. Suitbertus, Schloss Kalkum, St. Margareta | | | ring 3 | |
| 29 | GAP 15 with the old office house | -13_-16 | -6296, -7580 | there | near + far done, addition on 3l |
| 30 | Victoria-Turm | -13_-20 | -6324, -9518 | there | near + far done, no company sign, addition on 3l |
| 31 | Bezirksregierung, Cecilienallee 2, with the wing to the president's house | -14_-20, -13_-20 | -6472, -9643 | there | near + far done, no lettering (none on the real front), no arms in the gable, addition on 3l |
| 32 | Ratinger Tor, the two guard houses and the curved wall | -13_-18 | -6171, -8725 | there | near + far done |
| 33 | Kaiser-Wilhelm-Denkmal | -12_-17 | -5892, -8089 | there | near + far done |
| 34 | K20 on the Grabbeplatz, with the hall of 2010 and the open passage to the Paul-Klee-Platz | -13_-18 | -6285, -8575 | there | near + far done; no posters, no lettering |
| 35 | Opera house | -13_-17 | -6155, -8463 | there | near + far done with the open arcade; the rear is simplified, the lettering is the plain word OPERNHAUS |
| 36 | Former Reichsbank, Heinrich-Heine-Allee 8-9, and no. 7 beside it | -13_-18 | -6243, -8611 | there | near + far done; sides and rear simplified, no coats of arms |
| 37 | Kunsthalle with its steps to the Grabbeplatz | -13_-17 | -6299, -8469 | there | near + far done; the bronze net is an own drawing, no posters, no sculpture, only the word KUNSTHALLE |
| 38 | Heinrich-Heine-Allee 12 (offices with the round corner) and 14 | -13_-17 | -6256, -8474 | there | near + far done; yard and rear simplified |
| 39 | Carsch-Haus | -13_-17 | -6292, -8228 | there | near + far done; own simple carvings, no shop lettering |
| 40 | Music pavilion at the Carsch-Haus with the low walls round it | -13_-17 | -6266, -8226 | there | near + far done; heights of the low walls estimated from photos |
| 41 | Steel columns along the Heinrich-Heine-Allee, bed at the Grabbeplatz | -13_-17 | -6225, -8393 | there | near + far done; the state's model has them as square houses |
| 42 | Görres-Gymnasium on Bastionstraße between Königsallee and Breite Straße, the old building of 1906 | -13_-16 | -6187, -7776 | there | near + far built, not in the world yet; tower with the zinc lantern (`REBUILT = False` leaves it out); the ground floor of the west wing to the yard assumed; the newer building on Breite Straße is a separate step |

## How one is made

1. `tools/bake/landmarks/photos.py list|sheet|get`: open-licensed pictures from Wikimedia Commons, with CREDITS.txt.
2. `tools/bake/landmarks/<name>.py`, shared parts in `city.py`; `build.py <name> --world W --raw RAW --out DIR`.
3. `tools/bake/landmarks/preview.py`: pictures without a browser, also at night, from a list of views.
4. `facade_gen.py --state-tile E_N --landmarks <bridges> <folders>`: house fronts of the square without the replaced buildings.
5. `tools/bake/landmarks/into_world.py`: writes only the changed files of a finished world into a new folder with FILES.txt.
   If a way ran through one of the replaced houses, `linings.py --world W --add ADDITION --raw RAW --landmarks <models>/<name>` then takes the
   old passage (the cut and its concrete lining, drawn and solid) out of the same addition; else it stands inside the model's own passage.
6. `tools/shots/landmarks.mjs`: pictures from the game at road spots, by day and by night.
7. `tools/bake/landmarks/roofs.py`: makes the solid shape fit the drawn one from above (a helicopter stands on the roofs, 0.3 m), after
   every new model: `--out` writes the new collision.bin, `--lay` changes only the faces that differ in the tiles of a finished world, so it
   goes on any base, also one where others cut into the landmark (tunnel ceilings). Old and new solids of the first 20:
   game-data/landmarks-city/landing-roofs-solids-2026-12-25. Cables of the bridges, poles and small figures stay air.

Bridges: pylons, cables, arches, girders and piers are built here; where cars and trains drive belongs to `tools/bake/bridges.py` and
`tools/bake/full_area/decks.py`. A bridge over the Rhine goes into a finished world in this order, each step an addition.
`tools/bake/landmarks/rhine_bridges.sh <world> <LoD2 folder> <new work folder>` runs them all, for the six bridges, the Girardetbrücke and the
quay at the Zollhof, and can run again on any newer world; the squares it needs are in `rhine_bridges.squares`:

1. `tools/bake/landmarks/level_deck.py`, only where the deck was baked onto a truss (Hammer Eisenbahnbrücke).
2. `tools/bake/full_area/river_spans.py`: takes the thin posts out of the river and the painted road off the water. On the banks they stay.
3. `tools/bake/landmarks/free_span.py`: takes them out on the banks too, where the real bridge spans freely, and trees out of the feet of the pylons.
4. `tools/bake/landmarks/river_bank.py`: the ground. `--strip` takes the road of the aerial photo off the bank under the deck, `--bank` lets the
   edge of the water follow the sand in the photo. For a straight harbour wall `--quay` hides the slope of the height grid behind the wall
   that the model `zollhof_quay` brings (lines in `quays.py`).
5. `tools/bake/landmarks/into_world.py`: the model. An older version of the same model goes out of the solid shape first.
6. `tools/bake/full_area/deck_lamps.py`: lamps along the carriageways.
