# Motorway roadside

What `tools/bake/motorway/roadside/` makes for a stretch (the folders of a stretch: `docs/dev/motorway.md`).

```
uv run tools/bake/motorway/roadside/km.py <strip.pkl> <km.json>           once for the whole net
uv run tools/bake/motorway/corridor.py … --without roadside,structures
uv run tools/bake/motorway/structures/build.py <stretch> <strip.pkl>
uv run tools/bake/motorway/roadside/roadside.py <stretch> --strip <strip.pkl> --km <km.json>
uv run tools/bake/motorway/merge.py <stretch>
```

It measures its own files at the end and prints them: solids on a lane, holes in the middle, corners, cost per square.

| File | Holds |
|---|---|
| `parts/<square>/roadside.npz` | rails (drawn), gantries and noise walls (drawn and solid) |
| `roadside/<square>.json` | the rails' solid (`guard`), posts and signs as instances, format `RoadsideTile` in `src/world/motorway/roadside.ts` |
| `roadside/signs-<stretch>-<n>.webp` | all faces; loaded with the first square that uses them, freed with the last |
| `layers/roadside.json` | the manifest entry `roadside` |
| `roadside-lines.json` | where things stand, for other layers (weeds, paint) |

`<stretch>` in the picture's name must differ between stretches of one world.

## roadside-lines.json

World metres, y = height above sea level.

```
{version: 1, stretch,
 rails: [{line, side: "left"|"right", kind: "steel"|"concrete", points: [[x, y, z], …]}],
 walls: [{points: [[x, y, z], …], height, from: "mapped"|"generated", type, face?: [x, z]}],
 feet:  [[x, y, z, radius, height], …],
 works: [{…}],
 tunnels: [{line, from, to, left, right, points: [[x, y, z], …]}]}
```

- `rails`: the line of the posts, y = the road's surface beside it. At an end in the open the line sinks into the ground.
- `walls`: the foot of the wall, y = the ground. `face` = unit direction from the wall to the road; missing = not known.
  `type` = `panel`, `concrete` or `glass` (on bridges).
- `works`: one entry per roadworks site of the stretch, metres along `line`: `from`/`to` = lane fully closed, `taperFrom`/`openAt` = begins to close / open again,
  `closedLanes` (1 = left lane), `limit` from `limitFrom` to `limitTo`.
- `tunnels`: middle of the road and its widest half widths from portal to portal. Weeds, grass and dirt stay out.
- `feet`: posts of signs and boards, legs of gantries.

## Rules

- The rail's front stands on the edge of the paving, not on the alignment's 0.5 m line: there a car that leans on it has its wheels on the verge and hits the ends of
  the bridges' kerbs. In a middle narrower than that the two rails stand back to back halfway between the lanes.
  Its solid is not in `buildings_col.bin`: the game makes one closed body per run
  (`src/world/motorway/guard.ts`, mesh kind `rail`), because at 200 km/h a car catches on the joints of an ordinary mesh (`tests/unit/guard-rail.test.ts`). It never stands in a lane; where the lanes of both carriageways overlap it stays open and the run says so.
- On a bridge the rail runs on in front of the parapet: where it stopped and handed over, cars at 190 km/h were thrown off at the joint.
- Before a tunnel the rail stands at the paving's edge from 60 m on, on both sides, and begins some 50 m earlier; the run prints `BEFORE A PORTAL` where another road keeps it from it.
- A rail that begins or ends in the open turns 1.6 m away from the road over 47 m (nowhere steeper than 2.9 degrees, `AWAY` and `RUN` in `rails.py`), and only its outermost 14 m go down into the ground. Between two roads it begins where there is room for that; short pieces without room are left out. The run prints the places that are steeper and the beginnings nearer than 1 m to a paving.
- Kilometres come from the mapped stones. The A 59 and A 535 have none: their start values in `km.py` are invented.
- Noise walls (`screens.py`): the mapped ones, and our own where many homes stand near a road without one. Solid, behind the rail.
- Nothing stands in the space of another road, at whatever height that road runs (`Ways.taken`): the finished terrain is the floor of a tunnel, so a foot set on it over a tunnel would go down through the roof. Walls stay open there, signs and gantries move or are left out.
  `space.py <stretch>` proves it from the written files and prints `IN A ROAD'S SPACE` for anything lower than 4.5 m (`CLEAR`); `roadside.py` runs it at its end.
- Roadworks (`works.py`, places in `regions/<region>/tools/motorway/roadside/works.json`): the right lane of a three-lane carriageway closes, the others stay where they are, so the alignment needs no other lanes.
  The traffic leaves the closed lane: `tools/traffic/motorway_lanes.py` reads `works` from the `roadside-lines.json` beside the alignment.
  A site whose place has fewer than three lanes, a changing number, a tunnel or a line's end is left out; the run prints `NO ROADWORKS`.
- Electronic signs (`src/world/motorway/displays.ts`): `world.roadside.displays.set(id, limit | null | undefined, warning?)`; undefined gives the sign back to the weather. `onLimit` calls when a stretch's limit changes; `src/main.ts` passes it to the traffic (`setLimit`).
- Brown boards: `regions/<region>/tools/motorway/roadside/brown.json`; `sure` = `mapped`, `likely` or `guess`.
