// The wind under a rotor near the ground: dust from dry ground, powder from snow, spray from water. Two pools with a
// fixed number of clouds, two draw calls, nothing is made while flying. The rules are plain functions
// (tests/unit/air/rotor-wind.test.ts). Behind the switch `rotorWind`; without it the model draws its plain rings.
import * as THREE from 'three';
import type { Car } from '../../player/car';
import { SURFACE_CLASSES, detailTexture } from '../../world/surfaces';
import { Puffs } from '../../world/weather/puffs';
import { wx } from '../../world/weather/uniforms';
import { Helicopter } from '../helicopter';

export const DUST_MOST = 90;
export const SPRAY_MOST = 100;

export const WIND = {
  /** Metres above the ground up to which it stirs something up. */
  reach: 9,
  /** Clouds per second at full strength on the loosest ground, and over water. */
  dust: 85,
  spray: 90,
  /** Metres from the mast at which the wind meets the ground, and m/s outwards. */
  ring: [2.6, 4.8] as const,
  out: 8,
};

/** 0..1: how strong the wind is at the ground. */
export const strengthOf = (rotor: number, height: number): number => rotor * rotor * Math.max(0, Math.min(1, 1.35 * (1 - height / WIND.reach)));

const LOOSE: Record<string, number> = { gravel: 1, ballast: 0.8, soil: 1, sports: 0.6, forest_floor: 0.7, meadow: 0.5, lawn: 0.4, paved: 0.25, asphalt: 0.25 };

/** What flies up from a ground: dust when it is dry and loose, white powder from snow, spray from water and from puddles. */
export function stirs(ground: { name: string; wet: number; snow: number }): { dust: number; white: number } {
  if (ground.name === 'water') return { dust: 0, white: 1 };
  const loose = LOOSE[ground.name] ?? 0;
  if (loose === 0) return { dust: 0, white: 0 }; // roofs
  const snow = Math.max(0, Math.min(1, ground.snow * 1.5));
  const wet = Math.max(0, Math.min(1, ground.wet * 1.4));
  return { dust: loose * (1 - wet) * (1 - snow), white: Math.max(0.7 * snow, 0.6 * wet * (1 - snow)) };
}

interface Options {
  scene: THREE.Scene;
  world: { surfaceAt(x: number, z: number): number };
  player: { readonly mode: 'foot' | 'car'; readonly car: Car | null };
  weather: { getWeather(): { wet: number; snowCover: number } };
  /** Share of the clouds that is made, by picture quality. */
  share: () => number;
}

export class RotorWind {
  private dust = new Puffs(DUST_MOST, new THREE.Color(0.95, 0.82, 0.63), [2.5, 6]);
  private white = new Puffs(SPRAY_MOST, new THREE.Color(1.15, 1.18, 1.22), [2.5, 6]);
  private due = { dust: 0, white: 0 };
  private made = 0;
  private look = 0;
  private up = { dust: 0, white: 0 };
  private name = 'unknown';

  constructor(private o: Options) {
    wx.wxNoise.value ??= detailTexture(); // the weather sets it, unless it is off
    this.dust.mesh.name = 'rotor dust';
    this.white.mesh.name = 'rotor spray';
    o.scene.add(this.dust.mesh, this.white.mesh);
  }

  /** Once per picture, after the player moved. */
  update(dt: number): void {
    this.dust.update(dt);
    this.white.update(dt);
    const { player } = this.o;
    const c = player.car;
    if (player.mode !== 'car' || !(c instanceof Helicopter)) return;
    const s = strengthOf(c.rotor, c.height);
    if (s < 0.02) return;
    const p = c.position();
    if ((this.look -= dt) <= 0) {
      this.look = 0.1;
      const w = this.o.weather.getWeather();
      this.name = SURFACE_CLASSES[this.o.world.surfaceAt(p.x, p.z)] ?? 'unknown';
      this.up = stirs({ name: this.name, wet: w.wet, snow: w.snowCover });
    }
    const share = this.o.share() * s * dt;
    const floor = p.y - c.rideHeight - c.height;
    const v = c.body.linvel();
    this.due.dust = Math.min(4, this.due.dust + this.up.dust * WIND.dust * share);
    this.due.white = Math.min(4, this.due.white + this.up.white * WIND.spray * share);
    for (; this.due.dust >= 1; this.due.dust--) this.blow(this.dust, p.x, floor, p.z, v, s, 0.3);
    for (; this.due.white >= 1; this.due.white--) this.blow(this.white, p.x, floor, p.z, v, s, 0.15);
  }

  private blow(pool: Puffs, x: number, y: number, z: number, v: { x: number; z: number }, s: number, thick: number): void {
    const a = Math.random() * Math.PI * 2;
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    const r = WIND.ring[0] + Math.random() * (WIND.ring[1] - WIND.ring[0]);
    const out = WIND.out * (0.6 + 0.6 * Math.random()) * (0.4 + 0.6 * s);
    this.made++;
    pool.add({ x: x + dx * r, y: y + 0.12, z: z + dz * r }, [dx * out + v.x * 0.15, 0.5 + Math.random() * 1.3, dz * out + v.z * 0.15], 0.7 + Math.random() * 0.5, 1.3, 3.8 + Math.random() * 2.4, thick * (0.35 + 0.65 * s), true);
  }

  state(): { ground: string; dust: number; white: number; made: number } {
    return { ground: this.name, ...this.up, made: this.made };
  }
}
