// The poster case at the end of a bus shelter: a frame that stands out from the case, and a pane in it before the paper. Both
// become part of the shelter's own meshes, so they cost no draw call and use the materials the shelter has already.
import * as THREE from 'three';

/** The case in the model (metres, x = along the shelter): its two faces, and the opening in its frame. */
export const CASE = { out: 2.0, in: 1.84, z: 0.68, y0: 0.32, y1: 2.28, open: { z: 0.6, y0: 0.44, y1: 2.16 }, deep: 0.05, pane: 0.034 } as const;
/** Metres the paper lies before a face of the case. */
export const PAPER_GAP = 0.008;

/** Boxes and panes as plain numbers: position, normal, two triangles for each side. */
class Shape {
  p: number[] = [];
  n: number[] = [];
  i: number[] = [];
  quad(c: readonly (readonly number[])[], n: readonly number[]): void {
    const at = this.p.length / 3;
    for (const v of c) {
      this.p.push(...v);
      this.n.push(...n);
    }
    this.i.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  box(a: readonly [number, number, number], b: readonly [number, number, number]): void {
    for (let k = 0; k < 3; k++) {
      const [u, v] = [(k + 1) % 3, (k + 2) % 3];
      for (const s of [0, 1]) {
        const n = [0, 0, 0];
        n[k] = s ? 1 : -1;
        const corner = (cu: number, cv: number): number[] => {
          const q = [0, 0, 0];
          q[k] = s ? b[k]! : a[k]!;
          q[u] = cu ? b[u]! : a[u]!;
          q[v] = cv ? b[v]! : a[v]!;
          return q;
        };
        const ring = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
        this.quad(s ? ring : ring.reverse(), n);
      }
    }
  }
}

export function caseShapes(): { frame: Shape; panes: Shape } {
  const [frame, panes] = [new Shape(), new Shape()];
  const { z, y0, y1, open: o, deep, pane } = CASE;
  for (const [face, s] of [[CASE.out, 1], [CASE.in, -1]] as const) {
    const [x0, x1] = s > 0 ? [face, face + deep] : [face - deep, face];
    frame.box([x0, y0, -z], [x1, o.y0, z]);
    frame.box([x0, o.y1, -z], [x1, y1, z]);
    frame.box([x0, o.y0, -z], [x1, o.y1, -o.z]);
    frame.box([x0, o.y0, o.z], [x1, o.y1, z]);
    const x = face + s * pane;
    const ring = [[x, o.y0, o.z], [x, o.y0, -o.z], [x, o.y1, -o.z], [x, o.y1, o.z]];
    panes.quad(s > 0 ? ring : ring.reverse(), [s, 0, 0]);
  }
  return { frame, panes };
}

/** `g` with a shape added; what the shape is made of is taken from the point of `g` nearest to `like`. */
function joined(g: THREE.BufferGeometry, shape: Shape, like: readonly [number, number, number]): THREE.BufferGeometry {
  const at = g.getAttribute('position');
  let [best, near] = [0, Infinity];
  for (let i = 0; i < at.count; i++) {
    const d = Math.hypot(at.getX(i) - like[0], at.getY(i) - like[1], at.getZ(i) - like[2]);
    if (d < near) [best, near] = [i, d];
  }
  const more = shape.p.length / 3;
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) {
    const n = a.itemSize;
    const list = new Float32Array((a.count + more) * n);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) list[i * n + k] = a.getComponent(i, k);
    for (let i = 0; i < more; i++) {
      const o = (a.count + i) * n;
      for (let k = 0; k < n; k++) {
        list[o + k] = name === 'position' ? shape.p[i * 3 + k]! : name === 'normal' ? shape.n[i * 3 + k]! : a.getComponent(best, k);
      }
      // a little of the plain metal in the picture, along the bar
      if (name === 'uv') list.set([a.getX(best) + 0.02 * (shape.p[i * 3 + 2]! + shape.p[i * 3]!), a.getY(best) + 0.02 * shape.p[i * 3 + 1]!], o);
    }
    out.setAttribute(name, new THREE.BufferAttribute(list, n));
  }
  const old = g.index ? Array.from(g.index.array) : Array.from({ length: at.count }, (_, i) => i);
  out.setIndex([...old, ...shape.i.map((i) => i + at.count)]);
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/** The tint of the pane, on the colour the glass has: dark, else it lies like milk over the paper. */
const TINT = 0.22;

/** Puts frame and pane into the meshes of the kit, on every level of the shelter. `glass` = the material all glass of the kit has. */
export function buildCase(meshes: Map<string, THREE.BufferGeometry>, look: THREE.Material): void {
  // from now on the points carry the colour of the glass: white is what it was
  look.vertexColors = true;
  for (const [name, g] of meshes) if (name.endsWith('.glass')) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
  const { frame, panes } = caseShapes();
  for (const level of ['near', 'far']) {
    const [body, glass] = [meshes.get(`shelter.${level}.opaque`), meshes.get(`shelter.${level}.glass`)];
    if (body) meshes.set(`shelter.${level}.opaque`, joined(body, frame, [2, 0.32, 0.68]));
    if (!glass) continue;
    const both = joined(glass, panes, [1.88, 1, 0.66]);
    const colour = both.getAttribute('color');
    for (let i = glass.getAttribute('position').count; i < colour.count; i++) colour.setXYZ(i, TINT, TINT, TINT);
    meshes.set(`shelter.${level}.glass`, both);
  }
}
