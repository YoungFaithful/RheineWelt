// The player's wheels in the puddles that the picture shows (switch `puddleSpray`): each wheel asks the weather how deep the
// water is where it stands, and throws it to its side. Drawn with the splashes from src/vendor/ruhrside/water/: one mesh,
// drawn only while there is water in the air, made and drawn once while the game loads.
import * as THREE from 'three';
import type { Events } from '../../core/events';
import type { Car } from '../../player/car';
import { Splashes, pixelSize } from '../../vendor/ruhrside/water/white-water';
import { warmUp } from '../../world/night/dark';
import { kindOf } from '../kinds';
import { THROW, throwOf, type Burst } from './rules';

/** So many throws are in the air at once; the oldest makes room. Enough for both sides at any speed: none is cut off before it has come down. */
export const THROWS_MOST = 24;
/** Rain with the dirt of the road in it: darker and duller than white water. */
const GREY = [0.5, 0.49, 0.455] as const;
const DROPS = { low: 500, high: 1500 };
/** Seconds between two sounds. */
const QUIET = 0.16;

interface Options {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  events: Events;
  player: { readonly mode: 'foot' | 'car'; readonly car: Car | null };
  /** Metres of standing water there. */
  poolAt: (x: number, z: number, y: number, street?: boolean) => number;
  roadLiftAt: (x: number, z: number) => number;
  /** Everybody near who may get it. */
  hit?: (b: Burst) => void;
  low: () => boolean;
}

const size = new THREE.Vector2();

export class PuddleSpray {
  /** Metres of water under each wheel now. */
  readonly depth = [0, 0, 0, 0];
  readonly counts = { throws: 0, wet: 0 };
  private splashes = new Splashes({ most: THROWS_MOST, drops: DROPS.high, mist: 44, name: 'puddle spray' });
  private since = [9, 9, 9, 9];
  private quiet = 0;
  private car: Car | null = null;
  private now = 0;
  /** When each of the last throws is down again. */
  private lands = new Float64Array(THROWS_MOST);

  constructor(private o: Options) {
    const { mesh } = this.splashes;
    (mesh.material as THREE.MeshStandardMaterial).color.setRGB(...GREY);
    const once = warmUp(new THREE.Mesh(mesh.geometry, mesh.material));
    once.name = 'once while loading';
    once.userData.shadow = mesh.userData.shadow;
    o.scene.add(mesh, once);
  }

  /** Once per picture, after the player moved. */
  update(dt: number): void {
    this.now += dt;
    this.drive(dt);
    this.splashes.update(dt, pixelSize(this.o.camera.fov, this.o.renderer.getDrawingBufferSize(size).y));
  }

  private drive(dt: number): void {
    const { player } = this.o;
    const car = player.mode === 'car' ? player.car : null;
    if (car !== this.car) this.since.fill(9);
    this.car = car;
    this.quiet -= dt;
    this.depth.fill(0);
    if (!car || car.sunk > 0) return;
    const { group } = kindOf(car.profile.id);
    if (group === 'boat' || group === 'air') return;
    const v = car.body.linvel();
    const speed = Math.hypot(v.x, v.z);
    if (speed < 0.5) return;
    const [fx, fz] = [v.x / speed, v.z / speed];
    const heading = car.forward();
    const narrow = group === 'cycle' || group === 'motorbike';
    let loud = 0;
    for (let i = 0; i < 4; i++) {
      this.since[i]! += speed * dt;
      if (narrow && i % 2) continue; // two wheels stand for four
      const c = car.vehicle.wheelIsInContact(i) ? car.vehicle.wheelContactPoint(i) : null;
      const n = c && car.vehicle.wheelContactNormal(i);
      if (!c || !n || n.y < 0.996) continue; // it runs off a slope
      const depth = (this.depth[i] = this.o.poolAt(c.x, c.z, c.y));
      if (depth > THROW.least) this.counts.wet++;
      const gap = Math.max(THROW.gap[0], THROW.gap[1] * speed);
      // a rear wheel follows in what the front one has just thrown away: one curtain on each side, not two
      if (this.since[i]! < gap || (i > 1 && this.since[i - 2]! < gap * 1.5)) continue;
      const t = throwOf(depth, speed, (i > 1 ? THROW.rear : 1) * (group === 'cycle' ? 0.35 : 1));
      if (!t) continue;
      this.since[i] = 0;
      loud = Math.max(loud, t.much * Math.min(1, 0.25 + speed / 22));
      // the wheels on the right have an odd number (profiles.ts) and throw to the right
      for (const side of narrow ? [-1, 1] : [car.profile.wheels[i]!.x > 0 ? 1 : -1]) {
        const [ox, oz] = [-heading.z * side, heading.x * side];
        const b: Burst = { ...t, x: c.x + ox * 0.12, y: c.y + this.o.roadLiftAt(c.x, c.z), z: c.z + oz * 0.12, ox, oz, fx, fz, speed };
        this.throwUp(b);
        this.o.hit?.(b);
      }
    }
    if (loud > 0.12 && this.quiet <= 0) {
      this.quiet = QUIET;
      this.o.events.emit('sound.play', { name: 'splash_car', gain: loud });
    }
  }

  private throwUp(b: Burst): void {
    this.lands[this.counts.throws++ % THROWS_MOST] = this.now + b.seconds;
    const drift = 0.3 * b.speed;
    this.splashes.burst(b, { r: 0.24 + 0.2 * b.much, up: b.up, out: b.out, drops: b.much * (this.o.low() ? DROPS.low / DROPS.high : 1), mist: 0.35 + 0.65 * b.much, seconds: b.seconds }, { x: b.ox * b.aside + b.fx * drift, z: b.oz * b.aside + b.fz * drift });
  }

  state(): { depth: number[]; throws: number; wet: number; alive: number; seen: boolean } {
    return { depth: [...this.depth], ...this.counts, alive: this.lands.filter((t) => t > this.now).length, seen: this.splashes.mesh.visible };
  }
}
