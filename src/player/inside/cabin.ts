// What the inside of a vehicle's model is like, measured on its own shapes: how high the roof is over the driver, where
// the windscreen is, how near the dashboard comes. And which triangles of it have to go while one sits there: the
// model's own steering wheel and dials make way for ones that move.
import * as THREE from 'three';

type Sort = 'body' | 'glass' | 'inside';
interface Part {
  mesh: THREE.Mesh;
  sort: Sort;
  /** Nine numbers a triangle, in the body's frame: only those round the driver; `ids` = which of the mesh they are. */
  tris: Float32Array;
  ids: number[];
}

const sortOf = (m: THREE.Material): Sort | null => {
  if (/dirt|shadow/.test(m.name)) return null;
  if (m.transparent) return 'glass';
  return m.name === 'paint' || m.userData['paint'] ? 'body' : 'inside';
};

export class Cabin {
  private parts: Part[] = [];

  /** Reads the meshes of the body once, as far as they reach into the space round the driver (z from `ahead` to `behind`). */
  constructor(body: THREE.Object3D, ahead: number, behind: number) {
    body.updateWorldMatrix(true, true);
    const back = body.matrixWorld.clone().invert();
    const into = new THREE.Matrix4();
    const p = new THREE.Vector3();
    body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.userData['cockpit'] || mesh.parent?.name === 'plain') return; // 'plain' = its shape from afar
      const sort = sortOf(mesh.material);
      if (!sort) return;
      into.multiplyMatrices(back, mesh.matrixWorld);
      const at = mesh.geometry.getAttribute('position');
      const { index } = mesh.geometry;
      const n = index?.count ?? at.count;
      const all = new Float32Array(at.count * 3);
      for (let i = 0; i < at.count; i++) p.fromBufferAttribute(at, i).applyMatrix4(into).toArray(all, i * 3);
      const [near, ids]: [number[], number[]] = [[], []];
      for (let i = 0; i + 2 < n; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k) * 3) as [number, number, number];
        const [z0, z1, z2] = [all[a + 2]!, all[b + 2]!, all[c + 2]!];
        if (Math.min(z0, z1, z2) > behind || Math.max(z0, z1, z2) < ahead) continue;
        ids.push(i);
        for (const v of [a, b, c]) near.push(all[v]!, all[v + 1]!, all[v + 2]!);
      }
      if (ids.length) this.parts.push({ mesh, sort, tris: new Float32Array(near), ids });
    });
  }

  /** Metres from `from` along the unit vector `dir` to the first thing of these sorts; null = nothing within `far`. */
  ray(from: THREE.Vector3, dir: THREE.Vector3, sorts: readonly Sort[], far: number, skip?: (m: THREE.Mesh) => boolean): number | null {
    let best = far;
    for (const { mesh, sort, tris: t } of this.parts) {
      if (!sorts.includes(sort) || skip?.(mesh)) continue;
      for (let i = 0; i < t.length; i += 9) {
        const [ax, ay, az] = [t[i]!, t[i + 1]!, t[i + 2]!];
        const [ux, uy, uz, vx, vy, vz] = [t[i + 3]! - ax, t[i + 4]! - ay, t[i + 5]! - az, t[i + 6]! - ax, t[i + 7]! - ay, t[i + 8]! - az];
        const [px, py, pz] = [dir.y * vz - dir.z * vy, dir.z * vx - dir.x * vz, dir.x * vy - dir.y * vx];
        const det = ux * px + uy * py + uz * pz;
        if (Math.abs(det) < 1e-10) continue;
        const [sx, sy, sz] = [from.x - ax, from.y - ay, from.z - az];
        const u = (sx * px + sy * py + sz * pz) / det;
        if (u < 0 || u > 1) continue;
        const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux];
        const v = (dir.x * qx + dir.y * qy + dir.z * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const d = (vx * qx + vy * qy + vz * qz) / det;
        if (d > 1e-3 && d < best) best = d;
      }
    }
    return best < far ? best : null;
  }

  /** Corners of the glass in front of a point, from the driver's left below, round to the left above; null = none. */
  screen(before: number): [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] | null {
    const best = [-Infinity, -Infinity, -Infinity, -Infinity];
    const out = best.map(() => new THREE.Vector3());
    const [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const { sort, tris } of this.parts) {
      if (sort !== 'glass') continue;
      for (let i = 0; i < tris.length; i += 9) {
        a.fromArray(tris, i);
        b.fromArray(tris, i + 3);
        c.fromArray(tris, i + 6);
        if ((a.z + b.z + c.z) / 3 > before || Math.min(a.y, b.y, c.y) < 0.75) continue; // a lamp's glass
        n.subVectors(b, a).cross(c.clone().sub(a));
        if (n.length() / Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) < 0.02) continue; // the edge of a pane
        n.normalize();
        if (Math.abs(n.x) > 0.62) continue; // a side window
        for (const p of [a, b, c]) {
          [-p.x - 2 * p.y, p.x - 2 * p.y, p.x + 2 * p.y, -p.x + 2 * p.y].forEach((v, k) => {
            if (v > best[k]!) {
              best[k] = v;
              out[k]!.copy(p);
            }
          });
        }
      }
    }
    return best.every(Number.isFinite) && out[1]!.x - out[0]!.x > 0.5 && out[3]!.y - out[0]!.y > 0.15 ? (out as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]) : null;
  }

  /** Prepares the model without the triangles `gone` names by its corners and their middle; the returned function takes them out and puts them back. */
  without(gone: (corners: readonly THREE.Vector3[], middle: THREE.Vector3, mesh: THREE.Mesh) => boolean): (out: boolean) => void {
    // a stand-in beside the real part: dents and new paint keep working on the real one meanwhile
    const swaps: { mesh: THREE.Mesh; less: THREE.Mesh }[] = [];
    const c = [0, 1, 2].map(() => new THREE.Vector3());
    const mid = new THREE.Vector3();
    for (const { mesh, sort, tris, ids } of this.parts) {
      if (sort !== 'inside') continue;
      const out = new Set(ids.filter((_, i) => {
        c.forEach((p, k) => p.fromArray(tris, i * 9 + k * 3));
        return gone(c, mid.copy(c[0]!).add(c[1]!).add(c[2]!).divideScalar(3), mesh);
      }));
      if (!out.size) continue;
      const { geometry: whole } = mesh;
      const { index } = whole;
      const n = index?.count ?? whole.getAttribute('position').count;
      const kept: number[] = [];
      for (let i = 0; i + 2 < n; i += 3) if (!out.has(i)) for (let k = 0; k < 3; k++) kept.push(index ? index.getX(i + k) : i + k);
      const less = new THREE.BufferGeometry(); // the points stay shared
      for (const [name, a] of Object.entries(whole.attributes)) less.setAttribute(name, a);
      less.setIndex(kept);
      const stand = new THREE.Mesh(less, mesh.material);
      stand.position.copy(mesh.position);
      stand.quaternion.copy(mesh.quaternion);
      stand.scale.copy(mesh.scale);
      stand.userData = { ...mesh.userData, cockpit: true };
      stand.visible = false;
      mesh.parent!.add(stand);
      swaps.push({ mesh, less: stand });
    }
    return (out) => {
      for (const { mesh, less } of swaps) [mesh.visible, less.visible] = [!out, out];
    };
  }
}
