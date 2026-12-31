// Loads and checks the data files in content/ and in the content/ of the region
// (docs/contracts/content.md). Places get their spawn point in world coordinates here.
import { FileCheck, isLatLon } from './check';
import { compassToHeading, latLonToWorld } from './coords';
import type { BalanceDef, BarrierDef, GameConfig, GoodDef, GoodKind, PersonDef, PickupDef, Place, PlaceDef, ShopDef } from './types';

export interface Content {
  config: GameConfig;
  places: Map<string, Place>;
  people: Map<string, PersonDef>;
  items: Map<string, GoodDef>;
  shops: Map<string, ShopDef>;
  pickups: PickupDef[];
  balance: BalanceDef;
  /** Invisible barriers for the car. */
  barriers: BarrierDef[];
  place(id: string): Place;
  person(id: string): PersonDef;
  item(id: string): GoodDef;
}

export interface RawContent extends Pick<Content, 'config' | 'pickups' | 'balance' | 'barriers'> {
  places: PlaceDef[];
  people: PersonDef[];
  items: GoodDef[];
  shops: ShopDef[];
}

const KINDS: GoodKind[] = ['consumable', 'empties', 'gear', 'tool', 'clothing', 'ticket', 'key', 'gift', 'den', 'trophy'];

/** Builds the registry and throws one error listing everything that does not fit together. */
export function buildContent(raw: RawContent, found: string[] = []): Content {
  const problems = [...found];
  const places = new Map<string, Place>();
  const check = (folder: string, d: { id?: string }): FileCheck => {
    const c = new FileCheck(`content/${folder}/${d?.id ?? '(no id)'}.json`, d, problems);
    c.text('id');
    return c;
  };
  for (const p of raw.places) {
    const c = check('places', p);
    c.text('name');
    c.latLon('label');
    c.latLon('spawn');
    c.number('facing');
    c.number('tilt', { required: false, min: -20, max: 60 });
    c.oneOf('prop', ['bakery'], false);
    c.done();
    if (!p?.id || !isLatLon(p.spawn)) continue;
    const w = latLonToWorld(p.spawn[0], p.spawn[1]);
    places.set(p.id, { ...p, x: w.x, z: w.z, heading: compassToHeading(p.facing ?? 0) });
  }
  const byId = <T extends { id: string }>(list: T[]): Map<string, T> => new Map(list.filter((d) => d?.id).map((d) => [d.id, d]));
  const people = byId(raw.people);
  const items = byId(raw.items);
  const shops = byId(raw.shops);

  // ---------------------------------------------------------------- game.json, people
  const game = new FileCheck('content/game.json', raw.config, problems);
  game.ref('startPlace', 'place', places);
  for (const v of game.parts('vehicles')) {
    v.text('id');
    v.text('name');
    v.ref('place', 'place', places);
    v.text('model', false);
    v.done();
  }
  game.text('welcome', false);
  game.allow('besideRace', 'titleView');
  for (const s of game.parts('otherStarts', false)) {
    s.text('id');
    s.ref('startPlace', 'place', places);
    s.ref('vehiclePlace', 'place', places);
    s.text('welcome', false);
    s.text('intro', false);
    s.allow('besideRace');
    s.done();
  }
  game.done();
  for (const p of raw.people) {
    const c = check('people', p);
    c.text('name');
    c.ref('place', 'place', places);
    c.text('model', false);
    c.text('color', false);
    c.texts('smalltalk', false);
    c.allow('schedule', 'group', 'talkByLevel');
    c.done();
  }

  // ---------------------------------------------------------------- balance, things
  const b = new FileCheck('content/balance.json', raw.balance, problems);
  b.euros('startMoney', true);
  b.number('sellFactor', { min: 0, max: 0.6 });
  b.number('maxRunFactor', { min: 1 });
  b.number('stackLimit', { min: 1, whole: true });
  b.number('emptiesLimit', { min: 0, whole: true });
  const crash = b.part('crash', true);
  for (const k of ['repairBase', 'repairPerPoint', 'towing', 'tyre', 'fine']) crash?.number(k, { min: 0 });
  crash?.done();
  b.allow('ruf', 'aerger', 'pursuit', 'fines', 'pusteEnabled', 'clock');
  b.done();

  for (const i of raw.items) {
    const c = check('items', i);
    c.text('name');
    c.text('plural', false);
    c.text('info');
    c.oneOf('kind', KINDS);
    c.euros('price');
    c.euros('sellPrice');
    const e = c.part('effect');
    e?.number('runFactor', { required: false, min: 1 });
    e?.number('seconds', { required: false, min: 1 });
    e?.number('emptiesLimit', { required: false, min: 0, whole: true });
    e?.allow('puste', 'aerger');
    e?.done();
    if (i.kind === 'consumable' && i.effect?.runFactor && !i.effect.seconds) c.fail('effect.seconds', 'is missing: a thing that is used up needs a duration');
    c.ref('leaves', 'item', items, false);
    const g = c.part('gives');
    g?.ref('item', 'item', items);
    g?.number('count', { min: 1, whole: true });
    g?.done();
    c.done();
  }

  // ---------------------------------------------------------------- shops
  const cheapest = new Map<string, number>();
  const keepers = new Set<string>();
  for (const s of raw.shops) {
    const c = check('shops', s);
    c.text('name');
    c.ref('keeper', 'person', people);
    if (keepers.has(s.keeper)) c.fail('keeper', `"${s.keeper}" already has another shop`);
    keepers.add(s.keeper);
    c.texts('greeting', false);
    c.parts('sells').forEach((r, n) => {
      r.ref('item', 'item', items);
      r.euros('price');
      r.done();
      const entry = s.sells[n];
      const price = entry?.price ?? items.get(entry?.item ?? '')?.price;
      if (entry && items.has(entry.item)) {
        if (price === undefined) r.fail('price', `is missing here and in content/items/${entry.item}.json`);
        else cheapest.set(entry.item, Math.min(price, cheapest.get(entry.item) ?? Infinity));
      }
    });
    for (const id of c.list('buys', false)) {
      const kind = typeof id === 'string' && id.startsWith('kind:') ? id.slice(5) : null;
      if (kind !== null ? !KINDS.includes(kind as GoodKind) : typeof id !== 'string' || !items.has(id)) c.fail('buys', `unknown item ${JSON.stringify(id)}`);
      else if (kind === null && items.get(id as string)?.sellPrice === undefined) c.fail('buys', `content/items/${String(id)}.json has no "sellPrice"`);
    }
    c.allow('hours');
    c.done();
  }
  for (const i of items.values()) {
    const buy = cheapest.get(i.id);
    if (buy !== undefined && i.sellPrice !== undefined && i.sellPrice > buy * 0.6 + 1e-9) {
      problems.push(`content/items/${i.id}.json, field "sellPrice": ${i.sellPrice} is more than 60 % of the cheapest price in the shops (${buy}); that would be a money machine`);
    }
  }

  // ---------------------------------------------------------------- pick-ups, barriers
  for (const p of raw.pickups) {
    const c = check('pickups', p);
    c.ref('item', 'item', items);
    c.list('spots').forEach((s, i) => {
      if (!isLatLon(s)) c.fail(`spots[${i}]`, `must be [latitude, longitude], but is ${JSON.stringify(s)}`);
    });
    c.number('maxActive', { min: 1, whole: true });
    c.number('refillSeconds', { min: 1 });
    c.number('refillDistance', { min: 0 });
    c.text('model', false);
    c.done();
  }
  const barrierIds = new Set<string>();
  for (const w of raw.barriers) {
    if (!w.id || barrierIds.has(w.id)) problems.push(`content/barriers.json, barrier ${w.id ?? '?'}: needs an id of its own`);
    barrierIds.add(w.id);
    if (!Array.isArray(w.points) || w.points.length < 2 || !w.points.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) {
      problems.push(`content/barriers.json, barrier ${w.id ?? '?'}: needs at least two points [x, z]`);
    }
  }
  if (problems.length) throw new Error(`content does not fit together:\n- ${[...new Set(problems)].join('\n- ')}`);

  const get = <T>(map: Map<string, T>, kind: string, id: string): T => {
    const v = map.get(id);
    if (!v) throw new Error(`unknown ${kind} "${id}"`);
    return v;
  };
  return {
    ...raw,
    places,
    people,
    items,
    shops,
    place: (id) => get(places, 'place', id),
    person: (id) => get(people, 'person', id),
    item: (id) => get(items, 'item', id),
  };
}

