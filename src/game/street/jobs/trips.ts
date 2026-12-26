// Who wants a taxi, and where to: from home to a shop, a doctor, the station, work, a pub; home from the Altstadt at
// night. Places are the real ones of the map, homes made-up doors of real streets (addresses.ts). Pure.
import { businessName, spoken } from '../../../core/names';
import { DESTINATIONS, destinationName } from './places';
import { addressFrom, atStreet, kerb, type Address, type Roads } from './addresses';

export interface Sky {
  night: boolean;
  wet: boolean;
}
type Why = 'shop' | 'hair' | 'doctor' | 'hospital' | 'station' | 'work' | 'pub' | 'food' | 'show' | 'sport' | 'sight' | 'hotel' | 'office' | 'uni' | 'home';
/** A place somebody wants to go to or comes from. */
export interface Place {
  id: string;
  name: string;
  x: number;
  z: number;
  why: Why;
  street?: string;
}

export interface Fare {
  pick: Address;
  to: Address;
  /** Of the destination. */
  id: string;
  people?: number;
  /** What he says getting in. */
  hello?: string;
}

const TYPES: Record<string, Why> = {
  supermarket: 'shop', bakery: 'shop', butcher: 'shop', florist: 'shop', shoes: 'shop', clothes: 'shop', toys: 'shop', books: 'shop', doityourself: 'shop', department_store: 'shop', furniture: 'shop', electronics: 'shop', chemist: 'shop', marketplace: 'shop',
  hairdresser: 'hair', doctors: 'doctor', dentist: 'doctor', pharmacy: 'doctor', optician: 'doctor', hospital: 'hospital', pub: 'pub', bar: 'pub', nightclub: 'pub', restaurant: 'food', theatre: 'show', cinema: 'show', stadium: 'sport', hotel: 'hotel', townhall: 'office', police: 'office',
  station: 'station', castle: 'sight', museum: 'sight', attraction: 'sight', water_park: 'sport', ice_rink: 'sport',
};
/** A works or a hall of a company: its name follows the names switch. */
const works = (name: string, invented: string): string => businessName({ type: 'industrial', name, invented });
/** Known to everybody, wanted from everywhere (world metres). */
const LANDMARKS: readonly Place[] = [
  { id: 'hbf', name: 'Hauptbahnhof', x: -5095, z: -7600, why: 'station' },
  { id: 'koe', name: 'Königsallee', x: -6062, z: -7847, why: 'shop' },
  { id: 'rheinturm', name: 'Rheinturm', x: -7326, z: -7442, why: 'sight' },
  { id: 'schloss-benrath', name: 'Schloss Benrath', x: 99, z: -888, why: 'sight' },
  { id: 'bahnhof-benrath', name: 'Bahnhof Benrath', x: 687, z: -1014, why: 'station' },
  { id: 'burgplatz', name: 'Altstadt, Burgplatz', x: -6558, z: -8417, why: 'pub' },
  { id: 'ratinger', name: 'Altstadt, Ratinger Straße', x: -6320, z: -8695, why: 'pub' },
  { id: 'medienhafen', name: 'Medienhafen, Neuer Zollhof', x: -7593, z: -7262, why: 'work' },
  { id: 'uni', name: 'Universität', x: -5186, z: -4340, why: 'uni' },
  { id: 'uniklinik', name: 'Uniklinik, Moorenstraße', x: -5425, z: -4941, why: 'hospital' },
  { id: 'landtag', name: 'Landtag', x: -7190, z: -7550, why: 'office' },
  { id: 'oper', name: 'Oper', x: -6180, z: -8464, why: 'show' },
  { id: 'stahl', get name() { return works('Stahlwerk, Königsberger Straße', 'Alte Werkshalle, Königsberger Straße'); }, x: -2747, z: -7203, why: 'work' },
  { id: 'henkel', get name() { return works('Henkel, Henkelstraße', 'Werkstor, Henkelstraße'); }, x: -1692, z: -2447, why: 'work' },
  { id: 'rheinmetall', get name() { return works('Rheinmetall, Derendorf', 'Fabriktor, Derendorf'); }, x: -5554, z: -11359, why: 'work' },
  { id: 'arena', name: 'Arena', x: -9293, z: -12489, why: 'sport' },
  { id: 'flughafen', name: 'Flughafen', x: -6753, z: -14128, why: 'station' },
];

