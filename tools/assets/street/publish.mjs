// Puts the street kit and the parked cars into the game: reads the finished models outside the repository
// (never writes there), joins the parts of each model that can share one draw call, and writes
//   public/models/street/kit.glb + street.json + textures + credits   (lamps, signs, bins, fences ...)
//   public/models/vehicles/parked.glb + parked.json                   (cars, one mesh per level)
// Usage: uv run --with pillow python tools/assets/street/car_atlas.py $GAME_DATA/assets /tmp/car_atlas.json
//        node tools/assets/street/publish.mjs $GAME_DATA/assets /tmp/car_atlas.json
//
// Joined meshes are named "<model>.<near|far|hull>.<opaque|glass|cutout>". What a point belongs to stands in the
// fourth channel of its vertex colour (see PART below); the materials in src/world/dressing/materials.ts read it.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GAME_DATA } from '../../paths.mjs';

const SRC = process.argv[2] ?? `${GAME_DATA}/assets`;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../public/models');

// ------------------------------------------------------------------ reading glTF
const TYPES = { 5120: [Int8Array, 127], 5121: [Uint8Array, 255], 5122: [Int16Array, 32767], 5123: [Uint16Array, 65535], 5125: [Uint32Array, 1], 5126: [Float32Array, 1] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
function readGlb(path) {
  const b = readFileSync(path);
  const n = b.readUInt32LE(12);
  const g = JSON.parse(b.subarray(20, 20 + n).toString('utf8'));
  const bin = b.subarray(28 + n);
  const accessor = (i) => {
    const a = g.accessors[i];
    const v = g.bufferViews[a.bufferView];
    const [T, one] = TYPES[a.componentType];
    const w = WIDTH[a.type];
    const size = T.BYTES_PER_ELEMENT;
    const stride = v.byteStride ?? size * w;
    const start = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const read = { 5120: 'readInt8', 5121: 'readUInt8', 5122: 'readInt16LE', 5123: 'readUInt16LE', 5125: 'readUInt32LE', 5126: 'readFloatLE' }[a.componentType];
    const out = new Float64Array(a.count * w);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < w; c++) out[k * w + c] = bin[read](start + k * stride + c * size) / (a.normalized ? one : 1);
    return { w, count: a.count, data: out };
  };
  const image = (i) => {
    const im = g.images[i];
    const v = g.bufferViews[im.bufferView];
    return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  };
  return { g, accessor, image };
}
const mul = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const ONE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function matrixOf(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = n.scale ?? [1, 1, 1];
  const [tx, ty, tz] = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + w * z) * sx, 2 * (x * z - w * y) * sx, 0, 2 * (x * y - w * z) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + w * x) * sy, 0, 2 * (x * z + w * y) * sz, 2 * (y * z - w * x) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}
/** Every primitive of a file with its place in the model: { node, material, position, normal, uv, colour, index } */
function primitives(file) {
  const { g, accessor } = file;
  const out = [];
  const visit = (i, parent) => {
    const n = g.nodes[i];
    const m = mul(parent, matrixOf(n));
    if (n.mesh !== undefined) {
      for (const p of g.meshes[n.mesh].primitives) {
        const pos = accessor(p.attributes.POSITION);
        const nor = accessor(p.attributes.NORMAL);
        const P = new Float32Array(pos.count * 3);
        const N = new Float32Array(pos.count * 3);
        // uniform scales only, so the same matrix turns the normals
        for (let k = 0; k < pos.count; k++) {
          const [x, y, z] = pos.data.subarray(k * 3, k * 3 + 3);
          const [a, b, c] = nor.data.subarray(k * nor.w, k * nor.w + 3);
          for (let r = 0; r < 3; r++) { P[k * 3 + r] = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]; N[k * 3 + r] = m[r] * a + m[4 + r] * b + m[8 + r] * c; }
          const l = Math.hypot(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]) || 1;
          for (let r = 0; r < 3; r++) N[k * 3 + r] /= l;
        }
        out.push({ node: n.name, material: g.materials[p.material], position: P, normal: N, uv: p.attributes.TEXCOORD_0 !== undefined ? accessor(p.attributes.TEXCOORD_0) : null, colour: p.attributes.COLOR_0 !== undefined ? accessor(p.attributes.COLOR_0) : null, index: p.indices !== undefined ? Array.from(accessor(p.indices).data) : Array.from({ length: pos.count }, (_, k) => k) });
      }
    }
    for (const c of n.children ?? []) visit(c, m);
  };
  for (const r of g.scenes[g.scene ?? 0].nodes) visit(r, ONE);
  return out;
}

