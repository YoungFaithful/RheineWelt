// In rain a tram now and then throws a short blue-white spark where its collector touches the wire (switch `tramSparks`).
// No light of three.js: a glowing point with a wide weak one round it, which also falls on roof and wire, and a patch on the
// road that brightens what lies under it, with a streak in the wet towards whoever looks. All of it is made while the game loads.
import * as THREE from 'three';
import { brightens } from '../../../world/night/beams';
import { dark } from '../../../world/night/dark';
import { lampPoints } from '../../../world/night/glow';
import { COLLECTOR, RAISED } from '../../stock/parts';
import { below, curveAt } from '../sound/rules';
import type { Train } from '../train';
import { LASTS, collectorsOf, rateOf, strengthAt, toJoint, type Shared } from './rules';

/** At once, and metres from the eye within which there are any. */
const MOST = 6;
const REACH = 260;
/** Metres across: the spark, the shine round it. */
const CORE = 1.3;
const HALO = 9;
/** Light on the road: a round pool under it so wide, metres, and the streak. */
const POOL = 15;
const STREAK = 1.6;
const BLUE = new THREE.Color(0.42, 0.64, 1);
/** Heard so far, metres. */
const HEARD = 70;

interface Spark {
  train: Train;
  body: number;
  t: number;
  lasts: number;
  seed: number;
  /** It stands still at this moment, for a picture. */
  still?: boolean;
}

