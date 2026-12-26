// What the town does when the Rhine rises (switch `riverLevel`): roads that go under are closed, barriers stand before
// them, whoever walks where the water comes is gone, the quay is cleared, and wood drifts on the river.
import * as THREE from 'three';
import type { BoxCollision } from '../../core/types';
import type { RiverLevel } from './index';
import { AHEAD, type Barrier, type FloodRoads } from './roads';
import { MOST_BARRIERS, MOST_LOGS, makeThings, type Things } from './things';

/** Roads are closed and opened in steps of so many metres of the river: every change looks at all the roads. */
const CLOSES_BY = 0.5;
/** Metres within which barriers stand, and seconds between two looks for them. */
const NEAR = 380;
const LOOK = 0.5;
/** Metres above normal from which wood drifts, and all of it is there. */
const WOOD_FROM = 1.5;
const WOOD_ALL = 4;
/** Wood is kept within this of the player. */
const REACH = 170;
/** The lower quay of the old town is cleared at this rise: it goes under some 40 cm later. */
const QUAY = 3.8;

export interface HighWaterContext {
  scene: THREE.Scene;
  level: RiverLevel;
  roads: FloodRoads;
  standAt(x: number, z: number): number | null;
  waters(): { at(x: number, z: number): boolean; current(x: number, z: number): { x: number; z: number } };
  closures: { close(id: string, streets: { where: (x: number, z: number) => boolean }): void; open(id: string): void };
  solid(id: string, boxes: readonly BoxCollision[]): void;
  /** People who stand or walk there go. */
  clear(test: (x: number, z: number) => boolean): void;
  /** `false`: everything off the lower quay. */
  quay?(open: boolean): void;
}

interface Log {
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  spin: number;
  long: number;
  thick: number;
  here: boolean;
}

export class HighWater {
  private things: Things;
  private closed = 0;
  private standing: Barrier[] = [];
  private wait = 0;
  private quayOpen = true;
  private turn = 0;
  private logs: Log[] = Array.from({ length: MOST_LOGS }, (_, i) => ({ x: 0, z: 0, vx: 0, vz: 0, heading: i * 2.4, spin: 0, long: 1.2 + ((i * 0.618) % 1) * 4.5, thick: 0.6 + ((i * 0.377) % 1) * 1.1, here: false }));
  private o = new THREE.Object3D();

  constructor(private c: HighWaterContext) {
    this.things = makeThings(c.scene);
    c.level.onChange.push(() => this.changed());
  }

  private changed(): void {
    const { level, closures, roads } = this.c;
    const step = level.rise > 0 ? Math.ceil(level.rise / CLOSES_BY - 1e-6) * CLOSES_BY : 0;
    if (step !== this.closed) {
      this.closed = step;
      if (step) closures.close('high water', { where: (x, z) => roads.shut(x, z, step) });
      else closures.open('high water');
    }
    if (level.rise > 0) this.c.clear((x, z) => (level.water(x, z) ?? 0) > 0);
    const open = level.rise < QUAY;
    if (open !== this.quayOpen) {
      this.quayOpen = open;
      this.c.quay?.(open);
    }
    this.wait = 0;
  }

  /** Once per picture; `dt` = 0 while time stands. */
  update(dt: number, eye: { x: number; z: number }): void {
    this.wait -= Math.max(dt, 1 / 120);
    if (this.wait <= 0) {
      this.wait = LOOK;
      this.fence(eye);
    }
    this.drift(dt, eye);
  }

  private fence(eye: { x: number; z: number }): void {
    const { level, roads, standAt } = this.c;
    const near = level.rise <= 0 ? [] : roads.barriers
      .filter((b) => b.rise <= level.rise + AHEAD && Math.abs(b.x - eye.x) < NEAR && Math.abs(b.z - eye.z) < NEAR && standAt(b.x, b.z) !== null)
      .sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z))
      .slice(0, MOST_BARRIERS);
    if (near.length === this.standing.length && near.every((b) => this.standing.includes(b))) return;
    this.standing = near;
    const { fences, signs } = this.things;
    const solids: BoxCollision[] = [];
    near.forEach((b, i) => {
      const y = standAt(b.x, b.z)!;
      this.o.position.set(b.x, y, b.z);
      this.o.rotation.set(0, b.turn, 0);
      this.o.scale.set(b.width, 1, 1);
      this.o.updateMatrix();
      fences.setMatrixAt(i, this.o.matrix);
      this.o.scale.set(1, 1, 1);
      this.o.updateMatrix();
      signs.setMatrixAt(i, this.o.matrix);
      solids.push({ x: b.x, z: b.z, y0: y - 0.3, y1: y + 1.15, hx: b.width / 2, hz: 0.12, rotation: b.turn });
    });
    for (const m of [fences, signs]) {
      m.count = near.length;
      m.visible = near.length > 0;
      m.instanceMatrix.needsUpdate = true;
    }
    this.c.solid('high water', solids);
  }

  private drift(dt: number, eye: { x: number; z: number }): void {
    const { logs } = this.things;
    const want = Math.round(MOST_LOGS * Math.max(0, Math.min(1, (this.c.level.rise - WOOD_FROM) / (WOOD_ALL - WOOD_FROM))));
    if (!want) {
      logs.visible = false;
      for (const l of this.logs) l.here = false;
      return;
    }
    const waters = this.c.waters();
    // three of them per picture ask the river where it goes
    for (let k = 0; k < 3; k++) {
      const l = this.logs[this.turn++ % want]!;
      if (!l.here || Math.hypot(l.x - eye.x, l.z - eye.z) > REACH || !waters.at(l.x, l.z)) {
        const a = Math.random() * 2 * Math.PI;
        const r = (l.here ? 0.75 + 0.25 * Math.random() : Math.sqrt(Math.random())) * REACH * 0.98;
        [l.x, l.z] = [eye.x + Math.cos(a) * r, eye.z + Math.sin(a) * r];
        l.here = waters.at(l.x, l.z);
        if (!l.here) continue;
        l.spin = (Math.random() - 0.5) * 0.12;
      }
      const v = waters.current(l.x, l.z);
      [l.vx, l.vz] = [v.x, v.z];
    }
    let n = 0;
    for (let i = 0; i < want; i++) {
      const l = this.logs[i]!;
      if (!l.here) continue;
      l.x += l.vx * dt;
      l.z += l.vz * dt;
      l.heading += l.spin * dt;
      const y = this.c.standAt(l.x, l.z);
      if (y === null) continue;
      this.o.position.set(l.x, y - 0.03, l.z);
      this.o.rotation.set(0, l.heading, 0);
      this.o.scale.set(l.long, l.thick, l.thick);
      this.o.updateMatrix();
      logs.setMatrixAt(n++, this.o.matrix);
    }
    logs.count = n;
    logs.visible = n > 0;
    logs.instanceMatrix.needsUpdate = true;
  }

  /** For the debug hook. */
  state(): { closedFor: number; barriers: number; logs: number; quay: boolean } {
    return { closedFor: this.closed, barriers: this.standing.length, logs: this.things.logs.visible ? this.things.logs.count : 0, quay: this.quayOpen };
  }
}
