// Dressing for a picture only (`show(…, { photo: true })`): what one sees on real photographs of the square and what
// a playing machine need not carry. People in their ordinary winter clothes between the costumes, things in their
// hands, children on shoulders; scraps, cups and leaves on wet ground; bulbs, loudspeakers, cables, the press.
// Nothing here is made while playing: clothes are sewn only when somebody wears them.
import * as THREE from 'three';
import { compassToHeading } from '../../../core/coords';
import type { Reveller } from '../shared/crowd';
import { costume, type Costume } from '../shared/crowd/costumes';
import type { Move } from '../shared/crowd/moves';
import { ball, box, Sewing, tube } from '../shared/crowd/wear';
import type { Workshop } from '../shared/paint';
import { out, type Kit, type Place } from './kit';
import type { Route } from './route';
import { buildFlag } from './stands';

/** Both hands hold something small before the face. */
export const PHOTO_MOVES: Readonly<Record<string, Move>> = {
  snap: {
    clip: 'idle', seconds: 1,
    arms: (aim) => {
      for (const [side, k] of [['L', -1], ['R', 1]] as const) {
        aim(`${side}_UpperArm`, k * 0.32, -0.56, -0.7);
        aim(`${side}_Forearm`, k * -0.5, 0.95, -0.1);
      }
    },
  },
};

const DARK = '#1d1d20';
const KNOT = 44;
/** Knitted: ribs all round, pulled together at the top, a turned-up brim of the same wool. */
function wool(r: number, h: number, bulge: number): THREE.BufferGeometry {
  const rows = [[r, 0], [r * 1.03, h * 0.25], [r * (1 + bulge), h * 0.5], [r * 0.86, h * 0.8], [r * 0.5, h * 0.97], [0.004, h]].map(([a, b]) => new THREE.Vector2(a, b));
  const g = new THREE.LatheGeometry(new THREE.SplineCurve(rows).getPoints(12), KNOT * 2);
  const p = g.getAttribute('position');
  const shade = new Float32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const rib = Math.floor(i / 13) % 2 ? 1 : -1;
    shade[i] = 0.88 + 0.12 * rib;
    p.setXYZ(i, p.getX(i) * (1 + 0.012 * rib), p.getY(i), p.getZ(i) * (1 + 0.012 * rib));
  }
  g.computeVertexNormals();
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  return g;
}
const beanie = (): Sewing => new Sewing('head').add(wool(0.112, 0.15, 0.03), 'A', [0, 0.135, 0.02], [0.2, 0, 0], [0.96, 1, 1.08]).add(wool(0.119, 0.045, 0.02), 'A', [0, 0.128, 0.02], [0.2, 0, 0], [0.96, 1, 1.08]);
export const PHOTO_WEAR: Readonly<Record<string, () => Sewing>> = {
  beanie,
  bobble: () => beanie().add(ball(0.04, 9), 'B', [0, 0.305, 0.03]),
  shawl: () => new Sewing('chest').add(tube([[0.05, -0.2, -0.15], [0.06, 0.05, -0.14], [0.1, 0.15, -0.03], [0, 0.18, 0.07], [-0.1, 0.15, -0.03], [-0.02, 0.1, -0.13], [0.07, 0.12, -0.08]], 0.036, 26, 7), 'B'),
  rucksack: () => new Sewing('chest').add(ball(0.17, 12), 'B', [0, -0.08, 0.2], [0, 0, 0], [0.95, 1.3, 0.62]).add(ball(0.1, 9), 'B', [0, -0.15, 0.285], [0, 0, 0], [1.1, 0.9, 0.5]),
  satchel: () => new Sewing('hip').add(box(0.09, 0.22, 0.28), DARK, [0.23, 0, 0.04]).on('chest').add(tube([[0.17, -0.28, -0.1], [0, -0.02, -0.165], [-0.12, 0.15, -0.03], [-0.02, 0, 0.13], [0.16, -0.28, 0.1]], 0.012, 18, 5), DARK),
  // of the year: small, silver, with a screen at the back
  camera: () => new Sewing('head').add(box(0.098, 0.06, 0.026), '#b9bcc0', [0, 0.118, -0.2]).add(new THREE.CylinderGeometry(0.02, 0.022, 0.022, 12), '#77797d', [0.012, 0.118, -0.222], [Math.PI / 2, 0, 0]).add(box(0.05, 0.038, 0.002), '#8fb3cf', [0, 0.116, -0.186]),
  press: () => new Sewing('head').add(box(0.14, 0.1, 0.07), DARK, [0, 0.13, -0.19]).add(box(0.05, 0.035, 0.05), DARK, [0, 0.195, -0.19]).add(new THREE.CylinderGeometry(0.038, 0.043, 0.17, 14), DARK, [0, 0.125, -0.3], [Math.PI / 2, 0, 0]).add(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 14), '#2c2c31', [0, 0.125, -0.39], [Math.PI / 2, 0, 0]),
  phone: () => new Sewing('head').add(box(0.046, 0.088, 0.012), '#9aa0a8', [0, 0.17, -0.215], [0.15, 0, 0]).add(box(0.046, 0.08, 0.014), '#3b3f46', [0, 0.088, -0.205], [-0.15, 0, 0]),
  cup: () => new Sewing('right').add(new THREE.CylinderGeometry(0.038, 0.029, 0.1, 14), '#efece4', [0, 0.015, 0]).add(new THREE.CylinderGeometry(0.036, 0.036, 0.004, 14), '#5a2c12', [0, 0.058, 0]),
  bottle: () => new Sewing('right').add(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 12), '#4a2a14', [0, 0.02, 0]).add(new THREE.CylinderGeometry(0.013, 0.03, 0.07, 12), '#4a2a14', [0, 0.125, 0]).add(new THREE.CylinderGeometry(0.0325, 0.0325, 0.06, 12), '#d9cfae', [0, 0.015, 0]),
};

