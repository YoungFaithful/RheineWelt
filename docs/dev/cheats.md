# Cheats: for players, and for tests

Code: `src/cheats/`. Entered by typing the word while playing (no text field), with **L1 + R1 held and three
buttons**, or from the list *Schummeln* in the bag (Tab / d-pad up);
the pause menu leads there too. A cheat that was used shows its word and buttons in the list.
The cars stand here under their invented names (`src/core/names.ts` decides which name a player reads).

| Cheat (id) | Word | L1 + R1 and … |
|---|---|---|
| Fliegen (`fly`) | hochhaus | up, up, triangle |
| 100 € (`money`) | zuschuss | down, right, circle |
| Ärger weg (`calm`) | schuldlos | down, down, circle |
| Tag und Nacht (`time`) | schlafsack | left, down, triangle |
| Anderes Wetter (`weather`) | wischiwaschi | right, down, triangle |
| Hinspringen (`jump`): to the mark on the map, else one place after the other | huschhusch | up, right, triangle |
| Auf der Karte springen (`map`) | zauberfinger | right, right, triangle |
| Karte aufdecken (`uncover`, only with the switch `mapFog`); again: covered as before | landkarte | left, up, cross |
| Fahrzeug heil und auf die Räder (`mend`) | flickflack | up, down, square |
| Dachzelt (`tent`): on the big off-roader beside or under the player: closed, open, off | dachzelt | down, up, square |
| Motor ohne Grenze (`speed`) | zackzack | right, up, circle |
| Bildzeit (`frames`) | guckuck | down, up, cross |
| Kombi (`vehicle:estate`) | schulausflug | left, left, square |
| Kombi mit Dachzelt (`vehicle:estate_camper`) | dachterrasse | down, up, triangle |
| Kleinwagen (`vehicle:hatch`) | flohsack | left, right, square |
| Sportwagen (`vehicle:sport`) | haifisch | right, right, square |
| Geländewagen (`vehicle:offroad`) | waldfuchs | left, up, square |
| Falkner Grat Turbo, der große schnelle Geländewagen (`vehicle:suv_turbo`) | wuchtbrumme | left, down, square |
| Falkner Ring, Heckmotor mit festem Flügel (`vehicle:gt_track`) | flitzebogen | right, left, square |
| Ammer Sechs, Limousine der 80er (`vehicle:saloon_80s`) | quertreiber | right, down, square |
| Filder Diesel, die alte Taxe (`vehicle:saloon_diesel`) | kilometerfresser | down, left, square |
| Winkel Floh S, klein mit weißem Dach (`vehicle:mini_retro`) | zwergenaufstand | up, left, square |
| Karo Wabe Turbo, der schnelle Kompaktwagen (`vehicle:hatch_turbo`) | honigwabe | up, right, square |
| Hoshiro Tombo, offener Zweisitzer (`vehicle:roadster`) | offenherzig | up, up, square |
| Kazemori Arashi, Rallye-Limousine mit Allrad (`vehicle:rally_awd`) | schotterpiste | right, up, square |
| Tanuka Hayate V6, Coupé mit Fließheck (`vehicle:coupe_v6`) | langnase | down, right, square |
| Harlan Outlaw V8, der Amerikaner (`vehicle:muscle_v8`) | wildwest | left, left, triangle |
| Ammer Sechs Coupé, vier Endrohre (`vehicle:coupe_six`) | kurvenkratzer | left, right, triangle |
| Tanuka Ryujin Biturbo, der mit dem Bügelflügel (`vehicle:coupe_biturbo`) | doppellader | right, left, triangle |
| Filder Acht Kompressor, große Limousine (`vehicle:saloon_v8`) | chefetage | left, up, triangle |
| Fulvani Calabrone V10, der Keil (`vehicle:wedge_v10`) | flunder | right, up, triangle |
| Donau Achter Langstrecke, offener Rennwagen (`vehicle:proto_silver`) | silberpfeil | up, left, triangle |
| Falkner Zwölf Kurzheck, Rennwagen von 1970 (`vehicle:flat_twelve`) | kurzheck | up, down, triangle |
| Harlan Vierzig, Rennwagen der Sechziger (`vehicle:gt_sixties`) | flachmann | down, down, triangle |
| Donau Drei, der Kompakte von 2000 (`vehicle:hatch_2000`) | schlipstraeger | down, left, triangle |
| Donau Sechs, die große Limousine von 1997 (`vehicle:saloon_1997`) | dienstwagen | down, right, triangle |
| Fahrrad (`vehicle:bicycle`) | klapprad | down, left, cross |
| BMX (`vehicle:bmx`) | hopsassa | down, right, cross |
| Moped (`vehicle:moped`) | fuffziger | up, left, cross |
| Moped, frisiert (`vehicle:moped_tuned`) | aufgebohrt | up, right, cross |
| Motorrad (`vehicle:motorbike`) | donnerkeil | right, left, cross |
| Lieferwagen (`vehicle:van`) | sackkarre | left, left, circle |
| Laster 7,5 t (`vehicle:lorry`) | schwertransport | left, right, circle |
| Kipper (`vehicle:tipper`) | kieslaster | left, up, circle |
| Gelenkbus (`vehicle:bus`) | ziehharmonika | left, down, circle |
| Ruderboot (`vehicle:rowboat`) | kahnpartie | down, down, cross |
| Motorboot (`vehicle:motorboat`) | aussenborder | down, down, square |
| Hubschrauber (`vehicle:helicopter`) | luftikus | up, up, cross |
| Flugzeug (`vehicle:plane`) | doppeldecker | up, down, circle |

