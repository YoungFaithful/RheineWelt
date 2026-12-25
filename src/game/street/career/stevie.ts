// Stevie, a bus driver he knows: his bus stands at a stop in Benrath, open, and whoever gets in drives its line on, as
// in any line bus (jobs/carry.ts). Here: where it stands and when, what the shift brings on top, and what the
// messages ask about it (content/phone.json, `stevie`). What he tells of his passengers is told in his texts only.
import type * as THREE from 'three';
import type { GameEvents } from '../../../core/events';
import type { PlayerApi, WorldApi } from '../../../core/types';
import type { Door } from '../door';
import { BUSES } from '../jobs/bus';
import { cityWays, poseAt, stopPlace } from '../jobs/carry';
import type { LineJob } from '../jobs/line';
import { Mark } from '../view';

export const STEVIE = {
  id: 'stevies-bus', kind: 'bus', ref: '730', to: 'Südallee', stop: 'Benrather Marktplatz',
  /** Share on top of what the stops paid, for the first shift of a day. */
  bonus: 0.15,
  /** Stops that make a shift, if it is not the whole line. */
  stops: 3,
  /** Share of the mood that rough driving may cost until he says something. */
  rough: 0.04,
  /** Days from the last shift, or the last time he asked, until he asks again. */
  days: 2,
} as const;

/** What a message can wait for: he has just taken over; so many stops served gently; it was rough; a shift is done; he asks again. */
export type StevieNews = 'in' | 'gentle' | 'rough' | 'done' | 'again';
type Ride = Pick<LineJob, 'earned' | 'served' | 'mood' | 'end'>;

/** The days and the shift. Pure. */
export class StevieShifts {
  /** Day of the last shift, and of the last time he asked; -1 = never. */
  last = -1;
  asked = -1;
  private ride: Ride | null = null;
  private mood = 1;
  private lost = 0;

  /** `ride`: the line that runs in his bus now. Returns the cents a shift that has just ended brings on top. */
  step(ride: Ride | null, day: number): number {
    let cents = 0;
    if (ride !== this.ride) {
      const was = this.ride;
      if (was && (was.end?.won || was.served >= STEVIE.stops)) {
        if (this.last < day) cents = Math.round((was.earned * STEVIE.bonus) / 100) * 100;
        this.last = day;
      }
      this.ride = ride;
      this.mood = ride?.mood.value ?? 1;
      this.lost = 0;
    }
    if (!ride) return cents;
    if (ride.mood.rough) this.lost += Math.max(0, this.mood - ride.mood.value);
    this.mood = ride.mood.value;
    return cents;
  }

  get riding(): boolean {
    return this.ride !== null;
  }

  /** His bus is to be had on this day. */
  open(day: number): boolean {
    return this.last < day;
  }

  is(what: StevieNews, day: number): boolean {
    const { ride } = this;
    if (what === 'done') return this.last >= 0;
    if (what === 'again') return this.last >= 0 && !ride && day >= Math.max(this.last, this.asked) + STEVIE.days;
    if (!ride) return false;
    const rough = this.lost > STEVIE.rough;
    return what === 'in' || (what === 'rough' ? rough : ride.served >= STEVIE.stops && !rough);
  }

  save(): { last: number; asked: number } {
    return { last: this.last, asked: this.asked };
  }

  restore(raw: unknown): void {
    const s = (raw && typeof raw === 'object' ? raw : {}) as { last?: unknown; asked?: unknown };
    const n = (v: unknown): number => (typeof v === 'number' && v >= 0 ? v : -1);
    [this.last, this.asked] = [n(s.last), n(s.asked)];
    this.ride = null;
  }
}

export interface StevieContext {
  scene: THREE.Scene;
  world: WorldApi;
  player: PlayerApi;
  door(): Door | null;
  /** The line that is driven now. */
  shift(): LineJob | null;
  /** Day of the game's calendar, counted from the first. */
  day(): number;
  /** He has written. */
  told(): boolean;
  pay(cents: number, label: string): void;
}

