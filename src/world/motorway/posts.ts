// Shapes of the motorway's posts, built in code: the post behind a guard rail and the delineator (Leitpfosten):
// white, a black band that falls towards the road, and in it one tall reflector on the right of a carriageway,
// two round ones on its left.
import * as THREE from 'three';
import type { LayerModel } from '../dressing/layer';

type Point = [number, number, number];

class Shape {
  private p: number[] = [];
  private c: number[] = [];
  private index: number[] = [];

  face(points: Point[], colour: number): void {
    const at = this.p.length / 3;
    const c = new THREE.Color(colour);
    for (const q of points) {
      this.p.push(...q);
      this.c.push(c.r, c.g, c.b);
    }
    for (let i = 1; i + 1 < points.length; i++) this.index.push(at, at + i, at + i + 1);
  }

  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.index);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** The four sides of an upright box between two heights, each corner with a height of its own (`slant` per metre across). */
function sides(s: Shape, w: number, d: number, y0: number, y1: number, colour: number, slant = 0): void {
  const y = (x: number, h: number): number => h + (h > 0.05 && h < 1 ? x * slant : 0);
  const c: [number, number][] = [[w, -d], [-w, -d], [-w, d], [w, d]];
  for (let i = 0; i < 4; i++) {
    const [[ax, az], [bx, bz]] = [c[i]!, c[(i + 1) % 4]!];
    s.face([[ax, y(ax, y0), az], [bx, y(bx, y0), bz], [bx, y(bx, y1), bz], [ax, y(ax, y1), az]], colour);
  }
}

export function railPost(): LayerModel {
  const s = new Shape();
  sides(s, 0.05, 0.035, -0.4, 0.72, 0x9aa0a2);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 });
  material.name = 'motorway rail post';
  return { levels: [{ parts: [{ geometry: s.done(), material }], to: 95, shadow: 'receive' }], radius: 0.8 };
}

const [WHITE, BLACK] = [0xe9e9e4, 0x141416];

export function delineator(right: boolean, night: { value: number }): LayerModel {
  // seen by the driver +x is on the left; the band falls towards the road
  const slant = right ? -0.9 : 0.9;
  const body = (near: boolean): THREE.BufferGeometry => {
    const s = new Shape();
    sides(s, 0.06, 0.05, -0.25, near ? 0.7 : 0.72, WHITE, near ? slant : 0);
    sides(s, 0.06, 0.05, near ? 0.7 : 0.72, 0.93, BLACK, near ? slant : 0);
    sides(s, 0.06, 0.05, 0.93, 1.02, WHITE, near ? slant : 0);
    if (near) s.face([[0.06, 1.02, -0.05], [-0.06, 1.02, -0.05], [-0.06, 1.02, 0.05], [0.06, 1.02, 0.05]], WHITE);
    return s.done();
  };
  const glass = new Shape();
  const z = -0.052;
  if (right) glass.face([[0.024, 0.745, z], [-0.024, 0.745, z], [-0.024, 0.91, z], [0.024, 0.91, z]], 0xffffff);
  else {
    for (const y of [0.775, 0.875]) glass.face(Array.from({ length: 8 }, (_, i): Point => [0.027 * Math.cos((i * Math.PI) / 4), y - 0.027 * Math.sin((i * Math.PI) / 4) * -1, z]).reverse(), 0xffffff);
  }
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  material.name = 'delineator';
  // it sends the headlights back: by night bright in front of whoever drives at it
  const reflector = new THREE.MeshStandardMaterial({ color: 0xd8dad6, roughness: 0.25, side: THREE.DoubleSide });
  reflector.name = 'delineator reflector';
  reflector.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNight;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (uNight > 0.) totalEmissiveRadiance += vec3(1., .97, .88) * uNight * 1.6 * smoothstep(.55, .95, normalize(vViewPosition).z) * smoothstep(260., 40., length(vViewPosition));');
  };
  reflector.customProgramCacheKey = () => 'delineator-reflector';
  const shine = glass.done();
  return {
    levels: [
      { parts: [{ geometry: body(true), material }, { geometry: shine, material: reflector }], to: 45, shadow: 'both' },
      { parts: [{ geometry: body(false), material }, { geometry: shine, material: reflector }], to: 280, shadow: 'receive' },
    ],
    radius: 1.1,
  };
}