// ------------------------------------------------------------------ joining and writing
class Mesh {
  position = []; normal = []; uv = []; colour = []; surf = []; index = [];
  get empty() { return this.index.length === 0; }
  /** `rgb(k)` = colour of point k, `part` = number in the 4th colour channel, `surf` = [roughness, metalness]. */
  add(p, part, rgb, surf = [1, 0], uv = null) {
    const base = this.position.length / 3;
    const n = p.position.length / 3;
    for (let k = 0; k < n; k++) {
      this.position.push(p.position[k * 3], p.position[k * 3 + 1], p.position[k * 3 + 2]);
      this.normal.push(p.normal[k * 3], p.normal[k * 3 + 1], p.normal[k * 3 + 2]);
      const [u, v] = uv ? uv(k) : p.uv ? [p.uv.data[k * 2], p.uv.data[k * 2 + 1]] : [0, 0];
      this.uv.push(u, v);
      this.colour.push(...rgb(k), part / 4);
      this.surf.push(...surf);
    }
    for (const i of p.index) this.index.push(base + i);
  }
}
class GlbWriter {
  chunks = []; length = 0;
  json = { asset: { version: '2.0', generator: 'tools/assets/street/publish.mjs' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }], extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'] };
  view(array, stride, target) {
    const b = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    this.json.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: b.length, target, ...(stride ? { byteStride: stride } : {}) });
    const pad = Buffer.alloc((4 - (b.length % 4)) % 4);
    this.chunks.push(b, pad);
    this.length += b.length + pad.length;
    return this.json.bufferViews.length - 1;
  }
  accessor(a) { this.json.accessors.push(a); return this.json.accessors.length - 1; }
  mesh(name, m, withSurf) {
    if (m.empty) return 0;
    const count = m.position.length / 3;
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    m.position.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); hi[i % 3] = Math.max(hi[i % 3], v); });
    const P = Float32Array.from(m.position);
    const N = new Int8Array(count * 4);
    m.normal.forEach((v, i) => (N[Math.floor(i / 3) * 4 + (i % 3)] = Math.round(v * 127)));
    const byte = (a) => Uint8Array.from(a, (v) => Math.max(0, Math.min(255, Math.round(v * 255))));
    const attributes = {
      POSITION: this.accessor({ bufferView: this.view(P, 12, 34962), componentType: 5126, count, type: 'VEC3', min: lo.map(Math.fround), max: hi.map(Math.fround) }),
      NORMAL: this.accessor({ bufferView: this.view(N, 4, 34962), componentType: 5120, normalized: true, count, type: 'VEC3' }),
      TEXCOORD_0: this.accessor({ bufferView: this.view(Float32Array.from(m.uv), 8, 34962), componentType: 5126, count, type: 'VEC2' }),
      COLOR_0: this.accessor({ bufferView: this.view(byte(m.colour), 4, 34962), componentType: 5121, normalized: true, count, type: 'VEC4' }),
    };
    if (withSurf) {
      const s = new Uint8Array(count * 4);
      m.surf.forEach((v, i) => (s[Math.floor(i / 2) * 4 + (i % 2)] = Math.round(v * 255)));
      attributes._SURF = this.accessor({ bufferView: this.view(s, 4, 34962), componentType: 5121, normalized: true, count, type: 'VEC2' });
    }
    const idx = count > 65535 ? Uint32Array.from(m.index) : Uint16Array.from(m.index);
    const indices = this.accessor({ bufferView: this.view(idx, 0, 34963), componentType: count > 65535 ? 5125 : 5123, count: idx.length, type: 'SCALAR' });
    this.json.meshes.push({ name, primitives: [{ attributes, indices }] });
    this.json.nodes.push({ name, mesh: this.json.meshes.length - 1 });
    this.json.scenes[0].nodes.push(this.json.nodes.length - 1);
    return idx.length / 3;
  }
  write(path) {
    this.json.buffers[0].byteLength = this.length;
    let j = Buffer.from(JSON.stringify(this.json));
    j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]);
    const head = Buffer.alloc(20);
    head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + j.length + this.length, 8); head.writeUInt32LE(j.length, 12); head.write('JSON', 16);
    const bin = Buffer.alloc(8);
    bin.writeUInt32LE(this.length, 0); bin.write('BIN\0', 4);
    writeFileSync(path, Buffer.concat([head, j, bin, ...this.chunks]));
    return 28 + j.length + this.length;
  }
}