A boat is put into the nearest open water within 60 m, everything else on free level ground in front of the player.

Flying: W A S D / left stick, up Space / R2, down Q / L2, fast Shift / cross, land R / touchpad held. House walls,
bridges and ground stop the figure; lamp posts, fences, trees and vehicles do not. Landing goes to the nearest free
ground under the open sky; whoever has sunk onto a roof or a bridge deck stays there.

Jumping anywhere: on the map (M) point somewhere and press **J** (controller: square at the crosshair). The cheat *Auf der
Karte springen* opens the map so that a plain click, Space or cross jumps. On a bridge one lands on its deck; on foot
right at the point, from water on the bank, from a house on the nearest street or path; a vehicle on the nearest street
and along it, a boat in open water. The rule is `jumpSpot` in `src/cheats/spots.ts`.

## In a play-through test

`window.__game.cheats`; call `start(true)` and `holdTime(true)` first.

```ts
// a sports car at a place; null = no free spot near it. Then get in and go.
const spot = g.cheats.spawn('sport', 'schloss-ostplatz'); // { x, y, z, heading, vehicle }
g.teleport(spot.x + 2, spot.z);
g.advance(0.5);
g.player.enterVehicle();
```

| Call | Does |
|---|---|
| `spawn(kind, where?)` | `where`: a place id (`regions/de-0211-duesseldorf/content/places`) or `{ x, z, y?, compassDeg? }`; without it in front of the player. `y` = on the floor nearest to that height (bridge deck). Takes the exact spot if it is free, else the nearest free one |
| `run(id)` | uses a cheat as the player would, with message and mark in the save; false = did not work here |
| `extras.fly(true / false)` | take off / glide down (up to 3.5 s; wait until `extras.flying` is false) |
| `extras.jumpTo(id)` | player, with his car, on free ground there; ids: `extras.state().places` |
| `extras.jumpAnywhere({ x, z })` | what the map does; false = no room within 200 m |
| `extras.setNight(on)`, `extras.setUnlimited(on)` | |
| `extras.state()` | `flying, landing, height, unlimited, night, frames, weather, places` |
| `open()` | the list, as from the bag |
| `state()` | `used, cheats, vehicles` |

`state().player.cars` lists all vehicles (`id, kind, x, y, z, heading, up`; the one driven last first),
`state().player.carId` names that one. At most 10; then the oldest goes, never the player's first.
`spawn` does not mark the save as cheated, `run` does.

## A new vehicle

There is one list: `src/vehicles/kinds.ts`. A kind added there is in the menu *Schummeln → Fahrzeug hinstellen* and in
`spawn()` at once. Its word and buttons go into `VEHICLE_CODES` (`src/cheats/vehicles.ts`). Words: at least six
letters, not inside another one, and none of `e m r p v b n t` among the first two letters (these keys act in the game
before the word is recognised; from the third letter on the game no longer sees the keys). `tests/unit/cheats.test.ts` checks it.

Roof tent of `suv_turbo`: `setRoofTent(player.car, 'off' | 'closed' | 'open')` (`src/vehicles/roof-tent.ts`); solid as high as it is drawn, opens only standing still, a new car comes without it, the save does not keep it.

`player.addCar(kind, spot)` adds one without looking whether the spot is free; `player.swapCar(kind, spot)` replaces the
one the player used last. Getting in takes the vehicle whose door is nearest.

## Weather

`main.ts` connects it with `cheats.extras.connectWeather({ kinds, current, set })` (`src/cheats/weather.ts`). With the switch
`weather` off nothing is connected, and the cheat only says that it does not work.
