// Damage one can see: dents, scratches, a hanging bumper, cracked glass, a headlight that is gone. The
// shapes of the vehicle's own model are copied once and pushed about; the same damage always gives the
// same picture, and none gives the original back.
import * as THREE from 'three';
import { lampSide } from '../world/night/lamp-spots';
import { isOn } from '../core/switches';
import { DENT, type Damage, type Mark, ZONES, type Zone, deadLamp, stageOf } from './rules';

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
  // no throw-away lists here: this runs for every point of a car
  const { min, max } = box;
  const length = max.z - min.z;
  const width = max.x - min.x;
  const size = Math.min(1.3, length / LENGTH);
  const up = (y - min.y) / (max.y - min.y || 1);
  for (const zone of ZONES) {
    const end = zone === 'front' || zone === 'rear';
    const bent = d.bent?.[zone];
    const k = bent === undefined ? d[zone] / 100 : bent / (end ? DENT.limit : DENT.side);
    if (!k) continue;
    const sign = zone === 'front' || zone === 'left' ? 1 : -1;
    const inward = zone === 'front' ? z - min.z : zone === 'rear' ? max.z - z : zone === 'left' ? x - min.x : max.x - x;
    const reach = end ? 0.24 * length : 0.24 * width;
    // full at the skin, nothing at `reach`; the roof keeps its place
    const w = (1 - ramp(inward, 0, reach)) * (1 - ramp(up, 0.6, 0.95));
    if (w <= 0) continue;
    const n = end ? swell(x, y) : swell(z * 0.7, y);
    const deep = (bent ?? (end ? DEEP.end : DEEP.side) * k) * size * w * (0.65 + 0.35 * n);
    if (end) out.dz += sign * deep;
    else out.dx += sign * deep;
    out.dy += 0.09 * size * k * w * swell(x * 1.7 + z, z * 1.3);
    const more = bent === undefined ? 0 : 0.3 * k; // the deeper, the more of the paint is gone
    // streaks run along the way it was dragged
    const streak = end ? swell(x * 6, y * 1.5 + z) : swell(y * 9, z * 0.6);
    out.scratch = Math.max(out.scratch, w * Math.min(1, 0.35 + k * 1.6) * ramp(streak, 0.05 - more, 0.4 - more));
  }
  // the bumper comes off its hook on one side; with the places known, on the side that was hit (`hangOf`)
  if (stageOf(d) >= 2 && !(d.marks && isOn('looseBumper'))) {
    const front = d.front >= d.rear;
    const inward = front ? z - min.z : max.z - z;
    const w = (1 - ramp(inward, 0.05 * length, 0.11 * length)) * (1 - ramp(up, 0.3, 0.4));
    out.dy -= w * 0.075 * Math.min(1, size) * ((x - min.x) / (width || 1)) * 2;
  }
  return out;
}

/** How far a blow reaches into the body, metres: about a quarter of its length from an end, of its width from a side. */
const reachOf = (m: Mark, box: Size): number => 0.24 * (Math.abs(m.nz) * (box.max.z - box.min.z) + Math.abs(m.nx) * (box.max.x - box.min.x));
/** Metres beside the middle of a blow. */
const beside = (m: Mark, x: number, z: number): number => (z - m.z) * m.nx - (x - m.x) * m.nz;

/** 1 where a blow reaches, 0 above: the roof keeps its place, and a wall or a car does not press in a bus at the height of its display. */
const below = (y: number, box: Size): number => {
  const height = box.max.y - box.min.y || 1;
  return 1 - ramp((y - box.min.y) / height, Math.min(0.6, 0.95 / height), Math.min(0.95, 1.6 / height));
};

/** Where the skin begins for whatever comes the way of this blow: the outermost of these points (x, y, z …) that it meets. */
export function skinOf(m: Mark, box: Size, points: Iterable<Float32Array>): number {
  const top = box.min.y + Math.min(0.95, 0.6 * (box.max.y - box.min.y));
  let least = Infinity;
  for (const at of points)
    for (let i = 0; i < at.length; i += 3) {
      if (at[i + 1]! > top || (m.wide && Math.abs(beside(m, at[i]!, at[i + 2]!)) > m.wide * 0.8)) continue;
      const t = at[i]! * m.nx + at[i + 2]! * m.nz;
      if (t < least) least = t;
    }
  return Number.isFinite(least) ? least : m.x * m.nx + m.z * m.nz;
}

