// Blaulicht: the rules of being chased (interface: docs/dev/pursuit.md). Pure: no drawing,
// no world, no clock of its own. What the police can see comes in as `Senses`, what happened goes
// out as `PursuitEvent`s. Nobody ever rams, hits or
// shoots at people (only at tyres, shots.ts): the worst that can happen is `caught`.

import { apart, type XZ } from '../../core/coords';

export type Stage = 0 | 1 | 2 | 3 | 4 | 5;
export type Phase =
  | 'ruhe'
  /** Somebody shouts at you. */
  | 'zuruf'
  /** Somebody phoned, a patrol is on its way to the place of the deed. */
  | 'unterwegs'
  /** A patrol looks at you: behave normally. */
  | 'gucken'
  | 'jagd'
  /** They have lost you and search around the last place seen. */
  | 'suche'
  /** They have gone; for a while nothing may happen. */
  | 'nachlauf';

export const STAGE_NAMES = ['', 'Zuruf', 'Sie gucken', 'Hinterher', 'Alle Wagen', 'Hubschrauber'] as const;
/** One game day in seconds of play: 48 minutes. */
export const DAY = 48 * 60;

/**
 * What each star means once they have lost sight of him: every step longer, wider and with more units.
 * `search` seconds unseen until they give up, `radius` metres round the place where he was last seen,
 * `growth` of that circle in metres a second up to `maxRadius`, `cars` that are out.
 * From four stars on also the motorbike and road blocks, with five the helicopter (session.ts, orders).
 */
export const STARS = {
  1: { search: 120, radius: 60, growth: 0, maxRadius: 60, cars: 1 },
  2: { search: 150, radius: 80, growth: 1, maxRadius: 120, cars: 1 },
  3: { search: 190, radius: 100, growth: 2, maxRadius: 180, cars: 1 },
  4: { search: 240, radius: 130, growth: 3, maxRadius: 240, cars: 2 },
  5: { search: 300, radius: 160, growth: 3, maxRadius: 300, cars: 3 },
} as const satisfies Record<Exclude<Stage, 0>, { search: number; radius: number; growth: number; maxRadius: number; cars: number }>;
export const starOf = (stage: Stage): (typeof STARS)[Exclude<Stage, 0>] => STARS[Math.max(1, stage) as Exclude<Stage, 0>];

export const RULES = {
  /** Every stage is possible from the start of the game. */
  maxStage: 5 as Stage,
  shoutDistance: 25,
  shoutUnseen: 10,
  calmSeconds: 15,
  slipCosts: 5,
  slips: 3,
  /** Two slips within this time are one. */
  slipPause: 1.5,
  calmUnseen: 8,
  /** One star: in view this long without a break, and they have him: two stars, or a chase after a serious deed. */
  spotSeconds: 3,
  /** Without a description they suspect only somebody this close to the place of the deed. */
  strangerDistance: 25,
  lostSeconds: 5,
  /** In view without a break: one stage up. */
  viewSeconds: 60,
  skySeconds: 120,
  /** Outside the circle the time runs this much faster; `hotExtra` seconds more for somebody they know well. */
  outsideFactor: 1.25,
  hotExtra: 20,
  /** From this Ärger on every search lasts longer and patrols come twice as often. */
  hot: 60,
  cooldown: 30,
  holdFoot: 1.5,
  holdCar: 3,
  contactPause: 5,
  noteSeconds: DAY / 2,
} as const;

// ------------------------------------------------------------------ deeds and witnesses
interface DeedDef {
  stage: Stage;
  aerger: number;
  /** What somebody would say on the telephone. */
  text: string;
  /** Heard by neighbours, not only seen. */
  loud?: boolean;
  /** Nobody phones first: the one it was done to calls out, and they are after him at once (`Pursuit.grave`). */
  atOnce?: boolean;
}