// ------------------------------------------------------------------ the street kit
/** Not used: kerbs are real geometry already; no parcel lockers, charging and LED tables in 2005; loose advertising boards. */
const LEFT_OUT = /^(kerb|parcel-locker|pavement-board|rail-low|decal-puddle|sign-bikes-free|sign-residents-free)/;
/**
 * What happens when a vehicle hits it (docs/TODO.md, item 23): `solid` never gives way, `breaks` gives way above
 * `breakSpeed` m/s, `loose` whenever it is hit. Masses are estimates of the real objects in kg.
 */
const KNOCK = [
  [/^lamp-gas-alt/, 'breaks', 260, 14], [/^lamp-(led-street)/, 'breaks', 160, 14], [/^lamp/, 'breaks', 110, 12], [/^traffic-light/, 'breaks', 90, 11],
  [/^bench-concrete/, 'solid', 420], [/^bench/, 'breaks', 60, 6], [/^bin-city/, 'breaks', 45, 5], [/^bin/, 'breaks', 14, 3], [/^wheelie/, 'loose', 14],
  [/^recycling/, 'solid', 600], [/^bollard-steel/, 'breaks', 18, 9], [/^bollard/, 'breaks', 9, 5], [/^(barrier-hoop|cycle-barrier)/, 'breaks', 22, 7],
  [/^fence-(chainlink|picket)/, 'breaks', 12, 4], [/^(fence|railing)/, 'breaks', 40, 7], [/^wall/, 'solid', 900], [/^gate/, 'breaks', 25, 5],
  [/^sign-street/, 'breaks', 16, 5], [/^(sign|stop-sign|hydrant-sign|guidepost)/, 'breaks', 14, 5], [/^shelter/, 'solid', 700], [/^(ticket-machine|cabinet-telecom)/, 'solid', 250],
  [/^(cabinet-power)/, 'breaks', 90, 10], [/^cabinet/, 'breaks', 30, 6], [/^parking-meter/, 'breaks', 70, 9], [/^bike-stand/, 'breaks', 15, 7], [/^bicycle/, 'loose', 16],
  [/^post-box/, 'breaks', 45, 7], [/^litfass/, 'solid', 1500], [/^clock/, 'breaks', 120, 12], [/^info-board/, 'breaks', 60, 7], [/^fountain/, 'solid', 5000],
  [/^play-table/, 'solid', 900], [/^play/, 'solid', 300], [/^picnic/, 'breaks', 80, 8], [/^grit/, 'breaks', 50, 5], [/^planter/, 'solid', 220], [/^(weeds|grass|decal)/, 'loose', 0],
];
/** Metres up to which the full model and the simple one are drawn; smaller things stop sooner. */
const REACH = [
  [/^lamp|^traffic-light|^shelter|^litfass|^clock/, 38, 230], [/^(weeds|grass)/, 22, 45], [/^(sign|stop-sign)/, 26, 130], [/^(bicycle|bike-stand)/, 20, 75],
  [/^(bollard|hydrant|cycle-barrier|barrier)/, 20, 85], [/^(recycling|cabinet|post-box|info-board|play|wall|fence|railing|gate)/, 24, 110], [/./, 24, 90],
];
/** Parts that throw a shadow beyond the nearest band too. */
const TALL = /^(lamp|traffic-light|shelter|litfass|clock|sign|stop-sign|recycling|cabinet-power|cabinet-telecom|wall|info-board)/;
/** The seat side of a shelter stays open to walk into: only its back wall stops anybody. */
const COLLISION = { shelter: { shape: 'box', size: [4, 2.45, 0.2], center: [0, 1.225, 0.62] } };

