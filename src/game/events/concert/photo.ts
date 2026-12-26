// What a photograph of the concert shows and the game does without: every guest a real figure in many looks, stewards,
// photographers and camera people, crew, cases, cables, rugs, towels, cups and confetti. Only for pictures: loaded by
// `Concert.dress()` and by nothing in play, because it costs some twenty million triangles.
import * as THREE from 'three';
import type { FigureLibrary } from '../../../people/library';
import { bake, type Baked } from './bake';
import { posed, shaded, type Crowd, type Hands } from './crowd';
import type { Glow, View } from './glow';
import { SOFT, STAR } from './glow';
import { lightAt, type Rgb } from './light';
import { STAGE, random } from './plan';
import { Solid } from './solid';
import { RIGS, SCREENS, stageLight } from './stage';

type P = [number, number, number];
const H = STAGE.height;

/** Hands of the guests and how many of a hundred hold them so. Both arms do the same and stay bent (limbs.ts, `stretched`). */
export const POSES: readonly { hands: Hands; share: number }[] = [
  { hands: [[-0.25, 0.86, -0.08], [0.25, 0.86, -0.08]], share: 30 },
  { hands: [[-0.08, 1.12, -0.28], [0.1, 1.16, -0.28]], share: 18 },
  { hands: [[-0.04, 1.32, -0.32], [0.04, 1.34, -0.32]], share: 17 },
  { hands: [[-0.26, 1.5, -0.24], [0.26, 1.52, -0.24]], share: 13 },
  { hands: [[-0.32, 1.76, -0.18], [0.32, 1.78, -0.18]], share: 13 },
  { hands: [[-0.06, 1.86, -0.2], [0.06, 1.86, -0.2]], share: 9 },
];
export const LOOKS = [
  'man_denim', 'man_jacket', 'man_red', 'man_sweater', 'man_vest', 'man_argyle', 'woman_leather', 'woman_sport', 'woman_pink',
  'woman_cardigan', 'woman_skirt', 'teen_mo_summer', 'teen_schulle_summer', 'teen_fips_summer', 'teen_kira_summer', 'teen_juno_summer', 'teen_mo', 'teen_fips', 'teen_juno',
] as const;
/** Two hands at a camera before the face. */
export const CAMERA: Hands = [[-0.08, 1.5, -0.24], [0.08, 1.5, -0.24]];
const BUSY: Hands = [[-0.16, 1.1, -0.34], [0.16, 1.1, -0.34]];
const CALM: Hands = [[-0.24, 0.86, -0.06], [0.24, 0.86, -0.06]];

const geometryOf = (b: Baked, dye?: (x: number, y: number) => Rgb | null): THREE.BufferGeometry => {
  if (dye) for (let i = 0; i < b.position.length / 3; i++) dye(b.position[i * 3]!, b.position[i * 3 + 1]!)?.forEach((c, k) => (b.colour[i * 3 + k] = c));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b.position, 3));
  g.setAttribute('color', new THREE.BufferAttribute(shaded(b), 3));
  g.setIndex(new THREE.BufferAttribute(b.index, 1));
  return g;
};

/** A steward's vest: orange with two bright bands. */
const vest = (x: number, y: number): Rgb | null => (Math.abs(x) > 0.23 || y < 0.98 || y > 1.46 ? null : (y > 1.08 && y < 1.14) || (y > 1.24 && y < 1.3) ? [0.8, 0.8, 0.75] : [0.85, 0.24, 0.02]);

export class Dressing {
  readonly group = new THREE.Group();
  private uplights: P[] = [];
  private flashes: P[] = [];

  static async make(library: FigureLibrary, crowd: Crowd, flat: THREE.Material, guests: THREE.Material, seed: number): Promise<Dressing> {
    const d = new Dressing();
    d.group.name = 'concert photo dressing';
    await d.people(library, crowd, guests, seed);
    await d.staff(library, guests);
    const things = new THREE.Mesh(d.things(seed), flat);
    things.frustumCulled = false;
    things.userData.shadow = 'none';
    d.group.add(things);
    return d;
  }

