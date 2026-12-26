// The light other vehicles throw on the road: one flat patch per vehicle, all drawn at once. No real lights.
// A patch makes what lies under it brighter instead of painting over it, so asphalt, lines and kerbs stay to be seen.
import * as THREE from 'three';

/** Metres. */
const LONG = 19;
const WIDE = 9;

/** Marks in the picture's stencil what stands or drives on the road. */
const STANDS = 1;
/** The groups that make up the place itself (names of what hangs in the scene). */
const PLACE = /^(world|stations|trackside|riverside|place )/;
/** A patch lies a hand's breadth over the road and would brighten the tyres and shoes behind it as well: what stands or drives there is marked and left alone.
 *  Called for each new mesh (look.ts); no program more. */
export function overThePatches(mesh: THREE.Object3D, materials: readonly (THREE.Material | null | undefined)[]): void {
  let top = mesh;
  while (top.parent?.parent) top = top.parent;
  for (const m of materials) {
    if (!m || m.transparent || !m.depthWrite || m.stencilWrite || (PLACE.test(top.name) && m.name !== 'parked car')) continue;
    Object.assign(m, { stencilWrite: true, stencilRef: STANDS, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
  }
}

/** Blending: the shader's colour comes on top, and what is there is multiplied by its alpha (1 = as it was, 2 = twice as bright). Also for the street lamps (dressing/materials.ts). */
export const brightens = (m: THREE.Material): void => {
  Object.assign(m, {
    transparent: true, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    stencilWrite: true, stencilWriteMask: 0, stencilRef: STANDS, stencilFunc: THREE.NotEqualStencilFunc,
  });
};

let shared: THREE.MeshBasicMaterial | null = null;
function material(): THREE.MeshBasicMaterial {
  if (shared) return shared;
  const m = (shared = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.93, 0.78) }));
  brightens(m);
  m.name = 'beam on the road';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ = uv;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vQ;').replace('#include <opaque_fragment>', `
      vec2 q = clamp( vQ, 0.0, 1.0 ); // at the edges of a patch seen edge-on it runs past its ends
      float across = ( q.x * 2.0 - 1.0 ) / mix( 0.42, 1.0, q.y ), away = 1.0 - q.y;
      float lit = smoothstep( 0.0, 0.14, q.y ) * away * sqrt( away ) * max( 0.0, exp( - across * across * 3.2 ) - 0.04 ) * step( abs( across ), 1.0 );
      #ifdef USE_INSTANCING_COLOR
      lit *= vColor.r; // lamps that are just coming on
      #endif
      gl_FragColor = vec4( diffuse * 0.03 * lit, 1.0 + 2.4 * lit );`);
  };
  m.customProgramCacheKey = () => 'road-beam';
  return m;
}

export class RoadBeams {
  readonly mesh: THREE.InstancedMesh;
  private put = new THREE.Matrix4();
  private power = new THREE.Color();
  /** Drawn once, empty, by day: its shader is there before the evening. */
  private ready = false;

  constructor(private most: number) {
    // from the lamps (uv y = 0) ahead, along −z
    const g = new THREE.PlaneGeometry(WIDE, LONG).rotateX(-Math.PI / 2).translate(0, 0.07, -LONG / 2);
    this.mesh = new THREE.InstancedMesh(g, material(), most);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.setColorAt(0, this.power.setScalar(1)); // there from the start: it is part of the shader
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.renderOrder = 1;
    this.mesh.name = 'beams on the road';
    this.mesh.userData.shadow = 'none';
    this.mesh.onAfterRender = () => void (this.ready = true);
    this.begin();
    this.end();
  }

  begin(): void {
    this.mesh.count = 0;
  }

  /** `at`: the vehicle in the world; `front`: z of its lamps in its own frame; `power` 0 … 1. */
  add(at: THREE.Matrix4, front: number, power = 1): void {
    if (this.mesh.count >= this.most) return;
    this.mesh.setColorAt(this.mesh.count, this.power.setScalar(power));
    this.mesh.setMatrixAt(this.mesh.count++, this.put.makeTranslation(0, 0, front).premultiply(at));
  }

  end(): void {
    this.mesh.visible = this.mesh.count > 0 || !this.ready;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = this.mesh.visible;
  }
}
