// Smoke, marks and dust from the tyres of the vehicle the player drives, in free roam and races (switch `tyreEffects`).
// The spray on wet roads is the weather's own (src/world/weather/index.ts, `traces`). The rules are plain functions
// (tests/unit/tyre-effects.test.ts). At most SMOKE_MOST + DUST_MOST clouds and MARKS_MOST pieces of mark exist.
import * as THREE from 'three';
import { slide, squeals } from '../audio/world/rules';
import type { Car } from '../player/car';
import { SURFACE_CLASSES, detailTexture } from '../world/surfaces';
import { Puffs } from '../world/weather/puffs';
import { wx } from '../world/weather/uniforms';
import { kindOf } from './kinds';
import { Tracks } from './tracks';

export const SMOKE_MOST = 110;
export const DUST_MOST = 50;
/** One piece is 0.14 m or more of one wheel's mark: about half a kilometre of slides stays behind. */
export const MARKS_MOST = 2500;

/** What the tyres stand on: water film and lying snow 0..1. */
export interface Ground {
  name: string;
  wet: number;
  snow: number;
}

/** Clouds of smoke per second at a slide of 0..1: hard, dry ground only. */
export const smokeRate = (s: number, g: Ground): number => (squeals(g.name) && s > 0.12 ? 75 * s * Math.max(0, 1 - g.wet * 1.6) * Math.max(0, 1 - g.snow * 4) : 0);

/** How dark a mark is, 0 = none. */
export const markStrength = (s: number, g: Ground): number => (squeals(g.name) && g.snow < 0.1 ? Math.max(0, Math.min(1, (s - 0.2) / 0.6)) * 0.6 * (1 - 0.75 * Math.min(1, g.wet * 1.5)) : 0);

/** Clouds of dust per second on loose, dry ground: a little from rolling, more from sliding. */
export function dustRate(speed: number, s: number, g: Ground): number {
  const loose = g.name === 'gravel' || g.name === 'ballast' || g.name === 'soil' ? 1 : g.name === 'forest_floor' || g.name === 'lawn' || g.name === 'meadow' ? 0.5 : 0;
  const dry = Math.max(0, 1 - g.wet * 2.5) * Math.max(0, 1 - g.snow * 4);
  return loose * dry * Math.max(0, Math.min(1, (speed - 4) / 14)) * (14 + 30 * s);
}

interface Options {
  scene: THREE.Scene;
  world: { surfaceAt(x: number, z: number): number; roadLiftAt(x: number, z: number): number };
  player: { readonly mode: 'foot' | 'car'; readonly car: Car | null };
  weather: { getWeather(): { wet: number; snowCover: number } };
  /** Share of the clouds that is made, by picture quality. */
  share: () => number;
}

export class TyreEffects {
  /** 0..1, eased: how much the tyres slide now. */
  slide = 0;
  private smoke = new Puffs(SMOKE_MOST, new THREE.Color(1.05, 1.05, 1.08), [1.6, 4.5]);
  private dust = new Puffs(DUST_MOST, 0xa8916f, [1.6, 4.5]);
  private marks = new Tracks(0x0a0a0b, 0.2, MARKS_MOST);
  private due = { smoke: 0, dust: 0 };
  private ground: Ground = { name: 'unknown', wet: 0, snow: 0 };
  private look = 0;
  private car: Car | null = null;

  constructor(private o: Options) {
    wx.wxNoise.value ??= detailTexture(); // the weather sets it, unless it is off
    this.smoke.mesh.name = 'tyre smoke';
    this.dust.mesh.name = 'tyre dust';
    this.marks.mesh.name = 'tyre marks';
    o.scene.add(this.marks.mesh, this.dust.mesh, this.smoke.mesh);
  }

  /** Once per picture, after the player moved. */
  update(dt: number): void {
    this.smoke.update(dt);
    this.dust.update(dt);
    const { player } = this.o;
    const car = player.mode === 'car' ? player.car : null;
    if (car !== this.car) {
      this.lift();
      this.car = car;
      this.slide = 0;
    }
    if (!car) return;
    const { group } = kindOf(car.profile.id);
    if (group === 'boat' || group === 'air' || car.sunk > 0) return this.lift();

    const speed = car.speed();
    const p = car.position();
    if ((this.look -= dt) <= 0) {
      this.look = 0.1;
      const w = this.o.weather.getWeather();
      this.ground = { name: SURFACE_CLASSES[this.o.world.surfaceAt(p.x, p.z)] ?? 'unknown', wet: w.wet, snow: w.snowCover };
    }
    const now = slide(speed, car.rearLock.amount, car.slipAngle(), car.wheelSpin);
    this.slide += (now - this.slide) * (1 - Math.exp(-16 * dt));
    const s = this.slide;
    const share = this.o.share();
    const smoke = smokeRate(s, this.ground);
    const dust = dustRate(speed, s, this.ground);
    this.due.smoke = smoke ? this.due.smoke + smoke * share * dt : 0;
    this.due.dust = dust ? this.due.dust + dust * share * dt : 0;
    const dark = markStrength(s, this.ground);
    if (!dark && this.due.smoke < 1 && this.due.dust < 1) return this.lift();

    const v = car.body.linvel();
    const [r, narrow] = [Math.random, group === 'cycle' || group === 'motorbike'];
    // spinning wheels smoke where the engine turns them, sliding ones at the back
    const spins = car.wheelSpin > 3 && !car.isDriven(2);
    const wheels = spins ? [0, 1] : [2, 3];
    const at = wheels.map((i) => (car.vehicle.wheelIsInContact(i) ? car.vehicle.wheelContactPoint(i) : null));
    wheels.forEach((i, k) => {
      const c = at[k];
      if (narrow && k) return;
      if (c && dark) this.marks.put(i, c.x, c.y + this.o.world.roadLiftAt(c.x, c.z), c.z, dark);
      else this.marks.put(i, 0, 0, 0, 0);
    });
    for (let n = 0; this.due.smoke >= 1; this.due.smoke--, n++) {
      const c = at[(n + (r() < 0.5 ? 1 : 0)) % 2];
      if (c) this.smoke.add({ x: c.x + (r() - 0.5) * 0.3, y: c.y + 0.12, z: c.z + (r() - 0.5) * 0.3 }, [v.x * 0.16 + (r() - 0.5) * 1.2, 0.5 + r() * 0.8, v.z * 0.16 + (r() - 0.5) * 1.2], 0.7 + r() * 0.7, 0.35 + r() * 0.3, 1.5 + r() * 1.1, 0.16 + 0.22 * s, true);
    }
    for (; this.due.dust >= 1; this.due.dust--) {
      const c = at[r() < 0.5 ? 0 : 1];
      if (c) this.dust.add({ x: c.x, y: c.y + 0.1, z: c.z }, [v.x * 0.2 + (r() - 0.5), 0.4 + r() * 0.7, v.z * 0.2 + (r() - 0.5)], 0.7 + r() * 0.6, 0.35, 1.5 + r() * 1.2, 0.14 + 0.14 * s, true);
    }
  }

  private lift(): void {
    for (let i = 0; i < 4; i++) this.marks.put(i, 0, 0, 0, 0);
  }

  state(): { slide: number; marks: number; ground: Ground } {
    return { slide: this.slide, marks: this.marks.count, ground: this.ground };
  }
}
