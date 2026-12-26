// Draws vehicles without a browser or a graphics card: a plain picture from fixed places, to judge shapes while building.
// It is NOT how the game shows them: a simple sky, one sun, no shadows and no pictures on the surfaces.
//   node tools/assets/vehicles/sheet.mjs <out.png> <kind[:colour],…> <view,…> [width of one picture]
// A kind is an id of the game (hatch_2000) or a file of public/models/vehicles (car_player.near).
// Views: front rear side top wheel seat (from behind the driver's head) dash (from his eyes) in (through the side window) door
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { build } from 'vite';
import { alias } from '../../region.mjs';

const [out, kinds, views = 'front,rear', wide = '800'] = process.argv.slice(2);
const root = join(import.meta.dirname, '../../..');
const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'sheet-'));
globalThis.location = { search: process.env.SWITCHES ?? '?as=player' };
await build({ root, configFile: false, logLevel: 'error', resolve: { alias: alias(root) }, ssr: { noExternal: true }, build: { ssr: join(root, 'tools/assets/vehicles/sheet-models.ts'), outDir: dir, emptyOutDir: false, minify: false, copyPublicDir: false } });
const { modelOf, countOf, fileOf, THREE } = await import(join(dir, 'sheet-models.js'));
rmSync(dir, { recursive: true });

const W = Number(wide);
const H = Math.round(W * 0.5625);
const S = 2;
const SUN = new THREE.Vector3(-0.5, 0.75, -0.45).normalize();
const mix = (a, b, t) => a + (b - a) * t;
const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A bright sky, a dark line of houses, a grey road. */
function sky(x, y, z, rough) {
  const soft = 0.02 + rough * 0.7;
  const up = step(-soft, soft, y);
  const house = (1 - step(0.16 - soft, 0.2 + soft, y + 0.05 * Math.sin(Math.atan2(x, z) * 9))) * up * (1 - rough * 0.6);
  const s = [mix(1.05, 0.35, Math.max(0, y)), mix(1.12, 0.55, Math.max(0, y)), mix(1.2, 0.95, Math.max(0, y))];
  const h = [0.2, 0.17, 0.15];
  const g = 0.17 + 0.05 * y;
  return [0, 1, 2].map((i) => mix(g, mix(s[i], h[i], house), up));
}

