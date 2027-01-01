// The free-roam game's fixed data: what vehicles cost, who sells them and where, where the garage is.
// Pure numbers and texts. Positions are world metres from the open map data (shops as mapped in
// OpenStreetMap); the names are ours in every build, after the street, not the businesses' own.
import { KINDS, kindOf, type VehicleKind } from '../../vehicles/kinds';
import { newCar } from '../../vehicles/new-cars';

/** Euros; null = no dealer has it. A car that is not in the list is priced by its engine (`priceOf`). */
const PRICES: Record<string, number | null> = {
  bicycle: 180,
  bmx: 260,
  moped: 950,
  moped_tuned: 1600,
  motorbike: 6900,
  saloon_diesel: 2400,
  hatch: 3900,
  saloon_80s: 5200,
  estate: 6500,
  hatch_2000: 7900,
  estate_camper: 8900,
  saloon_1997: 9400,
  van: 8900,
  offroad: 17500,
  sport: 32000,
  hatch_small: 1900,
  coupe_70s: 7200,
  mini_retro: 16900,
  hatch_turbo: 25900,
  hatch_gti: 12900,
  muscle_v8: 33900,
  estate_w8: 36900,
  saloon_90s: 21900,
  sport_italian: 98000,
  gullwing: 190000,
  small_sixties: null,
  patrol_70s: null,
  coupe_six: 56900,
  suv_turbo: 119000,
  saloon_v8: 62000,
  gt_track: 84000,
  wedge_v10: 105000,
  gt_sixties: 135000,
  flat_twelve: 165000,
  proto_silver: 240000,
  proto_hybrid_v8: 390000,
  proto_hybrid_v6: 440000,
  proto_hybrid_v4: 460000,
  // sold until version 131; whoever has one keeps it
  roadster: null,
  rally_awd: null,
  coupe_v6: null,
  coupe_biturbo: null,
};
/** What a car nobody sells is worth, for mending and tuning. */
const WORTH: Record<string, number> = { roadster: 11500, coupe_biturbo: 29900, rally_awd: 34900, coupe_v6: 36900, small_sixties: 14000, patrol_70s: 26000 };

/** What the career has to bring before a dealer hands a car over: a level that is open, or the finale won. */
const NEEDS: Record<string, { level: number } | 'finale'> = { gt_sixties: { level: 4 }, flat_twelve: { level: 4 }, sport_italian: { level: 4 }, gullwing: { level: 4 }, proto_silver: 'finale', proto_hybrid_v4: 'finale', proto_hybrid_v6: 'finale', proto_hybrid_v8: 'finale' };

/** Why he does not get it yet, for the dealer's list; null = he does. Without a career nothing is held back. */
export function heldBack(k: VehicleKind, stand: { level: number; champion: boolean } | null): string | null {
  const need = NEEDS[k.id];
  if (!need || !stand) return null;
  if (need === 'finale') return stand.champion ? null : 'erst nach dem Finale';
  return stand.level >= need.level ? null : `erst ab Level ${need.level}`;
}

