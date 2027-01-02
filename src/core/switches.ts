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
//
// A player can turn every part on and off in the start menu, "Einstellungen", "Bausteine": a new switch needs its German text in
// switch-texts.ts. His choices lie over the defaults, the address over his choices (switch-choice.ts).
import { readChoices, settle, type Address, type States } from './switch-choice';

const search = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
const PLAYER = !!search && (search.get('as') === 'player' || !(typeof navigator !== 'undefined' && navigator.webdriver));

const DEFAULTS = {
  /** Quiet zones round the remembrance boards: nothing scores or pays, radio and horn are silent (src/game/history/zone.ts). */
  quietPlaces: PLAYER,
  /** People models from the people pack for the player, the clique and the named people. */
  figures: PLAYER,
  /** The player chooses who to play, a woman, a man or a non-binary person: asked once at the start, changed in the settings (src/avatar/); needs `figures`. */
  chooseFigure: PLAYER,
  /** Passers-by on the pavements; cars, buses and bicycles stop for them (src/traffic/street.ts). */
  walkers: PLAYER,
  /** Moving cars, taxis, vans and buses. */
  traffic: PLAYER,
  /** Fuller colours and contrast by day; dusk and night stay as they are (src/world/day-grade.ts). */
  dayGrade: PLAYER,
  /** Clean twigs without speckles, lean, bark and colours that differ from plant to plant, uneven hedges (src/world/vegetation/variety.ts). */
  plantVariety: PLAYER,
  /** Hedges, evergreen shrubs and conifers in one family of greens, the olive of a lawn (`EVERGREEN` in src/world/season.ts). */
  greenFamily: PLAYER,
  /** Hedges and evergreen shrubs light down to the foot, clipped hedges with a flat top, straight sides and closed ends
   *  (src/world/vegetation/variety.ts, src/world/finer/plants.ts); needs `greenFamily`, `plantVariety` and `finerProps`. */
  clippedHedges: PLAYER,
  modelTrees: PLAYER,
  /** Cyclists on cycle ways and at the edge of the smaller streets (src/cyclists/); works with and without `traffic`. */
  cyclists: PLAYER,
  /** Traffic lights that change, for lamps, cars, bus and cyclists alike (src/signals/); the lamps need `streetKit`. */
  signals: PLAYER,
  /** Tram 701 and S-Bahn S6 on their real tracks (src/traffic/rails/); alone or together with `traffic`. */
  rails: PLAYER,
  /** The further lines of the railway: S1, S8, S28, S68 and RE5 beside the S6 and the RE1; needs `rails`. */
  railNetwork: PLAYER,
  /** Riding along in trams and trains as a passenger, from stop to stop (src/traffic/rails/ride/); needs `rails` and `street`. */
  railRide: PLAYER,
  /** Builds the shaders of everything at the end of loading, so that none is built while playing (src/core/warm.ts, docs/dev/warm-up.md). */
  warmUp: PLAYER,
  /** The game shows when the tiles under the player's feet stand; the rest of the surroundings comes in after (src/world/tiles/stream.ts). */
  quickStart: PLAYER,
  /** A tile that comes while playing shows its ground with the photo of the streets and is solid before streets and houses are built. */
  groundFirst: PLAYER,
  /** What comes into the world while playing goes to the graphics card a few megabytes per picture and shows when all of it is there (src/world/uploads/). */
  uploadQueue: PLAYER,
  /** Tiles come in light at speed and far away (baked streets, simple houses) and get their details when he is slow and near (src/world/tiles/level.ts). */
  lightTiles: PLAYER,
  /** The detailed models of the landmarks come shortly before they can be seen, the nearest first, and hardly any at speed (src/world/tiles/near-marks.ts). */
  landmarksBySight: PLAYER,
  /** Faster than 90 km/h the tiles on the way along the road come first, those left behind are given up (src/world/tiles/rules.ts, `COURSE`). */
  courseFirst: PLAYER,
  /** A tile that is being read or built is given up when he has passed it, by land, water or air, or has jumped away (src/world/give-up.ts). */
  giveUp: PLAYER,
  /** A fast car is slowed gently while the ground straight ahead of it is still being laid (src/world/tiles/rules.ts, `speedTowards`). Not yet tried in the game. */
  waitForGround: false,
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
  /** Railings at the moat, street lamps, hedges and shrubs modelled with Blender by script (src/world/finer/, tools/assets/finer/). */
  finerProps: PLAYER,
  /** Street furniture from the street kit instead of the simple shapes; light things fall over (src/world/dressing/). */
  streetKit: PLAYER,
  /** Marks and furniture of the streets stand where something causes them, a little crooked where people handle them (src/world/dressing/reasons/); needs `streetKit`. */
  streetReasons: PLAYER,
  /** Arrows on the lanes before junctions as the open map has them, by rule where it is silent (src/world/lane-arrows/). Off: the pattern of the baked world. */
  laneArrows: PLAYER,
  /** Official traffic signs, town signs, direction signs (src/world/dressing/place-signs.ts); needs streetKit. */
  signs: PLAYER,
  /** Stop signs with frame, name and lines at bus and tram stops (src/world/stops/); needs streetKit and signs. */
  stopSigns: PLAYER,
  /** The real departures of each stop on the timetable in its case (src/world/stops/board.ts); needs stopSigns. Off = grey bars. */
  stopTimetables: PLAYER,
  /** On foot in front of a timetable the action key shows it large (src/world/stops/view.ts); needs stopTimetables. */
  timetableView: PLAYER,
  /** A yellowed plastic film over the timetables one can stand in front of, on some with remains of stickers (src/world/stops/film.ts); needs stopTimetables. */
  timetableFilm: PLAYER,
  /** The timetable cases on the posts with frame, pane, lock and clamps (src/world/stops/case-look.ts); needs stopTimetables, and parkedCars for the material. */
  mouldedCases: PLAYER,
  /** The timetable of the stop on the board inside a modelled shelter too (src/world/stops/look.ts); needs stopTimetables and mouldedShelters. */
  shelterTimetables: PLAYER,
  /** Parked cars and bicycles; needs streetKit. */
  parkedCars: PLAYER,
  /** Lane lines by the German patterns: dense before junctions, solid before stop lines, dashed through at side streets
   *  (`Streets` in src/world/streets.ts, tools/bake/lane_lines.py). Off = the marks of the baked world. */
  lanePatterns: PLAYER,
  /** House bins modelled with Blender, body glossy black, the lid in the colour of the waste (src/world/dressing/bin-look.ts); needs parkedCars, whose material draws them. */
  mouldedBins: PLAYER,
  /** Traffic lights modelled with Blender: green housings with deep visors beside the post, patterned lamps (src/world/dressing/signal-look.ts); needs signals and parkedCars. */
  mouldedSignals: PLAYER,
  /** Posts of bus and tram stops as in Düsseldorf: framed board with name and lines, timetable (src/world/dressing/stop-look.ts); needs signs and parkedCars. */
  mouldedStops: PLAYER,
  /** Shelters of bus and tram stops and green litter bins modelled with Blender: glass with a line of dirt, four seat shells, one poster case, a tube light (src/world/dressing/shelter-look.ts); needs parkedCars, whose material draws them. */
  mouldedShelters: PLAYER,
  /** Backs, rails, clamps, posts and feet of traffic signs, street names and motorway signs modelled with Blender (src/world/dressing/sign-kit.ts); needs signs. */
  mouldedSigns: PLAYER,
  /** Signposts and route plates of the cycle network with the destinations of their place (src/world/dressing/cycle-signs.ts); needs signs. */
  cycleSigns: PLAYER,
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
  /** Farm fields from the region's field map: crops in rows, furrows, stubble and wheel tracks in winter, near and far
   *  (src/world/fields/); needs a world that loads by distance. */
  fields: PLAYER,
  /** Carports as models of six kinds, fitted to their plot, in place of the grey roofs on posts of the building data (src/world/carports/); needs streetKit. */
  carports: PLAYER,
  /** The free-roam game's time of day: a short day under changing skies, then evening and night (src/game/street/clock.ts).
   *  `?off=clock` gives the fixed day. */
  clock: PLAYER,
  /** Broadleaf trees without leaves, dull lawns and no flowers from 10 November to the end of March by the game's calendar
   *  (src/world/season.ts); needs `clock`. Off = green all year. */
  winterTrees: PLAYER,
  /** The player chooses the date or the season in the settings, and the town's dated events come on their day
   *  (src/game/calendar/, docs/contracts/calendar.md); needs `street` and `clock`. */
  calendar: PLAYER,
  /** The ski race and biathlon on the boulevard on its day in January (src/game/events/ski/); needs `calendar`. Not approved yet. */
  skiRace: PLAYER,
  /** The big map's own jump ("J: hierhin springen"). A player has the cheat that jumps to his way-point instead (src/cheats/extras.ts);
   *  the tests and looks keep this one, and `?on=mapJump` gives it back. */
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
  /** The kiosk built from boxes (`prop: "kiosk"` of a place, src/game/stands.ts), with who stands there and the shop; off = none of it (`withoutKiosks` in src/core/content.ts). */
  boxKiosk: !PLAYER,
  /** Recorded sounds of the world: steps, engine, tyres, horn. */
  worldSounds: true,
  /** Christmas markets: Benrath, later the old town (content/market/places.json of the region). */
  xmas: PLAYER,
  /** St Martin's procession from the quarter Paulsmühle to the palace on 10 November (src/game/events/feasts/martin.ts); needs `calendar`. */
  martin: PLAYER,
  /** The marksmen's fair before the palace of Benrath: bird shoot, and the parade with the king's coach (src/game/events/feasts/fair.ts); needs `calendar`. */
  fair: PLAYER,
  /** The Japan day on the Rhine promenade: tents, drums, fireworks (src/game/events/japan-day/); needs `calendar`. Off until the owner has seen it. */
  japanDay: PLAYER,
  /** Carnival: the opening on the market square on 11 November and the Monday parade (src/game/events/carnival/). */
  carnival: PLAYER,
  /** The small setts of the castle square and the quays in flat bows and one calm grey (src/world/riverside/look.ts). */
  calmSetts: PLAYER,
  /** The casemates: the river wall below the promenade with its vaulted bars, stairs, quay and ship (src/world/riverside/). */
  riverside: PLAYER,
  /** Long-term campers at the Unterbach lake: caravans, gardens, people on both camp sites (src/world/campers/). */
  campers: PLAYER,
  /** The avenue with its moat: shop fronts, the department store with its Christmas windows, the Triton fountain, the house on the square (src/world/boulevard/). */
  boulevard: PLAYER, // not approved yet
  /** The wide steps at the castle square in long grey blocks, their side walls in broken tiles (src/world/riverside/build.ts). */
  castleSteps: PLAYER,
  /** House fronts designed one by one for a street: storeys, windows, ground floors, lettering (src/world/street-fronts/). */
  streetFronts: PLAYER,
  /** A street with a canal down its middle: banks, bridges, rows of trees, paving (src/world/canal-street/). */
  canalStreet: PLAYER, // not approved yet
  /** A shopping arcade with a glass tower and a way through (src/world/arcade-house/). */
  arcadeHouse: PLAYER, // not approved yet
  /** Shop fronts by rule along a street: ground floors, lettering, lanterns, boards (src/world/shop-rows/). */
  shopRows: PLAYER,
  /** Single houses with a model of their own in place of the baked one, with their front garden (src/world/house-models/). */
  houseModels: PLAYER,
  /** The children's cartwheel contest on the quay in June (src/game/events/cartwheel/); needs `riverside`. */
  cartwheel: PLAYER, // not approved yet
  /** The fish market below the concert hall on eight Sundays a year (src/game/events/fishmarket/). */
  fishmarket: PLAYER, // not approved yet
  /** The big fair on the Oberkassel meadows in July: big wheel, rides, booths to use (src/game/events/funfair/); needs `calendar`. */
  funfair: PLAYER, // not seen by the owner yet
  /** The white lady of the castle tower, on two nights a year (src/game/events/ghost/). */
  ghost: PLAYER, // not approved yet
  /** Breweries, serving windows and pub lanes of the old town, ordering there, and the round through all of them (src/game/events/pubs/). */
  pubs: PLAYER,
  /** Boards with the town's history, to be read on foot (src/game/history/). Off until the owner has read the texts. */
  historyBoards: PLAYER,
  /** The rock concert in the arena (src/game/events/concert/). Off until the owner has seen it and the way in is there. */
  concert: PLAYER,
  /** Raised platforms of the railway stations with boards, clocks, benches and lamps (src/world/stations/). */
  stations: PLAYER,
  /** The main station: roofs over the tracks, platforms with their boards, the hall and the shops of the passage (src/world/main-station/); needs `stations` and `underground`. */
  mainStation: PLAYER,
  suttnerPlatz: PLAYER,
  /** The light rail below the town: stations to walk into, the tubes between them, and the U lines (src/world/underground/). */
  underground: PLAYER,
  /** Its stairs in the street: closed ones for stops without a hall, no car goes down, no pit and no wall of the map beside them (src/world/underground/); needs `underground`. */
  stairHeads: PLAYER,
  /** The floor of woods by the trees that stand there: moss, brambles, wood sorrel, young trees, dead wood, stumps, needles, and mushrooms in autumn (src/world/vegetation/floor/). */
  forestFloor: PLAYER,
  /** Openings in the paving round street trees: earth, stones or steel round it, tall grass, bent hoops against cars (src/world/dressing/pits/); needs `streetKit`. */
  treePits: PLAYER,
  /** Benrath station as it is today: canopies, stairs and lifts modelled with Blender by script (src/world/stations/benrath/); needs `stations`. */
  stationBenrath: PLAYER,
  /** Railway and tram tracks with their real shape: rails, sleepers, ballast, points; trams grooved in the street, in grass or on
   *  ballast by where they run (src/world/tracks/). */
  trackBed: PLAYER,
  /** Overhead line of the trams: contact and carrying wire over every track, span wires, arms and dark green masts, some with a street lamp (src/world/tram-wires/); needs `streetKit`. */
  tramWires: PLAYER,
  /** Overhead line of the railway where the map calls the track electrified: contact and carrying wire, lattice masts with arms, wires across wide fields of tracks (src/world/rail-wires/); needs `streetKit`. */
  railWires: PLAYER,
  /** Beside the railway tracks: signals, kilometre boards, cable troughs, litter, bushes and young birches (src/world/trackside/). */
  trackside: PLAYER,
  /** Ships on the Rhine: barges, white day-trip ships, party boats and their landing stages (src/water/ships/). Off: nobody has approved them yet. */
  ships: PLAYER,
  /** Weather that changes by itself, wet and snowy ground, rain, snow, fog (src/world/weather/). `?weather=<state>` starts with one. */
  weather: PLAYER,
  /** Police and pursuit (docs/dev/pursuit.md). */
  blaulicht: PLAYER,
  /** Horn and blue lights by the horn key in the ambulance, the fire engine and the patrol car; the traffic forms a lane (src/siren/). */
  siren: PLAYER,
  /** Bicycles at racks and fences can be taken (src/player/parked.ts); needs `street` and `parkedCars`. */
  parkedBikes: PLAYER,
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
  /** Races on the motorways (src/game/street/races/motorway.ts); needs `street` and a world that has them. */
  motorwayRaces: PLAYER,
  /** Camping by the Rhine and at Unterbacher See, and in the roof tent of the big off-roader (src/game/street/camp/); needs `street`. */
  camping: PLAYER,
  /** The camping estate: a second kind of the estate with a roof tent that pops up by key, for sale and standing by two camps
   *  (src/vehicles/camper/, src/game/street/camper.ts); the key and the stands need `street`. */
  camperTent: PLAYER,
  /** The special cars by the old roundhouse, locked, for anybody who dares (src/game/street/hall.ts); needs `street`. */
  hallCars: PLAYER,
  /** The inside of cars as one sees it from the seat: grain and relief of each stuff, light only as far as it comes through the
   *  windows, sunk dials, sewn wheel (src/vehicles/cabin-look/, src/player/inside/cabin-shapes.ts). */
  cabinLook: PLAYER,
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
  /** Amphibious cars at a few banks, for anybody to take: they drive into the water, swim and drive out again (src/vehicles/amphibian/, spray and wake src/water/wash/); needs `swimming`. */
  amphibian: PLAYER,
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
  /** Out of a plane in the air with a parachute; the plane flies home alone (src/vehicles/air/jump/); needs `fliegen`. */
  parachute: PLAYER,
  /** The helicopter's winch: hooks parked cars and containers, carries them and sets them down (src/vehicles/air/winch.ts); needs `fliegen`. */
  winch: false,
  /** The current of the Rhine and the brooks: carries swimmers, boats and cars in the water (src/water/stream.ts). */
  current: PLAYER,
  /** On foot: ring a doorbell and be gone before somebody looks (src/game/street/streich/); needs `street` and the detailed houses. */
  klingelstreich: PLAYER,
  /** The downhill trail for bicycles in the wood above Gerresheim (src/game/trail/); needs `street`. Off until the owner has seen it. */
  trail: PLAYER,
  /** The paint shop "Zweiter Anstrich"; needs `blaulicht` too. */
  paintShop: PLAYER,
  /** The plate with the name of the district and quarter one comes into (src/ui/district/). */
  districtPlate: PLAYER,
  /** The camera behind the car lives: wider with speed, back under gas, closer under braking, lower when fast (src/player/chase.ts).
   *  Off by itself where the computer asks for reduced motion. */
  liveCamera: PLAYER,
  /** Views from closer by: near behind, over the bonnet, and from the driver's seat with live instruments; the pick is kept per kind of vehicle (src/player/inside/). */
  insideViews: PLAYER,
  /** Inner and outer mirrors that show what is behind, seen from the driver's seat (src/player/inside/mirrors.ts); needs `insideViews`. */
  mirrors: PLAYER,
  /** Window panes are clear when somebody looks out of the driver's or pilot's seat; from outside they stay tinted (src/vehicles/paint.ts); needs `insideViews`. */
  clearPanes: PLAYER,
  /** By day cabins and cockpits are shown lighter to who sits in them, in warmer leather and panels (src/vehicles/cabin-look/surface.ts); needs `cabinLook`. */
  brightCabins: PLAYER,
  /** The pilot's seat of the helicopter and the plane in the same round of views, with live instruments (src/player/inside/flight.ts); needs `airModels`. */
  airCockpits: PLAYER,
  /** A jet stands beside the plane on the meadows at Lörick, for anybody to take (src/vehicles/air/jet.ts); needs `fliegen`. */
  jet: PLAYER,
  /** Slides after the handbrake last longer and go further (LONG in src/player/car.ts). */
  longSlides: PLAYER,
  /** Tyres and brakes of real road cars: less grip in bends, brakes that ask the ground (src/vehicles/road-feel/tyres.ts). Changes the feel for everybody: off until approved. */
  roadTyres: false,
  /** A kerb costs speed and throws the corner up (src/vehicles/road-feel/kerbs.ts). Changes the feel for everybody: off until approved. */
  roadKerbs: false,
  /** Tyre smoke, tyre marks, dust, and a denser spray on wet roads, in free roam and races (src/vehicles/tyre-effects.ts). */
  tyreEffects: PLAYER,
  /** Gear changes one hears, late under full gas and early without, and tyre sound that follows the slide (src/audio/world/rules.ts). */
  gearChanges: PLAYER,
  /** Kerbs: a knock of the camera, one thump per axle, a short rumble of the controller (src/player/kerbs.ts). */
  kerbs: PLAYER,
  /** The water near the eye shows its current, shallow edges, a line of foam and the banks mirrored in it (src/water/river-map.ts, src/world/surfaces.ts). */
  riverLook: PLAYER,
  /** Streams stay in their bed: where the ground climbs out of the water, a stony bank is drawn instead of water (src/water/over-level.ts, src/world/surfaces.ts). */
  waterBanks: PLAYER,
  riverLevel: PLAYER, // the Rhine rises and falls by the calendar: floods, dry gravel (src/water/level/), docs/dev/river-level.md
  /** Ponds mirror what stands at their bank and beyond it, not the water in between (src/world/surfaces.ts); needs `waterLevel`. */
  pondMirror: PLAYER,
  /** Tidy borders between kinds of ground: edging stones and worn strips where paving meets green, soft broken blends between natural
   *  grounds (src/world/surfaces.ts, src/world/seams.ts). */
  cleanGround: PLAYER,
  /** Pavements go on up to the plots, by the land register (src/world/street-land.ts); needs `realPavements` and `cleanGround`. */
  streetLand: PLAYER,
  /** Kerbs of single granite stones along a smooth line, a gutter of setts, paving worked out slab by slab, and small plants in the
   *  joints that hold up close by (src/world/kerbstones.ts, src/world/streets.ts, src/world/dressing/weed-plants.ts). */
  realPavements: PLAYER,
  /** The strip of lawn between walk and kerb is paved where people cross the street (src/world/mend/crossings.ts). Needs `cleanGround` and `realPavements`. */
  pavedCrossings: false,
  /** Pavements whose stones are known are laid in bands along their kerb (src/world/mend/known-paving.ts). Needs `cleanGround` and `realPavements`. */
  knownPaving: false,
  /** Paving and ground stand firm up to a railing beside water, on a wall, instead of sagging with the 2 m grid of the survey (src/world/railed-edge.ts). Needs `realPavements` and `oneRailing`. */
  railedEdges: false,
  /** Cycle paths in pavements as a band of dull red stones or asphalt, and the line of cycle lanes on the carriageway, where the map has them (src/world/cycle-paths/). Needs `realPavements`. */
  cyclePaths: false,
  /** The ground of streets laid even: small bumps of the survey go, pavements fall evenly to the kerb (src/world/levels.ts). Moves the solid ground too. */
  levelStreets: PLAYER,
  /** A paved drive from every garage and carport to the road (src/world/drives/); needs streetKit for what is kept off it. */
  garageDrives: PLAYER,
  /** Railings, fences, guard rails and gates near the eye throw shadows (src/world/barriers/layer.ts); needs `barriers`. */
  furnitureShadows: PLAYER,
  /** Fences, railings and garden gates with posts, caps and real rods, drawn only where a run closes something off
   *  (src/world/barriers/fences.ts, runs.ts); needs `barriers`. */
  realFences: PLAYER,
  /** Lawn, earth, gravel, paving and asphalt without a visible repeat: patches laid by chance, slow changes of tone and their causes
   *  (src/world/ground-variety.ts). */
  groundVariety: PLAYER,
  /** Every pond and stream has a level: a flat sheet with small waves fills its bed up to it (src/water/flat-water.ts, src/world/ground.ts, src/world/surfaces.ts); needs `waterBanks`. */
  waterLevel: PLAYER,
  /** A stream runs on inside its mapped banks where the survey saw a low bar of mud across it, instead of breaking up into puddles (src/water/flat-water.ts); needs `waterLevel`. */
  streamBeds: PLAYER,
  /** Small bridges are one thing: arch, walls down to the bank, parapets with pillars at their ends, setts in straight rows (src/world/bridge-kit/); in place of
   *  loose blocks, a flat underside and a bank wall and parapet that the building data has as houses. */
  bridgeKit: PLAYER,
  /** Small waters are calm and dark, rough only below sills and at the mouths of pipes; no pale line and no strip of gravel at the edge but a wet lip of earth; stone only where something causes it (src/world/calm-water.ts, src/water/bank-causes.ts); needs `waterLevel`. */
  calmWater: PLAYER,
  /** Tall grass, reeds and dry stalks along the water line of streams and ditches, leaves in still corners (src/water/bank-line.ts, src/world/streambank/); needs `waterLevel`. */
  bankPlants: PLAYER,
  /** A concrete wall with dark openings where a small water goes into a pipe or comes out of one (src/water/channel-ends.ts, src/world/channel-ends/); needs `waterLevel`. */
  channelEnds: false,
  /** Walls that hold back a bank have one calm top line and the tone of old damp stone (src/world/barriers/wall-top.ts). */
  evenWalls: PLAYER,
  /** Walls that the survey has among the buildings are drawn as walls with foot, plaster or brick and coping, at a landmark's gate with cornice, slate roof and banded piers,
   *  instead of blank grey slabs (src/world/free-walls/). */
  freeWalls: PLAYER,
  /** Free walls of bricks, stone or render are level and step down by whole courses, and a gate in a high wall hangs on two piers
   *  (src/world/barriers/plan.ts, wall-top.ts). */
  steppedWalls: PLAYER,
  /** Garden fences in straight runs that turn at corners and end at a wall, a fence, a gate or the pavement
   *  (src/world/dressing/gardens/ends.ts, src/world/barriers/runs.ts); needs `realFences` and `gaerten`. */
  straightFences: PLAYER,
  /** Beds of front gardens planted in groups with an evergreen frame and bare soil between, instead of rows (src/world/dressing/gardens/groups.ts); needs `gaerten`. */
  gardenGroups: false,
  /** Ponds stand at the height the survey saw of their surface and have a bed under it (src/water/flat-water.ts); needs `waterLevel`. */
  pondBeds: PLAYER,
  /** Ferns and ivy as bright as the lawn beside them, in damp groups away from paths; in winter most ferns are brown and flat or gone (src/world/vegetation/undergrowth.ts). */
  undergrowth: false,
  /** Puddles grow over minutes of rain, from the low spots and gutters outwards, and shrink slowly afterwards (src/world/weather/sim.ts). Off: in rain the wet gutters look as if snow lay in them. */
  puddlesGrow: false,
  /** Railings beside water, streets and paths and on stairs in one design and in whole runs (src/world/barriers/railings.ts); needs `barriers`. */
  oneRailing: PLAYER,
  /** The dark under every vehicle worked out from its body and tyres instead of a painted patch (src/vehicles/shade.ts). */
  carShade: PLAYER,
  /** The ground is darker close to what stands on it: posts, trunks, walls, house bases (src/world/ground-contact.ts). */
  groundContact: PLAYER,
  /** Paint and glass near the player's car mirror the real street, from a small picture drawn now and then (src/vehicles/surroundings.ts). Off: at dusk the car mirrors its own tail lights, and the frame time is not measured. */
  carReflection: false,
  /** The helicopter with a real hull, rotor head and cockpit (src/vehicles/models/heli/); off = the plain one. */
  airModels: PLAYER,
  /** The small plane with a rounded hull, a wing with a real section, doors and a furnished cabin (src/vehicles/models/aeroplane/). */
  planeModel: PLAYER,
  /** Dashboards, seats, door cards and lining (src/vehicles/cabin.ts), also in the cars and vans from files when they are driven (src/vehicles/file-cabins.ts); fittings in the bus. */
  carInteriors: PLAYER,
  /** The three hybrid prototypes recover energy while they slow down and get it back as a push; off = their engine alone (src/vehicles/hybrid/). */
  hybridDrive: PLAYER,
  /** Wheels with a tread, a deep rim and a vented brake disc (src/vehicles/rims.ts). */
  carRims: PLAYER,
  /** Road paint worn where the wheels run, and asphalt with wheel tracks, age, repairs and sealed cracks by rule (src/world/street-wear/). */
  markingWear: PLAYER,
  /** Trains, trams and light rail with voices worked out from speed, pull, curve and track, echo below the ground, doors, chime (src/traffic/rails/sound/). Off: two recorded loops. */
  trainSound: PLAYER,
  tramSparks: PLAYER,
  /** Driver's cabs of trams, light rail and S-Bahn from inside, with desk, lever, needles and lamps (src/traffic/rails/cabin/). Off: the driver looks out before the front. */
  trainCabs: PLAYER,
  /** Trams with the paint, the mirroring windows and the lit windows of the buses (src/traffic/stock/view.ts). */
  tramLook: PLAYER,
  /** Finer trams from a file: cut windows and doors one looks through, a cabin, bogies, roof gear, bellows that bend (src/traffic/stock/tram-models.ts). */
  tramModels: PLAYER,
  /** Car windows tinted and clear instead of grey (src/vehicles/paint.ts). */
  carGlass: PLAYER,
  /** A film of road dust on the paint, thick below and behind the wheels; among the traffic every car has its own share (src/vehicles/paint.ts). Off: it greys dark paint. */
  carDirt: false,
  /** Buses and trams get dirty with the weather: spray from wet roads, dried mud and drip lines, dust; each its own share (src/vehicles/grime/); needs `weather`. */
  vehicleGrime: PLAYER,
  /** The near cars of the traffic have the player's clear coat (src/traffic/view.ts). Off until its frame time is measured. */
  trafficCoat: false,
  /** Small birds fly up from shrubs and hedges when somebody walks through or a car passes close by (src/world/startled/). */
  startledBirds: PLAYER,
  /** Herds on meadows, farm animals, horses, deer, rabbits, dogs, water birds, crows and gulls (src/world/animals/). */
  animals: PLAYER,
  /** Real jumps: a moment of slow motion, a side view, a plate with distance, air time and height, the best one per place, ten marked
   *  places, and the key "again" (G) that puts the car back before the ramp (src/game/street/stunts/); needs `street`.
   *  Slow motion and side view are off by themselves where the computer asks for reduced motion. */
  stuntJumps: PLAYER,
  /** Pictures of the town behind the start screen while it loads (src/ui/loading/). */
  loadingPictures: PLAYER,
  /** Other faces, from generated pictures, on the detailed bodies of four townspeople (src/people/photo-faces.ts). */
  photoFaces: PLAYER,
  /** The key "again" also before a missed drift and to the start of a race. Off: nobody has seen it in the game yet. Needs `stuntJumps`. */
  againKey: false,
  /** The church on Kirchplatz as a model of its own, and the evening its roof burns (src/game/events/fire/); needs `calendar`. Off until the owner has looked at it. */
  churchFire: PLAYER,
  /** Clear air: glow only round the sun, lamps and glints, mixed in instead of added, on every quality setting; real blacks (src/world/glow.ts). Off: the old glow with its white veil. */
  clearView: PLAYER,
  /** On medium the scene is drawn by day with 32 bits of colour a pixel instead of 64, less for the graphics chip to move (src/world/look.ts, docs/dev/small-colours.md). */
  smallColours: PLAYER,
  /** Clouds with light and shade in them and the colours of the hour in the sky at dusk and dawn (src/vendor/ruhrside/sky/); needs `weather`. Off: the thin clouds of the sky's own shader. */
  fullClouds: PLAYER,
  /** Rain on vehicles: drops on paint and glass, water that runs down the flanks, other drops on the windscreen (src/world/weather/drops.ts); needs `weather`. */
  rainDrops: PLAYER,
  /** Puddles on level roads as well as in hollows, by day too (src/world/weather/shading.ts); needs `weather`. */
  flatPuddles: PLAYER,
  /** Below a roof or a tree the edge between wet and dry ground follows the outline, soft, instead of a ragged line (src/world/weather/shading.ts). */
  softWet: PLAYER,
  /** Fields, woods, towns and water to the horizon instead of haze at the end of the far view, windows and worn roofs on the far houses by day (src/world/overview/land.ts); needs `overview`. */
  farLand: PLAYER,
  /** The monument to Jan Wellem on the Marktplatz, modelled after photographs, in place of the rider in the town hall's model; the map's fence
   *  along its railing is not drawn a second time (src/world/landmark-finish.ts, barriers/own-railing.ts). */
  janWellem: PLAYER,
  /** The old town hall on the Marktplatz as a finer model after photographs (small-paned windows, stepped gables, tower, portal,
   *  flower boxes in summer) in place of the baked one (src/world/landmark-finish.ts). */
  townHall: PLAYER,
  /** The four lanterns round the monument on the Marktplatz as slim posts with a glass cage and a gilded crown, in place of the baked
   *  ones (src/world/landmark-finish.ts). */
  crownLanterns: PLAYER,
  /** The front lions of Schloss Benrath, modelled by hand, for the simple ones of the landmark model (src/world/statues.ts). Needs `streetKit`,
   *  whose shader they use. */
  statues: PLAYER,
  /** The figures in the garden of Schloss Benrath on their garland plinths, modelled by hand, for the simple ones of the landmark model
   *  (src/world/statues.ts). Needs `streetKit`, whose material they use. */
  gardenFigures: PLAYER,
  /** House fronts with depth: socles, sills, bands, eaves, doors and garage doors as real geometry, windows in walls the bake left bare,
   *  colours that tell neighbours apart, weathering by maths (src/world/house-depth/). */
  deepFronts: PLAYER,
  /** Windows light up by the hour, by flat, room and shop, in warm and cool tones, with furnished rooms and curtains behind them (src/world/night/evening.ts). */
  eveningWindows: PLAYER,
  /** House fronts of the streets in the region's content/fronts/streets.json put together from layers: wall, ground floor, socle, cornice,
   *  windows, bands, shutters, door and dirt, chosen per house (src/world/fronts/). */
  houseFronts: PLAYER,
  /** Schloss Benrath: pale rose plaster, light stone steps and figures, stone edges at the pond and the lawns (src/world/landmark-finish.ts). */
  palaceLook: PLAYER,
  /** The light clock on the Rheinturm: lamps and red rings at the portholes of the real one, amber at the full minute, to be read from the bank and
   *  from half a kilometre (src/world/light-clock.ts, docs/dev/light-clock.md). Off: the lamps of the world as it was baked. */
  clockLamps: PLAYER,
  /** The Rheinturm as wide as the real one: shaft, bowl, glass, platforms and mast (src/world/landmark-finish.ts, docs/dev/light-clock.md). */
  towerForm: PLAYER,
  /** Water goes on under a bridge, where the picture from the air saw the deck and the ground was paving (src/world/water-under-bridges.ts), and no
   *  fence stands in water (src/world/barriers/over-water.ts). */
  bridgeWater: PLAYER,
  /** A brook goes on at one level below a small bridge whose ground is filled up in the survey, without a false sill,
   *  no brook is filled up wider than it is mapped (src/water/flat-water.ts), and the path over it is one piece (src/world/deck-on-fill.ts). */
  brookBridges: PLAYER,
  /** Small bridges over brooks are open below, with headwalls, instead of a dam (src/world/brook-crossings/, docs/dev/brook-crossings.md). */
  brookCrossings: PLAYER,
  /** Bushes on the banks of brooks under trees (src/water/brook-bushes.ts). */
  brookBushes: PLAYER,
  /** Footbridge decks that dip to the ground where three ways meet are level there (src/world/deck-level.ts, the region's content/bridges/levels.json). */
  deckLevels: PLAYER,
  /** Grass goes on over road tunnels, where the ground was asphalt (src/world/tunnel-lawn.ts). */
  tunnelLawn: PLAYER,
  /** Paved places drawn by hand from the air photo (src/world/laid-patches.ts, the region's content/ground/laid.json). */
  laidPatches: PLAYER,
  /** Paving that is red in the air photo has red stones (src/world/surfaces.ts). */
  redClinker: PLAYER,
  /** Bridges of the harbour built by the game instead of the bake (src/world/harbour-bridges/, docs/dev/harbour-bridges.md). */
  harbourBridges: PLAYER,
  /** Houses of the media harbour known by their fronts (src/world/harbour-houses/, docs/dev/harbour-houses.md). */
  harbourHouses: PLAYER,
  /** Schloss Benrath: steps without wall dirt, grey-brown slates, clean plaster, neutral stone. Needs `palaceLook`. */
  palaceTones: PLAYER,
  /** Schloss Benrath: the outside stairs near by as single worn stones (public/models/landmarks/schloss-steps.glb). Needs `palaceLook`. */
  palaceSteps: PLAYER,
  /** Schloss Benrath: the west gatehouse as a museum shop: open door, books, cards, tubs (public/models/landmarks/schloss-shop.glb). Needs `palaceLook`. */
  palaceShop: PLAYER,
  /** The playground in the park of Schloss Benrath: played-in sand in timber borders, swings, tower with slide (public/models/landmarks/schloss-playground.glb). Needs `palaceLook`. */
  parkPlayground: PLAYER,
  /** Schloss Benrath: level ground at the foot of the terrace, no baked path strips over the steps (src/world/mend/ground.ts). */
  palaceGround: PLAYER,
  /** The castle tower at the Burgplatz built anew after photos: cut stone, lantern with arches, porch in its true place (content/landmarks/finish.json). */
  castleTower: PLAYER,
  /** Finer bodies, wheels and glass for the cars of the vehicle pack (src/vehicles/bodies/). */
  ruhrsideCars: PLAYER,
  /** Car bodies drawn for this game in the place of files of the pack, first the player's estate (src/vehicles/own-bodies/). Off until the owner has seen them. */
  ownBodies: false,
  /** Floodlit landmarks get their light from lamps that stand somewhere: brightest low down, shade above ledges, a warm patch on the ground (src/world/floodlights.ts). */
  floodlightFromBelow: PLAYER,
  /** Cars that reach the end of an exit drive on in the town, and town cars drive up the entries (src/traffic/motorway/ramps.ts). */
  motorwayRamps: PLAYER,
  /** Exits and entries of the motorways that lead nowhere are shut by a works closure (src/world/closed-exits/). */
  closedExits: PLAYER,
  /** Walls and roofs of a row in calm colours: one roof family, at most two of plaster besides brick (src/world/house-families/). */
  houseFamilies: PLAYER,
  /** Hidden parts of the scene are left out when each picture looks for new meshes and works out where everything stands (src/world/shown-only.ts). */
  shownOnly: PLAYER,
  /** Shows and measures what each picture costs, by system (docs/dev/perf.md). */
  perf: false,
  /** Galvanised ladders on the quay walls that the player climbs out of the river and back down (src/ladders/, docs/dev/ladders.md); needs `riverside`. */
  ladders: PLAYER,
  /** Draws the view as a still picture with all the detail there is: `__game.photo()` (src/photo/, docs/dev/photo-mode.md). A tool for now. */
  photo: PLAYER,
};

