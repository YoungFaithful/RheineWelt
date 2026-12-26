// Reference reader for the overview tier. Plain JavaScript, no imports; formats in tools/bake/full_area/overview_format.md.
// Every function returns plain arrays in WORLD metres, ready for a three.js BufferGeometry.

/** Splits one {tile}.bin. x0, z0: the tile's corner from manifest.json. */
export function readTile(buffer, x0, z0) {
  const v = new DataView(buffer)
  if (v.getUint32(0, false) !== 0x4f565731) throw new Error('not an OVW1 file')
  const [oGrid, oEdge, oBlocks, oTrees] = [4, 8, 12, 16].map((o) => v.getUint32(o, true))
  const grid = Float32Array.from(new Uint16Array(buffer, oGrid, 51 * 51), (h) => h / 100)
  const e = Float32Array.from(new Uint16Array(buffer, oEdge, 4 * 251), (h) => h / 100)
  const edges = { north: e.subarray(0, 251), south: e.subarray(251, 502), west: e.subarray(502, 753), east: e.subarray(753, 1004) }
  return { grid, ground: groundMesh(grid, edges, x0, z0), blocks: blockMesh(buffer, oBlocks, x0, z0), trees: treeList(buffer, oTrees, x0, z0) }
}

/** Ground: 10 m cells inside; along the border, fans that end on the 2 m samples of the detailed tiles. */
function groundMesh(grid, edges, x0, z0) {
  const pos = []
  const uv = []
  const index = []
  const put = (x, z, y) => {
    pos.push(x0 + x, y, z0 + z)
    uv.push(x / 500, 1 - z / 500)
    return pos.length / 3 - 1
  }
  const at = (i, j) => grid[j * 51 + i]
  const inner = [] // samples 1..49, the outer ring comes from `edges`
  for (let j = 1; j < 50; j++) for (let i = 1; i < 50; i++) inner.push(put(i * 10, j * 10, at(i, j)))
  const id = (i, j) => inner[(j - 1) * 49 + i - 1]
  for (let j = 1; j < 49; j++) {
    for (let i = 1; i < 49; i++) index.push(id(i, j), id(i, j + 1), id(i + 1, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1))
  }
  // side: border point k (0..250, every 2 m) and inner point m (1..49) as functions
  const side = (border, innerAt, flip) => {
    const b = []
    for (let k = 0; k <= 250; k++) b.push(border(k))
    const tri = (p, q, r) => (flip ? index.push(p, r, q) : index.push(p, q, r))
    for (let k = 0; k < 250; k++) {
      const m = Math.min(49, Math.max(1, Math.round((k + 0.5) / 5)))
      tri(b[k], innerAt(m), b[k + 1])
    }
    for (let m = 1; m < 49; m++) tri(b[m * 5 + 2], innerAt(m), innerAt(m + 1)) // k = 5m+2 is the last border point of m's fan
    return b
  }
  side((k) => put(k * 2, 0, edges.north[k]), (m) => id(m, 1), false)
  side((k) => put(k * 2, 500, edges.south[k]), (m) => id(m, 49), true)
  side((k) => put(0, k * 2, edges.west[k]), (m) => id(1, m), true)
  side((k) => put(500, k * 2, edges.east[k]), (m) => id(49, m), false)
  return { position: new Float32Array(pos), uv: new Float32Array(uv), index: new Uint32Array(index) }
}

