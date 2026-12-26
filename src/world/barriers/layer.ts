// Draws the barriers: panels as instances per cell and sort near the eye, one simple mesh per cell
// further out, nothing beyond. Cells are switched as a whole, as in props.ts.
import * as THREE from 'three';
import { isOn } from '../../core/switches';
import { LAYER_SHADOW_NEAR } from '../look';
import { type Box, cellKey, growBox, noBox, showLevel } from '../cells';
import { type BarrierPlan, type Panel, SORTS } from './plan';
import { OWN, PAINT, type PanelShape, panelShape, pieceShape, wirePicture } from './shapes';
import { geometryOf, wallMaterial, type WallLook } from '../meshes';
import type { RGB } from '../shapes';
import { bridges, postsOf, railingShapes, railOf } from '../finer/railing';
import type { Shapes } from '../finer/load';

/** Metres to the nearest edge of a cell up to which it shows full panels, and simple bands. */
const LIMITS = [40, 150] as const;

export interface BarrierStats {
  panels: number;
  pieces: number;
  cells: number;
  /** Everything in full, and everything in the simple form. */
  nearTriangles: number;
  farTriangles: number;
  nearMeshes: number;
  farMeshes: number;
}

interface Batch {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  shadow: boolean;
  matrices: THREE.Matrix4[];
  colours: RGB[];
}
interface Cell {
  box: Box;
  current: number;
  batches: Map<string, Batch>;
  bands: { position: number[]; normal: number[]; colour: number[] };
  levels: THREE.Mesh[][];
}

export class BarrierLayer {
  readonly group = new THREE.Group();
  readonly stats: BarrierStats = { panels: 0, pieces: 0, cells: 0, nearTriangles: 0, farTriangles: 0, nearMeshes: 0, farMeshes: 0 };
  private cells: Cell[] = [];
  /** Gates, lift gates, cycle barriers and where their copies are. */
  private things: { piece: BarrierPlan['pieces'][number]; cell: Cell; index: number }[] = [];
  /** Posts of the cast-iron railing by the panel they fall with. */
  private posts = new Map<Panel, BarrierLayer['laid']>();
  private laid: { panel: Panel; cell: Cell; near: { key: string; index: number }[]; far: [number, number] }[] = [];

  private constructor() {
    this.group.name = 'barriers';
  }

  static async create(plans: readonly BarrierPlan[], textures: string, anisotropy: number): Promise<BarrierLayer> {
    const layer = new BarrierLayer();
    const [mats, railing] = await Promise.all([(shared ??= materials(textures, anisotropy)), railingShapes()]);
    layer.build(plans, mats, railing);
    return layer;
  }

