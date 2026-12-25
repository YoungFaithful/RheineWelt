// What a tram does behind its last stop. Writes regions/de-0211-duesseldorf/content/traffic/rails/ends.json: per line and direction the track that
// goes on behind the end of its way in lines.json / tram-lines.json, from the mapped tracks of a baked world:
// through the turning loop onto the way of the opposite direction (`onto` = metres along that one where this piece
// ends), or to the end of the track, or straight on out of the map where nothing is mapped.
// Usage, from the root of the repository: node tools/traffic/rail_ends.mjs <world> <lines.json> [<lines.json> …]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const [world, ...files] = process.argv.slice(2);
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
/** The longest tram, and a little. */
const TRAM = 45;
/** A tram cannot turn more sharply than this from one piece of track to the next (cosine). */
const BEND = 0.75;
/** Farther than this it does not go for a loop, metres; without one so far at most, and out of the map. */
const FAR = 400;
const ON = 220;
const OUT = 90;
const RAIL = 0.03;

const manifest = json(`${world}/manifest.json`);
const heights = new Map();
function ground(x, z) {
  const [i, j] = [Math.floor(x / 500), Math.floor(z / 500)];
  const id = `${i}_${j}`;
  if (!heights.has(id)) {
    const f = `${world}/tiles/${id}/height.bin`;
    const b = existsSync(f) ? readFileSync(f) : null;
    heights.set(id, b && new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
  }
  const h = heights.get(id);
  if (!h) return null;
  const [gx, gz] = [(x - i * 500) / 2, (z - j * 500) / 2];
  const [a, b] = [Math.min(249, Math.floor(gx)), Math.min(249, Math.floor(gz))];
  const at = (p, q) => h[(b + q) * 251 + a + p];
  const [fx, fz] = [gx - a, gz - b];
  return fx + fz <= 1 ? at(0, 0) + fx * (at(1, 0) - at(0, 0)) + fz * (at(0, 1) - at(0, 0)) : at(1, 1) + (1 - fx) * (at(0, 1) - at(1, 1)) + (1 - fz) * (at(1, 0) - at(1, 1));
}

// the mapped tracks as pieces from point to point, both ways
const nodes = [];
const cells = new Map();
function node(x, z) {
  for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const n of cells.get(`${Math.round(x) + a},${Math.round(z) + b}`) ?? []) if (Math.hypot(nodes[n].x - x, nodes[n].z - z) < 0.35) return n;
  const k = `${Math.round(x)},${Math.round(z)}`;
  if (!cells.has(k)) cells.set(k, []);
  cells.get(k).push(nodes.length);
  return nodes.push({ x, z, out: new Set() }) - 1;
}
for (const t of manifest.tiles) {
  const f = `${world}/tiles/${t.id}/data.json`;
  for (const r of (existsSync(f) && json(f).rails) || []) {
    if (r.class === 'rail') continue;
    let last = -1;
    for (let k = 0; k + 1 < r.line.length; k += 2) {
      const n = node(r.line[k], r.line[k + 1]);
      if (last >= 0 && n !== last) (nodes[last].out.add(n), nodes[n].out.add(last));
      last = n;
    }
  }
}
const pieces = nodes.flatMap((n, a) => [...n.out].map((b) => {
  const m = nodes[b];
  const len = Math.hypot(m.x - n.x, m.z - n.z);
  return { a, b, len, ux: (m.x - n.x) / len, uz: (m.z - n.z) / len };
}));
const from = Map.groupBy(pieces, (e) => e.a);
function nearest(p, r) {
  let best = null;
  for (const e of pieces) {
    const n = nodes[e.a];
    if (e.ux * p.ux + e.uz * p.uz < 0.8 || Math.abs(n.x - p.x) > e.len + r || Math.abs(n.z - p.z) > e.len + r) continue;
    const t = Math.max(0, Math.min(e.len, (p.x - n.x) * e.ux + (p.z - n.z) * e.uz));
    const d = Math.hypot(n.x + e.ux * t - p.x, n.z + e.uz * t - p.z);
    if (d < r) [best, r] = [{ e, t }, d];
  }
  return best;
}

class Way {
  constructor(line) {
    this.p = [];
    for (let i = 0, s = 0; i < line.length; i += 3) {
      if (i) s += Math.hypot(line[i] - line[i - 3], line[i + 2] - line[i - 1]);
      this.p.push({ x: line[i], y: line[i + 1], z: line[i + 2], s });
    }
    this.length = this.p.at(-1).s;
  }
  at(s) {
    const i = Math.max(1, this.p.findIndex((q, k) => k && q.s >= s));
    const [a, b] = [this.p[i - 1], this.p[i]];
    const [t, len] = [(s - a.s) / (b.s - a.s), b.s - a.s];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len };
  }
}