/** Adds what one blow at a place does to a point; `skin` from `skinOf`. */
export function pressAt(x: number, y: number, z: number, box: Size, m: Mark, skin: number, out: Push): void {
  const inward = x * m.nx + z * m.nz - skin;
  const reach = reachOf(m, box);
  if (inward >= reach) return;
  const off = beside(m, x, z);
  const across = m.wide ? Math.exp(-((off / m.wide) ** 2)) : 1;
  const w = (1 - ramp(inward, 0, reach)) * below(y, box) * across;
  if (w < 0.004) return;
  const size = Math.min(1.3, (box.max.z - box.min.z) / LENGTH);
  // uneven like crushed metal: the more, the deeper
  const wave = swell(off * 0.8 + m.x, y * 0.6 + m.z);
  // sheet metal folds along lines, it does not roll like cloth; nothing here hangs on how deep a point lies, or a plate would sink into the grille behind it
  const n = 0.45 * wave + 0.55 * (1 - 2 * Math.min(1, Math.abs(swell(off * 0.6 + m.z, y * 0.4 + m.x)) * 2.2));
  const deep = m.deep * size * w * (0.74 + 0.26 * n);
  out.dx += m.nx * deep;
  out.dz += m.nz * deep;
  out.dy += 0.16 * m.deep * size * w * swell(off * 0.9 + inward, inward * 1.3 + m.x);
  const k = Math.min(1, m.deep / DENT.limit);
  out.scratch = Math.max(out.scratch, w * Math.min(1, 0.35 + k * 1.6) * ramp(swell(y * 9, off * 0.9 + inward), 0.05 - 0.3 * k, 0.4 - 0.3 * k));
}

/** No point goes further than this, however many blows there were. */
function hold(p: Push, box: Size): void {
  const most = DENT.limit * 1.1 * Math.min(1.3, (box.max.z - box.min.z) / LENGTH);
  const far = Math.hypot(p.dx, p.dz);
  if (far <= most) return;
  p.dx *= most / far;
  p.dz *= most / far;
}

/** Metres a blow has to press in before a window beside it breaks, the windscreen cracks, a bumper comes off its hook. */
const BREAKS = { side: 0.075, rear: 0.13, screen: 0.14, bumper: 0.12 };

/** The side a blow came to that costs a window, or null. The windscreen is two sheets with a film between: it only cracks. */
export function paneOf(m: Mark): Zone | null {
  if (Math.abs(m.nx) > 0.7) return m.deep >= BREAKS.side ? (m.nx > 0 ? 'left' : 'right') : null;
  return m.nz < -0.7 && m.deep >= BREAKS.rear ? 'rear' : null;
}

/** How far a bumper hangs down here because of blows to its end, metres: on the side that was hit, both hooks never. */
export function hangOf(x: number, y: number, z: number, box: Size, marks: readonly Mark[]): number {
  const [length, width] = [box.max.z - box.min.z, box.max.x - box.min.x || 1];
  let most = 0;
  for (const m of marks) {
    if (Math.abs(m.nz) < 0.6 || m.deep < BREAKS.bumper) continue;
    const inward = m.nz > 0 ? z - box.min.z : box.max.z - z;
    const w = (1 - ramp(inward, 0.05 * length, 0.11 * length)) * (1 - ramp((y - box.min.y) / (box.max.y - box.min.y || 1), 0.3, 0.4));
    if (w <= 0) continue;
    const middle = (box.min.x + box.max.x) / 2;
    const out = Math.max(0, 0.5 + ((x - middle) / width) * (m.x < middle ? -1 : 1));
    // never down to the road
    most = Math.max(most, w * out * Math.min(0.14, 0.05 + 0.5 * (m.deep - BREAKS.bumper) + 0.04, Math.max(0, box.min.y - 0.04)));
  }
  return most;
}