  private add(g: THREE.BufferGeometry, material: THREE.Material, at: readonly { m: THREE.Matrix4; c: Rgb }[]): void {
    if (!at.length) return;
    const mesh = new THREE.InstancedMesh(g, material, at.length);
    at.forEach(({ m, c }, i) => (mesh.setMatrixAt(i, m), mesh.setColorAt(i, new THREE.Color(...c))));
    mesh.frustumCulled = false;
    mesh.userData.shadow = 'none';
    this.group.add(mesh);
  }

  /** The same guests on the same places; those on the upper stands stay as they are drawn in play. */
  private async people(library: FigureLibrary, crowd: Crowd, material: THREE.Material, seed: number): Promise<void> {
    const next = random(seed + 21);
    const lists = LOOKS.flatMap((look, l) => POSES.map((p, k) => ({ look, p, l, k, at: [] as { m: THREE.Matrix4; c: Rgb }[] })));
    const total = POSES.reduce((s, p) => s + p.share, 0);
    const lift: { m: THREE.Matrix4; c: Rgb }[] = [];
    crowd.guests.forEach((g, i) => {
      if (g.where !== 'floor') return;
      let r = next() * total;
      const k = POSES.findIndex((p) => (r -= p.share) < 0);
      const l = Math.floor(next() * LOOKS.length);
      const m = new THREE.Matrix4().fromArray(crowd.matrices, i * 16);
      // nobody is off the ground at the same moment as his neighbour
      if (k > 2 && next() < 0.5) m.elements[13]! += next() * 0.22;
      const tone = 0.75 + next() * 0.6;
      const c = [0, 1, 2].map((q) => crowd.colours[i * 3 + q]! * tone) as Rgb;
      lists[l * POSES.length + k]!.at.push({ m, c });
      if (g.z > -33 && g.z < 28 && next() < 0.0016) {
        const up = m.clone();
        up.elements[13] = 0.93;
        lift.push({ m: up, c });
      }
      if (next() < 0.0022) this.flashes.push([g.x, 1.62, g.z - 0.25]);
    });
    for (const { look, p, l, k, at } of lists) {
      if (!at.length) continue;
      const b = await bake(library, look, 'far', 'idle', 0.7 * l + 1.3 * k, (root) => posed(root, p.hands));
      if (b) this.add(geometryOf(b), material, at);
    }
    // a few sit on somebody's shoulders
    const b = await bake(library, 'teen_kira_summer', 'far', 'sit', 2, (root) => posed(root, [[-0.3, 1.36, -0.2], [0.3, 1.38, -0.2]]));
    if (b) this.add(geometryOf(b), material, lift);
  }

