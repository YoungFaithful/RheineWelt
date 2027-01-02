// Landmark models (Schloss Benrath ...): hand-built buildings that stand in for the generated
// houses at their place. Made by tools/bake/landmarks/build.py, copied into the world by
// `bake.py --landmarks`. Formats: docs/contracts/world.md.
// The simple level is there at once; the detailed one (many megabytes) is fetched after the
// game has started and swapped in when it is ready.
import { STORE, withoutPanes } from './boulevard/covers';
import { roofName } from './boulevard/roof-name';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { LandmarkEntry } from '../core/types';
import { dataUrl } from '../core/base';
import { measureBounds } from '../core/bounds';
import { isOn } from '../core/switches';
import { FLOOD_PARS, floodUniforms } from './floodlights';
import { cutOut, finishInUse, girthOf, keepDry, recolour, turnHand, widen, type Finish } from './landmark-finish';
import { LAMPS, LAMP_GROWS, lampRule, lampsInPlace, minuteOfDay } from './light-clock';
import { LAYER_DETAIL } from './look';
import { farCaster, meshesOf, trianglesOf } from './meshes';
import { calmLandmark, calmsLandmark } from './house-families';
import type { Passages } from './passages';
import { winter } from './season';
import { readModel, resting } from './give-up';
import { breathe as pause } from './tiles/pace';
import { openPanes } from './underground/doors';

interface LandmarkInfo {
  name: string;
  materials: Record<string, { textures: string | null }>;
  lights: { kind: string; position: number[]; target: number[]; strength: number }[];
  /** Looks by season (the open-air pool): `summer.files` may name files beyond the entry's detailed ones. */
  states?: Record<string, { files?: string[] } | string>;
  /** Tall enough to be seen over the town: the simple level shows wherever the player is. */
  skyline?: boolean;
}

/** Water of a basin: see-through, so that floor, lane marks and lamps below show. Colour from the file. */
function waterMaterial(covering: number): THREE.Material {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.05, vertexColors: true, transparent: true, opacity: covering, depthWrite: false });
  mat.name = 'landmark-water';
  return mat;
}

/**
 * Window panes: uv runs 0..1 (x 4096) across one window, vertex colour = its light at night.
 * With a first coordinate of 4 or more it is no window but a floodlit wall or a lamp (tools/bake/landmarks/city.py):
 * vertex colour = the colour by day, 4 white, 5 blue, 6 red, 7 warm light at night, |second coordinate| = its strength,
 * negative = shiny like tinted glass. Where the region names the lamps (floodlights.ts), a wall's strength is worked out from them instead.
 * Above 7.1 it is an old wall in the open with its dirt (strength below 0.9), but for
 * 7.25 with a strength from 0.9 on = the glowing glass of a lantern: at night only. By day its corners fall into one point, so that one looks through the cage.
 */
function glassMaterial(night: { value: number }, name: string): THREE.Material {
  const flood = floodUniforms(name);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.05, vertexColors: true });
  mat.name = 'landmark-glass';
  mat.userData.flood = flood; // for measuring in a test: a count of 0 = lamps out
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, flood);
    s.uniforms.uNight = night;
    s.uniforms.uLampsLow = LAMPS.low;
    s.uniforms.uLampsHigh = LAMPS.high;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uNight; attribute vec2 pane; varying vec2 vPane;' + lampRule())
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPane = pane / 4096.;\nif (abs(vPane.x - 7.25) < .05 && vPane.y > .9 && uNight < .15) transformed = vec3(0.);' + LAMP_GROWS);
    s.fragmentShader = s.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>${FLOOD_PARS}`)
      .replace('#include <common>', `#include <common>
