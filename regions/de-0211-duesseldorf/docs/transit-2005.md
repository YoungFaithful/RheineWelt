# Public transport in the south of Düsseldorf: today's network and the year 2005

Research of 2026-12-22 for trains, tram and buses in the game. Every statement about 2005 is marked:

- **[S]** sourced: read from the document named (list in "Sources")
- **[L]** likely: concluded, with the reason
- **[?]** not found

The 2005 timetables were read for facts only. No document, logo or livery artwork is in the repo or the data folder.

## 1. In short

- **One tram line, the 701**, ran to Benrath, not the U72 and not the U74. [S1, S2]
- **S 6, RE 1 and RE 5** stopped at Benrath. **Only the S 6** stopped at Garath. There was no S 68. [S3, S4, S5]
- **Buses** 730, 778, 779, 784, 785, 788, 789, 835 by day, 815 and 817 at night. [S1, S2] The streets are nearly the same as today, so today's paths can be used.
- **None of the three rail models is right for 2005** as it stands. The tram model is close to a type that did run then.

## 2. The line set for 2005

Intervals in minutes, as read from the timetables valid in spring 2005. "Stops" are the ones inside the four districts or at their edge. The exact times by day type are in `lines-2005.json`.

| Line | Route through the game area | Monday to Friday, day | Evening | Saturday / Sunday | Vehicle | Certainty |
|---|---|---|---|---|---|---|
| **701** tram | Holthausen, Niederheid, Am Trippelsberg, Schöne Aussicht, Kappeler Str., Schloss Benrath, Urdenbacher Allee, Benrath S, Benrath Betriebshof | 10 | 20, last arrivals about 0:17 and 0:33 | Sat 10 to 15, Sun 15 to 30, evening 20 | seven-part low-floor tram, single | route and times [S]; vehicle [L] |
| **S 6** | Reisholz, Benrath, Garath, Hellerhof, Langenfeld-Berghausen | 20, in the rush hours 10 | 30 | 30; hourly in the nights to Sat, Sun, holidays | electric locomotive with S-Bahn coaches | route and times [S]; vehicle [L] |
| **RE 1** | stops at Benrath only | 60 | 60 | 60 | locomotive with double-deck coaches | route and times [S]; vehicle [L] |
| **RE 5** | stops at Benrath only | 60; together with the RE 1 about every 30 | 60, last about 21:55 | 60 | locomotive with five double-deck coaches | route, times, vehicle [S] |
| **730** | Reisholz S, In der Donk, Altenbrückstr., Hassels Kirche, Denkmal, Friedhof, Forststr., Börchemstr., Benrather Marktplatz, Urdenbacher Allee, Benrath S, Orangerie, Koblenzer Str., Benrath Krankenhaus, Tübinger Str., Flößerstr., Südallee | 10 to Benrath S, 20 on to Südallee | 20, Benrath S only | Sat 15, Sun 15 to 30, Benrath S only (few early trips from Südallee) | city bus | route and times [S]; vehicle [?] |
| **784** | (Südallee to Orangerie as 730,) Benrath S, Benrath Betriebshof, Schimmelpfennigstr., Brockenstr., on to Hilden | 20 from Benrath S | 20 to 30 from Südallee | 30 from Südallee | city bus | route and times [S]; vehicle [?] |
| **778** ring | Benrath S, Urdenbacher Allee, Franz-Liszt-Str., Wittenberger Weg, Garath east side, Garath west side, Rostocker Str., Kammerrathsfeldstr., Neßlerstr., Haydnstr., Orangerie, Benrath S | 10 | 20 to 30 | Sat 15, else 30 | city bus | route and times [S]; vehicle [?] |
| **779** ring | the 778 the other way round | 10, late morning 20 | 20 to 30 | Sat 15, else 30 | city bus | route and times [S]; vehicle [?] |
| **788** | Paulsmühlenstr., Forststr., Benrather Marktplatz, Benrath S, Benrath Betriebshof, Wittenberger Weg, Corellistr., Neßlerstr., Haydnstr., Benrath Krankenhaus, Mühlenplatz, on to Monheim | 20 to 30 | none after about 20:20 (one trip 21:25) | 30; Sunday from about 11 | city bus | route and times [S]; vehicle [?] |
| **789** | Holthausen, Paul-Thomas-Str., Nürnberger Str., Benrath Rathaus, Benrath S, Orangerie, Haydnstr., Neßlerstr., Rostocker Str., Garath west side, Hellerhof S, on to Monheim | 20 | 30 | 30 | city bus | route and times [S]; vehicle [?] |
| **785** | Reisholz S, In der Donk, Altenbrückstr., Hassels Kirche, Dirschauer Weg, on to Hilden | 20, rush hour 10 to 15 | 15 to 30 | 20 to 30 | city bus | route and times [S]; vehicle [?] |
| **835** | Holthausen, Paul-Thomas-Str., Reisholz S, In der Donk, Altenbrückstr., In der Steele | 20 | none to In der Steele after 19:39 | none to In der Steele | city bus | route and times [S]; vehicle [?] |
| **815** night | Reisholz, Hassels, Benrath S, Benrath Betriebshof | none | about 0:13, 1:06, 1:30, 2:25 and before 5:30 | similar | city bus | [S]; vehicle [?] |
| **817** night | Holthausen, Benrath S, Betriebshof; some trips on through Garath and back | none | about 0:16, 1:16, 1:24, 2:18 or 2:28 and before 6 | similar | city bus | [S]; vehicle [?] |

