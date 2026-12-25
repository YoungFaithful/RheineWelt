# Race-course candidates

`content/races/candidates.json`: courses found and checked from the road data, without a browser. `content/races/carriageway.json` holds the free width left and right along each of them.
The racing session adds names, prizes, tiers and rivals. Coordinates are metres, (x, z).

## Run it again on a new world

    tools/races/steps.sh <joined world> <work folder> 4 --wide 60 --add-only --needs <name of the world> --closed <list.tsv,...>

The joined world is a folder of links made with `tools/mix_world.py`. The command plans what stands in the streets, searches in steps of a few minutes, and adds what it finds to the list.
Then draw and count:

    uv run --python 3.12 tools/races/picture.py <work folder>/report.json <picture.png>
    python3 tools/races/report.py <work folder>/report.json

- To only check the list again: `node tools/races/make.mjs <joined world> <work folder> --keep --add-only`.
- A course keeps its id for good. One that fails in a newer world stays, with the reason in `failsIn` or `misses`.
- All details, with the place of every fault, are in `<work folder>/report.json`.

## Fields

| Field | Meaning |
|---|---|
| `via` | the points the game's route finder leads through |
| `width`, `free` | narrowest carriageway; the same less parked cars and posts |
| `class`, `lanes` | lowest road class; fewest lanes in the direction driven (null: the map does not say) |
| `wideShare`, `mainShare` | share of the length with 7.5 m free; share on trunk to tertiary roads |
| `size` | `wide`: 85 % of the length with two lanes one's way or 7.5 m free, 85 % on main roads, nowhere under 5.5 m. `narrow`: under 5.5 m somewhere, or under 6.5 m on more than half. Otherwise `normal` |
| `needs` | the course was found in this world and was not checked in an older one |
| `reach` | a road leads there from the palace forecourt |

A `wide` course may have a short spot of 5.5 to 6 m. Take the number of rivals from `free`, the order in a list from `size`.

## The courses

<!-- figures -->
291 courses: 234 wide, 35 narrow, 22 normal. 0 cannot be reached by road from the palace forecourt.

| District (of the start) | sprint | circuit | checkpoint | speedtrap | duel | drift | all | wide |
|---|---|---|---|---|---|---|---|---|
| Altstadt | 1 |  | 4 |  | 1 |  | 6 | 5 |
| Benrath | 4 | 2 | 1 | 3 | 3 | 2 | 15 | 9 |
| Bilk | 1 |  | 2 | 3 |  |  | 6 | 6 |
| Carlstadt | 2 | 1 |  |  |  |  | 3 | 3 |
| Derendorf | 2 | 2 | 3 | 2 |  |  | 9 | 9 |
| Düsseltal | 1 | 1 |  | 2 | 1 |  | 5 | 5 |
| Eller | 3 |  | 3 | 2 | 4 |  | 12 | 10 |
| Flehe | 1 | 1 | 2 | 1 | 2 |  | 7 | 6 |
| Flingern Nord | 2 |  | 2 |  | 2 |  | 6 | 6 |
| Flingern Süd | 2 |  | 2 | 2 | 1 |  | 7 | 7 |
| Friedrichstadt | 2 | 3 | 2 |  | 1 |  | 8 | 7 |
| Garath | 3 |  | 2 | 2 | 1 |  | 8 | 5 |
| Gerresheim | 1 |  | 1 | 2 | 1 |  | 5 | 5 |
| Golzheim | 2 | 1 | 1 | 4 |  |  | 8 | 7 |
| Grafenberg | 3 |  | 2 | 1 | 1 |  | 7 | 6 |
| Grimlinghausen | 2 |  |  | 2 |  |  | 4 | 4 |
| Hamm |  |  |  | 2 | 2 |  | 4 | 4 |
| Hassels | 1 | 3 | 1 | 2 | 4 | 2 | 13 | 3 |
| Heerdt | 3 |  |  | 2 | 2 |  | 7 | 7 |
| Hellerhof | 1 |  |  |  |  |  | 1 | 1 |
| Hilden | 1 |  |  | 1 |  |  | 2 | 2 |
| Himmelgeist | 2 |  |  | 2 | 2 |  | 6 | 5 |
| Holthausen | 3 |  | 1 | 2 | 2 | 1 | 9 | 5 |
| Hubbelrath |  |  |  | 1 |  |  | 1 | 1 |
| Itter | 1 | 1 | 2 | 3 | 2 |  | 9 | 5 |
| Lierenfeld | 4 | 1 | 3 | 3 |  |  | 11 | 11 |
| Ludenberg | 1 |  |  | 1 | 1 |  | 3 | 3 |
| Lörick |  |  | 2 |  |  |  | 2 | 2 |
| Niederkassel | 1 |  |  |  | 1 |  | 2 | 2 |
| Oberbilk | 3 |  |  | 1 | 2 |  | 6 | 6 |
| Oberkassel |  |  | 3 |  | 1 |  | 4 | 2 |
| Pempelfort | 2 | 3 | 2 | 1 | 2 |  | 10 | 9 |
| Reisholz | 6 | 1 | 1 | 1 | 1 |  | 10 | 5 |
| Sankt Peter | 1 |  |  | 2 | 2 |  | 5 | 5 |
| Stadtmitte | 5 | 2 | 2 | 1 | 4 |  | 14 | 13 |
| Stockum | 2 |  | 1 | 2 |  |  | 5 | 5 |
| Stürzelberg | 1 |  | 1 |  |  |  | 2 |  |
| Uedesheim | 4 |  | 1 | 2 |  |  | 7 | 5 |
| Unterbach | 5 |  | 1 | 1 |  |  | 7 | 7 |
| Unterbilk |  | 2 | 1 | 1 | 2 |  | 6 | 6 |
| Unterfeldhaus | 2 |  |  |  |  |  | 2 | 2 |
| Urdenbach | 3 |  | 1 | 1 | 2 | 1 | 8 | 3 |
| Vennhausen | 3 |  | 1 | 2 | 1 |  | 7 | 7 |
| Wersten | 4 |  | 3 | 3 | 1 | 1 | 12 | 8 |
| **all** | **91** | **24** | **54** | **63** | **52** | **7** | **291** | **234** |

