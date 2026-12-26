// What both maps know: the map data, the player, the symbols, the goals and the way-point with
// its route. It listens to the events; the radar and the map screen only read it.
import { businessName } from '../../core/names';
import { uncovered } from '../../core/explored';
import type { Events, GameEvents } from '../../core/events';
import type { RouteResult, WorldApi } from '../../core/types';
import { fromTiles, type MapData, type MapMark } from './data';
import type { Ground, RouteTrack } from './geometry';
import { COLORS, SYMBOLS, type SymbolKind } from './symbols';

export type Me = GameEvents['player.moved'];

/** The rest to walk after getting out may be this long for a car to count as arrived. */
const AT_DOOR = 25;
/** So close to the way-point, or to the end of its route, it is reached. */
const REACHED = { car: 14, foot: 7 } as const;

export class MapState {
  data: MapData | null = null;
  me: Me | null = null;
  waypoint: Ground | null = null;
  way: RouteTrack | null = null;
  private wayRoute: RouteResult | null = null;
  goalWay: RouteTrack | null = null;
  /** The course of the race that runs (`map.course`): drawn under the routes on both maps. */
  course: { x: number; z: number }[] | null = null;
  /** The legs of the course beyond the next point, nearest first, for the small map. */
  legs: { x: number; z: number }[][] = [];
  /** The rivals of the race that runs, for the small map. */
  field: NonNullable<GameEvents['race.field']['rivals']> = [];
  /** He is in a road tunnel. */
  underground = false;
  /** People and shops of the game. */
  private people: MapMark[] = [];
  /** Counts up with every change that must be drawn even when the player stands still. */
  version = 0;

  constructor(
    private events: Events,
    private world: WorldApi,
  ) {
    events.on('area.ready', () => (this.data = fromTiles(world.mapTiles, world.bounds)));
    events.on('map.marks', ({ marks }) => {
      this.people = marks.map((m) => ({ id: m.id, kind: m.kind === 'race' && m.type && m.type in SYMBOLS ? (m.type as SymbolKind) : m.kind, x: m.x, z: m.z, label: m.kind === 'shop' ? businessName({ id: m.id, type: m.type ?? '', invented: m.name }) : m.name, ...(m.star && { star: true }) }));
      this.version++;
    });
    events.on('route.changed', ({ id, track, route }) => {
      if (id === 'goal') this.goalWay = track;
      else {
        this.way = track;
        this.wayRoute = route;
      }
      this.version++;
    });
    events.on('map.course', ({ points }) => {
      this.course = points;
      this.version++;
    });
    events.on('map.legs', ({ legs }) => {
      this.legs = legs ?? [];
      this.version++;
    });
    events.on('race.field', ({ rivals }) => (this.field = rivals ?? []));
    events.on('player.moved', (p) => this.moved(p));
  }

  /** The way there comes with `route.changed` (src/world/routing/navigation.ts), before this returns. */
  setWaypoint(p: Ground | null): void {
    this.waypoint = p && { x: p.x, z: p.z };
    this.events.emit('waypoint.changed', { target: this.waypoint });
    this.version++;
  }

  private moved(p: Me): void {
    this.me = p;
    this.underground = this.world.roadAt(p.x, p.floor ?? p.y, p.z)?.tunnel === true;
    const { waypoint, wayRoute } = this;
    if (!waypoint) return;
    const near = (q: Ground): boolean => Math.hypot(q.x - p.x, q.z - p.z) < REACHED[p.mode];
    // a car stops at the road; so does a walker when the way-point lies in a house beside it
    const end = wayRoute && wayRoute.endGap < AT_DOOR ? wayRoute.points[wayRoute.points.length - 1] : null;
    if (near(waypoint) || (end && near(end))) {
      this.setWaypoint(null);
      this.events.emit('toast', { text: 'Wegpunkt erreicht' });
    }
  }

  /** Routes to draw, bottom to top. */
  routes(): { id: 'goal' | 'way'; track: RouteTrack; color: string }[] {
    const out: ReturnType<MapState['routes']> = [];
    if (this.goalWay) out.push({ id: 'goal', track: this.goalWay, color: COLORS.goal });
    if (this.waypoint && this.way) out.push({ id: 'way', track: this.way, color: COLORS.way });
    return out;
  }

  /** What the game puts on the map, the most important first. */
  marks(): MapMark[] {
    const out: MapMark[] = [];
    if (this.waypoint) out.push({ id: 'way', kind: 'way', ...this.waypoint, label: 'Wegpunkt' });
    if (this.goalWay?.points.length) {
      const end = this.goalWay.points[this.goalWay.points.length - 1]!;
      out.push({ id: 'goal', kind: 'goal', x: end.x, z: end.z, label: this.course ? 'Nächster Punkt' : 'Ziel' });
    }
    if (this.me?.mode === 'foot') out.push({ id: 'car', kind: 'car', x: this.me.car.x, z: this.me.car.z, label: 'Dein Auto' });
    return out.concat(this.people.filter((m) => uncovered(m.x, m.z)));
  }
}

/** Metres for people: 85 m, 640 m, 1,2 km. */
export const metres = (m: number): string => (m < 995 ? `${Math.max(5, Math.round(m / 5) * 5)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);

/** Draws a route in the current transform: dark edge, strong colour; what is walked after getting out, or over open ground, is dashed. */
export function strokeRoute(g: CanvasRenderingContext2D, pieces: readonly { points: readonly { x: number; y: number }[]; dashed: boolean }[], color: string, width: number): void {
  g.lineJoin = 'round';
  for (const [stroke, w] of [[COLORS.rim, width + 3], [color, width]] as const) {
    g.strokeStyle = stroke;
    for (const { points, dashed } of pieces) {
      g.lineWidth = dashed ? w * 0.8 : w;
      g.lineCap = dashed && stroke === color ? 'butt' : 'round';
      g.setLineDash(dashed && stroke === color ? [width * 1.3, width] : []);
      g.beginPath();
      points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.stroke();
    }
  }
  g.setLineDash([]);
}
