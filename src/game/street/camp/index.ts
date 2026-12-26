// Camping in the free-roam game (switch `camping`): a tent on a pitch by the water, or on the roof of the big off-roader wherever
// it stands level; a fire, a chair, sausages, and a night that ends when the alarm says so. It costs one distance per site
// while the player is elsewhere; a pitch is built when he comes near. Rules: rules.ts. Models: models.ts. Fire: fire.ts.
import * as THREE from 'three';
import type { Mixer } from '../../../audio/mixer';
import { prompt } from '../../../core/actions';
import type { Events, GameEvents } from '../../../core/events';
import type { BoxCollision, PlayerApi, WorldApi } from '../../../core/types';
import { CAMPER } from '../../../vehicles/camper';
import { kindOf } from '../../../vehicles/kinds';
import { setTrodden } from '../../../world/vegetation/trodden';
import type { ListMenu } from '../../menu';
import type { Clock } from '../clock';
import type { Door } from '../door';
import { isOn } from '../../../core/switches';
import { Mark } from '../view';
import { createWaterside, type Bank, type WatersideSave } from '../waterside';
import { CampFire } from './fire';
import { chair, CLOTHS, crate, disposeAll, fireRing, grill as grillModel, log, tent, TENT } from './models';
import { facing, GOLD, Grill, hoursUntil, LAYOUT, LEVEL, nextWake, place, refusal, SIDES, SITES, tilt, wakeHour, type CampSite } from './rules';

export interface CampContext {
  scene: THREE.Scene;
  events: Events;
  world: WorldApi;
  player: PlayerApi;
  menu: ListMenu;
  audio?: () => { desk: Mixer | null };
  door(): Door | null;
  clock: Clock | null;
  /** What speaks against it now. */
  state(): { racing: boolean; job: boolean; chased: boolean };
  /** A full bottle of nitro for the vehicle in use. */
  refresh(): void;
  earn(cents: number, label: string): void;
  commit(): void;
}

export interface CampSave {
  site?: string;
  nights?: number;
  cloth?: number;
  golden?: number;
  /** Day of the calendar on which the neighbour last paid for a sausage. */
  sold?: number;
  water?: WatersideSave;
}

/** What a message can wait for. */
export type CampNews = 'pitched' | 'morning';
type Action = { hint: string; run: () => void };

export interface Camping {
  update(dt: number, quiet: boolean): void;
  action(e: string): Action | null;
  /** The hint of the off-roader that stands level: get out, or open the tent on its roof. */
  roofAction(e: string): Action | null;
  bagRows(): { id: string; label: string; detail: string; enabled: boolean; run: () => void }[];
  marks(): GameEvents['map.marks']['marks'];
  is(what: CampNews): boolean;
  /** He sits, sleeps or grills: nothing else has the keys. */
  readonly seated: boolean;
  save(): CampSave;
  restore(raw: unknown): void;
  debugState(): Record<string, unknown>;
}