uniform float uNight; varying vec2 vPane;
vec3 lamp;${lampRule()}
float paneHash(vec3 p) { return fract(sin(dot(p, vec3(41.3, 289.1, 97.7))) * 45758.5); }
float paneNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  vec2 e = vec2(0., 1.);
  return mix(mix(mix(paneHash(i), paneHash(i + e.yxx), f.x), mix(paneHash(i + e.xyx), paneHash(i + e.yyx), f.x), f.y),
    mix(mix(paneHash(i + e.xxy), paneHash(i + e.yxy), f.x), mix(paneHash(i + e.xyy), paneHash(i + e.yyy), f.x), f.y), f.z);
}`)
      .replace(
        '#include <color_fragment>',
        `
        lamp = vColor.rgb;
        float side = abs(vPane.x - .5) * 2., drape = smoothstep(.50, .62, side) * (.82 + .18 * sin(vPane.x * 95.));
        vec3 room = mix(vec3(.030, .027, .024), vec3(.055, .045, .036), smoothstep(.75, .1, vPane.y));
        diffuseColor.rgb = mix(room, vec3(.17, .155, .135), drape);
        bool litWall = vPane.x > 3.5;
        if (litWall) {
          vec3 at = cameraPosition - vViewPosition * mat3(viewMatrix);
          float grain = 1.;
          if (vPane.x > 7.1 && vPane.y >= 0. && vPane.y < .9) { // an old wall in the open: 7.2 clean … 7.9 where rain and splashes leave their dirt
            float dirt = clamp((vPane.x - 7.2) / .7, 0., 1.), off = length(vViewPosition);
            at.xz = mod(at.xz, 64.); // small numbers: the hash below runs out of digits at world coordinates
            float cloud = paneNoise(at * vec3(.6, 1.1, .6)) * .6 + paneNoise(at * 2.6) * .4;
            float runs = paneNoise(vec3(at.x * 5., at.y * .4, at.z * 5.));
            float worn = .4 * smoothstep(.45, .8, cloud) * (.4 + dirt) + dirt * dirt * (.3 + 1.1 * smoothstep(.35, .75, runs));
            // the grain of plaster and stone, as long as it is wider than a pixel
            float fine = off < 45. ? (paneNoise(at * 19.) - .5) * .16 * smoothstep(45., 15., off) : 0.;
            // red stone was cut from many beds: every block a little different
            float red = smoothstep(1.45, 1.7, lamp.r / max(lamp.g, .001));
            float bed = red * (paneHash(floor(at * vec3(.9, 2.3, .9))) - .5) * .32;
            lamp *= mix(vec3(1.), vec3(.55, .56, .54), clamp(worn, 0., 1.) * .62) * (1. + bed);
            grain = 1. + fine;
          } else if (vPane.y >= 0.) grain = .93 + .14 * paneNoise(at * 1.7) * (.4 + .6 * paneNoise(at * 9.));
          diffuseColor.rgb = lamp * grain;
          vec3 hue = vPane.x < 4.5 ? vec3(1., .98, .9) : vPane.x < 5.5 ? vec3(.02, .05, 1.) : vPane.x < 6.5 ? vec3(1., .06, .03) : vec3(1., .66, .34);
          // white and warm light shows a wall in its own colour; coloured lamps paint it; a lit room shines through tinted panes in its own light
          lamp = hue * abs(vPane.y) * grain * (vPane.y >= 0. && (vPane.x < 4.5 || vPane.x > 6.5) ? lamp : vec3(max(lamp.r, max(lamp.g, lamp.b))));
          if (abs(vPane.x - 4.25) < .05) { // a lamp of the light clock (light-clock.ts)
            float shows = lampShows(floor(vPane.y * 8. + .5));
            if (shows > .5) diffuseColor.rgb = vec3(.62, .66, .68);
            lamp = shows > 1.5 ? vec3(5.2, 2.3, .25) : shows > .5 ? vec3(4.6, 4.7, 4.5) : vColor.rgb * .15;
          }
        }`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (litWall && vPane.y >= 0.) roughnessFactor = .9;')
      // 4.375: polished steel (Neuer Zollhof), mirrors sky and town in its own colour
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif (abs(vPane.x - 4.375) < .04) { metalnessFactor = .8; roughnessFactor = .34; }')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (litWall && uNight > 0. && uFloodNow.x > .5) {
          vec3 spot = cameraPosition - vViewPosition * mat3(viewMatrix);
          if (spot.y < uFloodNow.y) {
            vec3 n = normalize(normal * mat3(viewMatrix));
            diffuseColor.rgb *= 1. - uFloodNow.w * uNight * (1. - .7 * max(n.y, 0.)); // what lies open to the sky keeps its light
            if (vPane.y > 0.) {
              float steep, flood = floodAt(spot, n, steep), off = length(vViewPosition);
              if (vPane.x > 7.1) { // stone after photos: relief as long as it is wider than a pixel
                float near = 1. - smoothstep(9., 30., off);
                flood *= floodStone(spot, steep, near);
                float close = 1. - smoothstep(6., 16., off);
                if (close > 0.) { // pores of the plaster, lit from below
                  vec3 p = vec3(mod(spot.x, 64.), spot.y, mod(spot.z, 64.)) * 46.;
                  flood *= 1. + close * steep * clamp((paneNoise(p) - paneNoise(p - vec3(0., .7, 0.))) * .55, -.3, .3);
                }
              }
              lamp *= uFloodTint * (flood + uFloodNow.z) / vPane.y;
            }
          }
        }
        totalEmissiveRadiance += lamp * uNight * 1.5 * (litWall ? 1. : mix(.55 + .7 * smoothstep(.1, .8, vPane.y), .55, drape));`,
      )
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(.10); material.specularColorBlended = vec3(.10);');
  };
  return mat;
}