/** Colours of knitted things; the clothes under them are the figure's own. */
const KNIT = [['#23252c', '#7a1f22'], ['#6a2030', '#d8d2c4'], ['#2c3f5c', '#c8442f'], ['#77756f', '#2b2b2f'], ['#c9bfa8', '#6a5a48'], ['#3b4a34', '#c9a13a'], ['#b5262a', '#efece4']] as const;
const day = (wear: string[], perhaps: string[] = []): Costume => costume(KNIT, 'own', KNIT, 'own', wear, { perhaps });
export const PHOTO_COSTUMES: Readonly<Record<string, Costume>> = {
  day: day([], ['shawl', 'rucksack']),
  dayHat: day(['bobble', 'shawl'], ['satchel']),
  dayNose: day(['nose'], ['shawl']),
  dayCup: day(['cup'], ['shawl', 'nose']),
  dayBottle: day(['bottle'], ['beanie', 'nose', 'rucksack']),
  dayCamera: day(['camera'], ['shawl', 'beanie', 'satchel']),
  dayPhone: day(['phone'], ['shawl', 'nose']),
  child: day(['bobble', 'shawl'], ['nose']),
  press: costume([['#33373d', '#1d1d20'], ['#4c4a3c', '#1d1d20'], ['#2b3444', '#1d1d20']], 'plain', ['#2a2c32', '#1d1d20'], 'plain', ['press', 'satchel'], { perhaps: ['beanie'] }),
  medic: costume(['#df4a17', '#7a1512'], 'plain', ['#8f1d1b', '#e6e6e0'], 'plain', ['rucksack']),
};
const CROWD: readonly (readonly [string, string])[] = [['day', 'idle'], ['day', 'clap'], ['day', 'cheer'], ['dayHat', 'idle'], ['dayHat', 'clap'], ['dayNose', 'cheer'], ['dayNose', 'shout'], ['dayNose', 'idle'], ['dayCup', 'beer'], ['dayBottle', 'beer'], ['dayCamera', 'snap'], ['dayCamera', 'snap'], ['dayPhone', 'snap'], ['day', 'wave']];
/** Share of those who come as they are; on photographs it is about half. */
const ORDINARY = 0.5;

const HOODED: ReadonlySet<string> = new Set(['bunny', 'cow', 'tiger', 'mouse', 'frog', 'chick']);
const SHORT = ['man_senior', 'man_jacket', 'man_vest'] as const;