/** Everything that can bring the police. Other parts report these with the event `deed.done`. */
export const DEEDS = {
  krach: { stage: 1, aerger: 3, text: 'macht Krach', loud: true },
  rasen: { stage: 1, aerger: 5, text: 'fährt über den Rasen' },
  streich: { stage: 1, aerger: 5, text: 'macht Klingelstreiche' },
  blech: { stage: 2, aerger: 8, text: 'hat was umgefahren', loud: true },
  schmiererei: { stage: 2, aerger: 8, text: 'hat die Wand beschmiert' },
  klettern: { stage: 2, aerger: 5, text: 'klettert über den Zaun' },
  /** Counts only in front of a patrol. */
  auffaellig: { stage: 2, aerger: 3, text: 'fährt wie eine gesengte Sau' },
  fahrzeugklau: { stage: 3, aerger: 15, text: 'fährt mit einem fremden Wagen weg' },
  /** Somebody was run into with a motor vehicle. He gets up again, but this is no dented bumper. */
  mensch: { stage: 3, aerger: 20, text: 'hat jemanden umgefahren', atOnce: true },
  bruch: { stage: 3, aerger: 15, text: 'bricht irgendwo ein', loud: true },
} as const satisfies Record<string, DeedDef>;
export type DeedId = keyof typeof DEEDS;
export const isDeed = (id: string): id is DeedId => Object.hasOwn(DEEDS, id);

/** A blow against something that somebody else hears or minds. Coming down on the ground after a jump is none. */
export const hitSomething = (e: { band: 'bump' | 'crash' | 'heavy'; what: string }): boolean => e.band !== 'bump' && e.what !== 'ground';

type WitnessKind = 'police' | 'shop' | 'window' | 'passerby';
export interface Witness extends XZ {
  kind: WitnessKind;
  id: string;
}
/** Metres in which a witness notices a deed, and seconds until his call is through. */
export const WITNESS = { shop: { reach: 15, call: 12 }, passerby: { reach: 25, call: 15 }, window: { reach: 25, call: 20 } } as const;

/** Who notices a deed: the police first (they are asked by sight, not by distance), else whoever phones soonest. */
export function witnessOf(deed: DeedId, at: XZ, around: readonly Witness[], canSee: (w: Witness) => boolean): Witness | null {
  const def: DeedDef = DEEDS[deed];
  let best: Witness | null = null;
  let bestCall = Infinity;
  for (const w of around) {
    if (w.kind === 'police') {
      if (canSee(w)) return w;
      continue;
    }
    const { reach, call } = WITNESS[w.kind];
    if (call >= bestCall || apart(w, at) > reach) continue;
    if (w.kind === 'window' && !def.loud) continue;
    if (!def.loud && !canSee(w)) continue;
    best = w;
    bestCall = call;
  }
  return best;
}

// ------------------------------------------------------------------ the note
/** What somebody sees of the player. */
export interface Look {
  clothes: string;
  /** "Kombi, dunkelblau", or null on foot. */
  vehicle: string | null;
  plate: string | null;
}

/** "Der Zettel": what they are looking for. */
export class Note {
  clothes: string | null = null;
  vehicle: string | null = null;
  plate: string | null = null;
  left = 0;

  /** Somebody at `distance` has a good look. The plate needs `behind` seconds right behind the vehicle. */
  see(look: Look, distance: number, behind = 0): void {
    if (look.vehicle) this.vehicle = look.vehicle;
    else if (distance <= 25) this.clothes = look.clothes; // in a car only the car is seen
    if (look.plate && distance <= 15 && behind >= 2) this.plate = look.plate;
    this.left = RULES.noteSeconds;
  }

  matches(look: Look): boolean {
    if (this.left <= 0) return false;
    return look.vehicle ? look.vehicle === this.vehicle || (look.plate !== null && look.plate === this.plate) : look.clothes === this.clothes;
  }

  get empty(): boolean {
    return this.left <= 0 || !(this.clothes || this.vehicle || this.plate);
  }

  update(dt: number): void {
    if (this.left > 0 && (this.left -= dt) <= 0) this.clear();
  }

  clear(): void {
    this.clothes = this.vehicle = this.plate = null;
    this.left = 0;
  }

  lines(): string[] {
    return this.empty ? [] : [this.clothes, this.vehicle, this.plate && `Kennzeichen ${this.plate}`].filter((l): l is string => !!l);
  }

  toJSON(): { clothes: string | null; vehicle: string | null; plate: string | null; left: number } {
    return { clothes: this.clothes, vehicle: this.vehicle, plate: this.plate, left: Math.round(this.left) };
  }
}

