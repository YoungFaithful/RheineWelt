// The jobs of the getaway driver: where the van stands, where the crew goes in, which quarters they live in, and
// the yards that take the van. Streets are real, without house numbers; the victims are invented (src/core/names.ts:
// only the museum has a real name, in a build with VITE_NAMES=real). Street positions read from the open map,
// (c) OpenStreetMap contributors, ODbL 1.0.
import { businessName } from '../../../core/names';

export interface Spot {
  /** On this street, at the point nearest to x, z; null = on whatever road is nearest (the way into a yard has no name). */
  street: string | null;
  x: number;
  z: number;
}

export const YARDS = {
  benrath: { name: 'Schrottplatz an der Paulsmühle', street: 'Cäcilie-Beuken-Straße', x: 700, z: -1141 },
  reisholz: { name: 'Schrotthandel an der Bamberger Straße', street: null, x: 257, z: -1957 },
  oberbilk: { name: 'Schrottplatz Im Liefeld', street: 'Karl-Geusen-Straße', x: -3585, z: -6302 },
} as const satisfies Record<string, Spot & { name: string }>;

export interface Home extends Spot {
  street: string;
  quarter: string;
  /** Who takes the van afterwards. */
  yard: keyof typeof YARDS;
}

export const HOMES = {
  hassels: { quarter: 'Hassels-Nord', street: 'Potsdamer Straße', x: -510, z: -3391, yard: 'reisholz' },
  garath: { quarter: 'Garath', street: 'Emil-Barth-Straße', x: 1783, z: 1312, yard: 'benrath' },
  eller: { quarter: 'Eller', street: 'Jägerstraße', x: -1997, z: -5733, yard: 'oberbilk' },
  oberbilk: { quarter: 'Oberbilk', street: 'Linienstraße', x: -4794, z: -6817, yard: 'oberbilk' },
} as const satisfies Record<string, Home>;
export type HomeId = keyof typeof HOMES;

export interface Heist {
  id: string;
  /** What stands on the panel and on the map. */
  name: string;
  /** One line that can announce the job (a call, a message). */
  teaser: string;
  /** Who is robbed; a function, because the names switch decides late. */
  victim(): string;
  start: Spot & { street: string };
  target: Spot;
  /** Seconds they are inside. */
  inside: number;
  /** How big the job is beside the others: the biggest pays as much as RACES_WORTH won races of the level (getaway.ts, `payOf`). */
  pay: number;
  homes: readonly HomeId[];
}

/** Won races of the career's level that the biggest job pays, driven clean: a run takes a quarter of an hour and more. */
export const RACES_WORTH = 2;

/** One without ground in the loaded world is left out by itself and is there as soon as its tiles are. */
export const HEISTS: readonly Heist[] = [
  {
    id: 'flucht-meliesallee', name: 'Meliesallee', victim: () => 'Kunsthandel van Kettel',
    teaser: 'Fahrer gesucht, Nördlinger Straße. Der Van hat dunkle Scheiben. Mehr musst du nicht wissen.',
    start: { street: 'Nördlinger Straße', x: -412, z: -1408 }, target: { street: 'Meliesallee', x: -400, z: -935 },
    inside: 45, pay: 700, homes: ['hassels', 'garath', 'eller', 'oberbilk'],
  },
  {
    id: 'flucht-koe', name: 'Königsallee', victim: () => 'Juwelier Goldammer',
    teaser: 'Kleiner Einkaufsbummel auf der Kö. Wir brauchen einen, der den Motor laufen lässt.',
    start: { street: 'Luisenstraße', x: -5588, z: -7290 }, target: { street: 'Königsallee', x: -6087, z: -7622 },
    inside: 55, pay: 1500, homes: ['oberbilk', 'eller', 'hassels', 'garath'],
  },
  {
    id: 'flucht-kunstpalast', name: 'Ehrenhof', victim: () => businessName({ type: 'museum', name: 'Kunstpalast', invented: 'Museum Rheinhof' }),
    teaser: 'Interesse an Kunst? Eintritt frei, du bleibst im Wagen.',
    start: { street: 'Inselstraße', x: -6278, z: -9131 }, target: { street: 'Ehrenhof', x: -6481, z: -9225 },
    inside: 65, pay: 2200, homes: ['oberbilk', 'eller', 'garath'],
  },
];