/** Reads the content files of the engine and of the region at build time (Vite). */
export function loadContent(): Content {
  const found: string[] = [];
  const all = <T>(files: Record<string, unknown>): T[] =>
    Object.keys(files)
      .sort()
      .map((path) => {
        const d = files[path] as { id?: string };
        const name = path.split('/').pop()!.replace('.json', '');
        if (d?.id !== name) found.push(`${path.slice(1)}, field "id": must be the same as the file name ("${name}"), but is ${JSON.stringify(d?.id)}`);
        return d as T;
      });
  const one = <T>(files: Record<string, unknown>): T => Object.values(files)[0] as T;
  try {
    return buildContent(
      {
        config: one<GameConfig>(import.meta.glob('@region/content/game.json', { eager: true, import: 'default' })),
        balance: one<BalanceDef>(import.meta.glob('/content/balance.json', { eager: true, import: 'default' })),
        places: all<PlaceDef>(import.meta.glob('@region/content/places/*.json', { eager: true, import: 'default' })),
        people: all<PersonDef>(import.meta.glob('@region/content/people/*.json', { eager: true, import: 'default' })),
        items: all<GoodDef>(import.meta.glob('/content/items/*.json', { eager: true, import: 'default' })),
        shops: all<ShopDef>(import.meta.glob('@region/content/shops/*.json', { eager: true, import: 'default' })),
        pickups: all<PickupDef>(import.meta.glob('@region/content/pickups/*.json', { eager: true, import: 'default' })),
        barriers: one<BarrierDef[]>(import.meta.glob('@region/content/barriers.json', { eager: true, import: 'default' })),
      },
      found,
    );
  } catch (err) {
    showOnPage(err instanceof Error ? err.message : String(err));
    throw err;
  }
}

/** The interface does not exist yet when content is loaded, so the message goes straight onto the page. */
function showOnPage(message: string): void {
  const root = document.getElementById('ui');
  if (!root) return;
  const box = document.createElement('pre');
  box.id = 'content-error';
  box.style.cssText = 'margin:0;padding:32px;box-sizing:border-box;height:100%;overflow:auto;pointer-events:auto;user-select:text;white-space:pre-wrap;font:16px/1.6 system-ui,sans-serif;color:#fff;background:#0a2b32';
  box.textContent = `In den Inhaltsdateien stimmt etwas nicht. Bitte beheben und die Seite neu laden:\n\n${message}`;
  root.append(box);
}
