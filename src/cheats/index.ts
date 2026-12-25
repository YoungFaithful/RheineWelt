// Cheats (for tests: docs/dev/cheats.md). Entered by typing a word while
// playing, by L1 + R1 and three buttons, or from the list "Schummeln" in the bag, beside "Spiele".
// Here: the entry, the list, the mark in the save, and vehicles. The rest: extras.ts.
import type { Content } from '../core/content';
import type { PadButton } from '../core/controller';
import { compassToHeading } from '../core/coords';
import type { Events } from '../core/events';
import type { SaveService } from '../core/save';
import { readController } from '../core/settings';
import type { Vec3 } from '../core/types';
import type { Game } from '../game';
import type { MenuItem } from '../game/menu';
import { G_BUILDING } from '../player/physics';
import type { Player } from '../player/player';
import { h } from '../ui/dom';
import { SURFACE_CLASSES } from '../world/surfaces';
import type { World } from '../world/world';
import { ComboReader, WordReader, type Code } from './codes';
import { kindOf, KINDS, type VehicleKind } from '../vehicles/kinds';
import { Extras } from './extras';
import { boatSpot, standSpot, vehicleFits, vehicleSpot, type Land, type VehicleSpot } from './spots';
import { VEHICLE_CODES, roomOf, vehicleKinds } from './vehicles';

export interface CheatContext {
  events: Events;
  root: HTMLElement;
  player: Player;
  world: World;
  game: Game;
  save: SaveService;
  content: Content;
}

export interface Cheat extends Code {
  name: string;
  /** One line for the list. */
  info: string;
  /** Can be used without leaving the list. */
  stay?: boolean;
  /** Switched on right now; undefined = nothing to switch. */
  on?: () => boolean;
  /** Returns the message, or null when it did not work and said so itself. */
  run(): string | null;
}

/** Where something goes: a place id, or a point; `y` = on the floor nearest to that height (a bridge deck). */
export type Where = string | { x: number; z: number; y?: number; compassDeg?: number };

const BUTTONS: Record<'playstation' | 'letters', Partial<Record<PadButton, string>>> = {
  playstation: { cross: '✕', circle: '○', square: '□', triangle: '△' },
  letters: { cross: 'A', circle: 'B', square: 'X', triangle: 'Y', L1: 'LB', R1: 'RB' },
};
const ARROWS: Partial<Record<PadButton, string>> = { up: '↑', down: '↓', left: '←', right: '→' };

export class Cheats {
  readonly land: Land;
  private list: Cheat[] = [];
  /** Flying, jumping, money and the rest. */
  readonly extras: Extras;
  private words = new WordReader(() => this.all());
  private combos = new ComboReader(() => this.all());

