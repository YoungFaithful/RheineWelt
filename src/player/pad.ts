// The controller's logic, without the browser (tests/unit/pad.test.ts): dead zones and curves,
// buttons to actions, menu repeat, pads without the standard layout, who turns the camera,
// what the pad rumbles for. src/player/gamepad.ts reads the real pad and feeds this.
import { PAD_BINDINGS, PAD_BUTTONS, sameBinding, type PadAction, type PadBinding, type PadButton, type PadContext, type PadMapping, type RawBinding, type StickAxis } from '../core/controller';

/** One reading: axes −1..1 (left x, left y, right x, right y; right and down positive), buttons 0..1 in the order of PAD_BUTTONS. */
export interface PadState {
  axes: number[];
  buttons: number[];
}

export const PAD = {
  /** Stick: ignored up to `inner`, full from `outer`. */
  inner: 0.12,
  outer: 0.95,
  /** Exponent of the response: 1 = straight, more = finer near the middle. */
  moveCurve: 1.2,
  lookCurve: 1.8,
  steerCurve: 1.5,
  triggerDead: 0.06,
  /** Steering keeps this share of the lock at top speed (the car itself already narrows it). */
  steerAtSpeed: 0.75,
  /** Camera, radians per second at full stick. */
  yawRate: 2.7,
  pitchRate: 1.7,
  menuDelay: 0.4,
  menuRepeat: 0.13,
  /** A press counts from here and ends below `release` (triggers and worn buttons). */
  press: 0.5,
  release: 0.3,
};

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Radial dead zone and curve: the direction stays, only the length changes. */
export function stick(x: number, y: number, curve = 1): { x: number; y: number } {
  const r = Math.hypot(x, y);
  if (!(r > PAD.inner)) return { x: 0, y: 0 };
  const k = Math.min(1, (r - PAD.inner) / (PAD.outer - PAD.inner)) ** curve / r;
  return { x: x * k, y: y * k };
}

export function trigger(v: number): number {
  return v > PAD.triggerDead ? Math.min(1, (v - PAD.triggerDead) / (1 - PAD.triggerDead)) : 0;
}

/** R2 forwards, L2 brake and reverse: −1..1. */
export const throttle = (r2: number, l2: number): number => trigger(r2) - trigger(l2);

/** Stick to steering, 1 = right. `speed01` = speed as a share of the car's top speed. */
export function steering(x: number, speed01: number): number {
  return stick(x, 0, PAD.steerCurve).x * (1 - (1 - PAD.steerAtSpeed) * clamp(speed01, 0, 1));
}

// ------------------------------------------------------------------ menu directions with repeat
export type MenuDir = 'menuUp' | 'menuDown' | 'menuLeft' | 'menuRight';

export class MenuRepeat {
  private dir: MenuDir | null = null;
  private wait = 0;
  /** A stick still pushed when the menu opens must not move anything: wait until it rests. */
  private armed = false;

  reset(): void {
    this.armed = false;
    this.dir = null;
  }

  /** Returns the direction whenever the selection should move one step. */
  update(dir: MenuDir | null, dt: number): MenuDir | null {
    if (dir === null) {
      this.armed = true;
      this.dir = null;
      return null;
    }
    if (!this.armed) return null;
    if (dir !== this.dir) {
      this.dir = dir;
      this.wait = PAD.menuDelay;
      return dir;
    }
    this.wait -= dt;
    if (this.wait > 0) return null;
    this.wait = PAD.menuRepeat;
    return dir;
  }
}

function menuDir(down: (b: PadButton) => boolean, x: number, y: number): MenuDir | null {
  if (down('up')) return 'menuUp';
  if (down('down')) return 'menuDown';
  if (down('left')) return 'menuLeft';
  if (down('right')) return 'menuRight';
  if (Math.max(Math.abs(x), Math.abs(y)) < 0.5) return null;
  return Math.abs(y) >= Math.abs(x) ? (y < 0 ? 'menuUp' : 'menuDown') : x < 0 ? 'menuLeft' : 'menuRight';
}

/** How often a button held for `s` seconds has repeated. */
const repeats = (s: number): number => (s < PAD.menuDelay ? 0 : 1 + Math.floor((s - PAD.menuDelay) / PAD.menuRepeat));

// ------------------------------------------------------------------ buttons and sticks to actions
export interface PadFrame {
  /** Something is pressed or a stick is clearly pushed: the pad is the device in use. */
  active: boolean;
  /** … and it was pressed or pushed just now: only this makes the pad the device in use again. */
  fresh: boolean;
  /** Actions raised in this frame. */
  pressed: PadAction[];
  held: Set<PadAction>;
  move: { x: number; y: number };
  look: { x: number; y: number };
  throttle: number;
  steer: number;
  /** A handbrake button of the car's layout is down, also in a mini-game. */
  handbrake: boolean;
}

const idleFrame = (): PadFrame => ({ active: false, fresh: false, pressed: [], held: new Set(), move: { x: 0, y: 0 }, look: { x: 0, y: 0 }, throttle: 0, steer: 0, handbrake: false });

