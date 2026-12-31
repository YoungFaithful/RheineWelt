// Game: people, dialogue, money and things, shops, bottles, police, the free-roam game, progress.
// Decides what the E key means (docs/contracts/runtime.md). The rules are in modules of their own.
import type * as THREE from 'three';
import { prompt } from '../core/actions';
import type { Content } from '../core/content';
import type { Events, GameEvents } from '../core/events';
import type { Models } from '../core/models';
import { isOn } from '../core/switches';
import { standMarks } from '../vehicles/air/stands';
import { amphibianMarks } from '../vehicles/amphibian/places';
import { toCents } from '../core/money';
import type { SaveService } from '../core/save';
import type { PlayerApi, ShopDef, Updatable, Vec3, WorldApi } from '../core/types';
import { Dialogue } from './dialogue';
import { Inventory } from './inventory';
import { ListMenu, type MenuItem, type MenuSpec } from './menu';
import { People, type Person } from './people';
import { quietAt } from './history/zone';
import { PickupField, PickupView } from './pickups';
import { readSave, type GameSave } from './progress';
import { Navigation } from '../world/routing/navigation';
import { RouteGuide } from './route';
import { buy, empties, goodsRows, handIn, type ShopContext } from './shops';
import { buildStands } from './stands';
import { Wallet } from './wallet';
import { createWaterBill } from '../water/bill';
import { createClaims } from '../crash/claims';
import { createBlaulicht } from './blaulicht';
import { PLACES } from './street/stunts/places';
import { onOwnGround } from './street/stunts/rules';
import { NO_POLICE, type Session, type SessionContext } from './blaulicht/session';
import { createStreet, type Street, type StreetContext } from './street';
import { START } from './street/catalogue';
import type { Action } from './events';
import { createCalendar, type CalendarControl } from './calendar/calendar';

export interface GameContext {
  scene: THREE.Scene;
  events: Events;
  world: WorldApi;
  player: PlayerApi;
  save: SaveService;
  content: Content;
  models: Models;
  /** The mixing desk, once the browser allows sound (the camp fire). Missing = silent. */
  audio?: StreetContext['audio'];
  /** The air now: thick fog and a downpour shorten the sight of the police. Missing = clear. */
  weather?: SessionContext['weather'];
}

export interface Game extends Updatable {
  /** The card of a running race or job is open: nobody can steer meanwhile, so main.ts lets everything stand, clock and rivals too. */
  readonly still: boolean;
  /** Where the named people stand, for others who walk round them. */
  standing(): readonly { x: number; z: number }[];
  /** Plain data for the debug hook and the automatic play-through. */
  debugState(): Record<string, unknown>;
  /** More rows for the bag; a row that opens a list calls `openList`. */
  readonly bagRows: (() => MenuItem)[];
  /** The free-roam game (garage, dealers, races); null behind its switch. */
  readonly street: Street | null;
  /** The date and the town's events (docs/contracts/calendar.md); null behind its switch and without the clock. */
  readonly calendar: CalendarControl | null;
  /** More marks for the maps; `tellMarks` after one has changed. */
  readonly moreMarks: (() => GameEvents['map.marks']['marks'])[];
  /** While one of these says yes, no arrows of the way-finder lie on the ground (a ride on a course of its own). */
  readonly hideWay: (() => boolean)[];
  tellMarks(): void;
  /** More that E can do, asked before the game's own (the events of the town). */
  readonly moreActions: ((key: string) => Action | null)[];
  /** Gives money and saves. */
  earn(cents: number, label: string): void;
  /** Takes money and saves; false = not enough, nothing taken. */
  pay(cents: number, label: string): boolean;
  /** Shows a list in the style of the bag, instead of one that is open. False while something else has the player. */
  openList(spec: MenuSpec): boolean;
  closeList(): void;
  /** What cheats may change (src/cheats/). */
  readonly cheat: { money(cents: number, label: string): void; calm(): void; people(): Vec3[] };
  /** The police, or null when they are switched off (for src/traffic/street.ts and tests). */
  readonly police: Session | null;
}

/** Seconds between two saves when nothing happens, so the played time is kept. */
const SAVE_EVERY = 10;

