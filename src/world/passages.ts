// Passages through houses: pixels of a wall inside one of these boxes are not drawn.
// The boxes of the whole world lie in one small picture, sorted by squares of 40 m: a pixel reads
// its square and then tests only the boxes that touch it. So neither the shader nor its cost grows
// with the world, nothing changes while tiles come and go, and no number of boxes is too many.
// Houses that no box touches keep their plain material.
import * as THREE from 'three';
import { remember, remembered } from './photo-roofs';

/** An upright box to cut out of houses: centre [x, z], unit vector along, half lengths [along, across], y [from, to]. */
export interface Carve {
  structure: string;
  centre: readonly [number, number];
  along: readonly [number, number];
  half: readonly [number, number];
  y: readonly [number, number];
}

/** Side of a square, metres. */
export const SQUARE = 40;
/** Width of the picture. */
const WIDTH = 1024;
/** Metres added around a box: walls stand a little outside the size noted for their block. */
const ROOM = 3;

/** First the squares, row by row: [number of the first box, how many]. Then the boxes, two points each: [centre, along], [half, y]. */
export interface PassageTable {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  data: Float32Array;
}

/** Half the size of a box along x and z. */
function reach(b: Carve): [number, number] {
  const [ux, uz] = [Math.abs(b.along[0]), Math.abs(b.along[1])];
  return [ux * b.half[0] + uz * b.half[1], uz * b.half[0] + ux * b.half[1]];
}

export function passageTable(boxes: readonly Carve[]): PassageTable {
  const spans = boxes.map((b) => {
    const [hx, hz] = reach(b).map((h) => h + 0.05) as [number, number]; // rounding in the shader
    return [b.centre[0] - hx, b.centre[0] + hx, b.centre[1] - hz, b.centre[1] + hz].map((v) => Math.floor(v / SQUARE)) as [number, number, number, number];
  });
  const least = (k: 0 | 2): number => spans.reduce((m, s) => Math.min(m, s[k]), Infinity);
  const most = (k: 1 | 3): number => spans.reduce((m, s) => Math.max(m, s[k]), -Infinity);
  const [i0, j0] = [least(0), least(2)];
  const [nx, nz] = [most(1) - i0 + 1, most(3) - j0 + 1];
  const squares: number[][] = Array.from({ length: nx * nz }, () => []);
  spans.forEach(([a, b, c, d], n) => {
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) squares[(j - j0) * nx + i - i0]!.push(n);
  });
  const entries = squares.reduce((n, s) => n + s.length, 0);
  const points = nx * nz + entries * 2;
  const data = new Float32Array(WIDTH * Math.ceil(points / WIDTH) * 4);
  let at = nx * nz;
  squares.forEach((list, k) => {
    data[k * 4] = at;
    data[k * 4 + 1] = list.length;
    for (const n of list) {
      const b = boxes[n]!;
      data.set([...b.centre, ...b.along, ...b.half, ...b.y], at * 4);
      at += 2;
    }
  });
  return { x0: i0 * SQUARE, z0: j0 * SQUARE, nx, nz, data };
}

export class Passages {
  /** Draws every look once with and once without passages, so that no shader is made while driving. */
  readonly samples = new THREE.Group();
  private uniforms: { cutTable: { value: THREE.DataTexture }; cutGrid: { value: THREE.Vector4 } } | null = null;
  private cut = new Map<THREE.Material, THREE.Material>();
  private shown = new Set<string>();

  constructor(private boxes: readonly Carve[]) {
    this.samples.name = 'passage samples';
    if (!boxes.length) return;
    const t = passageTable(boxes);
    const picture = new THREE.DataTexture(t.data, WIDTH, t.data.length / 4 / WIDTH, THREE.RGBAFormat, THREE.FloatType);
    picture.needsUpdate = true;
    this.uniforms = { cutTable: { value: picture }, cutGrid: { value: new THREE.Vector4(t.x0, t.z0, t.nx, t.nz) } };
  }