/** From the end of one way along the tracks onto the other: the points between, and where it gets there; or as far as the track goes. */
function search(end, other) {
  const start = nearest(end, 1.5);
  if (!start) return null;
  const goal = new Map();
  for (let s = 0; s < 330; s += 1) {
    const g = nearest(other.at(s), 0.8);
    if (g && !goal.has(g.e)) goal.set(g.e, s);
  }
  const dist = new Map([[start.e, -start.t]]);
  const before = new Map();
  const open = [start.e];
  let [hit, farthest] = [null, start.e];
  while (open.length && !hit) {
    open.sort((a, b) => dist.get(a) - dist.get(b));
    const e = open.shift();
    const d = dist.get(e);
    if (goal.has(e)) hit = e;
    if (d < ON && d > dist.get(farthest)) farthest = e;
    if (d > FAR) continue;
    for (const n of from.get(e.b) ?? []) {
      if (n.ux * e.ux + n.uz * e.uz < BEND || d + e.len >= (dist.get(n) ?? Infinity)) continue;
      dist.set(n, d + e.len);
      before.set(n, e);
      if (!open.includes(n)) open.push(n);
    }
  }
  const way = [];
  for (let e = hit ? before.get(hit) : farthest; e; e = before.get(e)) way.unshift(nodes[e.b]);
  return { way, joins: hit ? goal.get(hit) : null };
}

const lines = files.flatMap((f) => json(f).lines).filter((l) => l.kind === 'tram');
const ways = new Map(lines.map((l) => [l, new Way(l.line)]));
const ends = [];
for (const l of lines) {
  const way = ways.get(l);
  const back = lines.find((o) => o !== l && o.ref === l.ref);
  const other = ways.get(back);
  const end = { ...way.at(way.length - 0.01) };
  const found = search(end, other);
  let pts = [{ x: end.x, z: end.z, y: end.y }];
  let onto = null;
  const add = (q) => {
    const a = pts.at(-1);
    const len = Math.hypot(q.x - a.x, q.z - a.z);
    if (len < 0.4) return;
    for (let k = 1, n = Math.ceil(len / 4); k <= n; k++) pts.push({ x: a.x + ((q.x - a.x) * k) / n, z: a.z + ((q.z - a.z) * k) / n, y: k === n ? q.y : undefined });
  };
  if (found && found.joins !== null) {
    let joins = found.joins;
    // it may be on the other way already: from the point beside its end on
    let near = 1;
    for (let s = 0; s < 330; s += 0.25) {
      const q = other.at(s);
      const d = Math.hypot(q.x - end.x, q.z - end.z);
      if (d < near && q.ux * end.ux + q.uz * end.uz > 0.9) [near, joins] = [d, s];
    }
    if (near === 1) for (const q of found.way) add(q);
    // so far along it that the whole tram is on the other way: to the first stop there, if that is near
    const already = near < 1 && joins > TRAM && [10, 20, 30, 40].every((d) => { const [a, b] = [way.at(way.length - d), other.at(joins - d)]; return Math.hypot(a.x - b.x, a.z - b.z) < 0.3; });
    onto = already ? joins : Math.max(joins + TRAM, Math.min(joins + 2 * TRAM, back.stops[0].s + TRAM / 2));
    if (!already) for (const q of [other.at(joins), ...other.p.filter((q) => q.s > joins + 0.5 && q.s < onto - 0.5), other.at(onto)]) add(q);
  } else if (found) for (const q of found.way) add(q);
  else add({ x: end.x + end.ux * OUT, z: end.z + end.uz * OUT });
  const known = (q) => q.y ?? ((g) => (g === null ? undefined : g + RAIL))(ground(q.x, q.z));
  pts.forEach((q) => (q.y = known(q)));
  pts.forEach((q, i) => (q.y ??= pts.slice(0, i).findLast((p) => p.y !== undefined).y));
  // no steps, and both ends as they are
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const smooth = pts.map((q, i) => {
    const w = Math.min(8, s[i], s.at(-1) - s[i]);
    const near = pts.filter((_, k) => Math.abs(s[k] - s[i]) <= w + 0.01);
    return near.reduce((n, p) => n + p.y, 0) / near.length;
  });
  const speed = pts.map((q, i) => {
    const [a, b] = [pts[Math.max(0, i - 2)], pts[Math.min(pts.length - 1, i + 2)]];
    const turn = Math.abs(Math.atan2((q.x - a.x) * (b.z - q.z) - (q.z - a.z) * (b.x - q.x), (q.x - a.x) * (b.x - q.x) + (q.z - a.z) * (b.z - q.z)));
    const r = Math.hypot(b.x - a.x, b.z - a.z) / 2 / Math.max(turn, 1e-3);
    return Math.round(Math.max(12, Math.min(25, Math.sqrt(0.7 * r) * 3.6)));
  });
  const steep = Math.max(0, ...s.slice(1).map((v, i) => Math.abs(smooth[i + 1] - smooth[i]) / Math.max(1, v - s[i])));
  console.log(l.ref, l.to, '|', onto === null ? (found ? 'the track goes on' : 'out of the map') : `onto ${back.to} at ${onto.toFixed(1)} m`, '|', s.at(-1).toFixed(0), 'm, steepest', (steep * 100).toFixed(1), '%');
  const f = (v) => Math.round(v * 100) / 100;
  if (pts.length > 1 || onto !== null) ends.push({ ref: l.ref, to: l.to, onto: onto === null ? null : f(onto), line: pts.slice(1).flatMap((q, i) => [f(q.x), f(smooth[i + 1]), f(q.z)]), speed: speed.slice(1) });
}
writeFileSync('regions/de-0211-duesseldorf/content/traffic/rails/ends.json', JSON.stringify({ credit: '© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright); heights: Geobasis NRW, dl-de/zero-2-0', ends }) + '\n');
