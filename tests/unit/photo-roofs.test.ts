import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/core/switches', () => ({ isOn: () => true }));
import { FROM_ABOVE, ROOF_PARS, inPhoto, lightInPhoto, photoUniforms, dropPhoto, remember, roofPhoto, showPhoto, withPhoto } from '../../src/world/photo-roofs';
import { sunOfPhoto } from '../../src/world/photo-suns';
import { Passages } from '../../src/world/passages';

const texture = (): THREE.Texture => new THREE.Texture();

describe('roofs from the air photo', () => {
  it('finds a place as the ground does: north at the top, west at the left', () => {
    expect(inPhoto(-7500, -7500, -7500, -7500, 500)).toEqual([0, 1]);
    expect(inPhoto(-7000, -7000, -7500, -7500, 500)).toEqual([1, 0]);
    expect(inPhoto(-7375, -7125, -7500, -7500, 500)).toEqual([0.25, 0.25]);
  });

  it('shows nothing to an eye at the height of the roof or below', () => {
    expect(FROM_ABOVE[0]).toBeGreaterThan(0);
    expect(ROOF_PARS).toContain('normalize( cameraPosition - at ).y');
  });

  it('knows how much darker the photo shows a slope to the north', () => {
    const slope = (bearing: number): [number, number, number] => {
      const [b, s] = [(bearing * Math.PI) / 180, (38 * Math.PI) / 180];
      return [Math.sin(b) * Math.sin(s), Math.cos(s), -Math.cos(b) * Math.sin(s)];
    };
    // green, measured on slopes of 25 to 50 degrees: the centre in the morning, the south in the afternoon
    for (const [tile, seen] of [[[-6500, -8500], [[0, 0.05], [90, 0.25], [180, 0.33], [270, 0.11]]], [[0, -1500], [[0, 0.07], [90, 0.04], [180, 0.27], [270, 0.32]]]] as const) {
      for (const [bearing, green] of seen) expect(Math.abs(lightInPhoto(slope(bearing), sunOfPhoto(tile[0], tile[1]))[1]! - green)).toBeLessThan(0.07);
    }
  });

  it('has a sun for places outside its table too', () => {
    expect(Math.hypot(...sunOfPhoto(-90000, 90000))).toBeCloseTo(1);
  });

  it('gives each tile a copy with its photo, all with one hook and one key', () => {
    const m = new THREE.MeshStandardMaterial();
    const hook = vi.fn();
    m.onBeforeCompile = hook;
    m.customProgramCacheKey = () => 'roof';
    remember(m);
    m.onBeforeCompile = () => {}; // the look makes it its own
    m.customProgramCacheKey = () => 'roof|look';
    const [one, two] = [roofPhoto(texture(), 0, 0, 500), roofPhoto(texture(), 500, 0, 500)];
    const [a, b] = [withPhoto(m, one), withPhoto(m, two)];
    expect(a.onBeforeCompile).toBe(hook);
    expect(b.onBeforeCompile).toBe(hook);
    expect(a.customProgramCacheKey()).toBe('roof');
    expect(photoUniforms(a).uRoofPhoto).toBe(one.photo);
    expect(photoUniforms(b).uRoofAt.value.x).toBe(500);
    expect(photoUniforms(m).uRoofAt.value.z).toBe(0);
    expect(withPhoto(m, one)).toBe(a); // the light and the full houses of a tile
    const gone = vi.fn();
    a.addEventListener('dispose', gone);
    dropPhoto(one);
    expect(gone).toHaveBeenCalledOnce();
    expect(one.copies.size).toBe(0);
  });

  it('reaches the copies of a look with passages too', () => {
    const plain = new THREE.MeshStandardMaterial();
    plain.onBeforeCompile = function (this: THREE.Material, s) { Object.assign(s.uniforms, photoUniforms(this)); };
    remember(plain);
    const passages = new Passages([{ centre: [5, 5], along: [1, 0], half: [2, 2], y: [0, 4], structure: 'test' }]);
    passages.add(plain);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), plain);
    passages.fit(mesh, new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(10, 10, 10)));
    expect(mesh.material).not.toBe(plain);
    const photo = roofPhoto(texture(), 500, 0, 500);
    const own = withPhoto(mesh.material, photo);
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: '', fragmentShader: '' };
    own.onBeforeCompile.call(own, shader as never, null as never);
    expect(shader.uniforms.uRoofPhoto).toBe(photo.photo);
    expect(shader.uniforms.cutTable).toBeDefined();
  });

  it('draws the copies of one look after another, whatever tile they are of', () => {
    const [tiles, slate] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
    remember(tiles);
    remember(slate);
    const orders = [0, 500].map((x) => [tiles, slate].map((m) => {
      const o = new THREE.Mesh(new THREE.BufferGeometry(), m);
      showPhoto(o, roofPhoto(texture(), x, 0, 500));
      return o.renderOrder;
    }));
    expect(orders[0]).toEqual(orders[1]);
    expect(orders[0]![0]).not.toBe(orders[0]![1]);
    expect(Math.max(...orders.flat())).toBeLessThan(1);
  });

  it('leaves other materials alone', () => {
    const wall = new THREE.MeshStandardMaterial();
    expect(withPhoto(wall, roofPhoto(texture(), 0, 0, 500))).toBe(wall);
  });
});
