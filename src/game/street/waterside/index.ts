// At the water beside a camp: fishing (switch `fishing`) and Titschen, skipping stones (switch `titschen`). He stands at the bank, the picture is
// fixed, one key does everything. Rules: fishing.ts, stones.ts. Models: models.ts.
import * as THREE from 'three';
import { prompt } from '../../../core/actions';
import { isOn } from '../../../core/switches';
import type { Events } from '../../../core/events';
import type { PlayerApi, WorldApi } from '../../../core/types';
import type { ListMenu, MenuItem } from '../../menu';
import { enter, Fishing, KINDS, readAlbum, weight, type Album, type Lost, type Water } from './fishing';
import WATERS from '@region/content/waterside/waters.json';
import { fish, float, Rings, rod, ROD, stone } from './models';
import { medalOf, THROWS, Titschen } from './stones';

export interface WatersideContext {
  scene: THREE.Scene;
  events: Events;
  world: WorldApi;
  player: PlayerApi;
  menu: ListMenu;
  /** The water of the map. */
  water(): { at(x: number, z: number): boolean; current(x: number, z: number): { x: number; z: number } } | null;
  /** The hour on the town's clocks. */
  hour(): number;
  /** The one line why not now, or null. */
  why(): string | null;
  earn(cents: number, label: string): void;
  commit(): void;
}
export interface WatersideSave {
  album?: Album;
  /** Most hops per place. */
  hops?: Record<string, number>;
}
/** He stands here, dry, and looks that way over the water. */
export interface Bank {
  x: number;
  z: number;
  heading: number;
  /** The camp beside it. */
  place: string;
}

export interface Waterside {
  readonly active: boolean;
  /** What one can do there, for a hint. */
  readonly hint: string;
  /** From this place in this direction (or in all): the nearest bank with open water before it. */
  bank(x: number, z: number, place: string, heading: number | null, reach: number): Bank | null;
  /** The list of what one can do there; `back`: what follows when he is done. */
  open(bank: Bank, back?: () => void): void;
  stop(): void;
  update(dt: number, quiet: boolean): void;
  save(): WatersideSave;
  restore(raw: unknown): void;
  debugState(): Record<string, unknown>;
}

const NEW_KIND = 1000; // cents
const EYE = 1.66;
const LOST: Record<Lost, string[]> = {
  early: ['Zu früh. Der hat dich gehört.', 'Der hat nur probiert. Geduld, Bruder.'],
  late: ['Weg. Du warst in Gedanken bei Nadine.', 'Zu spät. Der Wurm ist auch weg.'],
  broke: ['Schnur gerissen. Der erzählt das jetzt unten allen.', 'Knack. Zu doll gezogen.'],
  slack: ['Schnur zu locker. Er ist einfach gegangen.', 'Ausgehakt. Nicht mal tschüss gesagt.'],
};
const pickOne = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