// ------------------------------------------------------------------ the chase
export interface Senses extends XZ {
  inVehicle: boolean;
  aerger: number;
  /** The witness who shouted. */
  witnessDistance: number;
  witnessSees: boolean;
  /** Some officer, patrol or the helicopter has eyes on the player right now. */
  seen: boolean;
  /** The first car of a chase is still on its way and is told by radio where he is: nobody can lose him yet. */
  coming: boolean;
  /** … and what they see is on the note. */
  matches: boolean;
  /** Stage 2: one of the signs is broken / the player runs for it. */
  slip: boolean;
  fleeing: boolean;
  /** An officer has the player by the sleeve, or his vehicle is boxed in. */
  held: boolean;
}

export type PursuitEvent =
  | { type: 'stage'; stage: Stage; phase: Phase }
  | { type: 'shout'; witness: Witness; deed: DeedId }
  | { type: 'call'; witness: Witness; seconds: number }
  | { type: 'dispatch'; x: number; z: number }
  | { type: 'lost'; x: number; z: number }
  | { type: 'gone' }
  /** Over without being caught, after stage `from`. */
  | { type: 'escaped'; from: Stage; how: string }
  | { type: 'caught'; stage: Stage; gaveUp: boolean };

interface SearchArea extends XZ {
  radius: number;
  left: number;
  total: number;
}

export class Pursuit {
  phase: Phase = 'ruhe';
  /** Stage of the chase, or the remembered one while they search and in the time after. */
  stage: Stage = 0;
  search: SearchArea | null = null;
  /** The last place where somebody saw the player. */
  last: XZ | null = null;
  readonly note = new Note();
  /** Somebody is on the telephone. */
  call: { witness: Witness; deed: DeedId; at: XZ; left: number; total: number; known: boolean } | null = null;
  /** One star: what a patrol is out for. Where they look is `search`. `known` = they know whom they want. */
  alarm: { at: XZ; stage: Stage; known: boolean } | null = null;
  /** One star: seconds they have had him in view. */
  spotted = 0;
  calm = 0;
  slips = 0;
  cooldown = 0;
  /** Seconds the helicopter stays; null while it is not there. */
  sky: number | null = null;
  /** The helicopter comes once per game day. */
  skyUsed = false;
  held = 0;
  shouter: Witness | null = null;
  private unseen = 0;
  private inView = 0;
  private sinceSlip = Infinity;
  private sinceContact = Infinity;
  /** They have checked the player and let him go. */
  private cleared = 0;
  private worst: Stage = 0;
  private how = 'weg';
  private out: PursuitEvent[] = [];

  constructor(public maxStage: Stage = RULES.maxStage) {}

  /** What the lamps show. */
  hud(): { stage: Stage; searching: boolean } {
    switch (this.phase) {
      case 'zuruf':
        return { stage: 1, searching: false };
      case 'unterwegs':
        return { stage: 1, searching: !this.spotted };
      case 'gucken':
        return { stage: 2, searching: this.unseen > 0.6 };
      case 'jagd':
        return { stage: this.stage, searching: this.unseen > 0.6 };
      case 'suche':
        return { stage: this.stage, searching: true };
      default:
        return { stage: 0, searching: false };
    }
  }

  /** Units with blue lights are after the player or search for him. */
  get hot(): boolean {
    return this.phase === 'jagd' || this.phase === 'suche';
  }

  take(): PursuitEvent[] {
    return this.out.splice(0);
  }

  /** Something was done. Without a witness nothing happens at all. */
  deed(id: DeedId, at: XZ, witness: Witness | null): boolean {
    if (!witness) return false;
    const def: DeedDef = DEEDS[id];
    const byPolice = witness.kind === 'police';
    if (def.atOnce) return this.grave(at, byPolice);
    if (this.phase === 'nachlauf') {
      if (byPolice) this.chase(this.stage);
      else this.startSearch(at);
      return true;
    }
    if (this.hot) {
      if (byPolice || this.phase === 'suche') this.raise();
      if (this.phase === 'suche' && !byPolice) this.startSearch(at); // somebody told them where
      return true;
    }
    if (byPolice) {
      if (this.phase === 'unterwegs' && def.stage < 3 && this.alarm) this.alarm.known = true; // now they know whom to look at
      else if (def.stage >= 3 || this.phase === 'gucken') this.chase(3);
      else if (def.stage === 2) this.look();
      else this.shout(witness, id);
      return true;
    }
    if (this.phase === 'ruhe' || this.phase === 'zuruf') this.shout(witness, id);
    // a small thing is only shouted about, except by a shopkeeper
    if ((def.stage >= 2 || witness.kind === 'shop') && !this.call) {
      const seconds = WITNESS[witness.kind as keyof typeof WITNESS].call;
      this.call = { witness, deed: id, at: { ...at }, left: seconds, total: seconds, known: true };
      this.out.push({ type: 'call', witness, seconds });
    }
    return true;
  }