/** What has a tent on its roof. */
const ROOFS: readonly (string | undefined)[] = ['suv_turbo', CAMPER];
const SUV = 'suv_turbo';
const BUILT = 240;
const GONE = 300;
/** Metres from the fire in which its key counts, and in which a pitch is offered (from a car further). */
const REACH = { fire: 4.6, foot: 7, car: 13 };
const SELLS = 500; // cents
const NIGHT = { black: 0.5, run: 1.4, rest: 0.5 };
const MORNINGS = ['Rücken: Totalschaden. Laune: eins a.', 'Der Schlafsack riecht jetzt nach Lagerfeuer. Du auch.', 'Eine Gans hat reingeguckt. Ihr habt beide geschrien.', 'Irgendwer hat geschnarcht. Du warst allein.'];
const TURNED = { gold: ['Goldbraun!', 'Perfekt.', 'Wie bei Onkel Manni.'], pale: ['Noch halb gefroren.', 'Zu früh. Die ist ja blass wie du.'], burnt: ['Grillkohle.', 'Das war mal eine Wurst.', 'Schwarz. Der Hund nimmt die auch nicht.'] } as const;
const pickOne = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const clockText = (hours: number): string => {
  const m = Math.floor((((hours % 24) + 24) % 24) * 60 + 1e-6);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

interface Camp {
  site: CampSite | null;
  /** The fire, and the heading of the frame. */
  at: { x: number; z: number; heading: number };
  /** The off-roader or camping estate whose roof tent is the tent of this camp. */
  roof: string | null;
}

export function createCamping(c: CampContext): Camping {
  const { world, player, events, menu } = c;
  let camp: Camp | null = null;
  let nights = 0;
  let slept = false;
  let cloth = 0;
  let golden = 0;
  let sold = -1;
  let wake: number | null = null;
  let fire: CampFire | null = null;
  /** What is built of the camp now, and the empty pitch near the player. */
  let built: THREE.Object3D[] | null = null;
  let pitch: { site: CampSite; parts: THREE.Object3D[] } | null = null;
  let marks: Map<string, Mark> | null = null;
  let look = 0;
  /** `hold`: seconds in which the key does nothing, so that the click that closed the list does not open it again. */
  let seat: { yaw: number; pitch: number; t: number; near: number; hold: number } | null = null;
  let grill: { rules: Grill; model: ReturnType<typeof grillModel>; note: string; over: boolean; wait: number } | null = null;
  let night: { t: number; from: number; to: number } | null = null;
  /** Seconds the off-roader has stood, and whether its tent could open there. */
  let stood = 0;
  let level = false;

  /** The bank he stands at, looked for twice a second near a camp. */
  let shore: Bank | null = null;
  const water = isOn('fishing') || isOn('titschen') ? createWaterside({
    ...c, water: () => c.door()?.water?.() ?? null, hour: () => (((c.clock?.hours() ?? 12) % 24) + 24) % 24,
    why: () => (Object.values(c.state()).some(Boolean) ? 'Gerade hast du andere Sorgen.' : null),
  }) : null;

  const toast = (text: string, seconds = 5): void => events.emit('toast', { text, seconds });
  const floor = (x: number, z: number): number | null => world.standAt(x, z);
  const frameOf = (s: CampSite): Camp['at'] => ({ x: s.x, z: s.z, heading: facing(s) });
  const near = (at: { x: number; z: number }): number => {
    const p = player.getPosition();
    return Math.hypot(p.x - at.x, p.z - at.z);
  };

  // ---------------------------------------------------------------- what stands there
  function put(o: THREE.Object3D, at: Camp['at'], local: { x: number; z: number }, turn = 0): THREE.Object3D {
    const p = place(at, local);
    o.position.set(p.x, floor(p.x, p.z) ?? 0, p.z);
    o.rotation.y = at.heading + turn;
    c.scene.add(o);
    return o;
  }
  const box = (o: THREE.Object3D, hx: number, hz: number, high: number): BoxCollision => ({ x: o.position.x, z: o.position.z, y0: o.position.y - 0.2, y1: o.position.y + high, hx, hz, rotation: o.rotation.y });
  const circle = (at: Camp['at'], local: { x: number; z: number }, r: number) => ({ ...place(at, local), r });

  function clearPitch(): void {
    if (!pitch) return;
    pitch.parts.forEach(disposeAll);
    player.addObstacles('camp-pitch', []);
    setTrodden('camp-pitch', []);
    pitch = null;
  }
  function buildPitch(site: CampSite): void {
    clearPitch();
    const at = frameOf(site);
    const ring = put(fireRing(), at, { x: 0, z: 0 });
    const trunk = put(log(), at, LAYOUT.log, 0.25);
    pitch = { site, parts: [ring, trunk] };
    player.addObstacles('camp-pitch', [box(ring, 0.6, 0.6, 0.25), box(trunk, 0.17, 0.8, 0.31)]);
    setTrodden('camp-pitch', [circle(at, { x: 0, z: 0 }, 1.9), circle(at, LAYOUT.log, 1), circle(at, LAYOUT.tent, 1.7)]);
  }
  function clearCamp(): void {
    built?.forEach(disposeAll);
    built = null;
    player.addObstacles('camp', []);
    setTrodden('camp', []);
    fire?.out();
  }
  function buildCamp(k: Camp): void {
    clearCamp();
    built = [];
    const solid: BoxCollision[] = [];
    if (!k.site) {
      const ring = put(fireRing(), k.at, { x: 0, z: 0 });
      built.push(ring);
      solid.push(box(ring, 0.6, 0.6, 0.25));
    }
    if (!k.roof) {
      // its door looks to the fire
      const t = put(tent(CLOTHS[cloth % CLOTHS.length]!), k.at, LAYOUT.tent, Math.atan2(LAYOUT.tent.x, LAYOUT.tent.z) - 0.25);
      built.push(t);
      solid.push(box(t, TENT.half * 0.92, TENT.half * 0.92, TENT.high * 0.85));
    }
    const box1 = put(crate(), k.at, LAYOUT.crate, 0.5);
    built.push(put(chair(), k.at, LAYOUT.chair, -0.4), box1);
    solid.push(box(box1, 0.2, 0.15, 0.3));
    player.addObstacles('camp', solid);
    setTrodden('camp', [circle(k.at, { x: 0, z: 0 }, 1.9), circle(k.at, LAYOUT.chair, 1.1), ...(k.roof ? [] : [circle(k.at, LAYOUT.tent, 1.7)])]);
    (fire ??= new CampFire(c.scene, () => c.audio?.().desk ?? null)).light(k.at.x, floor(k.at.x, k.at.z) ?? 0, k.at.z);
  }

  // ---------------------------------------------------------------- put up, take down
  const why = (): string | null => refusal(c.state());

  function pitchAt(site: CampSite): void {
    const no = why();
    if (no) return toast(no);
    const at = frameOf(site);
    if (player.mode === 'car' && !player.exitVehicle()) return toast('Hier kommst du nicht raus. Stell dich etwas anders hin.');
    // the car goes beside the tent, if it is one that belongs there
    const car = c.door()?.current();
    const mine = car && Math.hypot(car.x - at.x, car.z - at.z) < 30 ? car : null;
    if (mine && ['car', 'motorbike', 'cycle', 'heavy'].includes(kindOf(mine.kind).group)) {
      const to = place(at, LAYOUT.car);
      if (Math.hypot(mine.x - to.x, mine.z - to.z) > 2 && c.door()!.fits(to.x, to.z, at.heading + 2.5, mine.kind)) player.placeCar(to.x, to.z, at.heading + 2.5);
      const now = c.door()!.current()!;
      const tentAt = place(at, LAYOUT.tent);
      if (Math.hypot(now.x - at.x, now.z - at.z) < 3 || Math.hypot(now.x - tentAt.x, now.z - tentAt.z) < 3.2) return toast('Genau da soll das Zelt hin. Fahr den Wagen ein Stück weg.');
    }
    const moved = camp;
    strike(false);
    // the camping estate brings its own tent
    const own = c.door()?.current();
    const roof = own?.kind === CAMPER && Math.hypot(own.x - at.x, own.z - at.z) < 14 && c.door()!.roofTent?.(own.id, 'open') ? own.id : null;
    if (!roof) cloth++;
    camp = { site, at, roof };
    if (pitch?.site !== site) buildPitch(site);
    buildCamp(camp);
    const stand = place(at, { x: 0.6, z: 2.4 });
    events.emit('screen.dip', {});
    events.emit('sound.play', { name: 'cloth', gain: 0.8 });
    player.teleport(stand.x, stand.z, at.heading);
    toast(roof ? 'Klappe auf, Bett fertig. Nebenan sucht noch einer seine Heringe.' : moved?.site ? 'Altes Zelt eingepackt, neues steht. Diesmal ohne übrige Stangen.' : 'Zelt steht. Zwei Stangen sind übrig. Wird schon.', 5);
    c.commit();
  }

  function strike(told = true): void {
    if (!camp) return;
    stand();
    if (camp.roof) c.door()?.roofTent?.(camp.roof, 'closed');
    camp = null;
    clearCamp();
    if (!told) return;
    events.emit('screen.dip', {});
    events.emit('sound.play', { name: 'cloth', gain: 0.8 });
    toast('Alles eingepackt. Der Platz sieht aus wie vorher. Fast.');
    c.commit();
  }

  /** Level ground, no carriageway: asked while the off-roader stands. */
  function couldOpen(): boolean {
    const car = c.door()?.current();
    if (!car || !ROOFS.includes(car.kind) || player.mode !== 'car') return false;
    if (world.nearestRoad(car.x, car.z, { for: 'car', maxDistance: 3 })) return false;
    const h = (x: number, z: number): number => {
      const p = place(car, { x, z });
      return floor(p.x, p.z) ?? 1e3;
    };
    return tilt({ front: h(0, -1.5), back: h(0, 1.5), left: h(-0.9, 0), right: h(0.9, 0) }, 3, 1.8) < LEVEL;
  }

  function openRoof(): void {
    const door = c.door();
    const car = door?.current();
    if (!door?.roofTent || !car || !ROOFS.includes(car.kind) || player.mode !== 'car') return;
    const no = why();
    if (no) return toast(no);
    if (player.getSpeed() > 0.5) return toast('Erst anhalten.');
    if (world.nearestRoad(car.x, car.z, { for: 'car', maxDistance: 3 })) return toast('Mitten auf der Straße? Such dir ein Plätzchen daneben.');
    if (!couldOpen()) return toast('Zu schief. Da rollst du im Schlaf vom Dach.');
    // the fire: beside the ladder, or wherever there is room round the car
    const y = floor(car.x, car.z) ?? 0;
    const free = [{ x: 4.8, z: 0.4 }, { x: 4.6, z: 2.6 }, { x: 4.6, z: -2 }, { x: -4.2, z: 0 }, { x: 0, z: 5.6 }, { x: 0, z: -5.6 }].find((l) => {
      const p = place(car, l);
      return Math.abs((floor(p.x, p.z) ?? 1e3) - y) < 0.7 && !world.nearestRoad(p.x, p.z, { for: 'car', maxDistance: 2.5 }) && door.fits(p.x, p.z, car.heading, 'moped');
    });
    if (!free) return toast('Kein Platz fürs Feuer. Ein paar Meter weiter vielleicht.');
    if (!player.exitVehicle()) return toast('Hier kommst du nicht raus.');
    if (!door.roofTent(car.id, 'open')) return toast('Das Dachzelt klemmt.');
    strike(false);
    const f = place(car, free);
    // the frame looks from the seat over the fire to the car
    camp = { site: null, at: { ...f, heading: Math.atan2(-(car.x - f.x), -(car.z - f.z)) }, roof: car.id };
    buildCamp(camp);
    const p = place(camp.at, { x: 0.6, z: 2.4 });
    events.emit('screen.dip', {});
    events.emit('sound.play', { name: 'cloth', gain: 0.8 });
    player.teleport(p.x, p.z, camp.at.heading);
    toast('Dachzelt auf, Feuer an. Aussicht: unbezahlbar, also umsonst.', 5);
  }

  // ---------------------------------------------------------------- at the fire
  const keys = (): void => toast(`${prompt('fire')} – was machen · ${prompt('decline')} – aufstehen`, 6);
  function sit(told = true): void {
    if (!camp || seat) return;
    seat = { yaw: 0, pitch: -0.06, t: 0, near: 0, hold: 0.4 };
    player.setInputMode('arcade');
    events.emit('hud.quiet', { on: true });
    view(0);
    if (told) keys();
  }
  function stand(): void {
    if (!seat) return;
    endGrill();
    seat = null;
    player.setCamera(null);
    player.setInputMode('normal');
    events.emit('hud.quiet', { on: false });
  }
  /** Low, a few metres from the fire, the water behind it; the picture breathes a little. */
  function view(dt: number): void {
    if (!seat || !camp) return;
    seat.t += dt;
    seat.hold = menu.open ? 0.35 : seat.hold - dt;
    seat.near += ((grill ? 1 : 0) - seat.near) * Math.min(1, dt * 3);
    const k = seat.near;
    const p = place(camp.at, { x: LAYOUT.seat.x * (1 - 0.55 * k), z: LAYOUT.seat.z * (1 - 0.52 * k) });
    const f = floor(p.x, p.z) ?? 0;
    const breath = Math.sin(seat.t * 1.25);
    const y = f + 1.12 + 0.32 * k + 0.012 * breath;
    const ahead = Math.atan2(-(camp.at.x - p.x), -(camp.at.z - p.z));
    player.setCamera({ x: p.x, y, z: p.z, heading: ahead + (seat.yaw + 0.004 * Math.sin(seat.t * 0.41)) * (1 - k), pitch: seat.pitch * (1 - k) - 0.42 * k + 0.003 * breath, fov: 58 - 8 * k });
  }

  /** Back from the bank. */
  function toFire(sits: boolean): void {
    if (!camp) return;
    const p = place(camp.at, { x: 0.6, z: 2.4 });
    if (near(p) > 3) (events.emit('screen.dip', {}), player.teleport(p.x, p.z, camp.at.heading));
    if (sits) sit();
  }

  function campMenu(): void {
    if (!camp) return;
    const { clock } = c;
    const no = why();
    if (no) return toast(no);
    if (clock) wake ??= wakeHour((((clock.hours() % 24) + 24) % 24), (h) => clock.sun(clock.hours() + hoursUntil(clock.hours(), h)).elevation > 0);
    const from = seat;
    // from a pitch towards its water, from a roof tent wherever some is near
    const down = water?.bank(camp.at.x, camp.at.z, camp.site?.id ?? 'dachzelt', camp.site ? camp.at.heading : null, 75) ?? null;
    menu.show({
      id: 'camp',
      title: camp.site?.name ?? 'Unterm Dachzelt',
      ...(clock && { note: `Es ist ${clockText(clock.hours())}.` }),
      verb: 'machen',
      back: from ? 'weiter ins Feuer gucken' : 'nix',
      rows: () => [
        ...(seat ? [] : [{ id: 'camp-sit', label: 'Ans Feuer setzen', detail: 'gucken, wie es brennt', enabled: true, run: () => (menu.close(), sit()) }]),
        { id: 'camp-sleep', label: clock ? `Schlafen bis ${wake} Uhr` : 'Schlafen', detail: 'speichert · danach Nitro voll', enabled: true, run: () => (menu.close(), sleep()) },
        ...(clock ? [{ id: 'camp-wake', label: 'Wecker stellen', detail: `steht auf ${wake} Uhr`, enabled: true, run: () => void (wake = nextWake(wake!)) }] : []),
        { id: 'camp-grill', label: 'Würstchen grillen', detail: golden ? `Bestwert: ${golden} von ${SIDES} Seiten goldbraun` : 'drei Stück, zwei Seiten, eine Taste', enabled: true, run: () => (menu.close(), startGrill()) },
        ...(water && down ? [{ id: 'camp-water', label: 'Ans Wasser', detail: water.hint, enabled: true, run: () => (menu.close(), stand(), water.open(down, () => camp && !seat && !player.flying && toFire(from !== null))) }] : []),
        { id: 'camp-strike', label: camp?.roof ? 'Dachzelt zuklappen' : 'Zelt abbauen', detail: 'Feuer aus, alles einpacken', enabled: true, run: () => (menu.close(), strike()) },
      ],
    });
  }

  // ---------------------------------------------------------------- the night
  function sleep(): void {
    if (!camp || night) return;
    sit(false);
    const from = c.clock?.seconds ?? 0;
    night = { t: 0, from, to: c.clock ? c.clock.secondsFor(c.clock.hours() + hoursUntil(c.clock.hours(), wake ?? 9)) : 0 };
    events.emit('screen.black', { on: true, text: c.clock ? clockText(c.clock.hours()) : 'Zzz' });
    events.emit('sound.play', { name: 'cloth', gain: 0.5 });
  }
  function sleeping(dt: number): void {
    const n = night!;
    const before = n.t;
    n.t += dt;
    const { clock } = c;
    if (clock) {
      // it is black before the first minute jumps
      const k = Math.min(1, Math.max(0, (n.t - NIGHT.black) / NIGHT.run));
      const eased = k * k * (3 - 2 * k);
      const [a, b] = [clock.hours(n.from), clock.hours(n.to)];
      const h = clock.hours();
      if (k > 0) clock.seconds = k >= 1 ? n.to : clock.secondsFor(a + (b - a) * eased);
      if (k > 0) c.door()?.passHours?.(Math.max(0, clock.hours() - h));
      if (k > 0) events.emit('screen.black', { on: true, text: clockText(clock.hours()) });
    }
    if (before < NIGHT.black + NIGHT.run + NIGHT.rest && n.t >= NIGHT.black + NIGHT.run + NIGHT.rest) {
      night = null;
      nights++;
      slept = true;
      wake = null;
      c.refresh();
      events.emit('screen.black', { on: false });
      const door = c.door();
      const p = player.getPosition();
      toast(`${clock ? `${clockText(clock.hours())}. ` : ''}${door ? `${door.weather(p.x, p.z).label}. ` : ''}${MORNINGS[(nights - 1) % MORNINGS.length]} Nitro voll, gespeichert.`, 7);
      keys();
      c.commit();
    }
  }

  // ---------------------------------------------------------------- sausages
  function startGrill(): void {
    if (!camp) return;
    sit(false);
    endGrill();
    const model = grillModel();
    put(model.root, camp.at, { x: 0, z: 0 });
    grill = { rules: new Grill(), model, note: '', over: false, wait: 0.4 };
    events.emit('arcade.start', { id: 'camp-grill', name: 'Würstchen', rule: 'Wenden, wenn sie goldbraun sind. Sechs Seiten.', keys: [`${prompt('fire')} – wenden`, `${prompt('decline')} – satt`], world: true });
  }
  function endGrill(): void {
    if (!grill) return;
    disposeAll(grill.model.root);
    if (fire) fire.flare = false;
    grill = null;
    events.emit('arcade.close', {});
  }
  function grilling(dt: number, pressed: boolean): void {
    const g = grill!;
    if ((g.wait -= dt) > 0) pressed = false;
    if (g.over) {
      if (pressed) startGrill();
      return;
    }
    if (g.wait <= 0) {
      const side = pressed ? g.rules.turn() : g.rules.step(dt);
      if (side) {
        g.note = pickOne(TURNED[side]);
        events.emit('sound.play', { name: side === 'gold' ? 'ui_confirm' : 'ui_back', gain: 0.6 });
        if (g.rules.over) finishGrill(g);
      }
    }
    const { rules, model } = g;
    const lying = Math.min(2, Math.floor(rules.sides.length / 2));
    model.sausages.forEach((m, i) => {
      const sides = rules.sides.slice(i * 2, i * 2 + 2);
      const shown = i === lying && !rules.over ? rules.heat : sides.length ? ({ pale: 0.4, gold: 0.75, burnt: 1.1 } as const)[sides[sides.length - 1]!] : 0;
      brown(m.material.color, shown);
      m.material.emissive.copy(m.material.color).multiplyScalar(0.4); // the embers are under it, the lamp of the fire is not
      m.position.y = -1.13 + 0.026 + (i === lying && !rules.over ? 0.012 * Math.abs(Math.sin(seat!.t * 9)) * rules.heat : 0);
    });
    model.swing.rotation.set(0.02 * Math.sin(seat!.t * 1.3), 0.15 * Math.sin(seat!.t * 0.5), 0.02 * Math.cos(seat!.t * 1.1));
    const h = rules.heat;
    if (fire) fire.flare = rules.flaring && !g.over;
    events.emit('arcade.state', {
      countdown: null, score: rules.golden, left: SIDES - rules.sides.length, total: SIDES, crosshair: false, cover: 0,
      bars: g.over ? [] : [{ id: 'heat', label: 'Wurst', value: h, text: rules.flaring ? 'Stichflamme!' : h < GOLD[0] ? 'blass' : h <= GOLD[1] ? 'JETZT' : 'schwarz', alarm: h > GOLD[1] || rules.flaring }],
      note: g.note,
    });
  }
  function finishGrill(g: NonNullable<typeof grill>): void {
    g.over = true;
    g.wait = 0.8;
    const n = g.rules.golden;
    const best = n > golden;
    golden = Math.max(golden, n);
    const today = Math.floor((c.clock?.hours() ?? 0) / 24);
    let extra = '';
    if (n >= 5 && sold !== today) {
      sold = today;
      c.earn(SELLS, 'Wurst verkauft');
      extra = ' Der Angler von nebenan kauft dir eine ab.';
    }
    g.note = `${n} von ${SIDES} goldbraun${best ? ', Bestwert' : ''}.${n <= 1 ? ' Es gibt ja noch Brötchen.' : ''}${extra} ${prompt('fire')} – nochmal`;
    c.commit();
  }

  events.on('input.aim', (a) => {
    if (!seat || menu.open || night) return;
    if (grill) return void (pressed ||= a.primary);
    seat.yaw = Math.max(-1.15, Math.min(1.15, seat.yaw - a.dx));
    seat.pitch = Math.max(-0.45, Math.min(0.7, seat.pitch - a.dy));
    if (a.primary && seat.hold <= 0) campMenu();
  });
  let pressed = false;
  events.on('input.decline', () => {
    if (menu.open || night) return;
    if (grill) return endGrill();
    if (seat) return stand();
    if (player.mode === 'car' && !player.flying && stood > 0.6 && c.door()?.current()?.kind === SUV) openRoof();
  });

  // ---------------------------------------------------------------- what the street mode calls
  const siteHere = (): CampSite | null => SITES.find((s) => near(s) < (player.mode === 'car' ? REACH.car : REACH.foot)) ?? null;

  function around(): void {
    const p = player.getPosition();
    const known = (s: { x: number; z: number }): boolean => floor(s.x, s.z) !== null && (world.isSolid?.(s.x, s.z) ?? true);
    if (pitch && near(pitch.site) > GONE) clearPitch();
    if (!pitch) {
      const s = SITES.find((o) => near(o) < BUILT && known(o));
      if (s) buildPitch(s);
    }
    if (camp && built && near(camp.at) > GONE) clearCamp();
    if (camp && !built && near(camp.at) < BUILT && known(camp.at)) buildCamp(camp);
    if (!marks) marks = new Map();
    for (const s of SITES) {
      if (marks.has(s.id) || Math.hypot(s.x - p.x, s.z - p.z) > 520 || !known(s)) continue;
      marks.set(s.id, new Mark(c.scene, s.x, floor(s.x, s.z)!, s.z, 0xc8e06a, 3.4));
    }
  }

  return {
    get seated() {
      return seat !== null || !!water?.active;
    },
    update(dt, quiet) {
      water?.update(dt, quiet);
      if ((look -= dt) <= 0) {
        look = 0.5;
        around();
        level = couldOpen();
        const p = player.getPosition();
        const by = water && player.mode === 'foot' ? SITES.find((s) => near(s) < 90) : undefined;
        shore = by ? water!.bank(p.x, p.z, by.id, null, 5) : null;
      }
      const s = c.state();
      const p = player.getPosition();
      for (const [id, m] of marks ?? []) m.update(dt, p, !s.racing && !s.job && !seat && camp?.site?.id !== id);
      stood = player.mode === 'car' && player.getSpeed() < 0.4 ? stood + dt : 0;
      const door = c.door();
      if (camp?.roof && door) {
        const car = door.current();
        // drives off, or it is gone: the tent folds itself, the fire is out
        if (!door.has(camp.roof) || door.tentUp?.(camp.roof) === false || (car?.id === camp.roof && player.mode === 'car' && player.getSpeed() > 1.2)) {
          strike(false);
          toast('Zelt zugeklappt, Feuer aus. Weiter gehts.', 3);
        }
      }
      fire?.update(dt, door?.rain?.() ?? 0, seat && camp ? place(camp.at, LAYOUT.seat) : p);
      if (seat && camp) {
        if (night) sleeping(dt);
        else if (s.chased || s.racing || near(camp.at) > 14) stand(); // somebody has other plans for him
        else if (grill && !quiet) grilling(dt, pressed);
        view(dt);
      }
      pressed = false;
    },
    action(e) {
      if (seat || water?.active) return { hint: '', run: () => undefined };
      if (player.mode === 'foot' && player.vehicleInReach()) return null;
      if (camp && player.mode === 'foot' && near(camp.at) < REACH.fire) return { hint: `${e} – Lager: Feuer, Schlafen, Würstchen`, run: campMenu };
      const site = siteHere();
      if (shore && water && (!site || camp?.site === site)) {
        const b = shore;
        return { hint: `${e} – ${water.hint}`, run: () => water.open(b) };
      }
      if (!site || camp?.site === site || player.getSpeed() > 6 || (player.mode === 'car' && player.getSpeed() > 1.5)) return null;
      return { hint: `${e} – ${c.door()?.camper?.() ? 'Lager' : 'Zelt'} aufschlagen: ${site.name}`, run: () => pitchAt(site) };
    },
    roofAction(e) {
      if (stood < 1 || !level || player.mode !== 'car' || !c.door()?.roofTent || c.door()?.current()?.kind !== SUV) return null;
      return {
        hint: `${e} – aussteigen · ${prompt('decline')} – Dachzelt aufklappen`,
        run: () => {
          if (!player.exitVehicle()) toast('Hier ist kein Platz zum Aussteigen.');
        },
      };
    },
    bagRows: () => (player.mode === 'car' && ROOFS.includes(c.door()?.current()?.kind) ? [{ id: 'camp-roof', label: 'Lager unterm Dachzelt', detail: 'Feuer daneben, Aussicht inklusive', enabled: true, run: () => (menu.close(), openRoof()) }] : []),
    marks: () => SITES.map((s) => ({ id: `camp-${s.id}`, kind: 'camp' as const, name: `Zeltplatz: ${s.name}`, x: s.x, z: s.z })),
    is: (what) => (what === 'pitched' ? camp !== null : slept),
    save: () => ({ ...(camp?.site && !camp.roof && { site: camp.site.id }), nights, cloth, golden, sold, ...(water && { water: water.save() }) }),
    restore(raw) {
      const s = (raw && typeof raw === 'object' ? raw : {}) as CampSave;
      const num = (v: unknown, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : or);
      water?.restore(s.water);
      stand();
      clearCamp();
      nights = num(s.nights, 0);
      slept = nights > 0;
      cloth = num(s.cloth, 0);
      golden = Math.min(SIDES, num(s.golden, 0));
      sold = num(s.sold, -1);
      const site = SITES.find((o) => o.id === s.site);
      camp = site ? { site, at: frameOf(site), roof: null } : null; // built when he is near
    },
    debugState: () => ({
      camp: camp && { site: camp.site?.id ?? null, roof: camp.roof, ...camp.at, built: !!built }, pitch: pitch?.site.id ?? null, seated: seat !== null, sleeping: night !== null, nights, wake, golden, level, stood, shore, water: water?.debugState() ?? null,
      grill: grill && { heat: grill.rules.heat, sides: grill.rules.sides, over: grill.over },
    }),
  };
}

function brown(out: THREE.Color, heat: number): void {
  const steps: [number, number, number, number][] = [[0, 0.62, 0.28, 0.18], [0.6, 0.5, 0.17, 0.06], [0.86, 0.3, 0.08, 0.025], [1.05, 0.02, 0.016, 0.014]];
  const i = Math.max(1, steps.findIndex((s) => s[0] >= Math.min(1.05, heat)));
  const [a, b] = [steps[i - 1]!, steps[i]!];
  const k = Math.min(1, Math.max(0, (heat - a[0]) / (b[0] - a[0])));
  out.setRGB(a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k);
}