export function createGame(ctx: GameContext): Game {
  const { events, content, player, world } = ctx;
  const wallet = new Wallet();
  const inventory = new Inventory(content.item, content.balance);
  const dialogue = new Dialogue(events);
  const menu = new ListMenu(events, () => wallet.get('money'));
  const guide = new RouteGuide(ctx.scene, world.standAt);
  const navigation = new Navigation(world, events);
  const pickups = content.pickups.map((def) => new PickupField(def, Math.random, quietAt));
  const shopCtx: ShopContext = { item: content.item, wallet, inventory };
  const turns = new Map<string, number>();
  let people: People | null = null;
  let pickupViews: PickupView[] = [];
  let stats: GameSave['stats'] = { jobs: 0, caught: 0, earned: 0 };
  let played = 0;
  let sinceSave = 0;
  let started = false;
  let hint: string | null = null;
  let talkingTo: Person | null = null;
  let lastSecond = '';

  // ---------------------------------------------------------------- telling the others
  let toldStreet = -1;
  /** Marks of parts that are made after the game (the jump places). */
  const moreMarks: (() => GameEvents['map.marks']['marks'])[] = [];
  const hideWay: (() => boolean)[] = [];

  /** For the maps: the shops and the places of the free-roam game. */
  function tellMarks(): void {
    const marks: GameEvents['map.marks']['marks'] = [];
    for (const s of content.shops.values()) {
      const place = content.place(content.person(s.keeper).place);
      marks.push({ id: s.id, kind: 'shop', name: s.name, type: place.prop, x: place.x, z: place.z });
    }
    if (street) marks.push(...street.marks());
    if (isOn('fliegen')) marks.push(...standMarks());
    if (isOn('amphibian')) marks.push(...amphibianMarks());
    const pound = blaulicht?.pound();
    if (pound) marks.push({ id: 'abschlepphof', kind: 'garage', ...pound });
    for (const more of moreMarks) marks.push(...more());
    events.emit('map.marks', { marks });
  }

  function tellItems(): void {
    events.emit('items.changed', { items: inventory.list().map(({ def, count }) => ({ id: def.id, name: def.name, count })) });
    player.setRunFactor(inventory.runFactor());
  }

  function tellEffect(): void {
    const e = inventory.effect;
    events.emit('effect.changed', e ? { name: content.item(e.item).name, seconds: Math.max(0, Math.ceil(e.until - played)) } : { name: null, seconds: null });
    player.setRunFactor(inventory.runFactor());
  }

  // ---------------------------------------------------------------- saving: everything in one write
  function commit(): void {
    sinceSave = 0;
    const data: GameSave = {
      v: 2,
      money: wallet.get('money'),
      ruf: wallet.get('ruf'),
      aerger: wallet.get('aerger'),
      items: inventory.toJSON(),
      effect: inventory.effect,
      pickups: Object.fromEntries(pickups.map((p) => [p.def.id, p.active()])),
      playedSeconds: Math.round(played * 10) / 10,
      stats,
    };
    ctx.save.set('game', data);
    if (blaulicht) ctx.save.set('blaulicht', blaulicht.save());
    if (street) ctx.save.set('street', street.save());
  }

  /** Progress changed: save it and bring maps and interface up to date. */
  function progressChanged(): void {
    commit();
    tellItems();
    tellMarks();
  }

  function money(delta: number, label: string): void {
    if (delta > 0) stats.earned += delta;
    events.emit('money.changed', { balance: wallet.get('money'), delta, label });
  }

  // what crashes cost: null behind its switch
  const claims = createClaims({ events, content, player, wallet, money, commit, police: () => blaulicht?.session ?? null });

  createWaterBill({ events, wallet, money, commit });

  // the police and the paint shop: null behind their switch
  const blaulicht = createBlaulicht({
    ...ctx, wallet, dialogue, menu, money, commit, claims, street: () => street, tellMarks: () => tellMarks(),
    ...(isOn('stuntJumps') && { openGround: (x: number, z: number) => onOwnGround(x, z, PLACES) }),
    people: () => (people?.list ?? []).map((p) => ({ id: p.def.id, x: p.pos.x, z: p.pos.z, shop: [...content.shops.values()].some((s) => s.keeper === p.def.id) })),
  });

  // garage, dealers and races: null behind its switch
  const street = createStreet({ ...ctx, wallet, menu, money, commit, police: (job) => blaulicht?.api.setJob(job), pursuit: () => blaulicht?.api ?? NO_POLICE, impounded: () => blaulicht?.session.impound?.id ?? null });

  // ---------------------------------------------------------------- talking
  const nextLine = (key: string, lines: string[]): string => {
    const i = turns.get(key) ?? 0;
    turns.set(key, i + 1);
    return lines[i % lines.length]!;
  };

  /** A person with a shop opens its list, everybody else has something to say. */
  function talk(person: Person): void {
    talkingTo = person;
    const shop = [...content.shops.values()].find((s) => s.keeper === person.def.id);
    if (shop) openShop(person, shop);
    else smalltalk(person);
  }

  function smalltalk({ def }: Person): void {
    dialogue.start({ speaker: def.name, lines: [nextLine(def.id, def.smalltalk?.length ? def.smalltalk : ['Schönen Tag noch!'])] });
  }

  /** The list of a shop: empties, goods, a chat with who keeps it. */
  function openShop(person: Person, shop: ShopDef): void {
    const { id, name } = person.def;
    menu.show({
      id: `shop:${shop.id}`,
      title: shop.name,
      note: shop.greeting?.length ? `${name}: „${nextLine(`shop:${id}`, shop.greeting)}“` : undefined,
      back: 'tschüss',
      rows: () => {
        const rows: MenuItem[] = [];
        const e = empties(shop, shopCtx);
        if (e.count) {
          rows.push({
            id: 'empties',
            label: `Leergut abgeben (${e.count})`,
            detail: 'alle Flaschen auf einmal',
            enabled: true,
            ...(e.cents > 0 ? { price: -e.cents } : {}),
            run: () => {
              const got = handIn(shop, shopCtx);
              if (!got) return;
              money(got.cents, 'Leergut');
              progressChanged();
            },
          });
        }
        for (const r of goodsRows(shop, shopCtx)) {
          rows.push({
            ...r,
            run: () => {
              const got = buy(shop, r.id.slice('buy:'.length), shopCtx);
              if (!got) return;
              money(-got.cents, r.label);
              progressChanged();
            },
          });
        }
        if (person.def.smalltalk?.length) rows.push({ id: 'chat', label: 'Quatschen', detail: '', enabled: true, run: () => (menu.close(), smalltalk(person)) });
        return rows;
      },
    });
  }

  // ---------------------------------------------------------------- the bag
  const bagRows: Game['bagRows'] = [];
  const moreActions: Game['moreActions'] = [];

  function openBag(): void {
    menu.show({
      id: 'bag',
      title: 'Tasche',
      verb: 'benutzen',
      note: inventory.list().length ? undefined : 'Noch nichts drin.',
      rows: () => {
        const rows: MenuItem[] = inventory.list().map(({ def, count }) => ({
          id: `item:${def.id}`,
          label: count > 1 ? (def.plural ?? def.name) : def.name,
          detail: def.info,
          owned: count,
          enabled: inventory.canUse(def.id),
          run: () => {
            const used = inventory.use(def.id, played);
            if (!used) return;
            if (used.leaves) events.emit('toast', { text: `Übrig bleibt: ${content.item(used.leaves).name}` });
            tellEffect();
            progressChanged();
          },
        }));
        if (blaulicht) rows.push(...blaulicht.bagRows());
        if (street) rows.push(...street.bagRows());
        if (claims) rows.push(...claims.bagRows());
        rows.push(...bagRows.map((row) => row()));
        return rows;
      },
    });
  }

  // ---------------------------------------------------------------- the E key
  function currentAction(): Action | null {
    const e = prompt('interact');
    if (player.flying) return street?.inCab() ? street.action(e) : (player.hoist?.winch.action(e) ?? player.jumps?.action(e) ?? null);
    const police = blaulicht?.action(e);
    if (police) return police;
    for (const more of moreActions) {
      const action = more(e);
      if (action) return action;
    }
    const streets = street?.action(e);
    if (streets) return streets;
    const repair = claims?.action(e);
    if (repair) return repair;
    if (player.mode === 'car') {
      const fast = player.tooFastToLeave?.();
      return {
        hint: fast ? '' : `${e} – ${player.vehicleWords?.().leave ?? 'aussteigen'}`, // no offer while it would be refused
        run: () => {
          if (fast) events.emit('toast', { text: fast, seconds: 2.5 });
          else if (!player.exitVehicle()) events.emit('toast', { text: player.vehicleWords?.().stuck ?? 'Hier ist kein Platz zum Aussteigen.' });
        },
      };
    }
    const pos = player.getPosition();
    const person = people?.inReach(pos);
    if (person) return { hint: `${e} – mit ${person.def.name} sprechen`, run: () => talk(person) };
    for (const f of pickups) {
      const i = f.inReach(pos);
      if (i !== null) return { hint: `${e} – ${content.item(f.def.item).name} aufheben`, run: () => pickUp(f, i) };
    }
    if (player.vehicleInReach()) return { hint: `${e} – ${player.vehicleWords?.().enter ?? 'einsteigen'}`, run: () => void player.enterVehicle() };
    return null;
  }

  function pickUp(field: PickupField, i: number): void {
    const def = content.item(field.def.item);
    if (!inventory.room(def.id)) {
      events.emit('toast', { text: `Mehr als ${inventory.limit(def.id)} ${def.plural ?? def.name} kannst du nicht tragen.` });
      return;
    }
    field.take(i);
    inventory.add(def.id);
    events.emit('toast', { text: `${def.name} eingesteckt (${inventory.count(def.id)} von ${inventory.limit(def.id)})`, seconds: 2.5 });
    progressChanged();
  }

  const busy = (): boolean => dialogue.open || menu.open;

  function updateHint(): void {
    const next = busy() ? null : currentAction()?.hint || null;
    if (next === hint) return;
    hint = next;
    events.emit('hint.show', { text: hint });
  }

  events.on('interact', () => {
    if (!started) return;
    if (dialogue.open) dialogue.next();
    else if (menu.open) menu.confirm();
    else currentAction()?.run();
    updateHint();
  });
  events.on('input.decline', () => {
    if (dialogue.open) dialogue.decline();
    else if (menu.open) menu.back();
    updateHint();
  });
  events.on('input.menu', ({ dir }) => {
    if (!dialogue.open) menu.move(dir);
  });
  events.on('input.menu_pick', ({ index }) => {
    if (!dialogue.open) menu.pick(index);
    updateHint();
  });
  events.on('input.bag', () => {
    if (!started || dialogue.open) return;
    if (menu.open) {
      if (menu.id === 'bag' || menu.id === 'race-menu') menu.back();
    } else if (street?.racing) street.raceMenu(); // in a race this key is the race's list (go on, start again, give up), not the bag
    else openBag();
    updateHint();
  });

  // ---------------------------------------------------------------- start
  events.on('area.ready', () => {
    if (people) return;
    people = new People(ctx.scene, content, (x, z) => {
      const y = world.standAt(x, z);
      return y === null ? null : y + world.roadLiftAt(x, z);
    }, ctx.models);
    buildStands(ctx.scene, content.places.values(), world.standAt);
    pickupViews = pickups.map((f) => new PickupView(ctx.scene, f, world.standAt));
    tellMarks();
  });
  events.on('game.start', () => {
    if (started || !people) return;
    started = true;
    const s = readSave(ctx.save.get('game'), content); // main.ts has already cleared it for a new game
    for (const name of ['money', 'ruf', 'aerger'] as const) wallet.set(name, s[name]);
    inventory.restore(s.items, s.effect, content.items);
    for (const p of pickups) p.restore(s.pickups[p.def.id]);
    played = s.playedSeconds;
    stats = s.stats;
    blaulicht?.restore(ctx.save.get('blaulicht'));
    if (street) {
      const kept = ctx.save.get('street');
      street.restore(kept, !kept);
      if (!kept && wallet.get('money') < toCents(START.money)) wallet.set('money', toCents(START.money)); // a new free-roam game starts with pocket money
    }
    money(0, '');
    tellEffect();
    progressChanged();
  });

  /** The effect that runs out, by the second. Told only when the shown number changes. */
  function everySecond(): void {
    const e = inventory.effect;
    const now = e ? `${Math.ceil(e.until - played)}` : '';
    if (now === lastSecond) return;
    lastSecond = now;
    if (e) tellEffect();
  }

  function openList(spec: MenuSpec): boolean {
    menu.close();
    if (!started || busy()) return false;
    menu.show(spec);
    return true;
  }

  const calendar = street ? createCalendar({ events, street, save: ctx.save, position: () => player.getPosition(), openList, closeList: () => menu.close(), commit, tellMarks }) : null;
  if (calendar) {
    moreMarks.push(() => calendar.marks());
    if (street?.career) street.career.tells = (id) => calendar.events().some((e) => e.id === id && e.next >= calendar.today());
  }

  return {
    get still() {
      return menu.id === 'race-menu';
    },
    calendar,
    // asked for later: the police are made when the world is there
    get police() {
      return blaulicht?.session ?? null;
    },
    update(dt) {
      if (!started || !people) return;
      played += dt;
      navigation.update(dt);
      claims?.update(dt);
      const pos = player.getPosition();
      blaulicht?.update(dt);
      street?.update(dt, busy());
      calendar?.update(dt);
      // the places of the free-roam game come into being in its first step, and hide while a race runs: the maps hear of it
      if (street && street.stamp !== toldStreet) {
        toldStreet = street.stamp;
        tellMarks();
      }
      if (inventory.expire(played)) {
        tellEffect();
        commit();
      }
      everySecond();
      if (!dialogue.open && !menu.open && !player.flying) talkingTo = null;
      for (const f of pickups) f.update(dt, pos);
      for (const v of pickupViews) v.update(dt, pos);
      people.update(dt, pos, talkingTo);
      navigation.setGoal(street?.goal() ?? null);
      // the arrows lead to the way-point of the map while the free-roam game has no goal
      const goal = navigation.get('goal');
      guide.update(pos, player.mode, hideWay.some((f) => f()) ? null : goal ?? navigation.get('way'), goal ? 'goal' : 'way', street?.course() ?? null);
      updateHint();
      sinceSave += dt;
      if (sinceSave > SAVE_EVERY) commit();
    },
    bagRows,
    moreMarks,
    hideWay,
    moreActions,
    earn(cents, label) {
      wallet.add('money', cents);
      money(cents, label);
      commit();
    },
    pay(cents, label) {
      if (!wallet.pay(cents)) return false;
      money(-cents, label);
      commit();
      return true;
    },
    tellMarks,
    street,
    openList,
    closeList: () => menu.close(),
    cheat: {
      money(cents, label) {
        events.emit('money.changed', { balance: wallet.get('money') + cents, delta: wallet.add('money', cents), label }); // not counted as earned
        commit();
      },
      calm() {
        wallet.set('aerger', 0);
        events.emit('pursuit.changed', { stage: 0, searching: false });
        commit();
      },
      people: () => (people?.list ?? []).map((p) => p.pos),
    },
    standing: () => people?.places ?? [],
    debugState() {
      return {
        dialogueOpen: dialogue.open,
        hint,
        route: guide.debugState(),
        navigation: navigation.debugState(),
        people: (people?.list ?? []).map((p) => ({ id: p.def.id, x: p.pos.x, z: p.pos.z })),
        money: wallet.get('money'),
        ruf: wallet.get('ruf'),
        aerger: wallet.get('aerger'),
        items: inventory.toJSON(),
        effect: inventory.effect,
        menu: menu.debugState(),
        blaulicht: blaulicht?.debugState() ?? null,
        street: street?.debugState() ?? null,
        pickups: pickups.map((f) => ({ id: f.def.id, active: f.active().map((i) => ({ i, ...f.spots[i]! })) })),
        played,
        stats,
      };
    },
  };
}