  /** Three stars at once, four before the eyes of the police; two more than there are when they are after him already. */
  private grave(at: XZ, byPolice: boolean): boolean {
    if (!this.hot) {
      this.chase(Math.max(this.phase === 'nachlauf' ? this.stage : 0, byPolice ? 4 : 3) as Stage);
      return true;
    }
    this.raise();
    this.raise();
    if (this.phase === 'suche' && !byPolice) this.startSearch(at);
    return true;
  }

  private dispatch(at: XZ, stage: Stage, known: boolean): void {
    this.alarm = { at, stage, known };
    this.out.push({ type: 'dispatch', ...at });
    if (this.phase === 'ruhe' || this.phase === 'zuruf') this.enter('unterwegs', 1);
    if (this.phase === 'unterwegs') this.lookAround(at, 1);
  }

  /** A bell rings at the station: a break-in, nobody had to phone. */
  ring(at: XZ, known: boolean): boolean {
    if (this.hot) return false;
    this.call = null;
    if (this.phase === 'gucken') this.chase(3); // they stand in front of him while it rings
    else {
      if (this.phase === 'nachlauf') this.rest('weg');
      this.dispatch({ x: at.x, z: at.z }, DEEDS.bruch.stage, known);
    }
    return true;
  }

  /** The player says sorry, pays, puts it back: over at once, no call. */
  sorry(): boolean {
    if (this.phase !== 'zuruf') return false;
    this.call = null;
    this.rest('entschuldigt');
    return true;
  }

  /** Their car was touched. */
  contact(): void {
    if (this.sinceContact < RULES.contactPause) return;
    this.sinceContact = 0;
    if (this.phase === 'jagd') this.raise();
    else if (this.phase !== 'suche') this.chase(3);
    else this.chase(this.stage);
  }

  /** Horn, engine, glass: draws a search to it, when it is inside the circle. */
  noise(x: number, z: number): void {
    const s = this.search;
    if ((this.phase !== 'suche' && this.phase !== 'unterwegs') || !s || apart({ x, z }, s) > s.radius) return;
    s.x = x;
    s.z = z;
  }

  /** New colour, new jacket, or behind the own front door, and nobody saw it. */
  vanish(how: string): boolean {
    if (this.phase === 'unterwegs' || this.phase === 'zuruf') {
      this.call = null;
      this.rest(how);
      return true;
    }
    if (this.phase !== 'suche') return false;
    this.how = how;
    this.after();
    return true;
  }

  /** "Schon gut." */
  giveUp(): boolean {
    if (this.phase !== 'gucken' && this.phase !== 'jagd') return false;
    this.catch(true);
    return true;
  }

  /** A chase nobody earned with a deed: somebody arranged one. */
  begin(stage: Stage, maxStage: Stage): void {
    this.reset();
    this.maxStage = maxStage;
    this.chase(stage);
  }

  /** How long nobody has seen the player. */
  get unseenFor(): number {
    return this.unseen;
  }

  /** Everything is over at once (a new game). */
  reset(): void {
    this.phase = 'ruhe';
    this.stage = 0;
    this.worst = 0;
    this.search = this.call = this.alarm = this.shouter = this.last = null;
    this.sky = null;
    this.spotted = this.calm = this.slips = this.cooldown = this.unseen = this.inView = this.held = 0;
    this.out.push({ type: 'stage', stage: 0, phase: 'ruhe' });
  }