  private build(plans: readonly BarrierPlan[], mats: Materials, railing: Shapes | null): void {
    const cells = new Map<string, Cell>();
    const cellAt = (x: number, y: number, z: number): Cell => {
      const key = cellKey(x, z);
      let c = cells.get(key);
      if (!c) {
        c = { box: noBox(), current: -1, batches: new Map(), bands: { position: [], normal: [], colour: [] }, levels: [] };
        cells.set(key, c);
      }
      growBox(c.box, x, y, z);
      return c;
    };
    const put = (c: Cell, key: string, geometry: THREE.BufferGeometry, material: THREE.Material, shadow: boolean, m: THREE.Matrix4, colour: RGB): void => {
      let b = c.batches.get(key);
      if (!b) c.batches.set(key, (b = { geometry, material, shadow, matrices: [], colours: [] }));
      b.matrices.push(m);
      b.colours.push(colour);
    };
    const shapes = new Map<string, PanelShape>();
    for (const plan of plans) {
      if (railing) this.railings(plan.panels, railing, mats, cellAt, put);
      for (const p of plan.panels) {
        if (railing && railOf(p)) continue;
        let shape = shapes.get(p.sort);
        if (!shape) shapes.set(p.sort, (shape = panelShape(p.sort)));
        const [dx, dy, dz] = [p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]];
        const flat = Math.hypot(dx, dz) || 1;
        const long = SORTS[p.sort]!.length;
        // the panel leans with the ground, its posts stay upright
        const m = new THREE.Matrix4().set(dx / long, 0, -dz / flat, p.a[0], dy / long, p.h / shape.height, 0, p.a[1], dz / long, 0, dx / flat, p.a[2], 0, 0, 0, 1);
        const paint: RGB = (p.colour && PAINT[p.colour]) || OWN[p.sort] || PAINT.wood!;
        const c = cellAt((p.a[0] + p.b[0]) / 2, p.a[1], (p.a[2] + p.b[2]) / 2);
        const heavy = shape.texture !== undefined || p.sort === 'noise';
        const mine: BarrierLayer['laid'][number] = { panel: p, cell: c, near: [], far: [c.bands.position.length / 3, 0] };
        const index = (key: string): number => c.batches.get(key)?.matrices.length ?? 0;
        if (shape.solid) mine.near.push({ key: p.sort, index: index(p.sort) });
        if (shape.wire) mine.near.push({ key: `${p.sort} wire`, index: index(`${p.sort} wire`) });
        if (shape.solid) put(c, p.sort, shape.solid, shape.texture ? mats[shape.texture] : p.sort.startsWith('guard') || p.sort === 'tube' ? mats.metal : mats.plain, heavy, m, paint);
        if (shape.wire) put(c, `${p.sort} wire`, shape.wire.geometry, mats[shape.wire.picture], false, m, paint);
        for (const [y0, y1, own] of shape.far) band(c.bands, p.a, p.b, y0 * p.h, y1 * p.h, own ?? shape.farColour ?? paint, heavy || own ? SORTS[p.sort]!.half : 0);
        if (shape.farBars) bars(c.bands, p.a, p.b, shape.farBars, p.h, paint);
        mine.far[1] = c.bands.position.length / 3;
        this.laid.push(mine);
        this.stats.panels++;
      }
      for (const p of plan.pieces) {
        const { geometry, stretch } = pieceOf(p.t);
        const [sx, sy] = stretch === 'width' ? [p.w, p.h ?? 1] : [1, 1];
        const m = new THREE.Matrix4().set(p.u[0] * sx, 0, -p.u[1] * sx, p.x, 0, sy, 0, p.y, p.u[1] * sx, 0, p.u[0] * sx, p.z, 0, 0, 0, 1);
        const cell = cellAt(p.x, p.y, p.z);
        this.things.push({ piece: p, cell, index: cell.batches.get(p.t)?.matrices.length ?? 0 });
        put(cell, p.t, geometry, mats.plain, false, m, (p.c && PAINT[p.c]) || OWN[p.t] || PAINT.zinc!);
        this.stats.pieces++;
      }
    }
    const thinShadows = isOn('furnitureShadows');
    const tint = new THREE.Color();
    for (const c of cells.values()) {
      const shadows: THREE.Mesh[] = [];
      const near: THREE.Mesh[] = [...c.batches].map(([name, b]) => {
        const mesh = new THREE.InstancedMesh(b.geometry, b.material, b.matrices.length);
        mesh.name = `barriers ${name}`;
        b.matrices.forEach((m, i) => {
          mesh.setMatrixAt(i, m);
          mesh.setColorAt(i, tint.setRGB(...b.colours[i]!, THREE.LinearSRGBColorSpace));
        });
        mesh.computeBoundingSphere();
        mesh.userData.shadow = b.shadow ? 'both' : 'receive';
        if (name.endsWith(' shade')) {
          // drawn into the shadow map only
          mesh.userData.shadow = 'cast';
          mesh.count = 0;
          mesh.onBeforeShadow = () => void (mesh.count = b.matrices.length);
          mesh.onAfterShadow = () => void (mesh.count = 0);
          return mesh;
        }
        this.stats.nearTriangles += ((b.geometry.index ?? b.geometry.getAttribute('position')).count / 3) * b.matrices.length;
        this.stats.nearMeshes++;
        if (thinShadows && !b.shadow && !b.material.transparent) {
          const caster = new THREE.InstancedMesh(stout(b.geometry), CASTER, 0);
          caster.instanceMatrix = mesh.instanceMatrix; // what falls over takes its shadow with it
          caster.count = b.matrices.length;
          caster.name = `barriers shadow ${name}`;
          caster.boundingSphere = mesh.boundingSphere;
          caster.castShadow = true;
          caster.layers.set(LAYER_SHADOW_NEAR);
          shadows.push(caster);
        }
        return mesh;
      });
      const far: THREE.Mesh[] = [];
      if (c.bands.position.length) {
        const mesh = new THREE.Mesh(geometryOf({ position: [c.bands.position, 3], normal: [c.bands.normal, 3], color: [c.bands.colour, 3] }), mats.far);
        mesh.name = 'barriers far';
        mesh.userData.shadow = 'receive';
        this.stats.farTriangles += c.bands.position.length / 9;
        this.stats.farMeshes++;
        far.push(mesh);
      }
      near.push(...shadows);
      c.levels = [near, far];
      for (const mesh of [...near, ...far]) {
        mesh.visible = false;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
      }
      this.cells.push(c);
    }
    this.stats.cells = this.cells.length;
    // what was broken down before the tile went away still lies there
    for (const l of this.laid) if (l.panel.down) for (const q of [l, ...(this.posts.get(l.panel) ?? [])]) this.flat(q);
    for (const t of this.things) if (t.piece.down) this.tipped(t);
  }

  /** Panels that wear the cast-iron railing (switch `finerProps`): rails from joint to joint, posts upright at the joints. */
  private railings(planned: readonly Panel[], shapes: Shapes, mats: Materials, cellAt: (x: number, y: number, z: number) => Cell, put: (c: Cell, key: string, g: THREE.BufferGeometry, m: THREE.Material, shadow: boolean, at: THREE.Matrix4, colour: RGB) => void): void {
    const panels = planned.filter((p) => railOf(p));
    const mine = [...panels, ...bridges(panels)].map((p) => {
      const kind = railOf(p)!;
      const [dx, dy, dz] = [p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]];
      const flat = Math.hypot(dx, dz) || 1;
      const m = new THREE.Matrix4().set(dx / 2, 0, -dz / flat, p.a[0], dy / 2, 1, 0, p.a[1], dz / 2, 0, dx / flat, p.a[2], 0, 0, 0, 1);
      const cell = cellAt((p.a[0] + p.b[0]) / 2, p.a[1], (p.a[2] + p.b[2]) / 2);
      const key = `park ${kind}`;
      const l: BarrierLayer['laid'][number] = { panel: p, cell, near: [key, `${key} shade`].map((k) => ({ key: k, index: cell.batches.get(k)?.matrices.length ?? 0 })), far: [cell.bands.position.length / 3, 0] };
      put(cell, key, shapes.get(`${kind}.near`)!, mats.metal, false, m, paintAt(p.a[0], p.a[2]));
      put(cell, `${key} shade`, shadeOf(shapes.get(`${kind}.far`)!), mats.metal, true, m, SHADE);
      model(cell.bands, shapes.get(`${kind}.far`)!, m);
      l.far[1] = cell.bands.position.length / 3;
      this.laid.push(l);
      this.stats.panels++;
      return l;
    });
    // posts come after all rails: each falls with its panel, near and far (its far points lie in a list of their own)
    for (const { panel, at } of postsOf(panels)) {
      const { cell, panel: p } = mine[panel]!;
      const m = new THREE.Matrix4().makeRotationY(Math.atan2(p.a[2] - p.b[2], p.b[0] - p.a[0]) + (Math.floor(Math.abs(at[0] * 7 + at[2] * 3)) % 4) * (Math.PI / 2)).setPosition(...at);
      const post: BarrierLayer['laid'][number] = { panel: p, cell, near: ['park post', 'park post shade'].map((k) => ({ key: k, index: cell.batches.get(k)?.matrices.length ?? 0 })), far: [cell.bands.position.length / 3, 0] };
      put(cell, 'park post', shapes.get('post.near')!, mats.metal, false, m, paintAt(at[0] + 7, at[2]));
      put(cell, 'park post shade', shadeOf(shapes.get('post.far')!), mats.metal, true, m, SHADE);
      model(cell.bands, shapes.get('post.far')!, m);
      post.far[1] = cell.bands.position.length / 3;
      (this.posts.get(p) ?? this.posts.set(p, []).get(p)!).push(post);
    }
  }

  /** The panels between a and b lie down, to the side the vehicle went (dx, dz). */
  lay(ax: number, az: number, bx: number, bz: number, dx: number, dz: number): void {
    const [mx, mz, half] = [(ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2];
    const [ux, uz] = [(bx - ax) / (2 * half || 1), (bz - az) / (2 * half || 1)];
    for (const l of this.laid) {
      const { a, b, down } = l.panel;
      const [px, pz] = [(a[0] + b[0]) / 2 - mx, (a[2] + b[2]) / 2 - mz];
      if (down || Math.abs(px * ux + pz * uz) > half || Math.abs(px * uz - pz * ux) > 0.3) continue;
      l.panel.down = -(b[2] - a[2]) * dx + (b[0] - a[0]) * dz > 0 ? 1 : -1;
      this.flat(l);
      for (const post of this.posts.get(l.panel) ?? []) this.flat(post);
    }
    for (const t of this.things) {
      const { x, z, u, w, down, t: kind } = t.piece;
      const [px, pz] = [mx - x, mz - z];
      // the gap is the box of the thing itself; a longer one is a stretch of fence beside it
      if (down || kind === 'gate_palace' || half > (kind === 'hoop' ? w / 2 : 0.17) + 0.05 || Math.abs(px * u[0] + pz * u[1]) > w / 2 + 0.3 || Math.abs(px * u[1] - pz * u[0]) > 0.3) continue;
      // a gate always falls into the garden: the other way its open leaves would stand upright in the air
      t.piece.down = kind.startsWith('gate') || dz * u[0] - dx * u[1] < 0 ? -1 : 1;
      this.tipped(t);
    }
  }

  /** A gate, lift gate or cycle barrier lies down in one piece. */
  private tipped({ piece: p, cell, index }: BarrierLayer['things'][number]): void {
    const mesh = cell.levels[0]!.find((n) => n.name === `barriers ${p.t}`) as THREE.InstancedMesh | undefined;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(index, m);
    const turn = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(p.u[0], 0, p.u[1]).normalize(), 1.5 * p.down!);
    mesh.setMatrixAt(index, m.setPosition(0, 0, 0).premultiply(turn).setPosition(p.x, p.y + 0.06, p.z));
    mesh.instanceMatrix.needsUpdate = true;
  }

  private flat({ panel: p, cell, near, far }: BarrierLayer['laid'][number]): void {
    const foot = new THREE.Vector3(...p.a);
    const axis = new THREE.Vector3(...p.b).sub(foot).normalize();
    const turn = new THREE.Matrix4().makeTranslation(foot.x, foot.y + 0.06, foot.z).multiply(new THREE.Matrix4().makeRotationAxis(axis, 1.5 * p.down!)).multiply(new THREE.Matrix4().makeTranslation(-foot.x, -foot.y, -foot.z));
    const m = new THREE.Matrix4();
    for (const { key, index } of near) {
      const mesh = cell.levels[0]!.find((n) => n.name === `barriers ${key}`) as THREE.InstancedMesh | undefined;
      if (!mesh) continue;
      mesh.getMatrixAt(index, m);
      mesh.setMatrixAt(index, m.premultiply(turn));
      mesh.instanceMatrix.needsUpdate = true;
    }
    const at = cell.levels[1]?.[0]?.geometry.getAttribute('position');
    if (!at) return;
    for (let i = far[0]; i < far[1]; i++) at.setXYZ(i, foot.x, foot.y, foot.z);
    at.needsUpdate = true;
  }

  update(camera: THREE.Camera): void {
    const e = camera.matrixWorld.elements;
    for (const c of this.cells) showLevel(c, LIMITS, e[12]!, e[13]!, e[14]!);
  }
}