For a first version: **701, S 6, RE 1, RE 5, 730, 778, 779, 788, 789, 784**.

Minutes at Benrath that repeat every hour and are worth keeping: [S3, S4, S5]

| Train | Direction | Minutes |
|---|---|---|
| S 6 | Köln | :04 :24 :44, rush hour also :14 :34 :54, evening and weekend :14 :44 |
| S 6 | Düsseldorf, Essen | :16 :36 :56, rush hour also :06 :26 :46, evening and weekend :16 :46 |
| RE 1 | Düsseldorf, Hamm | :14 |
| RE 1 | Köln, Aachen | :46 |
| RE 5 | Düsseldorf, Emmerich | :55 |
| RE 5 | Köln, Koblenz | :05 |

## 3. What is different from today

| Subject | 2005 | Today | Certainty |
|---|---|---|---|
| Rail line to Benrath | tram 701 to D-Rath | U72 to Ratingen Mitte | [S1, S2]; today [S6] |
| In between | U74 to Benrath from 24 September 2009, beside the 701; Wehrhahn line opened 20 February 2016 with the U71 to Benrath; the U72 since January 2024 | | [S7] for 2009; [S8, S9] for 2016 and 2024 (the article is dated 7 January 2024, the day of the change itself was not found) |
| U74, U77, tram 713 | ended at Holthausen | U76 ends there | [S1, S2] |
| Turning loop at Benrath Betriebshof | radius 22 m, for trams only; plain ballast or paving | radius 25 m, rebuilt April to September 2009 with new platforms and bridges over the Itter; grass between the rails since October 2009 | [S7]; the old surface is [?] |
| S 68 | did not exist; the extra S 6 trains of the rush hour ran | since December 2009 | [S10] |
| S 6 to Köln-Worringen | ran to Köln, some on to Horrem | Köln-Worringen | [S3]; today [S6] |
| RE 1, RE 5 | same stops, other trains | operated as Rhein-Ruhr-Express | [S4, S5]; today [S6] |
| RB 48 | not in the tables read for Benrath | in OpenStreetMap on the S-Bahn tracks, no stop in the area | not researched further |
| 730 and 784 to Urdenbach | shared: 730 by day on weekdays, 784 evenings and weekends | 730 only | [S2]; today [S6, S9] |
| End stop in Urdenbach | "Südallee" | "Josef-Kürten-Platz" (square named 3 October 2015) | [S2, S11]; same place is [L]: same neighbours, and the square lies on Südallee |
| Stop in west Garath | "Oberstufenschule West" | "Erich-Ollenhauer-Straße" | [S2]; same place is [L]: same position between the same neighbours |
| Regerstraße | not on any line strip | stop of 730, 778, 779, 789 | [S2] |
| Adolf-Klarenbach-Straße | not on the strip of 789 and 817 | stop between Holthausen and Niederheid | [S2] |
| 785 | from Jan-Wellem-Platz | from Heinrich-Heine-Allee or Uni-Kliniken | [S2]; today [S6] |
| 817 | some trips through Garath | ends at Benrath Betriebshof; NE7 covers Urdenbach | [S2]; today [S6] |
| Bus M1, M3, SB57, SB59, 727, 731, NE7 | not on the plan of June 2005 | exist | [S1]; today [S6] |

