// The map of what stands above the ground near the camera, seen from straight above: the height of
// the highest solid thing (roofs, bridges, parked cars, the ground itself) and of the highest
// leaves. Rain, snow, puddles and drops ask it whether a point lies open to the sky.
//
// It is drawn only while the weather needs it, and only again after the camera has moved some
// metres. All meshes are drawn with one plain material and "the larger value stays", so neither
// lights nor depth nor the materials' own programs are involved.
import * as THREE from 'three';
import { LAYER_SHADOW_FAR } from '../look';
import { placeShown } from '../shown-only';
import { NOTHING, SHELTER_PIXELS, SHELTER_SIZE, wx } from './uniforms';
import { nowhere } from './warm';

/** Own layer for things the map needs but the far shadow bands do not: the streets' surfaces. */
const LAYER_SHELTER = 6;
const STEP = 14;
const REFRESH = 20;

function heightMaterial(leaves: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { base: { value: 0 } },
    vertexShader: `varying float vY; void main() {
      vec4 p = vec4( position, 1.0 );
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
      #endif
      p = modelMatrix * p; vY = p.y; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `varying float vY; uniform float base; void main() {
      gl_FragColor = ${leaves ? `vec4( ${NOTHING.toFixed(1)}, vY - base, 0.0, 1.0 )` : `vec4( vY - base, ${NOTHING.toFixed(1)}, 0.0, 1.0 )`}; }`,
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  });
}

export class Shelter {
  private target = new THREE.WebGLRenderTarget(SHELTER_PIXELS, SHELTER_PIXELS, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  private camera = new THREE.OrthographicCamera(-SHELTER_SIZE / 2, SHELTER_SIZE / 2, SHELTER_SIZE / 2, -SHELTER_SIZE / 2, 1, 600);
  private solid = heightMaterial(false);
  private leaf = heightMaterial(true);
  private holder = new THREE.Scene();
  private at = new THREE.Vector2(1e9, 1e9);
  private age = Infinity;
  private streets = new WeakSet<THREE.Object3D>();
  /** Drawn how often, milliseconds of the last time (processor side). */
  stats = { drawn: 0, ms: 0 };

  constructor(private renderer: THREE.WebGLRenderer) {
    this.holder.matrixWorldAutoUpdate = false;
    this.camera.layers.set(0);
    this.camera.layers.enable(LAYER_SHADOW_FAR);
    this.camera.layers.enable(LAYER_SHELTER);
    this.camera.up.set(0, 0, -1);
    wx.wxShelter.value = this.target.texture;
  }

  /** Its two shaders for everything they are laid over: with and without normals, single and in numbers, coloured and not. */
  warm(): void {
    const r = this.renderer;
    const before = { target: r.getRenderTarget(), shadows: r.shadowMap.enabled };
    r.shadowMap.enabled = false; // as in `update`
    r.setRenderTarget(this.target);
    const group = new THREE.Group();
    for (const shape of [nowhere(), nowhere({ normal: 3 })]) {
      const [many, coloured] = [new THREE.InstancedMesh(shape, this.solid, 1), new THREE.InstancedMesh(shape, this.solid, 1)];
      coloured.setColorAt(0, new THREE.Color());
      group.add(new THREE.Mesh(shape, this.solid), many, coloured);
    }
    for (const o of [...group.children]) {
      o.frustumCulled = false;
      // three.js looks at the normals only when it chooses anew
      for (const m of [this.solid, this.leaf]) this.draw(o, Object.assign(m, { needsUpdate: true }));
    }
    r.shadowMap.enabled = before.shadows;
    r.setRenderTarget(before.target);
    this.refresh();
  }

  /** Draw it anew with the next picture (something was built or taken away). */
  refresh(): void {
    this.age = Infinity;
  }

  /** `groundY`: height of the ground below the camera; heights are stored relative to it, for precision. */
  update(eye: THREE.Vector3, groundY: number, world: THREE.Object3D, plants: THREE.Object3D | null, dt: number): void {
    this.age += dt;
    if (this.age < REFRESH && Math.hypot(eye.x - this.at.x, eye.z - this.at.y) < STEP) return;
    const t0 = performance.now();
    this.age = 0;
    this.at.set(eye.x, eye.z);
    const px = SHELTER_SIZE / SHELTER_PIXELS;
    const x = Math.round(eye.x / px) * px;
    const z = Math.round(eye.z / px) * px;
    const base = Math.round(groundY);
    const cam = this.camera;
    cam.position.set(x, base + 300, z);
    cam.lookAt(x, base, z);
    cam.updateMatrixWorld();
    this.solid.uniforms.base!.value = this.leaf.uniforms.base!.value = base;

    const r = this.renderer;
    const before = { target: r.getRenderTarget(), autoClear: r.autoClear, shadows: r.shadowMap.enabled, colour: r.getClearColor(new THREE.Color()), alpha: r.getClearAlpha() };
    r.shadowMap.enabled = false;
    r.setRenderTarget(this.target);
    r.autoClear = false;
    r.setClearColor(new THREE.Color().setRGB(NOTHING, NOTHING, 0, THREE.LinearSRGBColorSpace), 1);
    r.clear(true, false, false);

    placeShown(world); // this is drawn before the picture: what was shown just now has no place yet
    // 1. everything solid: the world without its plants
    if (plants) plants.visible = false;
    world.traverse((o) => {
      if (!this.streets.has(o) && o.name.startsWith('street solid')) {
        o.layers.enable(LAYER_SHELTER);
        this.streets.add(o);
      }
    });
    this.draw(world, this.solid);
    // 2. the crowns: the plants' own stand-ins for shadows lie all round the camera, the others
    // only where one looks
    if (plants) {
      plants.visible = true;
      const back: (() => void)[] = [];
      for (const group of plants.children) {
        const forest = group.children.some((c) => c.name.endsWith(':shadow'));
        if (!forest) {
          const was = group.visible;
          group.visible = false;
          back.push(() => (group.visible = was));
          continue;
        }
        for (const c of group.children as THREE.InstancedMesh[]) {
          if (c.name.endsWith(':shadow')) {
            const n = c.count;
            (c.onBeforeShadow as () => void)();
            back.push(() => (c.count = n));
          } else {
            const was = c.visible;
            c.visible = false;
            back.push(() => (c.visible = was));
          }
        }
      }
      this.draw(plants, this.leaf);
      for (const b of back) b();
    }

    r.setClearColor(before.colour, before.alpha);
    r.autoClear = before.autoClear;
    r.shadowMap.enabled = before.shadows;
    r.setRenderTarget(before.target);
    wx.wxShelterAt.value.set(x - SHELTER_SIZE / 2, z - SHELTER_SIZE / 2, 1 / SHELTER_SIZE, base);
    this.stats.drawn++;
    this.stats.ms = performance.now() - t0;
  }

  /** Draws a branch of the scene without taking it out of the scene. */
  private draw(branch: THREE.Object3D, material: THREE.Material): void {
    this.holder.children = [branch];
    this.holder.overrideMaterial = material;
    this.renderer.render(this.holder, this.camera);
    this.holder.children = [];
  }

  dispose(): void {
    this.target.dispose();
    this.solid.dispose();
    this.leaf.dispose();
  }
}
