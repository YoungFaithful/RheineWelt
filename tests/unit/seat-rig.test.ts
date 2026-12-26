// The driver's place (hands, live dials, eye) in every kind of vehicle that has one, before its file is there and after.
import { readFileSync } from 'node:fs';
import type * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/core/switches', async (all) => ({ ...(await all<object>()), isOn: (s: string) => ['insideViews', 'carInteriors', 'carRims', 'carGlass', 'airModels'].includes(s) }));
const { Models } = await import('../../src/core/models');
const { Inside, hasSeat } = await import('../../src/player/inside');
const { KINDS, STREET_KINDS } = await import('../../src/vehicles/kinds');
const { dressVehicle } = await import('../../src/vehicles/paint');
const { refit } = await import('../../src/vehicles/file-cabins');

/** The file without its pictures, which node cannot open. */
async function read(path: string): Promise<GLTF> {
  const b = readFileSync(`public/models/${path}`);
  const n = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + n).toString('utf8'), (k, v: unknown) => (/Texture$/.test(k) || ['textures', 'images', 'extensionsRequired'].includes(k) ? undefined : v)) as object;
  let text = Buffer.from(JSON.stringify(json));
  text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const head = Buffer.from(b.subarray(0, 20));
  const rest = b.subarray(20 + n);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  const all = Uint8Array.from(Buffer.concat([head, text, rest]));
  return refit(path, dressVehicle(path, await new GLTFLoader().parseAsync(all.buffer, '')));
}

const files = new Map<string, Promise<GLTF>>();
const models = new Models();
Object.assign(models, {
  manifest: JSON.parse(readFileSync('public/models/manifest.json', 'utf8')) as object,
  file: (path: string) => files.get(path) ?? files.set(path, read(path)).get(path)!,
});

const seats = [...KINDS.values(), ...STREET_KINDS.values()].filter((k) => k.group !== 'air' && hasSeat(k));

describe('the seat to look from', () => {
  it('there is one in all cars, vans, lorries and buses', () => {
    expect(seats.length).toBeGreaterThan(35);
    expect([...KINDS.values(), ...STREET_KINDS.values()].filter((k) => k.group === 'car' && !hasSeat(k))).toEqual([]);
  });

  it.each(seats.map((k) => [k.id, k] as const))('%s: hands, live dials and the eye, also once the file has come', async (_, kind) => {
    const view = kind.view(models);
    const inside = new Inside(true);
    const early = inside.open(view, kind)!; // still the stand-in, for a car from a file
    const first = view.body.children[0];
    await Promise.all(files.values());
    await new Promise((done) => setTimeout(done, 0));
    // what the next picture asks for
    const place = inside.open(view, kind)!;
    if (view.body.children[0] !== first) expect(place, 'made anew on the real car').not.toBe(early);
    expect(place.stale()).toBe(false);

    const count: Record<string, number> = {};
    const shown: string[] = [];
    let held = false;
    view.body.traverse((o) => {
      if (o === place.root) held = o.visible;
      if (o.name) count[o.name] = (count[o.name] ?? 0) + 1;
    });
    place.root.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.name === 'dials' && shown.push('dials'));
    expect(held, 'on the body and visible').toBe(true);
    expect(count['cockpit']).toBe(1);
    expect(count['hand']).toBe(2);
    expect(shown.length).toBeGreaterThan(0);

    // the model's own wheel and still dials make way
    view.body.traverse((o) => {
      const own = o as THREE.Mesh;
      if (own.isMesh && !own.userData['cockpit'] && /^steering_/.test(own.name || own.parent!.name)) expect(own.visible, own.parent!.name).toBe(false);
    });

    // the eye: over the seat, not down behind the wheel
    const { seat } = kind.profile;
    expect(Math.abs(place.eye.x - seat.x)).toBeLessThan(0.15);
    expect(place.eye.y - seat.y, 'height over the seat').toBeGreaterThan(0.5);
    expect(place.eye.y - seat.y).toBeLessThan(1.05);
    inside.close();
    expect(place.root.visible).toBe(false);
  });
});
