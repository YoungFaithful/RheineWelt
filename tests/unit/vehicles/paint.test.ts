// Paint keeps what others look for: the marker, its own shader after a copy, any colour, marks of a crash.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Dents } from '../../../src/crash/dents';
import { repaint } from '../../../src/game/street/view';
import { rallyAwdView } from '../../../src/vehicles/models/cars-2005';
import { kindOf } from '../../../src/vehicles/kinds';
import { kindOf as weatherKind } from '../../../src/world/weather/shading';
import { busView } from '../../../src/vehicles/models/heavy';
import { CarGlass, CarLens, CarMetal, CarPaint, carPaint, dressVehicle } from '../../../src/vehicles/paint';

const paints = (root: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).name === 'paint' && out.push(o as THREE.Mesh));
  return out;
};

describe('car paint', () => {
  it('a copy is still paint and still draws with its own shader', () => {
    const m = carPaint(0x112233, true);
    const c = m.clone();
    expect(c).toBeInstanceOf(CarPaint);
    expect(Object.prototype.hasOwnProperty.call(c, 'onBeforeCompile')).toBe(true);
    expect([c.name, c.userData.paint, c.clearcoat, c.userData.flake]).toEqual(['paint', true, 1, m.userData.flake]);
  });

  it('finds every place in the shaders of three.js it wants to change', () => {
    for (const m of [carPaint(0, true), new CarGlass()]) {
      const s = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader };
      m.onBeforeCompile(s as never, null as never);
      expect(s.fragmentShader).toContain('uShine * carStreet(');
      expect(s.fragmentShader).toContain('carP = cameraPosition');
      // the sun in it is held below a limit: else the bloom turns it into a white cloud by day
      expect(s.fragmentShader).toContain('reflectedLight.directSpecular = carGlint(');
      expect(s.fragmentShader).toContain('clearcoatSpecularDirect = carGlint(');
      expect(Number(/carGlint\( clearcoatSpecularDirect, ([\d.]+) \)/.exec(s.fragmentShader)?.[1])).toBeLessThan(5);
      expect(s.fragmentShader).toContain(m instanceof CarGlass ? 'float cover' : 'uFlake > 0.0');
    }
  });

  it('cars and the bus take any colour, each its own', () => {
    const [a, b] = [rallyAwdView(), busView()];
    for (const v of [a, b]) {
      expect(repaint(v.root, '#dba50f')).toBeGreaterThan(0);
      for (const m of paints(v.root)) expect((m.material as THREE.MeshStandardMaterial).color.getHexString()).toBe('dba50f');
    }
    expect((paints(rallyAwdView().root)[0]!.material as THREE.MeshStandardMaterial).color.getHexString()).not.toBe('dba50f');
  });

  it('a crash pushes the metal in and scratches it', () => {
    const v = rallyAwdView();
    const mesh = paints(v.body)[0]!;
    const was = mesh.geometry;
    new Dents().show(v.body, { front: 90, rear: 0, left: 0, right: 0 } as never);
    expect(mesh.geometry).not.toBe(was);
    const c = mesh.geometry.getAttribute('color');
    expect(Math.min(...Array.from({ length: c.count }, (_, i) => c.getX(i)))).toBeLessThan(0.8);
  });

  it('models from files get the paint, their glass and the marker', () => {
    const scene = new THREE.Group();
    const add = (p: THREE.MeshStandardMaterialParameters): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhysicalMaterial(p));
      scene.add(m);
      return m;
    };
    const [body, pane] = [add({ name: 'paint', color: 0x336699, metalness: 0.35 }), add({ name: 'glass', transparent: true, opacity: 0.42 })];
    dressVehicle('vehicles/x.near.glb', { scene } as never);
    const m = body.material as unknown as CarPaint;
    expect(m).toBeInstanceOf(CarPaint);
    expect([m.color.getHex(), m.name, m.userData.paint]).toEqual([0x336699, 'paint', true]);
    expect([pane.material instanceof CarGlass, (pane.material as unknown as CarGlass).opacity]).toEqual([true, 0.42]);
  });

  it('all vehicles share one program for paint, one for metal, one for glass and one for lamps', () => {
    // what three.js and the look compile by: the class with its settings
    const programs = new Map<string, Set<string>>();
    const look = (root: THREE.Object3D): void => root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const m = mesh.material as THREE.MeshPhysicalMaterial;
      if (!mesh.isMesh || !(m instanceof CarPaint || m instanceof CarMetal || m instanceof CarGlass || m instanceof CarLens)) return;
      expect(mesh.geometry.getAttribute('color')?.itemSize).toBe(4); // without it, it would be drawn black
      const key = [weatherKind(m, false), m.vertexColors, m.side, m.transparent, m.forceSinglePass, m.clearcoat > 0, m.alphaTest, m.flatShading, !!m.map, !!m.normalMap, !!m.emissiveMap, !!m.roughnessMap, !!m.metalnessMap].join();
      programs.set(m.constructor.name, (programs.get(m.constructor.name) ?? new Set()).add(key));
    });
    for (const id of ['suv_turbo', 'gt_track', 'saloon_80s', 'saloon_diesel', 'rally_awd', 'hatch_turbo', 'coupe_v6', 'lorry', 'tipper', 'bus']) look(kindOf(id)!.view(null as never).root);
    const file = new THREE.Group();
    for (const [name, p] of Object.entries({ paint: { map: new THREE.Texture(), normalMap: new THREE.Texture() }, livery: { metalnessMap: new THREE.Texture() }, glass: { transparent: true }, screen: {}, chrome: {}, rim: {}, light_head: { emissiveMap: new THREE.Texture() } })) {
      const m = new THREE.MeshPhysicalMaterial(p);
      m.name = name;
      if (name === 'light_head') m.userData.night = 'head';
      file.add(new THREE.Mesh(new THREE.BoxGeometry(), m));
    }
    look(dressVehicle('vehicles/x.near.glb', { scene: file } as never).scene);
    expect([...programs].map(([k, v]) => [k, v.size]).sort()).toEqual([['CarGlass', 1], ['CarLens', 1], ['CarMetal', 1], ['CarPaint', 1]]);
    // a repainted car stays with it: the shop takes the picture off
    const own = carPaint(0x112233, true).clone();
    for (const metallic of [true, false]) expect(weatherKind(carPaint(0, metallic), false)).toBe('thing');
    own.map = null;
    expect(own.map).not.toBeNull();
  });
});