/** Changes the people from `first` on, who were packed on the square. */
export function dressPeople(people: Reveller[], first: number, random: () => number): void {
  const last = people.length;
  const child = (): string => (random() < 0.5 ? 'teen_schulle' : 'teen_mo');
  for (let i = first; i < last; i++) {
    const p = people[i]!;
    if (random() < ORDINARY) [p.costume, p.move] = CROWD[Math.floor(random() * CROWD.length)]!;
    // long hair would come through the hood
    if (HOODED.has(p.costume)) p.kind = SHORT[Math.floor(random() * SHORT.length)]!;
    p.size = (p.size ?? 1) * (0.95 + random() * 0.1);
    const lot = random();
    if (lot < 0.06) Object.assign(p, { kind: child(), size: 0.66 + random() * 0.16, move: random() < 0.5 ? 'cheer' : 'clap' });
    else if (lot < 0.078) {
      // a child on the shoulders
      Object.assign(p, { costume: 'dayHat', move: 'idle', kind: 'man_jacket', size: 1.02 });
      const at = out(p, p.heading, 0, 0.05);
      people.push({ ...at, y: p.y + 1.16, heading: p.heading, kind: child(), costume: 'child', move: random() < 0.6 ? 'sitClap' : 'sit', size: 0.6, chance: random() });
    } else if (lot < 0.17) {
      // two who talk to each other
      const q = people.slice(first, last).find((o) => o !== p && Math.hypot(o.x - p.x, o.z - p.z) < 0.85);
      if (q) {
        p.heading = Math.atan2(-(q.x - p.x), -(q.z - p.z)) + 0.3;
        q.heading = Math.atan2(-(p.x - q.x), -(p.z - q.z)) - 0.3;
        p.move = p.costume === 'dayCup' || p.costume === 'dayBottle' ? 'beer' : 'idle';
      }
    }
  }
}

// ---------------------------------------------------------------- the ground