/**
 * The models' step stone (a neutral grey of 0.14 to 0.23 with its baked shading) times the concrete texture comes out
 * almost black in the game's light, above all in shade. Lifted here to the grey of worn
 * basalt steps; the right place would be the colour in tools/bake/landmarks/parts.py (STEP).
 */
function liftSteps(geometry: THREE.BufferGeometry): void {
  const c = geometry.getAttribute('color');
  if (!c) return;
  for (let i = 0; i < c.count; i++) {
    const r = c.getX(i);
    const g = c.getY(i);
    const b = c.getZ(i);
    if (r > 0.1 && r < 0.26 && Math.abs(r - b) < 0.025) c.setXYZ(i, r * 1.9, g * 1.9, b * 1.9);
  }
  c.needsUpdate = true;
}

export class Landmark {
  readonly group = new THREE.Group();
  /** True once the detailed level is in. */
  detailed = false;
  triangles = 0;
  /** Parts named `winter_…` show in winter only, `summer_…` in summer only. As the world's trees (season.ts). */
  season: 'summer' | 'winter' = winter.value > 0 ? 'winter' : 'summer';
  private water = { summer: waterMaterial(0.55), winter: waterMaterial(0.92) };
  private near = new THREE.Group();
  /** The simple form. */
  readonly far = new THREE.Group();
  private casters = new THREE.Group();
  /** Building parts (main house, wing, orangery …): each switches level by its own distance. */
  private parts = new Map<string, { near: THREE.Mesh[]; far: THREE.Mesh[]; box: THREE.Box3 }>();
  private loader = new GLTFLoader();
  /** Part of `farDistance` within which the detailed level was drawn in the last picture (quality setting). */
  share = 1;
  /** Another model stands in its place (a station's own building, src/world/stations/): nothing of this one shows. */
  replaced = false;
  private glass: THREE.Material;
  private casterMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  private info: LandmarkInfo | null = null;
  /** Corrections of the region, where their switch is on. */
  private finish: Omit<Finish, 'switch'> | null;
  /** The hands of the tower's clock, their places in the file, and the minute they show. */
  private hands: { hand: THREE.Mesh; file: THREE.Matrix4 }[] = [];
  private minute = -1;

  constructor(
    private base: string,
    readonly entry: LandmarkEntry,
    /** the house materials by texture name (render, concrete, slate, tiles, brick, trim …) */
    private mats: Record<string, THREE.Material>,
    private night: { value: number },
    private passages: Passages | null = null,
  ) {
    this.glass = glassMaterial(night, entry.name);
    this.finish = finishInUse(entry.name);
    this.group.name = `landmark ${entry.name}`;
    this.group.position.set(entry.anchor[0], entry.anchor[1], entry.anchor[2]);
    this.near.visible = false;
    this.casters.name = 'landmark shadows';
    this.group.add(this.near, this.far, this.casters);
  }