  update(dt: number, s: Senses): void {
    this.note.update(dt);
    this.sinceSlip += dt;
    this.sinceContact += dt;
    this.cleared = Math.max(0, this.cleared - dt);
    if (s.seen) this.last = { x: s.x, z: s.z };
    this.unseen = s.seen || (s.coming && this.phase === 'jagd') ? 0 : this.unseen + dt;

    const call = this.call;
    if (call) {
      call.known = s.witnessSees; // out of sight before the call is through: they only report "somebody"
      if ((call.left -= dt) <= 0) {
        this.call = null;
        this.dispatch(call.at, DEEDS[call.deed].stage, call.known);
      }
    }

    switch (this.phase) {
      case 'ruhe':
        if (s.seen && s.matches && !this.cleared) this.look();
        break;
      case 'zuruf':
        if (s.witnessDistance > RULES.shoutDistance || (this.calm = s.witnessSees ? 0 : this.calm + dt) > RULES.shoutUnseen) this.rest('weg');
        break;
      case 'unterwegs': {
        const a = this.alarm;
        if (!a || !this.search) return this.rest('weg');
        if (s.seen && (a.known || s.matches || apart(s, a.at) < RULES.strangerDistance)) {
          a.known = true;
          this.lookAround(s, 1); // from here, and from the beginning
          if ((this.spotted += dt * this.keen) < RULES.spotSeconds) break;
          if (a.stage >= 3) this.chase(3);
          else this.look();
          break;
        }
        if (this.unseen > 1) this.spotted = 0;
        if (!this.runSearch(dt, s)) break;
        this.note.clear(); // with one star nothing is left of it
        this.rest('abgehängt');
        this.out.push({ type: 'escaped', from: 1, how: 'abgehängt' });
        break;
      }
      case 'gucken':
        this.watch(dt, s);
        break;
      case 'jagd':
        this.hunt(dt, s);
        break;
      case 'suche': {
        if (s.seen) return this.again();
        this.runSky(dt);
        if (this.runSearch(dt, s)) this.after();
        break;
      }
      case 'nachlauf':
        if (s.seen && s.matches) return this.again();
        if ((this.cooldown -= dt) <= 0) this.rest(this.how);
    }
  }

  private watch(dt: number, s: Senses): void {
    if (this.hold(dt, s)) return;
    if (s.fleeing && s.seen) return this.chase(3);
    if (s.slip && this.sinceSlip > RULES.slipPause) {
      this.sinceSlip = 0;
      this.slips += this.keen;
      this.calm = Math.max(0, this.calm - RULES.slipCosts);
      if (this.slips >= RULES.slips) return this.chase(3);
    }
    if (this.unseen >= RULES.calmUnseen) return this.startSearch(this.last ?? s);
    if (!s.slip && s.seen) this.calm += dt;
    if (this.calm >= RULES.calmSeconds) {
      this.cleared = 60;
      this.note.clear(); // they had a good look and it was nothing
      this.rest('ganz normal');
    }
  }

  private hunt(dt: number, s: Senses): void {
    if (this.hold(dt, s)) return;
    this.runSky(dt);
    if (this.unseen > 1) this.inView = 0;
    else if (s.seen) this.inView += dt;
    if (this.inView >= RULES.viewSeconds) this.raise();
    if (this.unseen >= RULES.lostSeconds) this.startSearch(this.last ?? s);
  }

  private hold(dt: number, s: Senses): boolean {
    this.held = s.held ? this.held + dt : Math.max(0, this.held - dt * 2);
    if (this.held < (s.inVehicle ? RULES.holdCar : RULES.holdFoot)) return false;
    this.catch(false);
    return true;
  }

  private runSky(dt: number): void {
    if (this.sky === null) return;
    this.sky -= dt;
    if (this.sky > 0) return;
    this.sky = null;
    if (this.stage === 5) this.enter(this.phase, 4);
  }

  private shout(witness: Witness, deed: DeedId): void {
    this.shouter = witness;
    this.calm = 0;
    this.out.push({ type: 'shout', witness, deed });
    this.enter('zuruf', 1);
  }

  private look(): void {
    this.calm = this.slips = this.held = this.unseen = 0;
    this.alarm = this.search = null;
    this.enter('gucken', 2);
  }

  /** They have found him again. */
  private again(): void {
    if (this.stage <= 2) this.look();
    else this.chase(this.stage);
  }

  private chase(stage: Stage): void {
    this.call = this.alarm = this.search = null;
    this.unseen = this.inView = this.held = 0;
    this.enter('jagd', Math.min(this.maxStage, Math.max(3, stage)) as Stage);
  }

