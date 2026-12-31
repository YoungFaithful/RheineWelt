// Shared types. Changes here go through the integrator (PLAN.md section 7).
import type { Damage } from '../crash/rules';
import type { Group, Object3D } from 'three';
import type { VehicleModel } from './models';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** World rectangle in metres; x0/z0 is the north-west corner. */
export interface Bounds {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

// ------------------------------------------------------------------ baked world
export interface TileInfo {
  id: string;
  ix: number;
  iz: number;
  x0: number;
  z0: number;
  minY: number;
  maxY: number;
  buildings: number;
  tris: number;
  files: Record<string, number>;
  /** Species table for `trees.bin` (bake version 3 with layers). */
  treeSpecies?: { name: string; de?: string }[];
  /** Entries per list and layer file (bake version 3 with layers). */
  counts?: Record<string, number>;
}

export interface LandmarkEntry {
  name: string;
  /** Folder next to the manifest. */
  path: string;
  /** World position of the files' origin. */
  anchor: [number, number, number];
  /** From this distance the simple level shows. */
  farDistance: number;
  near: string[];
  far: string[];
  bytes: { near: number; far: number };
}

export interface Manifest {
  version: number;
  origin: { epsg: number; e: number; n: number };
  tileSize: number;
  step: number;
  samples: number;
  bounds: Bounds;
  tiles: TileInfo[];
  /** Optional: file next to the manifest with the list of instanced objects (trees, bins …). */
  props?: string;
  surfaceClasses?: { value: number; name: string; debugColour: [number, number, number] }[];
  /** Must be visible in the game. */
  credits?: string[];
  /** Optional: detailed houses (tools/bake/facade_gen.py) in the folder `path` next to the manifest. */
  houses?: { path: string; tiles: string[]; bytes: number };
  /** Optional: hand-built landmark models that stand in for the buildings at their place. */
  landmarks?: LandmarkEntry[];
  /** Optional: real street geometry (tools/bake/roads_geom.py) in the folder `path` next to the manifest. */
  roads?: { path: string; tiles: string[]; bytes: number };
  /** Optional: fences, walls, guard rails, gates (tools/bake/barriers.py), one JSON file per tile. */
  barriers?: { path: string; tiles: string[]; bytes: number };
  /** Optional: file next to the manifest with the lanes of the motorways (tools/traffic/motorway_lanes.py); without it they carry no traffic of their own. */
  motorwayLanes?: string;
  /** Bridges, flyover, underpasses and passages (`src/world/bridges.ts`); absent in a world without them. */
  bridges?: import('../world/bridges').BridgesEntry;
  /** Optional: many small files as few (src/world/bundles.ts, tools/world/bundle.py). */
  bundles?: import('../world/bundles').BundleSpec;
  /** Ground plans worked out at join time (src/world/tiles/baked.ts). */
  baked?: import('../world/tiles/baked').BakedSpec;
  /** Optional: power lines and wind turbines along the motorways, `power.json` in the folder `path` (src/world/power.ts); per tile in `tiles` one file with the smooth solids of parapets and tunnel walls. */
  structures?: { path: string; tiles: string[]; bytes: number };
  /** Optional: posts and signs of the motorways, one JSON file per tile and the pictures of the faces (src/world/motorway/, docs/dev/motorway.md). */
  roadside?: { path: string; tiles: string[]; bytes: number };
  /** Optional: weeds along the motorways and paint on their walls, one small file per tile (docs/dev/motorway-weeds.md). */
  weeds?: { path: string; tiles: string[]; bytes: number };
  graffiti?: { path: string; tiles: string[]; bytes: number };
  /** Optional: what is known of the whole city while far tiles are not read (tools/far.mjs, src/world/far.ts). */
  far?: { path: string; version: number; tiles: string[]; /** How many files of map data. */ maps?: number; bytes: number };
}

export interface BuildingFootprint {
  id: string;
  fn: string;
  h: number;
  ring: number[];
}

/** Fields shared by the map lines and areas of data.json (docs/contracts/world.md). Lines are [x, z, x, z, …]. */
interface MapLine {
  id: string;
  line: number[];
  layer?: number;
  bridge?: true;
  tunnel?: true;
}
export interface RoadLine extends MapLine {
  /** With `tunnel`: a way through a house, level with the street. */
  passage?: true;
  class: string;
  width: number;
  name?: string;
  surface?: string;
  service?: string;
  access?: string;
  foot?: string;
  footway?: string;
  /** km/h; `walkSpeed` = play street. */
  maxspeed?: number;
  walkSpeed?: true;
  oneway?: true;
  onewayReversed?: true;
  /** Places on the line where something stands across the road (a gate, bollards, a block): no car gets past. `why` names a closure made in the bake. */
  blocked?: { x: number; z: number; by: string; why?: string }[];
}
export interface RailLine extends MapLine {
  class: string;
  width: number;
  embedded?: true;
  /** `siding`, `spur`, `yard` or `crossover`: no running line. */
  service?: string;
  /** `contact_line`, `rail` or `no`, as the map has it. */
  electrified?: string;
}
/** A watercourse has `line`, a water surface has `rings`. */
export interface WaterShape {
  id: string;
  kind: string;
  /** Surfaces: `river harbour lake pond stream …`. */
  water?: string;
  name?: string;
  line?: number[];
  rings?: number[][];
  width?: number;
  tunnel?: true;
  /** Part of a landmark model: on the map, but the world draws no bank of its own for it. */
  modelled?: true;
}
export interface AreaShape {
  id: string;
  kind: string;
  surface?: string;
  /** Of platforms: what stops there. */
  lines?: { mode: string; ref: string }[];
  name?: string;
  /** Of car parks: `surface lane street_side underground multi-storey`. */
  type?: string;
  /** First the outline, then holes; not closed. */
  rings: number[][];
  height?: number;
  access?: string;
  /** Square metres. */
  area?: number;
}
export interface BarrierLine {
  id: string;
  /** `hedge fence wall retaining_wall guard_rail handrail bollard_row billboard` */
  kind: string;
  line: number[];
  height?: number;
  heightFrom?: 'tag' | 'default';
  width?: number;
  type?: string;
  material?: string;
  /** Put there by rule, not mapped: it gives way to paving. */
  guess?: boolean;
  /** A hedge's own number, 0 … 1: it decides the kind. Without it the place does. */
  own?: number;
}
/** A mapped point: real street furniture (`data.json`), invented furniture (`furniture.json`) or a named place. */
export interface MapPoint {
  id: string;
  kind: string;
  /** Part of a landmark model (a gate, a tower): the world places nothing of its own there. */
  modelled?: true;
  x: number;
  z: number;
  name?: string;
  /** Degrees clockwise from north, the way the object faces. */
  dir?: number;
  /** Bench mapped as a line: direction of the seat in degrees. */
  axis?: number;
  length?: number;
  mount?: string;
  height?: number;
  capacity?: number;
  area?: number;
  underground?: boolean;
  type?: string;
  /** Texts as mapped (docs/contracts/world.md, `points`). */
  colour?: string;
  material?: string;
  waste?: string;
  vending?: string;
  bin?: string;
  /** Bus stops: 'yes' where people wait under a roof. */
  shelter?: string;
  side?: string;
  island?: string;
  crossing?: string;
  markings?: string;
  bollard?: string;
}
/** Street furniture is a mapped point. */
export type PointObject = MapPoint;
export interface MapName extends MapPoint {
  type?: string;
}

/** data.json of one tile. The optional lists exist only when the tile has the layer files. */
export interface TileData {
  /** In a large world read from its text when asked for, and forgotten again: look at `square` first, do not go through all tiles at once. */
  buildings: BuildingFootprint[];
  /** Where the tile lies, in a large world. */
  square?: Bounds;
  roads: RoadLine[];
  water: WaterShape[];
  barriers: BarrierLine[];
  trees: number;
  rails?: RailLine[];
  areas?: AreaShape[];
  points?: MapPoint[];
  /** Shops, offices, markets: `type` is the value of the map's tag. */
  pois?: readonly { type?: string; x: number; z: number }[];
  names?: MapName[];
}

// ------------------------------------------------------------------ roads
/** A kind of movement; what each may use is a row of the table in src/world/routing/profiles.ts. `car` also stands for a moped. */
export type Movement = 'walk' | 'bicycle' | 'car' | 'heavy' | 'boat' | 'fly';
/** Who wants to use a road: cars are kept off footways, paths, steps and pedestrian areas. 'foot' is another word for 'walk'. */
export type RoadUse = Movement | 'foot';

/** A point on the centre line of a road. */
export interface RoadPoint {
  x: number;
  z: number;
  /** Heading along the road, in the direction the line was drawn (turn by π for the other way). */
  heading: number;
  class: string;
  name: string | null;
  /** Whole road, metres. */
  width: number;
  /** Metres from the point that was asked about. */
  distance: number;
}

/** `y` = height of the bridge deck, or null on the ground (use `groundAt`). */
export interface RoutePoint {
  x: number;
  z: number;
  y: number | null;
}

export interface RoutePart {
  /** How this part is covered: the kind asked for, or 'walk' for the rest a vehicle cannot do. */
  profile: Movement;
  /** Off the network: over open ground between a road and the start or the goal. */
  across: boolean;
  /** At least two; the last one is the first of the next part. */
  points: RoutePoint[];
  /** Metres. */
  length: number;
}

export interface RouteResult {
  /** The whole way from the start to the goal, in order. Never empty. */
  parts: RoutePart[];
  /**
   * The part along roads with the kind of movement asked for: corner points along road centre
   * lines, first = near the start, last = near the goal or where one has to get out.
   */
  points: RoutePoint[];
  /** Metres of all parts together. */
  length: number;
  /** Metres from the start to the first point and from the last point to the goal. */
  startGap: number;
  endGap: number;
  /** No house, wall or water on the way across these gaps. */
  startClear: boolean;
  endClear: boolean;
}

export interface RoadApi {
  /** Nearest road at street level (no bridges or tunnels), or null. `maxDistance` default 100 m. */
  /** `set`: a place to SET a vehicle down — no driveway between two houses, no road narrower than the vehicle and a metre. */
  nearestRoad(x: number, z: number, o: { for: RoadUse; maxDistance?: number; set?: boolean }): RoadPoint | null;
  /** Points every few metres along all roads within `maxDistance`, nearest first. */
  roadSpots(x: number, z: number, o: { for: RoadUse; maxDistance: number; set?: boolean }): RoadPoint[];
  /**
   * The way from one place to another. There always is one: what the kind of movement asked for
   * cannot do is left as a last part to walk. One-way streets are obeyed wherever a legal way
   * exists. With `y` (height of the feet or wheels) a start on a bridge begins on the bridge.
   */
  route(from: { x: number; z: number; y?: number }, to: { x: number; z: number }, o: { for: RoadUse }): RouteResult;
  /** Tells the road network what else stands in the way: hedges and benches beside the roads, bollards on them, the end of the world. */
  addSolids?(o: { boxes: Iterable<BoxCollision>; posts: Iterable<PostCollision>; bounds?: Bounds }): void;
  /** Is it known what stands beside the roads here? Not in far tiles while loading by distance. */
  knows?(x: number, z: number): boolean;
  /** Closes for a while every piece of road `test` is true for, for all but walkers; those closed before are open again. null = none. */
  setClosed?(test: ((s: { road: RoadLine; ax: number; az: number; bx: number; bz: number }) => boolean) | null): void;
}

/** A run of kerb stones (edges.json of the real streets). The pavement or bank lies to the RIGHT of the line direction. */
export interface KerbLine {
  id: string;
  part: number;
  /** OpenStreetMap id, class and name of the road. */
  road: string;
  class: string;
  name: string | null;
  behind: 'pavement' | 'bank';
  /** [x, z, x, z, …], top front edge of the stones. */
  line: number[];
  /** Per point: height above the gutter, metres (0.03 where dropped). */
  top: number[];
  /** Per point: metres of raised ground behind the line. */
  depth: number[];
  /** Lowered stretches: from, to (metres along the line), why. */
  drops: [number, number, string][];
}

/** A row where cars park (edges.json); `line` is the middle of the row. */
export interface ParkingRow {
  kind: 'lane' | 'bay' | 'half_on_kerb' | 'on_kerb';
  road: string;
  name: string | null;
  /** Mapped, or placed by rule. */
  from: string;
  side: 'left' | 'right';
  length: number;
  width: number;
  /** Driving direction beside the row, degrees clockwise from north. */
  dir: number;
  line: number[];
}

export interface StreetEdges {
  kerbs: KerbLine[];
  parking: ParkingRow[];
}

/** furniture.json: placed by rule, never mixed with `TileData.points`. */
export interface InventedFurniture {
  invented: true;
  points: PointObject[];
}

/** An upright cylinder that stops walker and car: tree trunk, lamp post, bollard. */
export interface PostCollision {
  x: number;
  z: number;
  /** Bottom and top, metres above sea level. */
  y0: number;
  y1: number;
  radius: number;
  /** A young tree: metres it is high. It snaps when a vehicle hits it fast enough (src/crash/gives.ts). */
  young?: number;
}

/** An upright box that stops walker and car: bench, shelter, a stretch of hedge. */
export interface BoxCollision {
  x: number;
  z: number;
  y0: number;
  y1: number;
  /** Half lengths along the box's own x (across) and z (front to back). */
  hx: number;
  hz: number;
  /** Heading in radians, as for models. */
  rotation: number;
  /** Fence, hedge …: what it is, for what a vehicle may break (src/crash/); `step` = length of one panel. */
  sort?: string;
  step?: number;
  /** Boxes with the same word belong to one thing (the two posts of a gate): they break together. */
  falls?: string;
  /** Broken through: only this is left of it. */
  left?: BoxCollision[];
}

/** Foliage the follow camera stays out of (it has no physics body). Heights above sea level. */
export type KeepOut =
  | {
      shape: 'cylinder';
      x: number;
      z: number;
      /** The crown: lower and upper end, radius. */
      y0: number;
      y1: number;
      radius: number;
      /** The trunk below the crown, from `foot` up. */
      trunk: number;
      foot: number;
    }
  | { shape: 'box'; x: number; z: number; y0: number; y1: number; hx: number; hz: number; rotation: number };

// ---- street objects one by one (src/world/dressing/)
/** The solid shape of a street object; its pivot is the foot of the object. Lengths in metres along its own axes. */
export type ObjectShape =
  | { kind: 'cylinder'; radius: number; height: number }
  /** `plan`: its outline seen from above, x and z in turn from the pivot, where that is not the full box. */
  | { kind: 'box'; half: [number, number, number]; centre: [number, number, number]; plan?: readonly number[] };

/** One street object with a body of its own, found again by `id`: lamp, sign, bin, parked car. */
export interface ObjectCollision {
  id: string;
  /** Foot of the object. */
  x: number;
  y: number;
  z: number;
  /** Heading in radians, as for models. */
  rotation: number;
  /** Lean on a slope, radians: nose up, right side down. */
  pitch?: number;
  roll?: number;
  shape: ObjectShape;
  /** What a vehicle does to it: nothing, above `breakSpeed` (m/s), always. */
  knock: 'solid' | 'breaks' | 'loose';
  breakSpeed?: number;
  /** Id in the catalogue of the street kit or of the parked cars. */
  model?: string;
  /** Rough, kg. */
  mass: number;
  /** Falls over in the game (src/player/knock.ts); the rest of what gives way still stands fast. */
  light?: true;
}

/** What World hands to Player for one tile (PLAN.md section 7, rule 7). */
export interface TileCollision {
  id: string;
  x0: number;
  z0: number;
  /** Edge length in metres. */
  size: number;
  /** Samples per side (251). */
  samples: number;
  /** height.bin as read: index j·samples + i, i east, j south. */
  heights: Float32Array;
  /** buildings_col.bin, or null for a tile without buildings. */
  buildingVertices: Float32Array | null;
  buildingIndices: Uint32Array | null;
  /** Raised pavements and kerbs of the real streets, same layout; absent in a world without them. */
  streetVertices?: Float32Array;
  streetIndices?: Uint32Array;
  /** Convex outlines where the terrain is open: a stair goes down there (src/world/openings.ts). */
  openings?: (readonly (readonly [number, number])[])[];
  /** Trunks, posts and bollards of this tile. */
  posts?: PostCollision[];
  /** Benches, shelters and hedges of this tile. */
  boxes?: BoxCollision[];
  /** Crowns, bushes and hedges the camera stays out of. */
  keepOut?: KeepOut[];
  /** Street furniture and parked cars, one body each. */
  objects?: ObjectCollision[];
}

/**
 * Terrain height in metres above sea level, or null outside the loaded area. `from`: the height of who asks, for a height that
 * knows several storeys (`WorldApi.standAt`); a height of one storey takes no notice of it.
 */
export type GroundAt = (x: number, z: number, from?: number) => number | null;

// ------------------------------------------------------------------ content
/** content/places/{id}.json */
export interface PlaceDef {
  id: string;
  name: string;
  /** [lat, lon] of the label on the map; may lie inside a building. */
  label: [number, number];
  /** [lat, lon] where a person or the player stands; checked by the bake. */
  spawn: [number, number];
  /** Compass bearing in degrees the person faces: 0 = north, 90 = east. */
  facing: number;
  /** Degrees the picture looks down on a player who begins a game here; 0 = level, towers and sky in view; default 11.5. */
  tilt?: number;
  /** Built behind the spawn point, looking the way `facing` says: a kiosk, a bakery shop front. */
  prop?: PlaceProp;
}

export type PlaceProp = 'kiosk' | 'bakery';

/** A place with its spawn point converted to world coordinates. */
export interface Place extends PlaceDef {
  x: number;
  z: number;
  /** Heading in radians (runtime contract): 0 = north (−z), positive = turning left. */
  heading: number;
}

/** content/people/{id}.json */
export interface PersonDef {
  id: string;
  name: string;
  /** Place id where the person stands. */
  place: string;
  /** Model id in public/models/manifest.json ("people"); default "default". */
  model?: string;
  /** CSS colour of the placeholder figure, used while there is no model file. */
  color?: string;
  /** Lines said when there is nothing else to talk about; one is picked in turn. */
  smalltalk?: string[];
}

// ------------------------------------------------------------------ things and shops
export type GoodKind = 'consumable' | 'empties' | 'gear' | 'tool' | 'clothing' | 'ticket' | 'key' | 'gift' | 'den' | 'trophy';

/** content/items/{id}.json: anything the player can own. */
export interface GoodDef {
  id: string;
  name: string;
  plural?: string;
  /** One line in the menu. */
  info: string;
  kind: GoodKind;
  /** Euros; without it not for sale. */
  price?: number;
  /** Euros a shop pays for it. */
  sellPrice?: number;
  effect?: { runFactor?: number; seconds?: number; emptiesLimit?: number };
  /** Item that remains after use. */
  leaves?: string;
  /** Buying it puts this into the inventory instead (a tin becomes tries). */
  gives?: { item: string; count: number };
}

/** content/shops/{id}.json */
export interface ShopDef {
  id: string;
  name: string;
  /** Person who opens the shop when talked to. */
  keeper: string;
  greeting?: string[];
  sells: { item: string; price?: number }[];
  buys?: string[];
  /** Not used yet: always open. */
  hours?: { days: string[]; from: string; to: string }[];
}

/** content/pickups/{id}.json */
export interface PickupDef {
  id: string;
  item: string;
  /** [lat, lon] */
  spots: [number, number][];
  maxActive: number;
  refillSeconds: number;
  refillDistance: number;
  model?: string;
}

/** content/balance.json */
export interface BalanceDef {
  startMoney: number;
  sellFactor: number;
  maxRunFactor: number;
  stackLimit: number;
  emptiesLimit: number;
  /** Euros (src/crash/). */
  crash: { repairBase: number; repairPerPoint: number; towing: number; tyre: number; fine: number };
}

/** One entry of content/barriers.json: an invisible barrier that only stops cars. */
export interface BarrierDef {
  id: string;
  /** What it keeps the car away from (for people reading the file). */
  note: string;
  /** Polyline [x, z] in world metres; first point = last point closes a loop. */
  points: [number, number][];
}

/** content/game.json */
export interface GameConfig {
  /** Place id where the player starts a new game. */
  startPlace: string;
  /** Vehicles in the world. */
  vehicles: { id: string; name: string; place: string; /** Model id in public/models/manifest.json ("vehicles"); default "default". */ model?: string }[];
  /** Said when a new game of the racing mode begins, German; {interact} and the like stand for keys. */
  welcome?: string;
  /** Set by src/core/start.ts when the game begins at another start: its text for the start screen. */
  intro?: string;
  /** The car waits at the start of the first race and the player beside it, wherever the two places are. */
  besideRace?: boolean;
  /** Further places to begin at: taken in this order when the world here has no ground at `startPlace`, or by `?start=<id>` (src/core/start.ts). */
  otherStarts?: StartDef[];
  /** What stands behind the start screen while there is no saved game: the eye and what it looks at, [x, y, z] in metres. */
  titleView?: { from: [number, number, number]; to: [number, number, number] };
}

export interface StartDef {
  id: string;
  startPlace: string;
  /** Where the first vehicle stands. */
  vehiclePlace: string;
  welcome?: string;
  /** On the start screen beside "Neues Spiel", in place of the region's `texts.intro`, which speaks of `startPlace`. German. */
  intro?: string;
  besideRace?: boolean;
}

// ------------------------------------------------------------------ interfaces between parts
export type PlayerMode = 'foot' | 'car';

export interface WorldApi extends RoadApi {
  readonly bounds: Bounds;
  /** Does somebody at this height stand on a floor below the ground: in a station or its passages? */
  isBelow?(x: number, z: number, y: number): boolean;
  /**
   * Loads the world along a way (the points of a race course, metres apart as they come) and keeps it until
   * `release()`. Once `ready()`, nothing comes or goes as long as one stays within half the `margin` of it.
   */
  keep?(points: readonly { x: number; z: number }[], margin?: number): { ready(): boolean; release(): void };
  /** Terrain height; the raised pavements are not in it. */
  groundAt: GroundAt;
  /**
   * Height one stands on: terrain, or the pavement or kerb above it. With `from` (the height of the feet or the wheels) a street
   * more than 2 m above that is left out: it is the one over the tunnel one is in. Without it: the topmost.
   */
  standAt: GroundAt;
  /** Height of the street for what is put onto it: as `standAt`, but over a road tunnel its lid, not the ground dug out under it. */
  streetAt?(x: number, z: number): number | null;
  /** Drawn height of a carriageway above `standAt`, metres (0 beside it): put soles and tyres this much higher. */
  roadLiftAt(x: number, z: number): number;
  /** Are the walls and floors of this square in the physics? Missing = the whole world is there at once. */
  isSolid?(x: number, z: number): boolean;
  /** The road for cars whose carriageway one is on at this height, also on a bridge or in a tunnel; null beside the roads. */
  roadAt(x: number, y: number, z: number): RoadLine | null;
  /** How well tyres hold at a point: 1 = dry asphalt, less on gravel and grass. */
  /** With `y`, the height of the wheels, a bridge over water or grass is a road. */
  gripAt(x: number, z: number, y?: number): number;
  /** Kerb lines and parking rows of all loaded tiles; empty in a world without real streets. */
  readonly streetEdges: StreetEdges;
  /** Map lists of all loaded tiles, for the drawn map. Empty until `area.ready`. */
  readonly mapTiles: readonly TileData[];
  /** The detailed houses that are loaded, piece by piece (src/world/houses.ts); null in a world without them. */
  readonly houses?: { readonly chunks: readonly unknown[] } | null;
}

/** What the speed dial shows. Every kind of vehicle reports itself this way. */
/** What the sounds need to know about the player in a frame. */
export interface PlayerSound {
  mode: PlayerMode;
  x: number;
  /** Height of the soles or wheels: on a bridge it is not the river that sounds. */
  y?: number;
  z: number;
  /** Metres per second over ground. */
  speed: number;
  /** He sits inside and the picture is his: engine and road sound duller. */
  inside?: boolean;
  /** Somebody or something carries him: no steps are his. In a train, tram or bus: does he drive it? */
  rides?: { cab: boolean } | null;
  /** On foot: standing on something / going up (a jump, not a fall). */
  grounded: boolean;
  rising: boolean;
  car: {
    /** Id of the vehicle's kind (src/vehicles/kinds.ts). */
    profile: string;
    maxSpeed: number;
    /** −1..1 as the driver asks. */
    throttle: number;
    handbrake: boolean;
    /** 0..1: how firmly the handbrake holds the rear axle. */
    locked: number;
    /** Angle of the tail in radians. */
    slip: number;
    /** Metres per second the driven wheels turn faster than the road. */
    wheelSpin: number;
    airborne: boolean;
    /** The engine is broken and silent. */
    dead?: boolean;
    /** What this kind of vehicle sounds like; without it: a car by its profile. */
    sound?: VehicleSound;
  } | null;
}

/** Names are families or ids of the sound pack (public/audio/world/manifest.json). */
export interface VehicleSound {
  engine: string | null;
  /** Factor on the engine's pitch: a tuned moped, a small outboard. */
  pitch: number;
  /** Level of a turbo's whistle over the engine, 0..1. */
  whistle?: number;
  /** Share of its power a hybrid's electric motor gives or takes, 0..1. */
  motor?: number;
  horn: string;
  /** Loops beside the engine: gain 0..1. */
  loops: { id: string; gain: number; rate: number }[];
  /** On wheels: tyres, skids and handbrake can be heard. */
  rolls: boolean;
}

export interface VehicleGauge {
  /** The vehicle's kind (src/vehicles/kinds.ts): which instruments it has. */
  id?: string;
  /** Share of the full lock, positive = left. */
  steer?: number;
  /** Aircraft: metres above the ground. */
  height?: number;
  /** Real speed over ground, never negative. */
  kmh: number;
  reversing: boolean;
  handbrake: boolean;
  /** Full scale of the dial. */
  scaleKmh: number;
  /** For what has no gears: this stands in the gear's place, and the bars climb evenly. */
  sign?: string;
  /** The gear one hears and its revs 0..1; without it the dial works both out from the speed. */
  heard?: { gear: number; rev: number };
  /** A hybrid drive: per cent in the store, megajoules left in this minute, kilowatts of the motor (below 0 = recovering). */
  hybrid?: { charge: number; left: number; kw: number };
  /** The dashboard in the picture shows it already: no dial over it. */
  dash?: boolean;
}

/** Pedals and wheel, merged from keyboard and controller, with the values and signs the player's own car receives. */
export interface DriveInput {
  /** −1..1: 1 = full gas, below 0 = brake, and reverse once it stands. */
  throttle: number;
  /** 0..1: the part of `throttle` below 0, for a game that has a brake and no reverse. */
  brake: number;
  /** −1..1, positive = to the LEFT (the other way round than `move.x`). */
  steer: number;
  handbrake: boolean;
}

/** The player's figure in a scene: where it is, how fast it walks, and a pose laid over that (world coordinates). */
export interface Staged extends Vec3 {
  heading: number;
  speed: number;
  pose?(root: Object3D): void;
}

export interface PlayerApi {
  readonly mode: PlayerMode;
  /** Feet of the walker, or the ground point under the middle of the car. */
  getPosition(): Vec3;
  /** Heading in radians: 0 = north (−z), positive = turning left. */
  getHeading(): number;
  /** Speed over ground in m/s. */
  getSpeed(): number;
  /** The vehicle the player is in right now, or null on foot. */
  vehicleGauge(): VehicleGauge | null;
  /** True while something else than his legs moves the figure (`Player.mover`: a ride, the driver's cab) or he sits in an aircraft off the ground: nothing on the ground is in reach. */
  readonly flying: boolean;
  /** The helicopter's winch (src/vehicles/air/hoist.ts), with the switch `winch`. */
  hoist?: { readonly winch: { action(key: string): { hint: string; run: () => void } | null } } | null;
  /** The jump out of a plane in the air (src/vehicles/air/jump/), with the switch `parachute`. */
  jumps?: { action(key: string): { hint: string; run: () => void } | null } | null;
  /** In a helicopter or plane, on the ground too: the rules of the road are not for it. */
  readonly inAircraft?: boolean;
  /** True when on foot and close enough to a vehicle to get in. */
  vehicleInReach(): boolean;
  /** The words for getting in, getting out and not being able to: one gets "on" a bicycle. */
  vehicleWords?(): { enter: string; leave: string; stuck: string };
  /** What to tell him when he wants out at speed, or null. */
  tooFastToLeave?(): string | null;
  /** Get into the vehicle in reach. Returns false when none is in reach. */
  enterVehicle(): boolean;
  /** Get out. Returns false when not in a vehicle or no free spot next to it. */
  exitVehicle(): boolean;
  /** Damage of the vehicle driven last (switch `crash`). */
  vehicleDamage?(): Damage | null;
  mendVehicle?(to: Damage | null): void;
  /** Put the player on the ground at x, z (on foot, or with the car when driving); with `nearY` on the floor nearest that height (bridge deck, stair). */
  teleport(x: number, z: number, heading?: number, nearY?: number): void;
  /** Multiplies the running speed (shoes, coffee). 1 = normal. */
  setRunFactor(factor: number): void;
  /** 'arcade': nobody walks or drives, look and fire arrive as `input.aim`. */
  setInputMode(mode: 'normal' | 'arcade'): void;
  /** On foot: the figure stands and moves as a scene says, seen by its camera; null = his own again. */
  stage?(s: Staged | null): void;
  /** Id and kind of the vehicle driven last. */
  vehicleNow?(): { id: string; kind: string } | null;
  /** On foot: the vehicle driven last is gone for good, another one of his takes its place. False = he has no other. */
  loseVehicle?(): boolean;
  /** Fixed camera, or null to give it back to the player. Takes effect at once. */
  setCamera(pose: CameraPose | null): void;
  /** Solid boxes for things the game sets up (a kiosk). The same id again replaces them. */
  addObstacles(id: string, boxes: readonly BoxCollision[]): void;
  readonly body: PlayerBody;
  /** The player's figure and vehicle as drawn (for colours), and the kind of the vehicle (`profiles.ts`). */
  drawn(): { figure: Group; vehicle: VehicleModel; kind: string };
  /** The player's vehicle without the player in it. */
  placeCar(x: number, z: number, heading: number, nearY?: number): void;
}

export type PursuitStage = 0 | 1 | 2 | 3 | 4 | 5;
export interface PursuitState {
  stage: PursuitStage;
  phase: 'ruhe' | 'zuruf' | 'unterwegs' | 'gucken' | 'jagd' | 'suche' | 'nachlauf';
  /** They have lost him: the lamps blink. */
  searching: boolean;
  seen: boolean;
  /** Seconds since somebody saw him. */
  unseenFor: number;
  searchLeft: number | null;
}
export interface ChaseOptions {
  /** Where it begins, 3 to 5. */
  stage: 3 | 4 | 5;
  /** It never gets worse than this; default: `stage`. */
  maxStage?: 3 | 4 | 5;
  /** Place id where the first car waits. Default: it comes from the direction of the station. */
  from?: string;
  /** Fine, tow and Akte like in the open game. Default false: only the caller decides what being caught means. */
  consequences?: boolean;
  /** Once, unless `endChase` comes first. */
  onEnd(result: 'escaped' | 'caught'): void;
}
export interface Hideout {
  id: string;
  place: string;
  kind: 'foot' | 'car';
  /** After the key: "im Kellereingang verstecken". */
  label: string;
}
/** What a running job changes for the police (`PursuitApi.setJob`). */
export interface JobHook {
  /** This deed does not count: an ambulance on a call may drive like that. */
  excused?(deed: string): boolean;
  /** Factors, 1 = as usual. `fine`: what being caught costs. `keen`: how fast they notice, recognise and lose patience. */
  burden?(): { fine: number; keen: number };
  /** What they write down for the vehicle of the job, instead of the player's own car. */
  vehicle?(): string | null;
  /** While nobody looks for him: a patrol on its round comes past here. */
  patrol?(): { x: number; z: number } | null;
}
/** What the rest of the game may ask of the police (docs/dev/pursuit.md). */
export interface PursuitApi {
  readonly available: boolean;
  state(): PursuitState;
  seen(): boolean;
  /** `deed` = a key of `DEEDS` (src/game/blaulicht/rules.ts). False when nobody noticed. */
  report(deed: string, at?: { x: number; z: number }): boolean;
  addAerger(delta: number, reason: string): void;
  chase(o: ChaseOptions): boolean;
  endChase(): void;
  addHideout(h: Hideout): () => void;
  /**
   * An alarm has called them to this place: one star at once, without a witness. `known`: somebody saw who drove off.
   * False when they are after him already.
   */
  alarm(at: { x: number; z: number }, known: boolean): boolean;
  /** While a job runs; null when it is over. One at a time. */
  setJob(job: JobHook | null): void;
  /** An arrest is being shown, also between its talks: cards of others wait. Missing = there is only the talk. */
  arresting?(): boolean;
  /** After an arrest in a race he starts it anew: gives his vehicle back from the pound or the yard, at once and for nothing. False = he does not get it. */
  freeVehicle?(): boolean;
}

/** The door to the physics for things the game moves itself (`src/player/body.ts`). */
export interface PlayerBody {
  /** Nothing opaque between two points: no house, hedge, trunk or bank. */
  sees(a: Vec3, b: Vec3): boolean;
  /** Nothing solid between two points at the height given. */
  walks(a: Vec3, b: Vec3): boolean;
  /** The floor nearest below a point a little above `y` (deck, stair, pavement, terrain); null = none in reach. */
  floorAt(x: number, z: number, y: number): number | null;
  /** A bridge, a house or a tree crown is over this point. */
  underRoof(p: Vec3): boolean;
  /** A solid box for a vehicle that the game drives; `dt` = seconds since the last call. null takes it away. */
  moveBox(id: string, box: MovingBox | null, dt: number): void;
}

/** Middle of the box, half its size, heading in radians. */
export interface MovingBox extends Vec3 {
  heading: number;
  hx: number;
  hy: number;
  hz: number;
  /** Solid for people only, not for cars: whoever moves it settles a touch with a car himself (a moved box has endless weight and would fling a car away). */
  soft?: boolean;
}

export interface CameraPose {
  x: number;
  y: number;
  z: number;
  /** Radians: 0 = north (−z), positive = left. */
  heading: number;
  /** Radians, positive looks up. */
  pitch: number;
  /** Vertical opening angle in degrees; default: as in the open world. */
  fov?: number;
}

/** Anything main.ts calls once per drawn frame. */
export interface Updatable {
  update(dt: number): void;
}