const HANDBRAKE = PAD_BINDINGS.car.find((b) => b.action === 'handbrake')!.buttons.map((b) => PAD_BUTTONS.indexOf(b));

export class PadReader {
  private down = new Array<boolean>(PAD_BUTTONS.length).fill(false);
  private since = new Array<number>(PAD_BUTTONS.length).fill(0);
  private spent = new Array<boolean>(PAD_BUTTONS.length).fill(false);
  private context: PadContext | null = null;
  private repeat = new MenuRepeat();
  private sticks = [0, 0, 0, 0];
  /** Where the sticks stood when the keyboard took over; the middle again once they were let go. */
  private stood = [0, 0, 0, 0];

  /** The keyboard took over: sticks merely held no longer count as used. */
  settle(): void {
    this.stood = [...this.sticks];
  }

  /** Forgets everything held (pad gone). */
  reset(): void {
    this.sticks = [0, 0, 0, 0];
    this.stood = [0, 0, 0, 0];
    this.down.fill(false);
    this.spent.fill(false);
    this.repeat.reset();
  }

  /** Call once per frame with a reading in standard order. */
  update(s: PadState | null, context: PadContext, dt: number, speed01 = 0): PadFrame {
    const f = idleFrame();
    if (!s) {
      this.reset();
      return f;
    }
    if (context !== this.context) {
      // what is still held from before must not act in the new situation, except the pedals
      this.context = context;
      this.repeat.reset();
      this.down.forEach((d, i) => (this.spent[i] = d && PAD_BUTTONS[i] !== 'L2' && PAD_BUTTONS[i] !== 'R2'));
    }
    const bindings = PAD_BINDINGS[context];
    PAD_BUTTONS.forEach((name, i) => {
      const v = s.buttons[i] ?? 0;
      const was = this.down[i]!;
      const is = v >= (was ? PAD.release : PAD.press);
      this.down[i] = is;
      if (is) f.active = true;
      if (is && !was) {
        f.fresh = true;
        this.spent[i] = false;
        this.since[i] = 0;
      }
      const mine = bindings.filter((b) => b.buttons.includes(name));
      const fire = (b: PadBinding): void => void (f.pressed.includes(b.action) || f.pressed.push(b.action));
      if (is && !this.spent[i]) {
        const before = this.since[i]!;
        if (was) this.since[i]! += dt;
        for (const b of mine) {
          if ((b.how ?? 'press') === 'press') {
            f.held.add(b.action);
            if (!was || (b.repeat && repeats(this.since[i]!) > repeats(before))) fire(b);
          } else if (b.how === 'hold' && this.since[i]! >= (b.after ?? 0.5)) {
            fire(b);
            this.spent[i] = true;
          }
        }
      } else if (!is && was) {
        if (!this.spent[i]) for (const b of mine) if (b.how === 'tap') fire(b);
        this.spent[i] = false;
      }
    });

    const [lx = 0, ly = 0, rx = 0, ry = 0] = s.axes;
    this.sticks = [lx, ly, rx, ry];
    for (const [i, x, y] of [[0, lx, ly], [2, rx, ry]] as const) {
      if (Math.hypot(x, y) <= 0.3) this.stood[i] = this.stood[i + 1] = 0;
      else {
        f.active = true;
        if (Math.hypot(x - this.stood[i]!, y - this.stood[i + 1]!) > 0.3) f.fresh = true;
      }
    }
    f.look = stick(rx, ry, PAD.lookCurve);
    // 'arcade': a mini-game in a scene of its own reads the left stick as its `move`; on a bicycle it is his weight as well
    if (context === 'foot' || context === 'menu' || context === 'air' || context === 'plane' || context === 'arcade' || context === 'cycle') f.move = stick(lx, ly, PAD.moveCurve);
    // 'arcade' as well: a mini-game with a car reads pedals and wheel as its `drive`
    if (context === 'car' || context === 'cycle' || context === 'arcade') {
      f.handbrake = HANDBRAKE.some((i) => this.down[i] && !this.spent[i]);
      f.steer = steering(lx, speed01);
      f.throttle = throttle(s.buttons[7] ?? 0, s.buttons[6] ?? 0);
    }
    if (context === 'menu' || context === 'air' || context === 'plane') f.throttle = throttle(s.buttons[7] ?? 0, s.buttons[6] ?? 0);
    if (context === 'menu' || context === 'dialogue') {
      const step = this.repeat.update(menuDir((b) => this.down[PAD_BUTTONS.indexOf(b)]!, lx, ly), dt);
      if (step) f.pressed.push(step);
    }
    return f;
  }
}

// ------------------------------------------------------------------ pads without the standard layout
/** Full turn of a d-pad that reports itself as one axis: eight steps of 2/7, resting outside −1..1. */
const HAT_TURN = 16 / 7;

