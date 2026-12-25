// Coarser street collision: roads/<square>/collision.bin of a world with fewer triangles, as an addition to lay onto a
// clone of that world. The streets are baked with a point every metre; the physics needs their shape, not their
// sampling. Every square is checked after it is made, with code of its own (`compare`), and made again finer if the
// check finds a step on a carriageway that the baked mesh did not have, or a carriageway more than 3 cm off; a square
// that cannot be made coarser without either keeps its baked file.
//
//   node tools/bake/coarse_collision.mjs --world <world> --out <addition folder> [--error 0.03] [--squares -15_-15,…]
//
// Writes <out>/roads/<square>/collision.bin (only where it differs from the world's), <out>/SUMS.json
// ({file: {base: md5 in the world, new: md5}}) and <out>/report.json. Never writes into the world.
// The simplifier is meshoptimizer (MIT, Arseny Kapoulkine), which is in the tree through the types of three; see CREDITS.md.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const world = arg('world');
const out = arg('out');
const first = Number(arg('error', '0.03'));
const only = arg('squares')?.split(',');
if (!world || !out) throw new Error('usage: coarse_collision.mjs --world DIR --out DIR [--error metres] [--squares a,b]');

const viaThree = createRequire(createRequire(import.meta.url).resolve('@types/three/package.json'));
const { MeshoptSimplifier } = await import(pathToFileURL(viaThree.resolve('meshoptimizer')).href);
await MeshoptSimplifier.ready;

const TILE = 500;
/** Within this of a square's edge, and beyond it, the mesh stays as baked: neighbours overlap there and must keep agreeing. */
const SEAM = 1;
const CELL = 0.25;
/** A step on a carriageway, between two cells 25 cm apart. */
const STEP = 0.05;
/** The most a carriageway may differ from the baked one, cell by cell. */
const LANE = 0.03;

const md5 = (bytes) => createHash('md5').update(bytes).digest('hex');

/** collision.bin: u32 vertices, u32 triangles, then the positions (f32 x y z) and the corners (u32). */
function read(bytes) {
  const [nv, nt] = new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + 8));
  if (bytes.byteLength !== 8 + 12 * nv + 12 * nt) throw new Error('not a collision.bin');
  const copy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return { positions: new Float32Array(copy, 8, nv * 3), indices: new Uint32Array(copy, 8 + 12 * nv, nt * 3) };
}

function write({ positions, indices }) {
  const bytes = new Uint8Array(8 + positions.byteLength + indices.byteLength);
  new Uint32Array(bytes.buffer, 0, 2).set([positions.length / 3, indices.length / 3]);
  bytes.set(new Uint8Array(positions.buffer, positions.byteOffset, positions.byteLength), 8);
  bytes.set(new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength), 8 + positions.byteLength);
  return bytes;
}

/**
 * Kept as baked: the seam to the neighbours, and every corner that lies on a carriageway or within a cell of one. The
 * wheels ride on those (most lanes are terrain and not in this mesh at all; ramps, decks and gutters are); what is
 * made coarser is pavements, verges and banks.
 */
function coarser({ positions, indices }, error, x0, z0, g, lane) {
  if (!indices.length) return { positions, indices };
  const lock = new Uint8Array(positions.length / 3);
  for (let v = 0; v < lock.length; v++) {
    const [x, z] = [positions[v * 3], positions[v * 3 + 2]];
    if (x < x0 + SEAM || x > x0 + TILE - SEAM || z < z0 + SEAM || z > z0 + TILE - SEAM) lock[v] = 1;
    const [i, j] = [Math.floor((x - g.x0) / CELL), Math.floor((z - g.z0) / CELL)];
    for (let dj = -1; dj <= 1 && !lock[v]; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (i + di >= 0 && i + di < g.nx && j + dj >= 0 && j + dj < g.nz && lane[(j + dj) * g.nx + i + di]) lock[v] = 1;
      }
    }
  }
  const [kept] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, new Float32Array(0), 0, [], lock, 0, error, ['ErrorAbsolute']);
  const slot = new Int32Array(positions.length / 3).fill(-1);
  const p = [];
  const idx = new Uint32Array(kept.length);
  for (let k = 0; k < kept.length; k++) {
    const v = kept[k];
    if (slot[v] < 0) {
      slot[v] = p.length / 3;
      p.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
    }
    idx[k] = slot[v];
  }
  return { positions: new Float32Array(p), indices: idx };
}

/** Calls `visit` with the middle of every grid cell that lies in a triangle, and the weights of its corners there. */
function cellsIn(ax, az, bx, bz, cx, cz, g, visit) {
  const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(det) < 1e-9) return; // a face standing upright covers no cell
  const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - g.x0) / CELL - 0.5));
  const i1 = Math.min(g.nx - 1, Math.floor((Math.max(ax, bx, cx) - g.x0) / CELL - 0.5));
  const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - g.z0) / CELL - 0.5));
  const j1 = Math.min(g.nz - 1, Math.floor((Math.max(az, bz, cz) - g.z0) / CELL - 0.5));
  for (let j = j0; j <= j1; j++) {
    const z = g.z0 + (j + 0.5) * CELL;
    for (let i = i0; i <= i1; i++) {
      const x = g.x0 + (i + 0.5) * CELL;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
      const w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
      if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) visit(j * g.nx + i, u, w);
    }
  }
}

