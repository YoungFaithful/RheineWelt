# Contract: content files

Describes what is built. People, places, things, shops, pick-ups and barriers are plain JSON files. Things and the numbers of
the game hold for every region and lie in `content/`; everything else belongs to a region and lies in `regions/<id>/content/`
(the first region: `regions/de-0211-duesseldorf/content/`). Adding a file or entry adds the thing, no code needed. The types are in `src/core/types.ts`. `src/core/content.ts` loads
every file and refuses to start when something is wrong, listing all problems at once on the page, each with file and field
(`content/items/kaffee.json, field "price": …`). The numbers of the career, its jobs and its messages are in
`content/career.json` and `regions/<id>/content/phone.json` ([street.md](../dev/street.md)). Races, jobs, lines and the other
files of a region are described in `docs/region-content.md`. Dated events: [calendar.md](calendar.md).

File name = `id` + `.json`. All texts are shown to the player as written (German);
`{interact}` and the other action names (`runtime.md`, "Keys") become the name of the key or the symbol of the controller. Money in
files is in **euros**, in code and save in whole **cents**.

## Place: `regions/<id>/content/places/{id}.json`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | text | yes | referred to by people and `game.json` |
| `name` | text | yes | shown on arrival ("Angekommen: …") |
| `label` | [lat, lon] | yes | position of the name on the map; may lie inside a building |
| `spawn` | [lat, lon] | yes | where a person, an item, a car or the player stands |
| `facing` | number | yes | compass bearing in degrees: 0 north, 90 east |
| `tilt` | number | no | degrees the picture looks down when a new game begins here; 0 = level; default 11.5 |
| `prop` | `bakery` | no | what the game builds there: a shop front on the nearest wall, without collision |

**After adding or moving a place run `pnpm check:places`** (it checks the first region). It must print "ok"
for every place and every pick-up spot (outside every building outline), and warns on water and
railway ballast. Roads are not checked — look at the picture too.

```json
{
  "id": "siedlung-haustuer",
  "name": "Haustür in der Siedlung",
  "label": [51.156158, 6.878069],
  "spawn": [51.156158, 6.878069],
  "facing": 270
}
```

## Person: `regions/<id>/content/people/{id}.json`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | text | yes | referred to by shops |
| `name` | text | yes | speaker name and hint text |
| `place` | place id | yes | where the person stands, facing as the place says |
| `model` | string | no | model id in `public/models/manifest.json`, section `people` (see `runtime.md`); default: the person's `id`, then `default` |
| `color` | CSS colour | no | clothes of the placeholder figure, shown while there is no model file |
| `smalltalk` | list of texts | no | said when there is nothing else to talk about, one per talk, in turn |

```json
{
  "id": "frau-aydin",
  "name": "Frau Aydın",
  "place": "backstube",
  "color": "#e9e2d2",
  "smalltalk": [
    "Um halb vier steh ich auf. Um halb vier! Da gehen andere erst ins Bett.",
    "Mein Sohn will was mit Computern machen. Ich sag: Computer kann man nicht essen."
  ]
}
```

## Thing: `content/items/{id}.json`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id`, `name` | text | yes | |
| `plural` | text | no | used with a number |
| `info` | text | yes | one line in shop and bag |
| `kind` | `consumable`, `empties`, `gear`, `tool`, `clothing`, `ticket`, `key`, `gift`, `den`, `trophy` | yes | `consumable` with an effect can be used; `empties` have the limit for bottles; `gear` and `clothing` work by being owned, and only one is sold |
| `price` | euros | no | without it not for sale |
| `sellPrice` | euros | no | what a shop with it in `buys` pays |
| `effect` | `runFactor`, `seconds`, `emptiesLimit` | no | with `seconds` it runs out; only the newest such effect counts |
| `leaves` | thing id | no | what remains after use |
| `gives` | `{ "item", "count" }` | no | buying it puts this into the bag instead |

```json
{
  "id": "limo",
  "name": "Limo",
  "kind": "consumable",
  "info": "60 Sekunden lang etwas schneller rennen, Pfandflasche inklusive",
  "price": 1.95,
  "effect": {
    "runFactor": 1.1,
    "seconds": 60
  },
  "leaves": "pfandflasche"
}
```

## Shop: `regions/<id>/content/shops/{id}.json`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id`, `name` | text | yes | |
| `keeper` | person id | yes | talking to this person opens the list |
| `greeting` | list of texts | no | in turn |
| `sells` | list of `{ "item", "price"? }` | yes | `price` replaces the one of the thing |
| `buys` | list of thing ids | no | all of them are handed in at once |
| `hours` | list | no | reserved: always open |

```json
{
  "id": "backstube-morgenrot",
  "name": "Backstube Morgenrot",
  "keeper": "frau-aydin",
  "greeting": [
    "Guten Morgen! Bei mir ist immer Morgen.",
    "Vorsicht, das Blech ist heiß.",
    "Der Streusel ist heute besonders gut. Sag ich jeden Tag, stimmt jeden Tag."
  ],
  "sells": [
    {
      "item": "broetchen"
    },
    {
      "item": "streuselkuchen"
    },
    {
      "item": "kaffee"
    }
  ],
  "hours": [
    {
      "days": [
        "mo",
        "di",
        "mi",
        "do",
        "fr",
        "sa"
      ],
      "from": "06:30",
      "to": "18:00"
    },
    {
      "days": [
        "so"
      ],
      "from": "08:00",
      "to": "11:00"
    }
  ]
}
```

