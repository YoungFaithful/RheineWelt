// The opening: the mustard pot the jester comes out of, on a wagon, and the stage of the societies under an arch of
// balloons. Both face −z; the origin is on the ground in the middle.
import * as THREE from 'three';
import type { Workshop } from '../shared/paint';

/** The pot is papier-mâché, wider than high; it stands on a wagon of its own. */
export const POT = { size: 1.42, cart: { wide: 5.6, deep: 4.8, high: 1.45 } } as const;
/** Where the jester's feet are, over the ground. */
export const POT_FLOOR = POT.cart.high + POT.size * 1.42;
export const STAGE = { wide: 8.4, deep: 5, high: 1.25 } as const;

const RED = '#a81214';
const CREAM = '#e2dccb';
const STONE = '#c4b9a2';
const BLUE = '#27457f';
const MUSTARD = '#d9a412';

export interface StageText {
  banner: string;
  pot: string;
  potSmall: string;
  front: string;
}

/** Striped cloth round a platform. */
function skirt(w: Workshop, wide: number, deep: number, high: number, a: string, b: string): void {
  const stripe = 0.4;
  for (const [long, turn, off] of [[wide, 0, -deep / 2], [wide, 0, deep / 2], [deep, Math.PI / 2, wide / 2], [deep, Math.PI / 2, -wide / 2]] as const) {
    const n = Math.round(long / stripe);
    for (let i = 0; i < n; i++) {
      const at = -long / 2 + ((i + 0.5) * long) / n;
      w.box((long / n) * 0.99, high, 0.03 + (i % 2) * 0.02, i % 2 ? a : b, turn ? [off + Math.sign(off) * 0.02, high / 2, at] : [at, high / 2, off + Math.sign(off) * 0.02], [0, turn, 0]);
    }
  }
}

/** Balloons in a twisted row along a line of places. */
export function balloons(w: Workshop, line: readonly (readonly number[])[], colours: readonly string[], size = 0.17): void {
  const curve = new THREE.CatmullRomCurve3(line.map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, 'catmullrom', 0.1);
  const n = Math.round(curve.getLength() / (size * 1.05));
  const [side, up] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i <= n; i++) {
    const [p, t] = [curve.getPointAt(i / n), curve.getTangentAt(i / n)];
    side.set(-t.z, 0, t.x);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    side.normalize();
    up.crossVectors(side, t);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * 2 * Math.PI + i * 0.42;
      const q = p.clone().addScaledVector(side, Math.cos(a) * size * 0.95).addScaledVector(up, Math.sin(a) * size * 0.95);
      w.add(new THREE.SphereGeometry(size, 7, 5), colours[k % colours.length]!, q.toArray(), [0, 0, 0], [1, 1.12, 1]);
    }
  }
}

export function buildStage(w: Workshop, text: StageText): void {
  const { wide, deep, high } = STAGE;
  w.box(wide, 0.12, deep, '#6b5038', [0, high - 0.06, 0]);
  skirt(w, wide, deep, high, RED, CREAM);
  const top = high + 4.1;
  for (const x of [-wide / 2, wide / 2]) for (const z of [-deep / 2, deep / 2]) for (const [dx, dz] of [[-0.12, -0.12], [0.12, -0.12], [0, 0.12]] as const) w.rod([x + dx, 0, z + dz], [x + dx, top, z + dz], 0.022, '#a9adb0', 5);
  w.box(wide + 0.4, 0.08, deep + 0.4, '#4a1012', [0, top, 0]);
  // folds of the red cloth behind
  for (let i = 0; i < 28; i++) w.add(new THREE.CylinderGeometry(0.17, 0.17, top - high, 8, 1, true), '#9c1418', [-wide / 2 + 0.15 + (i * (wide - 0.3)) / 27, (top + high) / 2, deep / 2 - 0.12]);
  w.sign({ text: text.banner, ink: '#f7d23a', ground: RED, wide: 7, frame: CREAM, edge: '#5a0d0d' }, 1.05, [0, top - 0.95, deep / 2 - 0.34], [0, Math.PI, 0]);
  balloons(w, [[-wide / 2, 0.3, -deep / 2 - 0.2], [-wide / 2, top - 0.1, -deep / 2 - 0.2], [wide / 2, top - 0.1, -deep / 2 - 0.2], [wide / 2, 0.3, -deep / 2 - 0.2]], ['#d3171c', '#d3171c', '#f1ede4', '#f1ede4']);
  for (const k of [-1, 1]) for (let i = 0; i < 2; i++) {
    w.box(0.7, 0.9, 0.6, '#232326', [k * (wide / 2 - 0.65), high + 0.46 + i * 0.92, -deep / 2 + 0.5]);
    w.add(new THREE.CylinderGeometry(0.26, 0.26, 0.04, 18), '#3b3b40', [k * (wide / 2 - 0.65), high + 0.38 + i * 0.92, -deep / 2 + 0.19], [Math.PI / 2, 0, 0]);
  }
}

