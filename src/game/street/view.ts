// What the free-roam game adds to the picture: a mark at every place where something can be done
// (a short column of light with a ring), the rivals' cars, and smoke from a sick engine.
import { warmLater } from '../../core/warm';
import * as THREE from 'three';
import type { Models } from '../../core/models';
import type { GroundAt } from '../../core/types';
import { kindOf } from '../../vehicles/kinds';
import type { VehicleView } from '../../vehicles/view';
import { CarLamps } from '../../world/night/car-lamps';
import { lampOn } from '../../world/night/dark';
import { unlit } from '../../world/night/unlit';
import { nowhere } from '../../world/weather/warm';
import type { Smoke } from './damage';
import { BOARD, type Bend } from './races/line';
import { isFromFile, type RivalLook } from './races/lineup';
import { SILVER } from '../../vehicles/rims';
import { MAT, plateLook } from '../../vehicles/sketch';
import { wear } from '../../vehicles/street';

export const COLOURS = { tuner: 0xff8a2a, race: 0xffd23e, drift: 0xff6fd0, duel: 0xff5a46, garage: 0x58d68d, dealer: 0x7fc8ff, gate: 0xffe14a, finish: 0xffffff } as const;

const glow = (color: number, opacity: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, fog: false });

/** What comes into sight only near by, in a race or after a purchase, named for the warm-up at the end of loading. */
export function warmMarks(): void {
  warmLater('marks, race boards, garage sign, dark glass', () => {
    const map = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    const pane = new THREE.Mesh(nowhere({ normal: 3, uv: 2, color: 4 }), MAT.glass);
    darkGlass(pane);
    return [
      // the column and the ring of a mark; the gates of a race (game/beacon.ts) have a ring without normals
      new THREE.Mesh(nowhere({ normal: 3, uv: 2, color: 4 }), Object.assign(glow(0, 0), { vertexColors: true })),
      ...[nowhere({ normal: 3, uv: 2 }), nowhere()].map((g) => new THREE.Mesh(g, glow(0, 0))),
      new THREE.InstancedMesh(nowhere({ uv: 2 }), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, fog: false }), 1),
      new THREE.Mesh(nowhere({ normal: 3, uv: 2 }), new THREE.MeshBasicMaterial({ map, fog: false })),
      pane,
    ];
  });
}

/** A standing mark: seen from a few hundred metres, out of the way close up. */
export class Mark {
  readonly root = new THREE.Group();
  private column: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private time = Math.random() * 6;
  private color: THREE.Color;

  constructor(
    scene: THREE.Scene,
    readonly x: number,
    y: number,
    readonly z: number,
    color: number,
    readonly radius = 3.2,
  ) {
    this.color = new THREE.Color(color);
    const geo = new THREE.CylinderGeometry(0.5, 0.5, 26, 16, 1, true);
    geo.translate(0, 13, 0);
    const at = geo.getAttribute('position');
    const colors = new Float32Array(at.count * 4).fill(1);
    for (let i = 0; i < at.count; i++) colors[i * 4 + 3] = at.getY(i) > 1 ? 0 : 1;
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    this.column = new THREE.Mesh(geo, Object.assign(glow(color, 0.5), { vertexColors: true }));
    this.ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.3, radius, 48), glow(color, 0.7));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.12;
    this.column.renderOrder = this.ring.renderOrder = 5;
    this.column.userData.guide = this.ring.userData.guide = true; // not in photos
    this.root.add(this.column, this.ring);
    this.root.position.set(x, y, z);
    scene.add(this.root);
  }

  update(dt: number, eye: { x: number; z: number }, shown = true): void {
    const { x, z } = this.root.position; // a place may move to the ground beside its road
    const d = Math.hypot(eye.x - x, eye.z - z);
    this.root.visible = shown && d < 520;
    if (!this.root.visible) return;
    this.time += dt;
    const r = Math.max(1, d / 60);
    this.column.scale.set(r, 1, r);
    unlit(this.column.material.color, this.color);
    unlit(this.ring.material.color, this.color);
    this.column.material.opacity = 0.1 + 0.45 * Math.min(1, d / 40);
    this.ring.material.opacity = 0.55 + 0.25 * Math.sin(this.time * 3);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.column.geometry.dispose();
    this.ring.geometry.dispose();
  }
}

export interface RivalPose {
  id: string;
  kind: string;
  look: RivalLook;
  x: number;
  z: number;
  y: number | null;
  heading: number;
  steer: number;
  rolled: number;
  speed: number;
}

