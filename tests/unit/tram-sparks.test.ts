// Sparks at the wire of the trams: only in rain and in the open, now and then, and nothing made while playing.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RailPath, type RailLine } from '../../src/traffic/rails/path';
import { TramSparks } from '../../src/traffic/rails/sparks';
import { LASTS, OFTEN, collectorsOf, rateOf, strengthAt } from '../../src/traffic/rails/sparks/rules';
import { LOW, NEW, OLD, PAIR, Train } from '../../src/traffic/rails/train';
import { railSound } from '../../src/traffic/rails/sound/made';
import { dark } from '../../src/world/night/dark';

const going = { v: 10, a: 0, curve: 0, joint: Infinity };
const line = (more: Partial<RailLine> = {}): RailLine => ({ ref: '1', to: 'A', kind: 'tram', line: Array.from({ length: 201 }, (_, i) => [i * 5, 40, 0]).flat(), speed: Array.from({ length: 200 }, () => 10), stops: [], ...more }) as unknown as RailLine;
const random = (): (() => number) => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; };

describe('the rule', () => {
  it('gives none when it is dry or the tram stands', () => {
    expect(rateOf({ ...going, joint: 0 }, 0)).toBe(0);
    expect(rateOf({ ...going, v: 0 }, 1)).toBe(0);
  });
  it('gives more in curves, on starting and at joints', () => {
    const plain = rateOf(going, 1);
    expect(plain).toBeCloseTo(OFTEN.going);
    for (const c of [{ curve: 1 / 40 }, { v: 2, a: 1 }, { joint: 0.5 }]) expect(rateOf({ ...going, ...c }, 1)).toBeGreaterThan(4 * plain);
  });
  it('makes one a few pictures long, brightest at once', () => {
    expect(LASTS[1] * 60).toBeLessThan(12);
    expect(strengthAt(0, 0.1, 0.5)).toBe(1);
    expect(strengthAt(0.1, 0.1, 0.5)).toBe(0);
    for (let t = 0; t < 0.1; t += 0.01) expect(strengthAt(t, 0.1, 0.5)).toBeLessThanOrEqual(1);
  });
  it('finds the collector on every tram, two on a coupled light rail train', () => {
    expect([LOW, OLD, NEW, PAIR].map((f) => collectorsOf(f.bodies).length)).toEqual([1, 1, 1, 2]);
  });
});

describe('in the scene', () => {
  const run = (l: RailLine, rain: number, minutes: number): { view: TramSparks; train: Train } => {
    const train = new Train(l, l.under ? PAIR : NEW, new RailPath(l), 500, { line: '1', stops: [] });
    train.v = 10;
    const view = new TramSparks(new THREE.Scene(), { shared: () => [], groundAt: () => 40, random: random() });
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(480, 42, 20);
    camera.updateMatrixWorld();
    for (let i = 0; i < minutes * 60 * 30; i++) view.update([train], camera, rain, rain, 1 / 30);
    return { view, train };
  };
  it('they come now and then in rain, and never in the dry or below the ground', () => {
    const { thrown } = run(line(), 1, 20).view.count;
    expect(thrown / 20).toBeGreaterThan(0.5);
    expect(thrown / 20).toBeLessThan(3);
    expect(run(line(), 0, 5).view.count.thrown).toBe(0);
    expect(run(line({ under: [100, 900] }), 1, 20).view.count.thrown).toBe(0);
  });
  it('one is drawn at the wire with its light on the road, by the same three meshes throughout', () => {
    const { view, train } = run(line(), 0, 0);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(460, 42, 20);
    camera.updateMatrixWorld();
    const before = [...view.group.children];
    dark.value = 1;
    const at = view.show([train], camera, 0.1)!;
    expect(at.y).toBeCloseTo(45.44, 1);
    view.update([train], camera, 1, 1, 0);
    const [core, halo, road] = view.group.children as [THREE.Points, THREE.Points, THREE.InstancedMesh];
    expect([core.geometry.drawRange.count, halo.geometry.drawRange.count, road.count]).toEqual([1, 1, 2]);
    // the streak lies between the spark and the eye
    const m = new THREE.Matrix4();
    road.getMatrixAt(1, m);
    const p = new THREE.Vector3().setFromMatrixPosition(m);
    expect(p.z).toBeGreaterThan(2);
    expect(p.z).toBeLessThan(20);
    view.update([train], camera, 0, 1, 0.2);
    expect([core.geometry.drawRange.count, road.count]).toEqual([0, 0]);
    expect(view.group.children).toEqual(before);
    dark.value = 0;
  });
  it('the crackle is short, quiet and has sound numbers', () => {
    const { rate, data } = railSound('rail_crackle');
    expect(data.length / rate).toBeCloseTo(0.36, 2);
    expect(data.every(Number.isFinite)).toBe(true);
    const most = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(most).toBeGreaterThan(0.1);
    expect(most).toBeLessThan(1);
  });
});
