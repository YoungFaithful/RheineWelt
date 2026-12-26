// The water round the ships: a bow wave that runs off to both sides, and the churned water behind the propeller that stays
// on the way the ship came. All of it is one mesh with one material, made at the start and filled anew for each picture.
import * as THREE from 'three';

/** So many ships have a wake at once, the nearest ones. */
export const WAKES = 8;
/** Points of the track behind a ship, metres between two of them. */
const TRACK = 34;
const APART = 7;
/** Rows of each of the two bow waves, and how far aft they reach. */
const ARM = 14;
const REACH = 85;
const POINTS = (TRACK + 2 * ARM) * 3;

/** Where a ship has been: newest first, with the metres it had sailed by then. */
export interface Track {
  points: { x: number; z: number; way: number }[];
  way: number;
}

export interface Waking {
  x: number;
  z: number;
  heading: number;
  length: number;
  beam: number;
  /** m/s through the water. */
  speed: number;
  track: Track;
}

/** Goes on with the track of a ship whose stern is at x, z and that sailed `metres` in this step. `flow` (metres in this step) carries the foam downstream. */
export function trail(t: Track, x: number, z: number, metres: number, flow: { x: number; z: number }): void {
  for (const p of t.points) {
    p.x += flow.x;
    p.z += flow.z;
  }
  t.way += metres;
  if (t.points.length && t.way - t.points[0]!.way < APART) return;
  t.points.unshift({ x, z, way: t.way });
  if (t.points.length > TRACK - 1) t.points.pop();
}

/** A track as if the ship had always come this way: `behind(m)` = where its stern was m metres ago. */
export function begun(behind: (metres: number) => { x: number; z: number }): Track {
  return { way: 1000, points: Array.from({ length: TRACK - 1 }, (_, i) => ({ ...behind(i * APART), way: 1000 - i * APART })) };
}

/** Bubbles and streaks that go on without a seam; white, the shape is in the alpha. */
function foam(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const p = c.getContext('2d')!;
  let seed = 5;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const blob = (x: number, y: number, r: number, a: number): void => {
    for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) {
      if (x + dx < -r || x + dx > 256 + r || y + dy < -r * 2 || y + dy > 256 + r * 2) continue;
      const g = p.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      p.fillStyle = g;
      p.beginPath();
      p.ellipse(x + dx, y + dy, r, r * 1.7, 0, 0, 7);
      p.fill();
    }
  };
  p.fillStyle = 'rgba(255,255,255,.3)';
  p.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 70; i++) blob(rnd() * 256, rnd() * 256, 10 + rnd() * 26, 0.35);
  for (let i = 0; i < 1500; i++) blob(rnd() * 256, rnd() * 256, 0.8 + rnd() * 2, 0.4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class Wakes {
  readonly mesh: THREE.Mesh;
  private at = new THREE.BufferAttribute(new Float32Array(WAKES * POINTS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private uv = new THREE.BufferAttribute(new Float32Array(WAKES * POINTS * 2), 2).setUsage(THREE.DynamicDrawUsage);
  private shade = new THREE.BufferAttribute(new Float32Array(WAKES * POINTS * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private n = 0;

  /** `level` = height of the water there. */
  constructor(private level: (x: number, z: number) => number) {
    const g = new THREE.BufferGeometry();
    const up = new Float32Array(WAKES * POINTS * 3).map((_, i) => (i % 3 === 1 ? 1 : 0));
    g.setAttribute('position', this.at);
    g.setAttribute('normal', new THREE.BufferAttribute(up, 3));
    g.setAttribute('uv', this.uv);
    g.setAttribute('color', this.shade);
    const faces: number[] = [];
    for (let w = 0; w < WAKES; w++) {
      let first = w * POINTS;
      // all look up: the rows of the second bow wave run the other way across
      for (const [rows, order] of [[TRACK, [-3, 0, -2, -2, 0, 1]], [ARM, [-3, 0, -2, -2, 0, 1]], [ARM, [-3, -2, 0, -2, 1, 0]]] as const) {
        for (let i = 1; i < rows; i++) for (const k of [0, 1]) faces.push(...order.map((o) => first + i * 3 + k + o));
        first += rows * 3;
      }
    }
    g.setIndex(faces);
    const m = new THREE.MeshStandardMaterial({ map: foam(), vertexColors: true, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    m.name = 'wake';
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'wakes';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.userData.shadow = 'none';
  }

  private row(i: number, x: number, z: number, nx: number, nz: number, half: number, lift: readonly [number, number, number], v: number, alpha: number, soft: readonly [number, number, number]): void {
    const y = this.level(x, z) + 0.07;
    for (let k = 0; k < 3; k++) {
      const q = (k - 1) * half;
      this.at.setXYZ(i + k, x + nx * q, y + lift[k]!, z + nz * q);
      this.uv.setXY(i + k, q / 7, v / 12);
      this.shade.setXYZW(i + k, 1, 1, 1, alpha * soft[k]!);
    }
  }

  draw(ships: readonly Waking[]): void {
    this.n = Math.min(WAKES, ships.length);
    for (let w = 0; w < this.n; w++) {
      const o = ships[w]!;
      const strong = Math.min(1.15, Math.max(0, o.speed / 3.8)) ** 1.5;
      let i = w * POINTS;
      const [fx, fz] = [-Math.sin(o.heading), -Math.cos(o.heading)];
      // the churned water: from under the stern back along the track
      const stern = { x: o.x - fx * (o.length / 2 - 2), z: o.z - fz * (o.length / 2 - 2) };
      const list = [{ ...stern, way: o.track.way }, ...o.track.points];
      let before = list[0]!;
      for (let k = 0; k < TRACK; k++) {
        const p = list[Math.min(k, list.length - 1)]!;
        const q = list[Math.min(k + 1, list.length - 1)]!;
        let [dx, dz] = [before.x - q.x, before.z - q.z];
        const l = Math.hypot(dx, dz);
        [dx, dz] = l > 0.01 ? [dx / l, dz / l] : [fx, fz];
        const t = k / (TRACK - 1);
        const over = k >= list.length ? 0 : 1;
        this.row(i, p.x, p.z, -dz, dx, o.beam * (0.24 + 0.55 * t ** 0.7), [0, 0.06 * (1 - t), 0], -p.way, over * strong * 0.72 * (1 - t) ** 1.4, [0, 1, 0]);
        before = p;
        i += 3;
      }
      // the bow wave, highest right at the stem
      for (const side of [1, -1]) {
        for (let k = 0; k < ARM; k++) {
          const t = k / (ARM - 1);
          const a = t ** 1.6 * REACH;
          const out = (o.beam / 2) * Math.min(1, (a + 0.4) / 11) ** 0.55 + 0.3 + a * 0.17;
          const [x, z] = [o.x + fx * (o.length / 2 - 1.4 - a) - fz * side * out, o.z + fz * (o.length / 2 - 1.4 - a) + fx * side * out];
          this.row(i, x, z, -fz * side, fx * side, 0.9 + a * 0.06, [0.5 * (1 - t) ** 3, 0.25 * (1 - t) ** 2, 0], a - o.track.way, strong * 1.15 * (1 - t) ** 1.5, [0.85, 1, 0]);
          i += 3;
        }
      }
    }
    this.mesh.geometry.setDrawRange(0, (this.mesh.geometry.index!.count / WAKES) * this.n);
    for (const a of [this.at, this.uv, this.shade]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * POINTS * a.itemSize);
      a.needsUpdate = this.n > 0;
    }
  }
}