  /** What the parts made of this material wear, for the model that stands in its place. */
  wearing(material: string): THREE.Material | null {
    for (const p of this.parts.values()) for (const m of p.far) if (m.name.endsWith(material)) return m.material as THREE.Material;
    return null;
  }

  /** Seen over the town: stays in the picture when its tile is not there in detail. */
  get skyline(): boolean {
    return this.info?.skyline === true;
  }

  /** Where its building parts stand, in the world. */
  get boxes(): THREE.Box3[] {
    return [...this.parts.values()].map((p) => p.box);
  }

  /** `ours`: the files lie with the game, not with the world. */
  private async level(files: string[], into: THREE.Group, detail: boolean, ours = !!this.finish?.files, signal?: AbortSignal): Promise<void> {
    const breathe = resting(pause, signal);
    const info = this.info!;
    const from = ours ? dataUrl('/models/landmarks') : `${this.base}/${this.entry.path}`;
    for (const f of files) {
      const gltf = await readModel(this.loader, `${from}/${f}`, signal);
      gltf.scene.updateMatrixWorld(true);
      measureBounds(gltf.scene); // the files' own sizes read as zero: parts vanished when their middle left the picture
      // a model built anew with the right width is not widened a second time
      const girth = ours ? undefined : this.finish?.girth;
      const wide = girth && Math.max(...meshesOf(gltf.scene).map((o) => girthOf(o.geometry, o.matrixWorld, girth)));
      const grows = girth && Math.abs(wide! - girth.was.radius) < 0.15;
      for (const o of meshesOf(gltf.scene)) {
        await breathe();
        const name = (o.material as THREE.Material).name;
        if (!ours && this.finish?.cut) cutOut(o.geometry, o.matrixWorld, this.finish.cut);
        if (name === 'glass' && this.entry.name === 'rheinturm' && isOn('clockLamps')) lampsInPlace(o.geometry, o.matrixWorld);
        if (grows && widen(o.geometry, o.matrixWorld, girth)) o.geometry.computeBoundingBox();
        this.part(o, name, detail);
        const wet = name === 'water';
        if (name === 'glass') {
          o.geometry.setAttribute('pane', o.geometry.getAttribute('uv'));
          o.material = this.glass;
          openPanes(o.geometry, o.matrixWorld.clone().premultiply(new THREE.Matrix4().makeTranslation(this.group.position)));
          if (this.entry.name === STORE.landmark) withoutPanes(o.geometry, o.matrixWorld.clone().premultiply(new THREE.Matrix4().makeTranslation(this.group.position)));
        } else if (wet) {
          o.material = o.name.startsWith('winter') ? this.water.winter : this.water.summer;
          o.renderOrder = 2; // after the basin below it
        } else {
          o.material = this.mats[info.materials[name]?.textures ?? 'trim'] ?? this.mats.trim!;
          if (this.finish) recolour(o.geometry, o.name.endsWith(name) ? o.name.slice(0, -name.length) : o.name, name, this.finish.colours);
          if (this.finish?.dry?.includes(name)) keepDry(o.geometry);
          if (name === 'stone' && !this.finish?.keepSteps) liftSteps(o.geometry);
          if (isOn('houseFamilies') && calmsLandmark(this.entry.name)) calmLandmark(o.geometry, name);
          // the file's own tree starts at the landmark's origin
          this.passages?.fit(o, o.geometry.boundingBox!.clone().applyMatrix4(o.matrixWorld).translate(this.group.position));
        }
        if (detail) {
          // full detail throws shadows in the nearest band only (see look.ts)
          o.userData.shadow = wet ? 'receive' : 'both';
          if (ours && this.finish?.clock && o.name.startsWith('clock_')) {
            o.userData.shadow = 'none';
            this.hands.push({ hand: o, file: o.matrix.clone() });
            this.minute = -1;
          }
          o.layers.set(LAYER_DETAIL);
          this.triangles += trianglesOf(o.geometry);
        } else {
          o.userData.shadow = 'receive';
          // the file's own tree starts at the landmark's origin
          if (!wet) this.casters.add(farCaster(o.geometry, this.casterMat, o.matrixWorld));
        }
      }
      into.add(gltf.scene);
    }
  }