/** One line for the dealer's list. */
const WORDS: Record<string, string> = {
  bicycle: 'Drei Gänge, Klingel, Gepäckträger',
  bmx: 'Springt über alles, was niedrig ist',
  moped: '50 Kubik, läuft 45',
  moped_tuned: 'Offiziell auch 45',
  motorbike: 'Schnell, leicht, wirft dich ab',
  saloon_diesel: 'Die alte Taxe. Läuft ewig, aber nicht schnell',
  hatch: 'Klein, sparsam, Frontantrieb',
  saloon_80s: 'Heckantrieb, sechs Zylinder, geht quer',
  estate: 'Der Kombi. Allrad, brav',
  estate_camper: 'Der Kombi mit Dachzelt. Überall zu Hause',
  hatch_2000: 'Baujahr 2000. Turbo, Frontantrieb, der erste richtige Schritt',
  saloon_1997: 'Baujahr 1997. Große Limousine, silbern, ruhig, frisst Kilometer',
  van: 'Viel Platz, wenig Eile',
  offroad: 'Hoch, schwer, kommt überall durch',
  sport: 'Heckantrieb, 250 Spitze',
  suv_turbo: 'Zweieinhalb Tonnen, 265 Spitze',
  gt_track: 'Heckmotor, fester Flügel, über 300',
  roadster: 'Offen, leicht, Heckantrieb. Mehr braucht keiner',
  mini_retro: 'Klein, weißes Dach, flinker als er aussieht',
  hatch_turbo: 'Der schnelle Kompakte. Turbo, Frontantrieb',
  coupe_biturbo: 'Gebraucht, zwei Turbos, großer Flügel',
  muscle_v8: 'Acht Zylinder aus Amerika. Geradeaus stark',
  rally_awd: 'Allrad, Hutze, Heckflügel. Klebt auch im Regen',
  coupe_v6: 'Lange Haube, sechs Zylinder, geht gern quer',
  coupe_six: 'Reihensechser, vier Endrohre',
  saloon_v8: 'Die große Limousine mit Kompressor. 280 und Ledersitze',
  wedge_v10: 'Flach, breit, zehn Zylinder. Über 310',
  proto_silver: 'Offen, 980 Kilo, 330 Spitze. Klebt, je schneller, desto mehr',
  proto_hybrid_v4: 'Baujahr 2015, frag nicht. Beim Bremsen lädt er, beim Gasgeben schiebt der Strom vorne mit',
  proto_hybrid_v6: 'Baujahr 2016, frag nicht. Strom an allen vier Rädern. Am stärksten, am schnellsten leer',
  proto_hybrid_v8: 'Baujahr 2023, frag gar nicht. Acht Zylinder und ein kleiner Motor mit Akku, der lange hält',
  flat_twelve: '1970. Zwölf Zylinder im Nacken, 350 Spitze, nichts für Anfänger',
  hatch_small: 'Der billigste. 50 PS, vier Räder, ein Radio',
  coupe_70s: 'Baujahr 1972. Flach, leicht, Heckantrieb, kommt gern quer',
  hatch_gti: 'Leicht, eckig, Frontantrieb. Dreht, bis einer weint',
  saloon_90s: 'Sechs Zylinder, Frontantrieb. Für die linke Spur gemacht',
  estate_w8: 'Kombi mit acht Zylindern und Allrad. Sieht keiner kommen',
  sport_italian: 'Rot, Motor hinter den Sitzen, fast 300. Bitte nicht im Regen',
  gullwing: 'Baujahr 1954. Die Türen gehen nach oben auf, der Preis auch',
  small_sixties: 'Rund, cremefarben, Motor hinten. Läuft und läuft',
  patrol_70s: 'Alter Streifenwagen aus Amerika. Acht Zylinder, Bremsen eher nicht',
  gt_sixties: 'Gut einen Meter hoch, acht Zylinder, verzeiht trotzdem viel',
};

export type DealerSign = 'car' | 'bike';

export interface Dealer {
  id: string;
  name: string;
  sign: DealerSign;
  /** Where the shop is mapped; the game looks for the road beside it. */
  x: number;
  z: number;
  /** Line under the title of its list. */
  note: string;
  /** Mends vehicles for money. */
  repairs: boolean;
}

export const DEALERS: readonly Dealer[] = [
  { id: 'autoservice-schwarzer-weg', name: 'Autoservice Schwarzer Weg', sign: 'car', x: 1193.9, z: -424.8, note: '„Alles geprüft. Von mir.“', repairs: true },
  { id: 'zweirad-hildener-strasse', name: 'Zweiradladen Hildener Straße', sign: 'bike', x: 539.9, z: -900.5, note: '„Probefahrt nur mit Pfand.“', repairs: true },
  { id: 'zweirad-sophienstrasse', name: 'Zweiradkeller Sophienstraße', sign: 'bike', x: -340.1, z: -1110.6, note: '„Luft ist umsonst.“', repairs: true },
  { id: 'zweirad-urdenbach', name: 'Radstube Gänsestraße', sign: 'bike', x: -343, z: 720.4, note: '„Klingeln kostet extra.“', repairs: true },
  { id: 'zweirad-garath', name: 'Speichenwerk Garath', sign: 'bike', x: 1798.2, z: 1240.6, note: '„Alles da, außer Geduld.“', repairs: true },
];