const PART = { 'street-kit': 0, 'street-signs': 1, 'street-prints': 2, 'street-glow': 3 };
const kit = JSON.parse(readFileSync(join(SRC, 'street/manifest.json'), 'utf8'));
mkdirSync(join(OUT, 'street'), { recursive: true });
const glb = new GlbWriter();
const street = { note: 'Written by tools/assets/street/publish.mjs from the street kit. Do not edit by hand.', models: {}, decals: {}, lamps: {} };
for (const m of kit.models) {
  if (LEFT_OUT.test(m.id)) continue;
  if (m.id.startsWith('decal-')) {
    const [p] = primitives(readGlb(join(SRC, 'street', m.files.near)));
    const at = (sx, sz) => { for (let k = 0; k < 4; k++) if (Math.sign(p.position[k * 3]) === sx && Math.sign(p.position[k * 3 + 2]) === sz) return [p.uv.data[k * 2], p.uv.data[k * 2 + 1]]; throw new Error(`${m.id}: not a plain rectangle`); };
    const [a, b] = [at(-1, -1), at(1, 1)];
    street.decals[m.id] = { size: [m.size[0], m.size[2]], uv: [...a, ...b].map((v) => +v.toFixed(5)) };
    continue;
  }
  const [, knock, mass, breakSpeed] = KNOCK.find(([r]) => r.test(m.id));
  const [, near, far] = REACH.find(([r]) => r.test(m.id));
  const entry = { size: m.size, min: m.min, collision: COLLISION[m.id] ?? m.collision, knock, mass, ...(breakSpeed ? { breakSpeed } : {}), near, far, ...(m.light ? { light: m.light.at } : {}), ...(TALL.test(m.id) ? { tall: true } : {}), tris: {} };
  for (const level of ['near', 'far']) {
    if (!m.files[level]) continue;
    const parts = { opaque: new Mesh(), glass: new Mesh(), cutout: new Mesh() };
    for (const p of primitives(readGlb(join(SRC, 'street', m.files[level])))) {
      const name = p.material.name;
      const c = p.colour;
      const rgb = (k) => (c ? [c.data[k * c.w], c.data[k * c.w + 1], c.data[k * c.w + 2]] : [1, 1, 1]);
      if (name in PART) parts.opaque.add(p, PART[name], rgb);
      else parts[name === 'street-glass' ? 'glass' : 'cutout'].add(p, 0, rgb);
    }
    entry.tris[level] = Object.entries(parts).reduce((sum, [k, mesh]) => sum + glb.mesh(`${m.id}.${level}.${k}`, mesh, false), 0);
  }
  street.models[m.id] = entry;
}
/**
 * 2005: the gas lamps the map marks as taken out still stand. Their model is not mapped any more; on these wider
 * streets with bent masts it was the long "Reihenleuchte", on a straight mast the round one.
 */
const lampFile = JSON.parse(readFileSync(join(SRC, 'street/lamp-models.json'), 'utf8'));
for (const [id, l] of Object.entries(lampFile.lamps)) street.lamps[id] = l.removed ? 'removed' : l.model;
street.lampCredit = lampFile.credit;
const kitBytes = glb.write(join(OUT, 'street/kit.glb'));
writeFileSync(join(OUT, 'street/street.json'), `${JSON.stringify(street)}\n`);
for (const f of ['kit_color.jpg', 'kit_orm.jpg', 'kit_normal.jpg', 'signs.jpg', 'prints.jpg', 'cutout.png', 'decals.png']) copyFileSync(join(SRC, 'street/textures', f), join(OUT, 'street', f));
copyFileSync(join(SRC, 'street/fonts/barlow-semi-condensed-latin-600-normal.woff2'), join(OUT, 'street/barlow-semi-condensed-600.woff2'));
for (const f of ['CC0-1.0.txt', 'OFL-Barlow.txt']) copyFileSync(join(SRC, 'street/licences', f), join(OUT, 'street', f));
copyFileSync(join(SRC, 'street/CREDITS.txt'), join(OUT, 'street/CREDITS.txt'));
console.log(`street: ${Object.keys(street.models).length} models, ${Object.keys(street.decals).length} ground pictures, kit.glb ${(kitBytes / 1e6).toFixed(1)} MB`);