export type SwitchName = keyof typeof DEFAULTS;

function fromAddress(key: 'on' | 'off' | 'only'): string[] {
  return (search?.get(key) ?? '').split(',').filter(Boolean);
}

/** A part that cannot work without another: turning the other off turns it off too, unless the address asks for it by name. */
const NEEDS: Partial<Record<SwitchName, SwitchName>> = { streetReasons: 'streetKit', chooseFigure: 'figures', ladders: 'riverside', stairHeads: 'underground', waitForGround: 'courseFirst', ruhrsideCars: 'carShade', mirrors: 'insideViews', clearPanes: 'insideViews', brightCabins: 'cabinLook', parachute: 'fliegen', fullClouds: 'weather', rainDrops: 'weather', flatPuddles: 'weather', farLand: 'overview', amphibian: 'swimming', signs: 'streetKit', signals: 'streetKit', parkedCars: 'streetKit', parkedBikes: 'parkedCars', mouldedBins: 'parkedCars', statues: 'streetKit', gardenFigures: 'streetKit', mouldedSignals: 'signals', mouldedStops: 'signs', stopTimetables: 'stopSigns', timetableView: 'stopTimetables', timetableFilm: 'stopTimetables', mouldedCases: 'stopTimetables', shelterTimetables: 'stopTimetables', mouldedSigns: 'signs', cycleSigns: 'signs', mouldedShelters: 'parkedCars', graves: 'streetKit', unkraut: 'streetKit', graffiti: 'streetKit', posters: 'streetKit', gaerten: 'streetKit', treePits: 'streetKit', tramWires: 'streetKit', railWires: 'streetKit', tramSparks: 'tramWires', paintShop: 'blaulicht', arrest: 'blaulicht', tyreShots: 'blaulicht', skyline: 'overview', dentPlace: 'clearDents', crashGlass: 'dentPlace', looseBumper: 'dentPlace', stuntJumps: 'street', trail: 'street', againKey: 'stuntJumps', winch: 'fliegen', jet: 'fliegen', airCockpits: 'airModels', railRide: 'rails', railNetwork: 'rails', calendar: 'clock', japanDay: 'calendar', funfair: 'calendar', skiRace: 'calendar', stationBenrath: 'stations', carports: 'streetKit' };