/** The rivals' cars: the same models the player drives, moved by the race. */
export class RivalCars {
  private shown = new Map<string, { view: VehicleView; kind: string; look: RivalLook; dressed: boolean }>();
  private lamps: CarLamps;

  constructor(
    private scene: THREE.Scene,
    private models: Models,
    private groundAt: GroundAt,
    private liftAt: (x: number, z: number) => number,
  ) {
    this.lamps = new CarLamps(scene, 12);
  }

  update(list: readonly RivalPose[], eye: { x: number; z: number }): void {
    const now = new Set(list.map((r) => r.id));
    for (const [id, s] of this.shown) {
      if (now.has(id)) continue;
      s.view.root.removeFromParent();
      this.shown.delete(id);
    }
    this.lamps.begin();
    for (const r of list) {
      let s = this.shown.get(r.id);
      if (!s || s.kind !== r.kind || s.look.colour !== r.look.colour || s.look.plate !== r.look.plate) {
        s?.view.root.removeFromParent();
        s = { view: kindOf(r.kind).view(this.models), kind: r.kind, look: r.look, dressed: false };
        this.shown.set(r.id, s);
        this.scene.add(s.view.root);
      }
      if (!s.dressed) s.dressed = dress(s.view, r.look, isFromFile(r.kind));
      const { profile } = kindOf(r.kind);
      const { root, wheels } = s.view;
      root.visible = true;
      root.position.set(r.x, (r.y ?? this.groundAt(r.x, r.z) ?? 0) + this.liftAt(r.x, r.z), r.z);
      root.rotation.set(0, r.heading, 0);
      profile.wheels.forEach((w, i) => {
        const o = wheels[i];
        if (!o) return;
        o.position.set(w.x, profile.wheelRadius, w.z);
        o.rotation.set(-r.rolled / profile.wheelRadius, i < 2 ? r.steer : 0, 0, 'YXZ');
      });
      s.view.setLamp('head', 0.5 + 0.5 * lampOn(0.5));
      s.view.setLamp('tail', 0.6 + 0.4 * lampOn(0.5));
      s.view.setLamp('brake', r.speed < 0.4 ? 1 : 0);
      this.lamps.addObject(root, r.speed < 0.4, eye);
    }
    this.lamps.end();
  }

  /** "#rrggbb" of its paint; null = not drawn yet, or the paint is a picture. */
  paintOf(id: string): string | null {
    const own = this.shown.get(id)?.look.colour;
    if (own) return own;
    let most: { hex: string; points: number } | null = null;
    this.shown.get(id)?.view.body.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const m = mesh.material as THREE.MeshStandardMaterial | undefined;
      if (!mesh.isMesh || !m || Array.isArray(m) || m.map || !(m.name === 'paint' || m.userData['paint'])) return;
      const points = mesh.geometry.getAttribute('position').count;
      if (!most || points > most.points) most = { hex: `#${m.color.getHexString()}`, points };
    });
    return (most as { hex: string } | null)?.hex ?? null;
  }

  /** What can be dented of a rival's picture. */
  bodyOf(id: string): THREE.Object3D | null {
    return this.shown.get(id)?.view.body ?? null;
  }

  clear(): void {
    this.update([], { x: 0, z: 0 });
  }
}

/** Paint and plate of one rival. False = its model is not there yet, ask again. */
function dress(view: VehicleView, look: RivalLook, file: boolean): boolean {
  if (file) {
    if (!view.fromFile) return false;
    wear(view, { ...(look.colour && { colour: look.colour }), plate: look.plate });
    return true;
  }
  if (look.colour) repaint(view.root, look.colour);
  view.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material) && mesh.material.name === 'plate') mesh.material = plateLook(look.sign);
  });
  return true;
}

/** Gives one vehicle a body colour of its own: models from files name their paint, the ones built in code mark it. */
export function repaint(root: THREE.Object3D, hex: string): number {
  let n = 0;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    let m = mesh.material as THREE.MeshStandardMaterial;
    if (m.name !== 'paint' && !m.userData['paint'] && !m.userData['ownPaint']) return;
    if (!m.userData['ownPaint']) {
      m = m.clone();
      m.userData = { ...m.userData, ownPaint: true };
      m.map = null;
      mesh.material = m;
    }
    m.color.set(hex);
    n++;
  });
  return n;
}

