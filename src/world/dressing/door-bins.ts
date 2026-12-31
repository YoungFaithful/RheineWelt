// The wheelie bins beside the front doors (switch `doorBins`). The houses bring them as a fitting of the wall, drawn but not
// solid. Here they become things of the street kit, on the same spot and of the kind their lid shows: from there on body,
// look and falling over are those of the other bins (bin-look.ts, src/player/knock.ts).
import * as THREE from 'three';
import type { Placed } from './catalogue';
import { face } from './geometry';
import type { BinKind } from './bin-look';

/** Colours of the lids, sRGB, as tools/bake/facade_gen.py gives them out. */
const LIDS: Record<BinKind, [number, number, number]> = { rest: [0.24, 0.25, 0.26], paper: [0.12, 0.26, 0.52], yellow: [0.85, 0.7, 0.1], bio: [0.36, 0.23, 0.14] };
const lids = Object.entries(LIDS).map(([kind, c]) => ({ kind, c: new THREE.Color().setRGB(...c, THREE.SRGBColorSpace) }));
/** Metres from the wall to the middle of the bin: the fitting reaches from 8 to 74 cm. */
const OUT = 0.41;
/** Two whose middles are nearer than this stand in one another: the street kit may have put one there as well. */
const SAME = 0.4;

/** `lid` in linear light. */
export function kindOfLid(lid: { r: number; g: number; b: number }): BinKind {
  const far = (c: THREE.Color): number => (c.r - lid.r) ** 2 + (c.g - lid.g) ** 2 + (c.b - lid.b) ** 2;
  return lids.reduce((a, b) => (far(b.c) < far(a.c) ? b : a)).kind as BinKind;
}

/** What is left of the fitting `bin` in the picture of the houses, as things; `others` stand there already. */
export function doorBins(meshes: readonly THREE.InstancedMesh[], others: readonly Pick<Placed, 'model' | 'x' | 'z'>[] = []): Placed[] {
  const out: Placed[] = [];
  const there = others.filter((o) => o.model.startsWith('wheelie-')).map(({ x, z }) => ({ x, z }));
  const m = new THREE.Matrix4();
  for (const mesh of meshes) {
    const tint = mesh.geometry.getAttribute('iTint2');
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      const e = m.elements;
      const [ox, oz] = [e[8]!, e[10]!]; // out of the wall
      if (Math.hypot(ox, oz) < 0.5) continue; // taken out of the picture: something else stands before this wall
      const [x, z] = [e[12]! + ox * OUT, e[14]! + oz * OUT];
      if (there.some((o) => Math.hypot(o.x - x, o.z - z) < SAME)) continue;
      there.push({ x, z });
      out.push({ id: `doorbin:${Math.round(x * 10)}_${Math.round(z * 10)}`, model: `wheelie-${kindOfLid({ r: tint.getX(i), g: tint.getY(i), b: tint.getZ(i) })}`, x, y: e[13]!, z, rotation: face(ox, oz), invented: true });
    }
  }
  return out;
}