/** Which triangles (numbers) of these are the window nearest to a blow: joined triangles that look its way. `at` = points of the body, `index` = three per triangle. */
export function windowAt(at: Float32Array, index: ArrayLike<number>, m: Mark, box: Size): number[] {
  const middle = { x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2 };
  const [a, b, c, n, e] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const root = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (root.get(r) !== r) r = root.get(r)!;
    root.set(k, r);
    return r;
  };
  const key = (v: THREE.Vector3): string => `${Math.round(v.x * 500)} ${Math.round(v.y * 500)} ${Math.round(v.z * 500)}`;
  const found: { t: number; key: string; area: number; near: number }[] = [];
  for (let t = 0; t * 3 + 2 < index.length; t++) {
    a.fromArray(at, index[t * 3]! * 3);
    b.fromArray(at, index[t * 3 + 1]! * 3);
    c.fromArray(at, index[t * 3 + 2]! * 3);
    n.subVectors(b, a).cross(e.subVectors(c, a));
    const area = n.length() / 2;
    if (area < 1e-6) continue;
    const side = ((a.x + b.x + c.x) / 3 - middle.x) * -m.nx + ((a.z + b.z + c.z) / 3 - middle.z) * -m.nz;
    if (side <= 0 || Math.abs(n.x * m.nx + n.z * m.nz) / (2 * area) < 0.5) continue;
    const keys = [a, b, c].map(key);
    for (const k of keys) if (!root.has(k)) root.set(k, k);
    root.set(find(keys[1]!), find(keys[0]!));
    root.set(find(keys[2]!), find(keys[0]!));
    const off = [a, b, c].map((v) => beside(m, v.x, v.z));
    const [low, high] = [Math.min(...off), Math.max(...off)];
    found.push({ t, key: keys[0]!, area, near: low > 0 ? low : high < 0 ? -high : 0 });
  }
  const panes = new Map<string, { list: number[]; area: number; near: number }>();
  for (const f of found) {
    const r = find(f.key);
    const p = panes.get(r) ?? { list: [], area: 0, near: Infinity };
    p.list.push(f.t);
    p.area += f.area;
    p.near = Math.min(p.near, f.near);
    panes.set(r, p);
  }
  let best: { list: number[]; area: number; near: number } | null = null;
  for (const p of panes.values()) if (p.area > 0.04 && p.near < 1 && (!best || p.near < best.near - 0.01 || (p.near < best.near + 0.01 && p.area > best.area))) best = p;
  return best?.list ?? [];
}

interface Part {
  mesh: THREE.Mesh;
  original: THREE.BufferGeometry;
  /** From the mesh into the frame of the body. */
  into: THREE.Matrix4;
  /** Its bent shape, filled again with every blow: a new one each time would send all of it to the graphics chip anew, which holds up the picture. */
  bent: THREE.BufferGeometry | null;
  /** Where it is in the frame of the body. */
  room: THREE.Box3;
  /** Its points in the frame of the body, worked out with the first blow. */
  points: Float32Array | null;
  name: string;
  /** Behind the paint and the glass: it follows in the next pictures. */
  inner: boolean;
}
interface Entry {
  parts: Part[];
  box: THREE.Box3;
  extra: THREE.Group;
  signature: string;
  /** What is shown; every blow makes a new one. */
  damage: Damage | null;
  first: THREE.Object3D | undefined;
}

/** Every mesh of a body that a blow can bend; `inner` = behind the paint and the glass. */
function dentable(o: THREE.Object3D, found: (mesh: THREE.Mesh, inner: boolean) => void, within = false): void {
  if (/^wheel_/.test(o.name) || /shadow/.test(o.name) || o.userData['cockpit'] || o.userData['whole']) return; // the driver's place (src/player/inside) and a roof tent stay whole
  const inner = within || /^(cabin|steering_)/.test(o.name);
  const mesh = o as THREE.Mesh;
  if (mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(mesh.material) && mesh.material.name !== 'contact_shadow') found(mesh, inner);
  for (const c of o.children) dentable(c, found, inner);
}

export class Dents {
  private known = new WeakMap<THREE.Object3D, Entry>();
  /** Insides that have yet to follow the latest blow. */
  /** Cars got ready for their first blow. */
  private preparing = new WeakMap<Entry, Generator<undefined, void>>();
  private later = new Map<Entry, { parts: Part[]; bend: (p: Part) => void }>();

