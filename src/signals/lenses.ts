// The lit lenses of the street kit's traffic lights. The kit's posts have one light painted on, which is
// put out as soon as there are lenses; a small disc before every lens, dark or lit, shows the real phase.
// All discs are copies of one circle: one draw call, no lights, and only their colours change.
import { dark } from '../world/night/dark';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYER_DETAIL } from '../world/look';
import type { InstanceLayer } from '../world/dressing/layer';
import type { Placed } from '../world/dressing/catalogue';
import { phaseAt, walkAt, type ArmAt, type Phase, type SignalPlan } from './plan';

export type Colour = 'red' | 'amber' | 'green';
export interface Lens {
  colour: Colour;
  /** For people on foot. */
  walk: boolean;
  lit: boolean;
}

const VEHICLES: Readonly<Record<Phase, readonly Colour[]>> = { red: ['red'], redAmber: ['red', 'amber'], green: ['green'], amber: ['amber'] };

/** The five lenses of a post at a time: three for vehicles, two for people, from the top. */
export function lensesAt(arm: ArmAt, time: number): Lens[] {
  const lit = VEHICLES[phaseAt(arm, time)];
  const walk = walkAt(arm, time);
  return [
    ...(['red', 'amber', 'green'] as const).map((colour) => ({ colour, walk: false, lit: lit.includes(colour) })),
    { colour: 'red', walk: true, lit: !walk },
    { colour: 'green', walk: true, lit: walk },
  ];
}

/** Heights of the lenses' middles, and how far they stand out, from tools/assets/street/edges_signs.py (`tl`). */
const HEIGHTS = [3.04, 2.77, 2.5, 2.67, 2.4];
const OUT = 0.2445;
/** The painted lens is 200 mm wide: the disc covers it, with a dark rim round the light. */
const RADIUS = 0.102;
const RIM = 0.014;
/** Metres up to which the kit draws its traffic lights (street.json). */
const FAR = 230;
/** Seconds between two looks. */
const PAUSE = 0.1;

/** Where the lenses sit on a post, in the post's own axes: vehicles see −z, people −x. */
export const LENS_AT: readonly THREE.Matrix4[] = HEIGHTS.map((y, i) =>
  i < 3 ? new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, y, -OUT) : new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(-OUT, y, 0));

/**
 * Light of the lit lenses at exposure 1 (look.ts). The tone mapping (AgX) turns every bright pure colour
 * into a pastel one; these are its answers turned round, for (235, 30, 20), (255, 165, 0) and
 * (0, 200, 115) on the screen. That is why some channels are below zero.
 */
const LIT: Record<Colour, readonly [number, number, number]> = { red: [1.126, -0.101, -0.058], amber: [2.921, 0.202, -0.291], green: [-0.276, 0.881, 0.08] };
/** Exposure of the picture by day, and at night (look.ts): the light is made weaker by as much, so that it stays below the glow. */
const EXPOSURE = { day: 1.15, night: 1.15 * 1.9 };
/** Between the two values, as the picture's exposure goes. */
const now = (day: number, night: number): number => day + (night - day) * dark.open;
const DARK: Record<Colour, THREE.Color> = { red: new THREE.Color('#3a0f0c'), amber: new THREE.Color('#3a2a08'), green: new THREE.Color('#0a3022') };

/** What is needed of the street kit (src/world/dressing/). */
export interface Kit {
  /** What stands in the squares that are in the picture now, by the name of the square. They come and go. */
  squares(): Iterable<readonly [string, readonly Placed[]]>;
  /** Puts out the lights painted on the posts. */
  lightsOut(): void;
  layers: readonly Pick<InstanceLayer, 'has' | 'matrixOf' | 'reach'>[];
}

/** A round light with a dark rim. */
export function lensShape(): THREE.BufferGeometry {
  const parts = [new THREE.CircleGeometry(RADIUS - RIM, 48), new THREE.RingGeometry(RADIUS - RIM, RADIUS, 48)];
  parts.forEach((g, i) => g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(i ? 0.03 : 1), 3)));
  return mergeGeometries(parts);
}

interface Head {
  id: string;
  arm: ArmAt;
}

export class Lenses {
  readonly mesh: THREE.InstancedMesh;
  /** The posts of each square in the picture, and the list they were read from. */
  private squares = new Map<string, { objects: readonly Placed[]; heads: Head[] }>();
  private wait = 0;
  private m = new THREE.Matrix4();
  private c = new THREE.Color();

  constructor(private kit: Kit, private plan: SignalPlan) {
    kit.lightsOut();
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    material.name = 'signal lens';
    this.mesh = new THREE.InstancedMesh(lensShape(), material, 64 * HEIGHTS.length);
    this.mesh.name = 'signal lenses';
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.userData.shadow = 'none';
    this.mesh.layers.set(LAYER_DETAIL);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /** Posts that have lenses now. */
  get heads(): Head[] {
    return [...this.squares.values()].flatMap((s) => s.heads);
  }

  /** Learns the posts of squares that came, and forgets those of squares that went. */
  private look(): void {
    const here = new Set<string>();
    for (const [name, objects] of this.kit.squares()) {
      here.add(name);
      if (this.squares.get(name)?.objects === objects) continue;
      const heads = objects.flatMap((o) => {
        if (!o.model.startsWith('traffic-light')) return [];
        // the post faces the traffic it speaks to
        const arm = this.plan.armAt(o.x, o.z, Math.sin(o.rotation), Math.cos(o.rotation));
        return arm ? [{ id: o.id, arm }] : [];
      });
      this.squares.set(name, { objects, heads });
    }
    for (const name of this.squares.keys()) if (!here.has(name)) this.squares.delete(name);
  }

  /** Room for so many discs; what was there is written again. */
  private reserve(discs: number): void {
    const room = this.mesh.instanceMatrix.count;
    if (discs <= room) return;
    this.mesh.dispose(); // frees the lists on the graphics chip; circle and material stay
    const size = Math.max(discs, room * 2);
    this.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(size * 16), 16).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.mesh.instanceColor = null; // made anew, as long as the other, with the first colour
  }

  /** Once per picture. */
  update(eye: { x: number; z: number }, dt: number): void {
    if ((this.wait -= dt) > 0) return;
    this.wait = PAUSE;
    this.look();
    const { heads } = this;
    this.reserve(heads.length * HEIGHTS.length);
    let n = 0;
    for (const { id, arm } of heads) {
      // only posts whose tile is there, at the pose they have now
      const layer = this.kit.layers.find((l) => l.has(id));
      const post = layer?.matrixOf(id);
      if (!layer || !post || Math.hypot(post.elements[12]! - eye.x, post.elements[14]! - eye.z) > FAR * layer.reach) continue;
      lensesAt(arm, this.plan.now).forEach((l, i) => {
        this.mesh.setMatrixAt(n, this.m.multiplyMatrices(post, LENS_AT[i]!));
        if (l.lit) this.c.setRGB(...LIT[l.colour], THREE.LinearSRGBColorSpace).multiplyScalar(1 / now(EXPOSURE.day, EXPOSURE.night));
        else this.c.copy(DARK[l.colour]).multiplyScalar(now(1, 0.1));
        this.mesh.setColorAt(n++, this.c);
      });
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
