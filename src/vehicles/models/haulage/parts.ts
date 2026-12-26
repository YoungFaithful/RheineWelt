// What the long vehicles have in common: lamps marked with `night`, the hauliers' names, wheels, the far shape.
import * as THREE from 'three';
import { COACHES, LIVERIES, type Unit } from '../../../traffic/haulage';
import { Maker, type Look, type P3 } from '../../../traffic/stock/maker';
import { whitePoints } from '../../paint';
import { MAT, Sketch, groundShadow, paint, truckWheel, type V3 } from '../../sketch';

/** Pieces drawn for one vehicle, set down `dz` metres further back in another. */
export class Placed extends Sketch {
  dz = 0;
  override add(mat: THREE.Material, g: THREE.BufferGeometry, at: V3 = [0, 0, 0], turned?: V3): this {
    return super.add(mat, g, [at[0], at[1], at[2] + this.dz], turned);
  }
}
export class PlacedMaker extends Maker {
  dz = 0;
  override face(p: readonly [P3, P3, P3, P3], look: Look, inside: P3): void {
    const at = ([x, y, z]: P3): P3 => [x, y, z + this.dz];
    super.face([at(p[0]), at(p[1]), at(p[2]), at(p[3])], look, at(inside));
  }
}

const lamp = (m: THREE.MeshStandardMaterial, night: string, strength = 1.6): THREE.MeshStandardMaterial => {
  const own = m.clone();
  own.userData = { ...own.userData, night, nightIntensity: strength };
  return own;
};
export const HEAD = lamp(MAT.lampWhite, 'head');
export const TAIL = lamp(MAT.lampRed, 'tail', 0.7);
export const BRAKE = lamp(MAT.lampRed, 'brake', 2.2);
const amber = MAT.lampAmber.clone();
amber.emissive.set(0xff8a10);
const LEFT = lamp(amber, 'ind_l', 2);
const RIGHT = lamp(amber, 'ind_r', 2);
export const turn = (x: number): THREE.Material => (x < 0 ? LEFT : RIGHT);
/** The colour comes with each vehicle. */
export const COL = paint(0x808080, 0.1);
export const SHADE = new THREE.MeshStandardMaterial({ name: 'trim', color: 0xc9cbc8, roughness: 0.55 });
/** Everything of a far shape that is neither paint nor lamp. */
const PLAIN = new THREE.MeshStandardMaterial({ name: 'far', roughness: 0.6, vertexColors: true });

// ------------------------------------------------------------------ names on the side
const ROWS = 8;
const NAMED = [...LIVERIES, ...COACHES];
let sheet: THREE.Texture | null = null;
/** One small sheet for all of them, a line each, one byte a point: 0.35 MB. */
function names(): THREE.Texture | null {
  if (sheet || typeof document === 'undefined') return sheet;
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 46px Arial, sans-serif';
  NAMED.forEach((l, i) => g.fillText(l.name, 256, i * 64 + 33, 500));
  const from = g.getImageData(0, 0, 512, 512).data;
  const data = new Uint8Array(512 * 512);
  for (let i = 0; i < data.length; i++) data[i] = from[i * 4 + 3]!;
  sheet = new THREE.DataTexture(data, 512, 512, THREE.RedFormat);
  sheet.magFilter = THREE.LinearFilter;
  sheet.minFilter = THREE.LinearMipmapLinearFilter;
  sheet.generateMipmaps = true;
  sheet.anisotropy = 8;
  sheet.needsUpdate = true;
  return sheet;
}