  constructor(readonly ctx: CheatContext) {
    const { player, world, game } = ctx;
    this.land = {
      physics: player.physics,
      groundAt: world.standAt,
      bounds: () => world.bounds,
      isWater: (x, z) => SURFACE_CLASSES[world.surfaceAt(x, z)] === 'water',
    };
    game.bagRows.push(() => ({ id: 'cheats', label: 'Schummeln', detail: 'Fahrzeuge und was sonst keiner wissen muss', enabled: true, run: () => void this.open() }));
    this.addToPauseMenu();
    this.extras = new Extras(this);

    // before the game's own handler: the rest of a word that is clearly meant does not reach it
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
        if (!this.listening()) return this.words.reset();
        const { take, hit } = this.words.key(e.key, performance.now() / 1000);
        if (take) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        if (hit) this.run(hit);
      },
      { capture: true },
    );
    player.input.padFilter = (state) => {
      if (!this.listening()) return state;
      const got = this.combos.read(state);
      if (got.hit) this.run(got.hit);
      return got.state;
    };
  }

  add(...cheats: Cheat[]): void {
    this.list.push(...cheats);
  }

  private all(): Cheat[] {
    return [...this.list, ...vehicleKinds().map((v) => this.vehicleCheat(v))];
  }

  /** For the pause menu: every cheat with its name and line, as the list shows them; used through `run(id)`. */
  entries = (): { id: string; name: string; detail: string; stay: boolean; on?: boolean }[] => this.all().map((c) => ({ id: c.id, name: c.name, detail: this.codes(c), stay: !!c.stay, ...(c.on && { on: c.on() }) }));

  private vehicleCheat(k: VehicleKind): Cheat {
    return { id: `vehicle:${k.id}`, name: k.name, info: k.group === 'boat' ? 'liegt dann im nächsten Wasser' : 'steht dann vor dir', ...VEHICLE_CODES[k.id], run: () => this.vehicleInFront(k) };
  }

  /** Words and combinations count: the game runs and nobody else has the input. */
  private listening(): boolean {
    const { input } = this.ctx.player;
    return input.takesKeys() && input.context() === 'world';
  }

  // ---------------------------------------------------------------- using them
  /** Uses a cheat by its id, as the player would. Returns false when it did not work here. */
  run(id: string): boolean {
    const cheat = this.all().find((c) => c.id === id);
    if (!cheat || !this.ctx.player.walker) return false;
    const text = cheat.run();
    if (text === null) return false;
    this.done(id, text);
    return true;
  }

  /** Marks the save and says what happened. */
  done(id: string, text: string): void {
    const used = this.used();
    if (!used.includes(id)) this.ctx.save.set('cheats', { used: [...used, id] });
    this.say(text);
  }

  say(text: string): void {
    this.ctx.events.emit('toast', { text, seconds: 2.5 });
  }

  /** Ids of the cheats this save has seen; not empty = "mit Schummeln". */
  used(): string[] {
    const s = this.ctx.save.get('cheats') as { used?: unknown } | null;
    return Array.isArray(s?.used) ? s.used.filter((v): v is string => typeof v === 'string') : [];
  }

  // ---------------------------------------------------------------- the list
  mark(): string {
    return this.used().length ? 'Dieser Spielstand: mit Schummeln.' : 'Dieser Spielstand ist sauber. Noch.';
  }

  /** The word and the buttons of a cheat, once it was used. */
  private codes(c: Cheat): string {
    if (!this.used().includes(c.id)) return c.info;
    const names = { ...ARROWS, ...BUTTONS[readController().labels] };
    const name = (b: PadButton): string => names[b] ?? b;
    const ways = [c.word && `tippen: ${c.word}`, c.pad && `${name('L1')} + ${name('R1')} halten: ${c.pad.map(name).join(' ')}`].filter(Boolean);
    return ways.length ? ways.join(' · ') : c.info;
  }

  private row(c: Cheat): MenuItem {
    const on = c.on?.();
    return {
      id: `cheat:${c.id}`,
      label: on === undefined ? c.name : `${c.name}: ${on ? 'an' : 'aus'}`,
      detail: this.codes(c),
      enabled: true,
      run: () => {
        if (!c.stay) this.ctx.game.closeList();
        this.run(c.id);
      },
    };
  }

  /** The list "Schummeln". False while a conversation has the player. */
  open(): boolean {
    return this.ctx.game.openList({
      id: 'cheats',
      title: 'Schummeln',
      note: this.mark(),
      rows: () => [
        { id: 'cheat-vehicles', label: 'Fahrzeug hinstellen', detail: `${KINDS.size} zur Auswahl, ${this.ctx.player.mode === 'car' ? 'vor deine Nase' : 'direkt vor dir'}`, enabled: true, run: () => this.openVehicles() },
        { id: 'cheat-places', label: 'Hinspringen zu …', detail: `${this.extras.places().length} Orte, das Fahrzeug kommt mit`, enabled: true, run: () => this.extras.openPlaces() },
        ...this.list.map((c) => this.row(c)),
      ],
    });
  }

  private openVehicles(): void {
    this.ctx.game.openList({ id: 'cheat-vehicles', title: 'Fahrzeug hinstellen', verb: 'hinstellen', rows: () => vehicleKinds().map((v) => this.row(this.vehicleCheat(v))) });
  }

  /** In the pause menu: the mark of the save, and a way to the list. */
  private addToPauseMenu(): void {
    const { root, events } = this.ctx;
    const note = h('p', { class: 'note' });
    const button = h('button', { id: 'cheats-open', class: 'second small' }, 'Liste öffnen');
    button.addEventListener('click', () => {
      root.querySelector<HTMLElement>('#resume')?.click();
      if (!this.open()) this.say('Gerade nicht. Erst fertig machen.');
    });
    const card = root.querySelector('#pause .card');
    card?.insertBefore(h('div', { id: 'cheats' }, h('h3', {}, 'Schummeln'), note, button), card.querySelector('.device-table')?.previousElementSibling ?? null);
    events.on('game.paused', ({ paused }) => {
      if (paused) note.textContent = this.mark();
    });
  }

  // ---------------------------------------------------------------- vehicles
  /** The point on the ground the player stands on, drives over or flies above. */
  private feet(): Vec3 {
    const { player } = this.ctx;
    if (player.mode === 'car' && player.car) {
      const p = player.car.position();
      return { x: p.x, y: p.y - player.car.rideHeight, z: p.z };
    }
    return player.mover?.landingSpot() ?? { ...player.walker!.curr };
  }

  private inFront(k: VehicleKind): VehicleSpot | null {
    const { player, game } = this.ctx;
    if (k.group === 'boat') return boatSpot(this.land, player.waters(), this.feet(), roomOf(k));
    return vehicleSpot(this.land, this.feet(), player.mode === 'car' ? player.getHeading() : player.cam.yaw, roomOf(k), game.cheat.people());
  }

  private vehicleInFront(k: VehicleKind): string | null {
    const spot = this.inFront(k);
    const boat = k.group === 'boat';
    if (!spot) {
      this.say(boat ? `${k.name}: Hier ist weit und breit kein Wasser` : `Hier ist kein Platz für: ${k.name}`);
      return null;
    }
    this.ctx.player.addCar(k.id, spot);
    return boat ? `${k.name} liegt ${Math.round(Math.hypot(spot.x - this.feet().x, spot.z - this.feet().z))} m weiter im Wasser` : `${k.name} steht bereit`;
  }

  /**
   * For tests and other parts: puts a vehicle (id in src/vehicles/kinds.ts) at a place, or on the
   * nearest free spot to it (a boat: open water); without `where` in front of the player. Returns where
   * it is and its id, or null without a free spot. Never in a house.
   */
  spawn(kind: string, where?: Where): (VehicleSpot & { vehicle: string }) | null {
    const k = KINDS.get(kind);
    if (!k) throw new Error(`no vehicle "${kind}"; there are: ${[...KINDS.keys()].join(', ')}`);
    const spot =
      where === undefined
        ? this.inFront(k)
        : this.vehicleSpotAt(typeof where === 'string' ? this.ctx.content.place(where) : { ...where, heading: compassToHeading(where.compassDeg ?? 0) }, k.id);
    return spot && { ...spot, vehicle: this.ctx.player.addCar(kind, spot) };
  }

  /** This very spot if it is free, else the nearest one; `only`: this one or none, without the long search. */
  vehicleSpotAt(at: { x: number; z: number; y?: number; heading: number }, kind: string, only = false): VehicleSpot | null {
    const k = kindOf(kind);
    const room = roomOf(k);
    // far from the player neither ground nor houses are in the physics yet
    this.ctx.world.secure?.(at.x, at.z);
    if (k.group === 'boat') return boatSpot(this.land, this.ctx.player.waters(), at, room);
    const y = at.y ?? this.land.groundAt(at.x, at.z);
    if (y === null) return null;
    // houses are hollow: from a point inside one go out first
    const roofed = at.y === undefined && this.land.physics.castRay(at.x, y + 0.5, at.z, 0, 1, 0, 120, G_BUILDING) !== null;
    if (roofed && only) return null;
    const out = roofed ? standSpot(this.land, at.x, at.z) : null;
    if (out) return this.vehicleSpotAt({ ...out, heading: at.heading }, kind);
    const people = this.ctx.game.cheat.people();
    const exact = vehicleFits(this.land, at.x, at.z, y, at.heading, room, people);
    return exact !== null ? { x: at.x, z: at.z, y: exact, heading: at.heading } : only ? null : vehicleSpot(this.land, { x: at.x, y, z: at.z }, at.heading, room, people);
  }

  state(): Record<string, unknown> {
    return { used: this.used(), cheats: this.all().map((c) => c.id), vehicles: [...KINDS.keys()] };
  }
}

export const createCheats = (ctx: CheatContext): Cheats => new Cheats(ctx);