  /** The simple level: small, loaded with the world. */
  async loadFar(): Promise<void> {
    this.info = (await (await fetch(`${this.base}/${this.entry.path}/manifest.json`)).json()) as LandmarkInfo;
    await this.level(this.finish?.files?.far ?? this.entry.far, this.far, false);
    if (this.entry.name === STORE.landmark) this.group.add(roofName(this.group.position, this.night));
    // parts of their own names; without a file in `extraNear` they show at every distance
    if (this.finish?.extra) await this.level(this.finish.extra, this.far, false, true);
  }

  /** Files name a mesh by part and material ("wing_weststone"); the part decides the level. */
  private part(o: THREE.Mesh, material: string, detail: boolean): void {
    const key = o.name.endsWith(material) ? o.name.slice(0, -material.length) : o.name;
    let p = this.parts.get(key);
    if (!p) this.parts.set(key, (p = { near: [], far: [], box: new THREE.Box3() }));
    (detail ? p.near : p.far).push(o);
    // the file's own tree starts at the landmark's origin: its world place is the anchor further
    const box = o.geometry.boundingBox!.clone().applyMatrix4(o.matrixWorld).translate(this.group.position);
    p.box.union(box);
    if (detail) o.visible = false; // until update() has looked at the distance
  }

  /** The detailed level: large, loaded while the game already runs. `signal`: ends it when he has gone away meanwhile. */
  async loadNear(ready?: (parts: THREE.Group) => Promise<void>, signal?: AbortSignal): Promise<void> {
    if (this.detailed || !this.info) return;
    const summer = this.info.states?.summer;
    const more = (typeof summer === 'object' ? (summer.files ?? []) : []).filter((f) => !this.entry.near.includes(f));
    try {
      await this.level(this.finish?.files?.near ?? [...this.entry.near, ...more], this.near, true, undefined, signal);
      await this.level((this.finish?.near ?? []).filter((n) => isOn(n.switch)).map((n) => n.file), this.near, true, true, signal);
      if (this.finish?.extraNear) await this.level(this.finish.extraNear, this.near, true, true, signal);
      await ready?.(this.near);
    } catch (e) {
      this.unloadNear();
      throw e;
    }
    this.near.visible = true;
    this.detailed = true;
  }

  /** Back to the simple level; frees the detailed one. */
  unloadNear(): void {
    this.detailed = false;
    this.near.visible = false;
    for (const p of this.parts.values()) {
      for (const m of p.near) {
        this.triangles -= trianglesOf(m.geometry);
        m.geometry.dispose();
      }
      p.near = [];
      for (const m of p.far) m.visible = true;
    }
    this.near.clear();
    this.hands = [];
  }

  /**
   * `share`: part of `farDistance` within which a building part shows its detailed level
   * (quality setting). Parts that exist only in detail (the tubs) show within `farDistance`.
   */
  update(eye: THREE.Vector3, share = 1): void {
    this.share = share;
    if (this.replaced) this.group.visible = false;
    if (this.hands.length && this.minute !== minuteOfDay()) {
      this.minute = minuteOfDay();
      for (const { hand, file } of this.hands) turnHand(hand, file, this.finish!.clock!, this.minute);
    }
    for (const [key, p] of this.parts) {
      const off = (key.startsWith('winter_') && this.season !== 'winter') || (key.startsWith('summer_') && this.season !== 'summer');
      const d = p.box.distanceToPoint(eye);
      const near = this.detailed && p.near.length > 0 && d < this.entry.farDistance * (p.far.length ? share : 1);
      for (const m of p.near) m.visible = near && !off; // far away the simple level's water stands in for both seasons
      for (const m of p.far) m.visible = !near;
    }
  }
}
