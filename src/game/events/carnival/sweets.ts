// Sweets that really fly: thrown from the wagons, caught by the player out of the air or picked up from the ground.
import * as THREE from 'three';
import type { Lettering } from '../shared/paint';
import { Workshop } from '../shared/paint';

const COLOURS = [0xe01f26, 0xf6c915, 0x2a8fe0, 0x35a84a, 0xf07cb0, 0xf08a1c];
/** Things in the air and on the ground at one time. */
const ROOM = 320;
/** Seconds on the ground until somebody else has it. */
const LIES = 14;
/** Metres: the reach of his arms, and of a hand to the ground. */
const REACH = 1.25;
const STOOP = 0.85;
const HIGH = 2.5;

interface Sweet {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  floor: number;
  /** Seconds left on the ground; Infinity in the air. */
  left: number;
  turn: number;
}

export class Sweets {
  readonly mesh: THREE.InstancedMesh;
  private list: Sweet[] = [];
  private free: number[] = [];
  private at = new THREE.Matrix4();
  private spin = new THREE.Quaternion();
  private tilt = new THREE.Euler();
  private spot = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);

  constructor(letters: Lettering, material: THREE.Material) {
    const w = new Workshop(letters);
    // a little larger than life, so that one sees them fly
    w.add(new THREE.SphereGeometry(0.045, 7, 5), '#ffffff', [0, 0, 0], [0, 0, 0], [1.5, 1, 1]);
    for (const k of [-1, 1]) w.add(new THREE.ConeGeometry(0.045, 0.06, 5), '#ffffff', [k * 0.09, 0, 0], [0, 0, (k * Math.PI) / 2]);
    this.mesh = new THREE.InstancedMesh(w.mesh(material, 'sweet').geometry, material, ROOM);
    this.mesh.name = 'sweets';
    this.mesh.userData.shadow = 'none';
    this.mesh.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < ROOM; i++) this.mesh.setColorAt(i, c.setHex(COLOURS[i % COLOURS.length]!));
    this.clear();
  }

  clear(): void {
    this.list = [];
    this.free = Array.from({ length: ROOM }, (_, i) => i);
    this.at.makeScale(0, 0, 0);
    for (let i = 0; i < ROOM; i++) this.mesh.setMatrixAt(i, this.at);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.count = 0;
  }

  /** From the hand at x, y, z; `floor` = the ground where it will come down. False = all of them are under way. */
  toss(x: number, y: number, z: number, vx: number, vy: number, vz: number, floor: number): boolean {
    const i = this.free.pop();
    if (i === undefined) return false;
    this.list[i] = { x, y, z, vx, vy, vz, floor: floor + 0.05, left: Infinity, turn: i * 1.7 };
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    return true;
  }

  /** `who` = feet of whoever may catch some, or null. Returns what he got: out of the air, and from the ground. */
  update(dt: number, who: { x: number; y: number; z: number } | null): { air: number; ground: number } {
    const got = { air: 0, ground: 0 };
    this.list.forEach((s, i) => {
      const flies = s.left === Infinity;
      if (flies) {
        s.vy -= 9.8 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.turn += dt * 9;
        if (s.y <= s.floor && s.vy < 0) (s.y = s.floor), (s.left = LIES);
      } else s.left -= dt;
      const far = who ? Math.hypot(s.x - who.x, s.z - who.z) : Infinity;
      // not on its way up: he does not take it out of the thrower's hand
      const caught = flies ? s.vy < 0 && far < REACH && s.y > who!.y + 0.3 && s.y < who!.y + HIGH : far < STOOP && Math.abs(s.y - who!.y) < 0.6;
      if (caught) got[flies ? 'air' : 'ground']++;
      if (caught || s.left <= 0) {
        delete this.list[i];
        this.free.push(i);
        this.at.makeScale(0, 0, 0);
      } else this.at.compose(this.spot.set(s.x, s.y, s.z), this.spin.setFromEuler(this.tilt.set(s.turn, s.turn * 1.3, s.turn * 0.6)), this.one);
      this.mesh.setMatrixAt(i, this.at);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    return got;
  }

  get flying(): number {
    return this.list.reduce((n, s) => n + (s.left === Infinity ? 1 : 0), 0);
  }
}