/** The top of a mesh at the middle of every cell of a grid (NaN where there is none). */
function tops({ positions: v, indices: t }, g) {
  const top = new Float32Array(g.nx * g.nz).fill(NaN);
  for (let k = 0; k < t.length; k += 3) {
    const [a, b, c] = [t[k] * 3, t[k + 1] * 3, t[k + 2] * 3];
    cellsIn(v[a], v[a + 2], v[b], v[b + 2], v[c], v[c + 2], g, (at, u, w) => {
      const y = u * v[a + 1] + w * v[b + 1] + (1 - u - w) * v[c + 1];
      if (!(top[at] >= y)) top[at] = y;
    });
  }
  return top;
}

/** Where vehicles drive, from the drawn streets: the triangles of `road_*`, `gutter_*` and `drive_*` in roads.glb (as src/world/dressing/surface-map.ts reads them). */
function lanes(file, g) {
  const mask = new Uint8Array(g.nx * g.nz);
  if (!file) return mask;
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const jsonLength = v.getUint32(12, true);
  const glb = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + jsonLength)));
  const bin = 20 + jsonLength + 8;
  for (const n of glb.nodes) {
    if (n.mesh === undefined || !/^(road|gutter|drive)_/.test(n.extras?.kind ?? '')) continue;
    for (const p of glb.meshes[n.mesh].primitives) {
      const pa = glb.accessors[p.attributes.POSITION];
      if (pa.componentType !== 5126) throw new Error('roads.glb: packed positions');
      const pv = glb.bufferViews[pa.bufferView];
      const p0 = bin + (pv.byteOffset ?? 0) + (pa.byteOffset ?? 0);
      const stride = pv.byteStride ?? 12;
      const ia = p.indices === undefined ? null : glb.accessors[p.indices];
      const i0 = ia ? bin + (glb.bufferViews[ia.bufferView].byteOffset ?? 0) + (ia.byteOffset ?? 0) : 0;
      const wide = ia?.componentType === 5125;
      const count = ia ? ia.count : pa.count;
      const q = new Float64Array(6);
      for (let i = 0; i + 2 < count; i += 3) {
        for (let k = 0; k < 3; k++) {
          const j = !ia ? i + k : wide ? v.getUint32(i0 + (i + k) * 4, true) : v.getUint16(i0 + (i + k) * 2, true);
          q[k * 2] = v.getFloat32(p0 + j * stride, true);
          q[k * 2 + 1] = v.getFloat32(p0 + j * stride + 8, true);
        }
        cellsIn(q[0], q[1], q[2], q[3], q[4], q[5], g, (at) => (mask[at] = 1));
      }
    }
  }
  return mask;
}

/**
 * How far the tops of two meshes are apart, on a grid of 25 cm.
 * - All cells: a kerb line that has moved by a centimetre puts the middle of a cell on its other side, which reads as
 *   the kerb's whole height; so a cell is compared with the nearest in height of the nine cells round it in the other
 *   mesh, both ways, and the larger of the two is its distance. On a steep bank that still overstates.
 * - Carriageway: cells whose nine are all lane, compared straight, cell with cell.
 * - New steps: two lane cells side by side that differ by more than 5 cm in the new mesh, and by 2 cm more than any
 *   such pair within a cell of them in the baked one.
 */