function amount(b: RawBinding | undefined, raw: PadState): number {
  if (!b) return 0;
  if ('button' in b) return raw.buttons[b.button] ?? 0;
  const v = raw.axes[b.axis] ?? b.rest;
  if (Math.abs(b.rest) > 1.05) {
    if (Math.abs(v) > 1.05) return 0;
    const d = Math.abs(v - b.value) % HAT_TURN;
    return Math.min(d, HAT_TURN - d) < 0.35 ? 1 : 0; // a diagonal counts for both directions
  }
  return clamp((v - b.rest) / (b.value - b.rest || 1), -1, 1);
}

/** An unknown pad's reading, in standard order. */
export function applyMapping(raw: PadState, m: PadMapping): PadState {
  const axis = (a: StickAxis): number => amount(m[a], raw);
  return { axes: [axis('LX'), axis('LY'), axis('RX'), axis('RY')], buttons: PAD_BUTTONS.map((b) => Math.max(0, amount(m[b], raw))) };
}

/** Remap screen: waits for one control after another to be used. */
export class PadCapture {
  private rest: PadState | null = null;
  private waitRelease = false;

  /** Returns what was just used, once per press; `taken` are answers that do not count again. */
  update(raw: PadState | null, taken: RawBinding[] = []): RawBinding | null {
    if (!raw) return null;
    const rest = (this.rest ??= { axes: [...raw.axes], buttons: [...raw.buttons] });
    rest.buttons.forEach((v, i) => (rest.buttons[i] = Math.min(v, raw.buttons[i] ?? 0))); // held when the screen opened: counts once let go
    const button = raw.buttons.findIndex((v, i) => v > 0.5 && (rest.buttons[i] ?? 0) <= 0.5);
    const axis = raw.axes.findIndex((v, i) => {
      const r = rest.axes[i] ?? 0;
      return Math.abs(v - r) > (Math.abs(r) > 1.05 ? 0.25 : 0.6); // a hat's "left" is only 0.57 from its rest
    });
    if (button < 0 && axis < 0) {
      // released, but a stick may still be on its way back
      if (raw.axes.every((v, i) => Math.abs(v - (rest.axes[i] ?? 0)) < 0.3)) this.waitRelease = false;
      return null;
    }
    if (this.waitRelease) return null;
    this.waitRelease = true;
    let found: RawBinding;
    if (button >= 0) found = { button };
    else {
      const r = rest.axes[axis]!;
      const v = raw.axes[axis]!;
      // a hat keeps the exact value, sticks and triggers go to their end
      found = { axis, rest: r, value: Math.abs(r) > 1.05 ? v : Math.sign(v - r) };
    }
    return taken.some((t) => sameBinding(t, found)) ? null : found;
  }
}

// ------------------------------------------------------------------ camera: mouse or stick
/** Whichever moved last turns the camera. A stick merely held loses to the mouse until it moves again. */
export class LookOwner {
  owner: 'mouse' | 'pad' = 'mouse';
  private at = { x: 0, y: 0 };

  mouse(dx: number, dy: number, pad: { x: number; y: number }): void {
    if (Math.abs(dx) + Math.abs(dy) < 2) return; // a bumped table is not a movement
    this.owner = 'mouse';
    this.at = { ...pad };
  }

  /** The stick's part of the camera movement in this frame. */
  pad(look: { x: number; y: number }): { x: number; y: number } {
    if (this.owner === 'mouse') {
      if (look.x === 0 && look.y === 0) this.at = { x: 0, y: 0 };
      if (Math.hypot(look.x - this.at.x, look.y - this.at.y) > 0.1) this.owner = 'pad';
    }
    return this.owner === 'pad' ? look : { x: 0, y: 0 };
  }
}

// ------------------------------------------------------------------ rumble
export interface Shake {
  strong: number;
  weak: number;
  ms: number;
}

/** A bang: change of the car's velocity within one step (m/s), far beyond what brakes can do. */
export function crashShake(dv: number): Shake | null {
  if (dv < 0.9) return null;
  const k = clamp((dv - 0.9) / 5, 0, 1);
  return { strong: 0.35 + 0.65 * k, weak: 0.3 + 0.5 * k, ms: 140 + 220 * k };
}

/** An axle over a kerb: a short knock. */
export const kerbShake = (hard: number): Shake => ({ strong: 0.15 + 0.4 * hard, weak: 0.1 + 0.25 * hard, ms: 60 + 50 * hard });

/** Landing after a fall of `drop` metres; an ordinary jump on level ground stays quiet. */
export function landingShake(drop: number): Shake | null {
  if (drop < 1.4) return null;
  const k = clamp((drop - 1.4) / 4, 0, 1);
  return { strong: 0.3 + 0.6 * k, weak: 0.3, ms: 120 + 160 * k };
}

/** The engine: only near top revs, and only just noticeable. */
export function engineShake(throttleAmount: number, speed01: number): Shake | null {
  const k = clamp(throttleAmount, 0, 1) * clamp((speed01 - 0.55) / 0.45, 0, 1);
  return k > 0.1 ? { strong: 0, weak: 0.12 * k, ms: 180 } : null;
}
