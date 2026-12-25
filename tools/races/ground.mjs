// What a car meets along a line, from the files the game collides with: heights as a wheel finds them, walls and things in
// the lane, how wide the carriageway really is. Tiles are read when first needed. The rules for the height are those of
// tools/bake/full_area/ride_check.py.
import { bytes, has, json } from './game.mjs';

const CELL = 2;
/** Tracks of the wheels left and right of the line, metres. */
export const TRACKS = [0, -1.2, 1.2];
/** Half the width that must be free of anything solid, and the height of a car's body above the road. */
const BODY = 1, LOW = 0.35, HIGH = 1.6;
/** Metres between two samples. */
export const EVERY = 0.5;
const REACH = 14;
/** So many tiles are held at once; the one that was not asked for the longest makes room (a whole city does not fit into memory). */
const HELD = 260;
/** Decks of bridges reach over the border of the tile they are stored with: so many cells beyond it are kept too. */
const OVER = 4;

export class Ground {
  tiles = new Map();
  held = 0;
  turn = 0;
  constructor(world, solids, G) {
    Object.assign(this, { world, solids, G });
    this.world = world;
    this.m = json(`${world}/manifest.json`);
    this.size = this.m.tileSize;
    this.entries = new Map(this.m.tiles.map((t) => [t.id, t]));
  }

  id(x, z) { return `${Math.floor(x / this.size)}_${Math.floor(z / this.size)}`; }
  built(x, z) { return this.entries.has(this.id(x, z)); }

  tile(x, z) {
    const id = this.id(x, z);
    const known = this.tiles.get(id);
    if (known !== undefined) { if (known) known.used = ++this.turn; return known; }
    const t = this.entries.get(id);
    if (!t) return this.tiles.set(id, null), null;
    const { world, size, G } = this;
    if (this.held >= HELD) {
      let old = null;
      for (const [k, o] of this.tiles) if (o && (!old || o.used < old[1])) old = [k, o.used];
      this.tiles.delete(old[0]);
      this.held--;
    }
    this.held++;
    const n = size / CELL + 2 * OVER, [cx, cz] = [t.x0 - OVER * CELL, t.z0 - OVER * CELL];
    const heights = { x0: t.x0, z0: t.z0, size, samples: this.m.samples, heights: new Float32Array(bytes(`${world}/tiles/${id}/height.bin`)) };
    const parts = [`${world}/tiles/${id}/buildings_col.bin`, `${world}/roads/${id}/collision.bin`].filter(has).map((f) => G.parseBuildingCollision(bytes(f)));
    const count = parts.reduce((k, p) => k + p.indices.length / 3, 0);
    const tri = new Float32Array(count * 9);
    let k = 0;
    for (const { vertices, indices } of parts) for (const i of indices) { tri[k++] = vertices[i * 3]; tri[k++] = vertices[i * 3 + 1]; tri[k++] = vertices[i * 3 + 2]; }
    const cells = Array.from({ length: n * n }, () => null);
    const put = (x0, x1, z0, z1, list, v) => {
      for (let j = Math.max(0, Math.floor((z0 - cz) / CELL)); j <= Math.min(n - 1, Math.floor((z1 - cz) / CELL)); j++) for (let i = Math.max(0, Math.floor((x0 - cx) / CELL)); i <= Math.min(n - 1, Math.floor((x1 - cx) / CELL)); i++) ((cells[j * n + i] ??= [[], []])[list]).push(v);
    };
    for (let a = 0; a < tri.length; a += 9) put(Math.min(tri[a], tri[a + 3], tri[a + 6]), Math.max(tri[a], tri[a + 3], tri[a + 6]), Math.min(tri[a + 2], tri[a + 5], tri[a + 8]), Math.max(tri[a + 2], tri[a + 5], tri[a + 8]), 0, a);
    const things = json(`${this.solids}/${id}.json`).list;
    things.forEach((o, i) => { const r = Math.hypot(o[4], o[5]); put(o[0] - r, o[0] + r, o[1] - r, o[1] + r, 1, i); });
    const surface = new G.SurfaceMap({ x0: t.x0 - 20, x1: t.x0 + size + 20, z0: t.z0 - 20, z1: t.z0 + size + 20 });
    for (const f of [`${world}/roads/${id}/roads.glb`, `${world}/bridges/${id}/bridges.glb`]) if (has(f)) surface.add(bytes(f));
    const made = { heights, tri, cells, n, things, surface, x0: t.x0, z0: t.z0, used: ++this.turn };
    this.tiles.set(id, made);
    return made;
  }

