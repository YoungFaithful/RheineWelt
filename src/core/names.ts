// The one switch for names. Every name of a business that a player can see goes through here.
// Streets, districts, stops, parks, waters, public buildings and the buildings of the Schloss are
// facts and keep their names.
//
// Default: invented names. A business shows the name the game's content invents (content/shops,
// content/places, content/jobs), or else its kind ("Bäckerei"); vehicles show invented makes and
// trams and buses carry no operator's name.
//
// Only a build made with VITE_NAMES=real shows the real names from the map data and of vehicles,
// as plain lettering, never a logo. Such a build is for private use.
//
// Kept nameless in every build: practices, parlours and schools. On the map the
// kinds in KEPT show their kind only; a caller can also say `keep: true`. Private houses never show.
// The kitchens of the special delivery have no real name in the data at all (tools/jobs/places.py).
//
// Hook for a private copy: call `usePrivateNames(list)` once, before the world loads
// (main.ts), with a list { id of the map entry (data.json `pois[].id`, e.g. "n1352890490") or of
// the shop file or `vehicle:<id of src/vehicles/kinds.ts>`: name }. The list has to come from a file that is ignored by Git and kept out of
// every build, like public/radio/private/ (vite.config.ts). Nothing calls it yet. It goes first.

let real = import.meta.env.VITE_NAMES === 'real';

/** Real names on or off; the build setting decides, tests switch it. */
export function useRealNames(on: boolean): void {
  real = on;
}

/** Kinds that show their kind only on the map. */
const KEPT = new Set(['doctors', 'physician', 'dentist', 'ice_cream', 'school', 'kindergarten', 'childcare']);

let own: Readonly<Record<string, string>> = {};

export function usePrivateNames(list: Readonly<Record<string, string>> | null): void {
  own = list ?? {};
}

export interface Business {
  id?: string;
  /** Kind as in the map data: `bakery`, `kiosk`, `pharmacy` … */
  type: string;
  /** The name the game's content gives it. */
  invented?: string;
  /** The name in the map data. */
  name?: string;
  /** True: never the real name. */
  keep?: boolean;
}

const KINDS: Record<string, string> = {
  bakery: 'Bäckerei', kiosk: 'Kiosk', beverages: 'Getränke', convenience: 'Lebensmittel', supermarket: 'Supermarkt', butcher: 'Metzgerei',
  greengrocer: 'Obst und Gemüse', chemist: 'Drogerie', florist: 'Blumen', clothes: 'Kleidung', shoes: 'Schuhe', books: 'Bücher', toys: 'Spielwaren',
  electronics: 'Elektronik', furniture: 'Möbel', hardware: 'Eisenwaren', optician: 'Optiker', jewelry: 'Schmuck', stationery: 'Schreibwaren',
  bicycle: 'Fahrräder', car: 'Autohaus', car_repair: 'Werkstatt', car_parts: 'Autoteile', fuel: 'Tankstelle', car_wash: 'Waschanlage',
  beauty: 'Kosmetik', hairdresser: 'Friseur', massage: 'Massage', tattoo: 'Tattoo', laundry: 'Wäscherei', dry_cleaning: 'Reinigung', tailor: 'Schneiderei',
  shoe_repair: 'Schuster', printing: 'Copyshop', travel_agency: 'Reisebüro', funeral_directors: 'Bestatter', hearing_aids: 'Hörakustiker',
  cafe: 'Café', restaurant: 'Restaurant', fast_food: 'Imbiss', biergarten: 'Biergarten', pub: 'Kneipe', bar: 'Bar', ice_cream: 'Eisdiele', nightclub: 'Disco',
  pharmacy: 'Apotheke', doctors: 'Arztpraxis', physician: 'Arztpraxis', dentist: 'Zahnarzt', physiotherapist: 'Physiotherapie', counselling: 'Beratung',
  hospital: 'Krankenhaus', clinic: 'Klinik', veterinary: 'Tierarzt',
  school: 'Schule', kindergarten: 'Kindergarten', childcare: 'Kinderbetreuung', prep_school: 'Nachhilfe', music_school: 'Musikunterricht', driving_school: 'Fahrschule',
  library: 'Bücherei', social_facility: 'Soziale Einrichtung', community_centre: 'Treffpunkt', dojo: 'Kampfsport',
  sports_centre: 'Sportanlage', sports_hall: 'Sporthalle', fitness_centre: 'Fitness', museum: 'Museum', castle: 'Schlossgebäude', farm: 'Alter Hof',
  place_of_worship: 'Kirche', theatre: 'Theater', cinema: 'Kino', stadium: 'Stadion', marina: 'Yachthafen', water_park: 'Schwimmbad', attraction: 'Ausflugsziel', industrial: 'Werk', hotel: 'Hotel', townhall: 'Rathaus', police: 'Polizei', fire_station: 'Feuerwehr',
  post_office: 'Post', bank: 'Bank', atm: 'Geldautomat', taxi: 'Taxi', lawyer: 'Anwalt', insurance: 'Versicherung', estate_agent: 'Immobilien', bus_station: 'Busbahnhof',
};

