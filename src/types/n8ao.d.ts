// Minimal types for the ambient-occlusion pass (n8ao ships none).
declare module 'n8ao' {
  import type { Camera, Material, Scene, WebGLRenderTarget, WebGLRenderer, Color } from 'three';
  export class N8AOPass {
    constructor(scene: Scene, camera: Camera, width?: number, height?: number);
    beautyRenderTarget: WebGLRenderTarget;
    renderToScreen: boolean;
    configuration: {
      aoSamples: number;
      aoRadius: number;
      denoiseSamples: number;
      denoiseRadius: number;
      distanceFalloff: number;
      intensity: number;
      color: Color;
      gammaCorrection: boolean;
      screenSpaceRadius: boolean;
      halfRes: boolean;
      autoRenderBeauty: boolean;
      accumulate: boolean;
    };
    setSize(width: number, height: number): void;
    setQualityMode(mode: 'Performance' | 'Low' | 'Medium' | 'High' | 'Ultra'): void;
    setDisplayMode(mode: 'Combined' | 'AO' | 'No AO' | 'Split' | 'Split AO'): void;
    render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget, deltaTime: number, maskActive: boolean): void;
    /** Writes the shader of the last step anew; the pass calls it by itself. */
    configureEffectCompositer(...how: unknown[]): void;
    standardCompositerMaterial: Material;
    dispose?(): void;
  }
}
