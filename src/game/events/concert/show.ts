// What moves in the light: beams, lamps, haze, flames, flares, lighters, and the flags (flags.ts).
import * as THREE from 'three';
import { Glow, SMOKE, SOFT, STAR, type View } from './glow';
import { Flags } from './flags';
import { FLARES, STAGE, random, type Guest } from './plan';
import { PLAYERS } from './band';
import { BACKDROP, JETS, RIGS, SCREENS, WALL } from './stage';

/** A little less than nothing of green and blue: that keeps red pure where many beams meet (as in night/unlit.ts). */
const RED = [1, -0.012, -0.012] as const;
const WARM = [1, 0.74, 0.5] as const;
const PALE = [0.75, 0.85, 1] as const;

const SINGER = PLAYERS[0]!.at;
const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];

export class Show {
  readonly group = new THREE.Group();
  private glow: Glow;
  private view = { up: new THREE.Vector3(), right: new THREE.Vector3(), eye: new THREE.Vector3() };
  private lighters: { x: number; y: number; z: number; by: number }[];
  private flags: Flags;
  /** The lamps behind the band shine (they hang there where no private drawing covers the cloth). */
  wall = false;
  /** More small lights, for pictures (photo.ts). */
  more: ((g: Glow, view: View) => void) | null = null;
  /** Flames at the front edge: beats of sixteen in which they burn. */
  private burns = (beat: number): number => Math.max(0, 1 - Math.abs(((beat % 16) + 16) % 16 - 1.2) / 1.2);

  constructor(material: THREE.Material, glow: THREE.Material, people: readonly Guest[], bearers: readonly Guest[], seed: number) {
    this.glow = new Glow(1800, glow);
    const next = random(seed + 9);
    const pick = (from: readonly Guest[], n: number): Guest[] => (from.length ? Array.from({ length: n }, () => from[Math.floor(next() * from.length)]!) : []);
    this.lighters = pick(people.filter((g) => g.where !== 'floor'), 210).map((g) => ({ x: g.x, y: g.y + 1.45, z: g.z - 0.35, by: next() }));
    this.flags = new Flags(material, bearers, seed);
    this.group.add(this.flags.mesh, this.glow.mesh);
  }

  /** `eye` and `turn`: the camera in the hall's frame. `live`: the band plays; else only lighters and haze are there. */
  update(time: number, beat: number, eye: THREE.Vector3, turn: THREE.Quaternion, live = true): void {
    this.view.up.set(0, 1, 0).applyQuaternion(turn);
    this.view.right.set(1, 0, 0).applyQuaternion(turn);
    this.view.eye.copy(eye);
    this.flags.update(time, eye);
    const g = this.glow;
    g.begin();
    if (live) this.beams(beat, eye);
    this.haze(time);
    if (live) this.fire(time, beat);
    if (live && this.wall) this.lamps(beat);
    for (const l of this.lighters) {
      const k = 0.8 + 0.5 * Math.sin(time * 9 + l.by * 40);
      g.spot(l.x, l.y, l.z, 0.055, 0.09, SOFT, 3 * k, 1.5 * k, 0.45 * k, this.view);
      g.spot(l.x, l.y, l.z, 0.32, 0.32, SOFT, 0.2 * k, 0.09 * k, 0.03 * k, this.view);
    }
    this.more?.(g, this.view);
    g.end();
  }

  private beams(beat: number, eye: THREE.Vector3): void {
    const g = this.glow;
    RIGS.forEach((rig, k) => {
      for (let i = 0; i < rig.lamps; i++) {
        const u = (i / (rig.lamps - 1)) * 2 - 1;
        const swing = Math.sin((beat / 16 + k * 0.27 + Math.abs(u) * 0.2) * 2 * Math.PI);
        const x = u * rig.half;
        a.set(x, rig.y - 0.45, rig.z);
        // front row over the crowd, middle row crossed on the stage, back row up and out over the heads
        if (k === 0) b.set(x * (1.75 + 0.3 * swing), 1.5 + 6 * Math.abs(u), 8 + 22 * (0.5 + 0.5 * swing) - 16 * Math.abs(u));
        else if (k === 1) b.set(-x * 0.85 + 4 * swing, STAGE.height, -43 + 3 * Math.cos(i * 2));
        else b.set(x * (2 + 0.5 * swing), 22 + 9 * swing + 5 * Math.cos(u * 3), 14);
        const c = k === 1 ? WARM : (i + k) % 4 === 1 ? PALE : RED;
        const s = (k === 1 ? 0.07 : 0.16) * (c === RED ? 1.8 : 0.95);
        g.beam(a, b, 0.12, k === 1 ? 1.5 : 2.3, c[0] * s, c[1] * s, c[2] * s, eye);
        // the lamp itself, brighter when it looks this way
        const at = Math.max(0, b.clone().sub(a).normalize().dot(eye.clone().sub(a).normalize()));
        const l = 0.6 + 2.6 * at ** 8;
        g.spot(a.x, a.y, a.z + 0.3, 0.55 + l * 0.42, 0.55 + l * 0.42, STAR, c[0] * l, (c[1] * 0.8 + 0.2) * l, (c[2] * 0.8 + 0.12) * l, this.view);
      }
    });
    // from behind the band upwards, a fan
    for (let i = 0; i < 12; i++) {
      const u = (i / 11) * 2 - 1;
      const swing = Math.sin((beat / 8 + i * 0.08) * 2 * Math.PI) * 4;
      g.beam(a.set(u * 22, STAGE.height + 0.3, -55), b.set(u * 44 + swing, 37, -28), 0.16, 1.9, 0.3, -0.004, -0.004, eye);
    }
    // two follow spots from the far end of the roof on the singer
    for (const side of [-1, 1]) g.beam(a.set(side * 22, 36, 46), b.set(SINGER[0], SINGER[1] + 1.2, SINGER[2]), 0.25, 1.5, PALE[0] * 0.13, PALE[1] * 0.13, PALE[2] * 0.13, eye);
    g.spot(SINGER[0], SINGER[1] + 1, SINGER[2] + 0.6, 2.4, 2, SOFT, 0.05, 0.055, 0.065, this.view);
    // rows of white lamps that flash into the crowd on the first beat
    const flash = Math.max(0, 1 - ((((beat - 1) % 8) + 8) % 8) * 1.1);
    for (let i = 0; i < 8; i++) {
      const s = 0.5 + 2.4 * flash;
      g.spot((i - 3.5) * 5.6, 18.9, -39, 1.1 + flash, 1.1 + flash, STAR, s, s * 0.78, s * 0.52, this.view);
    }
  }