let wet: THREE.MeshStandardMaterial | null = null;
/** Dark, shining places: trodden dirt, spilled beer, what is left of the rain. */
function wetness(random: () => number): THREE.MeshStandardMaterial {
  if (wet) return wet;
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  g.fillStyle = '#303030';
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 900; i++) {
    const [x, y, r] = [random() * 1024, random() * 1024, 4 + random() ** 3 * 90];
    const [grey, a] = [random() < 0.6 ? 255 : 0, 0.05 + random() * 0.22];
    const d = g.createRadialGradient(x, y, r * 0.2, x, y, r);
    d.addColorStop(0, `rgba(${grey},${grey},${grey},${a})`);
    d.addColorStop(0.75, `rgba(${grey},${grey},${grey},${a * 0.8})`);
    d.addColorStop(1, `rgba(${grey},${grey},${grey},0)`);
    g.fillStyle = d;
    g.save();
    g.translate(x, y);
    g.rotate(random() * 3);
    g.scale(1, 0.35 + random() * 0.6);
    g.translate(-x, -y);
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
    g.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  wet = new THREE.MeshStandardMaterial({ color: '#1b1813', alphaMap: map, transparent: true, opacity: 0.62, roughness: 0.16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  wet.name = 'carnival wet ground';
  return wet;
}

const SCRAPS = ['#c9262b', '#d9b024', '#2c78b8', '#3a8f48', '#d687a8', '#e8e4da', '#e8e4da', '#d47a24'];
const LEAVES = ['#8a5a22', '#6e4319', '#a5792c', '#7f6a2a'];

/** Wet places, scraps, streamers, cups, bottles, wrappers and leaves in a circle of `reach` metres; most of it near `at`. */
export function dressGround(kit: Kit, at: { x: number; z: number }, reach: number, leaves: number, random: () => number): void {
  const n = 2 * reach + 1;
  const base = new THREE.Vector3(at.x, kit.ground(at.x, at.z), at.z);
  const high = Array.from({ length: n * n }, (_, i) => kit.ground(at.x - reach + (i % n), at.z - reach + Math.floor(i / n)) - base.y);
  const floor = (x: number, z: number): number => {
    const [u, v] = [Math.min(n - 1.001, Math.max(0, x + reach)), Math.min(n - 1.001, Math.max(0, z + reach))];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const h = (a: number, b: number): number => high[b * n + a]!;
    return (h(i, j) * (1 - u + i) + h(i + 1, j) * (u - i)) * (1 - v + j) + (h(i, j + 1) * (1 - u + i) + h(i + 1, j + 1) * (u - i)) * (v - j);
  };
  const sheet = new THREE.PlaneGeometry(2 * reach, 2 * reach, n - 1, n - 1).rotateX(-Math.PI / 2);
  const [p, uv] = [sheet.getAttribute('position'), sheet.getAttribute('uv')];
  for (let i = 0; i < p.count; i++) {
    p.setY(i, floor(p.getX(i), p.getZ(i)) + 0.006);
    uv.setXY(i, p.getX(i) / 17, p.getZ(i) / 17);
  }
  sheet.computeVertexNormals();
  const m = new THREE.Mesh(sheet, wetness(random));
  m.name = 'wet ground';
  m.position.copy(base);
  m.userData.shadow = 'receive';
  kit.group.add(m);

  const w = kit.workshop();
  const [plain, thin] = [new THREE.PlaneGeometry(1, 1).toNonIndexed(), new THREE.PlaneGeometry(1, 1, 5, 1)];
  const spot = (): [number, number] => {
    const [r, t] = [reach * random() ** 0.8, random() * 2 * Math.PI];
    return [Math.cos(t) * r, Math.sin(t) * r];
  };
  const pick = (list: readonly string[]): string => list[Math.floor(random() * list.length)]!;
  const flat = (x: number, z: number, wide: number, long: number, paint: string, tilt = 0.25): void =>
    void w.add(plain, paint, [x, floor(x, z) + 0.014, z], [-Math.PI / 2 + (random() - 0.5) * tilt, (random() - 0.5) * tilt, random() * 6.3], [wide, long, 1]);
  for (let i = 0; i < 26000; i++) {
    const [x, z] = spot();
    // the wind has swept it together in drifts
    if (random() > 0.35 + 0.65 * Math.max(0, Math.sin(x * 1.3 + 2 * Math.sin(z * 0.7)) * Math.sin(z * 1.1 + x * 0.4))) continue;
    flat(x, z, 0.022 + random() * 0.02, 0.022 + random() * 0.026, pick(SCRAPS));
  }
  for (let i = 0; i < leaves; i++) {
    const [x, z] = spot();
    flat(x, z, 0.05 + random() * 0.05, 0.06 + random() * 0.05, pick(LEAVES), 0.7);
  }
  for (let i = 0; i < 260; i++) {
    // streamers, trodden flat in loops
    const [x, z] = spot();
    const [g, q, turns] = [thin.clone().toNonIndexed(), random() * 6.3, 2 + random() * 5];
    const v = g.getAttribute('position');
    for (let k = 0; k < v.count; k++) {
      const [t, side] = [v.getX(k) + 0.5, v.getY(k) * 0.012];
      const r = 0.05 + t * 0.12 + side;
      v.setXYZ(k, Math.cos(q + t * turns) * r + t * 0.35, 0.004 + 0.01 * Math.abs(Math.sin(t * 9)), Math.sin(q + t * turns) * r);
    }
    g.computeVertexNormals();
    w.add(g, pick(SCRAPS), [x, floor(x, z) + 0.012, z]);
  }
  for (let i = 0; i < 520; i++) {
    const [x, z] = spot();
    const [y, turn, what] = [floor(x, z), random() * 6.3, random()];
    if (what < 0.4) w.add(new THREE.CylinderGeometry(0.038, 0.028, 0.1, 10, 1, true), '#e6e2d6', [x, y + 0.036, z], [Math.PI / 2, 0, turn], [1, 1, 0.7 + random() * 0.3]);
    else if (what < 0.52) w.add(new THREE.LatheGeometry([[0, 0], [0.031, 0.002], [0.031, 0.14], [0.013, 0.19], [0.013, 0.235], [0, 0.235]].map(([a, b]) => new THREE.Vector2(a, b)), 10), '#3f2512', [x, y + 0.031, z], [Math.PI / 2, 0, turn]);
    else if (what < 0.75) flat(x, z, 0.1, 0.148, pick(['#e9e4d4', '#e2c23c', '#d9d4c8']), 0.12);
    else {
      // a sweet nobody has picked up
      const c = pick(SCRAPS);
      w.add(new THREE.SphereGeometry(0.016, 8, 6), c, [x, y + 0.02, z], [0, turn, 0], [1.5, 1, 1]);
      for (const k of [-1, 1]) w.add(new THREE.ConeGeometry(0.014, 0.022, 5), c, [x + k * 0.03 * Math.cos(turn), y + 0.02, z - k * 0.03 * Math.sin(turn)], [0, turn, (k * Math.PI) / 2]);
    }
  }
  kit.mesh(w, 'on the ground', base);
}

// ---------------------------------------------------------------- things

/** Black cable with clear bulbs between two places, as hung over the square in the season. */
export function bulbs(w: Workshop, a: readonly number[], b: readonly number[], sag: number): void {
  const n = Math.max(6, Math.round(Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) / 0.9));
  const at = (t: number): number[] => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t - 4 * sag * t * (1 - t), a[2]! + (b[2]! - a[2]!) * t];
  for (let i = 0; i < n; i++) {
    const p = at((i + 0.5) / n);
    w.rod(at(i / n), at((i + 1) / n), 0.011, '#17171a', 4);
    w.add(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 8), '#17171a', [p[0]!, p[1]! - 0.035, p[2]!]);
    w.add(new THREE.SphereGeometry(0.038, 12, 9), '#f4ecd2', [p[0]!, p[1]! - 0.095, p[2]!], [0, 0, 0], [1, 1.2, 1]);
  }
}