function draw(model, cam, look, fov) {
  const [w, h] = [W * S, H * S];
  const [depth, col] = [new Float32Array(w * h).fill(Infinity), new Float32Array(w * h * 3)];
  const camera = new THREE.PerspectiveCamera(fov, W / H, 0.03, 60);
  camera.position.copy(cam);
  camera.lookAt(look);
  camera.updateMatrixWorld();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = new THREE.Vector3((x / w) * 2 - 1, 1 - (y / h) * 2, 0.5).unproject(camera).sub(cam).normalize();
    let c = sky(d.x, d.y, d.z, 0.35);
    if (d.y < 0) {
      const t = -cam.y / d.y;
      const [px, pz] = [cam.x + d.x * t, cam.z + d.z * t];
      const k = 0.25 + 0.75 * step(0, 0.7, Math.hypot(Math.max(0, Math.abs(px) - model.size.x * 0.42), Math.max(0, Math.abs(pz - model.mid) - model.size.z * 0.46)));
      c = [0.2 * k, 0.2 * k, 0.21 * k];
    }
    col.set(c, (y * w + x) * 3);
  }
  const see = camera.matrixWorldInverse;
  const [near, far] = [[], []];
  for (const m of model.meshes) (m.alpha < 1 ? far : near).push(m);
  const f = 1 / Math.tan((fov * Math.PI) / 360);
  const tri = (m, i, blend) => {
    const v = [0, 1, 2].map((k) => {
      const at = m.index ? m.index[i + k] : i + k;
      const p = new THREE.Vector3(m.pos[at * 3], m.pos[at * 3 + 1], m.pos[at * 3 + 2]);
      return { p, n: [m.nor[at * 3], m.nor[at * 3 + 1], m.nor[at * 3 + 2]], c: m.col ? [m.col[at * 4], m.col[at * 4 + 1], m.col[at * 4 + 2]] : null, e: p.clone().applyMatrix4(see) };
    });
    const parts = [];
    const inFront = v.filter((q) => q.e.z < -0.03);
    if (inFront.length === 3) parts.push(v);
    else if (inFront.length) {
      const cut = (a, b) => { const t = (-0.03 - a.e.z) / (b.e.z - a.e.z); const g = (p, q) => p.map((x, k) => mix(x, q[k], t)); return { p: a.p.clone().lerp(b.p, t), n: g(a.n, b.n), c: a.c && g(a.c, b.c), e: a.e.clone().lerp(b.e, t) }; };
      const poly = v.flatMap((a, k) => { const b = v[(k + 1) % 3]; const l = a.e.z < -0.03 ? [a] : []; return (a.e.z < -0.03) !== (b.e.z < -0.03) ? [...l, cut(a, b)] : l; });
      for (let k = 2; k < poly.length; k++) parts.push([poly[0], poly[k - 1], poly[k]]);
    }
    for (const t of parts) {
      const s = t.map(({ e }) => [((f / (W / H)) * e.x / -e.z * 0.5 + 0.5) * w, (0.5 - (f * e.y) / -e.z * 0.5) * h, 1 / -e.z]);
      const area = (s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (s[1][1] - s[0][1]);
      if (Math.abs(area) < 1e-9) continue;
      const [x0, x1] = [Math.max(0, Math.floor(Math.min(s[0][0], s[1][0], s[2][0]))), Math.min(w - 1, Math.ceil(Math.max(s[0][0], s[1][0], s[2][0])))];
      const [y0, y1] = [Math.max(0, Math.floor(Math.min(s[0][1], s[1][1], s[2][1]))), Math.min(h - 1, Math.ceil(Math.max(s[0][1], s[1][1], s[2][1])))];
      const back = new THREE.Vector3().subVectors(t[1].p, t[0].p).cross(new THREE.Vector3().subVectors(t[2].p, t[0].p)).dot(new THREE.Vector3().subVectors(cam, t[0].p)) < 0;
      if (back && !m.double) continue;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const a = ((s[1][0] - px) * (s[2][1] - py) - (s[2][0] - px) * (s[1][1] - py)) / area;
        const b = ((s[2][0] - px) * (s[0][1] - py) - (s[0][0] - px) * (s[2][1] - py)) / area;
        const c = 1 - a - b;
        if (a < 0 || b < 0 || c < 0) continue;
        const iz = a * s[0][2] + b * s[1][2] + c * s[2][2];
        const k = y * w + x;
        if (1 / iz >= depth[k] - (blend ? 1e-4 : 0)) continue;
        const [u0, u1, u2] = [(a * s[0][2]) / iz, (b * s[1][2]) / iz, (c * s[2][2]) / iz];
        const g = (q) => u0 * q(t[0]) + u1 * q(t[1]) + u2 * q(t[2]);
        let [nx, ny, nz] = [g((q) => q.n[0]), g((q) => q.n[1]), g((q) => q.n[2])];
        const nl = Math.hypot(nx, ny, nz) * (back ? -1 : 1) || 1;
        nx /= nl; ny /= nl; nz /= nl;
        let [vx, vy, vz] = [cam.x - g((q) => q.p.x), cam.y - g((q) => q.p.y), cam.z - g((q) => q.p.z)];
        const vl = Math.hypot(vx, vy, vz);
        vx /= vl; vy /= vl; vz /= vl;
        const nv = Math.max(0, nx * vx + ny * vy + nz * vz);
        const r = [2 * nv * nx - vx, 2 * nv * ny - vy, 2 * nv * nz - vz];
        const inside = back && m.name === 'paint';
        const tint = t[0].c ? [0, 1, 2].map((q) => g((o) => o.c[q])) : [1, 1, 1];
        const base = [0, 1, 2].map((q) => (inside ? 0.05 : m.color[q] * tint[q]));
        const metal = inside ? 0 : m.metal;
        const fres = (1 - nv) ** 5;
        const sun = Math.max(0, nx * SUN.x + ny * SUN.y + nz * SUN.z);
        const shade = m.indoor ? 0.6 : 1;
        const amb = (0.55 + 0.35 * ny) * shade;
        const mirror = sky(...r, m.rough);
        const glare = Math.max(0, r[0] * SUN.x + r[1] * SUN.y + r[2] * SUN.z) ** (2 / Math.max(0.02, m.rough ** 2)) * (m.rough < 0.5 ? 2.5 : 0.05);
        const coat = inside ? 0 : m.coat ? 0.05 + 0.95 * fres : 0;
        const top = m.coat ? sky(...r, 0.03) : [0, 0, 0];
        const out3 = [0, 1, 2].map((q) => {
          const f0 = mix(0.04, base[q], metal);
          const spec = (f0 + (Math.max(1 - m.rough, f0) - f0) * fres) * (mirror[q] + glare) * (m.rough > 0.6 ? 0.4 : 1) * shade;
          return (base[q] * (1 - metal) * (amb + 1.1 * sun * shade) + spec) * (1 - coat) + coat * (top[q] + glare) + m.glow[q];
        });
        if (blend) {
          const cover = Math.min(1, m.alpha + (1 - m.alpha) * (0.05 + 0.95 * fres));
          for (let q = 0; q < 3; q++) col[k * 3 + q] = mix(col[k * 3 + q], (base[q] * 0.3 * m.alpha + mirror[q] * (0.04 + 0.96 * fres)) / cover, cover);
        } else {
          depth[k] = 1 / iz;
          col.set(out3, k * 3);
        }
      }
    }
  };
  for (const m of near) for (let i = 0; i < (m.index ? m.index.length : m.pos.length / 3); i += 3) tri(m, i, false);
  const panes = far.flatMap((m) => Array.from({ length: (m.index ? m.index.length : m.pos.length / 3) / 3 }, (_, i) => { const at = m.index ? m.index[i * 3] : i * 3; return { m, i: i * 3, d: cam.distanceTo(new THREE.Vector3(m.pos[at * 3], m.pos[at * 3 + 1], m.pos[at * 3 + 2])) }; }));
  for (const { m, i } of panes.sort((a, b) => b.d - a.d)) tri(m, i, true);
  const px = new Uint8Array(W * H * 3);
  const tone = (c) => { const x = c * 0.95; return Math.round(255 * Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))) ** (1 / 2.2)); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let q = 0; q < 3; q++) {
    let sum = 0;
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) sum += tone(col[((y * S + j) * w + x * S + i) * 3 + q]);
    px[(y * W + x) * 3 + q] = sum / (S * S);
  }
  return px;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