**Streets:** the paths in `lines-2005.json` are today's. That the buses used the same streets in 2005 is [L]: the order of stops is the same apart from the rows above. Bus bays at Benrath S were numbered differently or used differently in places (730 left from bay 13, 779 from bay 11); the layout of the bus station in 2005 is [?].

## 4. Vehicles

| Model in the game | What it shows | Fits 2005? |
|---|---|---|
| `tram_u72` | five-part low-floor light-rail car, 30 m, made to be coupled in pairs | **Not as it is.** This type (NF8U) came from 2006 and first carried passengers in April 2007 [S12]; the number U72 is from 2016 [S8]. **Usable with changes:** its forerunners look nearly the same. NF10: seven parts, 40 m, built 2000 to 2002. NF8: five parts, 30 m, from 2003, one driving cab, doors on one side [S12]. For the game: number 701, single car, never coupled. Better: a seven-part version. |
| `train_sbahn` | red four-part electric unit | **No.** The model has the length of class 422, in service from November 2008 [S13]. In 2005: locomotive class 143 with S-Bahn coaches ("x-Wagen"), pushed or pulled. [S10] names this as the main stock of the network in 2007 and class 420 only for S 7 and S 9; the coaches ran on the S 6 until December 2014 [S10]. For exactly 2005 on the S 6 this is [L]. |
| `train_regional` | silver-white electric unit with double-deck middle cars | **No.** That is the Rhein-Ruhr-Express of the late 2010s. In 2005: RE 5 with locomotive class 146 and five double-deck coaches, since 2002/2003 [S14]. RE 1: double-deck coaches [S15]; the locomotive class is [L], the same as the RE 5. Red as the colour of both is [L], the standard colour of the operator's local trains then. |
| `bus_12m` | 12 m low-floor city bus | **Plausible.** Low-floor buses of this length and age were in the fleet [S16]. Which line had 12 m buses and which had articulated ones is [?]. Paint: a photograph of March 2006 shows a bus of the operator with a dark window band and a light roof edge [S17]; the rest of the paint is [?]. |

- **Trams on the 701 in 2005:** [L] mostly NF10. One was photographed at Betriebshof Benrath in September 2002 [S18], and [S12] names the 701 for this type. A forum post of 2009 names NF10 with NF6, NF8 and old GT8S as exceptions [S7]. How many old cars ran in 2005 is [?]; it may have been more than usual, because the new type had to be repaired from 2004 on [S12].
- **Paint of the older trams in 2005:** white with red bands and red front, seen on car 3039, line 706, photographed 8 May 2005 going by its file name [S19].

## 5. What the game needs to run them

**Timetable.** `lines-2005.json` has it already, per direction and day type (`weekday`, `saturday`, `sunday`, `night`):

```json
{"ref": "778", "directions": [{"timesAt": "Benrath S", "departures": {"weekday": [["5:29", "19:09", 10], ["24:08"]]}}]}
```

`[first, last, every]` in minutes, or a single time. Hours above 24 are after midnight. Overlapping rows are extra trips. Times hold at the stop `timesAt`; other stops follow from the driving time.

**Dwell and speed.** Proposals to tune, not facts, except the running times:

| | Top speed | Speeding up / braking | Dwell | Check against 2005 [S2, S3] |
|---|---|---|---|---|
| S-Bahn | 120 km/h | 0.8 / 0.8 m/s² | 30 s | Benrath to Garath 3 min for 2.5 km |
| Regional | 140 km/h | 0.5 / 0.7 m/s² | 60 s | |
| Tram | 50 km/h in the street | 1.0 / 1.2 m/s² | 20 s | Holthausen to Benrath S 10 min for 3.8 km |
| Bus | 40 to 50 km/h | 1.0 / 1.2 m/s² | 15 s | Benrath S to Garath west side 22 min (778), 12 min (779) |

Speed between two stops: speed up, hold, brake so that it stops exactly at `s`, and slow down in curves (sideways 1.0 m/s² at most; the loop with 25 m radius gives about 18 km/h).