// ------------------------------------------------------------------ the parked cars
/** Where each picture of a model file lies in the common picture (car_atlas.py). */
const ATLAS = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const CAR = { plain: 0, paint: 1, plate: 2, light: 3 };
const vehicles = JSON.parse(readFileSync(join(SRC, 'vehicles/manifest.json'), 'utf8'));
/**
 * Share of each model among parked cars in 2005. The manifest's own shares are for today's streets: fewer
 * off-roaders and crossovers then, more small cars and hatchbacks from the 1990s. `car_hatch_a` (shape of about
 * 2011) and `car_estate_b` (about 2010) are clearly newer than 2005 and stay rare.
 */
const SHARE_2005 = { car_small_a: 0.17, car_small_b: 0.22, car_hatch_b: 0.24, car_hatch_a: 0.03, car_estate_a: 0.14, car_estate_box: 0.02, car_estate_b: 0.02, car_saloon_a: 0.09, car_van_a: 0.05, car_suv_a: 0.02, car_suv_b: 0.02, car_taxi: 0, van_delivery: 0.02 };
const MASS = { car_small_a: 950, car_small_b: 850, car_hatch_b: 1200, car_hatch_a: 1200, car_estate_a: 1450, car_estate_box: 1470, car_estate_b: 1500, car_saloon_a: 1450, car_van_a: 1850, car_suv_a: 1500, car_suv_b: 2100, car_taxi: 1550, van_delivery: 1900 };
const cars = new GlbWriter();
const parked = { note: 'Written by tools/assets/street/publish.mjs from the vehicle models. Do not edit by hand.', colours: vehicles.colours, plates: vehicles.conventions.plates.cells.length, models: {} };

