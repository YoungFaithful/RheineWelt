# Taken over from ruhrside.com

Code and models of the browser game ruhrside.com. The author gave the owner of this project permission to take them over,
also into the public repository. Source: the version of 26 December 2026 (build a10625f39) as the site delivers it, so names
of variables are ours and comments partly too. Rows that name another day were taken from the version of that day.

Rules:

- One folder per part. Taken-over code stays here, the game's own code calls it.
- Changed as little as this engine allows; what differs is said below.
- Not taken, because it belongs to third parties or is not wanted: people and motion data, sounds, fonts, liveries, logos and
  lettering of brands.
- A new part adds its rows here and one line to `CREDITS.md`.

"main" is their file `assets/main-*.js`.

| Here | Taken from | What was changed |
| --- | --- | --- |
| `water/shaders.ts` | main: shaders of the bow spray, the splash and the wake of a hull | Word for word; only the two values of their river material (`vShore`, `vFlow`) left out of the wake |
| `water/look.ts` | main: material of spray and splash, picture of small waves | A patched `MeshStandardMaterial`, so that `src/world/look.ts` lights it. The wake is not a part of a river material here: it lies over the game's water, darker and thinner |
| `water/hulls.ts` | main: numbers of bow wave, spray and propeller by hull and speed; size of a splash | Only the things that splash here |
| `water/white-water.ts` | main: the classes that draw spray, splashes and wake | One splash size instead of two; 8 splashes instead of 16, or as many and with as many drops as asked for; `burst` throws crown and drops with numbers of one's own (wheels in puddles); the marks of the wake go with the current and fade where the hull has left the water |
| `public/vendor/ruhrside/amphibie/amphibie.glb` | `models/cars/amphibie.glb` | Unpacked and put together by `tools/vendor/ruhrside_car.py`: 11 parts instead of 72 materials, colours and shade in the points; no badges, no lettering of the maker, no engine, no open door, number plates of this game |
| `public/vendor/ruhrside/cars/*.glb` | `models/cars/<name>.glb`; which one is which: `CARS` in `tools/vendor/ruhrside_cars.py` | Three files a car with the names of parts and materials of this game's vehicle pack, scaled to its axles; colours and shade in the points; no badges, no lettering, no engine, no open doors, number plates of this game; brake lamps and small fields for lamps the lighter form leaves out are added |
| `water/swim.ts` | main: the amphibious car afloat (push, sway, springs, driving in and out) | Banks, walls and wheels are those of the physics engine; the rudder does nothing at rest |
| `parachute/flight.ts` | main: free fall, opening, swinging and steering under the wing, twisted lines | No wind; roofs, walls and the landing are those of `src/vehicles/air/jump/jump.ts`; it opens by itself at 85 m or 1.95 s above whatever is below |
| `parachute/wing.ts` | main: shape of the wing of nine cells, the cloth on the ground | The cloth lies on this game's roofs, bridges and water |
| `parachute/pose.ts` | main: how he falls, dives, pulls, hangs, steers and flares | Turned into the joints of this game's figure; its hands do not turn at the wrist |
| `parachute/canopy.ts` | main: pack, pilot chute, slider, risers, lines and the picture of the cloth | No lettering on the cloth, no straps over the clothes; three materials of `src/world/look.ts` |
| `birds/shape.ts`, `birds/shaders.ts` | main: body of a land bird, how it beats its wings and walks, its plumage | The shape close by for all distances, there are 24 at most; two more looks, sparrow and blackbird |
| `birds/flock.ts` | main: how a flock scatters, climbs, circles, lands, pecks and leaves | Begins in the leaves of a bush and ends for good after the first rest on the ground; no feeding, no calls, no flocks on squares or in the sky |
| `birds/look.ts` | main: the class that draws them | One draw call, lit and shaded by `src/world/look.ts` |
| `animals/beasts.ts` | main: bodies, gaits, coats, fur and shaders of the four-legged animals and the fowl, body of the horse | Cut out as it is, only the main names made readable; no cache between copies |
| `animals/herds.ts` | main: how herds live in their pens | The pens and who lives in them come from `src/world/animals/places.ts`; rabbits come out at dusk; no stray animals told by other players |
| `animals/water-birds.ts` | main: swan, Canada goose, mallard, coot and heron: bodies, plumage, behaviour | Current and boats are given by the game; young swans only from May to September |
| `animals/dogs.ts`, `animals/sums.ts` | main and moves: breeds and coats of the dogs, small sums | Dogs also roam in parks as a herd does |
| `animals/picture.ts` | main: mesh factory and view of the herds, dogs' leads | Written anew in this game's materials; coats are fetched when the first of a kind comes near |
| `public/vendor/ruhrside/animals/` | `models/animals/`: bodies and pictures | Bodies unpacked and packed as gzip, pictures as WebP at 1024 (coats) and 512 (relief) |
| `mirrors/optics.ts` | main: numbers of the three mirrors, the mirrored eye and its window | No trembling of the camera; the glass may be set at another angle than the model holds it (`src/player/inside/mirrors.ts` finds the glass and decides whose turn it is) |
| `mirrors/glass.ts` | main: shader of the glass (shifts the last picture to where it is seen now, bend, drops, dust, rim, dimming) | One shared picture with three parts instead of three; without the screen of the reversing camera |
| `sky/shaders.ts` | main: shaders that march through the clouds into a round map, the map of their fields, how a sky reads the map | Their switches written in as numbers; no shadows of clouds on the land |
| `sky/shapes.ts`, `sky/worker.ts` | main: noise and the piece of heaped cloud that repeats | Worked out in a worker of this game's |
| `sky/map.ts` | main: the class that draws the map in small pieces and fades from one to the next | Two levels instead of five; follows within two short maps when hour or weather are set by hand; targets made by `src/world/look.ts` |
| `sky/light.ts` | main: colours of sky and clouds by the height of the sun, how clouds are lit in the dome | Only for dusk, dawn and the clouds: the blue of the day, the night, stars, moon and the closed ceiling stay this game's, and so does how bright all is |
| `public/vendor/ruhrside/sky/cumulus.bin` | `models/cumulus.bin` | The same bytes, packed with gzip |
| `rain/beads.ts` | main: drops that stand on a vehicle's skin, water that runs down it; drops and running water on a windscreen | Word for word; what the light does in them is written anew for this game's paint, glass and picture (`src/world/weather/drops.ts`, `lens.ts`) |
| `land/shaders.ts` | main: shader code that draws fields with hedges, crowns of woods, towns with streets, houses and gardens out of the place alone | Their numbers written in; without the lamps as single points and without motorways; what is where comes from this game's own map (`src/world/overview/land.ts`) |
| `public/vendor/ruhrside/jet/jet.glb` | 28 December 2026: the builder of the aircraft `jet` in `assets/lamps-*.js` (no model file there) | Run once by `tools/vendor/jet_body.mjs`; three materials with the colour in the points, their surface kinds and panel gaps given up; this game's livery; no printed warnings or lettering, no ladder, no small fittings on moving parts; canopy shut |
| `jet/airframe.ts` | 28 December 2026, `assets/lamps-*.js`: lamps and measures of the jet, how surfaces, gear and doors swing | Turned to this game's axes. Its flight, sound, cockpit instruments and arms are not taken |
| `uploads/queue.ts` | 29 December 2026, main: the class that hides new meshes until they are on the graphics card, its limits and how it weighs a mesh | Only the limits (2 MB per picture, eight times in a rush; not theirs that a slow picture takes more), the weighing and the search for pictures; written anew as functions. The queue itself (`src/world/uploads`) is this game's: it answers for a whole tile, not mesh by mesh, and uses WebGL alone |
| `loading/course.ts` | 29 December 2026, main: the share of a picture for loading before a gap, slowing before ground that is not ready; its order (squares on the course first, a narrow strip at speed) is written anew in `src/world/tiles/rules.ts` | Two steps of the share instead of what is left of a picture's time; brakes softer (5 instead of 7 m/s²) and never below 50 km/h; the way follows the road instead of a straight line, distances for squares of 500 m |
| `sums.ts`, `once.ts` | `sums.ts`: main, small sums | `once.ts` is this game's: draws a mesh once while loading |