export function createWaterside(c: WatersideContext): Waterside {
  const { events, player, world, menu } = c;
  let album: Album = {};
  let hops: Record<string, number> = {};
  let at: Bank | null = null;
  let back: (() => void) | null = null;
  let game: { sort: 'fish'; rules: Fishing } | { sort: 'stones'; rules: Titschen } | null = null;
  let [pressed, held] = [false, false];
  let yaw = 0;
  let t = 0;
  let note = '';
  let wait = 0;
  let seen: string | null = null;
  let tick = 0;
  let parts: { rod: THREE.Group; float: THREE.Group; line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>; stone: THREE.Mesh; rings: Rings } | null = null;
  let shown: THREE.Group | null = null;

  const sound = (name: string, gain: number): void => events.emit('sound.play', { name, gain });
  const level = (): number => {
    const p = spot(4);
    return world.groundAt(p.x, p.z) ?? world.standAt(at!.x, at!.z) ?? 0;
  };
  /** So many metres out on the water, where he looks. */
  const spot = (metres: number): { x: number; z: number } => ({ x: at!.x - Math.sin(at!.heading + yaw) * metres, z: at!.z - Math.cos(at!.heading + yaw) * metres });

  function bank(x: number, z: number, place: string, heading: number | null, reach: number): Bank | null {
    const water = c.water();
    if (!water) return null;
    let best: (Bank & { far: number; open: number }) | null = null;
    for (let i = 0; i < 16; i++) {
      const h = heading === null ? (i / 16) * Math.PI * 2 : heading + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.12;
      const [dx, dz] = [-Math.sin(h), -Math.cos(h)];
      let far = 0;
      while (far <= reach && !water.at(x + dx * far, z + dz * far)) far += 0.5;
      if (far > reach || far < 0.5) continue;
      let open = 0;
      while (open < 45 && water.at(x + dx * (far + open + 1), z + dz * (far + open + 1))) open += 3;
      if (open < 24) continue;
      if (best && far - open * 0.1 >= best.far - best.open * 0.1) continue;
      const d = far - 1;
      best = { x: x + dx * d, z: z + dz * d, heading: h, place, far, open };
    }
    return best && { x: best.x, z: best.z, heading: best.heading, place };
  }

  function build(): NonNullable<typeof parts> {
    if (parts) return parts;
    const line = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3)), new THREE.LineBasicMaterial({ color: 0x9aa4a8, transparent: true, opacity: 0.55 }));
    line.frustumCulled = false;
    parts = { rod: rod(), float: float(), line, stone: stone(), rings: new Rings() };
    for (const o of [parts.rod, parts.float, line, parts.stone, parts.rings.root]) c.scene.add(o);
    return parts;
  }
  function hide(): void {
    if (parts) for (const o of [parts.rod, parts.float, parts.line, parts.stone]) o.visible = false;
    dropFish();
  }
  function dropFish(): void {
    if (!shown) return;
    shown.removeFromParent();
    shown.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    shown = null;
  }

  function open(b: Bank, then?: () => void): void {
    const no = c.why();
    if (no) return events.emit('toast', { text: no });
    const known = KINDS.filter((k) => album[k.id]).length;
    const best = hops[b.place] ?? 0;
    let chosen = false;
    const go = (sort: 'fish' | 'stones') => (): void => ((chosen = true), menu.close(), begin(sort, b, then));
    const main = (): MenuItem[] => [
      ...(isOn('fishing') ? [{ id: 'water-fish', label: 'Angeln', detail: 'auswerfen, warten, anschlagen, ziehen · alle dürfen zurück', enabled: true, run: go('fish') }] : []),
      ...(isOn('titschen') ? [{ id: 'water-stones', label: 'Titschen', detail: best ? `Bestwert hier: ${best} Hopser${medalOf(best) ? ` (${medalOf(best)})` : ''}` : `${THROWS} Steine, der beste zählt`, enabled: true, run: go('stones') }] : []),
      ...(isOn('fishing') ? [{ id: 'water-album', label: 'Fischalbum', detail: `${known} von ${KINDS.length} Arten`, enabled: true, run: () => showAlbum(b, then) }] : []),
    ];
    menu.show({ id: 'waterside', title: 'Am Wasser', verb: 'machen', back: 'nix', rows: main, ...(then && { onClose: () => void (chosen || then()) }) });
  }
  function showAlbum(b: Bank, then?: () => void): void {
    menu.show({
      id: 'album', title: 'Fischalbum', note: 'Schwerster Fang je Art. Alle schwimmen wieder.', verb: 'zurück', back: 'zu',
      rows: () => KINDS.map((k) => {
        const a = album[k.id];
        const home = k.in.map((w) => WATERS[w]).join(' und ');
        return { id: `fish:${k.id}`, label: a ? `${k.name}: ${weight(a.kg)}` : '???', detail: a ? `${a.n}× gefangen · ${k.word}` : `${home}${k.when ? `, eher ${k.when === 'night' ? 'nachts' : 'am Tag'}` : ''}`, enabled: true, run: () => open(b, then) };
      }),
      ...(then && { onClose: then }),
    });
  }

  function begin(sort: 'fish' | 'stones', b: Bank, then?: () => void): void {
    const first = !at;
    at = b;
    back = then ?? null;
    yaw = 0;
    t = 0;
    note = '';
    seen = null;
    wait = 0.35; // the click that chose the row
    [pressed, held] = [false, false];
    build();
    hide();
    if (sort === 'fish') {
      const stream = c.water()?.current(b.x - Math.sin(b.heading) * 12, b.z - Math.cos(b.heading) * 12) ?? { x: 0, z: 0 };
      const water: Water = Math.hypot(stream.x, stream.z) > 0.05 ? 'river' : 'lake';
      game = { sort, rules: new Fishing(water, () => c.hour() >= 18 || c.hour() < 7) };
      events.emit('arcade.start', { id: 'angeln', name: 'Angeln', rule: 'Halten und loslassen: auswerfen. Taucht der Schwimmer: drücken.', keys: [`${prompt('fire')} – halten, loslassen`, `${prompt('decline')} – aufhören`], world: true });
    } else {
      game = { sort, rules: new Titschen() };
      events.emit('arcade.start', { id: 'titschen', name: 'Titschen', rule: 'Halten, im hellen Moment loslassen.', keys: [`${prompt('fire')} – halten, loslassen`, `${prompt('decline')} – aufhören`], world: true });
    }
    if (first) {
      events.emit('screen.dip', {});
      player.teleport(b.x, b.z, b.heading);
      player.setInputMode('arcade');
      events.emit('hud.quiet', { on: true });
    }
    view();
  }

  function stop(): void {
    if (!at) return;
    const then = back;
    at = null;
    back = null;
    game = null;
    hide();
    player.setCamera(null);
    player.setInputMode('normal');
    events.emit('hud.quiet', { on: false });
    events.emit('arcade.close', {});
    then?.();
  }

  const eye = new THREE.Vector3();
  function view(): void {
    const y = (world.standAt(at!.x, at!.z) ?? level()) + EYE + 0.01 * Math.sin(t * 1.2);
    eye.set(at!.x, y, at!.z);
    player.setCamera({ x: eye.x, y, z: eye.z, heading: at!.heading + yaw, pitch: -0.13, fov: 55 });
  }
  const local = new THREE.Vector3();
  const turn = new THREE.Euler(0, 0, 0, 'YXZ');
  /** A place in the frame of the eye: right, up, ahead. */
  const before = (right: number, up: number, ahead: number): THREE.Vector3 => local.set(right, up, -ahead).applyEuler(turn.set(-0.13, at!.heading + yaw, 0)).add(eye);

  // ---------------------------------------------------------------- fishing
  function fishing(g: Fishing, dt: number): void {
    const p = build();
    const was = g.phase;
    if ((g.phase === 'landed' || g.phase === 'lost') && g.t > 0.9 && pressed) (dropFish(), g.again(), (pressed = false), (note = ''));
    g.step(dt, pressed, held);
    const y = level();
    if (g.phase !== was) {
      if (g.phase === 'fly') sound('cloth', 0.35);
      if (g.phase === 'wait') (sound('drip', 1), p.rings.add(spot(g.metres).x, y, spot(g.metres).z, 0.8));
      if (g.phase === 'bite') sound('splash_car', 0.12);
      if (g.phase === 'lost') ((note = pickOne(LOST[g.lost!])), sound('ui_back', 0.6));
      if (g.phase === 'landed') landed(g);
    }
    // the rod: back while he winds up, bent down by the fish
    const lift = g.phase === 'wind' ? 0.25 + g.power * 0.7 : g.phase === 'fly' ? 0.1 : g.phase === 'fight' ? 0.5 - g.tension * 0.32 : 0.28;
    p.rod.visible = g.phase !== 'landed';
    p.rod.position.copy(before(0.34, -0.42, 0.7));
    p.rod.rotation.set(lift, at!.heading + yaw + 0.1, 0, 'YXZ');
    const tip = new THREE.Vector3(0, 0, -ROD).applyEuler(p.rod.rotation).add(p.rod.position);
    // the float
    const out = ['fly', 'wait', 'bite', 'fight'].includes(g.phase);
    p.float.visible = p.line.visible = out;
    if (out) {
      const k = g.phase === 'fly' ? Math.min(1, g.t / 0.9) : 1;
      const side = g.phase === 'fight' ? Math.sin(g.t * 1.7) * (g.pulls ? 1.6 : 0.7) : 0;
      const w = spot(g.metres * (0.2 + 0.8 * k));
      const h = at!.heading + yaw;
      const under = g.phase === 'bite' ? 0.2 : g.phase === 'fight' ? 0.1 + 0.1 * g.tension : 0.07 * g.twitch;
      p.float.position.set(w.x + Math.cos(h) * side, y + 0.02 - under + 0.012 * Math.sin(t * 2.3) + (g.phase === 'fly' ? 5 * k * (1 - k) + (1 - k) * 1.5 : 0), w.z - Math.sin(h) * side);
      p.float.rotation.z = 0.12 * Math.sin(t * 1.7) + (g.phase === 'fight' ? 0.7 : 0);
      if ((tick -= dt) <= 0 && ((g.phase === 'wait' && g.twitch > 0.3) || g.phase === 'bite' || g.phase === 'fight')) {
        tick = g.phase === 'fight' ? 0.35 : 0.25;
        const wide = g.pulls && g.phase === 'fight' ? 1.3 : g.phase === 'bite' ? 1 : 0.5;
        if (g.metres > 4) p.rings.add(p.float.position.x, y, p.float.position.z, wide);
        if (wide === 1.3) p.rings.splash(p.float.position.x, y, p.float.position.z, 0.22);
        if (g.phase !== 'bite') sound('drip', 0.6);
      }
      const pos = p.line.geometry.getAttribute('position');
      const sag = g.phase === 'fight' ? 0.5 * (1 - Math.min(1, g.tension)) : 0.7;
      for (let i = 0; i < 14; i++) {
        const s = i / 13;
        pos.setXYZ(i, tip.x + (p.float.position.x - tip.x) * s, tip.y + (p.float.position.y + 0.15 - tip.y) * s - sag * 4 * s * (1 - s) * 0.6, tip.z + (p.float.position.z - tip.z) * s);
      }
      pos.needsUpdate = true;
    }
    if (shown) {
      // held up for a moment, then back into the water it goes
      const gone = Math.max(0, g.t - 2.6);
      shown.position.copy(before(0, -0.12 - gone * gone * 2.4, 1.15 + gone * 0.8 + shown.userData.long * 0.55));
      shown.rotation.set(0, at!.heading + yaw + 0.18 * Math.sin(g.t * 9) * Math.exp(-g.t * 0.5) + 0.15, 0.08 * Math.sin(g.t * 11) * Math.exp(-g.t * 0.4));
      if (gone > 0.75) {
        dropFish();
        sound('splash_car', 0.2);
        const w = spot(2.5);
        for (const s of [0.5, 1.1]) p.rings.add(w.x, y, w.z, s);
        p.rings.splash(w.x, y, w.z, 0.4);
      }
    }
    events.emit('arcade.state', {
      countdown: null, score: 0, left: 0, total: 0, crosshair: false, cover: 0,
      bars: g.phase === 'wind' ? [{ id: 'cast', label: 'Weite', value: g.power, text: `${Math.round(5 + 19 * g.power)} m` }]
        : g.phase === 'fight' ? [{ id: 'line', label: 'Schnur', value: Math.min(1, g.tension), text: g.pulls ? 'LOSLASSEN' : 'ziehen', alarm: g.tension > 0.75 }, { id: 'far', label: 'Fisch', value: Math.min(1, g.metres / 24), text: `${Math.max(1, Math.round(g.metres))} m` }] : [],
      note: g.phase === 'bite' ? 'JETZT!' : g.phase === 'landed' || g.phase === 'lost' ? `${note}` : g.phase === 'wait' ? (g.twitch > 0.2 ? 'Er probiert …' : 'Warten.') : '',
      ...(g.phase === 'bite' && { big: '!' }),
      ...(g.phase === 'landed' && { big: weight(g.fish!.kg) }),
    });
  }
  function landed(g: Fishing): void {
    const { kind, kg } = g.fish!;
    const { fresh, best } = enter(album, kind.id, kg);
    note = `${kind.name}${fresh ? ', neu im Album' : best ? ', dein schwerster' : ''}. ${kind.word}`;
    shown = fish(kind, kg);
    shown.userData.long = new THREE.Box3().setFromObject(shown).getSize(new THREE.Vector3()).x;
    c.scene.add(shown);
    sound('splash_car', 0.25);
    sound('ui_confirm', 0.7);
    if (fresh) c.earn(NEW_KIND, `Wette: ${kind.name}`);
    c.commit();
  }

  // ---------------------------------------------------------------- stones
  function stones(g: Titschen, dt: number): void {
    const p = build();
    if (g.phase === 'over' && pressed && g.t > 0.6) return begin('stones', at!, back ?? undefined);
    const did = g.step(dt, pressed, held);
    const y = level();
    p.stone.visible = g.phase !== 'sunk' && g.phase !== 'over';
    if (g.phase === 'fly') {
      const w = spot(g.at.metres);
      p.stone.position.set(w.x, y + 0.04 + g.at.high, w.z);
      p.stone.rotation.y += dt * 26;
    } else {
      const wind = g.phase === 'wind' ? g.power : 0;
      p.stone.position.copy(before(0.42 + 0.22 * wind, -0.36 + 0.05 * wind, 1.05 - 0.35 * wind));
      p.stone.rotation.set(0, at!.heading, 0);
    }
    if (did) {
      const w = spot(g.way[did === 'hop' ? g.count - 1 : g.way.length - 1]!);
      p.rings.add(w.x, y, w.z, did === 'hop' ? 0.9 : 1.6);
      p.rings.splash(w.x, y, w.z, did === 'hop' ? 0.2 : 0.3);
      sound(did === 'hop' ? 'drip' : 'splash_car', did === 'hop' ? 1 : 0.16);
      if (did === 'sink') {
        const medal = medalOf(g.hops);
        const record = g.hops > (hops[at!.place] ?? 0);
        if (record) ((hops[at!.place] = g.hops), c.commit());
        note = g.hops === 0 ? 'Plumps. Das war kein Titschen, das war Steinewerfen.' : `${g.hops} Hopser${medal ? `, ${medal}` : ''}${record ? ', Bestwert hier' : ''}.`;
        sound(medal ? 'ui_confirm' : 'ui_back', 0.5);
      }
    }
    const { stone: s } = g;
    const good = Math.abs(g.power - s.sweet) < 0.07;
    events.emit('arcade.state', {
      countdown: null, score: g.best, left: THROWS - g.thrown, total: THROWS, crosshair: false, cover: 0,
      bars: g.phase === 'wind' ? [{ id: 'arm', label: 'Arm', value: g.power, text: good ? 'JETZT' : g.power < s.sweet ? 'zu steil' : 'zu tief', alarm: g.power > s.sweet + 0.07 }] : [],
      note: g.phase === 'over' ? `Bester Stein: ${g.best}. ${prompt('fire')} – fünf neue` : g.phase === 'ready' ? (g.thrown ? s.name : `${s.name}. 4 ist Bronze, 7 Silber, 10 Gold.`) : g.phase === 'sunk' ? note : '',
      ...(g.phase === 'fly' && g.count > 0 && { big: String(g.count) }),
      ...(g.phase === 'sunk' && { big: String(g.hops) }),
    });
  }

  events.on('input.aim', (a) => {
    if (!at || menu.open) return;
    pressed ||= a.primary && wait <= 0;
    held = a.primaryHeld;
    const still = game?.rules.phase === 'ready' || game?.rules.phase === 'wind';
    if (still) yaw = Math.max(-0.5, Math.min(0.5, yaw - a.dx));
  });
  events.on('input.decline', () => {
    if (at && !menu.open) stop();
  });

  return {
    hint: [isOn('fishing') && 'Angeln', isOn('titschen') && 'Titschen'].filter(Boolean).join(', '),
    get active() {
      return at !== null;
    },
    bank,
    open,
    stop,
    update(dt, quiet) {
      parts?.rings.update(dt);
      if (!at || !game) return;
      t += dt;
      wait -= dt;
      if (c.why()) return stop();
      if (!quiet) {
        view();
        if (game.sort === 'fish') fishing(game.rules, dt);
        else stones(game.rules, dt);
        if (game) seen = game.rules.phase;
      }
      pressed = false;
    },
    save: () => ({ album, hops }),
    restore(raw) {
      const s = (raw && typeof raw === 'object' ? raw : {}) as WatersideSave;
      back = null;
      stop();
      album = readAlbum(s.album);
      hops = Object.fromEntries(Object.entries(s.hops ?? {}).filter(([, n]) => typeof n === 'number'));
    },
    debugState: () => ({
      at, sort: game?.sort ?? null, phase: seen, album, hops,
      ...(game?.sort === 'fish' && { fish: game.rules.fish && { id: game.rules.fish.kind.id, kg: game.rules.fish.kg }, tension: game.rules.tension, pulls: game.rules.pulls, metres: game.rules.metres, twitch: game.rules.twitch, lost: game.rules.lost }),
      ...(game?.sort === 'stones' && { power: game.rules.power, sweet: game.rules.stone.sweet, thrown: game.rules.thrown, best: game.rules.best, count: game.rules.count }),
    }),
  };
}