/** Letters whose line of the sheet follows from the colour of the vehicle; white, on a light colour dark blue. */
class Letters extends THREE.MeshStandardMaterial {
  constructor(p?: THREE.MeshStandardMaterialParameters) {
    super();
    this.onBeforeCompile = (s) => {
      s.uniforms['uKeys'] = { value: Array.from({ length: ROWS }, (_, i) => new THREE.Color(NAMED[i % NAMED.length]!.hex)) };
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform vec3 uKeys[ ${ROWS} ];`)
        .replace('#include <map_fragment>', '')
        .replace('#include <color_fragment>', `#include <color_fragment>
        #ifdef USE_MAP
        int line = 0;
        float best = 9.0;
        for ( int i = 0; i < ${NAMED.length}; i ++ ) {
          float off = distance( uKeys[ i ], diffuseColor.rgb );
          if ( off < best ) { best = off; line = i; }
        }
        diffuseColor.a = texture2D( map, vec2( vMapUv.x, ( float( line ) + 1.0 - vMapUv.y ) / ${ROWS}.0 ) ).r;
        #else
        diffuseColor.a = 0.0;
        #endif
        diffuseColor.rgb = dot( diffuseColor.rgb, vec3( 0.333 ) ) > 0.5 ? vec3( 0.02, 0.05, 0.15 ) : vec3( 0.86 );`);
    };
    if (p) this.setValues(p);
  }
}
let letters: Letters | null = null;
const lettering = (): Letters => (letters ??= new Letters({ name: 'paint', map: names(), roughness: 0.6, transparent: true, depthWrite: false }));

/** The name on both sides, `long` metres; a line is eight times as long as high. */
export function named(s: Sketch, x: number, y: number, z: number, long: number): void {
  for (const side of [-1, 1]) s.print(lettering(), long, long / 8, [side * x, y, z], [0, (-side * Math.PI) / 2, 0]);
}

// ------------------------------------------------------------------ pieces
export const WHEEL = 0.5;

export function near(s: Sketch, unit: Unit, wheels: { width: number; twin: (i: number) => boolean; x?: number }): THREE.Group {
  const r = unit.wheel ?? WHEEL;
  const root = s.build(unit.id);
  unit.axles.forEach((z, i) => {
    for (const side of [-1, 1]) {
      const w = truckWheel(r, wheels.width, wheels.twin(i), side);
      const steers = unit.pin === undefined && i === 0;
      const count = unit.pin === undefined ? i - 1 : i;
      w.name = `wheel_${steers ? 'f' : 'r'}${side < 0 ? 'l' : 'r'}${steers || count === 0 ? '' : count + 1}`;
      w.position.set(side * (wheels.x ?? (wheels.twin(i) ? 0.94 : 1.05)), r, z);
      root.add(w);
    }
  });
  const shadow = groundShadow(unit.width + 0.7, unit.length + 0.8, unit.axles);
  (shadow.material as THREE.Material).name = 'contact_shadow';
  root.add(shadow);
  return root;
}

/** The far shape: paint and lamps as in the near one, everything else in one piece with its colours in the corners. */
export function far(s: Sketch, m: Maker, unit: Unit, x = 1.2): THREE.Group {
  const r = unit.wheel ?? WHEEL;
  for (const z of unit.axles) for (const side of [-1, 1]) {
    disc(m, side * x, r, z, r, 8, '#151517');
    disc(m, side * (x + 0.01), r, z, r * 0.6, 6, '#a5a8a6');
  }
  const root = s.build(`${unit.id}.far`);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.material === COL) whitePoints(mesh.geometry);
  });
  root.add(new THREE.Mesh(m.shape().paint, PLAIN));
  return root;
}

/** A round plate that looks outwards. */
export function disc(m: Maker, x: number, y: number, z: number, r: number, sides: number, colour: string): void {
  const p = (i: number): P3 => [x, y + Math.sin(((i + 0.5) / sides) * 2 * Math.PI) * r, z + Math.cos(((i + 0.5) / sides) * 2 * Math.PI) * r];
  for (let i = 1; i + 2 < sides; i += 2) m.face([p(0), p(i), p(i + 1), p(i + 2)], colour, [0, y, z]);
}
/** One flat piece of a far shape across the vehicle or along its side. */
export const across = (s: Sketch, mat: THREE.Material, w: number, h: number, x: number, y: number, z: number): void =>
  void s.add(mat, new THREE.PlaneGeometry(w, h), [x, y, z], [0, z < 0 ? Math.PI : 0, 0]);

/** Lamps, plate and bumper at the end of a lorry or trailer. */
export function tailBoard(s: Sketch, z: number, y: number, plain = false): void {
  for (const x of [-1, 1]) {
    if (plain) {
      across(s, TAIL, 0.24, 0.16, x * 1.0, y, z + 0.02);
      across(s, BRAKE, 0.2, 0.16, x * 0.76, y, z + 0.02);
      across(s, turn(x), 0.12, 0.16, x * 1.19, y, z + 0.02);
      continue;
    }
    s.box(MAT.black, [0.62, 0.2, 0.06], [x * 0.94, y, z], undefined, 0.02)
      .box(TAIL, [0.18, 0.13, 0.03], [x * 0.98, y, z + 0.035], undefined, 0.01)
      .box(BRAKE, [0.18, 0.13, 0.03], [x * 0.78, y, z + 0.035], undefined, 0.01)
      .box(turn(x), [0.13, 0.13, 0.03], [x * 1.15, y, z + 0.035], undefined, 0.01);
  }
  if (!plain) s.box(MAT.plate, [0.52, 0.11, 0.01], [0, y, z + 0.03]).box(MAT.frame, [2.3, 0.12, 0.08], [0, 0.5, z - 0.1]);
}
