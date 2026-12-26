// Lane arrows from the open map, laid on the real streets of the world (skipped where the world has none).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import data from '@region/content/traffic/lane-arrows.json';
import type { Manifest } from '../../src/core/types';
import { layArrows, rowsOf, type ArrowData, type PlacedArrow, type Surface } from '../../src/world/lane-arrows';
import { worldDir } from './helpers';

const DATA = data as unknown as ArrowData;
const dir = worldDir();
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;

async function surfaces(id: string): Promise<Surface[]> {
  const out: Surface[] = [];
  for (const file of ['roads.glb', 'markings.glb']) {
    const path = join(dir, manifest.roads!.path, id, file);
    if (!existsSync(path)) continue;
    const gltf = await new GLTFLoader().parseAsync(new Uint8Array(readFileSync(path)).buffer, '');
    for (const o of gltf.scene.children as THREE.Mesh[]) out.push({ geometry: o.geometry, kind: String(o.userData.kind) });
  }
  return out;
}

describe('lane arrows', () => {
  it('the file names only arrows the paint can show, with a lane count that fits', () => {
    expect(DATA.credit).toContain('OpenStreetMap');
    for (const [id, rows] of Object.entries(DATA.squares)) {
      const [i, j] = id.split('_').map(Number) as [number, number];
      for (const [x, z, , width, both, words] of rows) {
        const lanes = words.split('|');
        expect(lanes.every((w) => /^(l?s?r?)$/.test(w)) && lanes.some(Boolean), `${id} ${words}`).toBe(true);
        expect(Math.floor(x / 500) === i && Math.floor(z / 500) === j, `${id} ${x} ${z}`).toBe(true);
        expect(width).toBeGreaterThan(1.5);
        if (both) expect(both).toBeGreaterThan(lanes.length);
      }
    }
  });

  it('outside its area, or without a file, the baked arrows stay', () => {
    expect(rowsOf(null, '0_-1', 0, -500)).toBeNull();
    expect(rowsOf(DATA, '100_0', 50000, 0)).toBeNull();
    expect(rowsOf(DATA, 'no such square', 0, 0)).toEqual([]);
  });

  it.runIf(manifest.roads?.tiles.includes('0_-2'))('every row of the start squares lies on the street, none on another', async () => {
    const all: PlacedArrow[] = [];
    for (const t of manifest.tiles.filter((q) => manifest.roads!.tiles.includes(q.id))) {
      const rows = rowsOf(DATA, t.id, t.x0, t.z0);
      if (!rows?.length) continue;
      const built = await surfaces(t.id);
      const from = performance.now();
      let [last, longest] = [from, 0];
      const { arrows, pieces } = await layArrows(rows, built, () => {
        const now = performance.now();
        [longest, last] = [Math.max(longest, now - last), now];
        return undefined;
      });
      if (process.env.ARROWS_OUT) console.log(t.id, 'ms', Math.round(performance.now() - from), 'longest step', longest.toFixed(1), 'triangles', pieces.reduce((n, p) => n + p.geometry.index!.count / 3, 0));
      all.push(...arrows);
      for (const p of pieces) {
        const [P, N] = [p.geometry.getAttribute('position'), p.geometry.getAttribute('normal')];
        expect(P.count).toBe(N.count);
        for (let k = 0; k < P.count; k++) expect(Number.isFinite(P.getY(k))).toBe(true);
      }
    }
    if (process.env.ARROWS_OUT) writeFileSync(process.env.ARROWS_OUT, JSON.stringify(all));
    expect(all.length).toBeGreaterThan(40);
    // 1 m wide, 5 m long: two side by side have air between them (narrowest lanes of the start squares: 1.6 m)
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.x} ${a.z}`).toBeGreaterThan(1.4)));
  });
});