/** What a player reads for a business. */
export function businessName(b: Business): string {
  const fromMap = real && !b.keep && !KEPT.has(b.type) ? b.name : undefined;
  return (b.id !== undefined && own[b.id]) || fromMap || b.invented || KINDS[b.type] || 'Geschäft';
}

/** What a player reads for a vehicle: the owner's from his private list under `vehicle:<id>`, the real one, or its invented name. */
export const vehicleName = (id: string, invented: string, name?: string): string => own[`vehicle:${id}`] || (real && name) || invented;

/** Contacts in the phone whose nickname is a real person's name; the test is written out so that only a build with VITE_NAMES=real contains it. */
const NICKNAMES: Readonly<Record<string, string>> = import.meta.env.VITE_NAMES === 'real' ? { stevie: 'Stevie Wonder' } : {};

/** What a player reads for somebody who writes to him. */
export const contactName = (id: string, invented: string): string => own[`contact:${id}`] || (real && NICKNAMES[id]) || invented;

/** A line somebody says that names a real person, club or slogan, and the same line without. */
export const spoken = (named: string, plain: string): string => (real ? named : plain);

/** The company that runs trams and buses, as plain letters on them; never its emblem or lettering. Nothing in a build with invented names. */
export const operatorName = (): string => own['operator'] || (real ? 'Rheinbahn' : '');

/** Buildings that are sights, not businesses: named in every build. */
const SIGHTS = new Set(['Schloss Benrath', 'Orangerie', 'Schlosskapelle', 'Schlosshof Benrath', 'Östliches Torhaus']);
const PUBLIC_AREAS = new Set(['park', 'water', 'garden', 'orchard', 'square', 'district']);

/** Homes and schools never show a name. */
const PRIVATE = /^(house|detached|semidetached_house|apartments|residential|terrace|bungalow|school|kindergarten|school_ground)$/;

/** Also a sports hall or a ground that carries its school's name. */
const SCHOOLISH = /gymnasium|schule|kita\b|kindergarten|kindertages/i;

/** The name of a place from the map data. Homes and schools: null. With invented names also null for everything that may belong to somebody (clubs, companies, building projects). */
export function placeName(n: { kind: string; type?: string; name?: string }): string | null {
  if (!n.name) return null;
  if (n.kind === 'building' && n.type === 'train_station') return `Bahnhof ${n.name.replace(/^Düsseldorf-/, '')}`;
  if (n.kind === 'district' || (n.kind === 'building' && SIGHTS.has(n.name)) || (n.kind === 'area' && PUBLIC_AREAS.has(n.type ?? ''))) return n.name;
  if (!real || PRIVATE.test(n.type ?? '') || SCHOOLISH.test(n.name)) return null;
  return n.kind === 'building' || n.kind === 'area' ? n.name : null;
}
