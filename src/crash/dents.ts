// Damage one can see: dents, scratches, a hanging bumper, cracked glass, a headlight that is gone. The
// shapes of the vehicle's own model are copied once and pushed about; the same damage always gives the
// same picture, and none gives the original back.
import * as THREE from 'three';
import { lampSide } from '../world/night/lamp-spots';
import { type Damage, ZONES, type Zone, deadLamp, stageOf } from './rules';

/** Metres: how deep the worst dent goes in from the end and from the side, for a car of ordinary length. */
const DEEP = { end: 0.32, side: 0.14 };
const LENGTH = 4.3;

/** Swells between −1 and 1, the same for the same place. */
const swell = (a: number, b: number): number => (Math.sin(a * 5.3 + b * 3.1 + 1.7) + Math.sin(a * 11.9 - b * 8.3 + 0.4) + Math.sin(b * 13.7 + 2.9)) / 3;
const ramp = (v: number, from: number, to: number): number => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

export interface Size {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}
interface Push {
  dx: number;
  dy: number;
  dz: number;
  /** 0..1: bare metal and dirt. */
  scratch: number;
}

/** Where a point of the body goes; pure, front is −z. */
export function pushOf(x: number, y: number, z: number, box: Size, d: Damage, out: Push = { dx: 0, dy: 0, dz: 0, scratch: 0 }): Push {
  out.dx = out.dy = out.dz = out.scratch = 0;
  const { min, max } = box;
  const [length, height, width] = [max.z - min.z, max.y - min.y || 1, max.x - min.x];
  const size = Math.min(1.3, length / LENGTH);
  const up = (y - min.y) / height;
  for (const zone of ZONES) {
    const k = d[zone] / 100;
    if (!k) continue;
    const end = zone === 'front' || zone === 'rear';
    const sign = zone === 'front' || zone === 'left' ? 1 : -1;
    const inward = zone === 'front' ? z - min.z : zone === 'rear' ? max.z - z : zone === 'left' ? x - min.x : max.x - x;
    const reach = end ? 0.24 * length : 0.24 * width;
    // full at the skin, nothing at `reach`; the roof keeps its place
    const w = (1 - ramp(inward, 0, reach)) * (1 - ramp(up, 0.6, 0.95));
    if (w <= 0) continue;
    const n = end ? swell(x, y) : swell(z * 0.7, y);
    const deep = (end ? DEEP.end : DEEP.side) * size * k * w * (0.65 + 0.35 * n);
    if (end) out.dz += sign * deep;
    else out.dx += sign * deep;
    out.dy += 0.09 * size * k * w * swell(x * 1.7 + z, z * 1.3);
    // streaks run along the way it was dragged
    const streak = end ? swell(x * 6, y * 1.5 + z) : swell(y * 9, z * 0.6);
    out.scratch = Math.max(out.scratch, w * Math.min(1, 0.35 + k * 1.6) * ramp(streak, 0.05, 0.4));
  }
  // the bumper comes off its hook on one side
  if (stageOf(d) >= 2) {
    const front = d.front >= d.rear;
    const inward = front ? z - min.z : max.z - z;
    const w = (1 - ramp(inward, 0.05 * length, 0.11 * length)) * (1 - ramp(up, 0.3, 0.4));
    out.dy -= w * 0.075 * Math.min(1, size) * ((x - min.x) / (width || 1)) * 2;
  }
  return out;
}

interface Part {
  mesh: THREE.Mesh;
  original: THREE.BufferGeometry;
  /** From the mesh into the frame of the body. */
  into: THREE.Matrix4;
  name: string;
}
interface Entry {
  parts: Part[];
  box: THREE.Box3;
  extra: THREE.Group;
  signature: string;
  first: THREE.Object3D | undefined;
}

export class Dents {
  private known = new WeakMap<THREE.Object3D, Entry>();

  /** Shows this damage on a vehicle; cheap when nothing changed. `body` = everything that can be dented. */
  show(body: THREE.Object3D, damage: Damage | null): void {
    let e = this.known.get(body);
    if (!damage && !e) return;
    const signature = damage ? ZONES.map((z) => damage[z]).join() : '';
    // the model file came after the damage: its shapes are new
    if (e && e.first !== body.children[0]) {
      e.extra.removeFromParent();
      this.known.delete(body);
      e = undefined;
    }
    if (e?.signature === signature) return;
    if (!e) this.known.set(body, (e = this.read(body)));
    e.signature = signature;
    this.reset(e);
    if (damage) this.apply(e, damage);
  }