const REASONS: Record<Why, readonly string[]> = {
  shop: ['Der Kühlschrank ist leer und die Schwiegermutter steht um sechs vor der Tür.', 'Die machen gleich zu, also Hacke!', 'Umtauschen. Den Bon hab ich natürlich nicht mehr.', spoken('Geiz ist geil, aber laufen tu ich nicht.', 'Sparen ist schön, aber laufen tu ich nicht.')],
  hair: [spoken('Einmal wie Beckham. Gucken Sie nicht so.', 'Einmal wie im Fernsehen. Gucken Sie nicht so.'), 'Dauerwelle. Kommt wieder, sagt meine Schwester.'],
  doctor: ['Ich hab’s im Rücken. Also sachte über die Schienen.', spoken('Zehn Euro Praxisgebühr, und dann noch Taxi. Danke, Ulla Schmidt.', 'Zehn Euro Praxisgebühr, und dann noch Taxi. Danke, Berlin.'), 'Krankenschein holen. Hust, hust.'],
  hospital: ['Besuch. Ich hab Weintrauben dabei, also keine Vollbremsung.', 'Meine Frau kriegt ein Kind! Fahren Sie, Mann!', 'Nur der Zeh. Sieht aber aus wie ’ne Aubergine.'],
  station: ['Ich bin spät dran, und der nächste ist auch schon ausgefallen.', 'Der Koffer wiegt mehr als ich. Gas!', 'Verpass ich den, sitz ich mit Tante Gerda fest.'],
  work: ['Ich bin seit zehn Minuten da. Hab ich dem Chef jedenfalls gesagt.', 'Schichtwechsel. Der Meister wartet schon mit der Stoppuhr.', 'Mein Wagen steht im Halteverbot. Also: stand.'],
  pub: ['Eine Runde Alt. Aus der einen werden immer acht.', 'Die Jungs sind schon beim dritten. Aufholen!', 'Mein Ex steht da hinterm Tresen. Ich seh doch gut aus, oder?'],
  food: ['Der Tisch war für vor zehn Minuten.', 'Erstes Date. Riech ich nach Kneipe?', 'Ich hab seit gestern nix gegessen. Drück drauf.'],
  show: ['Ich spiel da die Leiche. Ohne mich fängt’s nicht an.', 'Die Karten waren teurer als dein Taxi. Also los.', 'Kultur. Hat meine Frau bestellt.'],
  sport: [spoken('Fortuna! Auch in der Regionalliga.', 'Heimspiel! Auch in der Regionalliga.'), 'Anpfiff in ’ner Viertelstunde. Du weißt, was zu tun ist.'],
  sight: ['Einmal gucken wie die Touristen.', 'Heiratsantrag. Sagt sie Nein, fahren wir gleich weiter.'],
  hotel: ['Messe. Drei Tage Pumpen und Ventile. Bitte reden Sie nicht mit mir.', 'Ich will nur noch ins Bett. Allein, danke.'],
  office: ['Knöllchen bezahlen. Drei Stück. Reden wir nicht drüber.', 'Hartz-Antrag, Formular vier. Das Leben ist schön.'],
  uni: ['Klausur um Viertel nach. Gelernt wird im Taxi. Jetzt.', 'Zwölftes Semester. Heute geh ich mal hin.'],
  home: ['Und wenn meine Frau fragt: Wir kommen aus der Kirche.', 'Füße platt, Portemonnaie leer. Ab nach Hause.', 'Bei mir steht noch ein Döner im Kühlschrank. Hoff ich.', spoken('Schlafanzug, Harald Schmidt auf Video, fertig.', 'Schlafanzug, Spätfilm auf Video, fertig.')],
};
const NIGHT_HOME = ['Wenn mir schlecht wird, sag ich Bescheid. Vielleicht.', 'Isch hab nur zwei getrunken. Zwei Kästen.', 'Pssst. Nich’ so laut bremsen.', REASONS.home[0]!];
const LEAD = ['Einmal {x}.', '{x}, und zwar zügig.', '{x}, wenn’s geht heute noch.', 'Tach! {x}, bitte.', 'Ah, endlich. {x}.'];
const LEAD_NIGHT = ['’n Abend. {x}.', '{x}, und nicht über die Dörfer.', 'Einmal {x}, Meister.'];

/** Named places of the map that somebody drives to; the names go through the one switch for names. */
export function placesOf(tiles: readonly unknown[]): Place[] {
  const list: Place[] = DESTINATIONS.flatMap((d) => (TYPES[d.type] ? [{ id: d.id, name: destinationName(d), x: d.x, z: d.z, why: TYPES[d.type]! }] : []));
  const known = new Set(list.map((p) => p.id));
  for (const t of tiles) {
    for (const p of (t as { pois?: { id: string; type: string; name?: string; x: number; z: number; street?: string }[] }).pois ?? []) {
      const why = TYPES[p.type];
      if (!why || known.has(p.id) || !p.name || p.name.length > 28) continue;
      const name = businessName({ id: p.id, type: p.type, name: p.name });
      list.push({ id: p.id, name: p.street ? `${name}, ${p.street}` : name, x: p.x, z: p.z, why, ...(p.street && { street: p.street }) });
    }
  }
  return list;
}