const ADDRESS: Address = { on: fromAddress('on'), off: fromAddress('off'), only: search?.has('only') ? fromAddress('only') : null };
/** With these choices of the page "Bausteine", after the next start. Only who plays has choices: node and a driven browser without `?as=player` ignore them. */
export const withChoices = (choices: Readonly<States>): States => settle(DEFAULTS, NEEDS, ADDRESS, PLAYER ? choices : {});
const state = withChoices(PLAYER ? readChoices(DEFAULTS) : {});

/** For the page "Bausteine" (src/ui/parts-page.ts). */
export const switchDefaults: Readonly<States> = DEFAULTS;
export const switchesAtStart: Readonly<States> = { ...state };
export const switchNeeds = (name: string): string | undefined => NEEDS[name as SwitchName];
/** The address decides about this one, whatever the player chose. */
export const fixedByAddress = (name: string): boolean => ADDRESS.only !== null || ADDRESS.on.includes(name) || ADDRESS.off.includes(name);

/** True for a player and with `?as=player`: every part is on unless the address turns it off. */
export const asPlayer = PLAYER;

export const isOn = (name: SwitchName): boolean => state[name] === true;

/** For tests only. */
export function setSwitch(name: SwitchName, on: boolean): void {
  state[name] = on;
}

export const switchStates = (): Readonly<Record<string, boolean>> => ({ ...state });
