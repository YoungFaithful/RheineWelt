// Jobs for money beside the races: offered at a place, driven with any vehicle, one at a time and never
// together with a race. A kind of job (kind.ts) brings its places and its rules (`Work`); this part shows
// marks and plates, leads to the next goal, pays, and keeps what was done. The street mode calls it at a
// handful of places; other parts add a kind of their own with `street.jobs.register(kind)`.
import { streetOf } from '../../../world/lids';
import type * as THREE from 'three';
import { prompt } from '../../../core/actions';
import type { Events, GameEvents } from '../../../core/events';
import type { Models, PersonModel } from '../../../core/models';
import { formatEuro } from '../../../core/money';
import { isOn } from '../../../core/switches';
import { compassToHeading } from '../../../core/coords';
import type { JobHook, PlayerApi, WorldApi } from '../../../core/types';
import { Beacon } from '../../beacon';
import type { ListMenu } from '../../menu';
import type { Wallet } from '../../wallet';
import type { Door } from '../door';
import { isReady } from '../ready';
import { Mark } from '../view';
import { atStreet } from './addresses';
import { ambulanceJobs } from './ambulance-kind';
import { foodJobs } from './food';
import { createCabin } from '../passengers/cabin';
import { taxiJobs } from './taxi-kind';
import { BUSES, busTurns, RoadBus } from './bus';
import { crowdAt, type People } from './crowd';
import { LineJob, type Aboard, type LineVehicle } from './line';
import { busJobs, lineJobs } from './line-kind';
import type { Done, JobKind, JobPlace, JobRow } from './kind';
import { beats, type Out, type Waiting, type Work } from './work';

export interface JobsContext {
  scene: THREE.Scene;
  events: Events;
  world: WorldApi;
  player: PlayerApi;
  models: Models;
  wallet: Wallet;
  menu: ListMenu;
  money(delta: number, label: string): void;
  commit(): void;
  /** Tells the police of a job (PursuitApi.setJob). */
  police(job: JobHook | null): void;
  door(): Door | null;
  /** A mark of the street mode (race, garage, dealer …) stands within `r` metres. */
  marked(x: number, z: number, r: number): boolean;
  /** The street mode's own search for free ground beside the road of a place. */
  beside(x: number, z: number): { x: number; z: number; heading: number; beside?: boolean; /** The ground there is still on its way: ask again. */ early?: true } | null;
}

export interface JobsSave {
  places: Record<string, Done>;
}

export interface Jobs {
  /** One more kind of job; at any time. */
  register(kind: JobKind): void;
  /** A vehicle that runs on a line (docs/dev/line-job-interface.md), the tram; one per mode, again replaces it. */
  line(mode: 'bus' | 'tram', vehicle: LineVehicle): void;
  readonly running: boolean;
  /** Begins the first row of a place's plate, wherever the player is; false = not now. */
  start(id: string): boolean;
  /** Where the mark of a place stands, once it has found its ground. */
  at(id: string): { x: number; z: number; heading: number } | null;
  /** Puts a vehicle of this kind at the mark of a place and him into it; false = no room. */
  board(id: string, vehicle: string, kind: string, at?: { x: number; z: number; heading: number }): boolean;
  /** Taking this vehicle is no theft, as long as a job of its kind runs in it (`JobKind.duty`). */
  duty(vehicle: { kind: string; line?: string }): boolean;
  /** Such a job runs just now, in this vehicle. */
  onDuty(vehicle: { kind: string; line?: string }): boolean;
  /** The people in the bus or tram whose line he drives; null = he drives none. */
  aboard(): Aboard | null;
  /** The line he drives now, bus or tram. */
  shift(): LineJob | null;
  /** The people of the street (src/people/walkers.ts): some of them wait at the stops. */
  people(p: People): void;
  /** Nobody minds this deed while the running job lasts. */
  excused(deed: string): boolean;
  /** Counts up when `marks()` answers differently. */
  readonly stamp: number;
  /** `quiet`: a talk or a list has the player. `shown`: the marks may be seen (no race runs). */
  update(dt: number, quiet: boolean, shown: boolean): void;
  action(e: string): { hint: string; run: () => void } | null;
  /** While a job runs the bag key opens this, as in a race: go on, start again, give up. */
  openMenu(): void;
  marks(): GameEvents['map.marks']['marks'];
  goal(): { x: number; y: number; z: number; way?: ReturnType<NonNullable<Work['trail']>> } | null;
  save(): JobsSave;
  restore(raw: unknown): void;
  debugState(): Record<string, unknown>;
  /** For tests: takes the first row of a place's plate, wherever the player is. */
  readonly test: { start(id: string): boolean; quit(): void };
}

