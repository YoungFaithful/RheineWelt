// What tree pits look like (place.ts): earth that bulges towards the trunk, an edge of stones or steel or a cast grating,
// and the bent hoops. Drawn with the material of the garden things, so there is no new shader program. No files.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Placed } from '../catalogue';
import { Of, Shape, thingsMaterial } from '../gardens/look';
import type { LayerItem, LayerModel } from '../layer';
import { HOOP, isRound, type Pit, type PitKind } from './place';

/** The openings are modelled with this half size and stretched to theirs. */
const HALF = 0.85;
/** So far edging stones go into the ground: on a slope no gap shows below them. */
const DEEP = 0.2;
const NEAR = 26;
const FAR = 95;
const SOIL = new THREE.Color(0x33261a);

/** Earth with crumbs, from edge to edge, square or `round`; `high`: how far it bulges in the middle. */
function soil(full: boolean, round: boolean, high: number): THREE.BufferGeometry {
  const n = full ? 9 : 2;
  const g = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, n, n).rotateX(-Math.PI / 2);
  const p = g.getAttribute('position');
  const colour = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    let [x, z] = [p.getX(i) / HALF, p.getZ(i) / HALF];
    if (round) [x, z] = [x * Math.sqrt(1 - (z * z) / 2), z * Math.sqrt(1 - (x * x) / 2)]; // the square's grid on a disc
    const r = Math.min(1, Math.hypot(x, z));
    const chance = (k: number): number => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
    p.setXYZ(i, x * HALF, 0.022 + high * (1 - r * r) + (full && r < 0.95 ? 0.014 * chance(1) : 0), z * HALF);
    const light = 0.75 + 0.5 * chance(2);
    colour.set([SOIL.r * light, SOIL.g * light, SOIL.b * light * (0.9 + 0.2 * chance(3))], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  const flat = g.toNonIndexed();
  flat.deleteAttribute('uv');
  flat.computeVertexNormals();
  flat.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(flat.getAttribute('position').count), 1));
  return flat;
}

/** A heap of earth with an uneven rim; the skirt goes deep, for steps and slopes. */
function heapOf(full: boolean): THREE.BufferGeometry {
  const sides = full ? 20 : 9;
  const rows: [r: number, y: number][] = [[1.12, -0.3], [1, 0.012], [0.8, 0.05], [0.45, 0.085], [0, 0.1]];
  const at: number[] = [];
  const colour: number[] = [];
  const point = (k: number, i: number): void => {
    const a = ((i % sides) / sides) * Math.PI * 2;
    const [r, y] = rows[k]!;
    const wide = HALF * r * (1 + 0.07 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 7));
    at.push(Math.cos(a) * wide, y + (k === 2 || k === 3 ? 0.012 * Math.sin(a * 5 + k * 2) : 0), Math.sin(a) * wide);
    const light = 0.85 + 0.2 * Math.sin(i * 7.3 + k * 4.1);
    colour.push(SOIL.r * light, SOIL.g * light, SOIL.b * light);
  };
  for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < sides; i++) {
    for (const [a, b] of [[k, i], [k + 1, i], [k, i + 1]] as const) point(a, b);
    if (k + 2 < rows.length) for (const [a, b] of [[k, i + 1], [k + 1, i], [k + 1, i + 1]] as const) point(a, b);
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(at, 3)).setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  g.computeVertexNormals();
  return g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(at.length / 3), 1));
}

