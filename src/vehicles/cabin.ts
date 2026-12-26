// What one sits in, for all cars made in code: dashboard with a hood over the dials, centre stack and console, seats with
// side bolsters, door cards, lining of roof and pillars, pedals, belts, mirror. Merged into the body by material, so it
// costs triangles and hardly any draw calls; only the steering wheel and the dials are meshes of their own (`steering_wheel`,
// `steering_dials`), for the view from the driver's seat has its own that move (src/player/inside/). No lettering: dials have marks, no figures.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { isOn } from '../core/switches';
import type { BodyShape, CabinShape } from './coachwork';
import { CarGlass, CarMetal } from './paint';
import type { Stuff } from './cabin-look/surface';
import { roomLight } from './room-light';
import { curve, even, shell, type Bend, type Cut } from './shell';
import { MAT, Sketch, type V3 } from './sketch';

export interface Trim {
  /** `race`: bare metal, a plain board with dials, bucket seats with harness, tubes. */
  kind?: 'road' | 'race';
  /** Shape of the dashboard: `saloon` = a long shelf with a strip and square outlets; `small` = a tray before the passenger and a
   *  round pod in the middle; `sport` = it swells to the middle, three small dials there, all turned to the driver; `van` =
   *  high and upright, a trough on top, the gear lever in the board, nothing between the seats. */
  board?: 'saloon' | 'small' | 'sport' | 'van';
  /** Upper part of the dashboard and the console; its lower part and the door cards; the strip across. */
  dash?: THREE.Material;
  lower?: THREE.Material;
  accent?: THREE.Material;
  /** Middle panels of the seats. */
  cloth?: THREE.Material;
  wheel?: 'airbag' | 'sport' | 'thin';
  /** Automatic gearbox: two pedals, a short lever. */
  automatic?: boolean;
}

/** What the cabin has to know of the car round it. */
export interface Room {
  body: Pick<BodyShape, 'front' | 'rear' | 'belt' | 'sill' | 'half'>;
  cabin: Pick<CabinShape, 'low' | 'roof' | 'bow'>;
  /** Openings of the glasshouse; without them roof and pillars get no lining, no mirror and no blinds (a file has its own). */
  cabinCuts?: readonly Cut[];
  /** Middle of the steering wheel. */
  steering: V3;
  /** Height of the seat; else it follows from the wheel. */
  hip?: number;
  seats: { mat: THREE.Material; rear: number | null; high: number };
  trim?: Trim;
  /** An estate: its load floor ends here, z. */
  load?: number;
}

const std = (color: number, roughness: number, stuff: Stuff = 'plastic'): THREE.MeshStandardMaterial => roomLight(new THREE.MeshStandardMaterial({ color, roughness }), stuff);
const DIAL = std(0x08090a, 0.35, 'plain');
/** Slats, knobs and rings. */
const FRAME = isOn('cabinLook') ? std(0x393c41, 0.55, 'plain') : MAT.frame;
const PRINT = new THREE.MeshStandardMaterial({ color: 0xd4d8da, roughness: 0.6, emissive: 0xd4d8da, emissiveIntensity: 0.06 });
const NEEDLE = new THREE.MeshStandardMaterial({ color: 0xd0301c, roughness: 0.6, emissive: 0xd0301c, emissiveIntensity: 0.15 });
const LEATHER = std(0x2e2f33, 0.5, 'leather');
/** Lighter than they look: under the roof little light is left. */
const BOARD = std(0x3f4146, 0.7);
const PANEL = std(0x5b5c61, 0.85);
const DARK_PANEL = std(0x3a3b40, 0.85);
/** The boards of small cars, sports cars and vans. */
const BOARDS = { saloon: BOARD, small: std(0x4b4f58, 0.8), sport: std(0x2b2c30, 0.75), van: std(0x55534f, 0.85) };
const CARPET = std(0x34363a, 1, 'carpet');
export const ALUMINIUM = new CarMetal({ color: 0x9a9da0, roughness: 0.34, metalness: 0.85 });
export const WOOD = std(0x4a2712, 0.28, 'wood');
const HARNESS = std(0x9c1b18, 0.8, 'weave');
export const TAN = std(0xa58c68, 0.8, 'leather');
/** Roof and pillars of every cabin: one calm dark grey cloth. A light one filled a third of the view from the seat. */
export const LINING = roomLight(new THREE.MeshStandardMaterial({ name: 'interior', color: 0x5c5d60, roughness: 1, side: THREE.DoubleSide }), 'knit');

const clamp = THREE.MathUtils.clamp;
const smooth = (a: number, b: number, v: number): number => THREE.MathUtils.smoothstep(v, a, b);
/** 1 in the middle of `half`, falling to 0 over `edge` outside of it. */
const hill = (v: number, half: number, edge: number): number => 1 - smooth(half, half + edge, Math.abs(v));

