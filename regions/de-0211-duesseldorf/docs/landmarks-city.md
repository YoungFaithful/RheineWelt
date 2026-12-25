# Landmarks of the city: order of work

Order = how much a driver sees of it: height and free banks of the Rhine first, then what closes a street or stands on a large square.
Positions: x, z in the game (from `game-data/city/LANDMARKS.md`, measured again when a model is built). "Ground" says whether the square
exists in the published city world (`city-2f`: rings 1 and 2) or comes with ring 3 (baked on 24 Dec, not joined yet).
Photos lie in `game-data/reference-photos/landmarks/<name>/` (reference only, never shipped), models in `game-data/landmarks/<name>/`.

| # | Landmark | Tile | x, z | Ground | State |
|---|---|---|---|---|---|
| 1 | Rheinturm | -15_-15 | -7318, -7444 | there | in the world (3c) |
| 2 | Rheinkniebrücke: pylon and cables | -15_-16 | -7253, -7909 | there | pylons and cables done, addition on 3c |
| 3 | Oberkasseler Brücke: pylon and cables | -14_-18 | -6886, -8950 | there | pylon and cables done, addition on 3c |
| 4 | Stadttor | -15_-15 | -7354, -7172 | there | in the world (3c), foot open for the road tunnels |
| 5 | Neuer Zollhof, three houses | -16_-15 | -7596, -7262 | there | done, addition on 3c |
| 6 | Fleher Brücke: pylon and cables | -14_-7 | -6526, -3436 | there | |
| 7 | Südbrücke | -20_-11 | -9542, -5373 | there | |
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
| 19 | Hammer Eisenbahnbrücke with its towers | -20_-13 | -9749, -6390 | there | |
| 20 | Theodor-Heuss-Brücke | -16_-21 | -7745, -10354 | ring 3 | |
| 21 | Arena (new in 2005) with its hotel | -19_-25 | -9159, -12361 | ring 3 | model ready (near + far, roof closed, plain word ARENA), waits for ring 3: the world has no tiles there yet |
| 22 | Königsallee: canal, bridges, Triton | -13_-16 | -6102, -7938 | partly | Triton group and the Kaufhof at its north end done, addition on 3g; canal and bridges open |
| 23 | Pegeluhr, Rathaus, Jan-Wellem rider | -14_-17 | -6703, -8263 | there | old Rathaus wing and rider done, addition on 3c; Pegeluhr open |
| 24 | ARAG tower | -9_-22 | -4494, -10917 | there | near + far done, no company sign, addition on 3l |
| 25 | Ehrenhof | -13_-19 | -6461, -9314 | there | art museum, court, pool and forum done, the two drive-through gates are open, addition on 3g |
| 26 | Schloss Jägerhof | -11_-18 | -5456, -8832 | ring 3 | |
| 27 | Schloss Eller | -3_-10 | -1270, -4722 | there | |
| 28 | Flughafenbrücke, airport, Kaiserpfalz, St. Suitbertus, Schloss Kalkum, St. Margareta | | | ring 3 | |
| 29 | GAP 15 with the old office house | -13_-16 | -6296, -7580 | there | near + far done, addition on 3l |
| 30 | Victoria-Turm | -13_-20 | -6324, -9518 | there | near + far done, no company sign, addition on 3l |
| 31 | Bezirksregierung, Cecilienallee 2, with the wing to the president's house | -14_-20, -13_-20 | -6472, -9643 | there | near + far done, no lettering (none on the real front), no arms in the gable, addition on 3l |

## How one is made

1. `tools/bake/landmarks/photos.py list|sheet|get`: open-licensed pictures from Wikimedia Commons, with CREDITS.txt.
2. `tools/bake/landmarks/<name>.py`, shared parts in `city.py`; `build.py <name> --world W --raw RAW --out DIR`.
3. `tools/bake/landmarks/preview.py`: pictures without a browser, also at night, from a list of views.
4. `facade_gen.py --state-tile E_N --landmarks <bridges> <folders>`: house fronts of the square without the replaced buildings.
5. `tools/bake/landmarks/into_world.py`: writes only the changed files of a finished world into a new folder with FILES.txt.
6. `tools/shots/landmarks.mjs`: pictures from the game at road spots, by day and by night.
7. `tools/bake/landmarks/roofs.py`: makes the solid shape fit the drawn one from above (a helicopter stands on the roofs, 0.3 m), after
   every new model: `--out` writes the new collision.bin, `--lay` changes only the faces that differ in the tiles of a finished world, so it
   goes on any base, also one where others cut into the landmark (tunnel ceilings). Old and new solids of the first 20:
   game-data/landmarks-city/landing-roofs-solids-2026-12-25. Cables of the bridges, poles and small figures stay air.

Bridges: only pylons, cables, piers and railings are built here; where cars drive belongs to `tools/bake/bridges.py`.
