// Everything that grows: loads the models, plants them where plant.ts says and keeps them up to
// date with the camera.
import * as THREE from 'three';
import { dataUrl } from '../../core/base';
import type { Bounds, GroundAt } from '../../core/types';
import { lawnToneAt, paintedAt } from '../dressing/gardens/ground';
import { DECIDUOUS, winter } from '../season';
import { Cover, type StreetCover } from '../street-cover';
import { borderShift } from '../surfaces';
import { bareSpecies } from './bare';
import { loadManifest, loadSpecies, vegetationUniforms, type Species } from './foliage';
import { Forest, LEVELS, type Atlas, type TreePlacement } from './forest';
import { GRASS, Grass, type Ground, type GrassWorld } from './grass';
import { SURFACE, type GroundLook } from './ground-info';
import type { VegetationManifest } from './pick-tree';
import { Scatter } from './scatter';
import { isTrodden, onTrodden } from './trodden';

const LEAF_FILL = vegetationUniforms.uLeafFill.value.clone();
/** What is left in the crowns at night: little and bluish. */
const NIGHT_LEAF = new THREE.Color(0.024, 0.033, 0.036);
export const VEGETATION_BASE = dataUrl('/vegetation/');

export interface VegetationModels {
  manifest: VegetationManifest;
  species: Map<string, Species>;
  atlas: Atlas;
  base: string;
  /** The same species, bare or in leaf, with the far cards that go with them. */
  dressed(bare: boolean): Promise<{ species: Map<string, Species>; atlas: Atlas }>;
}

