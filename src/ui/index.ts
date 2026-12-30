// Interface: start screen, on-screen display, dialogue box, map, pause menu. All HTML, German.
import { AVATAR_CSS } from '../avatar/page';
import type { Avatar } from '../avatar/choice';
import type { Cheats } from '../cheats';
import type { Events } from '../core/events';
import { isOn } from '../core/switches';
import type { SaveService } from '../core/save';
import type { WorldApi } from '../core/types';
import type { StreetOverview } from '../game/street';
import type { Career } from '../game/street/career';
import type { Calendar } from '../game/calendar';
import { controlsPage, remapScreen } from './controls';
import { show } from './dom';
import { createHud } from './hud';
import { HUD_CSS } from './hud-style';
import { FACE_CSS, loadFace } from './look';
import { createMap } from './map';
import { moveFocus, type Dir } from './navigate';
import { Prompts } from './prompts';
import type { Shell } from './menu-shell';
import { KEYS, pauseMenu, sharedPages, startScreen } from './screens';
import { LOADING_CSS } from './loading';
import { SCREENS_CSS } from './screens-style';
import { SPEED_STYLE, speedOverlay } from './speed';
import { CSS } from './style';

export interface UiContext {
  root: HTMLElement;
  events: Events;
  save: SaveService;
  world: WorldApi;
  /** The words on the start screen beside "Neues Spiel": they name the place where the game begins. */
  intro(): string;
  /** Vehicles and races of the free-roam game; null while it is off. */
  street(): StreetOverview | null;
  /** Level and messages; null while the career is off. */
  career(): Career | null;
  /** The date and the town's events; null while they are off. */
  calendar(): Calendar | null;
  /** Asked for once the game runs; the cheats are made after the interface. */
  cheats(): Cheats;
  /** Loads the bodies the player can choose from (src/avatar/). */
  fetchFigures(): void;
}

/** For the debug hook. */
export interface Ui {
  mapState(): Record<string, unknown>;
  /** For parts of the interface that are made outside it. */
  prompts: Prompts;
}