export interface Stevie {
  update(dt: number, shown: boolean): void;
  /** Counts up when `marks()` answers differently. */
  readonly stamp: number;
  marks(): GameEvents['map.marks']['marks'];
  /** A line runs in his bus. */
  readonly riding: boolean;
  is(what: StevieNews): boolean;
  /** He has asked again. */
  asked(): void;
  save(): unknown;
  restore(raw: unknown): void;
  debugState(): Record<string, unknown>;
}

/** So near the bus is put there, and no nearer than the eye notices unless it has to be, metres. */
const NEAR = 260;
/** One he left standing about within so many metres of himself is not taken from under his nose. */
const BESIDE = 60;
/** Metres the free spot may be off the stop; more with every try. */
const OFF = 10;

export function createStevie(c: StevieContext): Stevie | null {
  const way = cityWays().find((w) => w.ref === STEVIE.ref && w.to === STEVIE.to);
  const stop = way?.stops.find((s) => s.name === STEVIE.stop);
  if (!way || !stop) return null;
  const at = poseAt(way, stop.s);
  const shifts = new StevieShifts();
  let mark: Mark | null = null;
  /** It stands at the stop, and nobody has been in it since. */
  let there = false;
  let tries = 0;
  let next = 0;
  let stamp = 0;
  let was = false;
  const open = (): boolean => c.told() && shifts.open(c.day());

  function put(door: Door): void {
    const p = c.player.getPosition();
    if (Math.hypot(p.x - at.x, p.z - at.z) > NEAR || c.world.standAt(at.x, at.z) === null) return;
    const mine = door.current();
    if (mine?.id === STEVIE.id && Math.hypot(mine.x - p.x, mine.z - p.z) < BESIDE) return;
    door.remove(STEVIE.id); // the one of another day; else it would stand in its own way
    const { x, z, heading } = stopPlace(c.world, way!, stop!);
    const { nose } = BUSES[STEVIE.kind]!;
    const want = { x: x + Math.sin(heading) * nose, z: z + Math.cos(heading) * nose, heading };
    const spot = door.put(STEVIE.id, STEVIE.kind, want);
    if (!spot) return void tries++;
    if (Math.hypot(spot.x - want.x, spot.z - want.z) > OFF + 3 * tries || Math.cos(spot.heading - heading) < 0.9) {
      tries++; // another bus is at the stop just now
      return door.remove(STEVIE.id);
    }
    door.setLine?.(STEVIE.id, STEVIE.ref, STEVIE.to);
    there = true;
    tries = 0;
    mark?.dispose();
    mark = new Mark(c.scene, spot.x, (c.world.standAt(spot.x, spot.z) ?? 0) + c.world.roadLiftAt(spot.x, spot.z), spot.z, 0x8fd17a);
  }

  return {
    update(dt, shown) {
      const door = c.door();
      if (!door) return;
      const inside = c.player.mode === 'car' && door.current()?.id === STEVIE.id;
      if (inside) there = false;
      const cents = shifts.step(inside ? c.shift() : null, c.day());
      if (cents > 0) c.pay(cents, 'Stevies Zuschlag');
      const now = open();
      if (now !== was) stamp++;
      was = now;
      if (now && !there && !inside && (next -= dt) <= 0) {
        next = 2;
        put(door);
      }
      mark?.update(dt, c.player.getPosition(), shown && now && there);
    },
    get stamp() {
      return stamp;
    },
    marks: () => (open() ? [{ id: STEVIE.id, kind: 'line', name: `Stevies Bus: Linie ${STEVIE.ref}, ${STEVIE.stop}`, x: at.x, z: at.z }] : []),
    get riding() {
      return shifts.riding;
    },
    is: (what) => shifts.is(what, c.day()),
    asked: () => void (shifts.asked = c.day()),
    save: () => shifts.save(),
    restore(raw) {
      shifts.restore(raw);
      there = false;
      stamp++;
    },
    debugState: () => ({ open: open(), there, riding: shifts.riding, x: at.x, z: at.z, ...shifts.save() }),
  };
}
