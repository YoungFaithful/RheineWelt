// Where a new game begins: the region's `startPlace`, or one of its `otherStarts` (content/game.json) when the world
// on this computer has no ground there (the start set is four tiles) or the address asks for it: `?start=<id>`.
import type { Content } from './content';
import type { XZ } from './coords';
import type { GameConfig, Manifest, StartDef } from './types';

/** Is there a tile under this place? */
export const groundIn = (m: Pick<Manifest, 'tiles' | 'tileSize'>) => (p: XZ): boolean =>
  m.tiles.some((t) => p.x >= t.x0 && p.x < t.x0 + m.tileSize && p.z >= t.z0 && p.z < t.z0 + m.tileSize);

function withStart(c: GameConfig, s: StartDef): GameConfig {
  const { welcome: _w, besideRace: _b, ...rest } = c;
  return {
    ...rest,
    startPlace: s.startPlace,
    vehicles: c.vehicles.map((v, i) => (i ? v : { ...v, place: s.vehiclePlace })),
    ...(s.welcome !== undefined && { welcome: s.welcome }),
    ...(s.besideRace && { besideRace: true }),
  };
}

/** Settles the start before the world loads. Without any that fits, the region's own stays. */
export function chooseStart(content: Content, there: (p: XZ) => boolean, wanted: string | null = null): void {
  const { config } = content;
  const others = config.otherStarts ?? [];
  const asked = others.find((s) => s.id === wanted);
  const stands = (place: string, car: string | undefined): boolean => there(content.place(place)) && (!car || there(content.place(car)));
  if (asked && stands(asked.startPlace, asked.vehiclePlace)) content.config = withStart(config, asked);
  else if (!stands(config.startPlace, config.vehicles[0]?.place)) {
    const other = others.find((s) => stands(s.startPlace, s.vehiclePlace));
    if (other) content.config = withStart(config, other);
  }
}

/** The place every game began at before there was a choice; saves from then know the country round it. */
export const firstHome = (content: Content): XZ => content.place(content.config.otherStarts?.[0]?.startPlace ?? content.config.startPlace);