  /** Shows this damage on a vehicle; cheap when nothing changed. `body` = everything that can be dented. */
  show(body: THREE.Object3D, damage: Damage | null): void {
    let e = this.known.get(body);
    if (!damage && !e) return;
    if (e && e.damage === damage && e.first === body.children[0]) return;
    const signature = damage ? ZONES.map((z) => `${damage[z]} ${damage.bent?.[z] ?? ''}`).join() + (damage.lamp ?? '') + (damage.marks?.map((m) => `${m.x} ${m.z} ${m.deep}`).join() ?? '') : '';
    // the model file came after the damage: its shapes are new
    if (e && e.first !== body.children[0]) {
      e.extra.removeFromParent();
      this.later.delete(e);
      this.preparing.delete(e);
      this.known.delete(body);
      e = undefined;
    }
    if (e) e.damage = damage;
    if (e?.signature === signature) return;
    if (e) this.preparing.delete(e);
    // read ahead of time (`prepare`): if anything of the car was changed since, read again
    if (e && !e.signature && !this.fresh(e, body)) {
      e.extra.removeFromParent();
      e = undefined;
    }
    if (!e) this.known.set(body, (e = this.read(body)));
    e.signature = signature;
    e.damage = damage;
    this.reset(e);
    if (damage) this.apply(e, damage);
    else for (const p of e.parts) {
      p.bent?.dispose();
      p.bent = null;
    }
  }

  /**
   * Once a picture for the car that is driven: works out in small steps what its first blow needs, and goes through a blow
   * once without showing it, so that the first one costs what the later ones do.
   */
  prepare(body: THREE.Object3D): void {
    let e = this.known.get(body);
    if (e && e.first !== body.children[0] && !e.damage) {
      e.extra.removeFromParent();
      this.preparing.delete(e);
      e = undefined;
    }
    if (!e) {
      this.known.set(body, (e = this.read(body)));
      this.preparing.set(e, this.steps(e));
      return;
    }
    if (this.later.size) return;
    if (this.preparing.get(e)?.next().done) this.preparing.delete(e);
  }

  private *steps(e: Entry): Generator<undefined, void> {
    const outer = e.parts.filter((p) => !p.inner);
    for (const p of outer) {
      p.points ??= pointsOf(p);
      yield;
    }
    const mark: Mark = { x: (e.box.min.x + e.box.max.x) / 2, z: e.box.min.z, nx: 0, nz: 1, deep: 0.1, wide: 0 };
    const bend = this.bender(e, { front: 20, rear: 0, left: 0, right: 0, bent: { front: 0.1, rear: 0, left: 0, right: 0 }, marks: [mark] });
    yield;
    // three times: only then does the browser run these sums at full speed
    for (let round = 0; round < 3; round++) {
      for (const p of outer) {
        if (p.mesh.geometry !== p.original) return;
        bend(p);
        p.mesh.geometry = p.original;
        yield;
      }
      this.crack(e, 'front');
      this.clear(e);
      yield;
    }
  }

  /** Whether the car still has the shapes that were read. */
  private fresh(e: Entry, body: THREE.Object3D): boolean {
    let n = 0;
    let same = true;
    dentable(body, (mesh) => (same &&= e.parts[n++]?.original === mesh.geometry));
    return same && n === e.parts.length;
  }

  /** Once a picture: seats and dashboard follow a blow part by part, so that it does not hold up the picture in which it is seen. */
  update(): void {
    for (const [e, { parts, bend }] of this.later) {
      const p = parts.pop();
      if (p) {
        this.whole(p);
        bend(p);
      }
      if (!parts.length) this.later.delete(e);
      if (p) return;
    }
  }

  private read(body: THREE.Object3D): Entry {
    body.updateWorldMatrix(true, true);
    const home = body.matrixWorld.clone().invert();
    const parts: Part[] = [];
    const box = new THREE.Box3();
    dentable(body, (mesh, inner) => {
      const into = home.clone().multiply(mesh.matrixWorld);
      mesh.geometry.computeBoundingBox();
      const room = mesh.geometry.boundingBox!.clone().applyMatrix4(into);
      const { name } = mesh.material as THREE.Material;
      parts.push({ mesh, original: mesh.geometry, bent: null, into, room, inner, points: null, name: `${name} ${lampSide(mesh.material as THREE.Material) === 'front' ? 'head' : ''}` });
      box.union(room);
    });
    const extra = new THREE.Group();
    extra.name = 'cracks';
    const first = body.children[0];
    body.add(extra);
    return { parts, box, extra, signature: '', damage: null, first };
  }

  private reset(e: Entry): void {
    this.later.delete(e);
    // insides stay bent till their turn comes, or they would show through the dents
    for (const p of e.parts) if (!p.inner || !e.damage) this.whole(p);
    this.clear(e);
  }

  private clear(e: Entry): void {
    for (const c of [...e.extra.children]) {
      (c as THREE.LineSegments).geometry.dispose();
      c.removeFromParent();
    }
  }