const DAY: Partial<Record<Why, number>> = { shop: 5, hair: 1, doctor: 3, hospital: 1.5, food: 1, sport: 1, hotel: 1, office: 1.5, sight: 1, station: 1.5 };
const NIGHT: Partial<Record<Why, number>> = { pub: 5, food: 3, show: 1.5, hotel: 2, hospital: 0.5 };
/** Which of the landmarks are wanted by night, and by day. */
const FAMOUS: Record<'night' | 'day', readonly Why[]> = { night: ['pub', 'station', 'show'], day: ['station', 'shop', 'sight', 'work', 'uni', 'hospital', 'office', 'sport'] };
/** Metres as the crow flies, and how often: round the corner, across the quarter, across town. */
const BANDS = [{ near: 450, far: 1300, share: 0.45 }, { near: 1300, far: 3000, share: 0.37 }, { near: 3000, far: 6500, share: 0.18 }] as const;
/** How far off somebody waves; in the rain more people want a taxi, and one is nearer. */
const PICK = { near: 80, far: 420, wet: 260 };

const one = <T>(list: readonly T[], random: () => number): T => list[Math.floor(random() * list.length)]!;
function byWeight(shares: Partial<Record<Why, number>>, random: () => number): Why {
  const all = Object.entries(shares) as [Why, number][];
  let r = random() * all.reduce((n, [, w]) => n + w, 0);
  for (const [why, w] of all) if ((r -= w) <= 0) return why;
  return all[0]![0];
}
function bandOf(random: () => number): (typeof BANDS)[number] {
  let r = random();
  return BANDS.find((b) => (r -= b.share) <= 0) ?? BANDS[0];
}

export function helloOf(place: Pick<Place, 'name' | 'why'>, people: number, night: boolean, random: () => number): string {
  const lead = one(night ? LEAD_NIGHT : LEAD, random).replace('{x}', place.name);
  const reason = one(place.why === 'home' && night ? NIGHT_HOME : REASONS[place.why], random);
  return `„${people > 1 ? `Wir sind zu ${people === 2 ? 'zweit' : 'dritt'}. ` : ''}${lead} ${reason}“`;
}

/** A fare near `from`, not to where the last ones went (`been`). null = the town gives none just now. */
export function fareFrom(world: Roads, from: { x: number; z: number }, random: () => number, places: readonly Place[], been: readonly string[] = [], sky: Sky = { night: false, wet: false }): Fare | null {
  const b = world.bounds;
  const inside = (p: { x: number; z: number }): boolean => p.x > b.x0 + 60 && p.x < b.x1 - 60 && p.z > b.z0 + 60 && p.z < b.z1 - 60;
  const far = sky.wet ? PICK.wet : PICK.far;
  const doorOf = (a: { x: number; z: number }, p: Place): Address | null => {
    const at = atStreet(world, p); // a palace lies deep in its park
    const road = world.nearestRoad(at.x, at.z, { for: 'car', maxDistance: 60 });
    return road && kerb(world, a, road, p.name);
  };
  const r = random();
  const people = r < 0.7 ? 1 : r < 0.92 ? 2 : 3;
  const fare = (pick: Address, to: Address, id: string, why: Why): Fare => ({ pick, to, id, people, hello: helloOf({ name: to.label, why }, people, sky.night, random) });

  // somebody who stands before a shop or a pub and wants to go home
  if (random() < (sky.night ? 0.5 : 0.25)) {
    const whys: Why[] = sky.night ? ['pub', 'food', 'show'] : ['shop', 'doctor', 'hospital'];
    const near = [...LANDMARKS, ...places].filter((p) => {
      const d = Math.hypot(p.x - from.x, p.z - from.z);
      return whys.includes(p.why) && inside(p) && d > PICK.near && d < far;
    });
    for (let tries = 0; tries < 3 && near.length; tries++) {
      const pick = doorOf(from, near.splice(Math.floor(random() * near.length), 1)[0]!);
      if (!pick || pick.metres < PICK.near || pick.metres > 2 * far) continue;
      const band = bandOf(random);
      const to = addressFrom(world, pick, band.near, band.far * 1.2, random);
      if (to) return fare(pick, to, `home ${to.street}`, 'home');
    }
  }

  // from a yard or a square no way may lead on: then from the street beside it
  const pick = addressFrom(world, from, PICK.near, far, random) ?? addressFrom(world, atStreet(world, from), PICK.near, PICK.far, random);
  if (!pick) return null;
  for (let tries = 0; tries < 8; tries++) {
    const band = bandOf(random);
    const famous = random() < 0.35;
    const wanted = famous ? FAMOUS[sky.night ? 'night' : 'day'] : [byWeight(sky.night ? NIGHT : DAY, random)];
    const reach = (famous ? LANDMARKS : places).filter((p) => {
      const d = Math.hypot(p.x - pick.x, p.z - pick.z);
      return wanted.includes(p.why) && d > band.near && d < band.far && !been.includes(p.id) && inside(p);
    });
    if (!reach.length) continue;
    const p = one(reach, random);
    const to = doorOf(pick, p);
    // a way three times as long as the crow flies is a dead end of the map
    if (to && to.metres > 350 && to.metres < 3 * Math.hypot(p.x - pick.x, p.z - pick.z) + 200) return fare(pick, to, p.id, p.why);
  }
  return null;
}