const pieces = new Map<string, ReturnType<typeof pieceShape>>();
function pieceOf(kind: string): ReturnType<typeof pieceShape> {
  let p = pieces.get(kind);
  if (!p) pieces.set(kind, (p = pieceShape(kind)));
  return p;
}

/** The cast-iron railing brings its own paint; some pieces are more faded than others. */
function paintAt(x: number, z: number): RGB {
  const h = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  const k = h - Math.floor(h);
  return [0.8 + 0.5 * k, 0.86 + 0.28 * k, 0.8 + 0.36 * k];
}

const SHADE: RGB = [1, 1, 1];
const shades = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
/** The simple shape, a finger thicker: rails of 4 cm are hardly wider than a point of the shadow map and would throw next to no shadow. */
function shadeOf(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let s = shades.get(g);
  if (!s) {
    shades.set(g, (s = g.clone()));
    const [at, n] = [s.getAttribute('position'), s.getAttribute('normal')];
    for (let i = 0; i < at.count; i++) at.setXYZ(i, at.getX(i) + 0.018 * n.getX(i), at.getY(i) + 0.018 * n.getY(i), at.getZ(i) + 0.018 * n.getZ(i));
  }
  return s;
}

/** A simple model, stood where `m` says, among the bands. */
function model(out: Cell['bands'], g: THREE.BufferGeometry, m: THREE.Matrix4): void {
  const [at, normal, colour] = [g.getAttribute('position'), g.getAttribute('normal'), g.getAttribute('color')];
  const [p, n, turn] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Matrix3().getNormalMatrix(m)];
  const index = g.index!;
  for (let k = 0; k < index.count; k++) {
    const i = index.getX(k);
    p.fromBufferAttribute(at, i).applyMatrix4(m);
    n.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
    out.position.push(p.x, p.y, p.z);
    out.normal.push(n.x, n.y, n.z);
    out.colour.push(colour.getX(i), colour.getY(i), colour.getZ(i));
  }
}

