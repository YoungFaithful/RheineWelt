// The event bus and the fixed list of events (PLAN.md section 7, rule 10;
// docs/contracts/runtime.md). Parts talk through these, never by reaching into each other.
import type { Avatar } from '../avatar/choice';
import type { ControllerSettings, InputDevice, PadAction, PadContext, RawBinding } from './controller';
import type { Season } from '../world/weather/states';
import type { PhotoPlan } from '../photo/plan';
import type { RouteTrack } from '../world/routing/track';
import type { Bounds, DriveInput, Movement, PlayerMode, RouteResult, VehicleGauge } from './types';

export interface DialogueOption {
  /** 'accept' is chosen with E, 'decline' with Q. */
  id: 'accept' | 'decline';
  label: string;
}

export interface MenuRow {
  id: string;
  label: string;
  detail: string;
  /** Cents; positive = costs, negative = you get it. */
  price?: number;
  /** How many of it the player owns. */
  owned?: number;
  enabled: boolean;
  /** Why the row cannot be used. */
  reason?: string;
}

export interface ArcadeState {
  /** Seconds until it starts, or null while playing. */
  countdown: number | null;
  /** Large in the middle while it is there: hops of a stone, the moment to strike. */
  big?: string;
  score: number;
  /** Tries left in this round (pellets), and out of how many. */
  left: number;
  total: number;
  /** value 0..1, or −1..1 for `signed` ones (wind: negative = to the left). `alarm` = draw it red. */
  bars: { id: string; label: string; value: number; signed?: boolean; alarm?: boolean; text?: string }[];
  /** What just happened, or what to do now. */
  note: string;
  crosshair: boolean;
  /** 0..1: how dark the picture is (ducked behind the sill). */
  cover: number;
}

export interface PursuitView {
  title: string;
  /** The three signs of stage 2 ("ganz normal"). */
  signs: { text: string; ok: boolean }[];
  /** 0..1: how far it is (calm, search running empty, quiet time), or null. */
  progress: number | null;
  /** The note: what they are looking for. */
  note: string[];
  /** Everybody who is out, with the direction they look in and how many metres they see him from now (weather, light); `sees` = has eyes on the player. */
  units: { kind: 'car' | 'foot' | 'bike' | 'sky' | 'block'; x: number; z: number; heading: number; reach: number; sees: boolean; blue: boolean }[];
  search: { x: number; z: number; radius: number } | null;
  /** Where they saw the player last. */
  last: { x: number; z: number } | null;
}

export interface GameEvents {
  // ---- loading and running (main.ts / World / Interface)
  /** World, while loading. Bytes. */
  'load.progress': { loaded: number; total: number; label: string };
  'load.error': { message: string };
  /** World: everything is loaded and its collision is in the physics world. */
  'area.ready': { bounds: Bounds };
  /** main.ts, after `area.ready`: how far the shaders are that are built at the end of loading, 0 to 1 (switch `warmUp`). */
  'load.shaders': { share: number };
  /** main.ts: everything is there, the start screen can open. */
  'game.ready': Record<string, never>;
  /** Interface: who the player wants to play, on the start screen or in the settings (src/avatar/). */
  'avatar.set': { who: Avatar };
  /** Interface: the Play button was pressed. `fresh` = start a new game and forget the save. */
  'game.start': { fresh: boolean };
  /** Interface: pause menu opened or closed. main.ts stops the simulation while paused. */
  'game.paused': { paused: boolean };
  /** Open or close the map, as the M key does. */
  'map.toggle': Record<string, never>;
  /** Map screen with the tool `mapJump`, and tests: jump to this point (the map has closed itself). Done by src/cheats/. */
  'map.jump': { x: number; z: number };
  /** Interface (pause menu): the player picked a picture quality; 'auto' = measure and choose. */
  'quality.set': { level: 'low' | 'medium' | 'high' | 'auto' };
  /** main.ts: the picture quality now in use. `auto` = chosen by measuring, not by hand. */
  'quality.changed': { level: 'low' | 'medium' | 'high'; auto: boolean };

  // ---- input (Player)
  /** Player: the E key. Raised even while input is frozen (`frozen: true`), so dialogue can go on. */
  interact: { x: number; y: number; z: number; mode: PlayerMode; frozen: boolean };
  /** Player: the Q key ("no" / "later" in dialogue). Raised even while frozen. */
  'input.decline': Record<string, never>;
  /** Game asks, Player obeys: no walking, driving or getting in and out while frozen. */
  'input.freeze': { frozen: boolean; reason: string };
  /** Player: the mouse was captured or released. */
  'input.pointer_lock': { locked: boolean };