const FRAMES: Record<Exclude<PitKind, 'heap'>, (g: Shape) => void> = {
  stone(g) {
    const n = g.full ? 7 : 1;
    const long = (2 * HALF + 0.1) / n;
    for (let side = 0; side < 4; side++) for (let i = 0; i < n; i++) {
      const [along, off] = [-HALF - 0.05 + (i + 0.5) * long + (side % 2 ? 0.05 : -0.05), (side < 2 ? 1 : -1) * HALF];
      const h = 0.05 + (g.full ? 0.012 * Math.sin(i * 4.1 + side * 2.3) : 0);
      const [x, z] = side % 2 ? [off, along] : [along, off];
      const tone = g.full ? 0xffffff - 0x101010 * ((i * 5 + side * 3) % 4) : 0xe8e8e8;
      g.box(x, -DEEP, z, side % 2 ? 0.1 : long - 0.012, DEEP + h, side % 2 ? long - 0.012 : 0.1, tone, Of.paint);
    }
  },
  ring(g) {
    const n = g.full ? 22 : 12;
    const long = (2 * Math.PI * (HALF + 0.05)) / n;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      const tone = g.full ? 0xffffff - 0x101010 * ((i * 7) % 4) : 0xe8e8e8;
      g.box(Math.cos(a) * HALF, -DEEP, Math.sin(a) * HALF, 0.1, DEEP + 0.05 + (g.full ? 0.008 * Math.sin(i * 5.3) : 0), long - (g.full ? 0.012 : 0), tone, Of.paint, [0, -a, 0]);
    }
  },
  steel(g) {
    for (const s of [-1, 1]) {
      g.box(s * HALF, -0.05, 0, 0.014, 0.12, 2 * HALF + 0.014, 0xffffff, Of.paint);
      g.box(0, -0.05, s * HALF, 2 * HALF, 0.12, 0.014, 0xffffff, Of.paint);
    }
  },
  grate(g) {
    const [y, h, hole] = [0.004, 0.026, 0.4];
    for (const s of [-1, 1]) {
      g.box(s * (HALF - 0.03), y, 0, 0.06, h + 0.004, 2 * HALF, 0xffffff, Of.paint);
      g.box(0, y, s * (HALF - 0.03), 2 * HALF, h + 0.004, 0.06, 0xffffff, Of.paint);
      // round the trunk it is open
      g.box(s * hole, y, 0, 0.05, h, 2 * hole, 0xffffff, Of.paint);
      g.box(0, y, s * hole, 2 * hole, h, 0.05, 0xffffff, Of.paint);
    }
    const n = g.full ? 19 : 6;
    const wide = ((2 * HALF) / n) * 0.58;
    for (let i = 0; i < n; i++) {
      const x = -HALF + ((i + 0.5) / n) * 2 * HALF;
      if (Math.abs(x) > hole) g.box(x, y, 0, wide, h - 0.003, 2 * HALF - 0.1, 0xffffff, Of.paint);
      else for (const s of [-1, 1]) g.box(x, y, (s * (HALF + hole)) / 2, wide, h - 0.003, HALF - hole, 0xffffff, Of.paint);
    }
    if (g.full) for (const z of [-0.62, 0.62]) g.box(0, y, z, 2 * HALF - 0.1, h - 0.001, 0.035, 0xffffff, Of.paint);
  },
  disc(g) {
    const [y, h, hole] = [0.004, 0.026, 0.4];
    const n = g.full ? 32 : 12;
    // three rings, and bars between them that leave slots
    for (const [r, wide] of [[HALF - 0.03, 0.06], [(HALF + hole) / 2, 0.035], [hole, 0.05]] as const) {
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n) * Math.PI * 2;
        g.box(Math.cos(a) * r, y, Math.sin(a) * r, wide, h + (r > 0.7 ? 0.004 : 0), 2 * (r + wide / 2) * Math.tan(Math.PI / n), 0xffffff, Of.paint, [0, -a, 0]);
      }
    }
    const bars = g.full ? 40 : 14;
    for (let i = 0; i < bars; i++) {
      const a = (i / bars) * Math.PI * 2;
      g.box((Math.cos(a) * (HALF + hole)) / 2, y, (Math.sin(a) * (HALF + hole)) / 2, HALF - hole, h - 0.003, ((Math.PI * (HALF + hole)) / bars) * 0.5, 0xffffff, Of.paint, [0, -a, 0]);
    }
  },
};

