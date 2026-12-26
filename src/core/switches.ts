// The switches of the parts of the game. One way for everybody: a part asks `isOn('<name>')` once
// at its start and does nothing when it is off.
//
// Since 23 December 2026 (the owner: everything on by default) a player gets every part: the plain
// address shows the whole game, and `?off=traffic,weather` takes parts away. A new part is added
// here with `PLAYER` unless it is a tool for us (then `false`).
//
// The suites keep the game they were written for: in node (unit tests) and in a driven browser
// (the play tests, `navigator.webdriver`) the parts marked PLAYER are off and the address turns
// them on as before:   http://127.0.0.1:5174/?on=walkers,traffic   and   ?off=overview
// A driven browser gets what a player gets with   ?as=player
// Exactly these parts and nothing else, whoever opens it:   ?only=traffic,streetKit   (`?only=` alone: none)
const search = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const PLAYER = !!search && (search.get('as') === 'player' || !(typeof navigator !== 'undefined' && navigator.webdriver));

const DEFAULTS = {
  /** People models from the people pack for the player, the clique and the named people. */
  figures: PLAYER,
  /** Passers-by on the pavements; cars, buses and bicycles stop for them (src/traffic/street.ts). */
  walkers: PLAYER,
  /** Moving cars, taxis, vans and buses. */
  traffic: PLAYER,
  /** Cyclists on cycle ways and at the edge of the smaller streets (src/cyclists/); works with and without `traffic`. */
  cyclists: PLAYER,
  /** Traffic lights that change, for lamps, cars, bus and cyclists alike (src/signals/); the lamps need `streetKit`. */
  signals: PLAYER,
  /** Tram 701 and S-Bahn S6 on their real tracks (src/traffic/rails/); alone or together with `traffic`. */
  rails: PLAYER,
  /** Riding along in trams and trains as a passenger, from stop to stop (src/traffic/rails/ride/); needs `rails` and `street`. */
  railRide: PLAYER,
  /** The far view of the whole area (display only). */
  overview: PLAYER,
  /** Tall buildings beyond the far view, faint in the haze (src/world/overview/skyline.ts); needs `overview`. Off until the owner has looked at it. */
  skyline: false,
  /** Detailed tiles are loaded and dropped by distance instead of all at the start, in the four first tiles too; `fullWorld` does it anyway. */
  tileLoading: false,
  /** The world with more than the four first tiles (public/world-full). */
  fullWorld: PLAYER,
  /** Fences, walls, hedges by rule, guard rails, railings, gates (src/world/barriers/). */
  barriers: PLAYER,
  /** Street furniture from the street kit instead of the simple shapes; light things fall over (src/world/dressing/). */
  streetKit: PLAYER,
  /** Official traffic signs, town signs, direction signs (src/world/dressing/place-signs.ts); needs streetKit. */
  signs: PLAYER,
  /** Parked cars and bicycles; needs streetKit. */
  parkedCars: PLAYER,
  /** Graves in the cemeteries, drawn and solid (src/world/dressing/place-graves.ts); needs streetKit. */
  graves: PLAYER,
  /** Weeds at kerbs, walls, posts, paths, tracks and under guard rails (src/world/dressing/place-weeds.ts); needs streetKit. */
  unkraut: PLAYER,
  /** Tags and throw-ups at underpasses, railway walls, garages, works and cabinets (src/world/dressing/place-graffiti.ts); needs streetKit. */
  graffiti: PLAYER,
  /** Posters on advertising pillars, shelters, lamp posts, garages and walls (src/world/dressing/posters/); needs streetKit. */
  posters: PLAYER,
  /** Gardens designed plot by plot: lawns, beds, terraces, paths, fences and hedges between neighbours, sheds, things
   *  (src/world/dressing/gardens/); needs streetKit. */
  gaerten: PLAYER,
  /** The free-roam game's time of day: a short day under changing skies, then evening and night (src/game/street/clock.ts).
   *  `?off=clock` gives the fixed day. */
  clock: PLAYER,
  /** Broadleaf trees without leaves, dull lawns and no flowers from 10 November to the end of March by the game's calendar
   *  (src/world/season.ts); needs `clock`. Off = green all year. */
  winterTrees: PLAYER,
  /** The player chooses the date or the season in the settings, and the town's dated events come on their day
   *  (src/game/calendar/, docs/contracts/calendar.md); needs `street` and `clock`. */
  calendar: PLAYER,
  /** The big map's own jump ("J: hierhin springen"). A player explores instead; the tests and looks keep it, and
   *  `?on=mapJump` gives it back. The cheat that opens the map to pick a place does not ask this switch. */
  mapJump: !PLAYER,
  /** The big map starts covered; being somewhere uncovers a circle round it (src/core/explored.ts). Off = the whole map is known. */
  mapFog: PLAYER,
  /** Crashes: damage by stages, repair, fences and lamps that give way, pushed cars (src/crash/). */
  crash: PLAYER,
  /** Dents one can see from 20 km/h on, worked out from the blow and not from the health lost (src/crash/look.ts); needs `crash`, like the ones below. */
  clearDents: PLAYER,
  /** Touching a rival in a race is heard, seen and felt, and he knocks the player's car away less (src/game/street/races/contact.ts). */
  rivalContact: PLAYER,
  /** Sparks, chips of paint, crumbs of glass and dust where a car hits something (src/crash/burst.ts): at most 220 pieces and 24 clouds. */
  crashSparks: PLAYER,
  /** A crash sounds in layers by its strength, and the car scrapes along walls (src/crash/noise.ts). */
  crashSound: PLAYER,
  /** Crashes: the picture tilts for a moment and the nose dips, the headlight on the side that was hit goes out, thin smoke comes earlier (src/crash/index.ts). */
  crashFeel: PLAYER,
  snapTrees: PLAYER, // src/crash/gives.ts
  /** The garage gives a car back as it is, only running again: dents and damage are the dealer's business, for money (src/game/street/index.ts). */
  garageAsItIs: false, // not seen in the game yet
  /** Dents where the blow landed: a hollow from a post, a corner pressed flat by a wall, instead of a whole side pushed in evenly (`marks` in src/crash/look.ts); needs `clearDents`. */
  dentPlace: PLAYER,
  /** Lamps and signs that were hit too slowly to fall stand askew (src/crash/lean.ts). */
  leaningPosts: false, // not seen in the game yet
  /** Windows next to a hard blow break out; the windscreen cracks. */
  crashGlass: PLAYER,
  /** The bumper hangs down on the side that was hit. */
  looseBumper: PLAYER,
  /** Recorded sounds of the world: steps, engine, tyres, horn. */
  worldSounds: true,
  /** Christmas markets: Benrath, later the old town (content/market/places.json of the region). */
  xmas: PLAYER,
  /** The Japan day on the Rhine promenade: tents, drums, fireworks (src/game/events/japan-day/); needs `calendar`. Off until the owner has seen it. */
  japanDay: false,
  /** Carnival: the opening on the market square on 11 November and the Monday parade (src/game/events/carnival/). */
  carnival: PLAYER,
  /** The casemates: the river wall below the promenade with its vaulted bars, stairs, quay and ship (src/world/riverside/). */
  riverside: PLAYER,
  /** The children's cartwheel contest on the quay in June (src/game/events/cartwheel/); needs `riverside`. */
  cartwheel: false, // not approved yet
  /** The fish market below the concert hall on eight Sundays a year (src/game/events/fishmarket/). */
  fishmarket: false, // not approved yet
  /** The white lady of the castle tower, on two nights a year (src/game/events/ghost/). */
  ghost: false, // not approved yet
  /** Breweries, serving windows and pub lanes of the old town, ordering there, and the round through all of them (src/game/events/pubs/). */
  pubs: false,
  /** The rock concert in the arena (src/game/events/concert/). Off until the owner has seen it and the way in is there. */
  concert: false,
  /** Raised platforms of the railway stations with boards, clocks, benches and lamps (src/world/stations/). */
  stations: PLAYER,
  /** Beside the railway tracks: signals, kilometre boards, cable troughs, litter, bushes and young birches (src/world/trackside/). */
  trackside: PLAYER,
  /** Ships on the Rhine: barges, white day-trip ships, party boats and their landing stages (src/water/ships/). Off: nobody has approved them yet. */
  ships: false,
  /** Weather that changes by itself, wet and snowy ground, rain, snow, fog (src/world/weather/). `?weather=<state>` starts with one. */
  weather: PLAYER,
  /** Police and pursuit (docs/dev/pursuit.md). */
  blaulicht: PLAYER,
  /** From three stars on being caught is an arrest: out of the car, hands on the roof, and hours later out of the nearest station on foot, the car on the pound (src/game/blaulicht/arrest.ts); needs `blaulicht`. */
  arrest: PLAYER,
  /** From four stars on the police shoot at tyres, never at people (src/game/blaulicht/shots.ts); needs `blaulicht`, and `crash` for the flat tyre. */
  tyreShots: PLAYER,
  /**
   * The free-roam game (src/game/street/): money, garage, dealers, races started at their place, stars. With it
   * police, traffic, weather and the larger world are on unless the address turns them off. Without it there is the plain world:
   * walking, one car, shops, bottles. For players only, like the other parts: node and most play tests run without it and ask with ?on=street.
   */
  street: PLAYER,
  /** Jobs of the free-roam game (src/game/street/jobs/): bringing food for pizza places and other kitchens; needs `street`. */
  jobDelivery: PLAYER,
  /** … the special delivery of some pizza places; needs `jobDelivery`. */
  jobSpecial: PLAYER,
  /** … driving a taxi from the ranks; needs `street`. */
  jobTaxi: PLAYER,
  /** People at the windows of buses, trams, trains and in the taxis of the traffic (src/game/street/passengers/crowd.ts); needs `traffic`. */
  passengers: PLAYER,
  /** … driving the ambulance from the hospitals; needs `street`. */
  jobAmbulance: PLAYER,
  /** … driving a bus line of 2005 (and a tram, once one can be driven); needs `street`. */
  jobLine: PLAYER,
  /** … driving the getaway van (src/game/street/flucht/); needs `street`, and `blaulicht` for its police. */
  jobFlucht: PLAYER,
  /** Races on the motorways (src/game/street/races/motorway.ts); needs `street` and a world that has them. Off until that world is served. */
  motorwayRaces: false,
  /** Camping by the Rhine and at Unterbacher See, and in the roof tent of the big off-roader (src/game/street/camp/); needs `street`. */
  camping: PLAYER,
  /** The camping estate: a second kind of the estate with a roof tent that pops up by key, for sale and standing by two camps
   *  (src/vehicles/camper/, src/game/street/camper.ts); the key and the stands need `street`. */
  camperTent: PLAYER,
  /** The inside of cars as one sees it from the seat: grain and relief of each stuff, light only as far as it comes through the
   *  windows, sunk dials, sewn wheel (src/vehicles/cabin-look/, src/player/inside/cabin-shapes.ts). Off until somebody has seen it. */
  cabinLook: false,
  /** Fishing at the water beside the camps, with an album (src/game/street/waterside/); needs `camping`. */
  fishing: PLAYER,
  /** Skipping stones at the same banks (src/game/street/waterside/); needs `camping`. */
  titschen: PLAYER,
  /** Four levels of races, the first one open at the start (src/game/street/career/); needs `street`. */
  career: PLAYER,
  /** On foot one wades into shallow water and swims in deep water; cars go under slowly and are pulled out (src/water/). Off: water is a slippery floor. */
  swimming: PLAYER,
  /** Motor boats at moorings on the Rhine, in the harbour and on the lakes, for anybody to take (src/water/moorings.ts). */
  motorBoats: PLAYER,
  /** Helicopters and small planes that stand ready in the city, for anybody to take (src/vehicles/air/stands.ts). */
  fliegen: PLAYER,
  /** The helicopter's way follows its nose in curves, and it pulls away and stops harder (`AGILE` in src/vehicles/helicopter.ts). */
  heliAgile: PLAYER,
  /** The camera behind the helicopter: farther back and wider when fast, looks down before a landing (src/vehicles/air/camera.ts). */
  heliCamera: PLAYER,
  /** The rotor's sound follows its work and slaps when sinking fast and in steep curves (src/vehicles/sounds.ts). */
  heliRotor: PLAYER,
  /** Dust, powder snow and spray under a rotor near the ground (src/vehicles/air/rotor-wind.ts). */
  rotorWind: PLAYER,
  /** The helicopter's winch: hooks parked cars and containers, carries them and sets them down (src/vehicles/air/winch.ts); needs `fliegen`. */
  winch: false,
  /** The current of the Rhine and the brooks: carries swimmers, boats and cars in the water (src/water/stream.ts). */
  current: PLAYER,
  /** On foot: ring a doorbell and be gone before somebody looks (src/game/street/streich/); needs `street` and the detailed houses. */
  klingelstreich: PLAYER,
  /** The downhill trail for bicycles in the wood above Gerresheim (src/game/trail/); needs `street`. Off until the owner has seen it. */
  trail: false,
  /** The paint shop "Zweiter Anstrich"; needs `blaulicht` too. */
  paintShop: PLAYER,
  /** The plate with the name of the district and quarter one comes into (src/ui/district/). */
  districtPlate: PLAYER,
  /** The camera behind the car lives: wider with speed, back under gas, closer under braking, lower when fast (src/player/chase.ts).
   *  Off by itself where the computer asks for reduced motion. */
  liveCamera: PLAYER,
  /** Views from closer by: near behind, over the bonnet, and from the driver's seat with live instruments; the pick is kept per kind of vehicle (src/player/inside/). */
  insideViews: PLAYER,
  /** The pilot's seat of the helicopter and the plane in the same round of views, with live instruments (src/player/inside/flight.ts); needs `airModels`. */
  airCockpits: PLAYER,
  /** Slides after the handbrake last longer and go further (LONG in src/player/car.ts). */
  longSlides: PLAYER,
  /** Tyre smoke, tyre marks, dust, and a denser spray on wet roads, in free roam and races (src/vehicles/tyre-effects.ts). */
  tyreEffects: PLAYER,
  /** Gear changes one hears, late under full gas and early without, and tyre sound that follows the slide (src/audio/world/rules.ts). */
  gearChanges: PLAYER,
  /** Kerbs: a knock of the camera, one thump per axle, a short rumble of the controller (src/player/kerbs.ts). */
  kerbs: PLAYER,
  /** The water near the eye shows its current, shallow edges, a line of foam and the banks mirrored in it (src/water/river-map.ts, src/world/surfaces.ts). */
  riverLook: PLAYER,
  /** Tidy borders between kinds of ground: edging stones and worn strips where paving meets green, soft broken blends between natural
   *  grounds (src/world/surfaces.ts, src/world/seams.ts). */
  cleanGround: PLAYER,
  /** Kerbs of single granite stones along a smooth line, a gutter of setts, paving worked out slab by slab, and small plants in the
   *  joints that hold up close by (src/world/kerbstones.ts, src/world/streets.ts, src/world/dressing/weed-plants.ts). */
  realPavements: PLAYER,
  /** The ground of streets laid even: small bumps of the survey go, pavements fall evenly to the kerb (src/world/levels.ts). Moves the solid ground too. */
  levelStreets: PLAYER,
  /** A paved drive from every garage and carport to the road (src/world/drives/); needs streetKit for what is kept off it. */
  garageDrives: PLAYER,
  /** Railings, fences, guard rails and gates near the eye throw shadows (src/world/barriers/layer.ts); needs `barriers`. */
  furnitureShadows: PLAYER,
  riverLevel: false, // the Rhine rises and falls by the calendar: floods, dry gravel (src/water/level/), docs/dev/river-level.md
  /** The dark under every vehicle worked out from its body and tyres instead of a painted patch (src/vehicles/shade.ts). */
  carShade: PLAYER,
  /** Paint and glass near the player's car mirror the real street, from a small picture drawn now and then (src/vehicles/surroundings.ts). Off: at dusk the car mirrors its own tail lights, and the frame time is not measured. */
  carReflection: false,
  /** The helicopter with a real hull, rotor head and cockpit (src/vehicles/models/heli/); off = the plain one. */
  airModels: PLAYER,
  /** The small plane with a rounded hull, a wing with a real section, doors and a furnished cabin (src/vehicles/models/aeroplane/). */
  planeModel: PLAYER,
  /** Dashboards, seats, door cards and lining (src/vehicles/cabin.ts), also in the cars and vans from files when they are driven (src/vehicles/file-cabins.ts); fittings in the bus. */
  carInteriors: PLAYER,
  /** Wheels with a tread, a deep rim and a vented brake disc (src/vehicles/rims.ts). */
  carRims: PLAYER,
  /** Trams with the paint, the mirroring windows and the lit windows of the buses (src/traffic/stock/view.ts). */
  tramLook: PLAYER,
  /** Car windows tinted and clear instead of grey (src/vehicles/paint.ts). */
  carGlass: PLAYER,
  /** A film of road dust on the paint, thick below and behind the wheels; among the traffic every car has its own share (src/vehicles/paint.ts). Off: it greys dark paint. */
  carDirt: false,
  /** The near cars of the traffic have the player's clear coat (src/traffic/view.ts). Off until its frame time is measured. */
  trafficCoat: false,
  /** Real jumps: a moment of slow motion, a side view, a plate with distance, air time and height, the best one per place, ten marked
   *  places, and the key "again" (G) that puts the car back before the ramp (src/game/street/stunts/); needs `street`.
   *  Slow motion and side view are off by themselves where the computer asks for reduced motion. */
  stuntJumps: PLAYER,
  /** Pictures of the town behind the start screen while it loads (src/ui/loading/). */
  loadingPictures: PLAYER,
  /** The key "again" also before a missed drift and to the start of a race. Off: nobody has seen it in the game yet. Needs `stuntJumps`. */
  againKey: false,
  /** Shows and measures what each picture costs, by system (docs/dev/perf.md). */
  perf: false,
};