  private whole(p: Part): void {
    if (p.mesh.geometry !== p.original && p.mesh.geometry !== p.bent) p.mesh.geometry.dispose();
    p.mesh.geometry = p.original;
  }

  /** What bends one part by this damage. */
  private bender(e: Entry, d: Damage): (p: Part) => void {
    const out = deadLamp(d);
    const middle = (e.box.min.x + e.box.max.x) / 2;
    const length = (e.box.min.z + e.box.max.z) / 2;
    const push: Push = { dx: 0, dy: 0, dz: 0, scratch: 0 };
    const [v, back] = [new THREE.Vector3(), new THREE.Matrix4()];
    const skins = d.marks ? e.parts.filter((p) => !p.inner && !/^glass|contact/.test(p.name)).map((p) => (p.points ??= pointsOf(p))) : [];
    const marks = d.marks?.map((m) => ({ m, skin: skinOf(m, e.box, skins) })) ?? [];
    const hangs = isOn('looseBumper');
    const hit = reaches(e.box, d, marks);
    const broken = isOn('crashGlass') ? (d.marks ?? []).filter(paneOf) : [];
    return (p) => {
      const lamp = / head$/.test(p.name) && e.box.max.x - e.box.min.x > 1.2; // a motorbike has only one
      const pane = broken.length > 0 && /^glass/.test(p.name);
      if (!pane && !(lamp && out) && !hit(p.room.min.x, p.room.max.x, p.room.min.z, p.room.max.z)) return;
      if (d.marks) p.points ??= pointsOf(p);
      const gone = pane ? this.broken(p, broken, e.box) : null;
      const from = p.original.getAttribute('position');
      const colour = p.original.getAttribute('color');
      back.copy(p.into).invert();
      // a shape with a window missing has its own list of triangles
      const again = gone ? null : p.bent;
      const position = (again?.getAttribute('position').array as Float32Array | undefined) ?? new Float32Array(from.count * 3);
      const colours = colour && /paint|plastic/.test(p.name) ? ((again?.getAttribute('color').array as Float32Array | undefined) ?? new Float32Array(from.count * colour.itemSize)) : null;
      const moved = new Uint8Array(from.count);
      const stiff = marks.length && /^plate/.test(p.name) ? endsOf(p.points!, length) : null;
      let any = false;
      for (let i = 0; i < from.count; i++) {
        if (p.points && !stiff && !(lamp && out)) {
          const px = p.points[i * 3]!;
          const pz = p.points[i * 3 + 2]!;
          if (!hit(px, px, pz, pz)) {
            position[i * 3] = from.getX(i);
            position[i * 3 + 1] = from.getY(i);
            position[i * 3 + 2] = from.getZ(i);
            if (colours) for (let c = 0; c < colour!.itemSize; c++) colours[i * colour!.itemSize + c] = colour!.getComponent(i, c);
            continue;
          }
        }
        v.fromBufferAttribute(from, i).applyMatrix4(p.into);
        const whole = stiff ? stiff[v.z < length ? 0 : 1] : null;
        const x = whole ? whole[0] : v.x;
        const y = whole ? whole[1] : v.y;
        const z = whole ? whole[2] : v.z;
        pushOf(x, y, z, e.box, d, push);
        if (marks.length) {
          for (const { m, skin } of marks) pressAt(x, y, z, e.box, m, skin, push);
          hold(push, e.box);
          if (hangs) push.dy -= hangOf(x, y, z, e.box, d.marks!);
        }
        if (Math.abs(push.dx) + Math.abs(push.dy) + Math.abs(push.dz) > 0.001) moved[i] = 1;
        if (stiff && Math.abs(push.dz) > 0.02) push.dz -= Math.sign(push.dz) * Math.min(0.03, 0.25 * Math.abs(push.dz)); // over the folds, not in them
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
      if (!any && !gone) return;
      const normal = p.original.getAttribute('normal');
      const g = again ?? new THREE.BufferGeometry();
      if (again) {
        g.getAttribute('position').needsUpdate = true;
        if (colours) g.getAttribute('color').needsUpdate = true;
      } else {
        for (const [name, a] of Object.entries(p.original.attributes)) if (name !== 'normal') g.setAttribute(name, a);
        g.setIndex(gone ?? p.original.index);
        g.setAttribute('position', new THREE.BufferAttribute(position, 3));
        if (colours) g.setAttribute('color', new THREE.BufferAttribute(colours, colour!.itemSize));
        if (!gone) p.bent = g;
      }
      if (normal) {
        g.computeVertexNormals();
        const made = g.getAttribute('normal');
        for (let i = 0; i < from.count; i++) if (!moved[i]) made.setXYZ(i, normal.getX(i), normal.getY(i), normal.getZ(i));
      }
      g.computeBoundingSphere();
      g.computeBoundingBox();
      p.mesh.geometry = g;
    };
  }

  private apply(e: Entry, d: Damage): void {
    const bend = this.bender(e, d);
    for (const p of e.parts) if (!p.inner) bend(p);
    const inside = e.parts.filter((p) => p.inner);
    if (inside.length) this.later.set(e, { parts: inside, bend });
    const screen = isOn('crashGlass') && !!d.marks?.some((m) => m.nz > 0.6 && m.deep >= BREAKS.screen);
    if (screen) this.crack(e, 'front');
    else if (stageOf(d) >= 3) this.crack(e, ZONES.reduce((a, b) => (d[b] > d[a] ? b : a)));
  }

  /** The glass without the windows that broke; null when all are whole. */
  private broken(p: Part, marks: readonly Mark[], box: Size): THREE.BufferAttribute | null {
    const { index } = p.original;
    const all = index ? Array.from(index.array) : Array.from({ length: p.points!.length / 3 }, (_, i) => i);
    const gone = new Set(marks.flatMap((m) => windowAt(p.points!, all, m, box)));
    return gone.size ? new THREE.Uint32BufferAttribute(all.filter((_, i) => !gone.has(Math.floor(i / 3))), 1) : null;
  }

  /** A star of cracks in the pane that looks to this side. */
  private crack(e: Entry, worst: Zone): void {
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

/**
 * Whether anything of this damage can reach into a piece of the body (or to a point, given twice): most of what is inside a
 * car stays as it is, and need not be worked out.
 */
type Reaches = (x0: number, x1: number, z0: number, z1: number) => boolean;
function reaches(box: Size, d: Damage, marks: readonly { m: Mark; skin: number }[]): Reaches {
  const [length, width] = [box.max.z - box.min.z, box.max.x - box.min.x];
  // at both ends at least as far as a bumper that hangs (`pushOf`, `hangOf`)
  const far = (zone: Zone, share: number, size: number): number => (d.bent?.[zone] ?? d[zone] ? 0.24 : share) * size;
  const [front, rear] = [box.min.z + far('front', 0.11, length), box.max.z - far('rear', 0.11, length)];
  const [left, right] = [box.min.x + far('left', 0, width), box.max.x - far('right', 0, width)];
  const ways = marks.map(({ m, skin }) => ({ nx: m.nx, nz: m.nz, to: skin + reachOf(m, box) }));
  return (x0, x1, z0, z1) => {
    if (z0 < front || z1 > rear || x0 < left || x1 > right) return true;
    for (const w of ways) if ((w.nx > 0 ? x0 : x1) * w.nx + (w.nz > 0 ? z0 : z1) * w.nz < w.to) return true;
    return false;
  };
}

/** A number plate moves as one piece: the middle of the points before and behind `half` (z). */
function endsOf(at: Float32Array, half: number): [V, V] {
  const sum = [[0, 0, 0, 0], [0, 0, 0, 0]];
  for (let i = 0; i < at.length; i += 3) {
    const s = sum[at[i + 2]! < half ? 0 : 1]!;
    for (let k = 0; k < 3; k++) s[k]! += at[i + k]!;
    s[3]!++;
  }
  return sum.map(([x, y, z, n]) => [x! / (n || 1), y! / (n || 1), z! / (n || 1)]) as [V, V];
}
type V = [number, number, number];

function pointsOf(p: Part): Float32Array {
  const from = p.original.getAttribute('position');
  const [out, v] = [new Float32Array(from.count * 3), new THREE.Vector3()];
  for (let i = 0; i < from.count; i++) v.fromBufferAttribute(from, i).applyMatrix4(p.into).toArray(out, i * 3);
  return out;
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

/** Cracks too small to be seen, to be drawn once while the game loads (as in burst.ts). */
export const crackTwin = (): THREE.LineSegments => new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, -500, 0, 0, -500.001, 0], 3)), CRACK);