Districts with fewer than two wide courses, main roads in km:

| District | wide courses | main roads | usable | wide | not usable because of |
|---|---|---|---|---|---|
| Baumberg | 0 | 4.3 | 4.1 | 0.8 | edge of the world 0.2 |
| Büderich | 0 | 2.2 | 2.0 | 0.7 | edge of the world 0.2 |
| Gnadental | 0 | 4.5 | 3.3 | 2.4 | edge of the world 1.2 |
| Hafen | 0 | 2.0 | 1.6 | 1.0 | edge of the world 0.2, step 0.1 |
| Hassel | 0 | 4.1 | 3.5 | 2.3 | edge of the world 0.6 |
| Hellerhof | 1 | 2.9 | 2.4 | 2.0 | edge of the world 0.4 |
| Hubbelrath | 1 | 7.4 | 7.3 | 3.2 | step 0.1, edge of the world 0.1 |
| Knittkuhl | 0 | 2.5 | 2.3 | 0.5 | edge of the world 0.2 |
| Meide | 0 | 5.7 | 5.3 | 3.2 | edge of the world 0.5 |
| Stürzelberg | 0 | 0.3 | 0.3 | 0.0 |  |
| Volmerswerth | 0 | 0.5 | 0.5 | 0.0 |  |
| Zons | 0 | 0.4 | 0.2 | 0.1 | edge of the world 0.2 |

Courses that miss a rule and stay all the same:

- `checkpoint-rheinufertunnel`: step 9.6 cm at (-6715, -8192)
- `sprint-frankfurter-strasse`: carriageway 5.3 m at (1797, 467)
- `checkpoint-hermann-weill-strasse`: step 9.7 cm at (-6715, -8192)
- `speedtrap-muenchener-strasse-2`: step 9 cm at (308, -1526)
- `checkpoint-rheinlauf`: step 9 cm at (-1987, -1939)
- `checkpoint-floesserstrasse`: step 10 cm at (1053, 724); hump 11 cm at (1053, 724)
<!-- /figures -->

## The rules

- Points on the middle of car roads; the finder's way at most 1.3 times the straight chain of points.
- No step over 8 cm, no hump over 10 cm on 2 m, nothing solid in the lane, no closed way. Steps up to 10 cm are let by on the ways under `eased` in `tools/races/places.json` (Rheinufertunnel and bridges). No tunnel except those under `open_tunnels`.
- At least 60 m from the edge of the built squares, 80 m straight at the start, 60 m of road behind the finish, no bend under 5 m.
- With rivals: carriageway of 5.5 m or more, 4.4 m free between parked cars.
- A new course may not repeat 60 % of another of its kind.

The race line of the game (`src/game/street/races/line.ts`) is the one that is checked. It stays inside the carriageway, so it seldom cuts a raised kerb at a corner: of about 2300 turns of more than 60 degrees tried in the city it leaves the free carriageway at about 107 (an older version did at 991 of 2681, in a smaller world).

## Not checked, needs the game

- How a course feels, and whether speed and prize fit.
- Traffic, trams and pedestrians on the course.
- Rivals side by side in corners; only the free width was measured.
- Whether the car really clears each step. Heights were sampled every half metre on three tracks, not driven.
- The Rheinufertunnel: measured, but not driven along the whole course. Drive the courses through it first.

## Races on the motorways

Switch `motorwayRaces` (off until the world with the motorways is served: `?on=motorwayRaces`). They have a list of their own,
`content/races/motorway.json`; `tools/races/motorway.json` says what to make, by road number, place and direction, never by a line's id.
After each bake of the motorways:

    sh tools/races/motorway.sh <joined world> <work folder>      # solids, then the list; prints every fault, leaves out a race whose way leaves the motorway

A race brings with it: gates across the whole carriageway, 500 m and more apart; the gate that is the speed camera; the lanes along the
way (`[from metre, left edge, how many, width]`, metres right of the race line), without those that cannot be driven; a point behind
the finish up to which the field rolls out; traffic `off` or `light`. The field keeps to the lanes and passes by changing over
(`src/game/street/races/lanes.ts`). In the career it is level 3 and up, pays by its length, at most `motorway.most` of
`content/career.json`, is never the finale, and counts in the district of the nearest race of the town.

The long ones (`long` in the same file) are planned, not made: `tools/races/motorway_plan.py`.
