// Wheelie bins, litter bins, letter boxes and traffic lights in the place of the kit's plain ones (tools/assets/finer/bins.py). They stand
// where the rules put them; which look one has (clean, worn, 240 litres, lid ajar) comes from its place and is chosen only
// when it is drawn, so that planning, collisions and what a car knocks over know nothing of it. The same file holds the bin,
// the letter box, the bell plate and the plant tub that the houses carry at their doors. The traffic lights keep the lenses where
// src/signals/lenses.ts lays the light.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import type { Placed, StreetCatalogue } from '../dressing/catalogue';
import { hash } from '../dressing/geometry';
import { shapes, type Shapes } from './load';

/** Endings of the looks in the file, each with the share of things that get it at most. */
const WHEELIE: [string, number][] = [['', 0.4], ['-b', 0.62], ['-c', 0.86], ['-d', 1]];
const TWO: [string, number][] = [['', 0.6], ['-b', 1]];
const LOOKS: Record<string, [string, number][]> = {
  'wheelie-rest': WHEELIE, 'wheelie-paper': WHEELIE, 'wheelie-bio': WHEELIE, 'wheelie-yellow': WHEELIE,
  'bin-green-single': TWO, 'bin-green-pole': TWO, 'bin-city': TWO, 'post-box': TWO,
  'traffic-light-red': TWO, 'traffic-light-green': TWO,
};
const TRIS: Record<string, { near: number; far: number }> = {
  traffic: { near: 4000, far: 500 },
  wheelie: { near: 1820, far: 150 }, 'bin-green-single': { near: 1036, far: 100 }, 'bin-green-pole': { near: 1962, far: 190 }, 'bin-city': { near: 1698, far: 146 }, 'post-box': { near: 1042, far: 102 },
};

let made: Promise<Shapes> | null = null;
let here = false;
const all = (): Promise<Shapes> =>
  (made ??= isOn('finerProps')
    ? shapes('bins.glb', ['position', 'normal', 'uv', 'color'], 4).then((s) => ((here = true), s)).catch((e) => {
        console.warn('world: finer bins and letter boxes not loaded, the simple ones are drawn', e);
        return new Map();
      })
    : Promise.resolve(new Map()));

export function withFinerBins(kit: StreetCatalogue): StreetCatalogue {
  if (!isOn('finerProps')) return kit;
  const models = { ...kit.models };
  for (const [id, looks] of Object.entries(LOOKS)) {
    const m = models[id];
    if (!m) continue;
    // `tall`: the simple shape throws the shadow where the nearest band ends
    for (const [end] of looks) models[id + end] = { ...m, tris: TRIS[/^(wheelie|traffic)/.exec(id)?.[0] ?? id]!, near: id.startsWith('traffic') ? 26 : 16, tall: true };
  }
  return { ...kit, models };
}

/** Meshes named as in kit.glb, to be laid over them. */
export const finerBinShapes = async (): Promise<Shapes> => new Map([...(await all())].filter(([name]) => !name.startsWith('house.')));

/** A thing as it is drawn: its look, a few degrees and a hair of size of its own. */
export function finerLook(o: Placed): Placed {
  const looks = here && LOOKS[o.model];
  if (!looks) return o;
  const r = hash(o.x, o.z);
  const model = o.model + looks.find(([, to]) => r < to)![0];
  if (!o.model.startsWith('wheelie')) return { ...o, model };
  return { ...o, model, rotation: o.rotation + 0.09 * (hash(o.z, o.x) - 0.5), scale: (o.scale ?? 1) * (0.985 + 0.03 * hash(o.x + 7, o.z)) };
}

/** Parts for the kit of the houses in its own layout: the fourth colour channel is the kind of surface, nothing stretches with the size. */
export async function finerDoorThings(): Promise<Map<string, THREE.BufferGeometry>> {
  const out = new Map<string, THREE.BufferGeometry>();
  for (const [name, s] of await all()) {
    if (!name.startsWith('house.')) continue;
    const [g, c] = [new THREE.BufferGeometry(), s.getAttribute('color')];
    const [own, kind] = [new Float32Array(c.count * 3), new Float32Array(c.count)];
    for (let i = 0; i < c.count; i++) {
      own.set([c.getX(i), c.getY(i), c.getZ(i)], i * 3);
      kind[i] = Math.round(c.getW(i) * 4);
    }
    g.index = s.index;
    for (const k of ['position', 'normal']) g.setAttribute(k, s.getAttribute(k));
    g.setAttribute('aOwn', new THREE.BufferAttribute(own, 3));
    g.setAttribute('_anchor', new THREE.BufferAttribute(new Float32Array(c.count * 4), 4));
    g.setAttribute('_kind', new THREE.BufferAttribute(kind, 1));
    out.set(name.slice('house.'.length), g);
  }
  return out;
}