  private async staff(library: FigureLibrary, material: THREE.Material): Promise<void> {
    const put = async (look: string, hands: Hands, at: readonly [number, number, number, number][], dye?: (x: number, y: number) => Rgb | null): Promise<void> => {
      const b = await bake(library, look, 'far', 'idle', 3, (root) => posed(root, hands));
      if (!b) return;
      this.add(geometryOf(b, dye), material, at.map(([x, y, z, turn]) => {
        const l = y ? ([1.1, 0.72, 0.5] as Rgb) : lightAt(x, 1.5, z);
        return { m: new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z), c: l.map((c) => c * 1.3 + 0.05) as Rgb };
      }));
    };
    // stewards look at the crowd: before the stage and along the walk
    const row = [-33, -28.5, -24, -19.6, -15, -11, 12.4, 16.8, 21, 25.4, 30, 34].map((x, i): [number, number, number, number] => [x, 0, STAGE.front + 1.1 + (i % 2) * 0.2, Math.PI + (i % 3 - 1) * 0.3]);
    const lane = [-1, 1].flatMap((s) => [-34, -28, -22, -17].map((z): [number, number, number, number] => [s * 2.9, 0, z, (-s * Math.PI) / 2]));
    await put('man_sweater', CALM, [...row.filter((_, i) => i % 2), ...lane.filter((_, i) => i % 2)], vest);
    await put('woman_cardigan', BUSY, [...row.filter((_, i) => !(i % 2)), ...lane.filter((_, i) => !(i % 2))], vest);
    // the press in the pit looks up at the singer or the stage
    await put('man_vest', CAMERA, [[-8.6, 0, -38.6, 0.2], [-6.1, 0, -38.8, -0.2], [5.4, 0, -38.7, 0.1], [2.95, 0, -13.4, 2.4], [-2.95, 0, -13, -2.3]]);
    await put('woman_leather', CAMERA, [[-4.7, 0, -38.5, 0], [8.2, 0, -38.6, -0.15]]);
    // two who work the big cameras, and the crew at the side of the stage
    await put('man_sweater', BUSY, [[-2.75, 0, -23.8, Math.PI], [2.75, 0, -25.6, Math.PI], [22.6, H, -47.6, 1.3], [-23, H, -46, -1.2]]);
    await put('man_jacket', CALM, [[-24.2, H, -49, -1.4], [24, H, -44.6, 1.5], [23.6, H, -50.2, 1.2]]);
  }

  private things(seed: number): THREE.BufferGeometry {
    const next = random(seed + 22);
    const s = new Solid(stageLight);
    const [BLACK, STEEL, CASE, WHITE]: Rgb[] = [[0.02, 0.02, 0.022], [0.42, 0.42, 0.44], [0.055, 0.055, 0.06], [0.75, 0.74, 0.7]];
    // cases with steel edges, stacked at both sides
    const crate = (x: number, y: number, z: number, w: number, h: number, d: number): void => {
      s.box(x - w, x + w, y, y + h, z - d, z + d, CASE!);
      for (const a of [-w, w]) s.bar([x + a, y, z + d], [x + a, y + h, z + d], 0.03, STEEL!, 3);
      for (const a of [0.02, h]) s.bar([x - w, y + a, z + d], [x + w, y + a, z + d], 0.03, STEEL!, 3);
      s.box(x - 0.12, x + 0.12, y + h * 0.4, y + h * 0.6, z + d, z + d + 0.03, STEEL!);
    };
    for (const side of [-1, 1]) {
      crate(side * 21.4, H, -49.5, 0.6, 0.9, 0.4), crate(side * 21.4, H + 0.92, -49.5, 0.6, 0.7, 0.4), crate(side * 22.9, H, -49.8, 0.5, 1.3, 0.4);
      crate(side * 20.1, H, -50.2, 0.45, 0.8, 0.35), crate(side * 24.6, H, -47.6, 0.55, 1.1, 0.4);
      // the spare guitars on their rack
      for (let i = 0; i < 6; i++) {
        const x = side * (15.6 + i * 0.42);
        s.bar([x, H + 0.45, -50.6], [x, H + 1.28, -50.8], 0.03, [0.3, 0.16, 0.07], 4);
        s.box(x - 0.15, x + 0.15, H + 0.1, H + 0.5, -50.68, -50.6, ([[0.5, 0.05, 0.04], [0.7, 0.66, 0.55], [0.35, 0.18, 0.05]] as Rgb[])[i % 3]!);
      }
      // black cloth in folds beside the stage
      for (let i = 0; i < 26; i++) {
        const [x0, x1] = [side * (26.6 + i * 0.4), side * (27 + i * 0.4)];
        s.quad([Math.min(x0, x1), 0, -44 - (i % 2) * 0.18], [Math.max(x0, x1), 0, -44 - ((i + 1) % 2) * 0.18], [Math.max(x0, x1), 18, -44 - ((i + 1) % 2) * 0.18], [Math.min(x0, x1), 18, -44 - (i % 2) * 0.18], BLACK!, [1, 6]);
      }
    }
    // rugs with a border under the two guitars and the bass
    for (const [x, z] of [[-6.5, -41.6], [6.8, -41.4], [11.8, -42.4]] as const) {
      const rug = (w: number, d: number, y: number, c: Rgb): void => s.quad([x - w, y, z + d], [x + w, y, z + d], [x + w, y, z - d], [x - w, y, z - d], c);
      rug(1.7, 1.15, H + 0.012, [0.3, 0.17, 0.08]), rug(1.5, 0.96, H + 0.02, [0.2, 0.02, 0.025]), rug(0.7, 0.4, H + 0.028, [0.26, 0.14, 0.07]);
      // pedals, a list of the songs, a bottle, a towel
      for (let i = 0; i < 5; i++) s.box(x - 0.7 + i * 0.26, x - 0.54 + i * 0.26, H + 0.03, H + 0.09, z + 0.72, z + 0.9, ([[0.6, 0.3, 0.03], [0.1, 0.3, 0.4], [0.5, 0.5, 0.5]] as Rgb[])[i % 3]!);
      s.box(x + 0.8, x + 1.05, H + 0.03, H + 0.035, z + 0.5, z + 0.85, WHITE!);
    }
    for (const [x, z] of [[-1.7, -49.7], [1.5, -49.7], [-5.2, -51.1], [6.4, -51.1], [-9.6, -40.9], [4.9, -40.9]] as const) {
      const y = Math.abs(x) < 2 ? H + 1 : z < -50 ? H + 1.82 : H;
      s.bar([x, y, z], [x, y + 0.24, z], 0.045, [0.5, 0.6, 0.66], 6, 0.03, true);
      s.box(x + 0.15, x + 0.5, y, y + 0.06, z - 0.14, z + 0.14, WHITE!);
    }
    // cables wander from the amplifiers to the front and along the edge
    for (let i = 0; i < 26; i++) {
      let [x, z] = [(next() - 0.5) * 24, -50.8];
      const goal = (next() - 0.5) * 22;
      while (z < STAGE.front - 0.6) {
        const [x1, z1] = [x + (goal - x) * 0.16 + (next() - 0.5) * 0.9, z + 0.75];
        s.bar([x, H + 0.03, z], [x1, H + 0.03, z1], 0.026, i % 5 ? BLACK! : [0.35, 0.12, 0.03], 3);
        [x, z] = [x1, z1];
      }
    }
    for (const side of [-1, 1]) s.box(side * 13 - 9, side * 13 + 9, 0, 0.09, STAGE.front + 1.55, STAGE.front + 1.85, [0.4, 0.3, 0.03]); // the ramp over the cables in the pit
    // lamps on the floor of the stage, looking up
    for (let i = 0; i < 18; i++) {
      const x = (i - 8.5) * 2.45;
      if (Math.abs(x) < 3) continue;
      s.box(x - 0.2, x + 0.2, H, H + 0.34, -48.9, -48.5, BLACK!);
      this.uplights.push([x, H + 0.42, -48.4]);
    }
    // the girders: motors with their chains, cable looms, the forks the lamps hang in
    for (const r of RIGS) {
      for (const x of [-r.half * 0.92, -r.half * 0.45, 0, r.half * 0.45, r.half * 0.92]) {
        s.box(x - 0.17, x + 0.17, r.y + 1.3, r.y + 1.85, r.z - 0.17, r.z + 0.17, [0.4, 0.28, 0.03]);
        s.bar([x, r.y + 1.85, r.z], [x, 37, r.z], 0.02, STEEL!, 3);
      }
      const n = 40;
      for (const off of [0, 0.13]) for (let i = 0; i < n; i++) {
        const at = (k: number): P => [-r.half + (2 * r.half * k) / n, r.y + 0.24 - off - 0.13 * Math.abs(Math.sin((k * Math.PI) / 4)), r.z + 0.42];
        s.bar(at(i), at(i + 1), 0.045, BLACK!, 4);
      }
      for (let i = 0; i < r.lamps; i++) {
        const x = -r.half + (2 * r.half * i) / (r.lamps - 1);
        for (const a of [-0.27, 0.27]) s.box(x + a - 0.03, x + a + 0.03, r.y - 0.5, r.y + 0.3, r.z - 0.06, r.z + 0.06, STEEL!);
        s.bar([x, r.y - 0.35, r.z + 0.1], [x, r.y - 0.72, r.z + 0.36], 0.21, BLACK!, 10, 0.25, true);
      }
    }
    // the screens are made of panels
    for (const m of SCREENS) {
      s.lit = false;
      for (let i = 1; i < 10; i++) s.box(m.x - m.half + (2 * m.half * i) / 10 - 0.012, m.x - m.half + (2 * m.half * i) / 10 + 0.012, m.y - m.high, m.y + m.high, m.z + 0.01, m.z + 0.02, [0.05, 0.005, 0.005]);
      for (let i = 1; i < 7; i++) s.box(m.x - m.half, m.x + m.half, m.y - m.high + (2 * m.high * i) / 7 - 0.012, m.y - m.high + (2 * m.high * i) / 7 + 0.012, m.z + 0.01, m.z + 0.02, [0.05, 0.005, 0.005]);
      s.lit = true;
    }
    // sheets behind the rails of the barrier, with a few jackets over it
    for (const side of [-1, 1]) for (let i = 0; i < 30; i++) {
      const x = side * (4.4 + i * 1.1);
      s.quad([x - 0.52, 0.12, STAGE.front + 2.12], [x + 0.52, 0.12, STAGE.front + 2.12], [x + 0.52, 1.1, STAGE.front + 2.12], [x - 0.52, 1.1, STAGE.front + 2.12], [0.16, 0.16, 0.17]);
      if (next() < 0.3) s.box(x - 0.25, x + 0.25, 0.7, 1.2, STAGE.front + 2.0, STAGE.front + 2.07, ([[0.02, 0.02, 0.03], [0.4, 0.03, 0.03], [0.5, 0.5, 0.48]] as Rgb[])[Math.floor(next() * 3)]!);
    }
    // the two big cameras beside the walk
    for (const [x, z] of [[-2.75, -23], [2.75, -24.8]] as const) {
      for (let k = 0; k < 3; k++) s.bar([x, 1.2, z], [x + Math.cos(k * 2.1) * 0.5, 0, z + Math.sin(k * 2.1) * 0.5], 0.035, STEEL!, 4);
      s.box(x - 0.17, x + 0.17, 1.2, 1.6, z - 0.35, z + 0.4, [0.12, 0.12, 0.13]);
      s.bar([x, 1.42, z + 0.4], [x, 1.42, z + 0.95], 0.11, BLACK!, 10, 0.15, true);
      s.box(x - 0.13, x + 0.13, 1.62, 1.82, z - 0.45, z - 0.2, BLACK!);
    }
    // confetti in the air and lying about, cups on the ground
    const bit = (x: number, y: number, z: number, size: number, c: Rgb, lies: boolean): void => {
      const [a, b] = [next() * 6.28, lies ? 0.05 : next() * 3.1];
      const [u, v]: [P, P] = [[Math.cos(a) * size, 0, Math.sin(a) * size], [-Math.sin(a) * Math.cos(b) * size * 0.6, Math.sin(b) * size * 0.6, Math.cos(a) * Math.cos(b) * size * 0.6]];
      const l = y < 0.3 ? lightAt(x, 1, z) : lightAt(x, y, z).map((k) => k * 1.6 + 0.12) as Rgb;
      const k = c.map((q, i) => Math.min(0.85, q * l[i]! * 1.2)) as Rgb; // brighter than white it gets a black rim
      s.quad([x - u[0] - v[0], y - v[1], z - u[2] - v[2]], [x + u[0] - v[0], y - v[1], z + u[2] - v[2]], [x + u[0] + v[0], y + v[1], z + u[2] + v[2]], [x - u[0] + v[0], y + v[1], z - u[2] + v[2]], k);
    };
    s.lit = false;
    const PAPER: Rgb[] = [[0.9, 0.88, 0.85], [0.8, 0.04, 0.04], [0.9, 0.88, 0.85], [0.75, 0.6, 0.25]];
    for (let i = 0; i < 2600; i++) bit((next() - 0.5) * 50, 2.6 + next() ** 1.5 * 13, -42 + next() * 50, 0.045 + next() * 0.035, PAPER[i % 4]!, false);
    for (let i = 0; i < 1500; i++) {
      const walk = i % 3 === 0;
      const [x, z] = walk ? [(next() - 0.5) * 3, STAGE.front + next() * 32] : [(next() - 0.5) * 46, STAGE.front - next() ** 2 * 9];
      bit(x, H + 0.02, z, 0.05, PAPER[i % 4]!, true);
    }
    for (let i = 0; i < 420; i++) bit((i % 2 ? 1 : -1) * (i % 3 ? 4 + next() * 30 : 2 + next() * 1.6), 0.03, i % 3 ? STAGE.front + 0.2 + next() * 1.7 : STAGE.front + next() * 26, 0.07, [0.8, 0.8, 0.78], true);
    return s.geometry();
  }

  /** Small lights that belong to it: the lamps on the floor of the stage, and the flashes of a few cameras in the crowd. */
  shine(g: Glow, view: View): void {
    for (const [x, y, z] of this.uplights) {
      g.spot(x, y, z, 0.7, 0.7, STAR, 1.6, 0.9, 0.5, view);
      g.spot(x, y + 0.9, z, 0.5, 1.5, SOFT, 0.16, 0.05, 0.02, view);
    }
    for (const [x, y, z] of this.flashes) g.spot(x, y, z, 0.5, 0.5, STAR, 2.6, 2.8, 3.2, view);
  }
}
