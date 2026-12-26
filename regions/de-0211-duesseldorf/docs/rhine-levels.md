# The Rhine at high and low water

What the level of the Rhine in the game rests on. How it works: [docs/dev/river-level.md](../../../docs/dev/river-level.md).
Numbers of the game: `content/water/levels.json`. Where the water gets to: `content/water/river.json`, made by `tools/water/river.py`.

## The gauge

Pegel Düsseldorf, Rhine kilometre 744.2, old town. Metres above sea level = gauge zero 24.529 m + reading.

| Reading | Above sea level | What | Source |
|---|---|---|---|
| 1110 cm | 35.63 m | highest, 2 January 1926 | 1, 2 |
| 1032 cm, 1024 cm | 34.85 m, 34.77 m | 31 January 1995, 24 December 1993 | 2 |
| **917 cm** | **33.70 m** | **high water in the game** | invented, see below |
| 880 cm | 33.33 m | mark II: ships have to stop | 1 |
| 710 cm | 31.63 m | mark I | 1 |
| 684 cm | 31.37 m | mean of the yearly highest | 1 |
| **397 cm** | **28.50 m** | **ordinary water in the game**: the surface the terrain was surveyed with | measured in the world |
| 257 cm | 27.10 m | mean water 2010–2020 | 1 |
| 91 cm | 25.44 m | level that is reached or passed on all but 20 days | 1 |
| 41 cm | 24.94 m | 28 September 2003 | 2 |
| **40 cm** | **24.93 m** | **low water in the game** | after September 2003 |
| 23 cm | 24.76 m | lowest, 23 October 2018 | 1, 2 |

The world's river is therefore 1.4 m above mean water. It stays the ordinary level, because everything on the banks is built to it.

**January 2003 and March 2001:** no source found that names the peak at Düsseldorf. Cologne had 971 cm on 5 January 2003 (3). At
Düsseldorf neither year is among the ten highest, the tenth being 971 cm (2), so both stayed below 34.24 m.

**What the city does** (4, 5): from 6 m the outlets of the Düssel are shut. The gate between the lower quay and the old harbour is shut when 8 m or
more are forecast, and the passage is closed with a mobile wall. Also closed in the flood of January and February 2021: the gate at Fährstraße in Hamm, the car
parks on the bank at Tonhallenufer and Robert-Lehr-Ufer, Baumberger Weg in Urdenbach. The ferry to Zons did not run.

Sources:
1. Waterways administration, PEGELONLINE, station DÜSSELDORF, characteristic values: https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations/D%C3%9CSSELDORF.json?includeTimeseries=true&includeCharacteristicValues=true
2. City of Düsseldorf, Rhine gauge with the list of the highest and lowest levels: https://www.duesseldorf.de/rheinpegel.html
3. Landesamt für Wasserwirtschaft Rheinland-Pfalz, report on the floods of the winter 2002/2003: https://www.hochwasser.rlp.de/static/shared/documents/rhein_2002_2003.pdf
4. Local news of 31 January 2021 on gates and closures: https://www.ddorf-aktuell.de/?p=31752
5. Local news of December 2023 on the mobile wall and the measures at 6 m: https://www.ddorf-aktuell.de/?p=99566

## What goes under, by the ground of the world

Measured from the height files; the median of the ground at each place.

| Place | Ground | Goes under from |
|---|---|---|
| Meadows by the river, south of Oberkassel | 28.9 m | about 410 cm |
| Bank below the Tonhalle | 28.6–32.3 m | 420 to 780 cm |
| Urdenbacher Kämpe, old arm | 37.6 m (river there 34.2 m) | about 735 cm |
| Urdenbacher Kämpe, middle | 37.6 m (river there 34.0 m) | about 760 cm |
| Lower quay at the casemates | 32.7–33.0 m | 820 to 850 cm |
| Zonser Grind | 37.7 m (river there 33.3 m) | about 830 cm |
| Bend of Himmelgeist | 37.6 m (river there 32.5 m) | about 910 cm: half of it at 917 cm |
| Upper promenade, Burgplatz | 35.8–36.2 m | about 1130 to 1170 cm: not even in 1926 |

At 917 cm 23.8 km² of land are under water; 18 km² of land that lies lower than the river stay dry behind dykes. Nobody
had to list the dykes: they are in the terrain, and the river has no low way past them.

**Where the terrain is wrong:** behind the wall of the lower quay it shows the open trench of the road tunnel, and the river would run through it into
the old harbour. `tools/water/walls.json` holds that one wall; in the real town it is there too, with a gate that is shut.
The piece of the Rhine at the northern edge of the data (motorway bridge) hangs together with nothing and keeps its ordinary level.

## At low water

The world has no bed, only the surface. How deep it is, is a rule: flat inside a bend (4.5 m in 100 m), steep outside (35 in 100), at most 5 m. So
at 40 cm some 80 m of gravel lie dry on the inner banks, about 30 m on straight ones and 10 m at the quays. The groynes are in the
terrain. No soundings were used.

## Invented

- The floods of the game: 8 to 29 January with the peak of 917 cm from the 15th to the 18th, and low water from 10 August to 25 October
  with 40 cm around 1 October, every year. In 2006 there was no such flood.
- The bed, see above, and the colour of the water.