/** Salt-glazed stoneware with blue bands, as mustard is sold in there, only larger. */
export function buildPot(w: Workshop, text: StageText): void {
  const { wide, deep, high } = POT.cart;
  w.box(wide, 0.12, deep, '#7b5a3a', [0, high - 0.06, 0]);
  skirt(w, wide, deep, high, '#2c5fa8', CREAM);
  w.sign({ text: text.front, ink: '#f7d23a', ground: RED, wide: 6, frame: CREAM, edge: '#5a0d0d' }, 0.8, [0, 0.72, -deep / 2 - 0.09], [0, Math.PI, 0]);
  for (const k of [-1, 1]) w.sign({ text: text.front, ink: '#f7d23a', ground: RED, wide: 6, frame: CREAM, edge: '#5a0d0d' }, 0.7, [k * (wide / 2 + 0.09), 0.72, 0], [0, (k * Math.PI) / 2, 0]);
  balloons(w, [[-wide / 2, high + 0.12, deep / 2], [-wide / 2, high + 0.12, -deep / 2], [wide / 2, high + 0.12, -deep / 2], [wide / 2, high + 0.12, deep / 2]], ['#d3171c', '#f1ede4', '#f0c419', '#f1ede4'], 0.13);
  // the round yellow board at its side
  w.add(new THREE.CylinderGeometry(0.7, 0.7, 0.07, 36), '#e9a81c', [-3.35, high + 1.2, -deep / 2 + 0.25], [Math.PI / 2, 0, 0]);
  w.add(new THREE.TorusGeometry(0.7, 0.04, 8, 40), '#7a4a16', [-3.35, high + 1.2, -deep / 2 + 0.22]);
  w.sign({ text: text.front.replace(/ (?=[A-Z])/g, '\n'), ink: '#1d1a18', ground: '#e9a81c', wide: 1.35, font: '700 1em "Comic Sans MS", "Marker Felt", cursive' }, 0.78, [-3.35, high + 1.2, -deep / 2 + 0.2], [0, Math.PI, 0]);
  w.rod([-3.35, 0, -deep / 2 + 0.3], [-3.35, high + 0.6, -deep / 2 + 0.3], 0.045, '#7a4a16', 8);
  const was = w.at.clone();
  w.at.multiply(new THREE.Matrix4().makeTranslation(0, high, 0)).multiply(new THREE.Matrix4().makeScale(POT.size, POT.size * 0.86, POT.size));
  const [h, lip] = [2.15, 0.98];
  const line = [[0.98, 0], [1.1, 0.04], [1.2, 0.22], [1.24, 0.5], [1.24, 1.42], [1.19, 1.62], [1.06, 1.78], [1.0, 1.88], [1.02, 1.95], [1.13, 2.02], [1.14, 2.1], [1.08, h], [lip, h - 0.03], [0.94, h - 0.2], [0.9, h - 0.62]].map(([r, y]) => new THREE.Vector2(r, y));
  const fine = new THREE.SplineCurve(line).getPoints(64);
  w.add(new THREE.LatheGeometry(fine, 48), (_, y) => {
    if (y > 1.46 && y < 1.55) return BLUE;
    if ((y > 0.3 && y < 0.4) || (y > 0.44 && y < 0.47)) return BLUE;
    if (y > 2.0 && y < 2.07) return BLUE;
    return y > 1.6 ? '#c5c3b8' : STONE;
  });
  w.label({ text: text.pot, ink: BLUE, ground: STONE, font: '900 1em Georgia, "Times New Roman", serif', wide: 4.2 }, 1.262, 0.56, [0, 1.06, 0], Math.PI);
  w.label({ text: text.pot, ink: BLUE, ground: STONE, font: '900 1em Georgia, "Times New Roman", serif', wide: 4.2 }, 1.262, 0.56, [0, 1.06, 0], 0);
  w.label({ text: text.potSmall, ink: BLUE, ground: STONE, font: 'italic 700 1em Georgia, "Times New Roman", serif', wide: 9 }, 1.262, 0.24, [0, 0.62, 0], Math.PI);
  // ears to lift it by
  for (const k of [-1, 1]) w.add(new THREE.TorusGeometry(0.25, 0.075, 10, 20), STONE, [k * 1.24, 1.5, 0], [0, 0, 0], [0.85, 1.1, 1]);
  // mustard: full to below the lip, and running over it
  w.add(new THREE.CircleGeometry(0.93, 40), MUSTARD, [0, h - 0.24, 0], [-Math.PI / 2, 0, 0]);
  w.add(new THREE.TorusGeometry(1.06, 0.07, 8, 48), MUSTARD, [0, h - 0.02, 0], [Math.PI / 2, 0, 0], [1, 1, 0.55]);
  // each run follows the wall: over the lip, into the neck, out over the shoulder
  const wall = fine.slice(0, fine.findIndex((q) => q.y >= h - 0.01));
  const out = (y: number): number => {
    const i = Math.max(1, wall.findIndex((q) => q.y >= y));
    const [p, q] = [wall[i - 1]!, wall[i]!];
    return p.x + ((q.x - p.x) * (y - p.y)) / Math.max(1e-4, q.y - p.y);
  };
  for (let i = 0; i < 15; i++) {
    const [t, long, thick] = [i * 0.42 + 0.13 * Math.sin(i * 5), 0.12 + ((i * 37) % 10) ** 1.5 * 0.016, 0.05 + ((i * 13) % 5) * 0.011];
    const way = Array.from({ length: 12 }, (_, k) => {
      const y = h - 0.03 - (long * k) / 11;
      return new THREE.Vector3(Math.sin(t + 0.006 * Math.sin(k * 0.5 + i)) * (out(y) - 0.012), y, Math.cos(t + 0.006 * Math.sin(k * 0.5 + i)) * (out(y) - 0.012));
    });
    // broad where it comes over the lip, thinner on its way down
    const run = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(way), 22, thick, 10);
    const [p, mid] = [run.getAttribute('position'), new THREE.CatmullRomCurve3(way)];
    for (let k = 0; k < p.count; k++) {
      const [ring, c] = [Math.floor(k / 11) / 22, mid.getPointAt(Math.floor(k / 11) / 22)];
      const f = 1 + 1.3 * (1 - ring) ** 3;
      p.setXYZ(k, c.x + (p.getX(k) - c.x) * f, p.getY(k), c.z + (p.getZ(k) - c.z) * f);
    }
    run.computeVertexNormals();
    w.add(run, MUSTARD);
    w.add(new THREE.SphereGeometry(thick * 1.12, 12, 8), MUSTARD, way[11]!.toArray(), [0, t, 0], [1, 1.3, 0.95]);
  }
  w.at.copy(was);
}

/** Where the lid is, in the frame of the pot's wagon: on the pot, and leaning at its back. */
export const LID = {
  shut: { at: [0, POT.cart.high + 2.17 * POT.size * 0.86, 0] },
  open: { at: [0.35 * POT.size, POT.cart.high + 1.0 * POT.size * 0.86, 1.72 * POT.size], tilt: 1.22 },
} as const;
export function buildLid(w: Workshop): void {
  const lid = new THREE.LatheGeometry([[0, 0.34], [0.12, 0.34], [0.14, 0.22], [0.3, 0.16], [1.02, 0.08], [1.14, 0.03], [1.14, -0.03], [0, -0.03]].map(([r, y]) => new THREE.Vector2(r, y)), 32);
  w.add(lid, (x, y, z) => (Math.abs(Math.hypot(x, z) - 0.75) < 0.07 ? BLUE : y > 0.2 ? BLUE : STONE), [0, 0, 0], [0, 0, 0], [POT.size, POT.size, POT.size]);
}