  private raise(): void {
    this.inView = 0;
    let next = Math.min(this.maxStage, this.stage + 1) as Stage;
    if (next === 5 && this.skyUsed) next = 4;
    if (next <= this.stage) return;
    if (next === 5) {
      this.sky = RULES.skySeconds;
      this.skyUsed = true;
    }
    this.enter(this.phase, next);
  }

  /** A search from the beginning, round a place somebody told them or where they saw him. */
  private lookAround(at: XZ, stage: Stage): void {
    const { search, radius } = starOf(stage);
    const seconds = search + (this.aergerIsHot ? RULES.hotExtra : 0);
    this.last = { x: at.x, z: at.z };
    this.search = { x: at.x, z: at.z, radius, left: seconds, total: seconds };
  }

  /** Unseen: the time runs down. True when it is up. */
  private runSearch(dt: number, s: XZ): boolean {
    const area = this.search!;
    const { growth, maxRadius } = starOf(this.stage);
    area.radius = Math.min(maxRadius, area.radius + growth * dt);
    const outside = apart(s, area) > area.radius;
    return (area.left -= dt * (outside ? RULES.outsideFactor : 1)) <= 0;
  }

  private startSearch(at: XZ): void {
    this.lookAround(at, this.stage);
    this.how = 'abgehängt';
    this.held = 0;
    this.out.push({ type: 'lost', x: at.x, z: at.z });
    this.enter('suche', this.stage);
  }

  /** Set by the game before `update`; read when a search begins. */
  aergerIsHot = false;
  /** Set by the game before `update`: how much faster than usual they recognise him and lose patience. */
  keen = 1;

  private after(): void {
    this.search = null;
    this.sky = null;
    this.cooldown = RULES.cooldown;
    this.out.push({ type: 'gone' });
    this.enter('nachlauf', this.stage);
  }

  private rest(how: string): void {
    const from = this.worst;
    this.search = this.alarm = this.shouter = null;
    this.spotted = this.calm = this.slips = this.held = 0;
    this.sky = null;
    this.enter('ruhe', 0);
    this.worst = 0;
    if (from >= 2) this.out.push({ type: 'escaped', from, how });
  }

  private catch(gaveUp: boolean): void {
    const stage = this.stage;
    this.call = null;
    this.reset();
    this.note.clear();
    this.cleared = 60;
    this.out.push({ type: 'caught', stage, gaveUp });
  }

  private enter(phase: Phase, stage: Stage): void {
    if (phase === this.phase && stage === this.stage) return;
    this.phase = phase;
    this.stage = stage;
    if (phase !== 'nachlauf') this.worst = Math.max(this.worst, stage) as Stage;
    this.out.push({ type: 'stage', stage, phase });
  }
}

// ------------------------------------------------------------------ caught
interface Consequences {
  /** Cents. */
  fine: number;
  aerger: number;
  towed: boolean;
  /** A page in the Akte. */
  page: string | null;
  parents: 'none' | 'phone' | 'collect';
}

/** Share of the player's money a fine can take: a fifth, with a job that costs more (JobHook) up to half. */
const FINE_CAP = { usual: 0.2, job: 0.5 } as const;
/** Euros by stage, before the factor of a running job. */
export const FINES = [0, 0, 0, 10, 25, 50] as const;

/** All that being caught can mean. There is nothing else, whatever the player did. */
export function consequences(o: { stage: Stage; balance: number; inVehicle: boolean; gaveUp: boolean; fine?: number }): Consequences {
  const factor = o.fine ?? 1;
  const cap = Math.floor(Math.max(0, o.balance) * Math.min(FINE_CAP.job, FINE_CAP.usual * Math.max(1, factor)));
  // with something aboard that costs more, a talk is not the end of it
  const full = Math.min(cap, Math.round(FINES[factor > 1 ? Math.max(3, o.stage) : o.stage]! * 100 * factor));
  const serious = o.stage >= 3;
  return {
    fine: o.gaveUp ? Math.floor(full / 2) : full,
    aerger: o.gaveUp ? 10 : serious ? (o.inVehicle ? 25 : 20) : 5,
    towed: serious && o.inVehicle && !o.gaveUp,
    page: o.inVehicle && (serious || o.gaveUp) ? 'Führerschein' : null,
    parents: o.gaveUp ? 'phone' : serious ? 'collect' : 'none',
  };
}
