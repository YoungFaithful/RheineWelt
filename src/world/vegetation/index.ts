// Everything that grows: loads the models, plants them where plant.ts says and keeps them up to
// date with the camera.
import * as THREE from 'three';
import { inConcrete } from '../brook-crossings';
import { dataUrl } from '../../core/base';
import { isOn } from '../../core/switches';
import type { Bounds, BoxCollision, GroundAt } from '../../core/types';
import { lawnToneAt, paintedAt } from '../dressing/gardens/ground';
import { tilledAt } from '../fields/tiles';
import { isDriven } from '../drives/driven';
import { isStand } from '../stops';
import { DECIDUOUS, winter } from '../season';
import { inStrips } from '../tiles/strips';
import { lightTrees } from '../floodlights';
import { Cover, type StreetCover } from '../street-cover';
import { borderShift } from '../surfaces';
import { bareSpecies } from './bare';
import { loadManifest, loadSpecies, vegetationUniforms, type Species } from './foliage';
import { Forest, LEVELS, type Atlas, type TreePlacement } from './forest';
import { GRASS, Grass, type Ground, type GrassWorld } from './grass';
import { floorParts } from './floor/shapes';
import { SURFACE, type GroundLook } from './ground-info';
import type { VegetationManifest } from './pick-tree';
import { LeafFall } from './leaf-fall';
import { Scatter } from './scatter';
import { finerPlace, withFinerPlants } from '../finer/plants';
import { bareShrub } from '../finer/shrubs';
import { greenTrack } from '../tracks';
import { isTrodden, onTrodden } from './trodden';
import { loadModelTrees, modelled } from './model-trees';
import { varied } from './variety';
import { StreamBank } from '../streambank';

const LEAF_FILL = vegetationUniforms.uLeafFill.value.clone();
/** What is left in the crowns at night: little and bluish. */
const NIGHT_LEAF = new THREE.Color(0.024, 0.033, 0.036);
export const VEGETATION_BASE = dataUrl('/vegetation/');
/** Lines of the far trees' sheet that go to the graphics card in one picture. */
const STRIP = 256;
/** Class of water in `surface.png`, and where the forest floor looks for it, metres. */
const WATER = 8;
const WET = [6, 14].flatMap((r) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [r * Math.cos(i * 0.785), r * Math.sin(i * 0.785)] as const));

/** Asphalt, paving, sports ground and buildings in `surface.png`. */
const LAID: ReadonlySet<number> = new Set([1, 2, 9, 11]);

export interface VegetationModels {
  manifest: VegetationManifest;
  species: Map<string, Species>;
  atlas: Atlas;
  base: string;
  /** The same species, bare or in leaf, with the far cards that go with them. */
  dressed(bare: boolean): Promise<{ species: Map<string, Species>; atlas: Atlas }>;
}