/** All blocks of a tile as one mesh, flat normals, colours sRGB 0..255. */
function blockMesh(buffer, offset, x0, z0) {
  const v = new DataView(buffer)
  const [count, ringTotal, cornerTotal, triTotal] = [0, 4, 8, 12].map((o) => v.getUint32(offset + o, true))
  const oRec = offset + 16
  const corners = new Int16Array(buffer, oRec + 16 * count, cornerTotal * 2)
  const ringLengths = new Uint8Array(buffer, oRec + 16 * count + 4 * cornerTotal, ringTotal)
  const tris = new Uint8Array(buffer, oRec + 16 * count + 4 * cornerTotal + ringTotal, triTotal * 3)
  const nv = cornerTotal * 5 // one per corner on the roof, four per wall
  const position = new Float32Array(nv * 3)
  const normal = new Int8Array(nv * 3)
  const color = new Uint8Array(nv * 3)
  const index = new Uint32Array((triTotal + cornerTotal * 2) * 3)
  let c = 0, r = 0, t = 0, p = 0, q = 0
  for (let b = 0; b < count; b++) {
    const o = oRec + 16 * b
    const n = v.getUint8(o)
    const rings = v.getUint8(o + 1)
    const nt = v.getUint16(o + 2, true)
    const base = v.getUint16(o + 4, true) / 100
    const top = v.getUint16(o + 6, true) / 100
    const roof = [v.getUint8(o + 8), v.getUint8(o + 9), v.getUint8(o + 10)]
    const wall = [v.getUint8(o + 11), v.getUint8(o + 12), v.getUint8(o + 13)]
    const X = (k) => x0 + corners[(c + k) * 2] / 50
    const Z = (k) => z0 + corners[(c + k) * 2 + 1] / 50
    const vertex = (x, y, z, nx, ny, nz, rgb) => {
      position.set([x, y, z], p * 3)
      normal.set([Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127)], p * 3)
      color.set(rgb, p * 3)
      return p++
    }
    const first = p
    for (let k = 0; k < n; k++) vertex(X(k), top, Z(k), 0, 1, 0, roof)
    for (let k = 0; k < nt; k++, t++) {
      const [i, j, l] = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]]
      const up = (Z(j) - Z(i)) * (X(l) - X(i)) - (X(j) - X(i)) * (Z(l) - Z(i)) > 0 // y of the triangle's normal
      index.set(up ? [first + i, first + j, first + l] : [first + i, first + l, first + j], q)
      q += 3
    }
    let start = 0
    for (let g = 0; g < rings; g++) {
      const len = ringLengths[r++]
      for (let k = 0; k < len; k++) {
        const i = start + k
        const j = start + ((k + 1) % len)
        const dx = X(j) - X(i)
        const dz = Z(j) - Z(i)
        const L = Math.hypot(dx, dz) || 1
        const [nx, nz] = [dz / L, -dx / L] // solid on the left of the ring in (x, z): this points away from it
        const a = vertex(X(i), base, Z(i), nx, 0, nz, wall)
        vertex(X(j), base, Z(j), nx, 0, nz, wall)
        vertex(X(j), top, Z(j), nx, 0, nz, wall)
        vertex(X(i), top, Z(i), nx, 0, nz, wall)
        index.set([a, a + 2, a + 1, a, a + 3, a + 2], q)
        q += 6
      }
      start += len
    }
    c += n
  }
  return { position, normal, color, index, count }
}

/** x, z world metres; h height above the ground; r crown radius; green 0 bare .. 1 evergreen or grass-green; seed 0..255. */
function treeList(buffer, offset, x0, z0) {
  const v = new DataView(buffer)
  const n = v.getUint32(offset, true)
  const out = []
  for (let k = 0; k < n; k++) {
    const o = offset + 4 + 8 * k
    out.push({ x: x0 + v.getUint16(o, true) / 100, z: z0 + v.getUint16(o + 2, true) / 100, h: v.getUint8(o + 4) / 4, r: v.getUint8(o + 5) / 10, green: v.getUint8(o + 6) / 255, seed: v.getUint8(o + 7) })
  }
  return out
}

/** Height of the drawn ground at a world point inside the tile, from the 10 m grid (for standing trees on it). */
export function heightAt(grid, x0, z0, x, z) {
  const u = Math.min(49.9999, Math.max(0, (x - x0) / 10))
  const w = Math.min(49.9999, Math.max(0, (z - z0) / 10))
  const i = Math.floor(u), j = Math.floor(w), a = u - i, b = w - j
  const h = (p, q) => grid[q * 51 + p]
  return a + b <= 1 ? h(i, j) + a * (h(i + 1, j) - h(i, j)) + b * (h(i, j + 1) - h(i, j)) : h(i + 1, j + 1) + (1 - a) * (h(i, j + 1) - h(i + 1, j + 1)) + (1 - b) * (h(i + 1, j) - h(i + 1, j + 1))
}
