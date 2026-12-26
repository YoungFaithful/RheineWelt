// The single physics world (PLAN.md section 7, rule 7). Owned by Player.
// No three.js in here, so the same code runs in headless tests.
import RAPIER from '@dimforge/rapier3d-compat';
import type { Bounds, BoxCollision, GroundAt, ObjectCollision, PostCollision, TileCollision } from '../core/types';
import { openTerrain } from '../world/openings';
import { Foliage } from './foliage';

export const FIXED_DT = 1 / 60;
export const GRAVITY = 9.81;

// Collision groups: membership in the high 16 bits, filter in the low 16 bits.
export const G_GROUND = 0x0001;
export const G_BUILDING = 0x0002;
export const G_WALKER = 0x0004;
export const G_CAR = 0x0008;
export const G_WALL = 0x0010;
/** Invisible barriers from content/barriers.json: they stop the car's body and nothing else. */
export const G_BARRIER = 0x0020;
/** Trunks, posts, benches, hedges: they stop walker and car; wheels and camera ignore them. */
export const G_OBJECT = 0x0040;
/** Raised pavements and kerbs of the real streets. Ground to everybody; its own group so that R can keep the car off them. */
export const G_KERB = 0x0080;
/**
 * The steep faces of the kerbs. A wheel is a single ray: on a 45° face its spring and tyre would push the whole car
 * sideways, so wheels ignore the faces and feel a step from gutter to pavement, as a rolling tyre does.
 */
export const G_KERB_FACE = 0x0100;
export const G_ALL = 0xffff;
export const groups = (member: number, filter: number): number => ((member << 16) | filter) >>> 0;

/** Triangles of a tile that are solid: walls and decks, raised pavements, the steep faces of kerbs. */
export interface SolidMesh {
  vertices: Float32Array;
  indices: Uint32Array;
  /** 'rail' = guard rails: closed bodies, smooth to slide along (src/world/motorway/guard.ts). */
  kind: 'building' | 'kerb' | 'kerbFace' | 'rail' | 'ground';
}

/** Steel guard rails are smooth, in town as on the motorway: a car slides along them and comes off again. */
const SMOOTH = 0.08;
const isRail = (b: BoxCollision): boolean => b.sort === 'guard' || b.sort === 'guard2';

const boxShape = (b: BoxCollision): RAPIER.ColliderDesc =>
  RAPIER.ColliderDesc.cuboid(b.hx, (b.y1 - b.y0) / 2, b.hz)
    .setTranslation(b.x, (b.y0 + b.y1) / 2, b.z)
    .setRotation({ x: 0, y: Math.sin(b.rotation / 2), z: 0, w: Math.cos(b.rotation / 2) })
    .setFriction(isRail(b) ? SMOOTH : 0.3)
    .setFrictionCombineRule(isRail(b) ? RAPIER.CoefficientCombineRule.Min : RAPIER.CoefficientCombineRule.Average)
    .setCollisionGroups(groups(G_OBJECT, G_WALKER | G_CAR));

/** Triangles one drives on, and those steeper than about 25°. */
export function splitBySlope(v: Float32Array, index: Uint16Array | Uint32Array): { flat: Uint32Array; steep: Uint32Array } {
  const flat: number[] = [];
  const steep: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
    const [ux, uy, uz] = [v[b]! - v[a]!, v[b + 1]! - v[a + 1]!, v[b + 2]! - v[a + 2]!];
    const [wx, wy, wz] = [v[c]! - v[a]!, v[c + 1]! - v[a + 1]!, v[c + 2]! - v[a + 2]!];
    const up = Math.abs(uz * wx - ux * wz);
    const side = Math.hypot(uy * wz - uz * wy, ux * wy - uy * wx);
    (side > 0.47 * up ? steep : flat).push(index[i]!, index[i + 1]!, index[i + 2]!);
  }
  return { flat: Uint32Array.from(flat), steep: Uint32Array.from(steep) };
}

