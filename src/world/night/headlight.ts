// The headlights of the vehicle the player drives: they light the road, the kerbs and whatever stands beside it.
//
// This is not a lamp of three.js. The number of those is compiled into every lit shader, and a real spot light
// 0.7 m over the road hardly lights a level road at 50 m (it falls on it at under one degree). Instead a few lines
// are added to every lit material (look.ts does it for all of them) that work the beam out from five shared values.
// By day the beam is black and the lines are one comparison per pixel. No shader is ever built for day or night.
import { deadLamp, type Damage } from '../../crash/rules';
import * as THREE from 'three';
import type { VehicleView } from '../../vehicles/view';
import type { CarProfile } from '../../player/profiles';
import { lampPoints } from './glow';
import { wx } from '../weather/uniforms';
import { lampSpots, type LampSpots } from './lamp-spots';

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Light in the middle of the beam close by, in the units of look.ts (full sun = 3). */
const STRENGTH = new THREE.Color(7.6, 7.0, 5.9);
/** Metres above the road. */
const LAMP_HEIGHT = 0.68;

/** In the camera's frame; the same objects in all materials. */
const beam = {
  hlAt: { value: new THREE.Vector3() },
  hlAhead: { value: new THREE.Vector3(0, 0, -1) },
  hlUp: { value: new THREE.Vector3(0, 1, 0) },
  /** Black = off. */
  hlLight: { value: new THREE.Color(0, 0, 0) },
  /** Half the distance between the two lamps. */
  hlApart: { value: 0.62 },
  /** Share of the two long cones: right, left. */
  hlLamps: { value: new THREE.Vector2(0.5, 0.5) },
  /** Half the vehicle's width and length, for the faint light round it. */
  hlBody: { value: new THREE.Vector2(0.85, 2.05) },
};

const PARS = 'uniform vec3 hlAt; uniform vec3 hlAhead; uniform vec3 hlUp; uniform vec3 hlLight; uniform float hlApart; uniform vec2 hlLamps; uniform vec2 hlBody;\n';
const BEAM = /* glsl */ `
#ifdef RE_Direct
if ( hlLight.r > 0.0 ) {
  vec3 hlTo = geometryPosition - hlAt;
  float hlLong = dot( hlTo, hlAhead );
  if ( hlLong > - 2.0 * hlBody.y - 5.0 && hlLong < 115.0 ) {
    float hlFore = max( hlLong, 0.1 );
    float hlSide = dot( hlTo, cross( hlAhead, hlUp ) ), hlRise = dot( hlTo, hlUp );
    // two long narrow cones, one from each lamp, and one wide short one that finds the kerbs
    vec2 hlA = ( vec2( hlSide ) + vec2( - hlApart, hlApart ) ) / hlFore;
    float hlW = hlSide / ( hlFore + 1.5 );
    float hlFar = dot( exp( - hlA * hlA * 26.0 ), hlLamps ) / ( 1.0 + hlLong * hlLong / 1900.0 );
    float hlNear = 0.6 * exp( - hlW * hlW * 1.7 ) / ( 1.0 + hlLong * hlLong / 260.0 );
    // level ground gets the whole beam, also uphill; what stands upright less, and above the lamps only a glimmer
    float hlLevel = smoothstep( 0.45, 0.9, dot( geometryNormal, hlUp ) );
    float hlCut = mix( 0.12, 0.4, 1.0 - smoothstep( 0.0, 0.1, hlRise / hlFore ) );
    float hlPower = ( hlFar + hlNear ) * mix( hlCut, 1.0, hlLevel ) * smoothstep( 0.1, 5.0, hlLong ) * ( 1.0 - smoothstep( 60.0, 115.0, hlLong ) );
    // what spills on the road round the vehicle, a metre or two, reddish behind it; under it stays dark, or it would float
    vec2 hlOff = abs( vec2( hlSide, hlLong + hlBody.y ) ) - hlBody;
    float hlOut = length( max( hlOff, 0.0 ) ) + min( max( hlOff.x, hlOff.y ), 0.0 );
    float hlSpill = 0.09 * smoothstep( - 0.25, 0.35, hlOut ) * exp( - hlOut * hlOut * 0.25 ) * hlLevel * ( 1.0 - smoothstep( - 0.45, - 0.2, hlRise ) );
    vec3 hlTint = mix( vec3( 1.0 ), vec3( 1.0, 0.45, 0.36 ), smoothstep( 0.0, 1.5, - hlLong - 2.0 * hlBody.y ) );
    if ( hlPower + hlSpill > 0.002 ) {
      // as if the lamp hung higher: at the true flat angle a road would swallow the light
      directLight.direction = normalize( - normalize( hlTo ) + hlUp * 0.6 );
      directLight.color = hlLight * ( hlPower + hlSpill * hlTint );
      directLight.visible = true;
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    }
  }
}
#endif
#include <lights_fragment_maps>`;

