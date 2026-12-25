# World sounds: wiring them in

`manifest.json` lists every sound. Copy the folders `vehicle/ steps/ place/ ui/`, the manifest and
`CREDITS-audio.md` to `public/audio/world/`. Nothing here replaces an existing file.

## Loading

- Two formats per sound: Ogg Opus first, AAC (`.m4a`) for Safari versions without Ogg Opus. Fetch one,
  decide once with `new Audio().canPlayType('audio/ogg; codecs="opus"')`, then `decodeAudioData`. A player downloads about half the pack.
- **Loops:** `source.loop = true; source.loopStart = s.loopStart; source.loopEnd = s.loopEnd; source.start(0, s.loopStart)`.
  Never loop the whole file: 0.12 s of the loop is repeated before and after it, so that codec silence cannot click.
- Once after decoding, blend the last 10 ms before `loopEnd` into the 10 ms before `loopStart` (the same sound twice, but compressed differently).
  Without it a few loops, first of all `engine_large_petrol_high`, may tick faintly; with it every join measures clean:

      const n = Math.round(0.01 * buf.sampleRate), a = Math.round(s.loopStart * buf.sampleRate), b = Math.round(s.loopEnd * buf.sampleRate);
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const d = buf.getChannelData(c);
        for (let i = 0; i < n; i++) { const t = i / (n - 1); d[b - n + i] = d[b - n + i] * (1 - t) + d[a - n + i] * t; }
      }

- Decoded audio is large (a 60 s stereo bed is 23 MB). Decode beds when needed, keep at most two or three; keep steps, engines and clicks decoded.
- `small: true` marks a first set below 8 MB (both formats).
- `src/audio/mixer.ts` opens the context with `latencyHint: 'playback'`, which delays steps and clicks audibly. Change it to `'interactive'`.

## Levels

Radio tapes are at -16 LUFS. `volume` in the manifest is the gain of each sound beside the radio at gain 1.
Connect everything to `mixer.effects` (start with bus gain 1). Radio on in the car: beds x 0.4, own engine x 0.7.
Positioned sounds: `PannerNode`, `distanceModel 'inverse'`, `rolloffFactor 1`, `refDistance`/`maxDistance` from the manifest; the inverse
model never reaches silence, so stop sounds beyond `maxDistance`. No values = not positioned (beds, interface).
Limits that keep it calm: 6 engines, 12 steps per second, 24 voices in all; nearest first.

## Engines

The car has no gearbox, so revs come from a pretended one. With `v` in m/s, `idle` and `top` = lowest and highest `rpm` of the family:

    gears up to 4, 8, 12, 16 m/s; within a gear t = (v - from) / (to - from)
    rpm = first gear: idle + t * (0.8 * top - idle);  others: 0.45 * top + t * 0.35 * top
    on throttle add 0.1 * top; smooth towards the target: 0.12 s rising, 0.25 s falling; hold a gear 0.6 s

Play all four loops at once; for each: `playbackRate = rpm / s.rpm`. For the two loops around the current revs, `w = log(rpm/a.rpm) / log(b.rpm/a.rpm)`,
gains `cos(w*pi/2)` and `sin(w*pi/2)`; the others 0. Load: gain 0.55 rolling, 1.0 full throttle; low-pass 1400 Hz rolling, 9000 Hz full throttle, inside the car
2200 Hz at most. Start: play `..._start`, fade the idle loop in over its last 0.8 s. Stop: idle out in 0.15 s while `..._stop` plays.

| Family | Use for |
|---|---|
| `engine_large_petrol` | the player's car, estates and larger cars |
| `engine_small_petrol` | small and old cars |
| `engine_diesel_van` | vans, taxis |
| `engine_moped`, `engine_motorbike`, `engine_bus` | as named; bus also for lorries |

`helicopter_loop`: `playbackRate` 0.9 to 1.1 with climb.

## Tyres, skids, bumps

Tyre loops: gain `min(1, v / 12)`, `playbackRate` `0.7 + v / 25`. Cobbles were made for 8 m/s: `playbackRate = v / 8`, between 0.4 and 1.8.
Skid: `skid_loop` while the tyres slide, gain by slip; `skid_stop` when a hard stop ends. No skid on gravel, grass or snow.
Crash by speed lost at impact: 1.5 to 4 m/s light, 4 to 8 medium, above 8 hard; 0.25 s pause between two. `kerb_bump` for wheels only.

## Footsteps

`world.surfaceAt()` gives one of `SURFACE_CLASSES`:

| Class | Steps | Tyres |
|---|---|---|
| `asphalt`, `unknown`, `sports` | `step_asphalt` | `tyre_asphalt` |
| `paved` | `step_paving` | `tyre_asphalt`, or `tyre_cobbles` on setts (below) |
| `gravel`, `ballast` | `step_gravel` | `tyre_gravel` |
| `lawn`, `meadow` | `step_grass` | `tyre_grass` |
| `forest_floor`, `soil` | `step_forest_floor` | `tyre_gravel` at half gain |
| `building` | `step_wood` | - |
| `water` | none in the pack | - |
| metal stairs and bridges | `step_metal` (needs a mark in the world) | - |
| snow lying (`weather`) outdoors | `step_snow` over all ground classes | `tyre_grass` |

`surfaceAt` reports setts only as `paved`. The street kinds `road_sett`, `drive_sett`, `gutter_sett`, `path_sett` in `src/world/streets.ts` know better: ask those for `tyre_cobbles`.
Fire on foot contact of the animation; without that every 0.75 m (walk) or 1.1 m (run). Below 3 m/s `walk`, above `run`.
Take a random variant but never the same twice running; `playbackRate` 0.94 to 1.06, gain +-2 dB.
Jump: `jump`; on `grounded` again: `landing` plus one step of the ground, together. `cloth` with every second or third step, quietly.

## Beds and scattered sounds

Done by the game: `src/audio/world/scene.ts` holds the rules (which bed and which single sound, how loud, how often, by place,
weather, hour, season and speed), `ambient.ts` plays them, `places.ts` measures the surroundings on the map.
`node tools/assets/audio/situations.ts --table` prints what plays in typical situations.
Beds lie at -30 LUFS, loops at -22, single sounds at -16; a new variant of a family is picked up by its `variantOf` alone.
Not played by these rules: `fireworks_far` (31 December 23:50 to 0:40), `church_bell_peal`, `pigeons_take_off`, `bed_city_spring`, `bed_night_road` and the shop sounds; some missions play a few of them themselves.

## What replaces what

| Now | New |
|---|---|
| `beep()` in `src/player/horn.ts` (two square waves in an own AudioContext) | `horn_mid`; held key: `horn_loop`; per vehicle `horn_small`, `horn_large`, `horn_bus`, `horn_moped`. Use the shared mixer |
| tape click and cabin echo in `src/audio/sound.ts` | stay |
| everything else | silent today |

Credits: show the lines of `CREDITS-audio.md` in the game's credits; the CC BY recordings require it.