/** An upright strip from a to b, seen from both sides; with a thickness it gets a top as well. */
function band(out: Cell['bands'], a: readonly number[], b: readonly number[], y0: number, y1: number, colour: RGB, half: number): void {
  const flat = Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) || 1;
  const n: RGB = [-(b[2]! - a[2]!) / flat, 0, (b[0]! - a[0]!) / flat];
  const at = (p: readonly number[], y: number, side: number): RGB => [p[0]! + n[0] * side, p[1]! + y, p[2]! + n[2] * side];
  const quad = (q: [RGB, RGB, RGB, RGB], normal: RGB): void => {
    for (const k of [0, 1, 2, 0, 2, 3]) {
      out.position.push(...q[k]!);
      out.normal.push(...normal);
      out.colour.push(...colour);
    }
  };
  for (const s of half > 0 ? [half, -half] : [0]) {
    const q: [RGB, RGB, RGB, RGB] = [at(a, y0, s), at(b, y0, s), at(b, y1, s), at(a, y1, s)];
    quad(s < 0 ? [q[1], q[0], q[3], q[2]] : q, s < 0 ? [-n[0], 0, -n[2]] : n);
  }
  if (half > 0) quad([at(a, y1, half), at(b, y1, half), at(b, y1, -half), at(a, y1, -half)], [0, 1, 0]);
}

