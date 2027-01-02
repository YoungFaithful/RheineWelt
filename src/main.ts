// Integration: creates the parts, runs the loop, and offers the debug hook.
// Only the integrator edits this file (PLAN.md section 7, rule 9).
import * as THREE from 'three';
import { dataUrl } from './core/base';
import { limitFetch } from './core/fetch-limit';
import type { ActionName } from './core/actions';
import { hush } from './audio/mixer';
import { createRadio } from './audio/radio';
import { carsInFull, nearCars } from './world/near-cars';
import { WorldSounds } from './audio/world';
import { isOn, setSwitch, switchStates } from './core/switches';
import type { Manifest } from './core/types';
import { useHorn } from './player/horn';
import { Siren } from './siren';
import { SURFACE_CLASSES } from './world/surfaces';
import { createCrash } from './crash';
import { createCheats } from './cheats';
import { createDistrictPlate } from './ui/district/plate';
import { createPhone } from './ui/phone';
import { createStreichPlate } from './game/street/streich/plate';
import { createFade } from './ui/fade';
import { loadContent } from './core/content';
import { compassToHeading } from './core/coords';
import { createEvents } from './core/events';
import { trackExplored } from './core/explored';
import { REGION } from './core/region';
import { chooseStart, firstHome, groundIn } from './core/start';
import { Models } from './core/models';
import { SaveService } from './core/save';
import { readSettings, writeSettings } from './core/settings';
import { Steady } from './core/steady';
import { createGame } from './game';
import { doorFor } from './game/street/door';
import { createStunts } from './game/street/stunts';
import { clearTrail, createTrail } from './game/trail';
import type { ConcertEvening } from './game/events/concert/evening';
import { PeopleHour } from './people/hour';
import { EVENT_PARTS } from './game/events';
import { firePlace } from './game/events/fire/place';
import { createClosures } from './game/events/closures';
import { CLOSED_EXITS, ClosedExits } from './world/closed-exits';
import { FIRST } from './game/street/clock';
import { live as instruments } from './vehicles/instruments/live';
import type { Day, EventPart } from './game/calendar';
import { createWalkers } from './people/street';
import type { Walkers } from './people/walkers';
import { createCyclists, type Cyclists } from './cyclists';
import { createSignals, type SignalLights } from './signals';
import { createTraffic, type Traffic } from './traffic';
import { TramDriver } from './traffic/rails/drive';
import { Bus } from './traffic/bus';
import { Rider, either } from './traffic/rails/ride';
import { Coach } from './traffic/rails/ride/coach';
import { Cabins } from './traffic/rails/cabin';
import { stepStreet } from './traffic/street';
import { floorNear } from './player/floor';
import { FIXED_DT, G_BUILDING } from './player/physics';
import { Knocks } from './player/knock';
import { loadAmphibian } from './vehicles/amphibian/shape';
import { loadJet } from './vehicles/models/jet';
import { setPaintQuality } from './vehicles/paint';
import { shadeLight } from './vehicles/shade';
import { Surroundings } from './vehicles/surroundings';
import { Mirrors } from './player/inside/mirrors';
import { flooded, level, loadRiverLevel } from './water/level';
import { HighWater } from './water/level/high-water';
import { RiverMap } from './water/river-map';
import { TyreEffects } from './vehicles/tyre-effects';
import { Hoist } from './vehicles/air/hoist';
import { Jumps } from './vehicles/air/jump';
import { RotorWind } from './vehicles/air/rotor-wind';
import { ParkedCars, hornOfModel } from './player/parked';
import { DRESSING } from './world/dressing/switches';
import { TimetableView } from './world/stops/view';
import { Player } from './player/player';
import { createUi } from './ui';
import { createAvatar, fetchFigures } from './avatar';
import { Perf, perfPanel } from './perf';
import { ENGINE_TITLE, GAME_TITLE } from './core/title';
import { warmExamples, warmLater } from './core/warm';
import { peopleExamples } from './people/examples';
import { vehicleExamples } from './vehicles/examples';
import { letGo } from './vehicles/let-go';
import { createHandheld } from './photo/handheld';
import { PHOTO_DETAIL, PHOTO_VEHICLES, createPhoto, type PhotoOptions } from './photo';
import { VIEW_DISTANCE, createLook, type Quality, type TimeOfDay, type WarmUp } from './world/look';
import { Crowd, type Own } from './game/street/passengers/crowd';
import { campGround } from './game/street/camp/rules';
import { skiGround } from './game/events/ski/venues';
import { fireLight } from './world/night/fire-light';
import { Headlight } from './world/night/headlight';
import { dark, lampOn } from './world/night/dark';
import { Markets } from './world/market';
import type { Carnival } from './game/events/carnival';
import { Riverside } from './world/riverside';
import { Campers, clearPitches } from './world/campers';
import { keepFree as pitchGround } from './world/campers/rules';
import { Boulevard, keepFree as boulevardGround } from './world/boulevard';
import { ArcadeHouse } from './world/arcade-house';
import { HOUSE as ARCADE } from './world/arcade-house/plan';
import { CanalStreet } from './world/canal-street';
import { clear as canalClear, STREET as CANAL } from './world/canal-street/plan';
import { HarbourBridges } from './world/harbour-bridges';
import { HarbourHouses } from './world/harbour-houses';
import { instead as harbourHousesInstead } from './world/harbour-houses/plan';
import { clear as bridgesClear, PAVILION } from './world/harbour-bridges/plan';
import { StreetFronts } from './world/street-fronts';
import { ShopRows } from './world/shop-rows';
import { keepFree as shopGround } from './world/shop-rows/plan';
import { HouseModels } from './world/house-models';
import { HOUSES as houseModelPlaces, keepFree as houseModelGround } from './world/house-models/plan';
import { keepFree as streetFrontGround, skybridgeCarves } from './world/street-fronts/plan';
import { Openings } from './world/openings';
import { bedUnder } from './world/riverside/low-water';
import { lowQuay } from './world/riverside/square';
import { SquareBikes } from './world/square-bikes';
import { keepFree as riverGround } from './world/riverside/tile';
import { Pubs } from './game/events/pubs';
import { createHistory } from './game/history';
import { quietZones } from './game/history/zone';
import { peopleFor, tickPeople } from './world/market/people';
import { Stations } from './world/stations';
import { dig, keepFree as undergroundStairs, Underground } from './world/underground';
import { Lifts } from './world/underground/lifts';
import { clearRoof, keepFree as mainStationGround, MainStation } from './world/main-station';
import { clearHouses, keepFree as suttnerGround, SuttnerPlatz } from './world/suttner-platz';
import { Ships } from './water/ships';
import { Ladders } from './ladders';
import { Wash } from './water/wash';
import { keepFree as stationGround } from './world/stations/plan';
import { openings } from './world/stations/ways';
import { Trackside } from './world/trackside';
import { keepFree as marketGround, setMarketDay } from './world/market/plan';
import { setFieldSeason } from './world/fields/tiles';
import { followYear } from './world/season';
import { StartledBirds } from './world/startled';
import { Animals } from './world/animals';
import { World } from './world/world';
import { createWeather } from './world/weather';
import { STATES, type WeatherState } from './world/weather/states';

/** Milliseconds loading waits for models that others asked for, at most. */
const MODELS_LIMIT = 15_000;