  // ---- controller
  /** Player: an action raised by the pad (menu directions, pause, horn, radio, map …). */
  'input.action': { action: PadAction };
  /** Player: the device used last changed. Prompts follow it. */
  'input.device': { device: InputDevice };
  /** Player: a pad appeared or went away. `usable` = its layout is known (standard or stored). */
  'input.pad': { connected: boolean; id: string; usable: boolean; standard: boolean };
  /** Player: a button of a pad with an unknown layout was pressed in a menu; it needs the remap screen. */
  'controller.unknown': { id: string };
  /** Player: sticks (−1..1, right and down positive) and triggers (R2 − L2) in a menu or on the map, once per frame while used. */
  'input.menu_sticks': { left: { x: number; y: number }; right: { x: number; y: number }; triggers: number; dt: number };
  /** Interface (pause menu): new controller settings, already stored. */
  'controller.changed': { settings: ControllerSettings };
  /** Interface: the remap screen waits for one control after another / is closed. */
  'controller.capture': { active: boolean; taken: RawBinding[] };
  /** Player: a control was used while the remap screen waits. */
  'controller.captured': { binding: RawBinding };

  // ---- player (Player)
  /**
   * Player: once per drawn frame while the game runs. `view` is the heading the camera looks along, `car` where the car stands,
   * `floor` the height of the feet or wheels (a bridge deck; `y` is the ground under a car), `movement` = how he moves, if `mode` does not say it (a bicycle, a boat).
   */
  'player.moved': { x: number; y: number; z: number; floor?: number; movement?: Movement; heading: number; view: number; speed: number; mode: PlayerMode; car: { x: number; z: number; heading: number } };
  /** `kind` = id in src/vehicles/kinds.ts; `radio` false = there is no car radio in it. */
  'player.entered_vehicle': { vehicle: string; kind?: string; radio?: boolean };
  'player.left_vehicle': { vehicle: string };
  /**
   * Player: R was used or the car righted itself. `rule` = where to: 'road' the nearest road or
   * path, 'trail' an earlier safe position, 'righted' upright on the spot.
   */
  'player.recovered': { mode: PlayerMode; automatic: boolean; rule: 'road' | 'trail' | 'righted' };

  /** Player: the rider came off a two-wheeler (unhurt); he is on his feet again after `seconds`. */
  'player.thrown': { kind: string; seconds: number };

  /** Player (src/water/): a swimmer without strength left was washed up on the bank, or a car of his was pulled out of the water. */
  'player.washed_ashore': { what: 'swimmer' | 'car'; x: number; z: number };

  /** Player: once per drawn frame while the player sits in or on anything that moves; null once when he gets off. */
  'vehicle.gauge': { gauge: VehicleGauge | null };

  /**
   * Crash (switch `crash`, src/crash/): the player's vehicle ran into something, or something into it. Never for people:
   * they jump aside. `strength` in m/s, `loose` = the thing gave way, `street` = it belongs to somebody else.
   * `vehicle` = id of the player's vehicle, `what` = kind of thing hit (`hardness` in content/crash.json), `driven` = a body
   * that the game moves was in it (a rival, a patrol car, a bus).
   */
  'vehicle.crash': { vehicle: string; driven: boolean; strength: number; band: 'bump' | 'crash' | 'heavy'; what: string; zone: 'front' | 'rear' | 'left' | 'right'; street: boolean; x: number; z: number };
  /** A real jump of the player's vehicle is over (src/game/street/stunts/). `best` = the furthest one at this place so far. */
  'stunt.jump': { place: string; distance: number; time: number; height: number; clean: boolean; best: boolean };
  /** Crash: the damage of the player's vehicle reached another stage (0 = none … 6 = the engine is dead). */
  'vehicle.damage': { stage: number; total: number };

  /** Winch (src/vehicles/air/winch.ts): a load hangs on the helicopter's hook. */
  'winch.hooked': { load: string; kind: string };
  /**
   * Winch: a load that was let go lies still. `kind` = 'container' or a vehicle's kind, `fell` = its fastest m/s on the way
   * down, `place` = the marked place it lies in (`winch.place(id, …)`, for a job), or null.
   */
  'winch.set_down': { load: string; kind: string; x: number; y: number; z: number; fell: number; place: string | null };