/** Upright strips spread over a panel, so that an open fence still stands there from afar. */
function bars(out: Cell['bands'], a: readonly number[], b: readonly number[], { n, wide, y0, y1 }: NonNullable<PanelShape['farBars']>, h: number, colour: RGB): void {
  const share = wide / 2 / (Math.hypot(b[0]! - a[0]!, b[2]! - a[2]!) || 1);
  const at = (t: number): RGB => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];
  for (let i = 0; i < n; i++) band(out, at((i + 0.5) / n - share), at((i + 0.5) / n + share), y0 * h, y1 * h, colour, 0);
}

/** Throws the shadow of thin things, in the nearest band only; farther out the bars are finer than the shadow map. */
const CASTER = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
/** Metres a bar is thickened on every side for its shadow: one of 2 cm slips between the points of the map, 3 cm apart. */
const STOUTER = 0.024;
const stouts = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function stout(g: THREE.BufferGeometry): THREE.BufferGeometry {
  let out = stouts.get(g);
  if (!out) {
    const [P, N] = [g.getAttribute('position'), g.getAttribute('normal')];
    const moved = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) moved.set([P.getX(i) + N.getX(i) * STOUTER, P.getY(i) + N.getY(i) * STOUTER, P.getZ(i) + N.getZ(i) * STOUTER], i * 3);
    out = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(moved, 3));
    out.setAttribute('normal', N); // or it would be a shader program of its own
    out.setIndex(g.index);
    stouts.set(g, out);
  }
  return out;
}

