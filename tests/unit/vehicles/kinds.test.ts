// The list of vehicle kinds: complete, unique, and every entry can be made, stood on the ground and left.
import { beforeAll, describe, expect, it } from 'vitest';
import { ACTION_NAMES } from '../../../src/core/actions';
import { padButtonFor, type PadAction } from '../../../src/core/controller';
import { initPhysics } from '../../../src/player/physics';
import { PROFILES } from '../../../src/player/profiles';
import { Boat } from '../../../src/vehicles/boat';
import { KINDS, doorDistance, kindOf, vehicleList, waysOut } from '../../../src/vehicles/kinds';
import type { WaterShape } from '../../../src/core/types';
import { existsSync, readFileSync } from 'node:fs';
import { HORN_SOUNDS } from '../../../src/vehicles/horns';
import { soundOf } from '../../../src/vehicles/sounds';
import { PROPELLER } from '../../../src/vehicles/air/sound';
import { Ground } from './ground';

beforeAll(initPhysics);

const STICKS = ['move', 'steer', 'look'];

describe('vehicle kinds', () => {
  it('has the cars and all others, with unique names', () => {
    expect(vehicleList().map((v) => v.id)).toEqual([...Object.keys(PROFILES), 'suv_turbo', 'gt_track', 'saloon_80s', 'saloon_diesel', 'mini_retro', 'hatch_turbo', 'roadster', 'rally_awd', 'coupe_v6', 'muscle_v8', 'coupe_six', 'coupe_biturbo', 'saloon_v8', 'wedge_v10', 'hatch_2000', 'saloon_1997', 'proto_silver', 'flat_twelve', 'gt_sixties', 'bicycle', 'bmx', 'moped', 'moped_tuned', 'motorbike', 'van', 'lorry', 'tipper', 'bus', 'rowboat', 'motorboat', 'helicopter', 'plane']);
    expect(new Set(vehicleList().map((v) => v.name)).size).toBe(KINDS.size);
  });

  it('unknown ids are the ordinary car, model names find their kind', () => {
    expect(kindOf('nonsense').id).toBe('estate');
    expect(kindOf(undefined).id).toBe('estate');
    expect(kindOf('van_delivery').id).toBe('van');
    for (const p of Object.values(PROFILES)) expect(kindOf(p.model).profile).toBe(p);
  });

  it.each([...KINDS.values()].map((k) => [k.id, k] as const))('%s: help, camera, doors, a place to get off', (_id, k) => {
    for (const [, action] of k.help.matchAll(/\{(\w+)\}/g)) {
      expect(ACTION_NAMES as readonly string[]).toContain(action);
      if (!STICKS.includes(action!)) expect(padButtonFor(action as PadAction, k.pad), `${action} in ${k.pad}`).not.toBeNull();
    }
    expect(k.camera.views).toHaveLength(4);
    expect(k.camera.views[3]).toBe(0);
    expect(k.scaleKmh).toBeGreaterThan(k.profile.maxSpeed * 3.6);
    const lake = { id: 'l', kind: 'water', rings: [[-50, -50, 50, -50, 50, 50, -50, 50]] } as unknown as WaterShape;
    const g = new Ground(k.group === 'boat' ? [lake] : []);
    const c = g.make(k.id, k.group === 'boat' ? 48 : 0, 0, 0.4);
    expect(c.upY()).toBeGreaterThan(0.99);
    const outs = waysOut(k, c);
    expect(outs.length).toBeGreaterThan(3);
    if (c instanceof Boat) expect(outs.some((o) => !g.water.at(o.x, o.z)), 'the bank is in reach').toBe(true);
    // from the first way out one can get back in
    const o = c instanceof Boat ? outs.find((p) => !g.water.at(p.x, p.z))! : outs[0]!;
    expect(doorDistance(k, c, { x: o.x, y: 0, z: o.z })).toBeLessThan(0);
    expect(doorDistance(k, c, { x: o.x + 14, y: 0, z: o.z })).toBeGreaterThan(0);
    c.dispose();
  });
});

describe('what they sound like', () => {
  const file = 'public/audio/world/manifest.json';
  const there = existsSync(file);
  const pack = (there ? JSON.parse(readFileSync(file, 'utf8')) : { sounds: [] }) as { sounds: { id: string; variantOf?: string }[] };
  const known = new Set([PROPELLER.id, ...HORN_SOUNDS.map((s) => s.id), ...pack.sounds.flatMap((s) => [s.id, s.variantOf ?? s.id])]);
  it.skipIf(!there).each([...KINDS.values()].map((k) => [k.id, k] as const))(`%s: every sound is in the pack, no engine without one${there ? '' : ' (needs public/audio/world: pnpm world:get)'}`, (_id, k) => {
    const g = new Ground();
    const s = soundOf(k, g.make(k.id));
    for (const id of [s.engine, s.horn, ...s.loops.map((l) => l.id)]) if (id) expect(known, id).toContain(id);
    expect(s.engine === null).toBe(['bicycle', 'bmx', 'rowboat', 'helicopter', 'plane'].includes(k.id));
  });

  it('a bicycle: the chain while pedalling, the freewheel while rolling', () => {
    const g = new Ground();
    const k = KINDS.get('bicycle')!;
    const c = g.make('bicycle', 0, 500);
    g.run(c, 5, { throttle: 1 });
    expect(soundOf(k, c).loops.map((l) => l.gain > 0.5)).toEqual([true, false]);
    g.run(c, 1, { throttle: 0 });
    expect(soundOf(k, c).loops.map((l) => l.gain > 0.5)).toEqual([false, true]);
  });
});