function place(view, m) {
  const { size: s, mid, seat, wheel } = m;
  const d = s.z * 0.92 + s.y;
  switch (view) {
    case 'front': return [V(-d * 0.55, s.y * 0.95 + 0.25, mid - d * 0.85), V(0, s.y * 0.42, mid), 34];
    case 'rear': return [V(-d * 0.6, s.y * 1.05 + 0.3, mid + d * 0.82), V(0, s.y * 0.42, mid), 34];
    case 'side': return [V(-d * 1.15, s.y * 0.6, mid), V(0, s.y * 0.45, mid), 34];
    case 'top': return [V(-1.2, d * 1.05, mid - 0.6), V(0, 0.4, mid), 34];
    case 'wheel': return [V(wheel.x - 1.0, wheel.y + 0.25, wheel.z - 0.65), V(wheel.x, wheel.y, wheel.z), 40];
    case 'seat': return [V(seat.x + 0.36, seat.y + 1.12, seat.z + 0.62), V(seat.x + 0.2, seat.y + 0.45, seat.z - 0.9), 62];
    case 'dash': return [V(seat.x, seat.y + 0.91, seat.z + 0.16), V(seat.x + 0.14, seat.y + 0.5, seat.z - 1), 68];
    case 'in': return [V(-s.x * 0.5 - 0.75, seat.y + 1.15, seat.z - 0.35), V(0.1, seat.y + 0.4, seat.z - 0.1), 48];
    case 'door': return [V(-seat.x + 0.1, seat.y + 0.95, seat.z + 0.1), V(-s.x * 0.5, seat.y + 0.42, seat.z - 0.25), 62];
    default: throw new Error(`no view ${view}`);
  }
}

const list = views.split(',');
const rows = [];
for (const k of kinds.split(',')) {
  const [id, colour] = k.split(':');
  const file = join(root, 'public/models/vehicles', `${id}.glb`);
  const m = existsSync(file) ? await fileOf(id, new Uint8Array(readFileSync(file)).buffer, colour === undefined ? undefined : Number(colour)) : modelOf(id, colour === undefined ? undefined : Number(colour));
  console.log(`${id}: ${m.tris} triangles, ${m.meshes.length} materials x parts, ${m.size.toArray().map((v) => v.toFixed(2)).join(' x ')}`);
  if (process.env.COUNT && !existsSync(file)) console.log(countOf(id));
  rows.push(list.map((v) => draw(m, ...place(v, m))));
}
const [bw, bh] = [W * list.length, H * rows.length];
const raw = Buffer.alloc((bw * 3 + 1) * bh);
rows.forEach((row, j) => row.forEach((px, i) => { for (let y = 0; y < H; y++) Buffer.from(px.buffer, y * W * 3, W * 3).copy(raw, (j * H + y) * (bw * 3 + 1) + 1 + i * W * 3); }));
const crcs = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const chunk = (name, data) => {
  const body = Buffer.concat([Buffer.from(name), data]);
  let c = 0xffffffff;
  for (const b of body) c = crcs[(c ^ b) & 255] ^ (c >>> 8);
  const [a, z] = [Buffer.alloc(4), Buffer.alloc(4)];
  a.writeUInt32BE(data.length);
  z.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([a, body, z]);
};
const head = Buffer.alloc(13);
head.writeUInt32BE(bw, 0);
head.writeUInt32BE(bh, 4);
head.set([8, 2, 0, 0, 0], 8);
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