/** One set for all layers: with loading by distance every tile has a layer of its own. */
let shared: Promise<Materials> | null = null;

type Materials = Record<'plain' | 'metal' | 'far' | 'brick' | 'render' | 'concrete' | 'chain' | 'weld', THREE.Material>;

/**
 * Pictures lie on the panels in metres, whatever their stretch: along the panel by the place in the
 * world, so that courses of bricks and wires go on from panel to panel.
 */
function inMetres(mat: THREE.MeshStandardMaterial, size: readonly [number, number]): void {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: new THREE.Vector2(1 / size[0], 1 / size[1]) };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uTile;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        #if defined(USE_INSTANCING) && defined(USE_MAP)
        { vec4 at = instanceMatrix * vec4(position, 1.);
          vec2 way = normalize(instanceMatrix[0].xz);
          vMapUv = vec2(dot(at.xz, way), position.y * length(instanceMatrix[1].xyz) + position.z) * uTile;
          #ifdef USE_NORMALMAP
          vNormalMapUv = vMapUv;
          #endif
        }
        #endif`);
  };
}

async function materials(base: string, anisotropy: number): Promise<Materials> {
  const meta = (await (await fetch(`${base}/materials.json`)).json()) as Record<string, WallLook & { size: [number, number] }>;
  const wall = async (name: string): Promise<THREE.Material> => {
    const mat = await wallMaterial(base, name, meta[name]!, anisotropy);
    inMetres(mat, meta[name]!.size);
    return mat;
  };
  const wire = (kind: 'chain' | 'weld'): THREE.Material => {
    const p = wirePicture(kind);
    const map = new THREE.DataTexture(p.data, p.width, p.height, THREE.RGBAFormat);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = anisotropy;
    map.needsUpdate = true;
    // blended, not cut out: from afar the wires become a thin veil instead of flickering dots
    const mat = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, vertexColors: true });
    inMetres(mat, p.size);
    return mat;
  };
  const [brick, render, concrete] = await Promise.all([wall('brick'), wall('render'), wall('concrete')]);
  return {
    plain: new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true }),
    metal: new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.35, vertexColors: true }),
    far: new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true, side: THREE.DoubleSide }),
    brick: brick!,
    render: render!,
    concrete: concrete!,
    chain: wire('chain'),
    weld: wire('weld'),
  };
}
