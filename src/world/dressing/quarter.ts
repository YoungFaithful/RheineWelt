// How kept a spot of the town is, for weeds and graffiti: rough where goods and trains go, swept on the Kö. Pure.
import { RingIndex } from '../lines';
import type { Site, SiteTile } from './site';

/** The show streets, by name: hardly a weed, no paint. */
const SWEPT = /^(Königsallee|Kö-Bogen|Bolkerstraße|Flinger Straße|Kurze Straße|Mertensgasse|Rheinstraße|Marktstraße|Marktplatz|Burgplatz|Schadowstraße|Schadowplatz|Heinrich-Heine-Allee|Hunsrückenstraße|Andreasstraße|Mutter-Ey-Straße|Grabbeplatz|Corneliusplatz|Benrather Schloßallee|Schloßallee)$/;
const ROUGH = /^(industrial|railway_land|construction)$/;

export interface Quarter {
  /** 0 = swept, 1 = a side street, up to 2 = rail and industry. */
  at(x: number, z: number): number;
  rough(x: number, z: number): boolean;
}

export function quarterOf(site: Site, tiles: readonly SiteTile[]): Quarter {
  const works = new RingIndex(tiles.flatMap((t) => (t.areas ?? []).filter((a) => ROUGH.test(a.kind) && a.rings[0]).map((a) => a.rings[0]!)));
  // squares of 16 m share an answer: thousands of tufts ask
  const known = new Map<number, number>();
  const rough = (x: number, z: number): boolean => works.has(x, z);
  const work = (x: number, z: number): number => {
    const way = site.ways.nearest(x, z, 28)?.road;
    if (way?.name && SWEPT.test(way.name)) return 0.06;
    if (rough(x, z)) return 1.8;
    const street = site.streets.nearest(x, z, 28)?.road.class;
    return !street ? 1.1 : /^(residential|living_street|unclassified)/.test(street) ? 1.1 : /^tertiary/.test(street) ? 0.85 : 0.65;
  };
  return {
    rough,
    at(x, z) {
      const key = Math.floor(x / 16) * 100003 + Math.floor(z / 16);
      let v = known.get(key);
      if (v === undefined) known.set(key, (v = work((Math.floor(x / 16) + 0.5) * 16, (Math.floor(z / 16) + 0.5) * 16)));
      return v;
    },
  };
}