/** Turn of an object: heading, then nose up, then right side down. */
export function objectRotation(o: Pick<ObjectCollision, 'rotation' | 'pitch' | 'roll'>): { x: number; y: number; z: number; w: number } {
  const [cy, sy, cx, sx, cz, sz] = [o.rotation / 2, (o.pitch ?? 0) / 2, -(o.roll ?? 0) / 2].flatMap((a) => [Math.cos(a), Math.sin(a)]) as [number, number, number, number, number, number];
  return { x: cy * sx * cz + sy * cx * sz, y: sy * cx * cz - cy * sx * sz, z: cy * cx * sz - sy * sx * cz, w: cy * cx * cz + sy * sx * sz };
}

/** An upright solid with this outline (x and z in turn, from a pivot), `half` high to both sides; its middle at cx, cz. */
export function prism(plan: readonly number[], half: number, cx: number, cz: number): RAPIER.ColliderDesc {
  const points = new Float32Array(plan.length * 3);
  for (let i = 0, k = 0; i < plan.length; i += 2) for (const y of [-half, half]) points.set([plan[i]! - cx, y, plan[i + 1]! - cz], 3 * k++);
  return RAPIER.ColliderDesc.convexHull(points)!;
}

/** Do two solids meet within `seconds` if each goes on as it moves now? */
export function willMeet(a: RAPIER.Collider, va: RAPIER.Vector, b: RAPIER.Collider, vb: RAPIER.Vector, seconds: number): boolean {
  return a.shape.castShape(a.translation(), a.rotation(), va, b.shape, b.translation(), b.rotation(), vb, 0, seconds, true) !== null;
}

/** The body of a street object as a collider; `at` = where it stands, or null for one hung to a rigid body at its foot. */
export function objectCollider(o: ObjectCollision, at: ObjectCollision | null): RAPIER.ColliderDesc {
  const s = o.shape;
  const c = s.kind === 'cylinder' ? [0, s.height / 2, 0] : s.centre;
  const desc = s.kind === 'cylinder' ? RAPIER.ColliderDesc.cylinder(s.height / 2, s.radius) : s.plan ? prism(s.plan, s.half[1], s.centre[0], s.centre[2]) : RAPIER.ColliderDesc.cuboid(...s.half);
  desc.setFriction(0.3);
  if (!at) return desc.setTranslation(c[0]!, c[1]!, c[2]!);
  const q = objectRotation(at);
  // the middle of the shape, turned with the object
  const [x, y, z] = c as [number, number, number];
  const [tx, ty, tz] = [2 * (q.y * z - q.z * y), 2 * (q.z * x - q.x * z), 2 * (q.x * y - q.y * x)];
  return desc
    .setTranslation(at.x + x + q.w * tx + q.y * tz - q.z * ty, at.y + y + q.w * ty + q.z * tx - q.x * tz, at.z + z + q.w * tz + q.x * ty - q.y * tx)
    .setRotation(q);
}

let ready: Promise<void> | null = null;
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

export class Physics {
  readonly world: RAPIER.World;
  private tiles = new Map<string, RAPIER.Collider[]>();
  private walls: RAPIER.Collider[] = [];
  private barriers: RAPIER.Collider[] = [];
  /** Crowns and hedges for the camera; not part of the physics. */
  readonly foliage = new Foliage();
  /** Street furniture and parked cars by their ids. */
  private objects = new Map<string, { collider: RAPIER.Collider; tile: string; object: ObjectCollision }>();
  /** The same by the number of their collider. */
  private objectIds = new Map<number, string>();
  /** Things to do around every step (src/player/knock.ts). */
  onStep: { before(): void; after(): void; /** A tile goes with all that belongs to it. */ dropped?(tile: string): void } | null = null;
  /** By tile; '' = those that always stand. */
  private barrierLoops = new Map<string, (readonly [number, number])[][]>();

  constructor() {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = FIXED_DT;
    // After every step the engine's wrapper walks through all solids twice, in script, to find pieces of soft
    // bodies that came apart: 9 ms a step with 40,000 solids. There are no soft bodies here.
    this.world.mapNewSoftBodies = () => undefined;
  }