## Pick-ups: `regions/<id>/content/pickups/{id}.json`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | text | yes | |
| `item` | thing id | yes | what lies there |
| `spots` | list of [lat, lon] | yes | the one kind of file with raw coordinates instead of place ids; checked by `pnpm check:places` |
| `maxActive` | number | yes | filled at the same time |
| `refillSeconds`, `refillDistance` | numbers | yes | one empty spot is filled every so many seconds, only that far (m) from the player |

```json
{
  "id": "pfand-schlossviertel",
  "item": "pfandflasche",
  "spots": [[51.161192, 6.871387], [51.160483, 6.873572], [51.161719, 6.875739]],
  "maxActive": 2,
  "refillSeconds": 90,
  "refillDistance": 60
}
```

## Balance: `content/balance.json`

All numbers that belong to no single thing: starting money (euros), `sellFactor` (reserved), the cap on all running
factors together, stack limits, and what repair, towing and a fine cost after a crash (`crash`, euros).

```json
{
  "startMoney": 20,
  "sellFactor": 0.5,
  "maxRunFactor": 1.45,
  "stackLimit": 9,
  "emptiesLimit": 10,
  "crash": {
    "repairBase": 15,
    "repairPerPoint": 0.85,
    "towing": 25,
    "fine": 15
  }
}
```

## Game: `regions/<id>/content/game.json`

| Field | Type | Required | Meaning |
|---|---|---|---|
| `startPlace` | place id | yes | where a new game starts |
| `welcome` | text | no | German; said when a new game of the racing mode begins. `{interact}` and the like show the key |
| `besideRace` | true | no | the first vehicle waits before the first race, with the player beside it, instead of at the two places |
| `titleView` | `{ "from": [x, y, z], "to": [x, y, z] }` | no | metres: what stands behind the start screen while there is no saved game. Only for `startPlace`, not for `otherStarts` |
| `otherStarts` | list of `{ "id", "startPlace", "vehiclePlace", "welcome"?, "intro"?, "besideRace"? }` | no | taken, in this order, when the loaded world has no ground at the start (the start set is four tiles), or by `?start=<id>` in the address. `intro` stands on the start screen in place of the region's `texts.intro`, which speaks of `startPlace`. The first one is also where saves without an explored map began |
| `vehicles` | list of `{ "id", "name", "place", "model"? }` | yes | parked vehicles; only the first one is used so far. `model` = id in `public/models/manifest.json`, section `vehicles` (default: the vehicle's `id`, then `default`) |

```json
{
  "startPlace": "schloss-ehrenhof",
  "vehicles": [{ "id": "auto-1", "name": "Auto", "model": "car_player", "place": "schloss-ostplatz" }]
}
```

## Barriers: `regions/<id>/content/barriers.json`

One file with a list of invisible barriers that stop **only the car**: the
walker, the camera and the wheels do not notice them. Use them where the real
terrain is a trap for a car (steep-sided yards, ditches), not to fence in the
player.

| Field | Type | Required | Meaning |
|---|---|---|---|
| `id` | text | yes | unique, named in error messages |
| `note` | text | yes | what it keeps the car away from; for people reading the file |
| `points` | list of `[x, z]`, at least two | yes | polyline in **world metres** (x east, z south); first point = last point closes a loop |

Barriers along the railway tracks are not in this file: the game makes them from the map data
(`runtime.md`, "Physics").

Barriers are placed by hand against the height grid, so they use world metres
instead of latitude/longitude; the other files described here use lat/lon.
Each segment becomes an upright box 0.4 m thick, from 2 m below the lowest to
3 m above the highest ground under it. Prefer closed loops around a trap: a car
that an old save left inside a loop is put back at its parking place. Never
draw one across a street, a bridge or the ramp `allee-auffahrt`
(`tests/unit/barriers.test.ts` drives over the ramp and against both loops).

```json
[
  {
    "id": "hof-siedlung",
    "note": "Tiefer Garten hinter den Häusern südwestlich der Kreuzung: Boden 41,1 m, Straße 42,6 m, steile Ränder.",
    "points": [[499.5, -690], [518.5, -690], [522, -685.5], [527.5, -681], [527.5, -653], [501, -653], [501, -678], [499.5, -690]]
  }
]
```

## Saved progress (save section `game`, version 2)

Written by `commit()` in `src/game/index.ts`, always everything in one write, so money and progress
cannot drift apart. Read by `src/game/progress.ts`.

```json
{
  "v": 2,
  "money": 4020,
  "ruf": 0,
  "aerger": 0,
  "items": { "streuselkuchen": 2 },
  "effect": { "item": "limo", "until": 470.2 },
  "pickups": { "pfand-schlossviertel": [0, 4, 7] },
  "playedSeconds": 431.8,
  "stats": { "jobs": 0, "caught": 0, "earned": 3500 }
}
```

- Money in cents. Times are seconds of played time (`playedSeconds`), which stands still while the game is closed or paused.
- Things that no longer exist are dropped, and so is everything else an older version of the game wrote here.
- **Version 1** (no `v`, from before money existed) gets the starting money.