export type SwitchName = keyof typeof DEFAULTS;

function fromAddress(key: 'on' | 'off' | 'only'): string[] {
  return (search?.get(key) ?? '').split(',').filter(Boolean);
}

/** A part that cannot work without another: turning the other off turns it off too, unless the address asks for it by name. */
const NEEDS: Partial<Record<SwitchName, SwitchName>> = { signs: 'streetKit', signals: 'streetKit', parkedCars: 'streetKit', graves: 'streetKit', unkraut: 'streetKit', graffiti: 'streetKit', posters: 'streetKit', gaerten: 'streetKit', paintShop: 'blaulicht', arrest: 'blaulicht', tyreShots: 'blaulicht', skyline: 'overview', dentPlace: 'clearDents', crashGlass: 'dentPlace', looseBumper: 'dentPlace', stuntJumps: 'street', trail: 'street', againKey: 'stuntJumps', winch: 'fliegen', airCockpits: 'airModels', railRide: 'rails', calendar: 'clock', japanDay: 'calendar' };

const state: Record<string, boolean> = { ...DEFAULTS };
if (search?.has('only')) for (const name of Object.keys(state)) state[name] = fromAddress('only').includes(name);
for (const name of fromAddress('on')) if (name in state) state[name] = true;
for (const name of fromAddress('off')) if (name in state) state[name] = false;
for (const [name, other] of Object.entries(NEEDS)) if (fromAddress('off').includes(other) && !fromAddress('on').includes(name)) state[name] = false;
// the free-roam game needs these four, also when a test asks for it alone with ?on=street
if (state.street && !search?.has('only')) for (const name of ['blaulicht', 'traffic', 'fullWorld', 'weather']) if (!fromAddress('off').includes(name)) state[name] = true;

/** True for a player and with `?as=player`: every part is on unless the address turns it off. */
export const asPlayer = PLAYER;

export const isOn = (name: SwitchName): boolean => state[name] === true;

/** For tests only. */
export function setSwitch(name: SwitchName, on: boolean): void {
  state[name] = on;
}

export const switchStates = (): Readonly<Record<string, boolean>> => ({ ...state });