  private read(body: THREE.Object3D): Entry {
    body.updateWorldMatrix(true, true);
    const home = body.matrixWorld.clone().invert();
    const parts: Part[] = [];
    const box = new THREE.Box3();
    const visit = (o: THREE.Object3D): void => {
      if (/^wheel_/.test(o.name) || /shadow/.test(o.name)) return;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mesh.material) && mesh.material.name !== 'contact_shadow') {
        const into = home.clone().multiply(mesh.matrixWorld);
        parts.push({ mesh, original: mesh.geometry, into, name: `${mesh.material.name} ${lampSide(mesh.material) === 'front' ? 'head' : ''}` });
        mesh.geometry.computeBoundingBox();
        box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(into));
      }
      o.children.forEach(visit);
    };
    visit(body);
    const extra = new THREE.Group();
    extra.name = 'cracks';
    const first = body.children[0];
    body.add(extra);
    return { parts, box, extra, signature: '', first };
  }

  private reset(e: Entry): void {
    for (const p of e.parts) {
      if (p.mesh.geometry !== p.original) p.mesh.geometry.dispose();
      p.mesh.geometry = p.original;
    }
    for (const c of [...e.extra.children]) {
      (c as THREE.LineSegments).geometry.dispose();
      c.removeFromParent();
    }
  }

  private apply(e: Entry, d: Damage): void {
    const out = deadLamp(d);
    const middle = (e.box.min.x + e.box.max.x) / 2;
    const push: Push = { dx: 0, dy: 0, dz: 0, scratch: 0 };
    const [v, back] = [new THREE.Vector3(), new THREE.Matrix4()];
    for (const p of e.parts) {
      const from = p.original.getAttribute('position');
      const colour = p.original.getAttribute('color');
      const lamp = / head$/.test(p.name) && e.box.max.x - e.box.min.x > 1.2; // a motorbike has only one
      back.copy(p.into).invert();
      const position = new Float32Array(from.count * 3);
      const colours = colour && /paint|plastic/.test(p.name) ? new Float32Array(from.count * colour.itemSize) : null;
      const moved = new Uint8Array(from.count);
      let any = false;
      for (let i = 0; i < from.count; i++) {
        v.fromBufferAttribute(from, i).applyMatrix4(p.into);
        pushOf(v.x, v.y, v.z, e.box, d, push);
        if (Math.abs(push.dx) + Math.abs(push.dy) + Math.abs(push.dz) > 0.001) moved[i] = 1;
        v.set(v.x + push.dx, v.y + push.dy, v.z + push.dz);
        if (lamp && out && v.x < middle === (out === 'left')) {
          // the glass is gone: the lamp shrinks into its hole and gives no light
          v.set(middle + (out === 'left' ? -1 : 1) * 0.3 * (e.box.max.x - e.box.min.x), v.y * 0.02 + 0.98 * (e.box.min.y + 0.4), e.box.min.z + 0.6);
          moved[i] = 1;
        }
        any ||= moved[i] === 1 || push.scratch > 0;
        v.applyMatrix4(back).toArray(position, i * 3);
        if (colours) for (let c = 0; c < colour!.itemSize; c++) colours[i * colour!.itemSize + c] = colour!.getComponent(i, c) * (c < 3 ? 1 - 0.7 * push.scratch : 1);
      }
      if (!any) continue;
      const g = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(p.original.attributes)) g.setAttribute(name, a);
      g.setIndex(p.original.index);
      g.setAttribute('position', new THREE.BufferAttribute(position, 3));
      if (colours) g.setAttribute('color', new THREE.BufferAttribute(colours, colour!.itemSize));
      const normal = p.original.getAttribute('normal');
      if (normal) {
        g.deleteAttribute('normal');
        g.computeVertexNormals();
        const made = g.getAttribute('normal');
        for (let i = 0; i < from.count; i++) if (!moved[i]) made.setXYZ(i, normal.getX(i), normal.getY(i), normal.getZ(i));
      }
      g.computeBoundingSphere();
      g.computeBoundingBox();
      p.mesh.geometry = g;
    }
    if (stageOf(d) >= 3) this.crack(e, d);
  }

  /** A star of cracks in the pane that looks to the worst side. */
  private crack(e: Entry, d: Damage): void {
    const worst = ZONES.reduce((a, b) => (d[b] > d[a] ? b : a));
    const look: Record<Zone, THREE.Vector3> = { front: new THREE.Vector3(0, 0.6, -0.8), rear: new THREE.Vector3(0, 0.6, 0.8), left: new THREE.Vector3(-1, 0.2, 0), right: new THREE.Vector3(1, 0.2, 0) };
    const triangles: THREE.Triangle[] = [];
    for (const p of e.parts) {
      if (!/^glass/.test(p.name)) continue;
      const g = p.mesh.geometry;
      const at = g.getAttribute('position');
      const count = g.index ? g.index.count : at.count;
      const corner = (k: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(at, g.index ? g.index.getX(k) : k).applyMatrix4(p.into);
      for (let k = 0; k + 2 < count; k += 3) triangles.push(new THREE.Triangle(corner(k), corner(k + 1), corner(k + 2)));
    }
    const lines = crackLines(triangles, look[worst].normalize());
    if (!lines.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    const mesh = new THREE.LineSegments(g, CRACK);
    mesh.renderOrder = 2;
    mesh.userData.shadow = 'none';
    e.extra.add(mesh);
  }
}

const CRACK = new THREE.LineBasicMaterial({ color: 0xdfe6ea, transparent: true, opacity: 0.75, depthWrite: false });

/** Rays and two broken rings on the glass that faces `look`; pairs of points. */
export function crackLines(triangles: readonly THREE.Triangle[], look: THREE.Vector3): number[] {
  const n = new THREE.Vector3();
  const facing = triangles.filter((t) => Math.abs(t.getNormal(n).dot(look)) > 0.75 && t.getArea() > 1e-5);
  if (!facing.length) return [];
  // the outermost pane only
  const mid = new THREE.Vector3();
  const depth = (t: THREE.Triangle): number => t.getMidpoint(mid).dot(look);
  const pane = facing.filter((t) => depth(t) > 0);
  const use = pane.length ? pane : facing;
  const box = new THREE.Box3();
  for (const t of use) box.expandByPoint(t.a).expandByPoint(t.b).expandByPoint(t.c);
  const u = new THREE.Vector3(0, 1, 0).cross(look).normalize();
  const w = look.clone().cross(u).normalize();
  const centre = box.getCenter(new THREE.Vector3()).addScaledVector(u, 0.22);
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  const on = (a: number, r: number): THREE.Vector3 | null => {
    ray.origin.copy(centre).addScaledVector(u, Math.cos(a) * r).addScaledVector(w, Math.sin(a) * r).addScaledVector(look, 3);
    ray.direction.copy(look).negate();
    let best: THREE.Vector3 | null = null;
    for (const t of use) if (ray.intersectTriangle(t.a, t.b, t.c, false, hit) && (!best || hit.dot(look) > best.dot(look))) best = hit.clone();
    return best?.addScaledVector(look, 0.006) ?? null;
  };
  const out: number[] = [];
  const line = (a: THREE.Vector3 | null, b: THREE.Vector3 | null): void => {
    if (a && b && a.distanceTo(b) < 0.3) out.push(a.x, a.y, a.z, b.x, b.y, b.z);
  };
  const RAYS = 11;
  const way = (k: number, r: number): number => (k / RAYS) * 2 * Math.PI + 0.22 * Math.sin(k * 7.1) + 0.12 * Math.sin(r * 31 + k * 3);
  for (let k = 0; k < RAYS; k++) {
    const long = 0.2 + 0.3 * Math.abs(Math.sin(k * 4.7 + 1));
    for (let r = 0; r < long; r += 0.05) line(on(way(k, r), r), on(way(k, r + 0.05), r + 0.05));
    for (const r of [0.07, 0.17]) if ((k + (r > 0.1 ? 1 : 0)) % 4) line(on(way(k, r), r), on(way(k + 1, r), r));
  }
  return out;
}