  // ---- game (Game) -> interface
  /** The action E would do right now, or null for none. */
  'hint.show': { text: string | null };
  'dialogue.show': { speaker: string; text: string; index: number; count: number; options: DialogueOption[] };
  'dialogue.hide': Record<string, never>;
  /**
   * Navigation (src/world/routing/navigation.ts): the way to the goal of the race or job, or to
   * the way-point of the map, is a new one, or null for none. The only source for everything that
   * shows a way; `track` knows how far the player has come and is shared by all of them.
   */
  'route.changed': { id: 'goal' | 'way'; route: RouteResult | null; track: RouteTrack | null; use: Movement };
  /** Short message at the top of the screen. */
  /** `context` = whose buttons the {action} marks mean; default: on foot. */
  /** `onFoot`: only for somebody on foot; it goes when he gets into a vehicle. */
  toast: { text: string; seconds?: number; context?: PadContext; onFoot?: boolean; /** The screen on a train's desk says it too: not shown to who sits before it. */ desk?: boolean };

  // ---- maps
  /** Game: people and shops the maps show; raised again when that changes. `type` = kind of business (src/core/names.ts). */
  'map.marks': { marks: { id: string; kind: 'shop' | 'garage' | 'dealer' | 'tuner' | 'race' | 'delivery' | 'taxi' | 'ambulance' | 'fire' | 'line' | 'flucht' | 'air' | 'camp' | 'amphibian' | 'jump' | 'trail' | 'event' | 'history'; name: string; type?: string; /** A race that carries a ★. */ star?: boolean; x: number; z: number }[] };
  /** Any part: set the way-point here, as if the player had done it on the map. */
  'waypoint.ask': { x: number; z: number };
  /** Interface: the player set a way-point, or cleared or reached it (null). Without a goal the arrows on the road lead there. */
  'waypoint.changed': { target: { x: number; z: number } | null };

  // ---- money, things, menus, jobs (Game) -> interface
  /** Cents. `delta` 0 = only tells the balance (after loading). */
  'money.changed': { balance: number; delta: number; label: string };
  /** Play one sound of the pack once: a family of public/audio (`shop_door_bell`), `gain` 0..1. */
  'sound.play': { name: string; gain?: number };
  /** An axle of the player's vehicle went over a kerb; `hard` 0..1. */
  'player.kerb': { hard: number };
  /** The player used the horn. */
  'player.horn': Record<string, never>;
  /** The player entered or left the quiet zone of a remembrance place. */
  'place.quiet': { on: boolean };
  /**
   * Any part: the player did something the police could be told about (`DEEDS` in
   * src/game/blaulicht/rules.ts), at his place or at x, z. Without a witness nothing comes of it.
   */
  'deed.done': { deed: string; x?: number; z?: number };
  /** A short dip to black that hides a change of place. */
  'screen.dip': Record<string, never>;
  /** Black until told otherwise, with a word or a time in the middle (a night in the tent). */
  'screen.black': { on: boolean; text?: string; /** Smaller lines under the text, on the card before an event. */ lines?: string[] };
  /** Everything that lies over the picture goes, only lists, messages and a mini-game's panel stay (sitting by the fire). */
  'hud.quiet': { on: boolean };
  /** Free-roam game: state of the vehicle in use (0..1), null on foot. */
  'street.vehicle': { health: number | null; name: string | null; /** Share of the nitro bottle that is left; null = none fitted. */ nitro?: number | null; blowing?: boolean };
  /** Blaulicht: what the panel beside the radar and the radar itself show; null = nothing. */
  'pursuit.view': { view: PursuitView | null };
  /** Blaulicht (docs/design/side-systems.md, section 2): the stage of the chase, 0 to 5; `searching` while the police have lost sight of the player. */
  'pursuit.changed': { stage: number; searching: boolean };
  'items.changed': { items: { id: string; name: string; count: number }[] };
  /** The one effect that runs out (coffee), or null. */
  'effect.changed': { name: string; seconds: number } | { name: null; seconds: null };
  /** Draw this list, or draw it again. Prices in cents. */
  'menu.show': { id: string; title: string; note: string | null; balance: number; rows: MenuRow[]; selected: number; keys: string[]; esc?: boolean };
  'menu.hide': Record<string, never>;

  // ---- the panel of races and jobs (Game) -> interface
  /** `world`: played in the open world (radar, dial and the player's own camera stay). */
  'arcade.start': { id: string; name: string; rule: string; keys: string[]; world?: boolean };
  'arcade.state': ArcadeState;
  /** The speed dial shows this number (a tram); null = back to the player's vehicle. */
  'arcade.gauge': { gauge: VehicleGauge | null };
  /** It is over: the panel goes away. */
  'arcade.close': Record<string, never>;
  /** Game asks World's look for day, dusk or night. `clock`: the game's clock has got there by itself, and the light follows the sun (`look.sun`); `back`: whoever wanted another time of day is done with it. */
  'look.preset': { preset: 'day' | 'dusk' | 'night'; clock?: boolean; back?: boolean };
  /** Where the sun stands by the game's calendar, in degrees (bearing from north, height above the horizon). */
  'look.sun': { bearing: number; elevation: number };
  /** Somebody wants a deeper night: 1 = the usual one, 0.35 = hardly more than the lamps; null = done with it. The lowest level asked for counts. By day it changes nothing. */
  'look.night': { who: string; level: number | null };

