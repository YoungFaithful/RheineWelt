// The dark under a vehicle, worked out instead of painted: how much of the sky the body hides from each point of the road,
// taken as a plate at its true height (that has an exact formula), and each tyre where it touches. One flat rectangle per
// vehicle as before, so it costs no drawing more; player, traffic and parked cars share it. Switch `carShade`.
import * as THREE from 'three';
import { isOn } from '../core/switches';
import { dark } from '../world/night/dark';

export const NAME = 'contact_shadow';
/** Metres the rectangle reaches out beyond the body. */
export const REACH = 0.75;

/** A vehicle as its shade sees it, metres in its own frame. */
export interface Footprint {
  /** Half width and half length of the body, and its middle behind the origin. */
  half: readonly [number, number];
  middle: number;
  /** Height of its underside. */
  clear: number;
  /** Half the track, and the front and the rear axle. */
  tyres: readonly [number, number, number];
}

/** 1 = sun: beside the car, where sun falls, the shade of the sky hardly shows. */
const sun = { value: 1 };
/** Once per picture. `share`: what the clouds leave of the sun, 0 … 1. */
export function shadeLight(share: number): void {
  sun.value = share * (1 - Math.min(1, dark.value * 2));
}

const FRAGMENT = /* glsl */ `
uniform float uShadeSun;
varying vec2 vShadeAt;
varying vec4 vShadeBody;
varying vec3 vShadeTyres;
float shadeCorner( vec2 k ) {
  vec2 s = sqrt( 1.0 + k * k );
  return ( k.x / s.x * atan( k.y / s.x ) + k.y / s.y * atan( k.x / s.y ) ) * 0.15915494;
}
/** Share of the sky, weighted as a level surface sees it, behind a level plate of half size b at height h. */
float shadePlate( vec2 p, vec2 b, float h ) {
  vec2 a = ( b + p ) / h, c = ( b - p ) / h;
  return shadeCorner( a ) + shadeCorner( c ) + shadeCorner( vec2( a.x, c.y ) ) + shadeCorner( vec2( c.x, a.y ) );
}
float carShade() {
  vec2 p = vec2( vShadeAt.x, vShadeAt.y - vShadeBody.z ), b = vShadeBody.xy;
  // the underside, and the sides and roof above it as a second, higher plate
  float body = 1.0 - ( 1.0 - 0.95 * shadePlate( p, b - 0.04, vShadeBody.w ) ) * ( 1.0 - 0.42 * shadePlate( p, b - 0.1, 0.85 ) );
  vec2 d = abs( p ) - b;
  float out1 = length( max( d, 0.0 ) );
  body *= mix( 1.0, 0.5, uShadeSun * smoothstep( 0.0, 0.25, out1 ) );
  float z = min( abs( vShadeAt.y - vShadeTyres.y ), abs( vShadeAt.y - vShadeTyres.z ) );
  float tyre = length( max( vec2( abs( abs( vShadeAt.x ) - vShadeTyres.x ) - 0.08, z - 0.07 ), 0.0 ) );
  float a = max( body, 0.97 * exp( - tyre * 13.0 ) );
  return a * ( 1.0 - smoothstep( ${(REACH * 0.55).toFixed(3)}, ${(REACH - 0.02).toFixed(3)}, max( out1, max( d.x, d.y ) ) ) );
}`;

/** `perCopy`: the parked cars, a unit square each with its numbers in `iShade` (half width, half length, front and rear axle). */
export class CarShade extends THREE.MeshBasicMaterial {
  constructor(p?: THREE.MeshBasicMaterialParameters) {
    super();
    this.name = NAME;
    this.setValues({ color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -60, ...p });
    this.onBeforeCompile = (s) => {
      const perCopy = !!this.userData['copies'];
      s.uniforms['uShadeSun'] = sun;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec2 vShadeAt; varying vec4 vShadeBody; varying vec3 vShadeTyres;
          ${perCopy ? 'attribute vec4 iShade;' : 'attribute vec2 aShadeAt; attribute vec4 aShadeBody; attribute vec3 aShadeTyres;'}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          ${perCopy
            ? `vShadeBody = vec4( iShade.xy, 0.0, 0.2 ); vShadeAt = position.xz * 2.0 * ( iShade.xy + ${REACH.toFixed(3)} ); vShadeTyres = vec3( iShade.x - 0.14, iShade.zw );`
            : 'vShadeAt = aShadeAt; vShadeBody = aShadeBody; vShadeTyres = aShadeTyres;'}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAGMENT}`).replace('#include <map_fragment>', 'diffuseColor.a = carShade();');
    };
    this.customProgramCacheKey = () => `car-shade${this.userData['copies'] ? '-copies' : ''}`;
  }
}
/** For the parked cars. */
export function shadeOfCopies(): CarShade {
  const m = new CarShade({ polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.name = 'parked car shade';
  m.userData['copies'] = true;
  return m;
}

/** The rectangle for one vehicle, at height `y` in its frame. */
export function shadeUnder(f: Footprint, y = 0.02): THREE.Mesh {
  const [w, l] = [f.half[0] + REACH, f.half[1] + REACH];
  const g = new THREE.PlaneGeometry(w * 2, l * 2).rotateX(-Math.PI / 2).translate(0, y, f.middle);
  const p = g.getAttribute('position');
  const n = p.count;
  const each = (v: readonly number[]): THREE.BufferAttribute => new THREE.Float32BufferAttribute(Array.from({ length: n }, () => v).flat(), v.length);
  g.setAttribute('aShadeAt', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => [p.getX(i), p.getZ(i)]).flat(), 2));
  g.setAttribute('aShadeBody', each([f.half[0], f.half[1], f.middle, f.clear]));
  g.setAttribute('aShadeTyres', each(f.tyres));
  const mesh = new THREE.Mesh(g, new CarShade());
  mesh.name = NAME;
  mesh.userData['shadow'] = 'none';
  return mesh;
}

/** Puts the calculated shade in the place of the painted one in the file of a car. */
export function shadeFile(path: string, scene: THREE.Object3D): void {
  if (!isOn('carShade') || !/\/(car|van|bus)_/.test(path)) return;
  const old = scene.getObjectByName(NAME) as THREE.Mesh | undefined;
  if (!old) return;
  scene.updateMatrixWorld(true);
  const back = scene.matrixWorld.clone().invert();
  const [flat, body, v] = [new THREE.Box3(), new THREE.Box3(), new THREE.Vector3()];
  const wheels = new Map<string, THREE.Vector3>();
  scene.traverse((o) => {
    if (/^wheel_[fr][lr]$/.test(o.name)) wheels.set(o.name, new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).applyMatrix4(back));
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const under = mesh === old || mesh.parent === old;
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(back);
      // mirrors stand out above the belt line
      if (under || v.y < 0.75) (under ? flat : body).expandByPoint(v);
    }
  });
  if (body.isEmpty() || flat.isEmpty()) return;
  const [front, rear] = [wheels.get('wheel_fl'), wheels.get('wheel_rl')];
  const half = [(body.max.x - body.min.x) / 2, (body.max.z - body.min.z) / 2] as const;
  const middle = (body.max.z + body.min.z) / 2;
  const mesh = shadeUnder({
    half, middle, clear: path.includes('bus_') ? 0.3 : path.includes('suv') ? 0.26 : 0.19,
    tyres: front && rear ? [Math.abs(front.x), front.z, rear.z] : [half[0] - 0.13, middle - half[1] * 0.62, middle + half[1] * 0.62],
  }, flat.max.y);
  old.removeFromParent();
  scene.add(mesh);
}