/** Null (with a warning) when the files are missing: the game then runs without plants. */
export async function loadVegetation(base = VEGETATION_BASE): Promise<VegetationModels | null> {
  try {
    const manifest = await loadManifest(base);
    const decoded = new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const texture = async (file: string, srgb: boolean): Promise<THREE.Texture> => {
      // decoded beside the game: the sheet for the other half of the year comes while playing, and decoding it in the picture stops that
      const t = new THREE.Texture(await decoded.loadAsync(base + file) as unknown as HTMLImageElement);
      t.flipY = false; // it is turned over already
      t.needsUpdate = true;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const atlas = async (bare: boolean): Promise<Atlas> => {
      const file = (f: string): string => (bare ? f.replace('impostors', 'impostors_bare') : f);
      const [color, normal] = await Promise.all([texture(file(manifest.impostors.color), true), texture(file(manifest.impostors.normal), false)]);
      const evergreen = Object.entries(manifest.species).flatMap(([id, s]) => (DECIDUOUS.has(id) ? [] : s.variants.map((v) => v.impostor?.row ?? -1))).reduce((bits, row) => (row < 0 ? bits : bits | (1 << row)), 0);
      return { color, normal, views: manifest.impostors.views, rows: manifest.impostors.rows, evergreen };
    };
    const [first, ...species] = await Promise.all([atlas(winter.value > 0), ...Object.keys(manifest.species).map((id) => loadSpecies(base, id, manifest))]);
    const looks = new Map<boolean, { species: Map<string, Species>; atlas: Atlas }>();
    const look = async (bare: boolean, a: Atlas): Promise<{ species: Map<string, Species>; atlas: Atlas }> => {
      const made = { species: new Map<string, Species>(), atlas: a };
      for (const s of species) {
        made.species.set(s.id, bare ? bareSpecies(s) : s);
        if (bare) await new Promise((r) => setTimeout(r)); // pictures go on between two species
      }
      looks.set(bare, made);
      return made;
    };
    return { manifest, base, ...(await look(winter.value > 0, first)), dressed: async (bare) => looks.get(bare) ?? look(bare, await atlas(bare)) };
  } catch (err) {
    console.warn('vegetation: models missing, drawing none', err);
    return null;
  }
}

export class Vegetation extends THREE.Group {
  readonly forest: Forest;
  readonly grass: Grass;
  private scatter: Scatter | null = null;
  private turn = 0;
  private bare = winter.value > 0;

  constructor(private models: VegetationModels, placements: TreePlacement[], ground: GroundLook, groundAt: GroundAt, private sun: { direction: THREE.Vector3; color: THREE.Color }, tileAt?: (x: number, z: number) => number, streets?: StreetCover) {
    super();
    this.name = 'vegetation';
    vegetationUniforms.uSunDir.value.copy(sun.direction);
    vegetationUniforms.uSunColor.value.copy(sun.color);
    const kinds: Partial<Record<number, Ground>> = { [SURFACE.lawn]: 'lawn', [SURFACE.meadow]: 'meadow', [SURFACE.forest]: 'forest' };
    const world: GrassWorld = {
      heightAt: (x, z) => {
        const y = groundAt(x, z) ?? 0;
        const verge = streets?.at(x, z) === Cover.green ? streets.greenHeight(x, z) : null;
        return verge === null || Math.abs(verge - y) > 1 ? y : Math.max(y, verge); // not the bank of a road above or below
      },
      groundAt: (x, z) => {
        if (isTrodden(x, z)) return 'none';
        const garden = paintedAt(x, z); // 0 = no garden here
        const street = streets?.at(x, z) ?? Cover.none;
        if (street === Cover.hard) return 'none';
        if (garden || street === Cover.green) return garden > 1 ? 'none' : 'lawn';
        // grass by the picture and by the border the ground's shader draws, which winds round the picture's steps
        const own = kinds[ground.surfaceAt(x, z)];
        if (!own) return 'none';
        const [dx, dz] = borderShift(x, z);
        return kinds[ground.surfaceAt(x + dx, z + dz)] ? own : 'none';
      },
      greenAt: (x, z) => (paintedAt(x, z) === 1 ? 2 + lawnToneAt(x, z) : streets?.at(x, z) === Cover.green ? 1 : 0),
      ...(ground.known && { known: ground.known }),
      color: ground.color,
      colorScale: ground.colorScale,
      colorOffset: ground.colorOffset,
    };
    this.forest = new Forest(placements, models.species, models.atlas, tileAt);
    this.grass = new Grass(world);
    this.add(this.forest, this.grass);
    onTrodden((c) => (this.grass.forgetAt(c), this.scatter?.forgetAt(c)));
    Scatter.load(models.base, world).then(
      (s) => this.add((this.scatter = s)),
      (err: unknown) => console.warn('vegetation: no ground plants', err),
    );
  }

  /** The streets of a tile have come: what was laid out there before may stand on them. */
  layAgain(b: Bounds): void {
    this.grass.forgetIn(b);
    this.scatter?.forgetIn(b);
  }

  update(camera: THREE.PerspectiveCamera): void {
    vegetationUniforms.uTime.value = performance.now() / 1000;
    // at most one list is filled anew per picture; the turn goes round so none has to wait long
    const layers = [this.forest, this.grass, this.scatter];
    for (let i = 0; i < 3; i++) {
      const at = (this.turn + i) % 3;
      if (!layers[at]?.update(camera)) continue;
      this.turn = at + 1;
      break;
    }
  }

  /** Trees lose or get their leaves, and the flowers in the grass go. A moment's work: for the dark, not for the middle of a drive by day. */
  async setBare(bare: boolean): Promise<void> {
    if (bare === this.bare) return;
    this.bare = bare;
    const { species, atlas } = await this.models.dressed(bare);
    if (bare !== this.bare) return;
    this.forest.dress(species, atlas);
    this.scatter?.refresh();
  }

  /** 0 = day, 1 = night: the light inside the crowns follows the moonlight of look.ts. */
  setNight(night: number): void {
    vegetationUniforms.uSunColor.value.copy(this.sun.color).lerp(new THREE.Color(0.156, 0.192, 0.26), night);
    vegetationUniforms.uLeafFill.value.copy(LEAF_FILL).lerp(NIGHT_LEAF, night);
  }

  /**
   * How much plant detail the quality setting allows. `trees`: 1 = the distances of `LEVELS`;
   * `grass`: share of the tufts; `grassReach`: metres round the camera with 3D grass.
   */
  setDetail(d: { trees: number; grass: number; grassReach: number }): void {
    if (LEVELS.detail === d.trees && GRASS.share === d.grass && GRASS.radius === d.grassReach) return;
    LEVELS.detail = d.trees;
    GRASS.share = d.grass;
    GRASS.radius = d.grassReach;
    this.forest.refresh();
    this.grass.refresh();
  }

  /** What is drawn at the moment, for tests and measurements. */
  drawn(): { forest: Forest['drawn']; grass: Grass['drawn']; cover: number } {
    return { forest: this.forest.drawn, grass: this.grass.drawn, cover: this.scatter?.drawn.instances ?? 0 };
  }
}