  /** The calendar (src/game/calendar/) shows another day. `jumped`: the player chose it; otherwise midnight has passed. */
  'calendar.day': { day: string; season: Season; jumped: boolean };
  /** Streets were closed for an event or opened again (src/game/events/closures.ts): all that are closed now. */
  'streets.closed': { ids: readonly string[] };

  // ---- weather (World)
  /** The sky turns to this state within minutes (`now`: at once). `label` is German. */
  'weather.changed': { state: string; label: string; now: boolean };
  /** Thunder is heard now, the lightning was `distance` metres away. */
  'weather.thunder': { distance: number; bearing: number };

  // ---- photo mode (src/photo/, docs/dev/photo-mode.md)
  /** A photo is about to be taken: a part may now show more than the game can afford. `wait`: the first picture waits for this
   *  promise (at most `plan.patience` seconds). */
  'photo.begin': { plan: PhotoPlan; wait: (ready: Promise<unknown>) => void };
  /** It is taken, or given up: everything shown for it has to go before this handler returns. */
  'photo.end': Record<string, never>;
  /** The pause menu asks for the camera (the key K does it directly). Nothing happens while it may not come out. */
  'photo.open': Record<string, never>;
  /** The player has the camera in his hand, or has put it away. The game stands still meanwhile (`game.paused`). */
  'photo.camera': { on: boolean };

  // ---- more input (Player)
  /** Up / down in a list, only while frozen. */
  'input.menu': { dir: -1 | 1 };
  /** Interface: a row was clicked. */
  'input.menu_pick': { index: number };
  /** The bag key; also raised while frozen or in an arcade. */
  'input.bag': Record<string, never>;
  /**
   * Once per drawn frame while an arcade has the input. dx, dy = turn since the last frame in
   * radians (right and down positive), whatever device it comes from. `primary` = fire was
   * pressed since the last frame, `primaryHeld` = it is down, `hold` = the breath is held, `assist` = 0..1 help with aiming
   * (always 0 with the mouse), `drive` = pedals and wheel in the layout of the car.
   */
  'input.aim': { dx: number; dy: number; primary: boolean; primaryHeld: boolean; hold: boolean; assist: number; move: { x: number; y: number }; drive: DriveInput; /** Keys for left and right, each by itself: with `move` two pressed at once are none. */ legs?: { left: boolean; right: boolean } };
  /** Traffic (src/traffic/taken.ts): a car that is not the player's was taken. `by` = who saw it; out of the traffic always its driver. */
  'street.taken': { x: number; z: number; by: 'driver' | 'walker' | 'officer' | null };
  /** Career (src/game/street/career/): a message has come to the phone; one was read or the save was loaded. `unread` = how many wait. */
  'phone.message': { from: string; text: string; unread: number };
  'phone.read': { unread: number };
  /** Klingelstreich (src/game/street/streich/): what its plate shows; `left` = share of the time the streak still lives, `said` = shouted behind his back. null = nothing. */
  'streich.view': { view: { streak: number; points: number; best: number; left: number; note: string; tone: 'wait' | 'good' | 'bad'; said: string | null } | null };
  /** The course of the race that runs, for both maps: corner points along the roads from start to finish (a circuit: one lap). null = no race. */
  'map.course': { points: { x: number; z: number }[] | null };
  /** At every point passed in a race: the course from the next one on, the next few legs. null = no race. */
  'map.legs': { legs: { x: number; z: number }[][] | null };
  /** Every frame of a race: where the rivals are, each with the colour of its dot on the small map. null = no race. */
  'race.field': { rivals: { x: number; z: number; color: string }[] | null };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  /** Subscribe. Returns a function that unsubscribes. */
  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as Handler<never>);
    return () => set.delete(handler as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const h of [...set]) {
      try {
        (h as Handler<E[K]>)(payload);
      } catch (err) {
        console.error(`event handler for "${String(type)}" failed`, err);
      }
    }
  }
}

export type Events = EventBus<GameEvents>;
export const createEvents = (): Events => new EventBus<GameEvents>();