  /** Ground heightfield, building triangles, posts and boxes of one tile. */
  addTile(t: TileCollision): void {
    if (this.tiles.has(t.id)) return;
    const n = t.samples - 1;
    const step = t.size / n;
    const made: RAPIER.Collider[] = [];
    this.tiles.set(t.id, made);
    const open = t.openings?.length ? openTerrain(t, t.openings) : null;
    for (const f of open?.fields ?? [{ i0: 0, i1: n, j0: 0, j1: n }]) {
      // Rapier wants column-major storage: index col·(rows+1) + row, columns along +x, rows along +z.
      // height.bin is j·samples + i (i east, j south): transpose.
      const [cols, rows] = [f.i1 - f.i0, f.j1 - f.j0];
      const hf = new Float32Array((cols + 1) * (rows + 1));
      for (let i = 0; i <= cols; i++) {
        for (let j = 0; j <= rows; j++) hf[i * (rows + 1) + j] = t.heights[(f.j0 + j) * t.samples + f.i0 + i]!;
      }
      const c = this.world.createCollider(
        RAPIER.ColliderDesc.heightfield(rows, cols, hf, { x: cols * step, y: 1, z: rows * step }, RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES)
          .setTranslation(t.x0 + ((f.i0 + f.i1) / 2) * step, 0, t.z0 + ((f.j0 + f.j1) / 2) * step)
          .setFriction(1)
          .setCollisionGroups(groups(G_GROUND, G_ALL)),
      );
      c.clearShapeCache(); // the engine has its own copy; the script's would stay as long as the tile
      made.push(c);
    }
    if (open) this.addMesh(t.id, { vertices: open.rest.vertices, indices: Uint32Array.from(open.rest.indices), kind: 'ground' });
    if (t.buildingVertices && t.buildingIndices) this.addMesh(t.id, { vertices: t.buildingVertices, indices: t.buildingIndices, kind: 'building' });
    if (t.streetVertices && t.streetIndices && t.streetIndices.length > 0) {
      const { flat, steep } = splitBySlope(t.streetVertices, t.streetIndices);
      this.addMesh(t.id, { vertices: t.streetVertices, indices: flat, kind: 'kerb' });
      this.addMesh(t.id, { vertices: t.streetVertices, indices: steep, kind: 'kerbFace' });
    }
    this.addObjects(t.id, t.posts ?? [], t.boxes ?? []);
    for (const o of t.objects ?? []) this.addObject(o, t.id);
    this.foliage.add(t.id, t.keepOut ?? []);
  }

  /** A tile whose solids come in piece by piece (its terrain is a tile of its own). */
  openTile(id: string): void {
    if (!this.tiles.has(id)) this.tiles.set(id, []);
  }