  /** The tiles whose files may hold something at a point: its own, and the neighbour close to the border. */
  around(x, z, r) {
    const out = [];
    const s = this.size;
    for (let i = Math.floor((x - r) / s); i <= Math.floor((x + r) / s); i++) for (let j = Math.floor((z - r) / s); j <= Math.floor((z + r) / s); j++) {
      const t = this.tile((i + 0.5) * s, (j + 0.5) * s);
      if (t) out.push(t);
    }
    return out;
  }

  cell(t, x, z) {
    const [i, j] = [Math.floor((x - t.x0) / CELL) + OVER, Math.floor((z - t.z0) / CELL) + OVER];
    return i >= 0 && j >= 0 && i < t.n && j < t.n ? t.cells[j * t.n + i] : null;
  }

  ground(x, z) { const t = this.tile(x, z); return t ? this.G.sampleTile(t.heights, x, z) : null; }

  /** Heights of all solid faces over a point, undersides of decks left out. */
  floors(x, z) {
    const out = [];
    for (const t of this.around(x, z, OVER * CELL)) for (const a of this.cell(t, x, z)?.[0] ?? []) {
      const p = t.tri, area = (p[a + 3] - p[a]) * (p[a + 8] - p[a + 2]) - (p[a + 5] - p[a + 2]) * (p[a + 6] - p[a]);
      if (Math.abs(area) < 1e-4) continue;
      const u = ((x - p[a]) * (p[a + 8] - p[a + 2]) - (z - p[a + 2]) * (p[a + 6] - p[a])) / area, v = ((p[a + 3] - p[a]) * (z - p[a + 2]) - (p[a + 5] - p[a + 2]) * (x - p[a])) / area;
      if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
      out.push(p[a + 1] + u * (p[a + 4] - p[a + 1]) + v * (p[a + 7] - p[a + 1]));
    }
    return out.filter((v) => !out.some((u) => u > v + 0.45 && u < v + 2));
  }

  laneAt(x, z) {
    let on = 0;
    for (const t of this.around(x, z, 1.5)) { const s = t.surface.at(x, z); if (s === 1) return 1; on ||= s; }
    return on;
  }

  /** Solid things whose body reaches between `y + LOW` and `y + HIGH` round a point: [across, half width across, what]. */
  inTheWay(x, z, y, ux, uz) {
    const out = [];
    for (const t of this.around(x, z, REACH)) {
      const seen = new Set();
      for (let dz = -REACH; dz <= REACH; dz += CELL) for (let dx = -REACH; dx <= REACH; dx += CELL) {
        const c = this.cell(t, x + dx, z + dz);
        if (!c) continue;
        for (const i of c[1]) {
          if (seen.has(i)) continue;
          seen.add(i);
          const [ox, oz, y0, y1, hx, hz, r, what] = t.things[i];
          if (y1 < y + LOW || y0 > y + HIGH) continue;
          const [ax, az] = [ox - x, oz - z];
          let [half, long] = [hx, hx];
          if (hz) {
            // half extents of the turned box across and along the line
            const [c1, s1] = [Math.cos(r), Math.sin(r)];
            half = Math.abs(hx * (c1 * -uz - s1 * ux)) + Math.abs(hz * (s1 * -uz + c1 * ux));
            long = Math.abs(hx * (c1 * ux - s1 * uz)) + Math.abs(hz * (s1 * ux + c1 * uz));
            // a long fence is not its bounding box: cut it where it passes this sample
            if (hx > 1.5 && hz < 0.6) {
              const [bx, bz] = [c1, -s1];
              const along = bx * ux + bz * uz, off = ax * ux + az * uz;
              if (Math.abs(along) < 0.05) { if (Math.abs(off) > hz + 0.3) continue; }
              else {
                const k = Math.max(-hx, Math.min(hx, -off / along));
                const [px, pz] = [ax + bx * k, az + bz * k];
                if (Math.abs(px * ux + pz * uz) > hz + 0.3) continue;
                out.push([px * -uz + pz * ux, hz / Math.max(0.2, Math.abs(along)), what]);
                continue;
              }
            }
          }
          if (Math.abs(ax * ux + az * uz) > long + 0.3) continue;
          out.push([ax * -uz + az * ux, half, what]);
        }
      }
    }
    return out;
  }

  /** Walls of houses, bridges and kerbs-too-high within a car's width of the point. */
  wallAt(x, z, y) {
    for (const t of this.around(x, z, OVER * CELL)) if (this.wallIn(t, x, z, y)) return true;
    return false;
  }