/** Adds the beam to a lit material's shader. The same for all, so it is not part of the program's name. */
export function headlightShader(shader: Shader): void {
  Object.assign(shader.uniforms, beam);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PARS}`).replace('#include <lights_fragment_maps>', BEAM);
}

/** The vehicle in use, as far as its lamps go. */
export interface Lit {
  view: VehicleView;
  profile: CarProfile;
  braking: boolean;
  /** Two-wheelers have one lamp, aircraft none that reaches the road. */
  group: string;
  /** What the crash system counts; a broken headlight has no glow. */
  damage?: Damage | null;
}

export class Headlight {
  readonly points = lampPoints(8);
  private level = 0;
  /** Seconds since the player got into this vehicle: its lamps come on quickly then, in the dusk slowly. */
  private since = 0;
  private last: VehicleView | null = null;
  private at = new THREE.Vector3();
  private ahead = new THREE.Vector3();
  private up = new THREE.Vector3();
  private strength = 1;
  /** Where the lamps of the vehicle in use are; looked for again while its file is still on its way. */
  private spots: LampSpots | null = null;
  private look = 0;

  constructor(scene: THREE.Scene) {
    this.points.root.name = 'headlight glow';
    scene.add(this.points.root);
  }

  /** Once per picture, after the vehicle was placed. `dark`: the time of day asks for light. */
  update(car: Lit | null, dark: boolean, dt: number): void {
    if (this.last && this.last !== car?.view) {
      this.last.setLamp('head', 0);
      this.last.setLamp('tail', 0);
      this.level = 0;
    }
    this.since = this.last === (car?.view ?? null) ? this.since + dt : 0;
    if (car && (car.view !== this.last || (!this.spots && --this.look < 0))) {
      this.look = 30;
      car.view.root.updateMatrixWorld(true);
      this.spots = lampSpots(car.view.root, car.view.root.matrixWorld.clone().invert());
    }
    this.last = car?.view ?? null;
    this.level = car ? THREE.MathUtils.clamp(this.level + (dark ? dt : -dt) * (this.since < 1 ? 4 : 0.5), 0, 1) : 0;
    this.points.begin();
    if (car && (this.level > 0 || car.braking)) this.place(car);
    this.points.end();
    car?.view.setLamp('head', this.level);
    car?.view.setLamp('tail', this.level);
    beam.hlLight.value.copy(STRENGTH).multiplyScalar(this.level * this.strength * (1 - 0.5 * wx.wxGround.value.z)); // snow throws back five times what tarmac does
  }

  private place({ view, profile, braking, group, damage }: Lit): void {
    const { root } = view;
    const front = profile.frame?.half.z ?? 2.05;
    const lamps = this.spots;
    const apart = lamps?.front.length === 2 ? Math.abs(lamps.front[0]!.x) : group === 'car' || group === 'heavy' ? 0.62 : 0;
    this.strength = group === 'air' ? 0 : group === 'cycle' ? 0.35 : 1;
    beam.hlApart.value = apart;
    beam.hlBody.value.set(group === 'cycle' ? 0.25 : (profile.frame?.half.x ?? 0.9) - 0.05, front);
    this.ahead.set(0, 0, -1).applyQuaternion(root.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(root.quaternion);
    root.updateMatrixWorld(true);
    const spot = (p: THREE.Vector3): THREE.Vector3 => {
      const { mesh, at } = lamps!.on.get(p)!;
      return this.at.copy(at).applyMatrix4(mesh.matrixWorld);
    };
    const [white, red] = [this.level, Math.max(braking ? 0.35 + 0.9 * this.level : 0, 0.4 * this.level)];
    const dead = deadLamp(damage ?? null);
    beam.hlLamps.value.set(...((apart === 0 || !dead ? [0.5, 0.5] : dead === 'left' ? [0.62, 0] : [0, 0.62]) as [number, number])); // the one that is left shines on its own side; he still sees the road
    if (white > 0) for (const p of lamps?.front ?? []) if (apart === 0 || dead !== (p.x < 0 ? 'left' : 'right')) this.points.add(spot(p), 1.6 * white, 1.5 * white, 1.27 * white);
    if (red > 0) for (const p of lamps?.rear ?? []) this.points.add(spot(p), red, red * 0.05, red * 0.03);
    this.at.set(0, LAMP_HEIGHT, lamps?.front[0]?.z ?? -front).applyQuaternion(root.quaternion).add(root.position);
  }

  /** In the frame of the camera that draws now. */
  aim(camera: THREE.Camera): void {
    if (this.level === 0) return;
    beam.hlAt.value.copy(this.at).applyMatrix4(camera.matrixWorldInverse);
    beam.hlAhead.value.copy(this.ahead).transformDirection(camera.matrixWorldInverse);
    beam.hlUp.value.copy(this.up).transformDirection(camera.matrixWorldInverse);
  }
}