  /** More solid triangles for a tile that is there already (tiles that come in piece by piece). */
  addMesh(id: string, m: SolidMesh): void {
    if (!m.indices.length) return;
    const rail = m.kind === 'rail';
    const [member, friction] = rail ? [G_BUILDING, SMOOTH] : m.kind === 'building' ? [G_BUILDING, 0.6] : m.kind === 'ground' ? [G_GROUND, 1] : [m.kind === 'kerb' ? G_KERB : G_KERB_FACE, 1];
    const made = this.tiles.get(id);
    if (!made) return;
    const c = this.world.createCollider(
      RAPIER.ColliderDesc.trimesh(m.vertices, m.indices, rail ? RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES : undefined)
        .setFriction(friction)
        .setCollisionGroups(groups(member, G_ALL)),
    );
    if (rail) c.setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min);
    c.clearShapeCache(); // see addTile
    made.push(c);
  }

  /** Posts and boxes for a tile that is there already. */
  addObjects(id: string, posts: readonly PostCollision[], boxes: readonly BoxCollision[]): void {
    const made = this.tiles.get(id);
    if (!made) return;
    for (const p of posts) {
      const c = this.world.createCollider(
        RAPIER.ColliderDesc.cylinder((p.y1 - p.y0) / 2, p.radius)
          .setTranslation(p.x, (p.y0 + p.y1) / 2, p.z)
          .setFriction(0.3)
          .setCollisionGroups(groups(G_OBJECT, G_WALKER | G_CAR)),
      );
      made.push(c);
      if (p.young) this.saplings.set(c.handle, { post: p, made });
    }
    for (const b of boxes) this.addBox(b, made);
  }

  /** Fences, hedges and the like by the number of their collider: what a vehicle may break. */
  private sorted = new Map<number, { box: BoxCollision; made: RAPIER.Collider[] }>();

  /** Young trees by the number of their collider: what a vehicle may snap. */
  private saplings = new Map<number, { post: PostCollision; made: RAPIER.Collider[] }>();

  /** Young trees that touch a box. */
  youngTreesIn(centre: { x: number; y: number; z: number }, rotation: { x: number; y: number; z: number; w: number }, half: { x: number; y: number; z: number }): { collider: number; post: PostCollision }[] {
    const out: { collider: number; post: PostCollision }[] = [];
    if (!this.saplings.size) return out;
    this.world.intersectionsWithShape(centre, rotation, new RAPIER.Cuboid(half.x, half.y, half.z), (c) => {
      const s = this.saplings.get(c.handle);
      if (s) out.push({ collider: c.handle, post: s.post });
      return true;
    }, undefined, groups(G_CAR, G_OBJECT));
    return out;
  }

  /** Snapped: nothing solid is left of it until its tile comes back. */
  snap(collider: number): void {
    const s = this.saplings.get(collider);
    const i = s ? s.made.findIndex((c) => c.handle === collider) : -1;
    if (!s || i < 0) return;
    this.saplings.delete(collider);
    this.world.removeCollider(s.made.splice(i, 1)[0]!, false);
  }

  private addBox(b: BoxCollision, made: RAPIER.Collider[]): void {
    if (b.left) return b.left.forEach((r) => this.addBox(r, made));
    const c = this.world.createCollider(boxShape(b));
    made.push(c);
    if (b.sort) this.sorted.set(c.handle, { box: b, made });
  }

  /** What a collider belongs to: a street object, or a stretch of fence, wall or hedge. */
  belongsTo(collider: number): { object?: ObjectCollision; box?: BoxCollision } {
    return { object: this.object(this.objectIds.get(collider) ?? '') ?? undefined, box: this.sorted.get(collider)?.box };
  }

  /** Stretches of fence, wall or hedge that touch a box, by their colliders. */
  boxesIn(centre: { x: number; y: number; z: number }, rotation: { x: number; y: number; z: number; w: number }, half: { x: number; y: number; z: number }): { collider: number; box: BoxCollision }[] {
    const out: { collider: number; box: BoxCollision }[] = [];
    this.world.intersectionsWithShape(centre, rotation, new RAPIER.Cuboid(half.x, half.y, half.z), (c) => {
      const s = this.sorted.get(c.handle);
      if (s) out.push({ collider: c.handle, box: s.box });
      return true;
    }, undefined, groups(G_CAR, G_OBJECT));
    return out;
  }

  /** Broken through: only `rest` still stands, also when the tile comes back. */
  breakBox(collider: number, rest: BoxCollision[]): void {
    const s = this.sorted.get(collider);
    const i = s ? s.made.findIndex((c) => c.handle === collider) : -1;
    if (!s || i < 0) return;
    this.sorted.delete(collider);
    this.world.removeCollider(s.made.splice(i, 1)[0]!, false);
    s.box.left = rest;
    for (const r of rest) this.addBox(r, s.made);
    const { falls } = s.box;
    if (falls) for (const [c, o] of [...this.sorted]) if (o.box.falls === falls) this.breakBox(c, []);
  }

  /**
   * Takes a tile out of the books at once and hands over its solids; `discard` removes them in
   * portions. The same tile can come back in between.
   */
  detachTile(id: string): RAPIER.Collider[] {
    const list = this.tiles.get(id) ?? [];
    this.tiles.delete(id);
    for (const [key, o] of this.objects) {
      if (o.tile !== id) continue;
      this.objects.delete(key);
      this.objectIds.delete(o.collider.handle);
      list.push(o.collider);
    }
    this.barrierLoops.delete(id);
    this.onStep?.dropped?.(id);
    this.foliage.remove(id);
    return list;
  }

  discard(list: RAPIER.Collider[], n = Infinity): void {
    for (let i = 0; i < n && list.length; i++) {
      const c = list.pop()!;
      this.sorted.delete(c.handle);
      this.saplings.delete(c.handle);
      this.world.removeCollider(c, false);
    }
  }

  /** Makes new solids known to rays and shape tests before the next step. */
  refreshQueries(): void {
    const dt = this.world.timestep;
    this.world.timestep = 0;
    this.world.step();
    this.world.timestep = dt;
  }

  removeTile(id: string): void {
    this.discard([...(this.tiles.get(id) ?? [])]);
    this.tiles.delete(id);
    for (const [key, o] of this.objects) if (o.tile === id) this.removeObject(key);
    this.foliage.remove(id);
  }

  // ---------------------------------------------------------------- street objects one by one
  /** Street objects for a tile that is there already. */
  addThings(tile: string, objects: readonly ObjectCollision[]): void {
    if (this.tiles.has(tile)) for (const o of objects) this.addObject(o, tile);
  }

  /** The tile a street object came with; null when it is not there. */
  tileOf(id: string): string | null {
    return this.objects.get(id)?.tile ?? null;
  }

  private addObject(o: ObjectCollision, tile: string): void {
    if (this.objects.has(o.id)) return;
    const collider = this.world.createCollider(objectCollider(o, o).setCollisionGroups(groups(G_OBJECT, G_WALKER | G_CAR)));
    this.objects.set(o.id, { collider, tile, object: o });
    this.objectIds.set(collider.handle, o.id);
  }

  /** The street object with this id, or null (never there, or taken away). */
  object(id: string): ObjectCollision | null {
    return this.objects.get(id)?.object ?? null;
  }

  /** Its solid body, while it stands fast. */
  colliderOf(id: string): RAPIER.Collider | null {
    return this.objects.get(id)?.collider ?? null;
  }

  /** Takes one street object out of the physics world. */
  removeObject(id: string): boolean {
    const o = this.objects.get(id);
    if (!o) return false;
    this.objectIds.delete(o.collider.handle);
    this.world.removeCollider(o.collider, false);
    return this.objects.delete(id);
  }

  /** Street objects whose body touches a box. */
  objectsIn(centre: { x: number; y: number; z: number }, rotation: { x: number; y: number; z: number; w: number }, half: { x: number; y: number; z: number }): ObjectCollision[] {
    const out: ObjectCollision[] = [];
    this.world.intersectionsWithShape(
      centre,
      rotation,
      new RAPIER.Cuboid(half.x, half.y, half.z),
      (c) => {
        const o = this.objects.get(this.objectIds.get(c.handle) ?? '');
        if (o) out.push(o.object);
        return true;
      },
      undefined,
      groups(G_CAR, G_OBJECT),
    );
    return out;
  }

  /** Solid boxes that belong to no tile (a kiosk the game sets up). Same id again replaces them. */
  addObstacles(id: string, boxes: readonly BoxCollision[]): void {
    const key = `obstacles ${id}`;
    this.discard([...(this.tiles.get(key) ?? [])]);
    const made: RAPIER.Collider[] = [];
    for (const b of boxes) this.addBox(b, made);
    this.tiles.set(key, made);
  }

  /** Invisible walls just inside the edge of the loaded area. */
  setBounds(b: Bounds, minY: number, maxY: number, inset = 1.5): void {
    for (const c of this.walls) this.world.removeCollider(c, false);
    this.walls = [];
    const th = 5;
    const hy = (maxY - minY) / 2 + 150;
    const cy = (maxY + minY) / 2 + 100;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    const hx = (b.x1 - b.x0) / 2 + th * 2;
    const hz = (b.z1 - b.z0) / 2 + th * 2;
    const add = (x: number, z: number, sx: number, sz: number): void => {
      this.walls.push(
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(sx, hy, sz).setTranslation(x, cy, z).setFriction(0).setCollisionGroups(groups(G_WALL, G_ALL)),
        ),
      );
    };
    add(b.x0 + inset - th, cz, th, hz);
    add(b.x1 - inset + th, cz, th, hz);
    add(cx, b.z0 + inset - th, hx, th);
    add(cx, b.z1 - inset + th, hx, th);
  }

  /**
   * Car-only barriers: a thin upright box along every segment of every polyline [x, z], from
   * 2 m below the lowest to 3 m above the highest ground under it. The walker passes through.
   */
  setBarriers(polylines: readonly (readonly (readonly [number, number])[])[], groundAt: GroundAt): void {
    for (const c of this.barriers) this.world.removeCollider(c, false);
    this.barriers = [];
    this.barrierLoops.set('', this.makeBarriers(polylines, groundAt, this.barriers));
  }

  /** More of them for a tile that is there already; they go with it. */
  addBarriers(id: string, polylines: readonly (readonly (readonly [number, number])[])[], groundAt: GroundAt): void {
    const made = this.tiles.get(id);
    if (made && polylines.length) this.barrierLoops.set(id, this.makeBarriers(polylines, groundAt, made));
  }

  /** Puts the boxes into `out` and returns the closed loops. */
  private makeBarriers(polylines: readonly (readonly (readonly [number, number])[])[], groundAt: GroundAt, out: RAPIER.Collider[]): (readonly [number, number])[][] {
    const loops: (readonly [number, number])[][] = [];
    const half = 0.2;
    for (const line of polylines) {
      for (let k = 0; k + 1 < line.length; k++) {
        const [ax, az] = line[k]!;
        const [bx, bz] = line[k + 1]!;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) continue;
        let lo = Infinity;
        let hi = -Infinity;
        const n = Math.ceil(len);
        for (let i = 0; i <= n; i++) {
          const g = groundAt(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n);
          if (g === null) continue;
          lo = Math.min(lo, g);
          hi = Math.max(hi, g);
        }
        if (lo > hi) continue; // completely outside the loaded area
        const yaw = Math.atan2(-(bz - az), bx - ax); // turns the box's x axis onto the segment
        out.push(
          this.world.createCollider(
            // a little longer than the segment, so that corners have no gap
            RAPIER.ColliderDesc.cuboid(len / 2 + half, (hi - lo + 5) / 2, half)
              .setTranslation((ax + bx) / 2, (lo + hi + 1) / 2, (az + bz) / 2)
              .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
              .setFriction(0)
              .setCollisionGroups(groups(G_BARRIER, G_CAR)),
          ),
        );
      }
      const first = line[0];
      const last = line[line.length - 1];
      if (first && last && line.length > 3 && first[0] === last[0] && first[1] === last[1]) loops.push([...line]);
    }
    return loops;
  }

  /** True inside a closed barrier loop, where a car could not get out again. */
  insideBarrier(x: number, z: number): boolean {
    const inLoop = (loop: (readonly [number, number])[]): boolean => {
      let inside = false;
      for (let k = 0; k + 1 < loop.length; k++) {
        const [ax, az] = loop[k]!;
        const [bx, bz] = loop[k + 1]!;
        if (az > z !== bz > z && x < ax + ((bx - ax) * (z - az)) / (bz - az)) inside = !inside;
      }
      return inside;
    };
    for (const loops of this.barrierLoops.values()) if (loops.some(inLoop)) return true;
    return false;
  }

  /** True when a box standing at the given height touches no building and no barrier, with open sky above. */
  boxFits(x: number, y: number, z: number, half: { x: number; y: number; z: number }, rotation: { x: number; y: number; z: number; w: number }): boolean {
    const shape = new RAPIER.Cuboid(half.x, half.y, half.z);
    if (this.world.intersectionWithShape({ x, y, z }, rotation, shape, undefined, groups(G_CAR, G_BUILDING | G_BARRIER | G_WALL))) return false;
    return this.castRay(x, y, z, 0, 1, 0, 100, G_BUILDING) === null; // inside a house or under a bridge
  }

  /** The same for a vehicle: no fence, rail, tree or post either, and there may be a roof above. */
  standsFree(x: number, y: number, z: number, half: { x: number; y: number; z: number }, rotation: { x: number; y: number; z: number; w: number }): boolean {
    return !this.world.intersectionWithShape({ x, y, z }, rotation, new RAPIER.Cuboid(half.x, half.y, half.z), undefined, groups(G_CAR, G_BUILDING | G_BARRIER | G_WALL | G_OBJECT));
  }

  /** True where a raised pavement or kerb lies on the terrain. `y` = about the ground there. */
  onKerb(x: number, y: number, z: number): boolean {
    return this.castRay(x, y + 1, z, 0, -1, 0, 1.5, G_KERB | G_KERB_FACE) !== null;
  }

  step(): void {
    this.onStep?.before();
    this.world.step();
    this.onStep?.after();
  }

  /** Distance along a ray to the first solid of the given groups, or null. */
  castRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number, filter: number): number | null {
    const hit = this.world.castRay(
      new RAPIER.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }),
      maxDist,
      true,
      undefined,
      groups(G_ALL, filter),
    );
    return hit ? hit.timeOfImpact : null;
  }

  free(): void {
    this.world.free();
  }
}

export { RAPIER };