/** Gives the wheels of one vehicle a colour of their own; cheap to call again. Steel wheels without a bright part take it on their disc. */
export function repaintRims(wheel: THREE.Object3D, hex: string): number {
  const has = (name: string): boolean => {
    let found = false;
    wheel.traverse((o) => void (found ||= ((o as THREE.Mesh).material as THREE.Material | undefined)?.name === name));
    return found;
  };
  const disc = has('rim') ? 'rim' : has('trim') ? 'trim' : 'plastic';
  let n = 0;
  wheel.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    let m = mesh.material as THREE.MeshStandardMaterial;
    if (m.name !== disc && m !== SILVER && !m.userData['ownRim']) return;
    n++;
    if (m.userData['ownRim'] === hex) return;
    if (!m.userData['ownRim']) mesh.material = m = m.clone();
    m.userData = { ...m.userData, ownRim: hex };
    m.color.set(hex);
    if (disc === 'plastic') m.color.multiplyScalar(5); // it lies on the dark colour of the points
  });
  return n;
}

/** Glass one cannot look through from outside. */
export function darkGlass(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const m = mesh.material as THREE.MeshStandardMaterial;
    if (!/^glass/.test(m.name) || m.userData['dark']) return;
    const dark = m.clone();
    dark.userData = { ...m.userData, dark: true };
    dark.color.set(0x030405);
    dark.opacity = 0.95;
    dark.side = THREE.FrontSide; // from the driver's seat it is as clear as before
    mesh.material = dark;
  });
}

/** Puffs from under the bonnet of the vehicle in use, or the nitro's flame behind it. */
export class SmokeTrail {
  private points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private puffs: { x: number; y: number; z: number; age: number; life: number }[] = [];
  private since = 0;
  private static readonly MOST = 48;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SmokeTrail.MOST * 3), 3));
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.3, map: puff(), transparent: true, opacity: 0.5, depthWrite: false, color: 0xdddddd, sizeAttenuation: true }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    scene.add(this.points);
  }

  /** `at`: where the engine is; null = nothing smokes. */
  update(dt: number, smoke: Smoke | 'nitro', at: { x: number; y: number; z: number } | null): void {
    const m = this.points.material;
    if (smoke !== 'none' && at) {
      m.color.setHex(smoke === 'nitro' ? 0x58c8ff : smoke === 'white' ? 0xe2e2e2 : 0x2a2a2a);
      m.opacity = smoke === 'nitro' ? 0.9 : smoke === 'white' ? 0.35 : 0.6;
      m.blending = smoke === 'nitro' ? THREE.AdditiveBlending : THREE.NormalBlending;
      m.size = smoke === 'nitro' ? 0.7 : 1.3;
      this.since += dt;
      const every = smoke === 'nitro' ? 0.02 : smoke === 'white' ? 0.14 : 0.07;
      while (this.since > every) {
        this.since -= every;
        this.puffs.push({ x: at.x + (Math.random() - 0.5) * 0.4, y: at.y, z: at.z + (Math.random() - 0.5) * 0.4, age: 0, life: smoke === 'nitro' ? 0.22 : 1.6 + Math.random() });
        if (this.puffs.length > SmokeTrail.MOST) this.puffs.shift();
      }
    }
    const pos = this.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    this.puffs = this.puffs.filter((p) => (p.age += dt) < p.life);
    this.puffs.forEach((p, i) => {
      p.y += dt * (smoke === 'nitro' ? 0.1 : 1.1);
      pos.setXYZ(i, p.x, p.y, p.z);
    });
    pos.needsUpdate = true;
    this.points.geometry.setDrawRange(0, this.puffs.length);
  }
}