/** Two loudspeakers on a mast of three tubes, sandbags at its foot, cable hanging down. Looks towards −z. */
export function speakerMast(w: Workshop, high: number): void {
  const [tubeAt, zinc] = [[[-0.14, -0.1], [0.14, -0.1], [0, 0.14]] as const, '#a7abb0'];
  for (const [x, z] of tubeAt) w.rod([x, 0, z], [x, high, z], 0.024, zinc, 8);
  for (let y = 0.15, i = 0; y < high - 0.3; y += 0.36, i++) for (let k = 0; k < 3; k++) {
    const [p, q] = [tubeAt[k]!, tubeAt[(k + 1) % 3]!];
    w.rod([p[0], y + (i % 2 ? 0.36 : 0), p[1]], [q[0], y + (i % 2 ? 0 : 0.36), q[1]], 0.01, zinc, 5);
  }
  for (const k of [-1, 1]) {
    const [x, y] = [k * 0.42, high - 0.35];
    w.box(0.52, 0.86, 0.46, '#1b1b1e', [x, y, -0.12], [-0.2, k * -0.35, 0]);
    w.box(0.47, 0.8, 0.02, '#303035', [x + k * 0.082, y + 0.045, -0.34], [-0.2, k * -0.35, 0]);
    w.rod([x, y - 0.4, 0.05], [k * 0.05, high - 1.6, 0.16], 0.012, '#141416', 5);
  }
  w.rod([0.03, high - 1.6, 0.17], [0.03, 0.02, 0.17], 0.016, '#141416', 5);
  for (let i = 0; i < 5; i++) w.add(new THREE.SphereGeometry(0.2, 10, 7), '#6b6a58', [Math.sin(i * 1.26) * 0.42, 0.08, Math.cos(i * 1.26) * 0.42], [0, i * 1.26, 0], [1.2, 0.42, 0.75]);
}

/** Flight cases, beer crates and a cable drum, as they stand behind every stage. */
export function crates(w: Workshop, random: () => number): void {
  for (let i = 0; i < 3; i++) {
    const [x, h] = [i * 0.95 - 0.95, 0.55 + (i % 2) * 0.35];
    w.box(0.85, h, 0.62, '#232428', [x, h / 2 + 0.08, 0]);
    for (const y of [0.1, h + 0.06]) for (const z of [-0.31, 0.31]) w.box(0.87, 0.03, 0.03, '#a9adb0', [x, y, z]);
  }
  for (let i = 0; i < 7; i++) {
    const [x, y, z] = [-0.9 + (i % 3) * 0.46, 0.15 + Math.floor(i / 3) * 0.3, -0.85 + random() * 0.05];
    w.box(0.4, 0.27, 0.3, ['#b32a22', '#7a4a20', '#b32a22'][i % 3]!, [x, y, z]);
    for (let k = 0; k < 6; k++) w.add(new THREE.CylinderGeometry(0.013, 0.013, 0.06, 7), '#3f2512', [x - 0.12 + (k % 3) * 0.12, y + 0.16, z - 0.07 + Math.floor(k / 3) * 0.14]);
  }
}

/** A cable across the way under a yellow and black ramp, `wide` metres along x. */
export function cableRamp(w: Workshop, wide: number): void {
  const n = Math.round(wide / 0.9);
  for (let i = 0; i < n; i++) {
    const x = -wide / 2 + (i + 0.5) * 0.9;
    w.box(0.88, 0.05, 0.16, '#d9b21c', [x, 0.03, 0]);
    for (const k of [-1, 1]) w.box(0.88, 0.02, 0.22, '#1d1d20', [x, 0.018, k * 0.17], [k * 0.13, 0, 0]);
  }
}

const place = (kit: Kit, w: Workshop, base: THREE.Vector3, at: { x: number; z: number }, heading: number): Workshop => w.place(at.x - base.x, kit.ground(at.x, at.z) - base.y, at.z - base.z, heading);

