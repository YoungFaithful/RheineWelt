# Crashes (switch `crash`): the interface for other parts

1. Made in `main.ts`: `createCrash({ …, options })` in `src/crash/index.ts`; null while the switch is off.
2. `options: { repair?: boolean; trouble?: boolean; scale?: number; limp?: boolean }`, by default true, true, 1, false. `repair: false`: no repair at the workshop, no rows in the bag. `trouble: false`: no Ärger, no deed for the police, no fine; the caller does that from the event. `scale`: factor on the points a blow costs a vehicle of the player, after `scratch` and `mostPerHit`, before the limit for rivals (`driven.most`). `limp: true`: a crash at more than 1.7 m/s stops at health 0.05; the car smokes and pulls weakly, and a heavy blow (8 m/s or more) later than 1.5 s after that kills it. Numbers of `limp`: `LIMP` in `src/crash/options.ts`. Street things, traffic and the event never change.
3. `crash.health(vehicleId): number`: 1 = sound, 0 = engine dead, exactly then. It is 1 − total ÷ 100, where total = front + 0.6 · rear + 0.5 · left + 0.5 · right points, at most 100 (`zoneShare`).
4. What one sees by health: scratches from 0.99 down, bumper 0.80, glass 0.60, a headlight out 0.45, smoke 0.25, dead 0. Less pull and brakes below 0.80. Below 0.80 the vehicle also drifts to the side that was hit, for a blow to the nose or tail to that corner (`marks`); a blow to the middle hardly drifts it. After blows on both sides it drifts weakly, to the side of the deeper or later ones. Boats and pedal bikes never fall below about 0.06.
5. The state belongs to the id. Taken out of the world (`player.removeCar`) it is kept and saved (`player.stored`); `addCar` or `swapCar` with the same id brings it back in that state. So fetch as new = `restore(id)`, before or after the spawn. `health` works for both; an id never seen gives 1. Vehicles without a name of their own (`auto-extra-<n>`) are forgotten when they go.
6. `crash.restore(vehicleId): boolean`: all sides, glass, lights, bumper, smoke and engine sound again, driven, parked or put away; true also when nothing was broken, false only for an id nobody ever had. Saved at once.
7. Event `vehicle.crash`: `{ vehicle, what, driven, strength, band, zone, street, x, z }`. `vehicle` = id of the player's vehicle, `what` = kind of thing hit (keys of `hardness`), `strength` in m/s, `band` = bump, crash or heavy. Never for people or cyclists. It also comes when the vehicle was spared.
8. `driven` = a kinematic body was in it (`player.body.moveBox`, buses): it costs at most 0.3 health, and for 0.6 s after it that vehicle takes no damage from anything. A vehicle below 0.3 can still die of it.
9. Event `vehicle.damage`: `{ stage, total }` when the driven vehicle reaches another stage, 0 to 6.
10. Numbers: `content/crash.json` (`driven.most`, `driven.spare`, `stages`, `zoneShare`, `hardness`); prices: `content/balance.json`, `crash`.
11. `crash.adopt(worldId, newId): number`: the player's vehicle `newId` has the damage the car had in the world; returns its health, 1 if it was never hit. `worldId` = id of the parked car, or `traffic <n>` for vehicle number n of the traffic (its loose body goes at once). Call it after the car was taken and before or after the spawn; ids `auto-extra-<n>` only after it. The first call has the damage, a second gets 1. The dents of the last 200 cars that were hit are remembered, those of a parked car until its tile goes. No traffic or parked car is ever below about 0.06.
12. `crash.setSpared(on: boolean): void`, `crash.spared(): boolean`, off by default. While on (a race runs), damage does nothing to throttle, brakes and steering of the player's vehicles and no engine dies, whichever vehicle he changes to; health, dents, smoke, sounds and events go on, health down to 0.05. A vehicle that was below that before stays where it is and drives. Off again: everything as configured, from the health there is; a car at the floor is badly damaged, not dead. Not saved.

13. `Damage` also holds what one sees and what costs no health by itself (`src/crash/look.ts`): `bent` = metres each side is pushed in, `lamp` = the headlight that is broken (never both). A side without `bent` shows its points, as in older saves. `restore` clears all of it, tape and the garage do not.
14. `crash.touched(t)`: once per step while the player's car overlaps a rival, who has no body in the physics: dents on both, sound, jolt, sparks, at most 1 % health. No `vehicle.crash` event: rubbing is part of racing.
15. `crash.revive(id, least)`: a vehicle below that health gets it, so that it drives; dents stay (the garage, 0.25). `crash.marred(id)`: it has dents or a broken lamp. `crash.snapshot(id)`: the state of now, brought back by calling the result (a race begun again).

## Parked cars (`src/player/parked.ts`, in `main.ts` as `parked`, in tests `__game.parked`)

- `parked.near(x, z, r)`: `{ id, x, y, z, heading, doorSide, old, alarm }[]`, the nearest first. `doorSide` = `'left'`, or `'right'` when something stands at the left door. `old` = shape of the 1990s; of the others a third have an `alarm`, always the same ones. Cars that were pushed about are in it where they are now, not those on their side or roof.
- `parked.take(id)`: `{ kind, colour, plate, x, y, z, heading }` or null. The car is out of the picture and the physics at once, stays away when its tile comes back, and is saved (section `parked`, the last 500).
- `kindOfModel(model)`: the player's vehicle for a model of the parked cars or the traffic.
- It works without the switch `crash`; then nothing has dents. Without `parkedCars` the list is empty.

## What a hit costs

Only the speed change straight against the thing hit counts (`strength`, m/s), not the speed itself. Points = `perStrength` · strength ^ `power` · √(`normalMass` ÷ mass, held to 0.4–1.3) · `hardness`, at most `mostPerHit`, times `zoneShare` of the side. For a car of 1200 kg, head-on into a solid wall:

| Hit | Damage |
| --- | --- |
| 30 km/h | 5–8 % |
| 50 km/h | about 15 % |
| 80 km/h | about 30 % |
| 120 km/h and more | 50–60 % |
| 80–120 km/h along the wall at 10°, 80 km/h at 15° | 5 % at most |

- The engine dies only at 100 %: seven hits at 50 km/h, four at 80, two at 120. Until then the car pulls with at least 75 % of its throttle.
- For 0.35 s after a blow only a harder one counts, so a brush just before a real hit does not hide it.
- The invisible edges of the drivable world (`regions/de-0211-duesseldorf/content/barriers.json`, along the rails) do no damage of their own. If a tree, wall or fence stands within 1.5 m behind one (`sense.behind`), the hit counts as that.
- Fences, hedges, cycle barriers (`hoop`), lift gates (`lift`) and garden gates (`gate`, both posts together) give way from the speeds under `gives` in `content/crash.json`. The palace gates, walls and guard rails always stand.
- Lamps fall at their `breakSpeed` in `public/models/street/street.json`: 12 m/s (43 km/h), `lamp-led-street` and `lamp-gas-alt` 14 m/s (50 km/h), for 1200 kg; heavier vehicles need less, lighter ones more.
