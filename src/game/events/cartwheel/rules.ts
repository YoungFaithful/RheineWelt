// The cartwheel race without a picture. Each half turn, from the feet to the hands and from the hands to the feet, wants one
// key, left and right in turn, at the moment when they touch the ground. In time = faster. Early draws to the left, late to the
// right: so the rhythm also keeps the line. Pure.

/** Metres of half a turn. */
export const HALF = 0.85;
/** Metres to either side until one is out of the lane and falls. */
export const LANE = 0.62;
/** Shares of a half turn: from here on a key counts for the coming touch, and until here after it. */
const EARLY = 0.55;
const LATE = 0.3;
const SLOWEST = 1.25;
const FASTEST = 2.75;
const DOWN = 1.3;

export type Key = 'left' | 'right';
export type Call = 'good' | 'early' | 'late' | 'wrong' | 'missed' | 'fell';

export class Wheel {
  /** Metres gone, metres beside the line (+ = right), half turns made. */
  at = 0;
  side = 0;
  halves = 0;
  /** 0 … 1: how round it runs. */
  flow = 0.3;
  /** Seconds on the ground still. */
  down = 0;
  time = 0;
  done = false;
  /** Share of touches in time. */
  hits = 0;
  touches = 0;
  private answered = -1;
  private judged = 0;

  constructor(readonly length: number) {}

  get speed(): number {
    return this.down > 0 || this.done ? 0 : SLOWEST + (FASTEST - SLOWEST) * this.flow;
  }
  /** The key for the next touch. */
  get wants(): Key {
    return this.next % 2 ? 'left' : 'right';
  }
  private get next(): number {
    const t = Math.round(this.halves + 0.5 - LATE);
    return Math.max(1, t === this.answered ? t + 1 : t);
  }
  /** 0 … 1 on the way to the next touch, for the plate. */
  get beat(): number {
    return this.halves % 1;
  }

  press(key: Key): Call | null {
    if (this.done || this.down > 0) return null;
    const touch = this.next;
    const off = this.halves - touch;
    if (off < -EARLY || off > LATE) return null; // much too early: nothing happens
    this.answered = touch;
    this.judged = Math.max(this.judged, touch);
    this.touches++;
    if (key !== (touch % 2 ? 'left' : 'right')) {
      this.flow = Math.max(0, this.flow - 0.24);
      this.side += key === 'left' ? -0.16 : 0.16;
      return this.fallen() ? 'fell' : 'wrong';
    }
    const e = off < 0 ? off / EARLY : off / LATE;
    const good = 1 - Math.abs(e);
    this.flow = Math.min(1, Math.max(0, this.flow + (good - 0.45) * 0.3));
    this.side += Math.sign(e) * Math.max(0, Math.abs(e) - 0.12) * 0.27;
    if (Math.abs(e) < 0.4) this.hits++;
    return this.fallen() ? 'fell' : Math.abs(e) < 0.4 ? 'good' : e < 0 ? 'early' : 'late';
  }

  step(dt: number): Call | null {
    if (this.done) return null;
    this.time += dt;
    if (this.down > 0) {
      this.down = Math.max(0, this.down - dt);
      return null;
    }
    const go = this.speed * dt;
    this.at += go;
    this.halves += go / HALF;
    if (this.at >= this.length) {
      this.time -= (this.at - this.length) / this.speed;
      this.at = this.length;
      this.done = true;
      return null;
    }
    // a touch without a key
    const past = Math.floor(this.halves - LATE);
    if (past > this.judged && past >= 1) {
      this.judged = past;
      if (this.answered < past) {
        this.touches++;
        this.flow = Math.max(0, this.flow - 0.2);
        this.side += (this.side >= 0 ? 1 : -1) * 0.1;
        return this.fallen() ? 'fell' : 'missed';
      }
    }
    return null;
  }

  private fallen(): boolean {
    if (Math.abs(this.side) <= LANE) return false;
    this.side *= 0.25;
    this.down = DOWN;
    this.flow = 0.2;
    // he gets up and starts from the feet, with the right key first or the left one, as the count has it
    this.halves = Math.ceil(this.halves / 2) * 2;
    this.answered = this.judged = this.halves;
    return true;
  }
}

/** A child in another lane: how sure (0 … 1) its keys are. */
export class Rival {
  readonly wheel: Wheel;
  private due = 0;

  constructor(length: number, readonly skill: number, private random: () => number) {
    this.wheel = new Wheel(length);
    this.plan();
  }
  /** Where, round the touch, it will press. */
  private plan(): void {
    const wide = 0.5 * (1 - this.skill) + 0.06;
    // whoever is off the line leans back towards it
    this.due = (this.random() + this.random() - 1) * wide - this.wheel.side * 0.28;
  }
  step(dt: number): Call | null {
    const w = this.wheel;
    const fell = w.step(dt);
    const near = w.halves - Math.round(w.halves);
    if (w.down <= 0 && Math.round(w.halves) >= 1 && near >= Math.max(-0.5, this.due)) {
      const said = w.press(Math.round(w.halves) % 2 ? 'left' : 'right');
      if (said) this.plan();
      return said === 'fell' ? said : fell;
    }
    return fell;
  }
}

/** Places by time; who is not there yet stands behind, the farther the better. */
export function ranking(wheels: readonly Wheel[]): number[] {
  const order = wheels.map((_, i) => i).sort((a, b) => {
    const [p, q] = [wheels[a]!, wheels[b]!];
    return p.done && q.done ? p.time - q.time : p.done !== q.done ? (p.done ? -1 : 1) : q.at - p.at;
  });
  const out: number[] = [];
  order.forEach((i, place) => (out[i] = place + 1));
  return out;
}