  wallIn(t, x, z, y) {
    const seen = new Set();
    for (const [dx, dz] of [[-BODY, -BODY], [BODY, -BODY], [-BODY, BODY], [BODY, BODY]]) for (const a of this.cell(t, x + dx, z + dz)?.[0] ?? []) {
      if (seen.has(a)) continue;
      seen.add(a);
      const p = t.tri, lo = Math.min(p[a + 1], p[a + 4], p[a + 7]), hi = Math.max(p[a + 1], p[a + 4], p[a + 7]);
      if (hi < y + LOW || lo > y + HIGH) continue;
      for (const h of [y + LOW, y + 0.7, y + 1.1, y + HIGH]) {
        if (h < lo || h > hi) continue;
        const cut = [];
        for (const [i, j] of [[0, 3], [3, 6], [6, 0]]) {
          const [q, r] = [p[a + i + 1] - h, p[a + j + 1] - h];
          if (q > 0 === r > 0) continue;
          const f = q / (q - r);
          cut.push(p[a + i] + (p[a + j] - p[a + i]) * f, p[a + i + 2] + (p[a + j + 2] - p[a + i + 2]) * f);
        }
        if (cut.length < 4) continue;
        const [ex, ez] = [cut[2] - cut[0], cut[3] - cut[1]];
        const k = Math.max(0, Math.min(1, ((x - cut[0]) * ex + (z - cut[1]) * ez) / (ex * ex + ez * ez || 1)));
        if (Math.hypot(cut[0] + ex * k - x, cut[1] + ez * k - z) < BODY) return true;
      }
    }
    return false;
  }