function puff(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  fade.addColorStop(0, 'rgba(255,255,255,1)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const WHITE = new THREE.Color(1, 1, 1);

/** The most boards that stand at a time. */
const BOARDS = 48;

/** A board on a post, the foot at 0; the post takes its colour from the dark corner of the picture. */
function boardOnPost(): THREE.BufferGeometry {
  const quad = (x0: number, x1: number, y0: number, y1: number, z: number): number[] => [x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([...quad(-BOARD.width / 2, BOARD.width / 2, 1.05, 1.05 + BOARD.height, 0), ...quad(-0.05, 0.05, 0, 1.05, 0)], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, ...Array<number>(8).fill(0.02)], 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}

/** Boards with an arrow on the outside of the bends of a race, lit, seen from far: only those of the next stretch stand. */
export class Chevrons {
  private mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private shown = '';

  constructor(
    private scene: THREE.Scene,
    private groundAt: GroundAt,
  ) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 96;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#16140f';
    g.fillRect(0, 0, 128, 96);
    g.strokeStyle = '#ffd23e';
    g.lineWidth = 16;
    g.lineJoin = 'miter';
    for (const x of [26, 66]) {
      g.beginPath();
      g.moveTo(x, 14);
      g.lineTo(x + 34, 48);
      g.lineTo(x, 82);
      g.stroke();
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.InstancedMesh(boardOnPost(), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, fog: false }), BOARDS);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** `bends`: those to show now (the next few ahead); the same list again costs nothing. */
  set(bends: readonly Bend[]): void {
    unlit(this.mesh.material.color, WHITE);
    const key = bends.map((b) => b.s).join(' ');
    if (key === this.shown) return;
    this.shown = key;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    let n = 0;
    for (const b of bends) {
      for (const p of b.boards) {
        if (n >= BOARDS) break;
        // the board looks at the one who comes; the arrow on it points right, mirrored for a left-hand bend
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(-p.ux, -p.uz));
        const size = p.ahead ? BOARD.ahead : p.inner ? BOARD.inner : 1;
        m.compose(new THREE.Vector3(p.x, p.y ?? this.groundAt(p.x, p.z) ?? 0, p.z), q, new THREE.Vector3(b.to === 'left' ? -size : size, size, size));
        this.mesh.setMatrixAt(n++, m);
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
  }
}

/** The nitro at the exhaust: a short cold flame that streams back from the car and flickers. Two crossed sheets of light, nothing left behind on the road. */
export class NitroFlame {
  private root = new THREE.Group();
  /** One for each pipe, at most four. */
  private jets = [0, 1, 2, 3].map(() => new THREE.Group());
  private time = 0;
  private strength = 0;

  constructor(scene: THREE.Scene) {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 128;
    const g = canvas.getContext('2d')!;
    const along = g.createLinearGradient(0, 0, 0, 128);
    along.addColorStop(0, 'rgba(255,255,255,1)');
    along.addColorStop(0.18, 'rgba(150,215,255,0.95)');
    along.addColorStop(0.6, 'rgba(60,130,255,0.45)');
    along.addColorStop(1, 'rgba(40,90,255,0)');
    g.fillStyle = along;
    g.fillRect(0, 0, 32, 128);
    // soft at the sides
    g.globalCompositeOperation = 'destination-in';
    const across = g.createLinearGradient(0, 0, 32, 0);
    across.addColorStop(0, 'rgba(0,0,0,0)');
    across.addColorStop(0.5, 'rgba(0,0,0,1)');
    across.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = across;
    g.fillRect(0, 0, 32, 128);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const sheet = new THREE.PlaneGeometry(0.42, 1);
    sheet.translate(0, -0.5, 0); // the hot end at the origin, the tail towards -y
    sheet.rotateX(-Math.PI / 2); // … which becomes +z: behind a car that looks towards -z
    for (const jet of this.jets) {
      for (const roll of [0, Math.PI / 2]) {
        const m = new THREE.Mesh(sheet, mat);
        m.rotation.z = roll;
        m.renderOrder = 6;
        jet.add(m);
      }
      this.root.add(jet);
    }
    this.root.visible = false;
    scene.add(this.root);
  }

  /** `at`: where the car stands, on the road; `heading`: its own; `pipes`: the ends of its exhaust, in its frame. null = off (it dies away in a moment). */
  update(dt: number, at: { x: number; y: number; z: number } | null, heading = 0, pipes: readonly (readonly number[])[] = []): void {
    this.time += dt;
    this.strength += ((at ? 1 : 0) - this.strength) * Math.min(1, dt * (at ? 18 : 9));
    if (at) {
      this.root.position.set(at.x, at.y, at.z);
      this.root.rotation.y = heading;
      this.jets.forEach((jet, i) => {
        const pipe = pipes[i];
        jet.visible = !!pipe;
        if (pipe) jet.position.set(pipe[0]!, pipe[1]!, pipe[2]!);
      });
    }
    this.root.visible = this.strength > 0.03;
    const flick = 0.85 + 0.15 * Math.sin(this.time * 61) * Math.sin(this.time * 23.7);
    const thin = this.strength * flick * (this.jets[1]!.visible ? 0.75 : 1);
    for (const jet of this.jets) jet.scale.set(thin, thin, this.strength * (1.5 + 0.5 * flick));
  }
}
