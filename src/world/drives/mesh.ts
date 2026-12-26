// Draws the drives (plan.ts) as paving on the ground, with the materials of the streets.
import * as THREE from 'three';
import { geometryOf } from '../meshes';
import type { Drive } from './plan';

/** Above the ground, a little more than other level paving. */
const LEVEL = 0.026;
const ROW = 0.8;

/** u = metres from the door, v = metres along the front. */
export function driveMeshes(drives: readonly Drive[], heightAt: (x: number, z: number) => number | null): { kind: string; geometry: THREE.BufferGeometry }[] {
  const out: { kind: string; geometry: THREE.BufferGeometry }[] = [];
  for (const red of [false, true]) {
    const pos: number[] = [];
    const nrm: number[] = [];
    const uv: number[] = [];
    const mask: number[] = [];
    const idx: number[] = [];
    for (const d of drives) {
      const most = Math.max(...d.lanes.map((l) => l.long));
      if (d.red !== red || most < 0.5) continue; // the door opens onto the pavement
      const rows = Math.max(1, Math.ceil(most / ROW));
      // the back edge of a raised pavement (tools/bake/roads_geom.py, lift_raised)
      const lip = d.pavement === null || d.pavement < 0.2 ? LEVEL : 0.012 + Math.max(0.045, 0.12 - 0.025 * d.pavement);
      const first = pos.length / 3;
      let side = 0;
      for (const [k, l] of d.lanes.entries()) {
        if (k) side += Math.hypot(l.x - d.lanes[k - 1]!.x, l.z - d.lanes[k - 1]!.z);
        for (let r = 0; r <= rows; r++) {
          const t = Math.max(l.long, 0.05) * (r / rows);
          const [x, z] = [l.x + d.nx * t, l.z + d.nz * t];
          const rise = l.long > most - 2.5 ? Math.max(0, 1 - (l.long - t) / 0.9) : 0;
          pos.push(x, (heightAt(x, z) ?? 0) + LEVEL + (lip - LEVEL) * rise, z);
          nrm.push(0, 1, 0);
          uv.push(t, side);
          mask.push(r ? 0 : 0.3, 1);
        }
      }
      const w = rows + 1;
      for (let k = 0; k + 1 < d.lanes.length; k++) {
        for (let r = 0; r < rows; r++) {
          const a = first + k * w + r;
          idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
        }
      }
    }
    if (idx.length) out.push({ kind: red ? 'drive_paving_red' : 'drive_paving_grey', geometry: geometryOf({ position: [pos, 3], normal: [nrm, 3], uv: [uv, 2], uv1: [mask, 2] }, idx) });
  }
  return out;
}
