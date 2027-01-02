// The sun's shadow in three bands (cascades), near to far, for every picture quality.
//
// The number of bands is compiled into the shader of everything that is lit. It is therefore the same at every
// quality, and a change of quality only sets values: no material is touched, every shader stays as it is. Before,
// each step built all shaders anew, in the very moment in which the machine was already too slow.
import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';

export interface BandSpec {
  /** where each band ends, metres from the camera */
  cascades: readonly [number, number, number];
  shadowMapSize: number;
  /** The two near bands may have finer maps: `shadowMapSize` times this. In coarser ones posts and rails blur away. */
  finer: 1 | 2;
}

export const BANDS: Record<'low' | 'medium' | 'high', BandSpec> = {
  low: { cascades: [14, 40, 90], shadowMapSize: 1024, finer: 1 },
  medium: { cascades: [14, 55, 180], shadowMapSize: 1024, finer: 2 },
  high: { cascades: [14, 60, 250], shadowMapSize: 2048, finer: 1 },
};

type Options = Omit<ConstructorParameters<typeof CSM>[0], 'cascades' | 'maxFar' | 'mode' | 'customSplitsCallback' | 'shadowMapSize'>;

interface Told {
  uniforms: { CSM_cascades: { value: THREE.Vector2[] }; cameraNear: { value: number }; shadowFar: { value: number } };
}

export class ShadowBands extends CSM {
  /** `at` is shared with the callback, which the constructor of CSM already calls. */
  private constructor(o: Options, private at: { spec: BandSpec }) {
    super({
      ...o,
      cascades: at.spec.cascades.length,
      maxFar: at.spec.cascades[2],
      mode: 'custom',
      customSplitsCallback: (_n: number, _near: number, _far: number, breaks: number[]) => {
        breaks.push(...at.spec.cascades.map((d) => d / at.spec.cascades[2]));
      },
      shadowMapSize: at.spec.shadowMapSize,
    });
    this.fade = true;
    this.fit(at.spec, this.camera as THREE.PerspectiveCamera);
  }

  static create(o: Options, spec: BandSpec): ShadowBands {
    return new ShadowBands(o, { spec });
  }

  /** Another quality or another camera: the same lights and shaders, other values. The maps must be drawn anew. */
  fit(spec: BandSpec, camera: THREE.PerspectiveCamera): void {
    this.at.spec = spec;
    this.camera = camera;
    this.maxFar = spec.cascades[2];
    this.shadowMapSize = spec.shadowMapSize;
    this.lights.forEach((l, i) => {
      l.shadow.mapSize.setScalar(spec.shadowMapSize * (i < 2 ? spec.finer : 1)); // three gives the map its new size when it draws it
      const end = spec.cascades[i]!;
      l.shadow.normalBias = end <= 22 ? 0.03 : end <= 90 ? 0.09 : 0.35;
    });
    this.updateFrustums();
  }

  /** The numbers each shader was last told; made late, because the constructor of CSM asks before this class is ready. */
  private told?: WeakMap<object, string>;

  /**
   * CSM writes the ends of the bands into every material whenever the view widens or narrows, which it does with the speed: hundreds
   * of materials in nearly every picture, each time the same numbers. Here only a shader that does not have them yet is told.
   */
  _updateUniforms(): void {
    const { near, far: end } = this.camera as THREE.PerspectiveCamera;
    const far = Math.min(end, this.maxFar);
    const now = `${this.breaks.join()}|${near}|${far}`;
    const told = (this.told ??= new WeakMap());
    (this.shaders as Map<unknown, unknown> as Map<THREE.Material, Told | null>).forEach((shader) => {
      if (!shader || told.get(shader) === now) return;
      told.set(shader, now);
      shader.uniforms.CSM_cascades.value = this.breaks.map((to, i) => new THREE.Vector2(this.breaks[i - 1] ?? 0, to));
      shader.uniforms.cameraNear.value = near;
      shader.uniforms.shadowFar.value = far;
    });
  }
}
