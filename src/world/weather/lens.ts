// Drops on the windscreen: over the whole picture in the view over the bonnet, on the glass itself from the driver's seat.
// They bend the finished picture (look.ts's last pass), so a drop shows the street upside down
// as a real one does, and two wipers take them off again.
import * as THREE from 'three';
import type { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const GLSL = /* glsl */ `
uniform vec4 wxLens; // x drops 0..1, y seconds, z seconds per wipe, w width / height
uniform mat3 wxGlass; // picture -> place on the windscreen, times 1 / its distance
uniform vec4 wxNear; // x 1 = drops on the glass, y near, z far, w width / height of the glass
uniform sampler2D wxDepth;
float lh( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
// angle of the blades now, 0..1 and back within a wipe, then a rest
float bladeAt( float t ) { float s = fract( t / wxLens.z ) * wxLens.z / 1.1; return s < 1.0 ? 0.5 - 0.5 * cos( s * 6.28318 ) : 0.0; }
// seconds since a blade passed this angle, and how near it is now
vec2 wiped( vec2 uv ) {
  float x = uv.x * 2.0, k = floor( x );
  vec2 d = vec2( ( fract( x ) + ( k < 0.5 ? 0.0 : 0.05 ) ) * 0.5 * wxLens.w, uv.y + 0.16 );
  float a = atan( d.x, d.y ) / 1.35, far = length( d );
  float phase = fract( wxLens.y / wxLens.z ) * wxLens.z, half1 = acos( clamp( 1.0 - 2.0 * a, -1.0, 1.0 ) ) / 6.28318 * 1.1, half2 = 1.1 - half1;
  float since = phase > half2 ? phase - half2 : phase > half1 ? phase - half1 : phase + wxLens.z - half2;
  bool out1 = a > 1.0 || far > 1.12;
  return vec2( out1 ? 9.0 : since, out1 ? 9.0 : abs( a - bladeAt( wxLens.y ) ) * far );
}
vec3 lensLayer( vec2 uv, float cells, float t, float since ) {
  vec2 q = uv * vec2( wxLens.w, 1.0 ) * cells, id = floor( q ), f = fract( q ) - 0.5;
  float h = lh( id ), life = t * 0.23 + h * 7.0, n = floor( life );
  float k = lh( id + n * 1.7 );
  vec2 c = ( vec2( lh( id + n + 3.1 ), lh( id - n + 8.7 ) ) - 0.5 ) * 0.5;
  float r = mix( 0.12, 0.34, k * k ) * step( 1.0 - wxLens.x * 0.75, lh( id * 1.3 + n ) );
  r *= smoothstep( 0.0, 1.4, since - h * 0.9 ); // they come back one by one
  vec2 d = f - c; d.y *= 0.86;
  float l = length( d );
  float in1 = smoothstep( r, r * 0.72, l );
  return vec3( - d / cells * 2.6 * in1 / vec2( wxLens.w, 1.0 ), in1 * smoothstep( 0.55, 1.0, l / max( r, 1e-3 ) ) );
}
vec3 lens( vec2 uv ) {
  vec2 w = wiped( uv );
  vec3 a = lensLayer( uv, 9.0, wxLens.y, w.x ), b = lensLayer( uv + 0.37, 23.0, wxLens.y * 1.3, w.x );
  vec2 o = dot( a.xy, a.xy ) > 1e-9 ? a.xy : b.xy;
  return vec3( o, max( a.z, b.z ) * 0.3 + 2.0 * smoothstep( 0.012, 0.006, w.y ) );
}
`;

export class Lens {
  private u: { value: THREE.Vector4 };
  private glass = { value: new THREE.Matrix3() };
  private near = { value: new THREE.Vector4() };
  private depth: { value: THREE.Texture | null } = { value: null };

  constructor(output: OutputPass, value: THREE.Vector4) {
    this.u = { value };
    const m = output.material;
    m.fragmentShader = m.fragmentShader
      .replace('void main() {', `${GLSL}\nvoid main() {`)
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', `vec3 bend = vec3( 0.0 );
			if ( wxLens.x > 0.0 && wxNear.x < 0.5 ) bend = lens( vUv );
			else if ( wxLens.x > 0.0 ) {
				vec3 g = wxGlass * vec3( vUv, 1.0 );
				vec2 on = g.xy / max( g.z, 1e-4 );
				// what is nearer than the glass, or beside it, stays dry: dashboard, wheel, posts, side windows
				float there = 1.0 / wxNear.y * ( 1.0 - texture2D( wxDepth, vUv ).x * ( 1.0 - wxNear.y / wxNear.z ) );
				if ( g.z > 0.0 && there < g.z * 0.97 && on.x > 0.0 && on.x < 1.0 && on.y > 0.0 && on.y < 1.0 ) bend = lens( on ) * vec3( 0.55, 0.55, 1.0 );
			}
			gl_FragColor = texture2D( tDiffuse, clamp( vUv + bend.xy, 0.001, 0.999 ) );
			gl_FragColor.rgb *= 1.0 - min( bend.z, 0.93 );`);
    m.uniforms.wxLens = this.u;
    m.uniforms.wxGlass = this.glass;
    m.uniforms.wxNear = this.near;
    m.uniforms.wxDepth = this.depth;
    m.needsUpdate = true;
  }

  update(drops: number, rain: number, dt: number, aspect: number): void {
    const v = this.u.value;
    v.x = drops;
    v.y = (v.y + dt) % 3600;
    v.z = rain > 0.8 ? 1.1 : rain > 0.4 ? 1.6 : 4;
    v.w = aspect;
  }

  /** The corners of the windscreen in the world (left below, right below, right above, left above); null = the whole picture is the glass. */
  onGlass(corners: readonly THREE.Vector3[] | null, camera: THREE.PerspectiveCamera, depth: THREE.Texture | null): void {
    this.depth.value = depth;
    this.near.value.x = corners && depth ? 1 : 0;
    if (!corners || !depth) return;
    const [a, b, c, d] = corners as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    // the glass narrows upwards: a rectangle as wide as its foot, up to the middle of its upper edge
    U.subVectors(b, a);
    const wide = U.length();
    V.addVectors(c, d).multiplyScalar(0.5).sub(O.addVectors(a, b).multiplyScalar(0.5));
    this.u.value.w = wide / V.length();
    this.near.value.set(1, camera.near, camera.far, this.u.value.w);
    O.copy(a).sub(camera.getWorldPosition(E));
    // from a point of the picture to the ray through it, one metre deep
    const high = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
    camera.matrixWorld.extractBasis(X, Y, Z);
    X.multiplyScalar(2 * high * camera.aspect);
    Y.multiplyScalar(2 * high);
    Z.negate().addScaledVector(X, -0.5).addScaledVector(Y, -0.5);
    RAY.set(X.x, Y.x, Z.x, X.y, Y.y, Z.y, X.z, Y.z, Z.z);
    this.glass.value.set(U.x, V.x, O.x, U.y, V.y, O.y, U.z, V.z, O.z).invert().multiply(RAY);
  }
}
const [U, V, O, E, X, Y, Z] = [0, 1, 2, 3, 4, 5, 6].map(() => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
const RAY = new THREE.Matrix3();