/** What stands round the pot. `sides` = where the masts are: the crowd leaves these places free. */
export function dressOpening(kit: Kit, pot: Place, masts: readonly Place[], random: () => number): void {
  const base = new THREE.Vector3(pot.x, kit.ground(pot.x, pot.z), pot.z);
  const w = kit.workshop();
  for (const m of masts) speakerMast(place(kit, w, base, m, compassToHeading(m.to)), 5.2);
  const h = compassToHeading(pot.to);
  crates(place(kit, w, base, out(pot, h, 1.2, 4.1), h + 0.2), random);
  for (const [x, z] of [[-7.4, 1.5], [-9.6, 2.4], [7.4, 1.5]] as const) buildFlag(place(kit, w, base, out(pot, h, x, z), h), 7.2, '#b5191d', '#ece8dd');
  w.place(0, 0, 0);
  for (const [a, b] of [[[-22, 8.6, -14], [16, 8.2, 12]], [[-19, 8.4, 12], [17, 8.8, -13]], [[-24, 8.2, 0], [20, 8.6, -3]]] as const) bulbs(w, a, b, 1.3);
  kit.mesh(w, 'round the pot', base);
}

/** Press, stewards and first aid along the way, masts, flags, a cable ramp; `metre` = the grandstand. */
export function dressParade(kit: Kit, route: Route, metre: number, half: number, people: Reveller[], random: () => number): void {
  const m0 = route.at(metre, 0);
  const base = new THREE.Vector3(m0.x, kit.ground(m0.x, m0.z), m0.z);
  const w = kit.workshop();
  const stands = (m: number, side: number, kind: string, dressed: string, move: string, towards = 5): void => {
    const [p, q] = [route.at(metre + m, side * (half - 0.45)), route.at(metre + m - towards, 0)];
    const y = kit.room(p.x, p.z);
    if (y !== null) people.push({ x: p.x, z: p.z, y, heading: Math.atan2(-(q.x - p.x), -(q.z - p.z)), kind, costume: dressed, move, chance: random() });
  };
  for (const [i, m] of [-9, -2.6, -1.7, 4.4, 9.5].entries()) stands(m, i % 2 ? -1 : 1, i % 3 ? 'man_jacket' : 'woman_leather', 'press', 'snap');
  // at the barrier, with a task: stewards ask people to keep back, the two of the first aid talk to each other
  const facing = (m: number, off: number, kind: string, dressed: string, move: string, to: readonly [number, number]): void => {
    const [p, q] = [route.at(metre + m, -off), route.at(metre + to[0], -to[1])];
    const y = kit.room(p.x, p.z);
    if (y !== null) people.push({ x: p.x, z: p.z, y, heading: Math.atan2(-(q.x - p.x), -(q.z - p.z)), kind, costume: dressed, move, chance: random() });
  };
  for (const [m, move] of [[-14, 'speak'], [-5.5, 'speak'], [5.5, 'clap'], [16, 'speak']] as const) facing(m, half - 0.5, 'man_denim', 'steward', move, [m + 0.4, half + 2]);
  facing(11, half - 0.4, 'man_vest', 'medic', 'speak', [11.9, half - 0.55]);
  facing(11.9, half - 0.55, 'woman_cardigan', 'medic', 'idle', [11, half - 0.4]);
  for (const [m, side] of [[-12, 1], [18, 1]] as const) {
    const p = route.at(metre + m, side * (half + 0.55));
    if (kit.room(p.x, p.z) !== null) speakerMast(place(kit, w, base, p, p.heading + (side * Math.PI) / 2), 4.6);
  }
  const over = route.at(metre + 3.2, 0);
  cableRamp(place(kit, w, base, over, over.heading), half * 2);
  for (const m of [-17, -8, 10, 21]) {
    const p = route.at(metre + m, half + 1.1);
    if (kit.room(p.x, p.z) !== null) buildFlag(place(kit, w, base, p, p.heading), 7.5, '#b5191d', '#ece8dd');
  }
  w.place(0, 0, 0);
  for (const [a, b] of [[-16, 10], [2, -14], [16, 4]] as const) {
    const [p, q] = [route.at(metre + a, -half - 7), route.at(metre + b, half + 7)];
    bulbs(w, [p.x - base.x, 8.4, p.z - base.z], [q.x - base.x, 8.1, q.z - base.z], 1);
  }
  kit.mesh(w, 'along the way', base);
}