/** How many windows are lit. */
async function boot(): Promise<void> {
  const canvas = document.getElementById('view') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  const events = createEvents();
  document.title = GAME_TITLE.startsWith(ENGINE_TITLE) ? GAME_TITLE : `${GAME_TITLE} – ${ENGINE_TITLE}`;
  const save = new SaveService();
  const content = loadContent();

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); // anti-aliasing happens in the look
  const scene = new THREE.Scene();
  const look = createLook(renderer, scene);
  look.resize(window.innerWidth, window.innerHeight);
  const weather = createWeather({ look, renderer, scene, events, save });
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.15, VIEW_DISTANCE * 5);
  camera.position.set(100, 80, -900);
  window.addEventListener('resize', () => {
    look.resize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  let started = false;
  let paused = false;
  /** Tests only: game time moves with `advance()` alone, whatever the drawing speed. */
  let held = false;
  let ready = false;
  /** Behind the start screen no picture is drawn now: it would build its shaders one by one, the browser does many side by side. */
  let warming = false;
  let warmed: (Omit<WarmUp, 'ms'> & { ms: Record<string, number> }) | null = null;
  let acc = 0;
  let last = performance.now();
  let frameMs = 0;
  let frames = 0;
  let cpuMs = 0;
  let freeCam: { pos: [number, number, number]; lookAt: [number, number, number] } | null = null;

  // Registered before Game and Interface, so a fresh start clears the save before they read it.
  events.on('game.start', ({ fresh }) => {
    if (!ready || started) return;
    if (fresh) save.clear();
    player.spawn(fresh);
    parked.restore();
    hoist?.restore();
    started = true;
    acc = 0;
    last = performance.now();
    player.input.requestLock();
  });
  events.on('game.paused', (p) => {
    paused = p.paused;
    acc = 0;
    last = performance.now();
    hush('pause', p.paused);
  });
  // effects and voices are silent whenever the game stands still: behind the title, in a tab nobody sees
  hush('title', true);
  events.on('game.start', () => hush('title', false));
  document.addEventListener('visibilitychange', () => hush('hidden', document.hidden));
  events.on('game.ready', () => (ready = true));

  trackExplored(events, save, () => content.place(content.config.startPlace), () => firstHome(content));

  // Picture quality: what the player picked in the pause menu, otherwise medium once the
  // world is on screen (it stays out of the save game, so "new game" does not forget it).
  const storedQuality = (): Quality | null => {
    const q = readSettings().quality;
    return q === 'low' || q === 'medium' || q === 'high' ? q : null;
  };
  const storeQuality = (q: Quality | null): void => writeSettings({ quality: q ?? undefined });
  // By itself the game starts with medium, every time; while playing it goes down and up again by the pictures
  // the player really gets (core/steady.ts). Only the player's own choice in the menu is remembered.
  let steady = new Steady();
  /** The level the game picked by itself; null = the player's own choice. */
  let picked: Quality | null = null;
  let qualityPending = true;
  let qualityFrom = 0;
  const settleQuality = (): void => {
    qualityPending = false;
    const q = storedQuality();
    steady = new Steady();
    look.setQuality(q ?? steady.level);
    picked = q ? null : look.quality;
    events.emit('quality.changed', { level: look.quality, auto: !q });
  };
  const keepSteady = (ms: number): void => {
    // `quality !== picked`: set by a test
    if (!started || paused || held || document.hidden || !picked || look.quality !== picked) return;
    if (navigator.webdriver && !isOn('perf')) return;
    if (!steady.add(ms, !!world.stream?.stats().coming)) return;
    picked = steady.level;
    look.setQuality(picked);
    events.emit('quality.changed', { level: picked, auto: true });
  };
  // the clock of the free-roam game or a cheat asks for day or night
  events.on('look.preset', ({ preset, clock, back }) => look.setPreset(clock || (back && game.street?.date()) ? null : preset));
  events.on('look.sun', (at) => look.setSun(at));
  events.on('look.night', ({ who, level }) => look.askNight(who, level));
  events.on('quality.changed', ({ level }) => setPaintQuality(level));
  events.on('quality.set', ({ level }) => {
    storeQuality(level === 'auto' ? null : level);
    settleQuality();
  });

  const models = new Models();
  await models.load();
  if (isOn('chooseFigure')) createAvatar({ events, save, models });
  if (isOn('amphibian')) await loadAmphibian();
  if (isOn('jet')) await loadJet();
  if (isOn('riverLevel')) await loadRiverLevel();
  if (level.now && isOn('riverside')) Object.assign(level.now.river, { dug: lowQuay, built: bedUnder() });
  const world = new World(scene, events, renderer, models);
  models.figures.groundAt = world.standAt;
  const player = await Player.create({ scene, camera, dom: canvas, events, save, content, groundAt: world.surfaceTop, floorAt: world.builtAt, gripAt: world.gripAt, weatherAt: (x, z, y) => weather.gripAt(x, z, y), clearOfWater: world.clearOfWater, roadLiftAt: world.roadLiftAt, secure: world.secure, speedFor: isOn('waitForGround') ? world.speedFor : undefined, isSolid: world.isSolid, builtAt: (x, z) => !world.stream || world.stream.tileAt(x, z) !== null, firmAt: (x, z) => !['water', 'unknown'].includes(SURFACE_CLASSES[world.surfaceAt(x, z)] ?? 'unknown'), waterShapes: () => world.mapTiles.flatMap((t) => t.water), models });
  world.solidTop = (x, z, below) => {
    const from = below ?? (world.groundAt(x, z) ?? 0) + 100;
    const down = player.physics.castRay(x, from, z, 0, -1, 0, 120, G_BUILDING);
    return down === null ? null : from - down;
  };
  weather.attach({ world, player });
  const wash = isOn('amphibian') ? new Wash({ scene, camera, renderer, water: () => player.waters() }) : null;
  const rotorWind = isOn('rotorWind') ? new RotorWind({ scene, world, player, weather, share: () => (look.quality === 'low' ? 0.5 : 1) }) : null;
  const tyres = isOn('tyreEffects') ? new TyreEffects({ scene, world, player, weather, share: () => (look.quality === 'low' ? 0.5 : 1) }) : null;
  const markets = isOn('xmas') ? new Markets(scene, world, player.physics, 8, peopleFor(scene, models.figures, world.night), () => ({ ...player.getPosition(), r: player.mode === 'foot' ? 0.55 : 1.6 + Math.min(3, Math.abs(player.getSpeed()) * 0.3) })) : null;
  markets?.onPhotos(events);
  const riverside = isOn('riverside') ? new Riverside(scene, world, player.physics, models.figures, () => {
    const date = game.street?.date();
    return { month: date?.month ?? 6, hour: date ? date.hour + date.minute / 60 : lampOn(0.5) ? 21 : 15, rain: ['rain', 'storm', 'snow'].includes(weather.getWeather().state) };
  }) : null;
  const boulevard = isOn('boulevard') ? new Boulevard(scene, world, player.physics, models.figures, () => {
    const date = game.street?.date();
    return { month: date?.month ?? 12, hour: date ? date.hour + date.minute / 60 : lampOn(0.5) ? 18 : 14, rain: ['rain', 'storm'].includes(weather.getWeather().state) };
  }) : null;
  const canalStreet = isOn('canalStreet') ? new CanalStreet(scene, world, player.physics) : null;
  const harbourBridges = isOn('harbourBridges') ? new HarbourBridges(scene, world, player.physics) : null;
  const harbourHouses = isOn('harbourHouses') ? new HarbourHouses(scene, world, player.physics) : null;
  const arcadeHouse = isOn('arcadeHouse') ? new ArcadeHouse(scene, world, player.physics) : null;
  const houseModels = isOn('houseModels') ? new HouseModels(scene, world, player.physics, Math.min(8, renderer.capabilities.getMaxAnisotropy())) : null;
  const streetFronts = isOn('streetFronts') ? new StreetFronts(scene, world, player.physics) : null;
  const shopRows = isOn('shopRows') ? new ShopRows(scene, world, player.physics) : null;
  const stations = isOn('stations') ? new Stations(scene, world, player.physics) : null;
  const underground = isOn('underground') ? new Underground(scene, world, player.physics, 4, models.figures) : null;
  const mainStation = isOn('mainStation') && stations && underground ? new MainStation(scene, world, player.physics, 4, models.figures) : null;
  const suttnerPlatz = isOn('suttnerPlatz') && underground ? new SuttnerPlatz(scene, world, player.physics, 4, models.figures) : null;
  const trackside = isOn('trackside') ? new Trackside(scene, world, player.physics) : null;
  let knocks: Knocks | null = null;
  const parked = new ParkedCars({ physics: player.physics, dressing: () => world.dressing, knocks: () => knocks, save, others: riverside && isOn('parkedBikes') ? new SquareBikes(riverside) : null });
  const hoist = isOn('winch') ? new Hoist({ scene, events, player, parked, save, world, ground: (x, z, y) => SURFACE_CLASSES[world.surfaceAt(x, z, y)] ?? 'unknown', people: (x, z, r) => traffic?.people(x, z, r).length ?? 0 }) : null;
  player.hoist = hoist;
  const jumps = isOn('parachute') ? new Jumps({ scene, events, player, land: { physics: player.physics, groundAt: world.surfaceTop, bounds: () => world.bounds, isWater: (x, z) => SURFACE_CLASSES[world.surfaceAt(x, z)] === 'water' } }) : null;
  player.jumps = jumps;
  const game = createGame({ scene, events, world, player, save, content, models, audio: () => ({ desk: radio.desk }), weather: () => weather.getWeather() });
  const ui = createUi({ root: uiRoot, events, save, world, intro: () => content.config.intro ?? REGION.texts.intro, street: () => game.street?.overview() ?? null, career: () => game.street?.career ?? null, calendar: () => game.calendar, cheats: () => cheats, fetchFigures: () => fetchFigures(models) });
  const stunts = createStunts({ scene, events, root: uiRoot, world, player, save, street: game.street, prompts: ui.prompts, tellMarks: game.tellMarks });
  if (stunts) game.moreMarks.push(() => stunts.marks());
  const trail = createTrail({ scene, events, root: uiRoot, world, player, save, prompts: ui.prompts, weather, anisotropy: 8, streets: { close: (id, s) => closures.close(id, s), open: (id) => closures.open(id) }, busy: () => player.frozen || game.street?.racing === true, season: () => game.calendar?.season() ?? null });
  if (trail) {
    game.moreActions.push((e) => trail.action(e));
    game.moreMarks.push(() => trail.marks());
    game.hideWay.push(() => trail.riding);
    game.tellMarks();
  }
  const pubs = isOn('pubs') ? new Pubs({ scene, camera, events, world, player, models, save, root: uiRoot, quality: () => look.quality, date: () => game.street?.date() ?? null, calendar: () => game.calendar, openList: game.openList, closeList: game.closeList, pay: game.cheat.money, tellMarks: game.tellMarks, people: peopleFor(scene, models.figures, world.night) }) : null;
  if (pubs) game.moreMarks.push(() => pubs.marks()), game.moreActions.push((e) => pubs.action(e));
  const history = createHistory({ scene, events, world, player, save, openList: game.openList, closeList: game.closeList, earn: game.earn, tellMarks: game.tellMarks });
  const hushPlaces = quietZones(events);
  if (history) game.moreMarks.push(() => history.marks()), game.moreActions.push((e) => history.action(e));
  if (underground) {
    const lifts = (underground.lifts = new Lifts(player, { standAt: world.standAt, openList: game.openList, closeList: game.closeList }));
    game.moreActions.push((e) => lifts.action(e));
  }
  createFade(events, uiRoot);
  if (isOn('districtPlate')) createDistrictPlate(events, uiRoot).catch((e: unknown) => console.warn('districts: no names,', e));
  if (isOn('klingelstreich')) createStreichPlate(events, uiRoot);
  const radio = createRadio(events, uiRoot); // after the interface: it adds a section to the pause menu
  const career = game.street?.career;
  if (career) {
    const phone = createPhone({
      events, root: uiRoot, prompts: ui.prompts, calendar: () => game.calendar, inbox: career.phone, desk: () => radio.desk, openList: game.openList, closeList: game.closeList,
      busy: () => player.frozen || (game.street!.racing && !career.phone.inJob),
      more: (list) => (history ? [history.phoneRow(list)] : []),
    });
    // a thumb pressed too hard on the stick while driving takes nothing out, unless there is something to read
    player.input.onAction('phone', () => (player.input.device === 'pad' && Math.abs(player.getSpeed()) > 3 && !career.phone.unread ? undefined : phone.toggle()));
    game.bagRows.push(phone.row);
  }
  const peopleHour = new PeopleHour();
  if (isOn('campers')) clearPitches(); // before the world is loaded
  const campers = isOn('campers') ? new Campers(scene, world, player.physics, models.figures, () => ({ month: game.street?.date()?.month ?? 6, hour: peopleHour.now, rain: ['rain', 'storm', 'snow'].includes(weather.getWeather().state) })) : null;
  events.on('look.preset', (e) => peopleHour.ask(e));
  let walkers: Walkers | null = null;
  if (isOn('walkers')) {
    events.on('area.ready', () => {
      walkers = createWalkers({ scene, camera, figures: models.figures, world, player, quality: () => look.quality, standing: () => game.standing(), struck: (x, z) => events.emit('deed.done', { deed: 'mensch', x, z }) });
      game.street?.jobs.people(walkers);
    });
  }
  const siren = isOn('siren') ? new Siren(player, events) : null;
  let signals: SignalLights | null = null;
  // people wait for a siren everywhere, and for the traffic lights where there are some
  if (siren) events.on('area.ready', () => walkers?.setLights((x, z) => (siren.comes(x, z) ? false : null)));
  if (isOn('signals')) {
    events.on('area.ready', () => {
      const { plan } = (signals = createSignals({ scene, world, player }));
      walkers?.setLights((x, z, dx, dz) => siren?.comes(x, z) ? false : plan.walkAcross(x, z, dx, dz));
    });
  }
  let traffic: Traffic | null = null;
  const crowd = isOn('passengers') && isOn('traffic') ? new Crowd(scene, models.figures, world.roadLiftAt) : null;
  const coach = isOn('rails') ? new Coach(scene, world.night, 4) : null;
  const cabins = isOn('rails') && isOn('trainCabs') ? new Cabins(scene, world.night, 4, coach, () => underground?.below ?? false) : null;
  const tram = isOn('rails') ? new TramDriver(player, events, { trains: () => traffic?.trains() ?? [], trackOf: (t) => traffic?.trackOf(t) ?? null, turn: (t) => traffic?.turn(t) ?? null, ground: world.standAt, sound: (id, rate) => traffic?.railShot(id, 0.8, rate) }, uiRoot, cabins) : null;
  const rider = tram && isOn('railRide') ? new Rider(player, events, {
    vehicles: () => traffic?.ride.vehicles() ?? [], ground: world.standAt, ahead: (v) => traffic?.ride.ahead(v) ?? [], bring: (v, stop) => traffic?.ride.bring(v, stop) ?? false,
    drive: (v) => (v instanceof Bus ? (game.street ? () => game.street!.takeBus(`traffic ${v.id}`) : null) : () => tram.take(v)),
    prepare: (at) => world.prepare([at]), ready: (x, z) => world.isLoaded(x, z), later: (hours) => game.street?.later(hours),
    openList: game.openList, closeList: game.closeList, bound: () => game.street?.bound() ?? null,
  }, uiRoot, coach) : null;
  const inRails = tram && rider ? either(tram, rider) : tram;
  /** Who rides with him on a line, for the picture. */
  const aboard = (): Own | null => {
    const people = game.street?.jobs.aboard()?.load;
    if (people === undefined) return null;
    if (tram?.driven()) return { people, tram: tram.cab.train ?? undefined };
    const { kind, vehicle } = player.drawn();
    return kind ? { people, bus: { kind, root: vehicle.root, body: vehicle.body } } : null;
  };
  if (tram && game.street) {
    game.street.setCab(inRails!);
    game.street.jobs.line('tram', tram.cab);
  }
  let cyclists: Cyclists | null = null;
  if (isOn('traffic') || isOn('rails') || isOn('cyclists')) {
    events.on('area.ready', () => {
      traffic = createTraffic({ scene, camera, world, base: isOn('fullWorld') ? dataUrl('/world-full') : dataUrl('/world'), player, models, quality: () => look.quality, cars: isOn('traffic'), closedExits: isOn('closedExits') ? CLOSED_EXITS : [], rails: isOn('rails'), cab: inRails, lights: signals?.plan ?? null, sounds: () => sounds?.pack ?? null });
      traffic.link({ events, walkers: () => walkers, riders: () => cyclists, patrol: () => game.police });
      if (siren) traffic.setSiren(() => siren.call());
      traffic.sim.onFright = (v) => {
        const [me, reach] = [player.getPosition(), 60];
        const d = Math.hypot(v.x - me.x, v.z - me.z);
        if (d < reach) sounds?.pack?.shot(hornOfModel(v.kind.id), 0.7 * (1 - d / reach) ** 1.5);
      };
      if (isOn('cyclists')) cyclists = createCyclists({ scene, camera, world, player, models, events, traffic, quality: () => look.quality, sounds: () => sounds?.pack ?? null });
      traffic.setPeople((x, z, r) => [...(walkers?.near(x, z, r) ?? []), ...(cyclists?.near(x, z, r) ?? [])]);
    });
    events.on('look.preset', ({ preset }) => traffic?.setNight(preset !== 'day'));
  }
  const ships = isOn('ships') ? new Ships({ scene, world, player, desk: () => radio.desk }) : null;
  const ladders = isOn('ladders') ? new Ladders({ scene, events, player, groundAt: world.surfaceTop }) : null;
  if (ladders) game.moreActions.push((key) => ladders.action(key));
  /** One step of the streets; the people go by the game's clock and the weather. */
  const stepOutside = (dt: number): void => {
    const date = game.street?.date();
    peopleHour.follow(date ? date.hour + date.minute / 60 : null, game.street?.holdsHour ?? false);
    const wish = weather.people();
    walkers?.setDay(peopleHour.now, wish.hurry);
    cyclists?.setDay(peopleHour.now, wish.cyclists);
    siren?.update(dt);
    stepStreet(dt, player.getPosition(), { walkers, signals, traffic, cyclists, patrol: game.police });
  };
  const sounds = isOn('worldSounds') ? new WorldSounds(() => radio.desk, events, (x, z, y) => SURFACE_CLASSES[world.surfaceAt(x, z, y)] ?? 'unknown') : null;
  player.gearing = () => sounds?.gearing() ?? null;
  instruments.air = () => {
    const now = game.street?.date();
    return { hour: now ? now.hour + now.minute / 60 : FIRST.hour, degrees: weather.getWeather().temperature };
  };
  const birds = isOn('startledBirds') ? new StartledBirds({
    scene, leaves: (x, z, r) => player.physics.foliage.near(x, z, r), dark: () => lampOn(0.5) > 0.5, sound: (id, gain, rate) => sounds?.pack?.shot(id, gain, rate), cars: (x, z, r) => traffic?.near(x, z, r) ?? [],
    me: () => (player.flying || player.driven()?.group === 'boat' ? null : { ...(player.mode === 'foot' && player.walker ? player.walker.curr : player.getPosition()), speed: Math.abs(player.getSpeed()), car: player.mode === 'car' }),
    prepare: () => (void sounds?.pack?.load('pigeons_take_off'), !!sounds?.pack),
    wall: (p, heading, most) => player.physics.castRay(p.x, p.y, p.z, -Math.sin(heading) * 0.93, 0.36, -Math.cos(heading) * 0.93, most, G_BUILDING),
    ground: (x, y, z) => (SURFACE_CLASSES[world.surfaceAt(x, z, y)] === 'water' ? null : floorNear(player.physics, x, z, y, 1.2, 1.2)), roof: (x, y, z) => { const d = player.physics.castRay(x, y + 70, z, 0, -1, 0, 70, G_BUILDING); return d === null ? null : y + 70 - d; },
  }) : null;
  const animals = isOn('animals') ? new Animals({
    scene, camera, world, physics: player.physics, quality: () => look.quality, walkers: () => walkers?.list ?? [], cars: (x, z, r) => traffic?.near(x, z, r) ?? [],
    date: () => { const d = game.street?.date() ?? FIRST; return { month: d.month, day: d.day, hour: peopleHour.now }; },
    me: () => {
      const p = player.mode === 'foot' && player.walker ? player.walker.curr : player.getPosition();
      const boat = player.driven()?.group === 'boat';
      return { x: p.x, y: p.y, z: p.z, speed: player.getSpeed(), car: player.mode === 'car' && !boat, flying: !!player.flying, boat: boat ? { x: p.x, z: p.z, heading: player.getHeading() + Math.PI, L: 7, B: 2.4, vx: -Math.sin(player.getHeading()) * player.getSpeed(), vz: -Math.cos(player.getHeading()) * player.getSpeed() } : null };
    },
  }) : null;
  if (animals) warmLater('animals', () => animals.ready);
  // in the free-roam game the garage and the dealer mend, and the mode itself tells the police
  const crash = createCrash({ scene, camera, root: uiRoot, events, world, player, models, traffic: () => traffic, sounds, ...(game.street ? { options: { repair: false, trouble: false, scale: 0.5, limp: true } } : {}) });
  if (sounds) useHorn(() => (tram?.driven() ? tram.cab.bell() : sounds.horn()));
  const cheats = createCheats({ events, root: uiRoot, player, world, game, save, content }); // after the interface as well
  sounds?.surround({ events, weather, tiles: () => world.mapTiles, yaw: () => player.cam.yaw, cars: () => traffic, below: () => underground?.below ?? false });
  weather.setAudio(() => (sounds?.ambient?.thunders ? null : radio.desk)); // the made thunder only until the recorded one is there
  game.street?.connect(doorFor(player, cheats, () => traffic, weather, crash, parked));
  // without the clock it stays the first day of the story: the trees of a held day are those of Christmas, not of June
  if (isOn('winterTrees')) followYear(events, () => game.street?.date() ?? FIRST, (date, bare) => world.setSeason(date, bare));
  weather.setDated((day) => game.calendar?.sky(day) ?? null);
  if (game.calendar) setMarketDay(game.calendar.today());
  events.on('calendar.day', ({ day }) => setMarketDay(day));
  const dressFields = (): void => setFieldSeason(game.calendar?.season() ?? 'winter');
  dressFields();
  events.on('game.start', dressFields);
  events.on('calendar.day', dressFields);
  // streets closed for events: traffic, ways and parked cars keep to the same list
  const closeStreets = (list: typeof closures.list): void => {
    traffic?.setClosed(list);
    player.roadNetwork?.setClosed?.(list.length ? (s) => list.some((c) => c.closes(s)) : null);
    const cleared = list.filter((c) => !c.parked);
    parked.keepAway(cleared.length ? (x, z) => cleared.some((c) => c.inside(x, z)) || (level.now?.water(x, z) ?? 0) > 0 : null);
    events.emit('streets.closed', { ids: list.map((c) => c.id) });
  };
  const closures = createClosures(() => world.mapTiles.flatMap((t) => t.roads), closeStreets);
  const closedExits = isOn('closedExits') ? new ClosedExits(scene) : null;
  if (closedExits) events.on('area.ready', () => closedExits.begin(player.roadNetwork, player.physics, closures.close));
  const highWater = level.now && flooded.roads ? new HighWater({
    scene, level: level.now, roads: flooded.roads, standAt: world.standAt, waters: () => player.waters(), closures,
    solid: (id, boxes) => player.addObstacles(id, boxes), clear: (test) => walkers?.clear(test),
    quay: (open) => riverside?.setQuay(open),
  }) : null;
  const eventParts: Record<string, EventPart> = {};
  for (const [name, p] of Object.entries(EVENT_PARTS)) {
    if (!isOn(p.switch)) continue;
    eventParts[name] = p.make({
      scene, camera, events, world, player, models, save, quality: () => look.quality, askNight: (who, level) => look.askNight(who, level), desk: () => radio.desk,
      actions: game.moreActions, pay: game.pay, earn: game.earn, goods: game.goods, openList: game.openList, closeList: game.closeList, walkers: () => walkers, markets: () => markets, streets: closures,
      keepOff: (who, rings, more) => (riverside?.keepOff(who, rings, more), boulevard?.keepOff(who, rings, more)),
      marks: game.moreMarks, calendar: () => game.calendar, bound: () => game.street?.bound() ?? null,
      jobs: () => game.street?.jobs ?? null, giveWay: (siren) => traffic?.giveWay(siren),
    });
    game.calendar?.register(name, closures.around(eventParts[name]));
  }
  // after all others: a timetable never takes the action key from an event at the same spot
  const timetable = isOn('timetableView') ? new TimetableView({ events, player, camera, stops: () => world.dressing?.timetables() ?? null, openList: game.openList, closeList: game.closeList }) : null;
  if (timetable) game.moreActions.push((key) => timetable.action(key));
  // the cheat "wischiwaschi" goes through the weathers, at once; with the switch `weather` off it keeps saying that nobody listens
  if (weather.enabled) {
    const kinds = (['clear', 'overcast', 'rain', 'storm', 'fog', 'snow'] as const).map((id) => ({ id, name: STATES[id].label }));
    cheats.extras.connectWeather({ kinds, current: () => weather.getWeather().state, set: (id) => weather.setWeather(id as WeatherState, { now: true }) });
  }

  /**
   * How much the world shows per quality setting: metres of fully detailed houses, and the
   * shares for plants and landmarks (see `World.detail`); `cars`: at most so many metres of cars in full (near-cars.ts).
   */
  const DETAIL = {
    low: { houses: 90, trees: 0.55, cars: 24, grass: 0.5, grassReach: 26, landmarks: 0.35, people: 0.6 },
    medium: { houses: 140, trees: 0.65, cars: 40, grass: 0.8, grassReach: 40, landmarks: 0.5, people: 0.85 },
    high: { houses: 220, trees: 1, cars: 60, grass: 1, grassReach: 60, landmarks: 1, people: 1.25 },
  };
  /** True while a photo is taken (src/photo/): the world then shows more than any quality setting. */
  let fullDetail = false;
  const headlight = new Headlight(scene);
  const surroundings = Surroundings.make(renderer, scene);
  const mirrors = Mirrors.make(look, renderer, scene);
  const riverMap = isOn('riverLook') ? new RiverMap(() => player.waters().painted) : null;
  level.now?.onChange.push(() => riverMap?.again());
  const draw = (dt = 1): void => {
    if (world.night.value !== dark.value) world.setNight(dark.value);
    const d = fullDetail ? PHOTO_DETAIL : DETAIL[look.quality];
    world.detailRange = d.houses;
    world.detail = d;
    nearCars.metres = carsInFull(camera.projectionMatrix.elements[5]!, renderer.domElement.height, d.cars);
    models.fine.update(camera.position);
    world.update(camera.position);
    if (level.now) {
      const d = game.street?.date();
      if (d) level.now.day({ month: d.month, day: d.day, hour: d.hour + d.minute / 60 });
      level.now.update();
      highWater?.update(started && !paused && !held && !game.still ? dt : 0, camera.position);
    }
    closedExits?.update(camera);
    if (started) riverMap?.update(camera.position);
    tickPeople(dt);
    pubs?.draw(camera.position, dt);
    markets?.update(camera.position, dt);
    riverside?.update(dt, camera);
    campers?.update(dt, camera, look.quality === 'low' ? 0.6 : 1);
    boulevard?.update(dt, camera);
    streetFronts?.update(camera.position);
    canalStreet?.update(camera.position);
    harbourBridges?.update(camera.position);
    harbourHouses?.update(camera.position);
    arcadeHouse?.update(camera.position);
    shopRows?.update(camera.position);
    houseModels?.update(camera.position);
    stations?.update(camera.position);
    underground?.update(camera.position, () => traffic?.tunnelRed() ?? null, dt);
    if (underground && !underground.trains && traffic) underground.trains = traffic.departures;
    mainStation?.update(camera.position, dt);
    suttnerPlatz?.update(camera.position);
    if (mainStation && !mainStation.trains && traffic) {
      mainStation.trains = traffic.departures;
      traffic.park(mainStation.parked);
    }
    trackside?.update(camera.position);
    trackside?.red(tram?.driven() ? tram.cab.redAhead() : []);
    ships?.update(camera);
    ladders?.update();
    if (game.calendar) game.calendar.draw();
    else for (const p of Object.values(eventParts)) p.draw?.(); // shown by hand, for pictures
    const drawn = Object.values(eventParts).map((p) => p.picture?.(started && !paused && !held && !game.still ? dt : 0, camera));
    models.figures.nearShare = d.people;
    models.figures.nearPixels = look.quality === 'high' && !qualityPending ? 1024 : 512;
    models.figures.beforeDraw(scene, camera);
    headlight.update(started ? player.driven() : null, lampOn(0.2) > 0.5, dt);
    camera.updateMatrixWorld();
    headlight.aim(camera);
    fireLight.aim(camera);
    shadeLight(weather.getWeather().sun);
    if (!warming) look.render(scene, camera);
    for (const after of drawn) after?.();
    const { figure, vehicle } = player.drawn();
    if (!warming) mirrors?.update(dt, started && !game.still ? player.mirrorSeat() : null, camera, (c) => {
      headlight.aim(c);
      fireLight.aim(c);
    });
    surroundings?.update(dt, started && look.quality !== 'low', player.getPosition(), [figure, vehicle.root, headlight.points.root]);
  };

  /** The electronic signs over the motorways follow the weather, and the traffic follows them. */
  const obey = (g: { id: string; line: number; from: number; to: number }, limit: number | null): void => {
    const sim = traffic?.motorway?.sim;
    const line = sim?.net.numbers.get(g.line);
    if (line !== undefined) sim!.setLimit(g.id, line, g.from, g.to, limit);
  };
  let lookedUp = 0;
  const stepDisplays = (dt: number): void => {
    if (!world.roadside || (lookedUp -= dt) > 0) return;
    lookedUp = 2;
    const signs = world.roadside.displays;
    if (!signs.onLimit.length) signs.onLimit.push(obey);
    signs.weather(weather.getWeather());
    for (const g of signs.list()) obey(g, signs.shown(g).limit); // the traffic's lanes may have come after the signs
  };

  let stood = false;
  /** Everything of one picture. */
  const picture = (dt: number): void => {
    player.updateInput(dt);
    if (game.still !== stood) {
      stood = game.still;
      acc = 0;
      hush('card', stood);
    }
    // in the middle of a jump everything runs slower for a moment
    if (started && !paused && !held && !game.still) dt *= stunts?.pace(dt) ?? 1;
    if (started && !paused && !held && !game.still) {
      acc += dt;
      let n = 0;
      while (acc >= FIXED_DT && n < 6) {
        ships?.step(FIXED_DT);
        player.fixedUpdate(FIXED_DT);
        if (!trail?.riding) stunts?.step(FIXED_DT); // the trail counts its jumps itself
        trail?.step(FIXED_DT);
        acc -= FIXED_DT;
        n++;
      }
      if (n === 6) acc = 0; // too slow to keep up: drop time instead of spiralling
      player.render(acc / FIXED_DT, dt);
      hoist?.render(acc / FIXED_DT);
      jumps?.update(dt);
      underground?.lifts?.tick(dt);
      game.update(dt);
      pubs?.update(dt);
      history?.update(dt);
      timetable?.update();
      hushPlaces(player.getPosition().x, player.getPosition().z);
      stunts?.update(dt);
      trail?.update(dt);
      crash?.update(dt);
      sounds?.update(dt, player.soundState());
      weather.update(dt);
      stepDisplays(dt);
      tyres?.update(dt);
      rotorWind?.update(dt);
      wash?.update(dt);
      birds?.update(dt);
      animals?.update(dt);
    }
    if (freeCam) {
      camera.position.set(...freeCam.pos);
      camera.lookAt(...freeCam.lookAt);
    }
    handheld?.update(dt);
    if (started && !paused && !held && !game.still) {
      const date = game.street?.date();
      if (date) traffic?.setHour(date.hour + date.minute / 60);
      stepOutside(dt);
    }
    signals?.draw(camera.position, dt);
    traffic?.draw(started && !paused && !game.still ? dt : 0);
    if (traffic) crowd?.update(traffic, camera, lampOn(0.2) > 0.5, aboard(), coach?.now);
    cyclists?.draw(started && !paused && !held && !game.still ? dt : 0);
    if (ready && qualityPending && !document.hidden && !photo?.busy) {
      // measured when the first tiles are in, not while they load (8 s at most)
      qualityFrom ||= performance.now();
      const coming = world.stream?.stats();
      if (!coming || (!coming.coming && !coming.missing) || performance.now() - qualityFrom > 8000) settleQuality();
    }
    draw(dt);
  };

  // What each picture costs, by system (switch `perf`). A new system gets one line here.
  const perf = isOn('perf') ? new Perf() : null;
  if (perf) {
    perf.watchDraws(renderer);
    events.on('area.ready', () => {
      perf.watch('player', player, 'updateInput', 'fixedUpdate', 'render');
      perf.watch('physics step', player.physics, 'step');
      perf.watch('game', game, 'update');
      perf.watch('sounds', sounds, 'update');
      if (ladders) perf.watch('ladders', ladders, 'update');
      perf.watch('weather', weather, 'update', 'draw');
      perf.watch('tyre effects', tyres, 'update');
      perf.watch('rotor wind', rotorWind, 'update');
      perf.watch('white water', wash, 'update');
      perf.watch('startled birds', birds, 'update');
      perf.watch('animals', animals, 'update');
      perf.watch('river map', riverMap, 'update');
      perf.watch('river level', level.now, 'update', 'day');
      perf.watch('high water', highWater, 'update');
      perf.watch('closed exits', closedExits, 'update');
      perf.watch('walkers', walkers, 'update');
      perf.watch('fine car bodies', models.fine, 'update');
      perf.watch('traffic', traffic, 'update', 'draw');
      perf.watch('driver cab', cabins, 'show');
      perf.watch('cyclists', cyclists, 'update', 'draw');
      perf.watch('signals', signals, 'update', 'draw');
      perf.watch('crash', crash, 'update');
      perf.watch('people', models.figures, 'beforeDraw');
      perf.watch('shader warm-up', look, 'warmUp');
      perf.watch('world', world, 'update');
      perf.watch('uploads', world.stream?.uploads, 'update');
      perf.watch('tile loading', world.stream, 'update');
      perf.watch('far view', world.overview, 'update');
      perf.watch('plants', world.vegetation, 'update');
      perf.watch('furniture', world.props, 'update');
      perf.watch('barriers', world.barriers, 'update');
      perf.watch('fields', world.fields, 'update');
      perf.watch('christmas markets', markets, 'update');
      perf.watch('riverside', riverside, 'update');
      perf.watch('campers', campers, 'update');
      perf.watch('boulevard', boulevard, 'update');
      perf.watch('street fronts', streetFronts, 'update');
      perf.watch('canalStreet', canalStreet, 'update');
      perf.watch('harbour bridges', harbourBridges, 'update');
      perf.watch('harbour houses', harbourHouses, 'update');
      perf.watch('arcadeHouse', arcadeHouse, 'update');
      perf.watch('shop rows', shopRows, 'update');
      perf.watch('house models', houseModels, 'update');
      perf.watch('pubs', pubs, 'update', 'draw');
      perf.watch('history boards', history, 'update');
      perf.watch('stations', stations, 'update');
      perf.watch('underground', underground, 'update');
      perf.watch('main station', mainStation, 'update');
      perf.watch('suttner platz', suttnerPlatz, 'update');
      perf.watch('trackside', trackside, 'update');
      perf.watch('trail', trail, 'step', 'update');
      perf.watch('ships', ships, 'step', 'update');
      for (const [name, part] of Object.entries(eventParts)) perf.watch(name, part, 'update', 'draw', 'picture');
      perf.watch('street kit', world.dressing, 'update');
      perf.watch('look', look, 'render');
      perf.watch('mirrors', mirrors, 'update');
      perf.watch('drawing', renderer, 'render');
    });
  }
  const showPerf = perf && perfPanel(perf, uiRoot);

  const photo = isOn('photo')
    ? createPhoto({
        renderer, scene, camera, look, events,
        arrange: () => {
          const was = held;
          held = true; // the game stands still, whether a test holds it or not
          picture(0);
          held = was;
        },
        detail: (on) => {
          fullDetail = on;
          traffic?.showFull(on ? PHOTO_VEHICLES : null);
          if (world.overview) world.overview.hurry = on;
        },
        hold: (on) => world.hold(on),
        loading: () => {
          const s = world.stream?.stats();
          return (!!s && (!!s.coming || !!s.going)) || !!world.stream?.markMissing || !!world.overview?.stats().pending;
        },
      })
    : null;

  /** The player's camera (key K). */
  const handheld = photo && createHandheld({ events, root: uiRoot, canvas, scene, camera, prompts: ui.prompts, photo, player, standAt: world.standAt });

  const frame = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    const gap = now - last;
    last = now;
    if (photo?.busy) return void requestAnimationFrame(frame);
    const from = performance.now();
    picture(dt);
    perf?.picture(performance.now() - from);
    showPerf?.(gap);
    keepSteady(gap);
    frameMs += (dt * 1000 - frameMs) * 0.05;
    cpuMs += (performance.now() - now - cpuMs) * 0.05;
    frames++;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // ---- debug hook: lets the automatic play-through drive the game without the mouse
  const hook = {
    events,
    world,
    player,
    game,
    /** The vehicle in use: its kind and `indicators`, the side lit at this moment ('left', 'right' or null), as outside and on the panel. */
    vehicle: () => player.inUse(),
    /** The people pack: every figure, and how many are drawn (`stats`). */
    figures: models.figures,
    /** People on the pavements (switch `walkers`), or null. */
    walkers: () => walkers,
    /** Traffic lights (switch `signals`), or null. */
    signals: () => signals,
    /** Moving traffic (switch `traffic`), or null. */
    traffic: () => traffic,
    /** Exits of the motorways that are closed (switch `closedExits`): how many are here and drawn, or null. */
    closedExits: () => closedExits?.state() ?? null,
    /** Streets closed for events: `close(id, streets)`, `open(id)`, `list` (docs/contracts/closed-streets.md). */
    closures,
    /** Cyclists (switch `cyclists`), or null. */
    cyclists: () => cyclists,
    content,
    save,
    radio,
    /** The world's recorded sounds (switch `worldSounds`): what is loaded, what plays. */
    sounds: () => sounds?.state() ?? null,
    switches: switchStates,
    /** Cheats: spawn vehicles, fly, jump … (docs/dev/cheats.md). */
    cheats,
    /** The maps: view, way-point and its route, what the radar shows and costs. */
    map: () => ui.mapState(),
    isReady: () => ready,
    /** What the warm-up at the end of loading did and took (switch `warmUp`), or null. */
    warmUp: () => warmed,
    models,
    /** Builds the shaders for these as well, as at the end of loading; `built` = how many were missing. */
    warmMore: (things: THREE.Object3D[]) => look.warmUp(scene, camera, things, () => undefined),
    scene,
    camera,
    /** States, grip, sight, forecast: src/world/weather/index.ts. */
    weather,
    /** Smoke, marks and dust of the player's tyres (switch `tyreEffects`), or null. */
    tyres: () => tyres?.state() ?? null,
    /** The winch (switch `winch`): what hangs on it, what is in reach, where the containers stand; or null. */
    winch: () => hoist?.state() ?? null,
    /** Dust and spray under the player's rotor (switch `rotorWind`), or null. */
    rotorWind: () => rotorWind?.state() ?? null,
    /** Spray, splash and wake of the amphibious car (switch `amphibian`), or null. */
    wash: () => wash?.state() ?? null,
    /** Birds that fly up from bushes (switch `startledBirds`), or null. */
    birds: () => birds?.state() ?? null,
    /** Herds, farm animals, dogs, water birds, crows and gulls (switch `animals`), or null. */
    animals: () => animals?.state() ?? null,
    /** The jump out of the plane (switch `parachute`): phase, height, how the last one ended; or null. */
    jumps: () => jumps?.state() ?? null,
    isStarted: () => started,
    /** Tests: stop the real-time simulation; only `advance()` moves game time (a slow machine cannot change the run). */
    holdTime: (on: boolean) => {
      held = on;
      acc = 0;
    },
    state: () => ({
      ready,
      started,
      paused,
      frames,
      frameMs,
      cpuMs,
      renderer: { ...renderer.info.render, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries, programs: renderer.info.programs?.length ?? 0, pixelRatio: renderer.getPixelRatio() },
      worldStats: world.stats,
      player: player.debugState(),
      game: game.debugState(),
    }),
    /** The date, the season and the town's events (switch `calendar`), or null. */
    calendar: () => game.calendar,
    /** Tests: goes to a day, and to an hour of it, at once; returns the date. The world follows with the next `advance`. */
    setDate: (day: Day, hour?: number) => {
      game.calendar?.force(day, hour);
      return game.street?.date() ?? null;
    },
    /** The level of the Rhine (switch `riverLevel`): `set('high' | 'low' | 'normal' | metres | null)`, null = by the calendar; `state()`; or null. */
    river: level.now,
    highWater,
    /** Christmas markets (switch `xmas`), or null. */
    markets,
    /** Carnival (switch `carnival`): `state()`; for pictures `show('opening' | 'parade', options)` and `hide()`; or null. */
    carnival: (eventParts.carnival as Carnival | undefined) ?? null,
    /** The casemates (switch `riverside`): `state()`, `bank`; or null. */
    riverside,
    /** The camp sites at the lake (switch `campers`): `state()`; or null. */
    campers,
    /** The avenue (switch `boulevard`): `state()`; or null. */
    boulevard,
    /** House fronts designed one by one (switch `streetFronts`): `state()`; or null. */
    streetFronts,
    /** Banks and bridges of the canal street (switch `canalStreet`): `state()`; or null. */
    canalStreet,
    /** Bridges of the harbour built by the game (switch `harbourBridges`): `state()`; or null. */
    harbourBridges,
    /** Houses of the media harbour built by the game (switch `harbourHouses`): `state()`; or null. */
    harbourHouses,
    /** The shopping arcade (switch `arcadeHouse`): `state()`; or null. */
    arcadeHouse,
    /** Shops by rule along a street (switch `shopRows`): `state()`; or null. */
    shopRows,
    /** Single houses with a model of their own (switch `houseModels`): `state()`; or null. */
    houseModels,
    /** Breweries and pub lanes (switch `pubs`), or null. */
    pubs,
    /** History boards (switch `historyBoards`), or null. */
    history,
    /** The timetable shown large (switch `timetableView`): `reading` = id of the stop or null; or null. */
    timetable,
    /** The concert in the arena (switch `concert`): `state()`, `hall()` = the hall for pictures (`setOn`, `seek`, `world(x, y, z)` from its frame); or null. */
    concert: (eventParts.concert as ConcertEvening | undefined) ?? null,
    /** The parts that show dated events, by name (src/game/events/index.ts). */
    eventParts,
    /** Platforms of the railway stations (switch `stations`), or null. */
    stations,
    /** The light-rail stations and tubes below the town (switch `underground`), or null. */
    underground,
    /** Roofs, platforms, hall and passage of the main station (switch `mainStation`): `state()`; or null. */
    mainStation,
    /** The square behind it (switch `suttnerPlatz`): `state()`; or null. */
    suttnerPlatz,
    /** Ships on the Rhine (switch `ships`), or null. */
    ships,
    /** Quay ladders (switch `ladders`): `state()`; or null. */
    ladders,
    /** Damage, the last blow and pushed cars (switch `crash`), or null. */
    crash: () => crash?.state() ?? null,
    /** Electronic signs over the motorways (src/world/motorway/displays.ts): `list()`, `set(id, limit | null | undefined, warning?)`. */
    displays: () => world.roadside?.displays ?? null,
    /** Other people's parked cars: `near(x, z, r)`, `take(id)`. */
    parked,
    /** What cars have knocked over; null when switched off. */
    knocks: (): ReturnType<Knocks['state']> | null => null,
    /** Start without the start screen. */
    start: (fresh = true) => events.emit('game.start', { fresh }),
    /** forward/right −1..1, run, jump, handbrake. Pass null to give the keyboard back. */
    setInput: (v: Parameters<Player['setVirtualInput']>[0]) => player.setVirtualInput(v),
    /** Any named action (src/core/actions.ts): 'interact', 'decline', 'recover', 'bag', 'menuUp', 'menuDown', 'fire' … */
    press: (what: ActionName) => player.input.trigger(what),
    /** Holds an action down or lets it go, e.g. hold('holdBreath', true). */
    hold: (what: ActionName, down: boolean) => player.input.setVirtualAction(what, down),
    /**
     * A simulated controller (standard layout: axes [left x, left y, right x, right y], buttons by
     * number), read exactly like a real one; null unplugs it. e.g. pad({ axes: [0, -1, 0, 0], buttons: { 0: 1 } })
     */
    pad: (p: Parameters<Player['input']['injectPad']>[0]) => player.input.injectPad(p),
    /** The device used last: 'keyboard' (and mouse) or 'pad'. */
    device: () => player.input.device,
    nearestRoad: world.nearestRoad,
    route: world.route,
    /** Heading in compass degrees (0 = north, 90 = east). */
    /** `nearY`: onto the floor nearest to that height (bridge deck, stair) instead of the terrain. */
    teleport: (x: number, z: number, compassDeg?: number, nearY?: number) => player.teleport(x, z, compassDeg === undefined ? undefined : compassToHeading(compassDeg), nearY),
    placeCar: (x: number, z: number, compassDeg = 0, nearY?: number) => player.placeCar(x, z, compassToHeading(compassDeg), nearY),
    setCamera: (o: { compassDeg?: number; pitch?: number; distance?: number; firstPerson?: boolean }) => {
      if (o.firstPerson !== undefined) player.setFirstPerson(o.firstPerson);
      if (o.compassDeg !== undefined) player.cam.yaw = compassToHeading(o.compassDeg);
      if (o.pitch !== undefined) player.cam.pitch = o.pitch;
      if (o.distance !== undefined) player.cam.distance = o.distance;
    },
    /** Run the simulation for some seconds at once, independent of the drawing speed. */
    advance: (seconds: number) => {
      if (!started || game.still) return;
      const steps = Math.round(seconds / FIXED_DT);
      for (let i = 0; i < steps; i++) {
        if (i % 2 === 0) player.updateInput(FIXED_DT * 2);
        ships?.step(FIXED_DT);
        player.fixedUpdate(FIXED_DT);
        if (!trail?.riding) stunts?.step(FIXED_DT); // the trail counts its jumps itself
        trail?.step(FIXED_DT);
        if (i % 2 === 1) {
          stunts?.pace(FIXED_DT * 2); // the camera's way only: `advance` counts in the game's own time
          player.render(1, FIXED_DT * 2);
          game.update(FIXED_DT * 2);
          pubs?.update(FIXED_DT * 2);
          underground?.lifts?.tick(FIXED_DT * 2);
          history?.update(FIXED_DT * 2);
          hushPlaces(player.getPosition().x, player.getPosition().z);
          stunts?.update(FIXED_DT * 2);
          trail?.update(FIXED_DT * 2);
          crash?.update(FIXED_DT * 2);
          if (freeCam) {
            camera.position.set(...freeCam.pos);
            camera.lookAt(...freeCam.lookAt);
          }
          stepOutside(FIXED_DT * 2);
          sounds?.update(FIXED_DT * 2, player.soundState());
          weather.update(FIXED_DT * 2);
          stepDisplays(FIXED_DT * 2);
          tyres?.update(FIXED_DT * 2);
          rotorWind?.update(FIXED_DT * 2);
          wash?.update(FIXED_DT * 2);
          birds?.update(FIXED_DT * 2);
          animals?.update(FIXED_DT * 2);
          jumps?.update(FIXED_DT * 2);
          ladders?.update();
        }
      }
      player.render(1, FIXED_DT);
      hoist?.render(1);
      game.update(FIXED_DT);
      pubs?.update(FIXED_DT);
      sounds?.update(FIXED_DT, player.soundState());
      if (freeCam) {
        camera.position.set(...freeCam.pos);
        camera.lookAt(...freeCam.lookAt);
      }
      signals?.draw(camera.position, 1);
      traffic?.draw(FIXED_DT);
      if (traffic) crowd?.update(traffic, camera, lampOn(0.2) > 0.5, aboard(), coach?.now);
      cyclists?.draw(FIXED_DT);
      draw();
    },
    /** Picture quality: device pixels per CSS pixel (1 = fast, 2 = sharp on a Retina screen). */
    setPixelRatio: (r: number) => look.setPixelRatio(r),
    /** Draws `n` pictures back to back and waits for the graphics card each time: ms per picture without any frame-rate cap. */
    benchRender: (n: number) => look.measure(scene, camera, n),
    /** The timing of the systems (switch `perf`), or null. */
    perf,
    /**
     * Whole pictures back to back, simulation included, without the frame-rate cap: milliseconds of script,
     * and until the graphics chip is done, of each one. Real time stands still meanwhile.
     */
    benchFrames: (n: number, dt = 1 / 60) => {
      const gl = renderer.getContext();
      const px = new Uint8Array(4);
      const was = held;
      held = false;
      const out: { script: number; all: number }[] = [];
      for (let i = 0; i < n; i++) {
        const from = performance.now();
        picture(dt);
        const script = performance.now() - from;
        perf?.picture(script);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        out.push({ script, all: performance.now() - from });
      }
      held = was;
      acc = 0;
      last = performance.now();
      return out;
    },
    /** The look: quality in use, resolution, shadows, what was measured at start. */
    look: () => look.stats(),
    /** What the mirror picture round the car costs (switch `carReflection`), or null. */
    surroundings: () => surroundings?.stats ?? null,
    /** What the car's mirrors cost (switch `mirrors`), or null. */
    mirrors: () => mirrors?.stats ?? null,
    crowd,
    /** Jumps: what is going on, the last one, the best ones. */
    stunts: () => stunts?.state() ?? null,
    /** The downhill trail (switch `trail`), or null. */
    trail: () => trail?.state() ?? null,
    /** Measuring only: the table of world detail per quality level; changes apply with the next picture. */
    detail: DETAIL,
    /** Measuring only: single values of the quality level in use, until the next setQuality. */
    trySpec: (part: Parameters<typeof look.trySpec>[0]) => look.trySpec(part),
    /** Measurements: the walks through the scene leave out what is hidden (switch `shownOnly`), or not. */
    shownOnly: (on: boolean) => look.shownOnly(on),
    setQuality: (q: Quality | 'auto') => events.emit('quality.set', { level: q }),
    setDebugView: (mode: 'final' | 'ao' | 'noao') => look.setDebugView(mode),
    /** Time of day for the look: 'day' | 'dusk' | 'night'. */
    setPreset: (p: TimeOfDay) => {
      look.setPreset(p, 'now');
      traffic?.setNight(p !== 'day');
      peopleHour.ask({ preset: p });
    },
    /** Takes a photo of the current view (switch `photo`, docs/dev/photo-mode.md). */
    photo: (o?: PhotoOptions) => (photo ? photo.take(o) : Promise.reject(new Error('photo: the switch `photo` is off (?on=photo)'))),
    /** The camera in the player's hand: out or not, where it is, the last file; null while the switch `photo` is off. */
    handheld: () => handheld?.state() ?? null,
    /** Fog off for pictures from far above. */
    setFog: (on: boolean) => look.setFog(on),
    /** Frame times in ms over the next `seconds` of real time, as drawn on this screen. */
    measureFrames: (seconds: number) =>
      new Promise<{ frames: number; meanMs: number; p95Ms: number; maxMs: number }>((resolve) => {
        const times: number[] = [];
        let prev = performance.now();
        const end = prev + seconds * 1000;
        const tick = (now: number): void => {
          times.push(now - prev);
          prev = now;
          if (now < end) requestAnimationFrame(tick);
          else {
            times.shift();
            times.sort((a, b) => a - b);
            const mean = times.reduce((a, b) => a + b, 0) / times.length;
            resolve({ frames: times.length, meanMs: mean, p95Ms: times[Math.floor(times.length * 0.95)] ?? 0, maxMs: times[times.length - 1] ?? 0 });
          }
        };
        requestAnimationFrame(tick);
      }),
    /** A free camera for pictures from above; null gives the camera back to the player. */
    freeCamera: (pos: [number, number, number] | null, lookAt: [number, number, number] = [0, 0, 0]) => {
      freeCam = pos ? { pos, lookAt } : null;
      if (freeCam) {
        camera.position.set(...freeCam.pos);
        camera.lookAt(...freeCam.lookAt);
      } else {
        player.render(1, 0, true);
      }
      draw();
    },
  };
  (window as unknown as { __game: typeof hook }).__game = hook;

  // nothing is placed where the player, people and vehicles start (src/world/dressing/)
  world.keepFree = [...content.places.values()].map((p) => ({ ax: p.x, az: p.z, bx: p.x, bz: p.z, r: 3.5 }));
  // before the first car nobody parks: a new driver pulls out without bumping into anything
  const first = content.places.get(content.config.vehicles[0]?.place ?? '');
  if (first) world.keepFree.push({ ax: first.x, az: first.z, bx: first.x - Math.sin(first.heading) * 11, bz: first.z - Math.cos(first.heading) * 11, r: 2 });
  if (markets) world.keepFree.push(...marketGround());
  if (riverside) world.keepFree.push(...riverGround());
  if (campers) world.keepFree.push(...pitchGround());
  if (boulevard) world.keepFree.push(...boulevardGround());
  if (streetFronts) world.keepFree.push(...streetFrontGround());
  if (shopRows) world.keepFree.push(...shopGround());
  if (houseModels) {
    world.keepFree.push(...houseModelGround());
    world.drawnElsewhere.push(...houseModelPlaces.map((h) => h.instead));
  }
  if (stations) {
    world.keepFree.push(...stationGround());
    world.openings = openings();
  }
  if (underground) {
    world.keepFree.push(...undergroundStairs());
    world.openings = dig(world.openings);
    if (mainStation) {
      clearRoof(world.openings);
      world.keepFree.push(...mainStationGround());
    }
    if (suttnerPlatz) {
      clearHouses(world.openings);
      world.keepFree.push(...suttnerGround());
    }
  }
  // the bridges over the Kasernenstraße: cut out of the baked walls, drawn and solid
  if (streetFronts) (world.openings ??= new Openings([])).add([], [], skybridgeCarves());
  // walls across the moat and what the world has of its two bridges
  if (canalStreet) (world.openings ??= new Openings([])).add([], CANAL.gone, [], canalClear());
  if (harbourHouses) world.drawnElsewhere.push(...harbourHousesInstead());
  if (harbourBridges) (world.openings ??= new Openings([])).add([], [PAVILION.house.ring], [], bridgesClear());
  if (arcadeHouse) (world.openings ??= new Openings([])).add([], ARCADE.gone, [], ARCADE.clear);
  if (isOn('camping')) world.keepFree.push(...campGround());
  if (isOn('churchFire')) world.drawnElsewhere.push(firePlace.instead);
  if (isOn('skiRace')) world.keepFree.push(...skiGround());
  world.keepFree.push(...clearTrail());
  warmLater('vehicles', () => vehicleExamples(models));
  if (models.figures.list().length) warmLater('people', peopleExamples);
  /** The last part of loading: no shader is to be built while playing (docs/dev/warm-up.md). */
  const warm = async (): Promise<void> => {
    const from = performance.now();
    await models.settled(MODELS_LIMIT); // cars and people asked for when the area was ready
    const { things, missing } = await warmExamples(MODELS_LIMIT);
    if (missing.length) console.warn('warm-up: without', missing.join(', '));
    const files = performance.now() - from;
    const made = await look.warmUp(scene, camera, things, (share) => events.emit('load.shaders', { share }));
    for (const o of things) letGo(o); // the materials made for the examples alone
    warmed = { ...made, ms: { models: files, ...made.ms, all: performance.now() - from } };
  };
  try {
    // a copy of the game without the larger world still starts: the four first tiles
    const listed = (base: string): Promise<Manifest | null> => fetch(`${base}/manifest.json`).then((r) => (r.ok && /json/.test(r.headers.get('content-type') ?? '') ? r.json() : null), () => null);
    let here = isOn('fullWorld') ? await listed(dataUrl('/world-full')) : null;
    if (isOn('fullWorld') && !here) {
      console.warn('world: the larger world is not here, the four first tiles are used');
      setSwitch('fullWorld', false);
    }
    here ??= await listed(dataUrl('/world'));
    if (here) chooseStart(content, groundIn(here), new URLSearchParams(location.search).get('start'));
    const title = save.hasSave() ? undefined : content.config.titleView;
    if (title) {
      camera.position.set(...title.from);
      camera.lookAt(...title.to);
    }
    await world.load(isOn('fullWorld') ? dataUrl('/world-full') : dataUrl('/world'), player);
    // light things fall over when a car hits them
    if ((DRESSING.knock && (world.dressing || world.roadside)) || crash) {
      const made = (knocks = new Knocks(player.physics, (id, p) => crash?.moved(id, p) || closedExits?.moved(id, p.position, p.rotation) || markets?.moved(id, p.position, p.rotation) || pubs?.moved(id, p.position, p.rotation) || world.roadside?.moved(id, p.position, p.rotation) || world.dressing?.moveTo(id, p.position, p.rotation)));
      crash?.attach(made);
      player.physics.onStep = made;
      hook.knocks = () => made.state();
    }
    if (isOn('warmUp')) {
      warming = true;
      await warm().finally(() => (warming = false));
    }
    events.emit('game.ready', {});
  } catch (err) {
    console.error(err);
    events.emit('load.error', { message: err instanceof Error ? err.message : String(err) });
  }
}

limitFetch();
void boot();