  /** How many boxes reach into this space. */
  count(space: THREE.Box3): number {
    let n = 0;
    for (const b of this.boxes) {
      const [hx, hz] = reach(b);
      const [x, z] = b.centre;
      if (x + hx + ROOM > space.min.x && x - hx - ROOM < space.max.x && z + hz + ROOM > space.min.z && z - hz - ROOM < space.max.z && b.y[1] + ROOM > space.min.y && b.y[0] - ROOM < space.max.y) n++;
    }
    return n;
  }

  /** Makes the second look, with passages. Call it before the material is first drawn. */
  add(plain: THREE.Material): void {
    if (this.uniforms) this.cut.set(plain, this.carved(plain));
  }

  /** Gives a house mesh the look with passages if a box reaches into its space (world metres). */
  fit(mesh: THREE.Mesh, space: THREE.Box3): void {
    const plain = mesh.material as THREE.Material;
    const cut = this.cut.get(plain);
    if (!cut) return;
    this.sample(mesh.geometry, plain, cut);
    if (this.count(space)) mesh.material = cut;
  }

  private carved(plain: THREE.Material): THREE.Material {
    const m = plain.clone();
    const before = plain.onBeforeCompile; // a copy does not take it along
    const key = plain.customProgramCacheKey();
    const { uniforms } = this;
    m.onBeforeCompile = function (this: THREE.Material, s, r) {
      before.call(this, s, r); // not `m`: the copy for a tile looks up its own photo (photo-roofs.ts)
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace('void main() {', 'varying vec3 vCut;\nvoid main() {')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCut = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', `varying vec3 vCut; uniform highp sampler2D cutTable; uniform vec4 cutGrid;
        vec4 cutPoint( int n ) { return texelFetch( cutTable, ivec2( n % ${WIDTH}, n / ${WIDTH} ), 0 ); }
        void main() { { vec2 sq = floor( ( vCut.xz - cutGrid.xy ) / ${SQUARE}.0 );
          if ( sq.x >= 0.0 && sq.y >= 0.0 && sq.x < cutGrid.z && sq.y < cutGrid.w ) {
            vec4 here = cutPoint( int( sq.y ) * int( cutGrid.z ) + int( sq.x ) );
            for ( int i = 0; i < int( here.y ); i++ ) {
              vec4 a = cutPoint( int( here.x ) + i * 2 ), b = cutPoint( int( here.x ) + i * 2 + 1 );
              vec2 d = vCut.xz - a.xy; vec2 q = abs( vec2( dot( d, a.zw ), dot( d, vec2( -a.w, a.z ) ) ) );
              if ( q.x < b.x && q.y < b.y && vCut.y > b.z && vCut.y < b.w ) discard; } } }`);
    };
    m.customProgramCacheKey = () => `${key}passages`;
    if (remembered(plain)) remember(m);
    return m;
  }

  /** One triangle without size per look, taken away once it has been drawn. */
  private sample(like: THREE.BufferGeometry, ...looks: THREE.Material[]): void {
    const id = `${looks[0]!.uuid} ${like.getAttribute('color')?.itemSize}`; // the shader differs by it
    if (this.shown.has(id)) return;
    this.shown.add(id);
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(like.attributes)) {
      const Numbers = a.array.constructor as new (n: number) => THREE.TypedArray;
      g.setAttribute(name, new THREE.BufferAttribute(new Numbers(3 * a.itemSize), a.itemSize, a.normalized));
    }
    let left = looks.length;
    for (const look of looks) {
      const mesh = new THREE.Mesh(g, look);
      mesh.frustumCulled = false;
      mesh.userData.shadow = 'receive';
      mesh.onAfterRender = () => {
        mesh.onAfterRender = () => {};
        queueMicrotask(() => {
          mesh.removeFromParent();
          if (!--left) g.dispose();
        });
      };
      this.samples.add(mesh);
    }
  }
}