interface Site {
  kind: JobKind;
  place: JobPlace;
  x: number;
  z: number;
  heading: number;
  mark: Mark | null;
  /** Not a place: the vehicle one sits in. Nothing leads back to it. */
  moving?: boolean;
  /** A line driven on, not an offer that was accepted. */
  carried?: boolean;
  /** Tries left to find free ground beside the road; 0 = it stands where it will stay. */
  tries: number;
}

const COLOUR = 0x2fd6c4;
/** Metres: the mark in the world is made, and its place beside the road looked for. */
const MARK_FROM = 520;
const SETTLE_FROM = 320;
const REACH = 9;
const SLOW = 3;
/** Who waves for a lift: people of the game's cast (src/people/cast.ts). */
const WAVERS = ['anybody', 'frau-aydin', 'herr-kappes', 'frau-sommerfeld'];

export function createJobs(c: JobsContext): Jobs {
  const { events, world, player, menu } = c;
  const kinds: JobKind[] = [];
  /** null until the world is there. */
  let sites: Site[] | null = null;
  let done: JobsSave['places'] = {};
  let running: { work: Work; site: Site; row: JobRow } | null = null;
  let stamp = 0;
  let look = 0;
  let blow = 0;
  const cabin = createCabin(c);
  const goalMark = new Beacon(c.scene, streetOf(world), COLOUR);
  events.on('vehicle.crash', (e) => (blow = Math.max(blow, e.strength)));

  const say = (text: string, seconds = 5, desk = false): void => events.emit('toast', { text, seconds, ...(desk && { desk }) });
  const out: Out = {
    pay: (cents, label) => {
      if (cents > 0) c.money(c.wallet.add('money', cents), label);
    },
    say,
    police: c.police,
    sound: (name, gain) => events.emit('sound.play', { name, ...(gain !== undefined && { gain }) }),
  };
  const stand = (x: number, z: number): number => (streetOf(world)(x, z) ?? 0) + world.roadLiftAt(x, z);
  const doneAt = (id: string): Done => done[id] ?? { done: 0, best: {} };
  const bestOf = (id: string): Done['best'] => doneAt(id).best;

  // ---------------------------------------------------------------- the places
  function sitesOf(kind: JobKind): Site[] {
    const b = world.bounds;
    return kind.places
      .filter((p) => p.x > b.x0 + 20 && p.x < b.x1 - 20 && p.z > b.z0 + 20 && p.z < b.z1 - 20 && world.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 90 }))
      // the map leads to its street from the first moment on: the list has the middle of the house, where nobody can get
      .map((place) => ({ kind, place, ...atStreet(world, place), heading: 0, mark: null, tries: 6 }));
  }

  function register(kind: JobKind): void {
    kinds.push(kind);
    if (!sites) return;
    sites.push(...sitesOf(kind));
    stamp++;
  }

  /** Metres between two marks. */
  const APART = 2 * REACH;
  /** Metres behind the car that are free too: the camera hangs there, and a house corner or a tree would be in it. */
  const ROOM = 6;
  /**
   * The mark of a place: at the kerb of its street, on the side of the house, where no parked car stands and no
   * other street comes in; up to 60 m along. Where the whole kerb is taken, the ground beside the road.
   */
  function markAt(place: JobPlace): ReturnType<JobsContext['beside']> {
    if (place.stand) return { x: place.stand[0]!, z: place.stand[1]!, heading: compassToHeading(place.stand[2]!), beside: true };
    const at = atStreet(world, place);
    // its own street, not a nameless way to a yard that meets it at the same point
    const named = place.gate ? undefined : world.roadSpots(at.x, at.z, { for: 'car', maxDistance: 20 }).find((s) => s.name && s.name === place.street && s.class !== 'service');
    const road = named ?? world.nearestRoad(at.x, at.z, { for: 'car', maxDistance: 20 });
    const door = c.door();
    if (!road || !door) return c.beside(at.x, at.z);
    const [fx, fz] = [-Math.sin(road.heading), -Math.cos(road.heading)];
    // the house to the right of the road's direction: the car stands along it, else the other way
    const right = (place.x - road.x) * -fz + (place.z - road.z) * fx >= 0;
    for (const heading of right ? [road.heading, road.heading + Math.PI] : [road.heading + Math.PI, road.heading]) {
      const [ux, uz] = [-Math.sin(heading), -Math.cos(heading)];
      for (const along of [0, 12, -12, 24, -24, 36, -36, 48, -48, 60, -60]) {
        const r = world.nearestRoad(road.x + fx * along, road.z + fz * along, { for: 'car', maxDistance: 8 });
        if (!r || r.name !== road.name) continue;
        const out = Math.max(0, r.width / 2 - 1.3);
        const [x, z] = [r.x - uz * out, r.z + ux * out];
        // two rings in one another, and the key would be for only one of them
        if (c.marked(x, z, APART) || sites!.some((o) => o.place !== place && o.tries === 0 && Math.hypot(o.x - x, o.z - z) < APART)) continue;
        if (door.takeable(x, z, 5).some((l) => l.from === 'parked')) continue;
        if (![0, -ROOM].every((d) => isReady(world, x + ux * d, z + uz * d))) return { x, z, heading, early: true };
        if (![0, -ROOM].every((d) => door.fits(x + ux * d, z + uz * d, heading, 'estate'))) continue;
        if (world.roadSpots(x, z, { for: 'car', maxDistance: 16 }).some((o) => o.name !== road.name)) continue;
        return { x, z, heading, beside: true };
      }
    }
    return c.beside(at.x, at.z);
  }

  /** Marks come into being near the player, and one place per look finds its ground beside the road. */
  function lookAround(p: { x: number; z: number }): void {
    let searched = false;
    for (const s of sites!) {
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d > MARK_FROM) continue;
      if (s.tries > 0 && d < SETTLE_FROM && !searched && (world.isSolid?.(s.x, s.z) ?? true)) {
        const r = markAt(s.place);
        if (r?.early) continue; // does not count as a try
        searched = true;
        s.tries = r?.beside ? 0 : s.tries - 1;
        if (r) {
          Object.assign(s, { x: r.x, z: r.z, heading: r.heading });
          stamp++;
        }
      }
      // until its ground is found it has no ring
      if (s.tries === 0) s.mark ??= new Mark(c.scene, s.x, stand(s.x, s.z), s.z, s.kind.colour ?? COLOUR);
    }
  }

  /** Who has got into a vehicle that is itself an offer sees its plate, once. */
  let seat = '';
  let sat = 0;
  function askInVehicle(dt: number, free: boolean): void {
    const car = player.mode === 'car' ? (c.door()?.current() ?? null) : null;
    const own = kinds.find((k) => k.vehicle?.sits?.());
    const v = own ? { ...player.getPosition(), id: own.id, kind: '', heading: player.getHeading() } : car;
    if ((v?.id ?? '') !== seat) {
      seat = v?.id ?? '';
      sat = 0;
    }
    if (!v || sat < 0) return;
    const kind = own ?? kinds.find((k) => k.vehicle?.is(v.kind));
    if (!kind) return;
    sat += dt;
    if (sat < 0.4 || !free) return;
    const site: Site = { kind, place: kind.vehicle!.place, x: v.x, z: v.z, heading: v.heading, mark: null, tries: 0, moving: true };
    // on a line already: sitting in it is the job, also between two stops
    const row = kind.vehicle!.carry?.();
    if (row) {
      sat = -1;
      begin({ ...site, carried: true }, row);
      return;
    }
    if (sat < 1 || player.getSpeed() > SLOW) return;
    sat = -1;
    offer(site);
  }

  const siteNear = (p: { x: number; z: number }): Site | null => sites?.find((s) => s.tries === 0 && Math.hypot(s.x - p.x, s.z - p.z) < REACH) ?? null;

  // ---------------------------------------------------------------- the offer, the round, the plate at the end
  function offer(s: Site): void {
    const plate = s.kind.offer(s.place, doneAt(s.place.id), bestOf);
    if (!plate) return say(s.kind.none);
    menu.show({
      id: `job:${s.place.id}`,
      title: s.place.name,
      note: plate.note,
      verb: 'annehmen',
      back: 'weiterfahren',
      rows: () =>
        plate.rows.map((row) => ({
          id: row.id, label: row.label, detail: row.detail, enabled: true, ...(row.pay && { price: -row.pay }),
          run: () => {
            menu.close();
            begin(s, row);
          },
        })),
    });
  }

  function begin(site: Site, row: JobRow): boolean {
    if (running) return false;
    plate = null;
    const work = row.make(out);
    if (!work) {
      say(site.kind.none);
      return false;
    }
    blow = 0;
    running = { work, site, row };
    if (site.kind.siren) c.door()?.setBeacon?.(true);
    stamp++;
    events.emit('arcade.start', { id: `job:${site.place.id}`, name: `${site.kind.word}: ${work.name}`, rule: work.rule, keys: [`${prompt('bag')} – Menü`], world: true });
    return true;
  }

  /** Back to where it was offered. */
  function goBack(site: Site): void {
    if (site.moving) return;
    events.emit('screen.dip', {});
    player.teleport(site.x, site.z, site.heading);
  }

  /** The same list as in a race (id `race-menu`): the bag key opens and closes it. */
  function openMenu(): void {
    const r = running;
    if (!r) return;
    const { kind, place } = r.site;
    const row = (id: string, label: string, detail: string, enabled: boolean, run: () => void) => ({ id, label, detail, enabled, run: () => (menu.close(), running === r && run()) });
    menu.show({
      id: 'race-menu',
      title: `${kind.word} – ${r.work.name}`,
      verb: 'wählen',
      back: 'weiterfahren',
      rows: () => [
        row('go-on', 'Weiterfahren', 'die Fahrt steht, solange diese Karte offen ist', true, () => {}),
        row('job-restart', 'Neustart', `${r.site.moving ? 'von hier' : `zurück zu ${place.name}`}, von vorn; was schon bezahlt ist, bleibt dir`, player.mode === 'car' || kind.onFoot === null, () => {
          clear();
          goBack(r.site);
          begin(r.site, r.row);
        }),
        row('job-quit', `${kind.word} abbrechen`, 'was schon bezahlt ist, bleibt dir', true, () => r.work.quit('Aufgegeben.')),
      ],
    });
  }

  // somebody stops the player for a talk (the police have him): the round is over
  let talk = false;
  events.on('dialogue.hide', () => (talk = false));
  events.on('dialogue.show', () => {
    talk = true;
    const work = running?.work;
    if (work?.caught) work.caught();
    else work?.quit('Angehalten. Das war’s für heute.');
  });

  /** Whatever ends it: nothing of the job stays in the world or on the screen. */
  function clear(): void {
    running?.work.dispose?.();
    running = null;
    c.door()?.setBeacon?.(false);
    stamp++;
    goalMark.set(null);
    wave(0, null);
    gather(0, null);
    events.emit('arcade.close', {});
  }

  /** The plate of a round that is over, held back while somebody talks to him: the police stop him and say their piece first. */
  let plate: (() => void) | null = null;

  function finish(): void {
    const r = running;
    const end = r?.work.end;
    if (!r || !end) return;
    clear();
    if (end.quiet) return c.commit();
    const back = r.site.carried && end.won ? r.site.kind.vehicle?.back?.(r.work) : null;
    const id = r.row.keep ?? r.site.place.id;
    const before = doneAt(id);
    const old = before.best[r.row.step];
    const record = beats(end, old);
    const now: Done = { done: before.done + (end.won ? 1 : 0), best: record ? { ...before.best, [r.row.step]: end.points ?? end.time! } : before.best };
    done[id] = now;
    const grown = r.site.kind.grown?.(before.done, now.done);
    c.commit();
    if (back && begin(r.site, back)) return say(`Endstation, ${formatEuro(r.work.earned)} verdient. Zurück als ${back.label}: los an der Marke.`, 7);
    plate = () => menu.show({
      id: 'race-result', // drawn as the end of a race
      title: `${end.title} – ${r.work.name}`,
      note: [`${end.text} · Verdient: ${formatEuro(r.work.earned)}${record ? (old === undefined ? ' · erste Bestmarke' : ' · neue Bestmarke!') : ''}${grown ? ` · ${grown}` : ''}`, ...end.lines].join('\n'),
      verb: 'wählen',
      back: 'weiter',
      rows: () => [
        { id: 'on', label: 'Weiterfahren', detail: '', enabled: true, run: () => menu.close() },
        ...(r.site.carried ? [] : [{
          id: 'again', label: r.site.kind.again, detail: r.site.moving ? 'gleich hier' : `zurück zu ${r.site.place.name}`, enabled: player.mode === 'car' || r.site.kind.onFoot === null,
          run: () => {
            menu.close();
            goBack(r.site);
            offer(r.site);
          },
        }]),
      ],
    });
  }

  // ---------------------------------------------------------------- who waits at the kerb
  let waver: { model: PersonModel; key: string } | null = null;
  const wavers: PersonModel[] = [];
  function wave(dt: number, at: Waiting | null): void {
    const key = at ? `${at.x} ${at.z}` : '';
    if (waver && waver.key !== key) {
      waver.model.root.visible = false;
      waver = null;
    }
    if (!at) return;
    const [x, z] = [at.x + Math.cos(at.heading) * 2.6, at.z - Math.sin(at.heading) * 2.6];
    if (!waver) {
      const n = Math.floor(Math.random() * WAVERS.length);
      const model = (wavers[n] ??= c.models.person(WAVERS[n]!, '#8a6fb0'));
      waver = { model, key };
      model.root.rotation.y = at.heading + Math.PI / 2; // towards the lane
      model.root.visible = true;
      c.scene.add(model.root);
    }
    const { model } = waver;
    model.root.position.set(x, stand(x, z), z); // again and again: its ground may arrive late, like its clips
    if (model.figure && model.figure.playing.clip !== 'wave' && model.figure.has('wave')) model.figure.play('wave');
    model.update(dt);
  }

  // ---------------------------------------------------------------- who waits at the next stop of a line
  let people: People | null = null;
  let crowd: { at: object; stands: boolean; next: number } | null = null;
  function gather(dt: number, at: ReturnType<NonNullable<Work['crowd']>>): void {
    if (crowd && crowd.at !== at) {
      people?.standDown('job-stop');
      crowd = null;
    }
    if (!at || !people) return;
    crowd ??= { at, stands: false, next: 0 };
    if (crowd.stands || (crowd.next -= dt) > 0) return;
    crowd.next = 0.5; // the ground there may arrive late
    const spots = crowdAt(world, people, at);
    if (!spots.length) return;
    people.stand('job-stop', spots);
    crowd.stands = true;
  }

  // ---------------------------------------------------------------- every step
  function step(dt: number, quiet: boolean, shown: boolean): void {
    if (!sites) {
      if (isOn('jobLine')) startLines(); // its places depend on the world
      sites = kinds.flatMap(sitesOf);
    }
    roadBus?.step(dt);
    cabin.update(dt, running?.work instanceof LineJob ? running.work.aboard().change : null, (n) => people?.handOver('job-stop', n) ?? []);
    const p = player.getPosition();
    if ((look -= dt) <= 0) {
      look = 0.5;
      lookAround(p);
    }
    for (const s of sites) s.mark?.update(dt, p, shown && !running);
    askInVehicle(dt, !quiet && shown && !running);
    if (running && !quiet) {
      const { work } = running;
      work.update(dt, { x: p.x, z: p.z, speed: player.getSpeed(), heading: player.getHeading(), riding: player.mode === 'car', air: c.door()?.air() ?? false, hit: blow });
      const g = work.goal();
      if (!g) goalMark.set(null);
      else if (goalMark.target?.x !== g.x || goalMark.target?.z !== g.z) goalMark.set({ x: g.x, y: stand(g.x, g.z), z: g.z }, g.radius);
      wave(dt, work.waiting?.() ?? null);
      gather(dt, work.crowd?.() ?? null);
      if (!work.end) events.emit('arcade.state', { countdown: null, score: 0, left: 0, total: 0, crosshair: false, cover: 0, ...work.board() });
    }
    blow = 0;
    if (running?.work.end) finish();
    if (plate && !quiet && !talk) {
      const show = plate;
      plate = null;
      show();
    }
    goalMark.update(dt, p);
  }

  function action(e: string): { hint: string; run: () => void } | null {
    if (running) {
      const a = running.work.action?.();
      return a ? { hint: `${e} – ${a.hint}`, run: a.run } : null;
    }
    const own = kinds.map((k) => k.grab?.(e)).find((a) => a);
    if (own) return own;
    const s = siteNear(player.getPosition());
    if (!s || (player.mode === 'foot' && player.vehicleInReach())) return null;
    const { onFoot, verb } = s.kind;
    if (player.mode === 'foot' && onFoot !== null) return { hint: `${s.place.name}: komm mit einem Fahrzeug`, run: () => say(onFoot) };
    return player.getSpeed() < SLOW ? { hint: `${e} – ${s.place.name}: ${verb}`, run: () => (s.kind.direct ? void begin(s, s.kind.offer(s.place, doneAt(s.place.id), bestOf)!.rows[0]!) : offer(s)) } : null;
  }

  /** A fault in a job switches the jobs off, not the races. */
  let broken = false;
  const guard = <R>(run: () => R, otherwise: R): R => {
    if (broken) return otherwise;
    try {
      return run();
    } catch (err) {
      broken = true;
      console.error('jobs: switched off after an error', err);
      for (const s of sites ?? []) s.mark?.dispose();
      sites = [];
      try {
        if (running) clear();
      } catch {
        running = null; // the fault was in the job's own cleaning up
      }
      return otherwise;
    }
  };

  /** Puts a vehicle of the job at a place and him into it. */
  function seated(id: string, kind: string, at: { x: number; z: number; heading: number }): boolean {
    const door = c.door();
    const spot = door?.put(id, kind, { x: at.x, z: at.z, heading: at.heading });
    if (!door || !spot) return false;
    // out of his own car and to the driver's door: getting in takes whatever is nearest
    if (player.mode === 'car' && !player.exitVehicle()) return false;
    player.teleport(spot.x - Math.cos(spot.heading) * 1.8, spot.z + Math.sin(spot.heading) * 1.8, spot.heading);
    return door.enter(id) && door.current()?.id === id;
  }

  function start(id: string): boolean {
    const s = sites?.find((x) => x.place.id === id);
    const row = s?.kind.offer(s.place, doneAt(id), bestOf)?.rows[0];
    return !!s && !!row && begin(s, row);
  }

  if (isOn('jobDelivery')) register(foodJobs(world, isOn('jobSpecial')));
  if (isOn('jobAmbulance')) {
    const [ID, KIND] = ['rettungswagen', 'rettungswagen'];
    register(ambulanceJobs(world, {
      at: (id) => sites?.find((x) => x.place.id === id) ?? null,
      board(id) {
        const [door, s] = [c.door(), sites?.find((x) => x.place.id === id)];
        const mine = door?.current();
        if (door && mine && player.mode === 'car' && /ambulan|rettung/.test(`${mine.kind} ${mine.id}`)) return true; // he sits in one
        return !!s && seated(ID, KIND, s);
      },
      inside() {
        const mine = c.door()?.current();
        return player.mode === 'car' && !!mine && /ambulan|rettung/.test(`${mine.kind} ${mine.id}`);
      },
    }));
  }
  let roadBus: RoadBus | null = null;
  function startLines(): void {
    const mine = () => {
      const v = player.mode === 'car' ? c.door()?.current() : null;
      return v && v.kind in BUSES ? v : null;
    };
    const turns = busTurns(world);
    roadBus = new RoadBus(world, {
      bus: mine,
      speed: () => player.getSpeed(),
      still: () => {
        const v = mine();
        if (!v) return;
        c.door()!.setPower(v.id, 0); // after the mode's own word on it, every step; the next step without it gives the pull back
        const b = c.door()!.body();
        b?.push(-b.vx, -b.vz); // and it does not roll, nor does a nudge from behind move it
      },
      lamp: (x, z, heading) => c.door()?.lamp?.(x, z, heading) ?? null,
    }, turns);
    register(busJobs(turns, roadBus, ({ x, z, heading }, kind) => {
      const { nose } = BUSES[kind]!;
      return !!mine() || seated('linienbus', kind, { x: x + Math.sin(heading) * nose, z: z + Math.cos(heading) * nose, heading });
    }));
  }
  if (isOn('jobTaxi')) register(taxiJobs(world, {
    here: () => player.getPosition(),
    cabin,
    board(id) {
      const s = sites?.find((x) => x.place.id === id);
      return !!s && seated('taxi-schicht', 'taxi', s);
    },
  }));

  return {
    register: (kind) => guard(() => register(kind), undefined),
    line(mode, vehicle) {
      const kind = lineJobs(mode, vehicle);
      const old = kinds.findIndex((k) => k.id === kind.id);
      if (old >= 0) kinds[old] = kind;
      else kinds.push(kind);
    },
    get running() {
      return running !== null;
    },
    duty: (v) => kinds.some((k) => k.duty?.(v)),
    onDuty: (v) => running?.site.kind.duty?.(v) ?? false,
    aboard: () => (running?.work instanceof LineJob ? running.work.aboard() : null),
    shift: () => (running?.work instanceof LineJob ? running.work : null),
    people: (p) => void (people = p),
    excused: (deed) => running?.site.kind.excuses?.includes(deed) ?? false,
    get stamp() {
      return stamp + (sites ? 1 : 0);
    },
    update: (dt, quiet, shown) => guard(() => step(dt, quiet, shown), undefined),
    action: (e) => guard(() => action(e), null),
    openMenu: () => guard(openMenu, undefined),
    marks: () => (running ? [] : (sites ?? []).flatMap((s) => (s.kind.map ? [{ id: s.place.id, kind: s.kind.map, name: `${s.kind.word}: ${s.place.name}`, x: s.x, z: s.z }] : []))),
    goal() {
      const work = running?.work;
      const g = work?.lead?.() ?? work?.goal();
      return g ? { x: g.x, y: stand(g.x, g.z), z: g.z, way: work!.trail?.() ?? null } : null;
    },
    save: () => ({ places: done }),
    restore(raw) {
      done = {};
      const kept = (raw && typeof raw === 'object' ? (raw as Partial<JobsSave>).places : null) ?? {};
      // kept by id, whether its kind is there today or not
      for (const [id, d] of Object.entries(kept)) {
        if (!d || typeof d.done !== 'number' || !(d.done >= 0)) continue;
        done[id] = { done: d.done, best: Object.fromEntries(Object.entries(d.best ?? {}).filter(([, t]) => typeof t === 'number' && t > 0)) };
      }
    },
    debugState: () => ({
      broken,
      sites: (sites ?? []).map((s) => ({ id: s.place.id, kind: s.kind.id, name: s.place.name, x: s.x, z: s.z, heading: s.heading, settled: s.tries === 0 })),
      running: running && { id: running.site.place.id, kind: running.site.kind.id, step: running.row.step, goal: running.work.goal(), earned: running.work.earned, board: running.work.board() },
      done,
    }),
    start,
    at: (id) => sites?.find((x) => x.place.id === id && x.tries === 0) ?? null,
    board(id, vehicle, kind, at) {
      const s = sites?.find((x) => x.place.id === id);
      return !!s && seated(vehicle, kind, at ?? s);
    },
    test: {
      start,
      quit: () => running?.work.quit('Aufgegeben.'),
    },
  };
}
