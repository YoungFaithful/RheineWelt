// Doors, garage doors and the plain block, modelled in code in the format of the kit of the baked houses
// (tools/bake/facade_kit.py): a corner stands at offset + anchor * (W, H, D) of its instance, so a frame keeps its
// thickness whatever the size of the opening. The kit's own material draws them: no further shader program.
import * as THREE from 'three';

/** Kinds of surface: the first ones as in the kit, the last three are drawn by ./look.ts. */
const [OWN, WALL, PART, GLASS] = [0, 1, 2, 3];
export const STEEL = 7;
export const LAMP = 8;
export const WOOD = 9;
const SOLDIERS = 10;

type Rgb = readonly [number, number, number];
/** anchor, metres added to it */
type Bound = readonly [number, number];
const grey = (v: number): Rgb => [v, v, v];
const [ZINC, DARK, STONE]: Rgb[] = [[0.52, 0.54, 0.55], [0.1, 0.1, 0.11], [0.5, 0.49, 0.47]] as [Rgb, Rgb, Rgb];
const [L, R, B, T] = [-0.5, 0.5, 0, 1];
const z = (o: number): Bound => [0, o];

class Part {
  position: number[] = [];
  normal: number[] = [];
  anchor: number[] = [];
  own: number[] = [];
  kind: number[] = [];
  index: number[] = [];