  /**
   * Drives along `pts` ({x, z, y: deck or null}). Per sample every half metre: x, z, `step` (cm to the next sample, worst track),
   * `hump` (cm off the chord over 2 m), `lane` (metres of carriageway across the line, 0 = off the carriageway),
   * `free` (metres of it with nothing solid on it), `hit` (what stands within a car's width).
   */
  drive(pts, wide = true) {
    const line = [];
    for (let i = 0, carry = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]], len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 1e-6) continue;
      let d = carry;
      for (; d < len; d += EVERY) line.push({ x: a.x + ((b.x - a.x) * d) / len, z: a.z + ((b.z - a.z) * d) / len, deck: a.y != null && b.y != null ? a.y + ((b.y - a.y) * d) / len : a.y ?? b.y ?? null });
      carry = d - len;
    }
    const n = line.length;
    for (let i = 0; i < n; i++) {
      const [a, b] = [line[Math.max(0, i - 2)], line[Math.min(n - 1, i + 2)]], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      Object.assign(line[i], { ux: (b.x - a.x) / l, uz: (b.z - a.z) / l, step: 0, hump: 0, lane: 0, free: 0, hit: null });
    }
    if (n < 3) return line;
    for (const off of TRACKS) {
      const g = new Float64Array(n), tops = new Array(n);
      for (let i = 0; i < n; i++) {
        const p = line[i], x = p.x - p.uz * off, z = p.z + p.ux * off;
        g[i] = this.ground(x, z) ?? NaN;
        tops[i] = this.floors(x, z);
      }
      const hi = tops.map((c) => (c.length ? Math.max(...c) : -99));
      for (let i = 1; i + 1 < n; i++) if (Math.min(hi[i - 1], hi[i + 1]) > Math.max(hi[i], g[i]) + 0.45 && Math.abs(hi[i - 1] - hi[i + 1]) < 0.15) tops[i].push((hi[i] = (hi[i - 1] + hi[i + 1]) / 2)); // a joint between two decks
      const y = new Float64Array(n);
      const from = line[0].deck !== null ? line[0].deck + 0.4 : (g[0] || 0) + 0.4;
      y[0] = Math.max(g[0], ...tops[0].filter((v) => v < from));
      for (let i = 1; i < n; i++) y[i] = Math.max(g[i], ...tops[i].filter((v) => v < y[i - 1] + 0.4));
      const rise = Array.from({ length: n - 1 }, (_, i) => y[i + 1] - y[i]);
      for (let i = 0; i + 1 < n; i++) {
        // a steady ramp is no step: what counts is how far one stands out from the slope round it, unless that is steeper than 1 in 4
        const slope = rise.slice(Math.max(0, i - 2), i + 3).sort((a, b) => a - b), mean = slope[slope.length >> 1];
        const step = Math.abs(mean) > EVERY / 4 ? Math.abs(rise[i]) : Math.abs(rise[i] - mean);
        line[i].step = Math.max(line[i].step, Number.isNaN(rise[i]) || Number.isNaN(step) ? 999 : step * 100);
      }
      for (let i = 2; i + 2 < n; i++) line[i].hump = Math.max(line[i].hump, Math.abs(y[i] - (y[i - 2] + y[i + 2]) / 2) * 100 || 0);
      if (!off) for (let i = 0; i < n; i++) line[i].y = y[i];
    }
    for (let i = 0; i < n; i++) {
      const p = line[i];
      if (this.wallAt(p.x, p.z, p.y)) p.hit = 'wall';
      if (i % 2) continue; // things: every metre
      const near = this.inTheWay(p.x, p.z, p.y, p.ux, p.uz);
      const at = near.find(([d, half]) => Math.abs(d) < half + BODY);
      if (at) p.hit ??= at[2];
      if (!wide) continue;
      const edge = [0, 0], open = [0, 0];
      for (const [k, side] of [[0, -1], [1, 1]]) {
        let d = 0;
        while (d < REACH && this.drivable(p.x - p.uz * side * d, p.z + p.ux * side * d)) d += 0.25;
        edge[k] = d;
        open[k] = Math.max(0, near.reduce((m, [o, half]) => (o * side > 0 ? Math.min(m, o * side - half) : Math.abs(o) < half ? 0 : m), d));
      }
      p.lane = edge[0] + edge[1];
      p.free = Math.min(p.lane, open[0] + open[1]);
      if (i) Object.assign(line[i - 1], { lane: Math.max(p.lane, line[i - 1].lane), free: Math.max(p.free, line[i - 1].free) });
    }
    for (let i = 1; i < n; i += 2) { const [a, b] = [line[i - 1], line[Math.min(n - 1, i + 1)]]; line[i].lane = Math.min(a.lane, b.lane || a.lane); line[i].free = Math.min(a.free, b.free || a.free); }
    return line;
  }

  /** Height of the road at a point: the ground or the highest face a car coming from height `y` rolls on. */
  top(x, z, y) { return Math.max(this.ground(x, z) ?? -99, ...this.floors(x, z).filter((v) => v < y + 0.4)); }
  /**
   * How far the free carriageway reaches to both sides of the middle of a road: [x, z, left, right] in metres, left and
   * right as one drives, 0 to 9. It ends at the kerb (a step of more than 5 cm), at the end of the asphalt, or at
   * something solid standing on it. In a corner "sideways" is along the line that halves it. Every 3 m within 30 m of a corner, else every 12 m.
   */
  sides(mid, closed) {
    const pts = [];
    for (let i = 0, carry = 0; i + 1 < mid.length; i++) {
      const [a, b] = [mid[i], mid[i + 1]], l = Math.hypot(b.x - a.x, b.z - a.z);
      let d = carry;
      for (; d < l; d += 1) pts.push({ x: a.x + ((b.x - a.x) * d) / l, z: a.z + ((b.z - a.z) * d) / l, y: a.y != null && b.y != null ? a.y + ((b.y - a.y) * d) / l : a.y ?? b.y ?? null });
      carry = d - l;
    }
    const n = pts.length, at = (i) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
    const dir = (i, back, on) => { const [a, b] = [at(i - back), at(i + on)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return [(b.x - a.x) / l, (b.z - a.z) / l]; };
    const corner = pts.map((_, i) => { const [a, b] = [dir(i, 8, 0), dir(i, 0, 8)]; return a[0] * b[0] + a[1] * b[1] < 0.94; }); // 20 degrees within 16 m
    const close = new Uint8Array(n);
    corner.forEach((c, i) => { if (c) for (let k = -30; k <= 30; k++) { const j = closed ? (i + k + n) % n : i + k; if (j >= 0 && j < n) close[j] = 1; } });
    const out = [];
    let y = null;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      y = this.top(p.x, p.z, p.y ?? y ?? this.ground(p.x, p.z) ?? 0);
      if (i % (close[i] ? 3 : 12)) continue;
      const [ux, uz] = dir(i, 3, 3), near = this.inTheWay(p.x, p.z, y, ux, uz);
      const side = [-1, 1].map((k) => {
        let d = 0, h = y;
        for (; d < 9; d += 0.25) { const x = p.x - uz * k * (d + 0.25), z = p.z + ux * k * (d + 0.25), t = this.top(x, z, h); if (!this.drivable(x, z) || Math.abs(t - h) > 0.05) break; h = t; }
        return Math.max(0, near.reduce((m, [o, half]) => (o * k > 0 ? Math.min(m, o * k - half) : m), d));
      });
      out.push([p.x, p.z, ...side].map((v) => Math.round(v * 10) / 10));
    }
    return out;
  }

  drivable(x, z) { const s = this.laneAt(x, z); return s === 1 || s === 7; }
}