/** A surface through rows of points; `flip` turns its face. Edges sharper than 35 degrees stay. */
export function sheet(rows: readonly (readonly V3[])[], flip = false): THREE.BufferGeometry {
  const p: number[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let j = 0; j + 1 < rows[i]!.length; j++) {
      const [a, b, c, d] = [rows[i]![j]!, rows[i]![j + 1]!, rows[i + 1]![j + 1]!, rows[i + 1]![j]!];
      for (const v of flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) p.push(...v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return toCreasedNormals(g, 0.6);
}

/** A cushion lying on its back, its soft side up: `w` × `l` × `h`; the sides stand `bolster` higher, the middle has `pleats` seams. */
function pad(w: number, l: number, h: number, bolster: number, pleats: number, round = 0.045): THREE.BufferGeometry {
  const [nx, nz] = [12, pleats ? pleats * 3 : 6];
  const g = new THREE.BoxGeometry(w, h, l, nx, 3, nz);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  // its underside lies on the frame
  const faces = Array.from(g.index!.array);
  const under = g.groups[3]!;
  faces.splice(under.start, under.count);
  g.setIndex(faces);
  const s = mergeVertices(g);
  const at = s.getAttribute('position');
  const half = new THREE.Vector3(w / 2, h / 2, l / 2);
  const r = Math.min(round, h / 2 - 0.001);
  const [v, core] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < at.count; i++) {
    v.fromBufferAttribute(at, i);
    const [u, t] = [v.x / half.x, v.z / half.z];
    const top = v.y > 0;
    core.set(clamp(v.x, -half.x + r, half.x - r), clamp(v.y, -half.y + r, half.y - r), clamp(v.z, -half.z + r, half.z - r));
    v.sub(core).normalize().multiplyScalar(r).add(core);
    if (top) {
      const side = smooth(0.5, 0.78, Math.abs(u)) * hill(t, 0.72, 0.28);
      v.y += bolster * side - (pleats ? 0.0035 * (1 - smooth(0.45, 0.6, Math.abs(u))) * hill(t, 0.8, 0.1) * Math.abs(Math.cos((t + 1) * 0.5 * pleats * Math.PI)) ** 6 : 0);
      v.y += 0.012 * (1 - u * u) * hill(t, 0.5, 0.5);
    }
    at.setXYZ(i, v.x, v.y, v.z);
  }
  s.computeVertexNormals();
  return s;
}
/** Places a cushion: `lean` 0 = lying, a right angle = standing with its soft side forwards. */
const laid = (g: THREE.BufferGeometry, at: V3, lean = 0): THREE.BufferGeometry => g.rotateX(-lean).translate(...at);

/** Returns what the view from the seat replaces: the steering wheel and the dials. */
export function buildCabin(s: Sketch, o: Room, z0: number, z1: number, k: Bend, metal: Bend): THREE.Group {
  const t = o.trim ?? {};
  const race = t.kind === 'race';
  const family = race ? 'saloon' : t.board ?? 'saloon';
  const [dash, lower, accent, cloth] = [t.dash ?? BOARDS[family], t.lower ?? (race ? MAT.dullSteel : family === 'sport' ? DARK_PANEL : PANEL), t.accent ?? (race || family === 'small' || family === 'van' ? undefined : ALUMINIUM), t.cloth ?? o.seats.mat];
  const [sx, sy, sz] = o.steering;
  const [belt, sill, low] = [curve(o.body.belt), curve(o.body.sill), curve(o.cabin.low)];
  const { mat, rear, high } = o.seats;
  const hip = o.hip ?? sy - 0.42;
  const end = Math.min(z1 - 0.1, (rear ?? sz + 0.8) + 0.15); // the floor ends behind the last seats, so it never hangs below the tail
  const under = sill(0) + 0.05;
  /** Inner width there. */
  const wide = (z: number): number => low(clamp(z, z0, z1)) - 0.022;
  const w = wide((z0 + z1) / 2);

  // ---- floor and the wall to the engine: no road to be seen past the pedals
  const top = Math.min(belt(z0) - 0.02, sy + 0.115);
  s.box(CARPET, [w * 2 + 0.1, 0.03, end - z0 - 0.02], [0, under, (z0 + 0.02 + end) / 2])
    .box(CARPET, [w * 2 + 0.04, belt(z0) - 0.03 - under, 0.03], [0, (under + belt(z0) - 0.03) / 2, z0 + 0.03]);

  // ---- dashboard: a section drawn along the car, carried from door to door
  const zf = sz - 0.15; // its lip; the wheel stands before it
  const front = (x: number): number => z0 + o.cabin.bow[0] * (x / low(z0)) ** 2 + 0.012;
  const side = wide(zf - 0.1);
  const xs = [...new Set([...even(-1, 1, 18).map((a) => a * side), ...even(-0.24, 0.24, 12).map((d) => clamp(sx + d, -side, side)), ...(family === 'saloon' ? [] : even(-0.22, 0.22, 8))].map((x) => Math.round(x * 1e4) / 1e4))].sort((a, b) => a - b);
  const mid = Math.abs(sx) > 0.33 ? 0 : -Math.sign(sx) * 0.03;
  const away = -Math.sign(sx);
  /** Before the passenger, 0 … 1; and how much deeper or higher the board is there than a plain shelf. */
  const guest = (x: number): number => smooth(0.12, 0.17, (x - mid) * away) * (1 - smooth(side - 0.06, side - 0.02, x * away));
  const tray = (x: number): number => (family === 'small' ? guest(x) * 0.05 : family === 'van' ? Math.max(guest(x), hill(x - mid, 0.1, 0.03)) * 0.055 : 0);
  const swell = (x: number): number => (family === 'sport' ? 0.034 * hill(x - mid, 0.1, 0.16) - 0.012 * guest(x) : 0);
  const brow = Math.max(0.012, sy + 0.147 - top);
  const deep = race ? 0.2 : 0.33;
  const half = curve(o.body.half);
  /** Upper face of the body there: the board begins just under it, where the glass meets the metal. */
  const skin = (x: number): number => metal(clamp(x / half(front(x)), -1, 1), 1, (front(x) - o.body.front) / (o.body.rear - o.body.front))[1] - 0.012;
  const row = (z: (x: number, h: number, f: number) => number, y: (h: number, cowl: number, x: number) => number): V3[] => xs.map((x) => {
    const h = hill(x - sx, 0.155, 0.055);
    return [x, y(h, skin(x), x), Math.max(z(x, h, front(x)), front(x))];
  });
  const upper = [
    row((_, __, f) => f, (_, cowl) => cowl),
    row((_, __, f) => f + (zf - f) * 0.35, (h, cowl, x) => Math.max(top, cowl * 0.5 + top * 0.5) + 0.008 + h * brow * 0.15 + (swell(x) - tray(x)) * (1 - h)),
    row((_, __, f) => f + (zf - f) * 0.66, (h, _, x) => top + 0.012 + h * brow * 0.72 + (swell(x) - tray(x)) * (1 - h)),
    row(() => zf - 0.035, (h, _, x) => top + 0.01 + h * brow + swell(x) * (1 - h)),
    row((_, h) => zf - 0.008 + h * 0.012, (h, _, x) => top + h * brow + swell(x) * (1 - h)),
    row((_, h) => zf + h * 0.014, (h, _, x) => top - 0.012 + h * brow + swell(x) * (1 - h)),
    row((_, h) => zf - 0.012 - h * 0.004, (h, _, x) => top - 0.024 + h * brow + swell(x) * (1 - h) * 0.6),
    // under the hood the board steps back
    row((_, h) => zf - 0.03 - h * 0.055, (h) => top - 0.03 + h * (brow - 0.004)),
  ];
  const board = [upper[upper.length - 1]!, row((_, h) => zf - 0.036 - h * 0.044, () => top - 0.075)];
  const strip = [board[1]!, row((_, h) => zf - 0.03 - h * 0.044, () => top - 0.079), row((_, h) => zf - 0.03 - h * 0.036, () => top - 0.112), row((_, h) => zf - 0.036 - h * 0.036, () => top - 0.116)];
  const below = race
    ? [strip[3]!, row(() => zf - 0.05, () => top - 0.17), row(() => zf - 0.09, () => top - 0.2), row((_, __, f) => f + 0.06, () => top - deep)]
    : [strip[3]!, row(() => zf - 0.045, () => top - 0.145), row(() => zf - 0.012, () => top - 0.168), row(() => zf - 0.018, () => top - 0.255), row(() => zf - 0.05, () => top - 0.3), row((_, __, f) => f + 0.08, () => top - deep)];
  s.add(dash, sheet(upper, true)).add(dash, sheet(board, true)).add(accent ?? dash, sheet(strip, true)).add(race ? dash : lower, sheet(below, true));

  // ---- dials: rings, marks and needles under the hood
  const [dy, dz, tilt] = [sy + 0.066, zf - 0.062, -0.2];
  const place = new THREE.Matrix4().compose(new THREE.Vector3(sx, dy, dz), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, 0)), new THREE.Vector3(1, 1, 1));
  const still = new Sketch();
  const on = (m: THREE.Material, g: THREE.BufferGeometry): Sketch => still.add(m, g.applyMatrix4(place));
  on(DIAL, new RoundedBoxGeometry(0.29, 0.118, 0.012, 2, 0.005).translate(0, 0, -0.008));
  for (const [x, y, r, marks] of race ? [[0, 0.004, 0.053, 9], [-0.098, -0.002, 0.036, 7], [0.098, -0.002, 0.036, 7]] as const : [[-0.077, 0, 0.05, 9], [0.077, 0, 0.05, 9], [0, 0.022, 0.022, 5], [0, -0.028, 0.02, 5]] as const) {
    on(PRINT, new THREE.RingGeometry(r * 0.97, r * 1.02, 28).translate(x, y, 0.0005));
    const all = (marks - 1) * (r > 0.03 ? 4 : 1);
    for (let i = 0; i <= all; i++) {
      const [a, big] = [(1.25 - (1.5 * i) / all) * Math.PI, i % 4 === 0 || r < 0.03];
      on(i > all * 0.86 && x >= 0 ? NEEDLE : PRINT, new THREE.PlaneGeometry(r * (big ? 0.16 : 0.08), big ? 0.0019 : 0.0009).translate(r * (big ? 0.82 : 0.86), 0, 0.001).rotateZ(a).translate(x, y, 0));
    }
    on(NEEDLE, new THREE.PlaneGeometry(r * 0.78, 0.0022).translate(r * 0.32, 0, 0.004).rotateZ(1.18 * Math.PI).translate(x, y, 0));
    on(DIAL, new THREE.CylinderGeometry(r * 0.13, r * 0.15, 0.005, 14).rotateX(Math.PI / 2).translate(x, y, 0.004));
  }
  /** A round or flat outlet for air. */
  const vent = (x: number, y: number, z: number, wv: number, hv: number, turn = 0): void => {
    s.box(accent ?? FRAME, [wv + 0.012, hv + 0.012, 0.012], [x, y, z], [0, turn, 0]).box(DIAL, [wv, hv, 0.014], [x, y, z + 0.001], [0, turn, 0]);
    for (let i = 0; i < 4; i++) s.box(FRAME, [wv, 0.0025, 0.006], [x, y + hv * (-0.3 + i * 0.2), z + 0.007], [0.45, turn, 0]);
    s.box(FRAME, [0.006, hv, 0.005], [x, y, z + 0.009], [0, turn, 0]);
  };

  /** A round one. */
  const eye = (x: number, y: number, z: number, r: number, turn = 0): void => {
    const at = (m: THREE.Material, g: THREE.BufferGeometry): Sketch => s.add(m, g.rotateX(-0.12).rotateY(turn).translate(x, y, z));
    at(accent ?? FRAME, new THREE.TorusGeometry(r, r * 0.13, 8, 24));
    at(DIAL, new THREE.CircleGeometry(r, 24));
    for (const d of [-0.5, 0, 0.5]) at(FRAME, new THREE.BoxGeometry(r * 2 * Math.sqrt(1 - d * d), 0.003, 0.006).translate(0, r * d, 0.004));
    at(FRAME, new THREE.CylinderGeometry(r * 0.2, r * 0.24, 0.012, 12).rotateX(Math.PI / 2).translate(0, 0, 0.006));
  };
  /** Turning knob on a face that leans back a little. */
  const knob = (x: number, y: number, z: number, r: number, turn = 0): void => {
    const at = (m: THREE.Material, g: THREE.BufferGeometry): Sketch => s.add(m, g.rotateX(-0.12).rotateY(turn).translate(x, y, z));
    at(FRAME, new THREE.CylinderGeometry(r * 0.88, r, 0.016, 18).rotateX(Math.PI / 2));
    at(PRINT, new THREE.BoxGeometry(0.0025, r * 0.7, 0.002).translate(0, r * 0.3, 0.0085));
  };
  /** Middle of the passenger's part of the board. */
  const px = away * Math.min(Math.abs(sx) + 0.02, side - 0.22);

  const floor = under + 0.015;
  const tunnel = race ? 0.13 : family === 'van' ? 0 : 0.2;
  const high1 = Math.min(hip + 0.03, floor + 0.24);
  if (race) {
    // switches in a row, a row of small dials before the passenger, bare tubes
    for (let i = 0; i < 5; i++) {
      const x = sx + away * (0.25 + i * 0.045);
      s.drum(ALUMINIUM, 0.009, 0.004, [x, top - 0.095, zf - 0.03], 10).tube(ALUMINIUM, [x, top - 0.095, zf - 0.03], [x, top - 0.085, zf - 0.008], 0.0032, 6);
    }
    for (const x of [-1, 1]) s.pipe(LEATHER, [[x * (wide(z0 + 0.3) - 0.03), floor + 0.06, z0 + 0.3], [x * (wide(sz) - 0.02), hip + 0.02, sz], [x * (w - 0.03), hip + 0.02, sz + 0.6]], 0.017, 8);
    s.box(HARNESS, [0.035, 0.02, 0.05], [sx + away * 0.5, top - 0.095, zf - 0.03]);
  } else if (family === 'small') {
    for (const x of [-1, 1]) if (Math.abs(x * (side - 0.07) - sx) > 0.22) eye(x * (side - 0.07), top - 0.055, zf - 0.022, 0.032);
    // a pod with round shoulders that stands before the board
    s.add(lower, new RoundedBoxGeometry(0.225, 0.235, 0.1, 5, 0.045).rotateX(-0.12).translate(mid, top - 0.125, zf - 0.03));
    const face = (y: number): number => zf + 0.0205 + (y - (top - 0.125)) * -0.12;
    for (const x of [-0.055, 0.055]) eye(mid + x, top - 0.062, face(top - 0.062), 0.036);
    s.box(DIAL, [0.16, 0.046, 0.008], [mid, top - 0.137, face(top - 0.137)], [-0.12, 0, 0], 0.003).box(PRINT, [0.05, 0.01, 0.002], [mid - 0.02, top - 0.13, face(top - 0.13) + 0.004], [-0.12, 0, 0]);
    for (const x of [-0.05, 0.05]) knob(mid + x, top - 0.195, face(top - 0.195) + 0.007, 0.024);
    s.box(HARNESS, [0.022, 0.012, 0.005], [mid, top - 0.195, face(top - 0.195) + 0.002], [-0.12, 0, 0]);
    // an open shelf below the tray, its edge rounded
    s.box(DIAL, [0.38, 0.062, 0.01], [px, top - 0.096, zf - 0.034]).box(dash, [0.42, 0.02, 0.05], [px, top - 0.137, zf - 0.012], undefined, 0.009, 3);
  } else if (family === 'sport') {
    // outlets, dials and switches in the middle look at the driver
    const turn = -away * 0.24;
    const [c, n] = [Math.cos(turn), Math.sin(turn)];
    /** Place on the turned face: to the right, up, out of it. */
    const on3 = (x: number, y: number, out: number): V3 => [mid + x * c + out * n, y, zf + 0.004 - x * n + out * c + (y - (top - 0.14)) * -0.12];
    s.add(dash, new RoundedBoxGeometry(0.225, 0.29, 0.1, 3, 0.022).rotateX(-0.12).rotateY(turn).translate(mid - 0.046 * n, top - 0.14, zf - 0.046 * c));
    for (const x of [-0.068, 0, 0.068]) {
      const g = on3(x, top + 0.004, 0.006);
      s.add(ALUMINIUM, new THREE.CylinderGeometry(0.031, 0.031, 0.05, 24, 1, true).rotateX(Math.PI / 2 - 0.12).rotateY(turn).translate(...g));
      const at = (m: THREE.Material, q: THREE.BufferGeometry): Sketch => s.add(m, q.rotateX(-0.12).rotateY(turn).translate(...g));
      at(DIAL, new THREE.CircleGeometry(0.031, 24).translate(0, 0, 0.018));
      for (let i = 0; i < 7; i++) at(PRINT, new THREE.PlaneGeometry(0.006, 0.0016).translate(0.024, 0, 0.019).rotateZ((1.25 - i * 0.25) * Math.PI));
      at(NEEDLE, new THREE.PlaneGeometry(0.022, 0.002).translate(0.009, 0, 0.02).rotateZ((0.75 - x * 3) * Math.PI));
    }
    for (const x of [-0.055, 0.055]) eye(...on3(x, top - 0.075, 0.003), 0.034, turn);
    s.box(DIAL, [0.17, 0.046, 0.006], on3(0, top - 0.145, 0), [-0.12, turn, 0], 0.002).box(PRINT, [0.06, 0.01, 0.002], on3(-0.02, top - 0.139, 0.004), [-0.12, turn, 0]);
    for (let i = 0; i < 5; i++) s.box(i === 2 ? HARNESS : FRAME, [0.022, 0.014, 0.006], on3(-0.056 + i * 0.028, top - 0.188, 0.002), [-0.12, turn, 0], 0.002);
    for (const x of [-0.058, 0, 0.058]) knob(...on3(x, top - 0.232, 0.007), 0.019, turn);
    for (const x of [-1, 1]) if (Math.abs(x * (side - 0.07) - sx) > 0.22) eye(x * (side - 0.07), top - 0.055, zf - 0.022, 0.034);
    s.box(MAT.bellows, [0.34, 0.002, 0.004], [px, top - 0.176, zf - 0.011]).box(MAT.bellows, [0.34, 0.002, 0.004], [px, top - 0.25, zf - 0.016]);
  } else if (family === 'van') {
    for (const x of [-1, 1]) {
      if (Math.abs(x * (side - 0.08) - sx) > 0.23) vent(x * (side - 0.08), top - 0.055, zf - 0.03, 0.1, 0.06);
      // a holder for a cup beside each door
      s.add(DIAL, new THREE.CylinderGeometry(0.038, 0.034, 0.05, 18, 1, true).translate(x * (side - 0.07), top - 0.115, zf + 0.012)).add(FRAME, new THREE.TorusGeometry(0.038, 0.004, 6, 20).rotateX(Math.PI / 2).translate(x * (side - 0.07), top - 0.09, zf + 0.012));
    }
    s.add(lower, new RoundedBoxGeometry(0.33, 0.4, 0.13, 3, 0.02).rotateX(-0.2).translate(mid, top - 0.215, zf - 0.034));
    const face = (y: number): number => zf + 0.0325 + (y - (top - 0.215)) * -0.2;
    for (const x of [-0.08, 0.08]) vent(mid + x, top - 0.07, face(top - 0.07) - 0.002, 0.13, 0.062);
    s.box(DIAL, [0.19, 0.05, 0.008], [mid - 0.05, top - 0.15, face(top - 0.15)], [-0.2, 0, 0], 0.002).box(PRINT, [0.07, 0.012, 0.002], [mid - 0.05, top - 0.142, face(top - 0.142) + 0.004], [-0.2, 0, 0]);
    for (let i = 0; i < 4; i++) s.box(i === 1 ? HARNESS : FRAME, [0.03, 0.02, 0.008], [mid + 0.085 + (i % 2) * 0.036, top - (i < 2 ? 0.138 : 0.164), face(top - 0.15) + 0.002], [-0.2, 0, 0], 0.003);
    for (const x of [-0.09, 0, 0.09]) knob(mid + x, top - 0.215, face(top - 0.215) + 0.008, 0.024);
    // the lever stands in the board, within reach of the wheel
    const lever = mid + Math.sign(sx) * 0.06;
    const ly = top - 0.31;
    s.add(LEATHER, new THREE.CylinderGeometry(0.018, 0.05, 0.07, 14).rotateX(0.75).translate(lever, ly, face(ly) + 0.022)).tube(FRAME, [lever, ly + 0.015, face(ly) + 0.04], [lever, ly + 0.09, face(ly) + 0.13], 0.006, 8)
      .ball(LEATHER, [0.024, 0.028, 0.024], [lever, ly + 0.1, face(ly) + 0.138], undefined, 14);
    // two lids before the passenger; a clipboard in the trough on top
    for (const [y, tall] of [[top - 0.1, 0.075], [top - 0.215, 0.085]] as const) s.box(dash, [0.36, tall, 0.02], [px, y, zf - 0.022], [0.03, 0, 0], 0.008, 2).box(DIAL, [0.08, 0.014, 0.006], [px, y + tall * 0.28, zf - 0.011]);
    const cz = zf - Math.min(0.24, (zf - front(px)) * 0.5);
    s.box(MAT.darkWood, [0.24, 0.005, 0.17], [px, top - 0.028, cz], [0, 0.3, 0]).box(MAT.plate, [0.21, 0.003, 0.15], [px, top - 0.024, cz], [0, 0.34, 0]).box(MAT.dullSteel, [0.07, 0.01, 0.02], [px - 0.02, top - 0.021, cz - 0.07], [0, 0.3, 0]);
  } else {
    // side vents, middle vents, the centre stack with radio and three knobs, glove box
    for (const x of [-1, 1]) if (Math.abs(x * (side - 0.085) - sx) > 0.23) vent(x * (side - 0.085), top - 0.053, zf - 0.03, 0.085, 0.038);
    s.add(dash, new RoundedBoxGeometry(0.235, 0.3, 0.09, 3, 0.02).rotateX(-0.12).translate(mid, top - 0.165, zf - 0.038));
    const face = (y: number): number => zf + 0.0075 + (y - (top - 0.165)) * -0.12;
    for (const x of [-0.055, 0.055]) vent(mid + x, top - 0.054, face(top - 0.054), 0.094, 0.044);
    s.box(DIAL, [0.19, 0.052, 0.008], [mid, top - 0.13, face(top - 0.13)], [-0.12, 0, 0]).box(PRINT, [0.07, 0.012, 0.002], [mid, top - 0.12, face(top - 0.12) + 0.004], [-0.12, 0, 0]);
    for (const x of [-0.078, 0.078]) s.add(accent ?? FRAME, new THREE.CylinderGeometry(0.0085, 0.01, 0.014, 14).rotateX(Math.PI / 2 - 0.12).translate(mid + x, top - 0.132, face(top - 0.13) + 0.008));
    for (let i = 0; i < 6; i++) s.box(FRAME, [0.018, 0.007, 0.004], [mid - 0.05 + i * 0.02, top - 0.146, face(top - 0.146) + 0.005], [-0.12, 0, 0]);
    for (const x of [-0.066, 0, 0.066]) {
      s.add(FRAME, new THREE.CylinderGeometry(0.019, 0.022, 0.016, 18).rotateX(Math.PI / 2 - 0.12).translate(mid + x, top - 0.2, face(top - 0.2) + 0.007));
      s.box(PRINT, [0.0025, 0.014, 0.002], [mid + x, top - 0.196, face(top - 0.196) + 0.0165], [-0.12, 0, 0]);
    }
    s.box(HARNESS, [0.024, 0.013, 0.005], [mid, top - 0.088, face(top - 0.088) + 0.002], [-0.12, 0, 0]);
    s.box(MAT.bellows, [0.36, 0.002, 0.004], [px, top - 0.172, zf - 0.011]).box(MAT.bellows, [0.36, 0.002, 0.004], [px, top - 0.25, zf - 0.016]);
    for (const x of [-0.18, 0.18]) s.box(MAT.bellows, [0.002, 0.08, 0.004], [px + x, top - 0.211, zf - 0.0135], [0.06, 0, 0]);
    s.box(DIAL, [0.07, 0.014, 0.008], [px, top - 0.184, zf - 0.01]);
  }

  // ---- console between the seats
  const [c0, c1] = [zf - 0.12, Math.min(sz + 0.72, end - 0.05)];
  if (family === 'van') {
    // room to walk through: only the handbrake beside the seat
    const [bx, hz] = [sx + away * 0.32, sz + 0.36];
    s.box(MAT.black, [0.05, 0.1, 0.2], [bx, floor + 0.05, hz], undefined, 0.012).tube(LEATHER, [bx, floor + 0.09, hz + 0.06], [bx, floor + 0.2, hz - 0.13], 0.014, 10);
  } else if (!race) {
    const rise = (z: number): number => floor + (high1 - floor) * (1 - 0.18 * smooth(zf, zf + 0.35, z)) + 0.05 * (1 - smooth(zf - 0.05, zf + 0.14, z));
    const xsC = [-1, -1, -0.86, -0.6, 0.6, 0.86, 1, 1];
    s.add(dash, sheet(even(c0, c1, 14).map((z) => xsC.map((x, i): V3 => [x * tunnel * 0.5, i === 0 || i === 7 ? floor : rise(z) - (Math.abs(x) === 1 ? 0.024 : Math.abs(x) > 0.8 ? 0.006 : 0), z])), true));
    s.box(dash, [tunnel, rise(c1) - floor - 0.01, 0.02], [0, (floor + rise(c1)) / 2 - 0.005, c1]);
    const gz = sz + 0.1;
    s.box(accent ?? FRAME, [0.1, 0.006, 0.13], [0, rise(gz) + 0.001, gz]);
    if (t.automatic) s.box(DIAL, [0.026, 0.004, 0.1], [0, rise(gz) + 0.005, gz]).tube(ALUMINIUM, [0, rise(gz), gz - 0.01], [0, rise(gz) + 0.075, gz], 0.006, 8).box(LEATHER, [0.036, 0.05, 0.05], [0, rise(gz) + 0.095, gz + 0.004], undefined, 0.016, 3);
    else {
      s.add(LEATHER, new THREE.LatheGeometry([[0.042, 0], [0.036, 0.018], [0.03, 0.026], [0.024, 0.044], [0.017, 0.052], [0.01, 0.075]].map(([r, y]) => new THREE.Vector2(r, y)), 14).translate(0, rise(gz), gz));
      s.tube(ALUMINIUM, [0, rise(gz) + 0.06, gz], [0, rise(gz) + 0.115, gz + 0.012], 0.005, 8).ball(LEATHER, [0.021, 0.025, 0.021], [0, rise(gz) + 0.13, gz + 0.015], undefined, 14).ball(ALUMINIUM, [0.012, 0.004, 0.012], [0, rise(gz) + 0.154, gz + 0.015], undefined, 10);
    }
    const hz = sz + 0.36;
    s.tube(LEATHER, [0.045, rise(hz) + 0.012, hz + 0.1], [0.045, rise(hz) + 0.05, hz - 0.08], 0.013, 10).drum(ALUMINIUM, 0.006, 0.02, [0.045, rise(hz) + 0.052, hz - 0.09], 8);
    s.add(DIAL, new THREE.CylinderGeometry(0.036, 0.034, 0.004, 18).translate(-0.045, rise(hz) + 0.001, hz - 0.07));
    if (high > 0.6) s.box(LEATHER, [tunnel * 0.86, 0.07, 0.26], [0, rise(c1) + 0.04, c1 - 0.12], undefined, 0.022, 3);
  } else {
    s.box(ALUMINIUM, [tunnel, 0.12, c1 - c0], [0, floor + 0.05, (c0 + c1) / 2], undefined, 0.02, 1);
    // the lever at the driver's right hand, in an open gate
    const gx = sx > 0 ? wide(sz + 0.1) - 0.06 : 0;
    s.box(ALUMINIUM, [0.07, 0.008, 0.11], [gx, hip + 0.08, sz + 0.08]).box(LEATHER, [0.05, hip + 0.07 - floor, 0.08], [gx, (floor + hip + 0.07) / 2, sz + 0.08], undefined, 0.01, 1)
      .tube(ALUMINIUM, [gx, hip + 0.08, sz + 0.08], [gx, hip + 0.18, sz + 0.09], 0.005, 8).ball(LEATHER, [0.02, 0.02, 0.02], [gx, hip + 0.195, sz + 0.092], undefined, 12);
  }

  // ---- pedals and foot rest
  const pz = Math.max(z0 + 0.16, sz - 0.62);
  for (const [x, tall, broad] of t.automatic ? [[0.02, 0.06, 0.09], [0.14, 0.12, 0.045]] as const : [[-0.1, 0.06, 0.055], [0.02, 0.06, 0.055], [0.13, 0.12, 0.045]] as const) {
    s.box(MAT.rubber, [broad, tall, 0.012], [sx + x, floor + 0.14, pz], [-0.55, 0, 0]).tube(MAT.dullSteel, [sx + x, floor + 0.15, pz - 0.006], [sx + x, floor + 0.34, pz - 0.07], 0.007, 6);
  }
  if (!race) for (const x of [-1, 1]) s.box(MAT.bellows, [0.42, 0.008, 0.5], [sx * x, floor + 0.004, Math.max(z0 + 0.42, sz - 0.24)]);

  // ---- door cards: follow the flank; map pocket below, arm rest, a cloth field, the ledge below the window
  const [d0, d1] = [z0 + 0.26, end - 0.02];
  const zs = even(d0, d1, 22);
  const arm = Math.min(belt(sz + 0.35) - 0.2, hip + 0.24);
  for (const x of [-1, 1]) {
    const col = (y: (z: number) => number, inwards: (z: number) => number): V3[] => zs.map((z) => [x * (wide(z) - inwards(z)), y(z), z]);
    const rest = (z: number): number => (race ? 0.004 : 0.01 + 0.05 * smooth(sz - 0.12, sz + 0.02, z) * (1 - smooth(sz + 0.55, sz + 0.68, z)));
    const pocket = (z: number): number => (race ? 0.004 : 0.012 + 0.035 * smooth(sz - 0.3, sz - 0.2, z) * (1 - smooth(sz + 0.36, sz + 0.46, z)));
    const ledge = (z: number): number => belt(z) - 0.022;
    const plain = [col(() => floor, () => 0), col(() => floor + 0.03, pocket), col(() => floor + 0.12, pocket), col(() => floor + 0.128, () => 0.006), col(() => arm - 0.05, () => 0.006), col(() => arm - 0.035, rest), col(() => arm - 0.006, rest), col(() => arm, (z) => rest(z) * 0.86), col(() => arm + 0.004, () => 0.008)];
    s.add(lower, sheet(plain, x < 0));
    s.add(race ? lower : cloth, sheet([plain[8]!, col((z) => ledge(z) - 0.062, () => 0.012)], x < 0));
    s.add(race ? lower : dash, sheet([col((z) => ledge(z) - 0.062, () => 0.012), col((z) => ledge(z) - 0.056, () => 0.022), col((z) => ledge(z) - 0.008, () => 0.026), col(ledge, () => 0.018), col(ledge, () => -0.03)], x < 0));
    if (race) {
      s.box(HARNESS, [0.006, 0.02, 0.16], [x * (wide(sz + 0.2) - 0.008), arm, sz + 0.2]);
      continue;
    }
    const inner = wide(sz + 0.1);
    s.box(ALUMINIUM, [0.012, 0.018, 0.085], [x * (inner - 0.016), arm + 0.075, sz + 0.02]).box(DIAL, [0.006, 0.036, 0.11], [x * (inner - 0.012), arm + 0.075, sz + 0.02]);
    s.drum(DIAL, 0.066, 0.006, [x * (wide(sz - 0.12) - 0.009), Math.min(arm - 0.1, floor + 0.24), sz - 0.12], 24).ring(FRAME, 0.066, 0.005, [x * (wide(sz - 0.12) - 0.012), Math.min(arm - 0.1, floor + 0.24), sz - 0.12], Math.PI * 2, 0, 24);
    for (const z of [0.12, 0.17]) s.box(FRAME, [0.022, 0.008, 0.032], [x * (wide(sz + z) - 0.034), arm + 0.003, sz + z], [0, 0, x * 0.1]);
    // belt: down the middle post, with its buckle at the tunnel
    const [bz, roofAt] = [sz + 0.72, k(1, 0.72, clamp((sz + 0.72 - z0) / (z1 - z0), 0, 1))];
    if (o.cabinCuts && bz < z1 - 0.3) s.box(MAT.bellows, [0.003, Math.max(0.1, roofAt[1] - hip), 0.046], [x * (wide(bz) - 0.03), (roofAt[1] + hip) / 2, bz], [0, 0, x * 0.18]).box(FRAME, [0.014, 0.03, 0.05], [x * (Math.abs(roofAt[0]) - 0.035), roofAt[1] - 0.005, bz]);
    s.box(FRAME, [0.02, 0.09, 0.028], [x * (tunnel / 2 + 0.014), hip + 0.03, sz + 0.56], [-0.3, 0, 0]).box(HARNESS, [0.012, 0.014, 0.02], [x * (tunnel / 2 + 0.014), hip + 0.074, sz + 0.548], [-0.3, 0, 0]);
  }

  // ---- seats
  const width = Math.min(0.5, 2 * (wide(sz + 0.5) - Math.abs(sx)) - 0.02, 2 * Math.abs(sx) - tunnel - 0.01);
  for (const x of [-1, 1]) {
    const at = Math.abs(sx) * x;
    const lean = Math.PI / 2 - 0.2;
    s.add(mat, laid(pad(width, 0.5, 0.13, race ? 0.05 : 0.026, 5), [at, hip - 0.035, sz + 0.4], 0.06));
    s.add(mat, laid(pad(width * 0.96, 0.6, 0.12, race ? 0.07 : 0.045, 7), [at, hip + 0.28, sz + 0.68], lean));
    if (cloth !== mat) {
      s.add(cloth, laid(new RoundedBoxGeometry(width * 0.5, 0.012, 0.4, 2, 0.005), [at, hip + 0.038, sz + 0.39], 0.06));
      s.add(cloth, laid(new RoundedBoxGeometry(width * 0.48, 0.012, 0.46, 2, 0.005), [at, hip + 0.283, sz + 0.606], lean));
    }
    // a hard shell behind, runners below
    s.add(race ? LEATHER : LEATHER, laid(new RoundedBoxGeometry(width * 0.9, 0.03, 0.56, 3, 0.012), [at, hip + 0.27, sz + 0.748], lean));
    if (race) {
      s.add(mat, laid(pad(0.2, 0.13, 0.07, 0, 0, 0.03), [at, hip + high, sz + 0.77], lean));
      for (const d of [-0.075, 0.075]) s.box(HARNESS, [0.045, 0.5, 0.004], [at + d * 1.05, hip + 0.31, sz + 0.602], [0.2, 0, 0]).box(HARNESS, [0.045, 0.004, 0.3], [at + d * 1.6, hip + 0.05, sz + 0.44], [0.05, d * 5, 0]);
      s.add(ALUMINIUM, new THREE.CylinderGeometry(0.026, 0.026, 0.014, 16).rotateX(Math.PI / 2 - 0.4).translate(at, hip + 0.09, sz + 0.535));
      continue;
    }
    for (const d of [-0.055, 0.055]) s.tube(ALUMINIUM, [at + d, hip + 0.5, sz + 0.735], [at + d, hip + high, sz + 0.765], 0.0055, 8);
    s.add(mat, laid(pad(0.27, 0.17, 0.095, 0.012, 0, 0.04), [at, hip + high + 0.005, sz + 0.765], Math.PI / 2 - 0.1));
    for (const d of [-0.17, 0.17]) s.box(MAT.dullSteel, [0.03, Math.max(0.02, hip - 0.1 - floor), 0.42], [at + d * (width / 0.5), (hip - 0.1 + floor) / 2, sz + 0.42]);
    s.add(LEATHER, new RoundedBoxGeometry(0.03, 0.07, 0.36, 2, 0.012).translate(at + x * (width / 2 - 0.002), hip - 0.055, sz + 0.42));
  }
  if (rear !== null) {
    const bench = Math.min(w * 1.75, 2 * wide(rear) - 0.12);
    for (const x of [-1, 1]) {
      const at = (x * bench) / 4;
      s.add(mat, laid(pad(bench / 2 + 0.01, 0.5, 0.15, 0.018, 4), [at, hip, rear - 0.35], 0.08)).add(mat, laid(pad(bench / 2 + 0.01, 0.58, 0.13, 0.028, 6), [at, hip + 0.3, rear], Math.PI / 2 - 0.25));
      if (cloth !== mat) s.add(cloth, laid(new RoundedBoxGeometry(bench * 0.25, 0.012, 0.42, 2, 0.005), [at, hip + 0.305, rear - 0.078], Math.PI / 2 - 0.25));
      s.add(mat, laid(pad(0.25, 0.12, 0.085, 0.008, 0, 0.035), [at, hip + 0.6, rear + 0.085], Math.PI / 2 - 0.2));
    }
    if (o.load) s.box(CARPET, [w * 1.8, 0.03, o.load - rear - 0.1], [0, hip + 0.1, (o.load + rear + 0.1) / 2]);
    else s.box(LEATHER, [w * 1.9, 0.02, Math.max(0.1, z1 - rear - 0.2)], [0, belt(rear) - 0.03, (z1 + rear) / 2]);
  } else s.box(race ? MAT.dullSteel : LEATHER, [w * 1.85, race ? 0.56 : 0.4, 0.05], [0, race ? floor + 0.28 : hip + 0.1, sz + 0.96], [0.2, 0, 0], 0.01, 1);

  // ---- roof, pillars and the frames of the windows from inside: the glasshouse once more, a finger's width smaller
  const { cabinCuts } = o;
  if (cabinCuts) {
    const middle = (z0 + z1) / 2;
    shell(s, {
      bend: (a, b, c) => {
        const [x, y, z] = k(a, b, c);
        return [x - Math.sign(a) * Math.min(Math.abs(x), 0.016), y - 0.016 * smooth(0.8, 1, b), z + Math.sign(middle - z) * 0.018 * (c === 0 || c === 1 ? 1 : 0)];
      },
      a: even(-1, 1, 8), b: even(0, 1, 5), c: even(0, 1, 16), mat: LINING,
      cuts: cabinCuts.filter((c) => !c.mat || c.mat instanceof CarGlass || c.mat === MAT.darkGlass).map((c) => ({ ...c, mat: null })), crease: 50,
    });
    const head = k(0, 0.94, 0);
    if (head[1] > sy + 0.3) {
      s.box(isOn('cabinLook') ? MAT.darkGlass : DIAL, [0.21, 0.052, 0.02], [0, head[1] - 0.055, head[2] + 0.055], [0.12, sx < 0 ? 0.25 : -0.25, 0], 0.01, 3).tube(LEATHER, [0, head[1] - 0.04, head[2] + 0.045], [0, head[1] - 0.004, head[2] + 0.02], 0.006, 6);
      if (!race && k(0, 1, 0.3)[1] > head[1]) for (const x of [-1, 1]) {
        const v = k(x * 0.48, 1, 0.07);
        s.box(LINING, [0.34, 0.012, 0.14], [v[0], v[1] - 0.032, v[2] + 0.05], [0.12, 0, 0]);
      }
    }
  }

  // ---- column, stalks and the wheel, its hub at `steering`
  s.tube(LEATHER, [sx, sy - 0.012, sz - 0.05], [sx, sy - 0.07, sz - 0.22], 0.036, 12, 0.042);
  if (!race) for (const x of [-1, 1]) s.tube(LEATHER, [sx + x * 0.03, sy - 0.02, sz - 0.075], [sx + x * 0.145, sy + 0.012, sz - 0.07], 0.0055, 8);
  const wheel = steeringWheel(t.wheel ?? (race ? 'sport' : 'airbag'), race);
  wheel.position.set(sx, sy, sz);
  wheel.rotation.x = -0.35;
  return new THREE.Group().add(wheel, still.build('steering_dials'));
}