/** A tube bent twice, its feet in the ground. */
function hoop(g: Shape): void {
  const [w, h, d] = HOOP.size;
  const r = d / 2;
  const bend = 0.13;
  const [side, top] = [w / 2 - r, h - r];
  const points = [new THREE.Vector3(-side, -0.12, 0), new THREE.Vector3(-side, top - bend, 0)];
  const n = g.full ? 5 : 2;
  for (let i = 1; i <= n; i++) points.push(new THREE.Vector3(-side + bend * (1 - Math.cos((i / n) * (Math.PI / 2))), top - bend + bend * Math.sin((i / n) * (Math.PI / 2)), 0));
  const half = points.length;
  for (let i = half - 1; i >= 0; i--) points.push(new THREE.Vector3(-points[i]!.x, points[i]!.y, 0));
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    if (a.distanceTo(b) > 1e-4) g.bar([a.x, a.y, 0], [b.x, b.y, 0], r, 0xffffff, Of.paint);
  }
}

export function pitModels(): Map<string, LayerModel> {
  const material = thingsMaterial();
  material.name = 'tree pits';
  // it lies on the paving, not in it
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -6;
  const make = (full: boolean, more: THREE.BufferGeometry[], shape: (g: Shape) => void): THREE.BufferGeometry => {
    const s = new Shape(full);
    shape(s);
    const g = mergeGeometries([...more, s.done()]);
    g.computeBoundingSphere();
    return g;
  };
  const models = new Map<string, LayerModel>();
  for (const kind of Object.keys(FRAMES) as (keyof typeof FRAMES)[]) {
    const level = (full: boolean) => ({ parts: [{ geometry: make(full, [soil(full, isRound(kind), kind === 'grate' || kind === 'disc' ? -0.01 : 0.045)], FRAMES[kind]), material }], to: full ? NEAR : FAR, shadow: 'receive' as const });
    models.set(`pit-${kind}`, { levels: [level(true), level(false)], radius: 1.5 });
  }
  models.set('pit-heap', { levels: [true, false].map((full) => ({ parts: [{ geometry: heapOf(full), material }], to: full ? NEAR : FAR, shadow: 'receive' as const })), radius: 1 });
  models.set(HOOP.model, { levels: [true, false].map((full) => ({ parts: [{ geometry: make(full, [], hoop), material }], to: full ? NEAR : FAR, shadow: 'both' as const })), radius: 0.75 });
  return models;
}

/** Stones, steel edges, gratings and hoops as streets have them, sRGB. */
const TONES: Record<PitKind | 'hoop', readonly string[]> = {
  stone: ['#9b9890', '#8a8880', '#a39c8e', '#7f7c78'],
  steel: ['#6b4a35', '#777a7a', '#5a4334'],
  grate: ['#3a3836', '#4a3a30', '#33363a'],
  ring: ['#9b9890', '#8a8880', '#a39c8e', '#7f7c78'],
  disc: ['#3a3836', '#4a3a30', '#33363a'],
  heap: ['#ffffff'],
  hoop: ['#9da1a2', '#8f9495', '#2f4a3a', '#33363a', '#a4a7a6'],
};
const toneOf = (kind: PitKind | 'hoop', tone: number): THREE.Color => {
  const list = TONES[kind];
  return new THREE.Color(list[Math.min(list.length - 1, Math.floor(tone * list.length))]!);
};

export function* pitItems(pits: readonly Pit[], hoops: readonly Placed[], matrixOf: (o: Placed, lift?: number) => THREE.Matrix4, lift: (x: number, z: number) => number): Generator<LayerItem> {
  const tones = new Map<string, number>();
  for (const p of pits) {
    const name = `${p.tree.x.toFixed(2)} ${p.tree.z.toFixed(2)}`;
    tones.set(name, p.tone);
    const c = toneOf(p.kind, p.tone);
    const matrix = matrixOf({ id: '', model: '', x: p.x, y: p.y, z: p.z, rotation: p.rotation, pitch: p.pitch, roll: p.roll }, lift(p.x, p.z)).scale(new THREE.Vector3(p.hx / HALF, 1, p.hz / HALF));
    yield { id: `pit ${name}`, model: `pit-${p.kind}`, matrix, data: [c.r, c.g, c.b, 0.3] };
  }
  for (const o of hoops) {
    const c = toneOf('hoop', tones.get(o.id.slice(5, -2)) ?? 0);
    yield { id: o.id, model: o.model, matrix: matrixOf(o, lift(o.x, o.z)), data: [c.r, c.g, c.b, 0.2] };
  }
}