  /** f front, l left, r right, t top, d underside, b back */
  box(x0: Bound, x1: Bound, y0: Bound, y1: Bound, z0: Bound, z1: Bound, faces = 'flrtd', kind = PART, col: Rgb = [1, 1, 1]): this {
    const sides: Record<string, [Bound[][], number[]]> = {
      f: [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1]],
      b: [[[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1]],
      l: [[[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0]],
      r: [[[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0]],
      t: [[[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0]],
      d: [[[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0]],
    };
    for (const f of faces) {
      const [corners, n] = sides[f]!;
      const first = this.kind.length;
      for (const c of corners) {
        this.position.push(...c.map((b) => b[1]));
        this.anchor.push(...c.map((b) => b[0]), 0);
        this.normal.push(...n);
        this.own.push(...col);
        this.kind.push(kind);
      }
      this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
    return this;
  }

  /** Sides of the opening in the colour of the wall, back to where the door hangs. */
  reveal(deep: number): this {
    this.box([L, -1], [L, 0], [B, 0], [T, 0], z(-deep), z(0), 'r', WALL, grey(0.82));
    this.box([R, 0], [R, 1], [B, 0], [T, 0], z(-deep), z(0), 'l', WALL, grey(0.82));
    this.box([L, 0], [R, 0], [T, 0], [T, 1], z(-deep), z(0), 'd', WALL, grey(0.6));
    return this.box([L, 0], [R, 0], [B, -0.12], [B, 0.018], z(-deep), z(0.03), 'ft', OWN, STONE); // threshold
  }

  /** Four bars round a field. */
  frame(x0: Bound, x1: Bound, y0: Bound, y1: Bound, w: number, back: number, front: number, kind = PART, col: Rgb = [1, 1, 1]): this {
    const [a, c, d, e]: Bound[] = [[x0[0], x0[1] + w], [x1[0], x1[1] - w], [y0[0], y0[1] + w], [y1[0], y1[1] - w]] as [Bound, Bound, Bound, Bound];
    this.box(x0, a!, y0, y1, z(back), z(front), 'flr', kind, col).box(c!, x1, y0, y1, z(back), z(front), 'flr', kind, col);
    return this.box(a!, c!, y0, d!, z(back), z(front), 'ft', kind, col).box(a!, c!, e!, y1, z(back), z(front), 'fd', kind, col);
  }

  /** A field of a door leaf: moulding round it, and in the middle a raised board or glass. */
  field(x0: Bound, x1: Bound, y0: Bound, y1: Bound, leaf: number, glass = false): this {
    this.frame(x0, x1, y0, y1, 0.022, leaf, leaf + 0.014, PART, grey(0.94));
    const inner = (b: Bound, o: number): Bound => [b[0], b[1] + o];
    if (glass) return this.box(inner(x0, 0.022), inner(x1, -0.022), inner(y0, 0.022), inner(y1, -0.022), z(leaf + 0.003), z(leaf + 0.003), 'f', GLASS);
    this.box(inner(x0, 0.022), inner(x1, -0.022), inner(y0, 0.022), inner(y1, -0.022), z(leaf + 0.001), z(leaf + 0.001), 'f', WOOD, grey(0.8));
    return this.box(inner(x0, 0.06), inner(x1, -0.06), inner(y0, 0.06), inner(y1, -0.06), z(leaf), z(leaf + 0.012), 'flrtd', WOOD);
  }

  /** Lever with its plate, and the lock below. */
  handle(x: Bound, y: number, leaf: number, to = 1): this {
    const at = (o: number): Bound => [x[0], x[1] + o];
    this.box(at(-0.02), at(0.02), [B, y - 0.12], [B, y + 0.06], z(leaf), z(leaf + 0.01), 'flrtd', OWN, ZINC);
    this.box(at(Math.min(0, to * 0.12)), at(Math.max(0, to * 0.12)), [B, y], [B, y + 0.02], z(leaf + 0.04), z(leaf + 0.06), 'flrtdb', OWN, ZINC);
    return this.box(at(-0.008), at(0.008), [B, y - 0.09], [B, y - 0.065], z(leaf + 0.0115), z(leaf + 0.0115), 'f', OWN, DARK);
  }

  slot(x0: Bound, x1: Bound, y: number, leaf: number): this {
    return this.box(x0, x1, [B, y], [B, y + 0.07], z(leaf), z(leaf + 0.012), 'flrtd', OWN, ZINC).box([x0[0], x0[1] + 0.02], [x1[0], x1[1] - 0.02], [B, y + 0.045], [B, y + 0.052], z(leaf + 0.0135), z(leaf + 0.0135), 'f', OWN, DARK);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const put = (name: string, list: number[], size: number): void => void g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    put('position', this.position, 3);
    put('normal', this.normal, 3);
    put('_anchor', this.anchor, 4);
    put('aOwn', this.own, 3);
    put('_kind', this.kind, 1);
    return g.setIndex(this.index);
  }
}

/** Depth of a house door behind the wall's face, and of its leaf. */
const DEEP = 0.17;
const LEAF = -0.135;
const house = (deep = DEEP): Part => new Part().reveal(deep);
/** Frame, and a leaf from side to side. */
const leaf = (p: Part, x0: Bound = [L, 0], x1: Bound = [R, 0], y1: Bound = [T, 0]): Part =>
  p.frame(x0, x1, [B, 0.018], y1, 0.065, -DEEP, -0.1, PART, grey(0.92)).box([x0[0], x0[1] + 0.07], [x1[0], x1[1] - 0.07], [B, 0.025], [y1[0], y1[1] - 0.07], z(LEAF), z(LEAF), 'f', WOOD);

function garage(deep = 0.12): Part {
  return new Part().reveal(deep).box([L, -0.12], [R, 0.12], [T, 0.0], [T, 0.17], z(0), z(0.018), 'flrtd', WALL, grey(0.86)); // lintel
}
/** Up-and-over door of pressed steel with upright ribs. */
function ribbed(vents: boolean): Part {
  const p = garage().frame([L, 0], [R, 0], [B, 0.018], [T, 0], 0.045, -0.12, -0.075, STEEL, grey(0.86));
  p.box([L, 0.045], [R, -0.045], [B, 0.025], [T, -0.045], z(-0.112), z(-0.112), 'f', STEEL, grey(0.8));
  const n = 17;
  const along = (i: number): Bound => [i / n - 0.5, 0.05 - (0.1 * i) / n];
  for (let i = 0; i < n; i++) p.box(along(i + 0.2), along(i + 0.8), [B, 0.11], [T, -0.12], z(-0.112), z(-0.096), 'flrtd', STEEL);
  p.box([L, 0.05], [R, -0.05], [B, 0.025], [B, 0.1], z(-0.112), z(-0.094), 'ft', STEEL).box([L, 0.05], [R, -0.05], [T, -0.11], [T, -0.05], z(-0.112), z(-0.094), 'fd', STEEL);
  if (vents) for (const side of [-1, 1]) for (let i = 0; i < 6; i++) p.box([side * 0.25, i * 0.07 - 0.2], [side * 0.25, i * 0.07 - 0.15], [B, 0.045], [B, 0.075], z(-0.093), z(-0.093), 'f', OWN, grey(0.05));
  p.box([0, -0.05], [0, 0.05], [B, 0.9], [B, 1.08], z(-0.096), z(-0.088), 'flrtd', OWN, ZINC);
  return p.box([0, -0.012], [0, 0.012], [B, 0.92], [B, 1.02], z(-0.088), z(-0.045), 'flrtd', OWN, DARK);
}
/** Sectional door: boards hinged one above the other, deep joints between them. */
function sectional(n: number): Part {
  const p = garage().frame([L, 0], [R, 0], [B, 0.018], [T, 0], 0.04, -0.12, -0.085, STEEL, grey(0.9));
  p.box([L, 0.04], [R, -0.04], [B, 0.02], [T, -0.04], z(-0.118), z(-0.118), 'f', STEEL, grey(0.3));
  for (let i = 0; i < n; i++) {
    p.box([L, 0.045], [R, -0.045], [i / n, i ? 0.007 : 0.025], [(i + 1) / n, i === n - 1 ? -0.045 : -0.007], z(-0.118), z(-0.098), 'ftd', STEEL);
    p.box([L, 0.045], [R, -0.045], [(i + 0.5) / n, -0.006], [(i + 0.5) / n, 0.006], z(-0.0975), z(-0.0975), 'f', STEEL, grey(0.62)); // pressed line
  }
  return p.box([0, -0.09], [0, 0.09], [B, 0.24], [B, 0.27], z(-0.098), z(-0.07), 'flrtd', OWN, DARK);
}
/** Two wooden leaves of upright boards with iron straps. */
function wooden(): Part {
  const p = garage(0.13).frame([L, 0], [R, 0], [B, 0.018], [T, 0], 0.07, -0.13, -0.06, WOOD, grey(0.8));
  p.box([L, 0.07], [R, -0.07], [B, 0.025], [T, -0.07], z(-0.125), z(-0.125), 'f', OWN, grey(0.05));
  const n = 7;
  for (const [a, o0, o1] of [[L, 0.075, -0.006], [0, 0.006, -0.075]] as const) {
    for (let i = 0; i < n; i++) {
      const at = (k: number): Bound => [a + (0.5 * k) / n, o0 + ((o1 - o0) * k) / n];
      const [x0, x1] = [at(i), at(i + 1)];
      p.box([x0[0], x0[1] + 0.004], [x1[0], x1[1] - 0.004], [B, 0.03], [T, -0.075], z(-0.125), z(-0.1), 'flr', WOOD, grey(0.9 + 0.1 * Math.sin(i * 2.7 + a)));
    }
    for (const y of [0.18, 0.8]) p.box(a === L ? [L, 0.06] : [0.2, 0], a === L ? [-0.2, 0] : [R, -0.06], [y, -0.025], [y, 0.025], z(-0.1), z(-0.09), 'flrtd', OWN, DARK);
  }
  p.box([0, -0.03], [0, 0.03], [B, 0.03], [T, -0.075], z(-0.1), z(-0.085), 'flr', WOOD, grey(0.85));
  return p.handle([0, 0.1], 1.05, -0.1);
}
/** An up-and-over door left open: its leaf lies under the ceiling and looks out of the opening. */
function open(): Part {
  const p = garage().frame([L, 0], [R, 0], [B, 0.018], [T, 0], 0.045, -0.12, -0.075, STEEL, grey(0.86));
  p.box([L, 0.05], [R, -0.05], [B, 0], [T, 0], z(-3.4), z(-3.4), 'f', OWN, grey(0.05)).box([L, 0.05], [R, -0.05], [B, -0.01], [B, 0.01], z(-3.4), z(-0.12), 't', OWN, grey(0.12));
  p.box([L, -1], [L, 0.05], [B, 0], [T, 0], z(-3.4), z(-0.12), 'r', OWN, grey(0.08)).box([R, -0.05], [R, 1], [B, 0], [T, 0], z(-3.4), z(-0.12), 'l', OWN, grey(0.08));
  p.box([L, 0.3], [L, 0.75], [B, 0], [B, 1.7], z(-3.3), z(-2.9), 'fr', OWN, [0.16, 0.11, 0.07]).box([R, -0.8], [R, -0.2], [B, 0], [B, 0.8], z(-3.2), z(-2.6), 'flt', OWN, [0.12, 0.13, 0.15]);
  return p.box([L, 0.06], [R, -0.06], [T, -0.14], [T, -0.08], z(-1.5), z(0.62), 'flrtd', STEEL);
}

export const GARAGES = ['depth_ribbed', 'depth_vents', 'depth_boards4', 'depth_boards5', 'depth_wooden', 'depth_open'] as const;

export function depthKit(): Map<string, THREE.BufferGeometry> {
  const kit = new Map<string, Part>();
  // a plain block in its own colour: origin in the middle of its lower back edge
  kit.set('depth_block', new Part().box([L, 0], [R, 0], [B, 0], [T, 0], [0, 0], [1, 0]));
  kit.set('depth_soldiers', new Part().box([L, 0], [R, 0], [B, 0], [T, 0], [0, 0], [1, 0], 'flrtd', SOLDIERS)); // bricks on edge over an opening

  // ---- house doors: origin at the threshold
  const four = leaf(house()); // four raised panels
  for (const [x0, x1] of [[L, 0], [0, R]] as const) {
    const [a, c]: [Bound, Bound] = x0 === L ? [[L, 0.16], [0, -0.035]] : [[0, 0.035], [R, -0.16]];
    four.field(a, c, [0.09, 0], [0.42, 0], LEAF).field(a, x1 === 0 ? c : c, [0.52, 0], [0.92, 0], LEAF);
  }
  kit.set('depth_panels', four.handle([R, -0.115], 1.03, LEAF, -1).slot([0, -0.14], [0, 0.14], 0.97, LEAF));

  const glazed = leaf(house()).field([L, 0.16], [R, -0.16], [0.08, 0], [0.4, 0], LEAF).field([L, 0.16], [R, -0.16], [0.5, 0], [0.93, 0], LEAF, true); // glass above
  glazed.box([0, -0.012], [0, 0.012], [0.5, 0.02], [0.93, -0.02], z(LEAF), z(LEAF + 0.016), 'flr').box([L, 0.18], [R, -0.18], [0.715, -0.012], [0.715, 0.012], z(LEAF), z(LEAF + 0.016), 'ftd');
  kit.set('depth_glazed', glazed.handle([R, -0.115], 1.03, LEAF, -1).slot([0, -0.14], [0, 0.14], 0.92, LEAF));

  const strip = leaf(house()); // a door of the sixties: grooves, a tall strip of glass, a long bar
  for (let i = 1; i < 8; i++) strip.box([L, 0.1], [0.08, 0], [i / 8, -0.005], [i / 8, 0.005], z(LEAF + 0.001), z(LEAF + 0.001), 'f', OWN, grey(0.07));
  strip.field([0.1, 0], [0.1, 0.24], [0.1, 0], [0.92, 0], LEAF, true);
  kit.set('depth_strip', strip.box([L, 0.13], [L, 0.16], [B, 0.75], [B, 1.45], z(LEAF + 0.03), z(LEAF + 0.055), 'flrtdb', OWN, ZINC).slot([L, 0.22], [L, 0.5], 0.86, LEAF));

  const side = leaf(house(), [L, 0], [0.2, 0]); // leaf and a light beside it
  side.field([L, 0.15], [0.2, -0.15], [0.08, 0], [0.44, 0], LEAF).field([L, 0.15], [0.2, -0.15], [0.54, 0], [0.93, 0], LEAF, true);
  side.frame([0.2, 0], [R, 0], [B, 0.018], [T, 0], 0.05, -DEEP, -0.1, PART, grey(0.92)).box([0.2, 0.05], [R, -0.05], [B, 0.07], [T, -0.05], z(-0.15), z(-0.15), 'f', GLASS);
  kit.set('depth_sidelight', side.handle([0.2, -0.11], 1.03, LEAF, -1).slot([-0.15, -0.14], [-0.15, 0.14], 1.0, LEAF));

  const old = house(0.24); // two leaves with a light above, around 1900
  old.frame([L, 0], [R, 0], [B, 0.018], [T, 0], 0.07, -0.24, -0.15, PART, grey(0.9)).box([L, 0.07], [R, -0.07], [0.77, -0.04], [0.77, 0.045], z(-0.24), z(-0.13), 'ftd', PART);
  old.box([L, 0.07], [R, -0.07], [0.77, 0.045], [T, -0.07], z(-0.215), z(-0.215), 'f', GLASS);
  for (const x of [-0.17, 0.17]) old.box([x, -0.013], [x, 0.013], [0.77, 0.045], [T, -0.07], z(-0.215), z(-0.19), 'flr');
  old.box([L, 0.07], [R, -0.07], [B, 0.025], [0.77, -0.04], z(-0.2), z(-0.2), 'f', WOOD, grey(0.95)).box([0, -0.035], [0, 0.035], [B, 0.025], [0.77, -0.04], z(-0.2), z(-0.165), 'flr', PART, grey(0.95));
  for (const [a, c] of [[[L, 0.13], [0, -0.07]], [[0, 0.07], [R, -0.13]]] as [Bound, Bound][]) old.field(a, c, [0.05, 0], [0.24, 0], -0.2).field(a, c, [0.28, 0], [0.42, 0], -0.2).field(a, c, [0.45, 0], [0.73, 0], -0.2, true);
  kit.set('depth_old', old.handle([0, 0.075], 1.02, -0.2).slot([L, 0.2], [0, -0.14], 0.99, -0.186));

  const block = house(0.2); // entrance of an apartment block: aluminium and glass, light above, letter boxes in the side
  block.frame([L, 0], [R, 0], [B, 0.018], [T, 0], 0.06, -0.2, -0.13, PART, grey(0.95)).box([L, 0.06], [R, -0.06], [T, -0.42], [T, -0.36], z(-0.2), z(-0.13), 'ftd').box([L, 0.06], [R, -0.06], [T, -0.36], [T, -0.06], z(-0.185), z(-0.185), 'f', GLASS);
  block.box([0.12, -0.035], [0.12, 0.035], [B, 0.02], [T, -0.42], z(-0.2), z(-0.13), 'flr');
  block.frame([L, 0.065], [0.12, -0.04], [B, 0.025], [T, -0.425], 0.075, -0.19, -0.15).box([L, 0.14], [0.12, -0.115], [B, 0.36], [T, -0.5], z(-0.175), z(-0.175), 'f', GLASS).box([L, 0.14], [0.12, -0.115], [B, 0.1], [B, 0.36], z(-0.19), z(-0.158), 'ft', PART, grey(0.85));
  block.box([0.12, -0.1], [0.12, -0.07], [B, 0.7], [B, 1.55], z(-0.12), z(-0.09), 'flrtdb', OWN, ZINC);
  block.box([0.12, 0.035], [R, -0.06], [B, 0.02], [B, 0.5], z(-0.19), z(-0.17), 'ft', PART, grey(0.85)).box([0.12, 0.035], [R, -0.06], [B, 1.45], [T, -0.42], z(-0.175), z(-0.175), 'f', GLASS);
  block.box([0.12, 0.05], [R, -0.07], [B, 0.52], [B, 1.42], z(-0.19), z(-0.11), 'flrtd', OWN, [0.6, 0.61, 0.62]);
  for (let i = 0; i < 4; i++) for (const [a, c] of [[[0.12, 0.065], [0.31, -0.012]], [[0.31, 0.004], [R, -0.085]]] as [Bound, Bound][]) {
    block.box(a, c, [B, 0.54 + i * 0.22], [B, 0.735 + i * 0.22], z(-0.11), z(-0.1), 'flrtd', OWN, [0.68, 0.69, 0.7]).box([a[0], a[1] + 0.03], [c[0], c[1] - 0.03], [B, 0.69 + i * 0.22], [B, 0.705 + i * 0.22], z(-0.099), z(-0.099), 'f', OWN, DARK);
  }
  kit.set('depth_entrance', block);

  // ---- beside the door: bell plate with a letter flap, and a lamp above it; W = how many rows of bells, in metres
  const bell = new Part().box([0, -0.07], [0, 0.07], [B, 0], [T, 0], z(0), z(0.014), 'flrtd', OWN, ZINC);
  for (let i = 0; i < 4; i++) bell.box([0, -0.045], [0, 0.015], [(i + 0.6) / 4.4, -0.012], [(i + 0.6) / 4.4, 0.012], z(0.0145), z(0.0145), 'f', OWN, grey(0.75)).box([0, 0.03], [0, 0.05], [(i + 0.6) / 4.4, -0.01], [(i + 0.6) / 4.4, 0.01], z(0.014), z(0.02), 'flrtd', OWN, DARK);
  kit.set('depth_bells', bell);
  kit.set('depth_lamp', new Part().box([0, -0.05], [0, 0.05], [B, -0.03], [B, 0.17], z(0), z(0.03), 'flrtd', OWN, DARK).box([0, -0.065], [0, 0.065], [B, 0], [B, 0.14], z(0.03), z(0.15), 'flrd', LAMP).box([0, -0.08], [0, 0.08], [B, 0.14], [B, 0.165], z(0), z(0.17), 'flrtd', OWN, DARK));

  // ---- garage doors
  kit.set('depth_ribbed', ribbed(false)).set('depth_vents', ribbed(true)).set('depth_boards4', sectional(4)).set('depth_boards5', sectional(5)).set('depth_wooden', wooden()).set('depth_open', open());
  return new Map([...kit].map(([name, p]) => [name, p.geometry()]));
}