function compare(before, after, g, lane) {
  const { nx, nz } = g;
  const [a, b] = [tops(before, g), tops(after, g)];
  const near = (p, q, i, j) => {
    const y = p[j * nx + i];
    let best = NaN;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (i + di < 0 || i + di >= nx || j + dj < 0 || j + dj >= nz) continue;
        const d = Math.abs(q[(j + dj) * nx + i + di] - y);
        if (!Number.isNaN(d) && !(best <= d)) best = d;
      }
    }
    return best;
  };
  const allLane = (i, j) => {
    if (i < 1 || j < 1 || i >= nx - 1 || j >= nz - 1) return false;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (!lane[(j + dj) * nx + i + di]) return false;
    return true;
  };
  /** The largest step of the baked mesh between a pair of cells `off` apart, at the pair itself or a cell beside it. */
  const bakedStep = (i, j, off) => {
    let most = -1;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (i + di < 0 || i + di >= nx - 1 || j + dj < 0 || j + dj >= nz - 1) continue;
        const k = (j + dj) * nx + i + di;
        const s = Math.abs(a[k] - a[k + off]);
        if (s > most) most = s;
      }
    }
    return most;
  };
  const r = { cells: 0, over2cm: 0, over5cm: 0, worst: 0, lost: 0, gained: 0, laneCellsInMesh: 0, laneCells: 0, laneOver2cm: 0, laneOver3cm: 0, laneWorst: 0, newSteps: 0, newStepAt: null };
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const [ina, inb] = [!Number.isNaN(a[k]), !Number.isNaN(b[k])];
      if (lane[k] && ina) r.laneCellsInMesh++;
      if (!ina && !inb) continue;
      const d = Math.max(ina ? near(a, b, i, j) : 0, inb ? near(b, a, i, j) : 0);
      if (Number.isNaN(d)) {
        if (ina) r.lost++; // a top with nothing of the other mesh within 25 cm
        else r.gained++;
        continue;
      }
      r.cells++;
      if (d > 0.02) r.over2cm++;
      if (d > 0.05) r.over5cm++;
      if (d > r.worst) r.worst = d;
      if (ina && inb && allLane(i, j)) {
        const s = Math.abs(a[k] - b[k]);
        r.laneCells++;
        if (s > 0.02) r.laneOver2cm++;
        if (s > 0.03) r.laneOver3cm++;
        if (s > r.laneWorst) r.laneWorst = s;
      }
      if (!inb || !lane[k]) continue;
      for (const off of [1, nx]) {
        if ((off === 1 && i >= nx - 1) || (off === nx && j >= nz - 1) || !lane[k + off]) continue;
        const s = Math.abs(b[k] - b[k + off]);
        if (!(s > STEP)) continue;
        const was = bakedStep(i, j, off);
        if (was >= 0 && s > was + 0.02) {
          r.newSteps++;
          r.newStepAt ??= [+(g.x0 + (i + 0.5) * CELL).toFixed(1), +(g.z0 + (j + 0.5) * CELL).toFixed(1), +s.toFixed(3), +was.toFixed(3)];
        }
      }
    }
  }
  r.worst = +r.worst.toFixed(3);
  r.laneWorst = +r.laneWorst.toFixed(3);
  return r;
}

const dir = join(world, 'roads');
const squares = readdirSync(dir).filter((s) => existsSync(join(dir, s, 'collision.bin')) && (!only || only.includes(s))).sort();
const sums = {};
const rows = [];
const SUMMED = ['trianglesBefore', 'trianglesAfter', 'bytesBefore', 'bytesAfter', 'cells', 'over2cm', 'over5cm', 'lost', 'gained', 'laneCellsInMesh', 'laneCells', 'laneOver2cm', 'laneOver3cm', 'newSteps'];
const total = { squares: 0, madeFiner: 0, keptAsBaked: 0, ...Object.fromEntries(SUMMED.map((k) => [k, 0])), laneWorst: 0, laneWorstIn: '', worst: 0, worstIn: '' };
for (const s of squares) {
  const base = readFileSync(join(dir, s, 'collision.bin'));
  const before = read(base);
  const [ix, iz] = s.split('_').map(Number);
  const v = before.positions;
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < v.length; i += 3) {
    x0 = Math.min(x0, v[i]);
    x1 = Math.max(x1, v[i]);
    z0 = Math.min(z0, v[i + 2]);
    z1 = Math.max(z1, v[i + 2]);
  }
  const g = v.length ? { x0, z0, nx: Math.ceil((x1 - x0) / CELL) + 1, nz: Math.ceil((z1 - z0) / CELL) + 1 } : { x0: 0, z0: 0, nx: 1, nz: 1 };
  const glb = join(dir, s, 'roads.glb');
  const lane = lanes(existsSync(glb) ? readFileSync(glb) : null, g);
  let made = null;
  for (const error of [first, first / 2, first / 5]) {
    const after = coarser(before, error, ix * TILE, iz * TILE, g, lane);
    const c = compare(before, after, g, lane);
    if (!c.newSteps && c.laneWorst <= LANE) {
      made = { after, c, error };
      break;
    }
    made = { failed: c };
  }
  const row = { square: s, trianglesBefore: before.indices.length / 3, bytesBefore: base.byteLength };
  if (made.after && made.after.indices.length < before.indices.length) {
    const bytes = write(made.after);
    mkdirSync(join(out, 'roads', s), { recursive: true });
    writeFileSync(join(out, 'roads', s, 'collision.bin'), bytes);
    sums[`roads/${s}/collision.bin`] = { base: md5(base), new: md5(bytes) };
    Object.assign(row, { trianglesAfter: made.after.indices.length / 3, bytesAfter: bytes.byteLength, error: made.error, ...made.c });
    if (made.error !== first) total.madeFiner++;
  } else {
    Object.assign(row, { trianglesAfter: row.trianglesBefore, bytesAfter: row.bytesBefore, error: null, keptAsBaked: true, wouldHave: made.failed ?? null });
    total.keptAsBaked++;
  }
  rows.push(row);
  total.squares++;
  for (const k of SUMMED) total[k] += row[k] ?? 0;
  if ((row.worst ?? 0) > total.worst) [total.worst, total.worstIn] = [row.worst, s];
  if ((row.laneWorst ?? 0) > total.laneWorst) [total.laneWorst, total.laneWorstIn] = [row.laneWorst, s];
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'SUMS.json'), JSON.stringify(sums, null, 1));
writeFileSync(join(out, 'report.json'), JSON.stringify({ world, error: first, cell: CELL, seam: SEAM, total, squares: rows }, null, 1));
console.log(JSON.stringify({ world, error: first, ...total }));
