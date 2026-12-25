// Where a vehicle's lamps are, read from its own shape: files name their lamp materials (`night`), models made in
// code have panes of `CarLens`, white in front and red behind. So a glow always sits on the lamp, whatever the body.
import * as THREE from 'three';
import { CarLens } from '../../vehicles/paint';

export interface LampSpots {
  /** In the vehicle's frame (x to the right, −z ahead), one or two each, just outside the glass. */
  front: THREE.Vector3[];
  rear: THREE.Vector3[];
  /** The mesh each spot belongs to and the place in its frame: a body leans, the second half of a bus swings. */
  on: Map<THREE.Vector3, { mesh: THREE.Mesh; at: THREE.Vector3 }>;
}

interface Pane {
  t: THREE.Triangle;
  mesh: THREE.Mesh;
}

export function lampSide(m: THREE.Material): 'front' | 'rear' | null {
  const name = m.userData.night as string | undefined;
  if (name) return name === 'head' ? 'front' : name === 'tail' || name === 'brake' ? 'rear' : null;
  if (!(m instanceof CarLens)) return null;
  const { r, g } = m.emissive;
  return r < 0.5 ? null : g > 0.6 * r ? 'front' : g < 0.15 * r ? 'rear' : null; // amber is neither
}

/** Null when the model shows no lamps (a placeholder, a bicycle without light). `frame`: from the scene into the vehicle's frame. */
export function lampSpots(root: THREE.Object3D, frame = new THREE.Matrix4()): LampSpots | null {
  const found = { front: [] as Pane[], rear: [] as Pane[] };
  const m = new THREE.Matrix4();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const side = lampSide(mesh.material);
    const at = side && mesh.geometry.getAttribute('position');
    if (!side || !at) return;
    m.multiplyMatrices(frame, mesh.matrixWorld);
    const index = mesh.geometry.index;
    const corner = (i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(at, index ? index.getX(i) : i).applyMatrix4(m);
    for (let i = 0; i + 2 < (index ?? at).count; i += 3) {
      const t = new THREE.Triangle(corner(i), corner(i + 1), corner(i + 2));
      const z = t.a.z + t.b.z + t.c.z;
      if (side === 'front' ? z < 0 : z > 0) found[side].push({ t, mesh });
    }
  });
  const on: LampSpots['on'] = new Map();
  const spots = (list: Pane[], ahead: number): THREE.Vector3[] => {
    const out: THREE.Vector3[] = [];
    const all = list.map(({ t, mesh }) => ({ t, mesh, at: t.getMidpoint(new THREE.Vector3()), area: t.getArea() }));
    // a third brake lamp sits high in the middle: only what is about as far out as the outermost counts
    const wide = all.reduce((w, { at }) => Math.max(w, Math.abs(at.x)), 0);
    const halves = wide < 0.2 ? [all] : [all.filter(({ at }) => at.x < -wide * 0.55), all.filter(({ at }) => at.x > wide * 0.55)];
    for (const half of halves) {
      const area = half.reduce((s, h) => s + h.area, 0);
      if (!area) continue;
      const c = half.reduce((s, h) => s.addScaledVector(h.at, h.area / area), new THREE.Vector3());
      // the glass often runs round the corner: its outermost point lies far off its middle, so ask the glass at that place
      const [low, high] = [c.clone().setZ(-50), c.clone().setZ(50)];
      const ray = new THREE.Ray(low, new THREE.Vector3(0, 0, 1));
      let z = -Infinity;
      for (const { t } of half) {
        const hit = ray.intersectTriangle(t.a, t.b, t.c, false, high);
        if (hit) z = Math.max(z, hit.z * ahead);
      }
      if (z === -Infinity) c.copy(half.reduce((n, h) => (h.at.distanceToSquared(c) < n.at.distanceToSquared(c) ? h : n)).at); // a ring, or two lamps apart
      else c.z = z * ahead;
      c.z += 0.03 * ahead;
      const { mesh } = half.reduce((n, h) => (h.at.distanceToSquared(c) < n.at.distanceToSquared(c) ? h : n));
      on.set(c, { mesh, at: c.clone().applyMatrix4(m.multiplyMatrices(frame, mesh.matrixWorld).invert()) });
      out.push(c);
    }
    return out;
  };
  const got = { front: spots(found.front, -1), rear: spots(found.rear, 1), on };
  return got.front.length || got.rear.length ? got : null;
}