/** The tuning workshop. The first spot inside the loaded world is used. */
export const TUNER = { id: 'dennis-kfz', name: 'Dennis KfZ', note: '„Eintragen lassen kannst du später.“', spots: [[-1418.8, -1603.3], [709.9, -1050.8]] } as const;

/** Where bought vehicles wait: a real garage at the Silcherstraße, x and z its middle. `drive`: on the drive before its door, where a vehicle comes out, looking to the street. */
export const GARAGE = { id: 'garage', name: 'Deine Garage', x: 581, z: -324, drive: { x: 588.6, z: -324.1, heading: -Math.PI / 2 } } as const;

/** What a new game starts with. */
export const START = { money: 500, vehicle: 'estate', vehicleId: 'auto-1' } as const;

export const sellsAt = (d: Dealer, k: VehicleKind): boolean => (d.sign === 'bike' ? k.group === 'cycle' || k.group === 'motorbike' : k.group === 'car' || k.id === 'van' || !!newCar(k.id));

/** Euros; null = not for sale anywhere. */
export function priceOf(k: VehicleKind): number | null {
  const fixed = k.id in PRICES ? PRICES[k.id] : newCar(k.id)?.price;
  if (fixed !== undefined) return fixed;
  if (k.group !== 'car') return null;
  // by the engine: 100 kW at the wheels is a 25,000 € car, 250 kW one for about 100,000 €
  const kw = k.profile.power / 1000;
  return Math.round((25 * kw ** 1.5) / 100) * 100;
}

/** Euros it is worth, whether a dealer has it or not. */
export const worthOf = (k: VehicleKind): number => priceOf(k) ?? WORTH[k.id] ?? 5000;

/** Can be in his garage: what a dealer has or once had. */
export const ownable = (id: string): boolean => KINDS.has(id) && (priceOf(kindOf(id)) !== null || id in WORTH);

export const wordsOf = (k: VehicleKind): string => WORDS[k.id] ?? newCar(k.id)?.words ?? `${Math.round((k.profile.maxSpeed * 3.6) / 5) * 5} km/h Spitze, ${k.profile.driven === 'all' ? 'Allrad' : k.profile.driven === 'rear' ? 'Heckantrieb' : 'Frontantrieb'}`;

/** On a dealer's list: a real name says its maker itself, an invented one gets the invented maker in front. */
export const labelOf = (k: VehicleKind): string => (k.name !== k.profile.name || k.name.startsWith(k.maker) ? k.name : `${k.maker} ${k.name}`);

/** What a dealer has, cheapest first. */
export function stockOf(d: Dealer): { kind: VehicleKind; euros: number }[] {
  const list: { kind: VehicleKind; euros: number }[] = [];
  for (const kind of KINDS.values()) {
    const euros = priceOf(kind);
    if (euros !== null && sellsAt(d, kind)) list.push({ kind, euros });
  }
  return list.sort((a, b) => a.euros - b.euros);
}

/** Euros for mending a vehicle with this much health left (0..1): at most a tenth of its price, at least a tenner. */
export function repairPrice(k: VehicleKind, health: number): number {
  const worth = worthOf(k);
  return health >= 0.995 ? 0 : Math.max(10, Math.round((worth * 0.1 * (1 - health)) / 5) * 5);
}

/** The id of the one vehicle of a kind that the player owns. */
export const ownedId = (kind: string): string => (kind === START.vehicle ? START.vehicleId : `own-${kind}`);