**Following the path.** Each direction has its own path; `s` is the distance along it.

- **Trains and tram:** the path is the track. Put each bogie at its own distance along the path and hang the car body between them, so that cars bend correctly.
- **Buses:** the path is the middle of the street, or the middle of the carriageway where the directions are separate. On a two-way street move the bus to the right by a quarter of the street width; inside about 25 m of a stop move it to the kerb. Stops have `side` and a platform.
- Vehicles enter and leave where the path ends. Keep them running as plain numbers outside the loaded tiles and draw them only near the player.
- A path with two `runs` leaves the area and comes back (785 to Langenfeld): treat each run separately.

**Crossings, signals, loops** (`tracks.json`):

- **The main railway line has no level crossing** in the four districts. Those on railway tracks in the data are on works tracks in the west (x below -900) and, outside the districts, near Hilden (x above 4200).
- **Tram and street:** ten crossings within the four tiles, all near Urdenbacher Allee, Heubesstraße and Benrath S, no barriers recorded; three more at the loop at Benrath Betriebshof.
- **Signals in the four tiles:** two for trains (791, -811 and 762, -889), two for the tram (597, -899 and 375, -1000). Today's positions; those of 2005 are [?]. Traffic lights for cars are in the map layer, not here.
- **Tram loop:** at Benrath Betriebshof, x 1040 to 1192, z -870 to -795, just east of tile `1_-2`. It is in `lines-2005.json` as `loop` and joins the end of one direction to the start of the other. With only the four tiles, let the tram drive out of sight at x = 1000 and come back.
- **Buses:** 730 and 784 turn at Südallee, x 280, z 373, south of the four tiles. 778 and 779 are rings and need no turning place.

**Stops in the four baked tiles:**

| Stop | Tile | Lines of 2005 |
|---|---|---|
| Benrath S, tram and bus station | `1_-2` | 701, 730, 778, 779, 784, 788, 789, 815, 817 |
| Benrath S, railway platforms | just north of `1_-2` (z -1008) | S 6, RE 1, RE 5 |
| Urdenbacher Allee | `0_-2` | 701, 730, 778, 779, 784 (to Südallee), 788, 789, 815, 817 |
| Orangerie | `0_-2` | 730, 778, 779, 784, 789 |
| Koblenzer Straße | `0_-1` | 730, 784, 788 (to Paulsmühlenstr.) |
| Haydnstraße | `0_-1` | 778, 779, 788, 789 |
| Neßlerstraße | `1_-1` | 778, 779, 788, 789 |
| Corellistraße | `1_-1` | 788 |

Regerstraße (`0_-2`) is left out for 2005. The first tiles to add for transport are the one north of `1_-2` (platforms) and the one east of it (tram loop).

## 6. The data files

In `$GAME_DATA/transit/`, from `tools/bake/transit.py` (today) and `tools/bake/transit_2005.py` (2005). World metres: x = E - 351000, z = -(N - 5669000). Area: x -3700 to 5000, z -4800 to 4700. © OpenStreetMap contributors, ODbL 1.0.

- **`lines.json`**: today's lines. `service` is `local` or `long_distance`; `stopsInDistricts` says whether it serves the game area. Per direction: `main` marks the usual route, others are short or early trips; `stops` with `s` (metres along the path), `offset` (metres from the path), `side`, `stopPosition`, `platform`; `runs` with the `line` as x, z, x, z and the OpenStreetMap ways under it; `bakedTiles`, `repairs`, `flags`. `leftOut` lists lines that touch the area without serving it.
- **`lines-2005.json`**: the set of section 2. `name2005` where the stop had another name; `timesRounded` where first and last trips or the change between intervals were simplified; `fromRelations` says which of today's routes a path was cut from.
- **`stops.json`**: one entry per stop with place, modes, lines, platforms, shelter, tile. A stop served by train is a separate entry (Düsseldorf-Benrath next to Benrath S).
- **`tracks.json`**: all tracks, and points on them: signals, switches, crossings, buffer stops, kilometre stones.
- **`checks.json`**: result per route, and distance from the baked map layer.
- **`overview.png`**: map of today's lines.