  /** They blind from behind: waves run from the middle outwards, one in four beats, with a jolt on each. */
  private lamps(beat: number): void {
    const jolt = Math.max(0, 1 - (((beat % 1) + 1) % 1) * 2.5);
    for (const l of WALL) {
      const far = Math.hypot(l.x, (l.y - 9.5) * 1.5);
      const wave = 0.5 + 0.5 * Math.cos((beat / 4 - far / 22) * 2 * Math.PI);
      const k = (0.12 + 0.88 * l.bright) * (0.55 + 0.6 * wave ** 2 + 0.35 * jolt);
      this.glow.spot(l.x, l.y, BACKDROP.z + 0.5, 0.9 + 1.3 * k, 0.9 + 1.3 * k, STAR, 1.9 * k, 1.35 * k, 0.8 * k, this.view);
      this.glow.spot(l.x, l.y, BACKDROP.z + 0.6, 2.6, 2.6, SOFT, 0.17 * k, 0.045 * k, 0.012 * k, this.view);
    }
  }

  private haze(time: number): void {
    const g = this.glow;
    for (let i = 0; i < 16; i++) {
      const u = (i * 0.618) % 1;
      const drift = Math.sin(time * 0.05 + i * 2.1) * 3;
      const k = 0.003 + 0.0042 * ((i * 0.37) % 1);
      g.spot((u * 2 - 1) * 34 + drift, 6 + ((i * 0.29) % 1) * 15, -36 + ((i * 0.43) % 1) * 26, 17, 9, SMOKE, k * 1.5, k * -0.05, k * -0.05, this.view);
    }
    g.spot(0, 8, -46, 26, 12, SOFT, 0.03, 0.004, 0.002, this.view);
    // the wide veil under the roof
    for (let i = 0; i < 10; i++) g.spot(((i * 0.618) % 1) * 110 - 55, 25 + ((i * 0.41) % 1) * 8, -30 + ((i * 0.73) % 1) * 90, 26, 9, SMOKE, 0.0016, 0.0002, 0.0005, this.view);
    // light of the screens and the cloth in the air
    for (const s of SCREENS) g.spot(s.x, s.y, s.z + 1.5, s.half * 1.7, s.high * 1.8, SOFT, 0.022, 0.001, 0, this.view);
    g.spot(0, BACKDROP.y, BACKDROP.z + 2, 20, 9, SOFT, 0.02, 0, 0, this.view);
  }

  private fire(time: number, beat: number): void {
    const g = this.glow;
    // hand flares: a white-pink point, its light, and red smoke that goes up and drifts
    FLARES.forEach(([x, z], i) => {
      const k = 0.85 + 0.15 * Math.sin(time * 31 + i * 5) + 0.1 * Math.sin(time * 47 + i);
      const y = 1.95 + 0.06 * Math.sin(time * 2.1 + i); // between two raised fists, no arm goes up for it
      g.spot(x, y, z, 1.5, 1.5, STAR, 5 * k, 1.5 * k, 1.1 * k, this.view);
      g.spot(x, y + 0.2, z, 3.6, 3, SOFT, 0.75 * k, 0.01 * k, 0, this.view);
      for (let j = 0; j < 9; j++) {
        const age = ((time * 0.16 + j / 9 + i * 0.13) % 1 + 1) % 1;
        const r = 0.6 + 4.2 * age;
        const s = 0.6 * (1 - age) ** 1.6 * Math.min(1, age * 9);
        g.spot(x + age * 4 * Math.sin(i * 1.7) + Math.sin(j * 9 + i) * age * 1.4, y + 0.4 + age * 10, z + age * 3 * Math.cos(i * 2.3), r, r, SMOKE, s, s * 0.02, s * 0.01, this.view);
      }
    });
    const burn = this.burns(beat);
    if (burn <= 0) return;
    for (const x of JETS)
      for (let j = 0; j < 12; j++) {
        const t = j / 11;
        const high = STAGE.height + t * 7.5 * burn;
        const w = 0.32 + 1.05 * t * (1.15 - t * 0.6);
        const s = (1 - t * 0.72) * burn;
        g.spot(x + Math.sin(time * 17 + j * 1.9 + x) * 0.24 * t, high, STAGE.front - 0.7, w, 0.95, j % 2 ? SMOKE : SOFT, 2.7 * s, 1.15 * s * (1 - 0.45 * t), 0.3 * s * (1 - t), this.view);
      }
    for (const x of JETS) g.beam(a.set(x, STAGE.height, STAGE.front - 0.7), b.set(x, STAGE.height + 9, STAGE.front - 0.7), 0.6, 1.2, 0.9 * burn, 0.3 * burn, 0.06 * burn, new THREE.Vector3(0, 10, 60));
  }
}