export function createUi(ctx: UiContext): Ui {
  const { root, events } = ctx;
  const style = document.createElement('style');
  style.textContent = FACE_CSS + CSS + HUD_CSS + SPEED_STYLE + SCREENS_CSS + LOADING_CSS + AVATAR_CSS;
  document.head.append(style);
  loadFace().catch(() => {}); // without it the next face of the list serves

  const prompts = new Prompts(events);
  let padId: string | null = null;
  const hud = createHud(events, prompts);
  /** The menu that is open below the pages with the keys. */
  const menuBelow = (): Shell | null => (!pause.el.hidden ? pause.shell : !start.el.hidden ? start.shell : null);
  // focus goes back to the screen below when one of these closes
  let from: HTMLElement | null = null;
  const refocus = (): void => (!controls.el.hidden ? controls.el.querySelector<HTMLElement>('button')?.focus() : from?.offsetParent ? from.focus() : menuBelow()?.refocus());
  const over = (open: () => void): void => {
    from = document.activeElement as HTMLElement | null;
    open();
  };
  const remap = remapScreen(events, prompts, refocus);
  const controls = controlsPage(events, prompts, KEYS, () => remap.open(padId), refocus);
  const shared = sharedPages(root, events, prompts, () => over(controls.open), () => over(() => remap.open(padId)));
  events.on('quality.changed', (q) => shared.showQuality(q.level, q.auto));
  const start = startScreen(ctx.save.hasSave(), (fresh, who) => (who && events.emit('avatar.set', { who }), events.emit('game.start', { fresh })), prompts, shared, ctx.intro, ctx.fetchFigures);

  // ---- what the pages of the pause menu ask for
  let me: { x: number; z: number } | null = null;
  let money = 0;
  let garage: { x: number; z: number } | null = null;
  let miniGame = false;
  events.on('player.moved', (p) => (me = p));
  events.on('money.changed', (m) => (money = m.balance));
  events.on('map.marks', ({ marks }) => (garage = marks.find((m) => m.kind === 'garage') ?? null));
  events.on('arcade.start', (a) => (miniGame = !(a.world && ctx.street()))); // a race on the road is no mini-game
  events.on('arcade.close', () => (miniGame = false));
  const mapNow = (): { cx: number; cz: number; zoom: number; waypoint: { x: number; z: number } | null } => map.debugState() as ReturnType<typeof mapNow>;
  const near = (a: { x: number; z: number } | null, b: { x: number; z: number }): boolean => a !== null && Math.hypot(a.x - b.x, a.z - b.z) < 4;
  /** The way-point belongs to the map screen. It is set as a controller does it: crosshair on the place, one press; nothing of it is drawn. */
  function setWay(to: { x: number; z: number }): boolean {
    if (near(mapNow().waypoint, to)) return true; // a second press there would clear it
    map.open();
    map.zoomBy(99);
    const v = mapNow();
    map.pan((to.x - v.cx) * v.zoom, (to.z - v.cz) * v.zoom);
    map.mark();
    map.close();
    return near(mapNow().waypoint, to);
  }
  const pause = pauseMenu(
    {
      root, world: ctx.world, street: ctx.street, career: ctx.career, cheats: ctx.cheats, calendar: ctx.calendar, setWay,
      me: () => me,
      money: () => money,
      garage: () => garage,
      waypoint: () => mapNow().waypoint,
      resume: () => setPaused(false),
      photo: () => (setPaused(false), events.emit('photo.open', {})),
      busy: () => dialogueOpen || miniGame,
      play: (who: Avatar) => events.emit('avatar.set', { who }),
      say: (text) => pause.shell.say(text),
    },
    () => (dialogueOpen || miniGame ? pause.shell.say('Gerade nicht. Erst fertig machen.') : mapFromPause()),
    prompts,
    shared,
  );
  const map = createMap(events, ctx.world, () => setMap(false), prompts);
  events.on('waypoint.ask', (to) => void setWay(to));
  hud.prepend(map.radar.el);
  show(hud, false);
  root.append(speedOverlay(events), start.el, hud, map.el, pause.el, controls.el, remap.el);

  let ready = false;
  let playing = false;
  let paused = false;
  let dialogueOpen = false;
  let captured = false;
  let pausedByLostMouse = 0;
  /** The map was opened from the pause menu and leads back there. */
  let mapOverPause = false;

  function setPaused(on: boolean): void {
    if (!playing || paused === on) return;
    paused = on;
    if (!on) {
      remap.cancel();
      controls.back();
      pause.message('');
    }
    show(pause.el, on);
    if (on) pause.shell.open();
    else (document.activeElement as HTMLElement | null)?.blur();
    events.emit('game.paused', { paused: on });
  }

  function mapFromPause(): void {
    mapOverPause = true;
    show(pause.el, false);
    map.open();
  }
  // a jump on the map goes on with the game (the map has closed itself, the pause menu stands again)
  events.on('map.jump', () => setPaused(false));

  /** The map stops the game like the pause menu does; never both at once, never during a talk. */
  function setMap(on: boolean): void {
    if (mapOverPause && !on) {
      mapOverPause = false;
      map.close();
      show(pause.el, true);
      pause.shell.refocus();
      return;
    }
    if (!playing || map.isOpen === on || (on && (paused || dialogueOpen))) return;
    paused = on;
    if (on) map.open();
    else map.close();
    events.emit('game.paused', { paused: on });
  }
  // from the action `map`; while it is open the map reads the keys itself
  events.on('map.toggle', () => setMap(!map.isOpen));

  // the shaders take the last part of the bar
  const bytes = isOn('warmUp') ? 0.85 : 1;
  events.on('load.progress', (p) => start.progress(p.total > 0 ? Math.min(1, p.loaded / p.total) * bytes : 0, 1));
  events.on('load.shaders', (p) => start.progress(bytes + (1 - bytes) * p.share, 1));
  events.on('load.error', (e) => start.error(e.message));
  events.on('game.ready', () => {
    ready = true;
    start.ready();
  });
  // also raised by the debug hook, so the screen goes away on the event, not on the click
  events.on('game.start', () => {
    if (!ready || playing) return;
    playing = true;
    show(start.el, false);
    show(hud, true);
  });
  events.on('photo.camera', ({ on }) => (paused = on)); // the camera stops the game as the map does
  events.on('dialogue.show', () => (dialogueOpen = true));
  events.on('dialogue.hide', () => (dialogueOpen = false));

  /** The open list closes with Escape (MenuSpec.esc). */
  let escCloses = false;
  events.on('menu.show', ({ esc }) => void (escCloses = !!esc));
  events.on('menu.hide', () => void (escCloses = false));

  events.on('input.pointer_lock', ({ locked }) => {
    const lost = captured && !locked;
    captured = locked;
    if (lost && playing && !paused && !dialogueOpen) {
      pausedByLostMouse = performance.now();
      if (escCloses) return events.emit('input.decline', {});
      setPaused(true);
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code !== 'Escape' && e.code !== 'KeyP') return;
    // Esc releases the captured mouse, which has just opened the menu: the same key press must not close it
    if (e.code === 'Escape' && performance.now() - pausedByLostMouse < 300) return;
    if (remap.cancel() || controls.back()) return; // one page back
    if (e.code === 'Escape' && menuBelow()?.back()) return;
    if (e.code === 'Escape' && escCloses && !paused) return events.emit('input.decline', {});
    setPaused(!paused);
  });

  // ---- moving through a menu, the same for keys and controller
  const screenOnTop = (): HTMLElement | null => [remap.el, controls.el, pause.el, start.el].find((el) => !el.hidden) ?? null;
  function go(dir: Dir): void {
    const screen = screenOnTop();
    if (!screen || (screen === start.el && !ready)) return;
    const shell = menuBelow();
    if (shell?.el === screen) shell.move(dir);
    else moveFocus(screen, dir);
  }
  function confirm(): void {
    const screen = screenOnTop();
    if (!screen || (screen === start.el && !ready)) return;
    const shell = menuBelow();
    if (shell?.el === screen) shell.confirm();
    else if (screen.contains(document.activeElement)) (document.activeElement as HTMLElement).click();
    else moveFocus(screen, 'down');
  }
  const DIRS: Record<string, Dir> = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || map.isOpen || !screenOnTop()) return;
    const dir = DIRS[e.code];
    const yes = e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'KeyE';
    if (!dir && !yes) return;
    e.preventDefault(); // the browser would press the button or move the slider a second time
    if (dir) go(dir);
    else if (!e.repeat) confirm();
  });

  // ---- controller: menus and pause
  /** The left stick moves the map; only the d-pad goes through the legend. */
  let stickAt = -Infinity;
  const stickPans = (): boolean => performance.now() - stickAt < 30;
  events.on('input.action', ({ action }) => {
    if (action === 'map') return setMap(!map.isOpen);
    if (map.isOpen) {
      if (action === 'pause' || action === 'menuBack') setMap(false);
      else if (action === 'menuConfirm') map.mark();
      else if (action === 'mapJump') map.jumpHere();
      else if (stickPans()) return;
      else if (action === 'menuUp') map.kind(-1);
      else if (action === 'menuDown') map.kind(1);
      else if (action === 'menuLeft') map.jump(-1);
      else if (action === 'menuRight') map.jump(1);
      return;
    }
    if (action === 'pause') return setPaused(!paused);
    if (!screenOnTop()) return;
    if (action === 'menuUp') go('up');
    else if (action === 'menuDown') go('down');
    else if (action === 'menuLeft') go('left');
    else if (action === 'menuRight') go('right');
    else if (action === 'menuConfirm') confirm();
    else if (action === 'tabPrev' || action === 'tabNext') menuBelow()?.el === screenOnTop() && menuBelow()?.tab(action === 'tabNext' ? 1 : -1);
    else if (action === 'menuBack' && !controls.back() && !menuBelow()?.back()) setPaused(false);
  });
  events.on('input.menu_sticks', ({ left, right, triggers, dt }) => {
    if (map.isOpen) {
      map.pan((left.x + right.x) * 700 * dt, (left.y + right.y) * 700 * dt);
      if (triggers) map.zoomBy(Math.exp(triggers * 1.6 * dt));
    } else {
      const screen = screenOnTop();
      const shell = menuBelow();
      if (shell?.el === screen) shell?.scroll(right.y * 950 * dt);
      else screen?.scrollBy(0, right.y * 950 * dt);
    }
    if (left.x || left.y) stickAt = performance.now();
  });
  events.on('controller.unknown', ({ id }) => {
    padId = id;
    if (!map.isOpen) over(() => remap.open(id));
  });
  events.on('input.pad', (p) => {
    padId = p.connected ? p.id : null;
    if (!p.connected) {
      if (prompts.device === 'pad' && playing && !paused) {
        setPaused(true); // batteries empty or cable out: nobody is at the wheel
        pause.message('Der Controller ist getrennt. Verbinde ihn wieder oder spiel mit Tastatur und Maus weiter.');
      }
    } else if (!p.usable) events.emit('toast', { text: 'Dieser Controller ist unbekannt. Öffne die Pause ({pause}) und drücke dort eine Taste am Controller, um ihn zuzuordnen.', seconds: 10 });
  });

  return { mapState: map.debugState, prompts };
}