/** A crude body of about 100 triangles from the outline of the simple model: far away, and as the shadow at any distance. */
function hull(prims, box) {
  const [w, h] = [box.halfExtents[0], box.halfExtents[1] * 2 + (box.centre[1] - box.halfExtents[1])];
  const body = prims.filter((p) => !p.node.startsWith('wheel') && p.material.name !== 'contact_shadow');
  const z0 = box.centre[2] - box.halfExtents[2];
  const z1 = box.centre[2] + box.halfExtents[2];
  const N = 10;
  const top = Array.from({ length: N + 1 }, (_, i) => {
    const z = z0 + ((z1 - z0) * i) / N;
    let y = 0.45;
    for (const p of body) {
      for (let t = 0; t < p.index.length; t += 3) {
        const v = [0, 1, 2].map((k) => { const q = p.index[t + k] * 3; return [p.position[q + 1], p.position[q + 2]]; });
        const lo = Math.min(...v.map((q) => q[1]));
        const hi = Math.max(...v.map((q) => q[1]));
        const at = Math.max(z0 + 0.06, Math.min(z1 - 0.06, z));
        if (at < lo || at > hi) continue;
        for (let e = 0; e < 3; e++) { const [a, b] = [v[e], v[(e + 1) % 3]]; if ((a[1] - at) * (b[1] - at) <= 0 && a[1] !== b[1]) y = Math.max(y, a[0] + ((b[0] - a[0]) * (at - a[1])) / (b[1] - a[1])); }
      }
    }
    return { z, y };
  });
  const belt = h * 0.62;
  const m = new Mesh();
  const quad = (pts, part, rgb, rough) => {
    const [a, b, , d] = pts;
    const u = b.map((v, i) => v - a[i]);
    const v = d.map((q, i) => q - a[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n);
    if (l < 1e-6) return;
    m.add({ position: pts.flat(), normal: pts.flatMap(() => n.map((q) => q / l)), index: [0, 1, 2, 0, 2, 3] }, part, () => rgb, [rough, 0], () => ATLAS.white.slice(0, 2));
  };
  const DARK = [0.03, 0.03, 0.032];
  for (let i = 0; i < N; i++) {
    const [p, q] = [top[i], top[i + 1]];
    const [pm, qm] = [Math.min(p.y, belt), Math.min(q.y, belt)];
    const inset = (y) => w * (1 - 0.26 * Math.max(0, Math.min(1, (y - belt) / (h - belt))));
    for (const s of [1, -1]) {
      const side = (a, b, c, d) => (s > 0 ? [a, b, c, d] : [b, a, d, c]);
      quad(side([s * w, 0.24, q.z], [s * w, 0.24, p.z], [s * w, pm, p.z], [s * w, qm, q.z]), CAR.paint, [1, 1, 1], 0.4);
      quad(side([s * w, qm, q.z], [s * w, pm, p.z], [s * inset(p.y), p.y, p.z], [s * inset(q.y), q.y, q.z]), CAR.plain, DARK, 0.1);
    }
    const steep = Math.abs(q.y - p.y) > 0.16 && Math.max(p.y, q.y) > belt + 0.1; // wind-screen and rear window
    quad([[-inset(p.y), p.y, p.z], [-inset(q.y), q.y, q.z], [inset(q.y), q.y, q.z], [inset(p.y), p.y, p.z]], steep ? CAR.plain : CAR.paint, steep ? DARK : [1, 1, 1], steep ? 0.1 : 0.4);
  }
  const [a, b] = [top[0], top[N]];
  quad([[-w, 0.24, a.z], [-w, a.y, a.z], [w, a.y, a.z], [w, 0.24, a.z]], CAR.paint, [0.8, 0.8, 0.8], 0.5);
  quad([[w, 0.24, b.z], [w, b.y, b.z], [-w, b.y, b.z], [-w, 0.24, b.z]], CAR.paint, [0.8, 0.8, 0.8], 0.5);
  return m;
}

const evens = (a) => Array.from(a).filter((_, i) => i % 2 === 0);
const odds = (a) => Array.from(a).filter((_, i) => i % 2 === 1);
/** Pictures that repeat cannot do so inside an atlas: gives every triangle its own points, moved into the first repeat. */
function unrolled(p) {
  if (Math.min(...p.uv.data) > -0.001 && Math.max(...p.uv.data) < 1.001) return p;
  const n = p.index.length;
  const out = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), uv: { data: new Float32Array(n * 2) }, index: Array.from({ length: n }, (_, i) => i), from: (k) => p.index[k] };
  for (let i = 0; i < n; i += 3) {
    const at = [0, 1, 2].map((k) => p.index[i + k]);
    const shift = [0, 1].map((c) => { const m = at.reduce((sum, a) => sum + p.uv.data[a * 2 + c], 0) / 3; return Math.floor(m); });
    at.forEach((a, k) => {
      out.position.set(p.position.subarray(a * 3, a * 3 + 3), (i + k) * 3);
      out.normal.set(p.normal.subarray(a * 3, a * 3 + 3), (i + k) * 3);
      for (const c of [0, 1]) out.uv.data[(i + k) * 2 + c] = Math.max(0, Math.min(1, p.uv.data[a * 2 + c] - shift[c]));
    });
  }
  return out;
}
for (const id of Object.keys(SHARE_2005)) {
  const v = vehicles.vehicles[id];
  const file = { near: readGlb(join(SRC, 'vehicles', v.files.near)), far: readGlb(join(SRC, 'vehicles', v.files.far)) };
  const entry = { size: [v.size.width, v.size.height, v.size.length], box: v.collisionBox, wheels: Object.values(v.wheelCentres).map((c) => [c[0], c[2]]), share: SHARE_2005[id], mass: MASS[id], ...(id === 'car_taxi' || id === 'van_delivery' ? { paint: v.defaultTint } : {}), tris: {} };
  for (const level of ['near', 'far']) {
    const opaque = new Mesh();
    const glass = new Mesh();
    const prims = primitives(file[level]);
    for (const p of prims) {
      const { name, pbrMetallicRoughness: s = {} } = p.material;
      if (name === 'dirt') continue; // a film of transparent dirt: not worth its price on a parked car
      if (name === 'contact_shadow') {
        const xs = p.position.filter((_, i) => i % 3 === 0);
        const zs = p.position.filter((_, i) => i % 3 === 2);
        entry.shadow = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)].map((q) => +q.toFixed(3));
        continue;
      }
      const base = s.baseColorFactor ?? [1, 1, 1, 1];
      const c = p.colour;
      const own = (k) => [0, 1, 2].map((i) => (c ? c.data[k * c.w + i] : 1));
      const tinted = (k) => own(k).map((q, i) => q * base[i]);
      const surf = [s.roughnessFactor ?? 1, s.metallicFactor ?? 1];
      const t = s.baseColorTexture;
      const image = t && !['tyre'].includes(name) ? createHash('md5').update(file[level].image(file[level].g.textures[t.index].source ?? file[level].g.textures[t.index].extensions.EXT_texture_webp.source)).digest('hex') : null;
      const rect = ATLAS[image ?? 'white'];
      if (!rect) throw new Error(`${id}: picture of ${name} is not in the atlas`);
      const q = image ? unrolled(p) : p;
      const place = (k) => (image ? [rect[0] + rect[2] * q.uv.data[k * 2], rect[1] + rect[3] * q.uv.data[k * 2 + 1]] : rect.slice(0, 2));
      const from = q.from ?? ((k) => k);
      if (name === 'glass' || name === 'glass_dark' || name === 'lamp_glass') glass.add(p, base[3], () => base.slice(0, 3), surf, place);
      else if (name === 'paint') opaque.add(q, CAR.paint, (k) => own(from(k)), [0.38, 0.3], place);
      else if (name === 'plate') {
        // every plate shows cell 0; the material moves it to the car's own cell
        parked.plateCell = [rect[2] / 2, rect[3] / 8];
        const u0 = Math.floor(Math.min(...evens(p.uv.data)) / 0.5 + 1e-6) * 0.5;
        const v0 = Math.floor(Math.min(...odds(p.uv.data)) / 0.125 + 1e-6) * 0.125;
        opaque.add(p, CAR.plate, () => [1, 1, 1], surf, (k) => [rect[0] + rect[2] * (p.uv.data[k * 2] - u0), rect[1] + rect[3] * (p.uv.data[k * 2 + 1] - v0)]);
      } else if (name === 'tyre') opaque.add(p, CAR.plain, () => [0.022, 0.022, 0.023], [0.93, 0], place);
      else opaque.add(q, name.startsWith('light_') ? CAR.light : CAR.plain, (k) => tinted(from(k)), surf, place);
    }
    entry.tris[level] = cars.mesh(`${id}.${level}.opaque`, opaque, true) + cars.mesh(`${id}.${level}.glass`, glass, true);
    if (level === 'far') entry.tris.hull = cars.mesh(`${id}.hull.opaque`, hull(prims, v.collisionBox), true);
  }
  parked.models[id] = entry;
}
const carBytes = cars.write(join(OUT, 'vehicles/parked.glb'));
writeFileSync(join(OUT, 'vehicles/parked.json'), `${JSON.stringify(parked)}\n`);
// CC BY asks to say what was changed
writeFileSync(join(OUT, 'vehicles/CREDITS.txt'), `${readFileSync(join(SRC, 'vehicles/CREDITS.txt'), 'utf8').trimEnd()}\n\nparked.glb and parked.webp (parked cars) are joined from the models above and changed further: tyre and dirt\npictures left out, all pictures put together into one, a far outline added to each car.\n`);
console.log(`cars: ${Object.keys(parked.models).length} models, parked.glb ${(carBytes / 1e6).toFixed(1)} MB`);
for (const [id, e] of Object.entries(parked.models)) console.log(' ', id, JSON.stringify(e.tris));