/** One patch; of its colour, red = how much brighter it makes what is there, green = how much light of its own it adds (a mirror needs no pale road), blue = 1 for the streak in the wet. */
function patches(): THREE.InstancedMesh {
  const m = new THREE.MeshBasicMaterial({ color: BLUE });
  brightens(m);
  m.name = 'spark on the road';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ; varying vec2 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = uv; vAt = ( instanceMatrix * vec4( position, 1.0 ) ).xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ; varying vec2 vAt;').replace('#include <opaque_fragment>', `
      vec2 q = clamp( vQ, 0.0, 1.0 ) * 2.0 - 1.0;
      float round = pow( max( 0.0, 1.0 - dot( q, q ) ), 2.0 );
      // in the wet: narrow, brightest in the middle, and broken up by the grain of the road
      float grain = fract( sin( dot( floor( vAt * vec2( 14.0, 14.0 ) ), vec2( 12.99, 78.23 ) ) ) * 43758.5 );
      float streak = exp( - q.y * q.y * 9.0 ) * pow( max( 0.0, 1.0 - q.x * q.x ), 1.5 ) * smoothstep( 1.0, 0.8, abs( q.y ) ) * ( 0.25 + 1.1 * grain * grain );
      float lit = mix( round, streak, vColor.b );
      float gain = vColor.r, own = vColor.g; // (the pixel's stage does not know USE_INSTANCING_COLOR, but has vColor)
      gl_FragColor = vec4( diffuse * own * lit, 1.0 + gain * lit );`);
  };
  m.customProgramCacheKey = () => 'road-spark';
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), m, MOST * 2);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(0, 0, 0)); // there from the start: it is part of the shader
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.name = 'sparks on the road';
  mesh.userData.shadow = 'none';
  mesh.count = 0;
  return mesh;
}

export class TramSparks {
  readonly group = new THREE.Group();
  /** For tests and the measuring run. */
  readonly count = { thrown: 0, now: 0 };
  private core = lampPoints(MOST, CORE);
  private halo = lampPoints(MOST, HALO);
  private road = patches();
  private sparks: Spark[] = [];
  /** The road patch is drawn once, empty, while the game loads: its shader is there before the first rain. */
  private ready = false;
  private at = new THREE.Vector3();
  private foot = new THREE.Vector3();
  private eye = new THREE.Vector3();
  private x = new THREE.Vector3();
  private y = new THREE.Vector3();
  private z = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private colour = new THREE.Color();

  constructor(
    scene: THREE.Object3D,
    private o: {
      shared: Shared;
      groundAt: (x: number, z: number) => number | null;
      /** A soft crackle; `gain` 0 … 1. */
      crackle?: (gain: number, rate: number) => void;
      random?: () => number;
    },
  ) {
    this.group.name = 'sparks at the wire of the trams';
    this.group.add(this.core.root, this.halo.root, this.road);
    this.road.onAfterRender = () => void (this.ready = true);
    scene.add(this.group);
    this.draw(null, 0);
  }

  /** `rain` = what falls now, 0 … 1; `wet` = the film of water on the road, 0 … 1. */
  update(trains: readonly Train[], camera: THREE.Camera, rain: number, wet: number, dt: number): void {
    const random = this.o.random ?? Math.random;
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    for (const s of this.sparks) if (!s.still) s.t += dt;
    if (this.sparks.some((s) => s.t >= s.lasts)) this.sparks = this.sparks.filter((s) => s.t < s.lasts);
    if (rain > 0 && dt > 0) for (const train of trains) {
      if (train.line.kind !== 'tram') continue;
      for (const { body, back } of collectorsOf(train.parts)) {
        const p = train.parts[body]!;
        const s = train.end - back;
        if (!p.shown || Math.hypot(p.x - this.eye.x, p.z - this.eye.z) > REACH || below(train.path, s) || (p.reach ?? RAISED) < RAISED - 0.02) continue;
        const rate = rateOf({ v: train.v, a: train.a, curve: curveAt(train.path, s), joint: toJoint(this.o.shared(train.path), s) }, rain);
        if (random() < rate * dt) this.strike(train, body);
      }
    }
    this.draw(camera, wet);
  }

  /** One spark now. `lasts` in seconds; without it as chance has it. */
  strike(train: Train, body: number, lasts?: number): void {
    if (this.sparks.length >= MOST || this.sparks.some((s) => s.train === train && s.body === body)) return;
    const random = this.o.random ?? Math.random;
    this.sparks.push({ train, body, t: 0, lasts: lasts ?? LASTS[0] + (LASTS[1] - LASTS[0]) * random(), seed: random() });
    this.count.thrown++;
    const d = this.place(train, body).distanceTo(this.eye);
    if (d < HEARD) this.o.crackle?.(0.5 * (1 - d / HEARD) ** 2, 0.85 + 0.35 * random());
  }

  /** A spark at the collector nearest to the eye, for a picture; with `t` it stands still at that moment until the next call. */
  show(trains: readonly Train[], camera: THREE.Camera, lasts?: number, t?: number): { x: number; y: number; z: number } | null {
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    let [least, best] = [REACH, null as { train: Train; body: number } | null];
    for (const train of trains) if (train.line.kind === 'tram') for (const { body } of collectorsOf(train.parts)) {
      const d = this.place(train, body).distanceTo(this.eye);
      if (d < least) [least, best] = [d, { train, body }];
    }
    this.sparks = this.sparks.filter((s) => !s.still);
    if (!best) return null;
    this.strike(best.train, best.body, lasts);
    if (t !== undefined && this.sparks.length) Object.assign(this.sparks.at(-1)!, { t, still: true, seed: 0.5 });
    const { x, y, z } = this.place(best.train, best.body);
    return { x, y, z };
  }

  private place(train: Train, body: number): THREE.Vector3 {
    const p = train.parts[body]!;
    const back = COLLECTOR[p.id] ?? 0;
    return this.at.set(p.x + Math.sin(p.heading) * back, p.y - Math.tan(p.pitch) * back + RAISED + 0.02, p.z + Math.cos(p.heading) * back);
  }

  private draw(camera: THREE.Camera | null, wet: number): void {
    const { core, halo, road } = this;
    core.begin();
    halo.begin();
    road.count = 0;
    this.count.now = this.sparks.length;
    // by day the sky outshines it: hardly any shine, no pool
    const night = dark.value;
    if (camera) for (const s of this.sparks) {
      const power = strengthAt(s.t, s.lasts, s.seed);
      if (power <= 0) continue;
      const at = this.place(s.train, s.body);
      core.add(at, 9 * power, 12 * power, 18 * power);
      const shine = power * (0.08 + 0.22 * night);
      halo.add(at, BLUE.r * shine, BLUE.g * shine, BLUE.b * shine);
      const low = this.o.groundAt(at.x, at.z) ?? s.train.parts[s.body]!.y;
      this.foot.set(at.x, low, at.z);
      this.patch(this.foot, this.x.set(1, 0, 0), POOL, POOL, 2.6 * power * night, 0.012 * power * night, 0);
      if (wet <= 0.05) continue;
      // in the wet the road is a dull mirror: the streak lies where the light would be seen in it, drawn out towards the eye
      const [dx, dz] = [this.eye.x - at.x, this.eye.z - at.z];
      const far = Math.hypot(dx, dz);
      const [up, eye] = [at.y - low, Math.max(0.5, this.eye.y - low)];
      if (far < 1) continue;
      const mirror = (far * up) / (up + eye);
      const long = Math.min(far * 0.8, 5 + mirror * 0.7);
      const [ux, uz] = [dx / far, dz / far];
      const [mx, mz] = [at.x + ux * mirror, at.z + uz * mirror];
      this.x.set(ux * long, (this.o.groundAt(mx + ux * long * 0.4, mz + uz * long * 0.4) ?? low) - (this.o.groundAt(mx - ux * long * 0.4, mz - uz * long * 0.4) ?? low), uz * long).normalize();
      this.foot.set(mx, this.o.groundAt(mx, mz) ?? low, mz);
      this.patch(this.foot, this.x, long, STREAK, 2 * power * wet * night, power * wet * (0.02 + 0.1 * night), 1);
    }
    core.end();
    halo.end();
    road.visible = road.count > 0 || !this.ready;
    road.instanceMatrix.needsUpdate = road.instanceColor!.needsUpdate = road.count > 0;
  }

  /** A patch on the ground, `long` metres along `way` and `wide` across. */
  private patch(at: THREE.Vector3, way: THREE.Vector3, long: number, wide: number, gain: number, own: number, streak: 0 | 1): void {
    const { road } = this;
    if (road.count >= MOST * 2) return;
    this.z.set(-way.z, 0, way.x).normalize();
    this.y.crossVectors(this.z, way);
    this.m.makeBasis(way, this.y, this.z).scale(this.size.set(long, 1, wide)).setPosition(at.x, at.y + 0.07, at.z);
    road.setMatrixAt(road.count, this.m);
    road.setColorAt(road.count++, this.colour.setRGB(gain, own, streak));
  }
  private size = new THREE.Vector3();
}