**Checked:** every route of today is one connected path per direction without any repair, apart from lines that leave the area and return. All stops lie in order along their path and within 40 m of it. Tracks match the baked layer within 0.1 m. Buses match it within 1 m except in the bus station at Benrath S (x 620 to 704, z -957 to -895), up to 17 m: its twelve lanes (OpenStreetMap class `service`) are missing from the baked layer. They have to be added there before buses can use the station; their shape is in `lines.json`.

**Simplified in `lines-2005.json`:** the 784 to Südallee changes bay at Benrath S by a straight line of 36 m; the Garath loop of the 817 is only noted; extra trips of the 789 from Garath in the rush hour, a few night trains and trips of single days are left out; for the 788 to Paulsmühlenstraße the weekend times were not read off but set like the other direction.

## 7. Open questions for somebody who remembers the lines of 2005

1. Which tram ran on the 701: the long, smooth low-floor one, or the older angular one in red and white?
2. S 6: orange-grey-white coaches or red ones? Pulled by a separate locomotive?
3. Were the buses on 778, 779 and 730 articulated? What colour were they?
4. What did the bus station at Benrath S look like: same place, same shelters as today?
5. The tram loop at Benrath Betriebshof before 2009: paving, ballast or grass? Where did people get on?
6. Was the last stop in Urdenbach ("Südallee") on today's Josef-Kürten-Platz?

## 8. Sources

`WA/<date>/` stands for `https://web.archive.org/web/<date>/`, `RB` for `http://www.rheinbahn.de/opencms/export/system/galleries/download/main/fahrplan`.

- **S1** Network plan, June 2005: `WA/20051103123520/RB/Liniennetzplan_06_2005.pdf`
- **S2** Line timetables, spring 2005: `WA/<date>/RB/dienstfahrplan/linie_<number>.pdf` with 701 20050409005837, 730 20050409020926, 778 20050409021026, 779 20050409062027, 784 20050409023133, 785 20050915114425, 788 20050409073921, 789 20050408230011, 815 20050408223323, 817 20050409011641, 835 20050409000550, U74 20050408223957, U77 20050408205921
- **S3** S 6, table made 31 January 2005: `WA/20050228232746/http://efa.vrr.de/download/fahrplanbuch/vrr_98S06__w04.pdf`
- **S4** RE 1: `WA/20050301003642/http://efa.vrr.de/download/fahrplanbuch/vrr_90E01M_w04.pdf`
- **S5** RE 5: `WA/20050228225856/http://efa.vrr.de/download/fahrplanbuch/vrr_90E05__w04.pdf`
- **S6** OpenStreetMap, regional extract of December 2026
- **S7** Forum thread on the line to Benrath, with notices of the operator from 2009: http://www.moebahn.de/t4001f29-Rheinbahn-AG-Umbau-der-Wendeschleife-in-Benrath-Auswirkungen-fuer-die-Fahrgaeste.html (pages 1, 3, 4, 5)
- **S8** https://de.wikipedia.org/wiki/Wehrhahn-Linie
- **S9** News article of 7 January 2024: https://www.ddorf-aktuell.de/?p=100096
- **S10** https://de.wikipedia.org/wiki/S-Bahn_Rhein-Ruhr (current version, and version of May 2007: https://de.wikipedia.org/w/index.php?oldid=32538533)
- **S11** https://ddorf-aktuell.de/?p=10118
- **S12** https://de.wikipedia.org/wiki/Stra%C3%9Fenbahn_D%C3%BCsseldorf (NF8, NF10), https://de.wikipedia.org/wiki/Stadtbahn_D%C3%BCsseldorf (NF8U, current version and version of June 2007), https://de.wikipedia.org/wiki/Siemens_Combino
- **S13** https://de.wikipedia.org/wiki/DB-Baureihe_422
- **S14** https://de.wikipedia.org/wiki/Rhein-Express
- **S15** https://de.wikipedia.org/wiki/NRW-Express (version of 2007: https://de.wikipedia.org/w/index.php?oldid=32380879)
- **S16** Fan lists of former buses of the operator: https://nbbus.de, https://niederbergbus.de
- **S17** https://commons.wikimedia.org/wiki/File:Neanderthal_Bus_012.jpg (looked at only)
- **S18** http://hans-maennel.de/rheinbahn/monatsfoto_26/monatsfoto_0826.htm (looked at only)
- **S19** https://commons.wikimedia.org/wiki/File:Rbg3039fli080505.jpg (looked at only)
