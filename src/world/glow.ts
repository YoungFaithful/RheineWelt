// The glow round what is really bright: the sun, lamps, glints. Made for look.ts, which owns it and calls it.
//
// It never lays milk over the picture: only light above a limit goes in (with a soft knee, so that nothing pops), one
// point counts for no more than `CAP`, and the glow is MIXED in, not added: a bright point gives away the share `GLOW_SHARE`
// of its light and exactly that much lies round it afterwards. What is dark and far from any light stays as it was.
//
// The picture is made smaller step by step and put together again on the way back: nine small draws, three shader programs,
// the same on every quality setting. The mixing itself happens in the output pass (GLSL below), so it needs no draw
// and no picture of its own, and works on "low" too, which has no finished picture to add something to.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/** Light after exposure, 1 = white paper in the full sun by day. Below LIMIT − KNEE nothing glows. */
const LIMIT = 1.9;
const KNEE = 0.7;
/** What one point can count for at most: the sun's disc is thousands of times brighter than a lamp. */
const CAP = 14;
/** Share of the bright light that goes into the glow. Lamps are few and small: they need more to have a halo than the sun does. */
export const GLOW_SHARE = { day: 0.09, night: 0.4 } as const;
/** On the way back: how much of each step comes from the wider ones. */
const WIDE = 0.55;
const STEPS = 5;

/** The light of a point that glows. `c` has the exposure in it. */
const BRIGHT = /* glsl */ `
vec3 glowBright( vec3 c ) {
  float most = max( c.r, max( c.g, c.b ) );
  float soft = clamp( most - ${(LIMIT - KNEE).toFixed(3)}, 0.0, ${(2 * KNEE).toFixed(3)} );
  float over = max( soft * soft / ${(4 * KNEE).toFixed(3)}, most - ${LIMIT.toFixed(3)} );
  return c * ( min( over, ${CAP.toFixed(1)} ) / max( most, 1e-4 ) );
}
`;

/** For the output pass: declarations, and the mix just before the tone mapping. */
export const GLOW_PARS = `uniform sampler2D glowMap;\nuniform vec2 glowNow;\n${BRIGHT}`;
export const GLOW_MIX = /* glsl */ `
			{ // glowNow: x = share, y = exposure
				vec3 lit = glowBright( gl_FragColor.rgb * glowNow.y );
				gl_FragColor.rgb += ( texture2D( glowMap, vUv ).rgb - lit ) * glowNow.x / glowNow.y;
			}
`;

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
/** Thirteen points in five overlapping squares: small lights do not flicker when they move. */
const SMALLER = (take: string): string => /* glsl */ `
  vec3 s( float x, float y ) { return ${take}; }
  void main() {
    vec3 mid = s( -1., -1. ) + s( 1., -1. ) + s( -1., 1. ) + s( 1., 1. );
    vec3 edge = s( 0., -2. ) + s( -2., 0. ) + s( 2., 0. ) + s( 0., 2. );
    vec3 corner = s( -2., -2. ) + s( 2., -2. ) + s( -2., 2. ) + s( 2., 2. );
    gl_FragColor = vec4( mid * 0.125 + edge * 0.0625 + corner * 0.03125 + s( 0., 0. ) * 0.125, 1.0 );
  }`;
const pars = 'varying vec2 vUv; uniform sampler2D from; uniform vec2 px;';

const pass = (fragmentShader: string, more: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms: { from: { value: null }, px: { value: new THREE.Vector2() }, ...more }, depthTest: false, depthWrite: false, toneMapped: false });

export class Glow {
  private down: THREE.WebGLRenderTarget[] = [];
  private up: THREE.WebGLRenderTarget[] = [];
  private exposure = { value: 1 };
  private first = pass(`${pars} uniform float exposure; ${BRIGHT} ${SMALLER('glowBright( clamp( texture2D( from, vUv + px * vec2( x, y ) ).rgb, 0.0, 60000.0 ) * exposure )')}`, { exposure: this.exposure });
  private smaller = pass(`${pars} ${SMALLER('texture2D( from, vUv + px * vec2( x, y ) ).rgb')}`);
  private wider = pass(
    `${pars} uniform sampler2D own; void main() {
      vec3 w = texture2D( from, vUv ).rgb * 4.0;
      w += ( texture2D( from, vUv + px * vec2( -1., 0. ) ).rgb + texture2D( from, vUv + px * vec2( 1., 0. ) ).rgb + texture2D( from, vUv + px * vec2( 0., -1. ) ).rgb + texture2D( from, vUv + px * vec2( 0., 1. ) ).rgb ) * 2.0;
      w += texture2D( from, vUv + px * vec2( -1., -1. ) ).rgb + texture2D( from, vUv + px * vec2( 1., -1. ) ).rgb + texture2D( from, vUv + px * vec2( -1., 1. ) ).rgb + texture2D( from, vUv + px * vec2( 1., 1. ) ).rgb;
      gl_FragColor = vec4( mix( texture2D( own, vUv ).rgb, w / 16.0, ${WIDE.toFixed(2)} ), 1.0 );
    }`,
    { own: { value: null } },
  );
  private quad = new FullScreenQuad();

  /** Picture size in points; the glow has the same width on the screen whatever the setting. */
  setSize(w: number, h: number): void {
    this.free();
    // the first step always lies near a third of 1080 lines: on a fine screen the glow costs no more than on a coarse one
    const by = Math.max(2, h / 400);
    for (let i = 0; i < STEPS; i++) {
      const size = [w, h].map((v) => Math.max(1, Math.round(v / by / 2 ** i))) as [number, number];
      const make = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(...size, { type: THREE.HalfFloatType, depthBuffer: false });
      this.down.push(make());
      if (i < STEPS - 1) this.up.push(make());
    }
  }

  /** Works out the glow of a picture that is not exposed yet. */
  render(renderer: THREE.WebGLRenderer, picture: THREE.Texture): THREE.Texture {
    this.exposure.value = renderer.toneMappingExposure;
    const draw = (m: THREE.ShaderMaterial, from: THREE.Texture, to: THREE.WebGLRenderTarget, step: { width: number; height: number }, own?: THREE.Texture): void => {
      m.uniforms.from!.value = from;
      m.uniforms.px!.value.set(1 / step.width, 1 / step.height);
      if (own) m.uniforms.own!.value = own;
      this.quad.material = m;
      renderer.setRenderTarget(to);
      this.quad.render(renderer);
    };
    const { down, up } = this;
    // half a point of the smaller picture is one step
    draw(this.first, picture, down[0]!, { width: down[0]!.width * 2, height: down[0]!.height * 2 });
    for (let i = 1; i < STEPS; i++) draw(this.smaller, down[i - 1]!.texture, down[i]!, down[i - 1]!);
    let wide = down[STEPS - 1]!;
    for (let i = STEPS - 2; i >= 0; i--) {
      draw(this.wider, wide.texture, up[i]!, wide, down[i]!.texture);
      wide = up[i]!;
    }
    return wide.texture;
  }

  private free(): void {
    for (const t of [...this.down, ...this.up]) t.dispose();
    this.down = [];
    this.up = [];
  }
}