/** Null (with a warning) when the files are missing: the game then runs without plants. */
export async function loadVegetation(base = VEGETATION_BASE, renderer: THREE.WebGLRenderer | null = null): Promise<VegetationModels | null> {
  try {
    const common = await loadManifest(base);
    const models = modelled() ? await loadModelTrees(base, common) : null;
    const listed = models?.manifest ?? common;
    const decoded = new THREE.ImageBitmapLoader().setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const texture = async (file: string, srgb: boolean): Promise<THREE.Texture> => {
      // decoded beside the game: the sheet for the other half of the year comes while playing, and decoding it in the picture stops that
      const whole = (await decoded.loadAsync(base + file)) as unknown as ImageBitmap;
      if (renderer) {
        const strips = await Promise.all(Array.from({ length: Math.ceil(whole.height / STRIP) }, (_, i) => createImageBitmap(whole, 0, i * STRIP, whole.width, Math.min(STRIP, whole.height - i * STRIP), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })));
        whole.close();
        return inStrips(renderer, strips, { srgb, anisotropy: 4 });
      }
      const t = new THREE.Texture(whole as unknown as HTMLImageElement);
      t.flipY = false; // it is turned over already
      t.needsUpdate = true;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const atlas = async (bare: boolean): Promise<Atlas> => {
      const file = (f: string): string => (bare ? f.replace('impostors', varied() ? 'impostors_twigs' : 'impostors_bare') : f);
      const [c, n] = models ? [models.far.color, models.far.normal].map((f) => f.replace('*', bare ? 'bare' : 'leaf')) : [file(listed.impostors.color), file(listed.impostors.normal)];
      const [color, normal] = await Promise.all([texture(c!, true), texture(n!, false)]);
      const evergreen = Object.entries(listed.species).flatMap(([id, s]) => (DECIDUOUS.has(id) ? [] : s.variants.map((v) => v.impostor?.row ?? -1))).reduce((bits, row) => (row < 0 ? bits : bits | (1 << row)), 0);
      return { bare, color, normal, views: listed.impostors.views, rows: models?.far.rows ?? listed.impostors.rows, blocks: models?.far.blocks ?? 1, evergreen };
    };
    const [first, ...loaded] = await Promise.all([atlas(winter.value > 0), ...Object.keys(listed.species).filter((id) => !models?.ids.has(id)).map((id) => loadSpecies(base, id, listed))]);
    const { manifest, species } = await withFinerPlants(listed, loaded);
    const grown = models ? await Promise.all([...models.ids].map((id) => models.load(id))) : [];
    const looks = new Map<boolean, { species: Map<string, Species>; atlas: Atlas }>();
    const look = async (bare: boolean, a: Atlas): Promise<{ species: Map<string, Species>; atlas: Atlas }> => {
      const made = { species: new Map<string, Species>(), atlas: a };
      for (const s of species) {
        made.species.set(s.id, bare ? (bareShrub(s) ?? bareSpecies(s)) : s);
        if (bare) await new Promise((r) => setTimeout(r)); // pictures go on between two species
      }
      for (const g of grown) {
        const s = await (bare ? g.bare() : g.leafy());
        made.species.set(s.id, s);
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

/** A floor this far over the terrain is a deck one can walk under. */
const DECK = 2.2;

export class Vegetation extends THREE.Group {
  readonly forest: Forest;
  readonly grass: Grass;
  private scatter: Scatter | null = null;
  /** Who makes logs and stumps on the forest floor solid. */
  solid: ((boxes: readonly BoxCollision[]) => void) | null = null;
  private leaves: LeafFall | null = null;
  private bank: StreamBank | null = null;
  private turn = 0;
  private bare = winter.value > 0;

  constructor(private models: VegetationModels, placements: TreePlacement[], ground: GroundLook, groundAt: GroundAt, private sun: { direction: THREE.Vector3; color: THREE.Color }, tileAt?: (x: number, z: number) => number, streets?: StreetCover, terrainAt?: GroundAt) {
    super();
    this.name = 'vegetation';
    vegetationUniforms.uSunDir.value.copy(sun.direction);
    vegetationUniforms.uSunColor.value.copy(sun.color);
    const kinds: Partial<Record<number, Ground>> = { [SURFACE.lawn]: 'lawn', [SURFACE.meadow]: 'meadow', [SURFACE.forest]: 'forest' };
    const tidy = isOn('realPavements') && isOn('cleanGround');
    const world: GrassWorld = {
      heightAt: (x, z) => {
        let y = groundAt(x, z) ?? 0;
        // what grows by the map of the ground grows below a bridge, not on its deck
        const earth = terrainAt?.(x, z) ?? null;
        if (earth !== null && y > earth + DECK) y = Math.min(groundAt(x, z, earth) ?? earth, earth + DECK);
        const verge = streets?.at(x, z) === Cover.green ? streets.greenHeight(x, z) : null;
        return verge === null || Math.abs(verge - y) > 1 ? y : Math.max(y, verge); // not the bank of a road above or below
      },
      groundAt: (x, z) => {
        if (isTrodden(x, z) || tilledAt(x, z) || isDriven(x, z) || isStand(x, z)) return 'none';
        if (greenTrack(x, z)) return 'lawn';
        const garden = paintedAt(x, z); // 0 = no garden here
        const street = streets?.at(x, z) ?? Cover.none;
        if (street === Cover.hard) return 'none';
        // a garden is painted a step on under the pavement; there the street counts
        if (garden === 1 && tidy && ground.surfaceAt(x, z) === 1) return 'none';
        if (garden || street === Cover.green) return garden > 1 ? 'none' : 'lawn';
        // grass by the picture and by the border the ground's shader draws, which winds round the picture's steps
        const own = kinds[ground.surfaceAt(x, z)];
        if (!own) return 'none';
        const [dx, dz] = borderShift(x, z);
        return kinds[ground.surfaceAt(x + dx, z + dz)] ? own : 'none';
      },
      greenAt: (x, z) => (paintedAt(x, z) === 1 ? 2 + lawnToneAt(x, z) : streets?.at(x, z) === Cover.green ? 1 : 0),
      walled: inConcrete,
      ...(ground.known && { known: ground.known }),
      color: ground.color,
      colorScale: ground.colorScale,
      colorOffset: ground.colorOffset,
    };
    this.forest = new Forest(placements.map(finerPlace), models.species, models.atlas, tileAt);
    this.grass = new Grass(world);
    this.add(this.forest, this.grass);
    onTrodden((c) => (this.grass.forgetAt(c), this.scatter?.forgetAt(c)));
    const forest = this.forest;
    const floor = isOn('forestFloor') && {
      parts: floorParts,
      woods: {
        trunksNear: (x: number, z: number, r: number) => forest.trunksNear(x, z, r),
        wetAt: (x: number, z: number) => WET.some(([a, b]) => ground.surfaceAt(x + a, z + b) === WATER),
        solid: (boxes: readonly BoxCollision[]) => this.solid?.(boxes),
        get changes() {
          return forest.changes;
        },
      },
    };
    Scatter.load(models.base, world, floor || undefined).then(
      ({ parts, scatter }) => {
        this.add((this.scatter = scatter));
        const [a, b] = [parts.get('litter_a')?.[0], parts.get('litter_b')?.[0]];
        if (a && b) this.add((this.leaves = new LeafFall([a, b], this.forest, { heightAt: world.heightAt, surfaceAt: (x, z) => ground.surfaceAt(x, z), ...(ground.known && { known: ground.known }) })));
        // along the water, on whatever is not laid by people
        if (isOn('bankPlants')) this.add((this.bank = new StreamBank(scatter.shape('litter_a'), (x, z) => !LAID.has(ground.surfaceAt(x, z)) && !isTrodden(x, z))));
      },
      (err: unknown) => console.warn('vegetation: no ground plants', err),
    );
  }

  /** Plants that come with a tile. */
  plant(tile: string, plants: readonly TreePlacement[]): void {
    this.forest.addGroup(tile, plants.map(finerPlace));
  }

  /** Tiles came or went: the trees follow in this picture, before grass and litter, as the far view's own go in it too. */
  tilesChanged(): void {
    this.forest.changes++;
    this.forest.refresh();
    this.turn = 0;
  }

  /** The streets of a tile have come: what was laid out there before may stand on them. */
  layAgain(b: Bounds): void {
    this.grass.forgetIn(b);
    this.scatter?.forgetIn(b);
  }

  update(camera: THREE.PerspectiveCamera): void {
    vegetationUniforms.uTime.value = performance.now() / 1000;
    this.leaves?.update(camera.position);
    this.bank?.update(camera);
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

  /** The ground round the camera became another one (a field came in under it). */
  groundChanged(): void {
    this.grass.forgetAll();
    this.scatter?.forgetAll();
  }

  /** 0 = day, 1 = night: the light inside the crowns follows the moonlight of look.ts. */
  setNight(night: number): void {
    vegetationUniforms.uSunColor.value.copy(this.sun.color).lerp(new THREE.Color(0.156, 0.192, 0.26), night);
    vegetationUniforms.uLeafFill.value.copy(LEAF_FILL).lerp(NIGHT_LEAF, night);
    lightTrees(night);
  }

  /**
   * How much plant detail the quality setting allows. `trees`: 1 = the distances of `LEVELS`;
   * `grass`: share of the tufts; `grassReach`: metres round the camera with 3D grass.
   */
  /** What is too small for the picture in a mirror. */
  get small(): (THREE.Object3D | null)[] {
    return [this.grass, this.scatter, this.leaves];
  }

  setDetail(d: { trees: number; grass: number; grassReach: number }): void {
    if (LEVELS.detail === d.trees && GRASS.share === d.grass && GRASS.radius === d.grassReach) return;
    LEVELS.detail = d.trees;
    GRASS.share = d.grass;
    GRASS.radius = d.grassReach;
    this.forest.refresh();
    this.grass.refresh();
  }

  /** What is drawn at the moment, for tests and measurements. */
  drawn(): { forest: Forest['drawn']; grass: Grass['drawn']; cover: number; leaves: LeafFall['drawn'] | null; bank: StreamBank['drawn'] } {
    return { forest: this.forest.drawn, grass: this.grass.drawn, cover: this.scatter?.drawn.instances ?? 0, leaves: this.leaves?.drawn ?? null, bank: this.bank?.drawn ?? { instances: 0, triangles: 0 } };
  }
}