function steeringWheel(kind: NonNullable<Trim['wheel']>, race: boolean): THREE.Group {
  const s = new Sketch();
  const [r, thick] = [race ? 0.17 : 0.185, kind === 'thin' ? 0.0105 : 0.0145];
  s.add(LEATHER, new THREE.TorusGeometry(r, thick, 9, 40));
  const spoke = (a: number, wide: number, m: THREE.Material, z = -0.012): void => void s.add(m, new RoundedBoxGeometry(r - 0.02, wide, 0.012, 2, 0.004).translate((r + 0.02) / 2, 0, z).rotateZ(a));
  if (kind === 'airbag') {
    for (const a of [0.05, Math.PI - 0.05]) spoke(a, 0.042, LEATHER);
    for (const a of [-1.15, Math.PI + 1.15]) spoke(a, 0.032, ALUMINIUM);
    s.box(LEATHER, [0.15, 0.115, 0.04], [0, -0.008, -0.004], undefined, 0.019, 4).box(MAT.bellows, [0.152, 0.0015, 0.03], [0, -0.03, 0.002]);
  } else {
    for (const a of kind === 'thin' ? [0.3, Math.PI - 0.3, -0.5, Math.PI + 0.5] : [0, Math.PI, -Math.PI / 2]) spoke(a, kind === 'thin' ? 0.024 : 0.03, kind === 'thin' ? LEATHER : ALUMINIUM);
    s.add(LEATHER, new THREE.CylinderGeometry(0.044, 0.052, 0.034, 24).rotateX(Math.PI / 2).translate(0, 0, -0.004)).add(ALUMINIUM, new THREE.TorusGeometry(0.044, 0.0022, 6, 24).translate(0, 0, 0.0125));
  }
  return s.build('steering_wheel');
}
