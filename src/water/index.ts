// The player and the water: one small part the Player asks at every step and for every picture. Holds the swimmer,
// the cars that went in, and the boats at their moorings. Switches `swimming` and `motorBoats` (`current`: stream.ts).
import type * as THREE from 'three';
import { isOn } from '../core/switches';
import type { Events } from '../core/events';
import type { Car } from '../player/car';
import type { WalkInput, Walker } from '../player/walker';
import type { Water } from '../vehicles/water';
import { Afloat } from './afloat';
import { Moorings, type Harbour } from './moorings';
import { SwimPose } from './swim-pose';
import { SWIM, Swimmer, shoreNear, type SwimmerWorld } from './swimmer';

/** Eyes of a swimmer this much lower than of somebody standing, metres. */
const EYES = 1.0;
const TOO_HARD = 'Die Arme werden schwer. Ab ans Ufer, sonst entscheidet die Strömung.';

export interface WaterWorld {
  water(): Water;
  groundAt: SwimmerWorld['groundAt'];
  bounds: SwimmerWorld['bounds'];
  /** Is there something to stand on, by the ground's class? The water itself is not. */
  firmAt?: (x: number, z: number) => boolean;
  events: Events;
  harbour: Harbour;
}

export class InTheWater {
  readonly swimmer: Swimmer | null = null;
  readonly cars: Afloat | null = null;
  private moorings: Moorings | null = null;
  private pose = new SwimPose();
  private low = 0;
  private strokes = 0;
  private waded = 0;
  private helped = false;

  constructor(private w: WaterWorld) {
    if (isOn('swimming')) {
      const land: SwimmerWorld = { water: w.water, groundAt: w.groundAt, bounds: w.bounds, firm: this.firm };
      this.swimmer = new Swimmer(land);
      this.cars = new Afloat({ ...land, dry: (x, z) => shoreNear(land, { x, z }, () => true) });
    }
    this.again();
  }

  /** A game begins: every mooring has its boat. */
  again(): void {
    this.swimmer?.reset();
    this.pose.rest();
    this.low = 0;
    this.moorings = isOn('motorBoats') ? new Moorings(this.w.harbour, this.w.water) : null;
  }

  /** A jetty is firm. In mid-river there is none: there the ground's class is a bridge's shadow on the map. */
  private firm = (x: number, z: number): boolean => {
    if (!this.w.firmAt?.(x, z)) return false;
    const water = this.w.water();
    return water.typeAt(x, z) !== 'river' || (water.bank(x, z, 12)?.distance ?? 12) < 12;
  };

  /** He is in water too deep to stand in. */
  get swims(): boolean {
    return this.swimmer?.swimming ?? false;
  }

  get climbs(): boolean {
    return this.swimmer?.climbing ?? false;
  }

  /** Up to the knees in it or deeper: no place to come back to. */
  get wet(): boolean {
    return (this.swimmer?.depth ?? 0) > 0.3;
  }

  /** On foot, instead of `walker.fixedUpdate`. */
  walk(walker: Walker, input: WalkInput, dt: number): void {
    const s = this.swimmer;
    if (!s) return walker.fixedUpdate(input, dt);
    s.step(walker, input, dt);
    const { events } = this.w;
    for (const n of s.news()) {
      if (n === 'splash') events.emit('sound.play', { name: 'splash_car', gain: 0.9 });
      else if (n === 'tired') events.emit('toast', { text: TOO_HARD, seconds: 5 });
      else if (n === 'wall') events.emit('toast', { text: '{jump}: an den Sprossen die Mauer hoch', seconds: 5 });
      else {
        events.emit('screen.dip', {});
        events.emit('player.washed_ashore', { what: 'swimmer', x: walker.curr.x, z: walker.curr.z });
      }
    }
    if (s.swimming) {
      if (!this.helped) {
        this.helped = true;
        events.emit('toast', { text: '{move} schwimmen · {sprint} kraulen, das kostet Kraft · {jump} an einer Mauer: hinausklettern', seconds: 6 });
      }
      if (Math.floor(s.stroke * 2) !== this.strokes) {
        this.strokes = Math.floor(s.stroke * 2);
        if (s.effort > 0.5) events.emit('sound.play', { name: 'step_puddle', gain: 0.25 * s.effort });
      }
    } else if (s.state === 'wade' && walker.grounded) {
      this.waded += walker.coveredSpeed(dt) * dt;
      if (this.waded > 0.8) {
        this.waded = 0;
        events.emit('sound.play', { name: 'step_puddle', gain: 0.5 });
      }
    }
  }

  /** Around a vehicle's own step. */
  before(car: Car): void {
    this.cars?.before(car);
  }

  after(car: Car, dt: number, driven = false): void {
    if (!this.cars?.after(car, dt)) return;
    const p = car.position();
    if (driven) this.w.events.emit('screen.dip', {});
    this.w.events.emit('player.washed_ashore', { what: 'car', x: p.x, z: p.z });
  }

  /** Too deep for wheels: no gas, no steering. */
  drowned(car: Car): boolean {
    return this.cars?.swims(car) ?? false;
  }

  boats(me: { x: number; z: number }, dt: number): void {
    this.moorings?.update(me, dt);
  }

  /** Can he be let into the water there, out of a boat? */
  floats(x: number, z: number): boolean {
    return !!this.swimmer && !this.firm(x, z) && Swimmer.floats(this.w, x, z);
  }

  /** The nearest dry ground. */
  shore(from: { x: number; z: number }, walker: Walker): { x: number; z: number } | null {
    return shoreNear(this.w, from, (x, z) => walker.fits(x, z));
  }

  /** For the picture: how many metres the eyes are lower, and the figure's own pose (null: it stands). */
  draw(x: number, y: number, z: number, heading: number, dt: number, snap: boolean): { figure: number; eyes: number; lay: ((person: THREE.Object3D) => void) | null; frame: THREE.Object3D } {
    const s = this.swimmer;
    const swims = !!s?.swimming && !s.climbing;
    const want = s ? (swims ? SWIM.from : Math.min(SWIM.from, s.depth)) : 0;
    this.low += (want - this.low) * (snap ? 1 : Math.min(1, dt * 7));
    if (swims) this.pose.set(x, y, z, heading, s.stroke, s.effort, s.under, dt);
    else this.pose.rest();
    return { figure: this.low, eyes: this.low * (EYES / SWIM.from) + Math.min(0.3, s?.under ?? 0), lay: swims ? this.pose.lay : null, frame: this.pose.object };
  }
}
