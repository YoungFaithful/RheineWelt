// Klingelstreich in the world (switch `klingelstreich`): the bell in reach and its key, who comes to the door or the
// window, whether he sees the player, what follows, and the plate. The rules are in rules.ts, the bells in homes.ts.
import type * as THREE from 'three';
import { prompt } from '../../../core/actions';
import type { Events } from '../../../core/events';
import type { Models } from '../../../core/models';
import { formatEuro } from '../../../core/money';
import { isOn } from '../../../core/switches';
import type { PlayerApi, PursuitApi, Vec3, WorldApi } from '../../../core/types';
import { dark } from '../../../world/night/dark';
import { seeded } from '../jobs/addresses';
import { bellAt, before, homesNear, windowsNear, windowsOf, type Home, type HouseChunk, type Opening } from './homes';
import { Tongue, type Mood } from './lines';
import { Resident } from './resident';
import { DARE, Dare, Look, STREICH, Streak, gaze, noticed, temper, type Answer, type Glimpse, type How } from './rules';
import { click, door as doorSound, ring, ringAll, type Bell, type Out } from './sound';
import { Bubble, Lit } from './view';

/** The mixing desk of the game, as far as the bells need it. */
export type Desk = Out;

export interface StreichContext {
  scene: THREE.Scene;
  events: Events;
  world: WorldApi;
  player: PlayerApi;
  models: Models;
  audio?: () => { readonly desk: Desk | null };
  pursuit(): PursuitApi;
  /** Hour of the day with its share, or null without a clock. */
  hour(): number | null;
  pay(cents: number, label: string): void;
  commit(): void;
  /** This message has come to his phone. */
  told(sms: string): boolean;
}

export type StreichNews = 'won';

export interface Streich {
  /** `quiet`: a talk or a list has him. `free`: no race and no job runs. */
  update(dt: number, quiet: boolean, free: boolean): void;
  action(e: string): { hint: string; run: () => void } | null;
  is(what: StreichNews): boolean;
  save(): unknown;
  restore(raw: unknown): void;
  debugState(): Record<string, unknown>;
  /** For tests: the homes with a bell about a point. */
  homes(x: number, z: number, r: number): Home[];
}

/** One ring and all that comes of it. */
interface Visit {
  home: Home;
  how: How;
  answer: Answer;
  look: Look;
  dog: number;
  /** Where he stood when he rang. */
  from: Vec3;
  night: boolean;
  who: Resident | null;
  /** The opening somebody looks out of when it is a window, and the other windows of the chorus. */
  windows: Opening[];
  lights: Lit[];
  /** What goes on once he was seen, or once they give up; and seconds of it. */
  then: 'shut' | 'scold' | 'chase' | 'police' | 'stroll' | null;
  t: number;
  /** Lines still to come: seconds, and out of which window (−1: the resident). */
  says: { at: number; mood: Mood; window: number }[];
}

/** So many doors may be busy with him at a time. */
const MOST = 3;
/** Farther off nobody is heard or seen any more: the figures go. */
const FAR = 110;
const LABEL = 'Klingelstreich';
/** `aerger` for a call to the police. */
const CALL = 5;

export function createStreich(c: StreichContext): Streich | null {
  if (!isOn('klingelstreich')) return null;
  const { events, world, player } = c;
  const random = Math.random;
  const streak = new Streak();
  const dare = new Dare();
  const tongue = new Tongue(random);
  const visits: Visit[] = [];
  /** Windows of the street that wake up at night: when each goes on and off again. */
  const wakes: { at: Opening; on: number; off: number; lit: Lit | null }[] = [];
  let bubbles: { bubble: Bubble; who: Resident | null }[] = [];
  let homes: Home[] = [];
  let looked = { x: Infinity, z: Infinity, in: 0 };
  let at: Home | null = null;
  let quietNow = true;
  let explained = false;
  let view = 0;
  let note = { text: '', tone: 'wait' as 'wait' | 'good' | 'bad', left: 0 };
  let said = { text: '', left: 0 };
  let shown = '';
  let told = false;

  const chunks = (): readonly HouseChunk[] => (world.houses?.chunks ?? []) as readonly HouseChunk[];
  const isNight = (): boolean => dark.value > 0.5;
  const hour = (): number => c.hour() ?? (isNight() ? 23 : 15);
  const own = (h: Home, what: string): number => seeded(`${h.id} ${what}`)();
  const away = (h: Opening): number => {
    const p = player.getPosition();
    return Math.hypot(p.x - h.x, p.z - h.z);
  };
  const desk = (): Desk | null => c.audio?.().desk ?? null;
  const heard = (h: Opening): number => Math.max(0, 1 - away(h) / 45) ** 1.5;
  const tell = (text: string, tone: typeof note.tone, seconds = 2.6): void => void (note = { text, tone, left: seconds });
  const eyeAt = (o: Opening, up: number, out: number): Vec3 => ({ x: o.x + Math.sin(o.yaw) * out, y: o.y + up, z: o.z + Math.cos(o.yaw) * out });

  events.on('player.moved', (p) => void (view = p.view));
  events.on('input.decline', () => {
    if (at?.kind === 'flats' && !quietNow) press(at, 'all');
  });

  /** In the air over his head when the player looks that way, else at the bottom of the picture. */
  function speak(v: Visit, mood: Mood, window = -1): void {
    const text = tongue.say(mood);
    const seconds = 1.6 + text.length * 0.045;
    const o = v.windows[window];
    const from = o ? { x: o.x, y: o.y + o.h + 0.25, z: o.z } : v.who?.head;
    if (!from) return;
    const p = player.getPosition();
    const d = Math.hypot(from.x - p.x, from.z - p.z);
    if (d > 60) return;
    const off = Math.atan2(-(from.x - p.x), -(from.z - p.z)) - view;
    if (d > 2 && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.6) {
      bubbles = bubbles.filter((b) => b.who !== v.who || !!o || (b.bubble.dispose(), false));
      bubbles.push({ bubble: new Bubble(c.scene, text, from, seconds), who: o ? null : v.who });
    } else said = { text, left: seconds };
  }

  // ---------------------------------------------------------------- the finger on the bell
  function press(home: Home, how: How): void {
    if (visits.length >= MOST || visits.some((v) => v.home.id === home.id)) return;
    const night = isNight();
    const dog = own(home, 'dog') < STREICH.dog;
    const answer = streak.ring(home.id, how, { hour: hour(), night, dog, kind: home.kind }, random);
    const o = desk();
    if (answer.who === 'off') {
      if (o) click(o);
      return tell('Klingel abgestellt. Such dir ne andere.', 'bad');
    }
    if (o && how === 'all') ringAll(o);
    else if (o) ring(o, home.kind === 'flats' ? 'summer' : (['gong', 'gong', 'schelle'] satisfies Bell[])[Math.floor(own(home, 'bell') * 3)]!);
    let windows = answer.who === 'window' || how === 'all' ? windowsOf(chunks(), home) : [];
    // a window beside the door is the one of the stairs: somebody leans out farther up or to the side
    if (windows.length > 3 && answer.who === 'window') windows = windows.slice(Math.floor(random() * 3));
    windows = windows.slice(0, how === 'all' ? 6 : 1);
    if (answer.who === 'window' && !windows.length) answer.who = 'door';
    visits.push({
      home, how, answer, night, windows, dog: dog && answer.who !== 'nobody' ? 0.35 : Infinity, from: { ...player.getPosition() }, look: new Look(answer.delay, random() < 0.5 ? 1 : -1),
      who: answer.who === 'door' ? new Resident(c, home, seeded(home.id)) : null, lights: [], then: null, t: 0, says: [],
    });
    if (!explained) {
      explained = true;
      events.emit('toast', { text: 'Weg hier! Um die Ecke, hinter ein Auto, Hauptsache keiner sieht dich, wenn die Tür aufgeht.', seconds: 6 });
    }
  }

  // ---------------------------------------------------------------- the door
  function open(v: Visit): void {
    const o = desk();
    if (v.answer.who === 'window') v.lights.push(new Lit(c.scene, v.windows[0]!, 'person'));
    else {
      if (o) doorSound(o, true, heard(v.home));
      v.lights.push(new Lit(c.scene, v.home, 'hall'));
      v.windows.forEach((w, i) => v.lights.push(new Lit(c.scene, w, i < 2 ? 'person' : 'room')));
      v.who!.comeOut();
    }
    const window = v.answer.who === 'window' ? 0 : -1;
    v.says.push({ at: 0.35, mood: v.answer.waiting ? 'waiting' : v.answer.nth > 1 ? 'again' : v.night ? 'night' : 'who', window });
    if (v.how === 'all') v.says.push({ at: 1.5, mood: 'chorus', window: 0 }, { at: 2.6, mood: 'chorus', window: 1 });
    if (v.night) wake(v.home, v.how === 'all' ? 12 : 6);
  }

  /** At night one door that opens is heard in the whole street. */
  function wake(h: Home, n: number): void {
    const all = windowsNear(chunks(), h.x, h.z, 45).filter((w) => Math.hypot(w.x - h.x, w.z - h.z) > 6);
    for (let i = 0; i < n && all.length; i++) {
      const [w] = all.splice(Math.floor(random() * all.length), 1);
      const on = 0.6 + random() * 3;
      wakes.push({ at: w!, on, off: on + 7 + random() * 8, lit: null });
    }
  }

  /** What door and windows have of him. */
  function glimpses(v: Visit): Glimpse[] {
    const p = player.getPosition();
    const him = { x: p.x, y: p.y + 1.2, z: p.z };
    const eyes = v.answer.who === 'window' ? [eyeAt(v.windows[0]!, 0.7, 0.3)] : [eyeAt(v.home, 1.6, 0.6), ...v.windows.slice(0, 2).map((w) => eyeAt(w, 0.7, 0.3))];
    return eyes.map((e) => {
      const distance = Math.hypot(p.x - e.x, p.z - e.z);
      return { distance, off: Math.atan2(p.x - e.x, p.z - e.z) - v.home.yaw, clear: distance < STREICH.reach && player.body.sees(e, him) };
    });
  }

  function seen(v: Visit): void {
    const p = player.getPosition();
    const was = streak.over();
    dare.lost();
    const stood = Math.hypot(p.x - v.from.x, p.z - v.from.z) < 1.2 && away(v.home) < 4;
    v.then = temper({ stood, night: v.night, nth: v.answer.nth, how: v.how, atDoor: v.who !== null }, random);
    v.t = 0;
    const window = v.who ? -1 : 0;
    if (!stood) events.emit('deed.done', { deed: 'streich', x: p.x, z: p.z });
    v.says = [{ at: 0.5, mood: stood ? 'stood' : v.then === 'chase' ? 'chase' : v.then === 'police' ? 'police' : 'seen', window }];
    if (v.then !== 'chase') v.who?.scold();
    tell(v.then === 'chase' ? 'Erwischt! LAUF!' : was > 1 ? `Erwischt! Serie von ${was} ist hin` : 'Erwischt!', 'bad', 4);
    c.commit();
  }

  function unseen(v: Visit): void {
    const won = streak.away({ how: v.how, night: v.night, near: v.look.near, waiting: v.answer.waiting });
    const street = world.nearestRoad(v.home.x, v.home.z, { for: 'car', maxDistance: 60 })?.name ?? null;
    c.pay(won.cents, LABEL);
    const more = v.look.near < STREICH.cheek ? 'Eiskalt! ' : won.record && won.streak > 1 ? 'Rekord! ' : 'Keiner gesehen! ';
    tell(`${more}+${won.points}`, 'good', 3);
    if (dare.away(street, c.told(DARE.sms))) {
      c.pay(DARE.cents, 'Wette gewonnen');
      events.emit('toast', { text: `${DARE.count} am Stück in der ${DARE.street}. Wette gewonnen: ${formatEuro(DARE.cents)}.`, seconds: 6 });
    } else if (dare.count && !dare.done && street === DARE.street) events.emit('toast', { text: `Wette: ${dare.count} von ${DARE.count} in der ${DARE.street}.`, seconds: 3 });
    v.then = 'shut';
    v.t = 0;
    c.commit();
  }

  /** What follows once the look about is over. Returns false when nothing is left of it. */
  function after(v: Visit, dt: number): boolean {
    v.t += dt;
    const p = player.getPosition();
    if (v.then === 'scold' || v.then === 'police' || (v.then === 'chase' && v.t < 0.7)) v.who?.face(p, dt);
    if (v.then === 'scold' && v.t > 3.6) v.then = 'shut';
    if (v.then === 'police' && v.t > 3.6) {
      v.then = 'shut';
      // no patrol: `PursuitApi.alarm` knows only the break-in, and that ends in a chase of three stars
      c.pursuit().addAerger(CALL, 'macht Klingelstreiche');
      events.emit('toast', { text: 'Da hat wirklich einer die Polizei angerufen. Wegen einer Klingel. Die schreiben das auf.', seconds: 5 });
    }
    if (v.then === 'chase' && v.t >= 0.7) {
      const how = player.mode === 'foot' ? v.who!.chase(p, v.t - 0.7, dt) : 'puffed';
      if (how !== 'runs') {
        v.then = 'stroll';
        v.t = 0;
        v.who!.scold();
        v.says = [{ at: 0.1, mood: how, window: -1 }];
        tell(how === 'grabbed' ? 'Am Kragen gepackt. Peinlich.' : 'Abgehängt!', how === 'grabbed' ? 'bad' : 'good');
      }
    }
    if (v.then === 'stroll') {
      if (v.t < 3) v.who!.face(p, dt);
      else if (v.who!.stroll(dt)) v.then = 'shut';
    }
    if (v.then !== 'shut') return true;
    // shut: he goes in, the leaf falls to
    if (v.who) {
      const o = desk();
      if (o) doorSound(o, false, heard(v.home));
      v.who.dispose();
      v.who = null;
    }
    for (const l of v.lights) l.open = false;
    return v.lights.some((l) => l.update(0));
  }

  function step(v: Visit, dt: number): boolean {
    if ((v.dog -= dt) <= 0) {
      v.dog = v.look.phase === 'coming' ? 1.6 : Infinity;
      events.emit('sound.play', { name: 'dog_near', gain: 0.7 * heard(v.home) });
    }
    if (away(v.home) > FAR) {
      if (v.look.phase === 'coming' && v.answer.who !== 'nobody') unseen(v); // he has driven off before anybody came
      return false;
    }
    if (v.answer.who === 'nobody') {
      if (v.look.step(dt, v.night, () => []) !== 'looking') return true;
      tell('Keiner da.', 'wait');
      return false;
    }
    const now = v.look.step(dt, v.night, () => glimpses(v));
    if (now === 'looking') open(v);
    else if (now === 'seen') seen(v);
    else if (now === 'unseen') unseen(v);
    if (v.look.phase === 'looking') v.who?.look(gaze(v.look.t, v.look.side), dt);
    const goes = v.then === null || after(v, dt);
    for (const s of v.says) if ((s.at -= dt) <= 0) speak(v, s.mood, s.window);
    v.says = v.says.filter((s) => s.at > 0);
    for (const l of v.lights) l.update(dt);
    v.who?.update(dt);
    return goes;
  }

  function end(v: Visit): void {
    v.who?.dispose();
    for (const l of v.lights) l.dispose();
    bubbles = bubbles.filter((b) => !b.who || b.who !== v.who || (b.bubble.dispose(), false));
  }

  function clear(): void {
    visits.splice(0).forEach(end);
    wakes.splice(0).forEach((w) => w.lit?.dispose());
    bubbles.splice(0).forEach((b) => b.bubble.dispose());
    note.left = said.left = 0;
  }

  // ---------------------------------------------------------------- the plate
  function show(dt: number, free: boolean): void {
    note.left -= dt;
    said.left -= dt;
    const coming = visits.find((v) => v.look.phase === 'coming');
    const looking = visits.find((v) => v.look.phase === 'looking');
    let line = { text: '', tone: 'wait' as typeof note.tone };
    if (note.left > 0) line = note;
    else if (looking) line = glimpses(looking).some((g, i) => noticed(g, i ? 0 : gaze(looking.look.t, looking.look.side), looking.night)) ? { text: 'Der guckt genau zu dir!', tone: 'bad' } : { text: 'Da guckt wer. Nicht zeigen!', tone: 'wait' };
    else if (coming) line = { text: 'Es hat geklingelt. Weg!', tone: 'wait' };
    const on = free && (streak.streak > 0 || visits.length > 0 || note.left > 0 || said.left > 0);
    const left = Math.round((streak.left / STREICH.window) * 40) / 40;
    const text = said.left > 0 ? said.text : null;
    const key = on ? `${streak.streak}|${streak.points}|${streak.best}|${left}|${line.text}|${line.tone}|${text}` : '';
    if (key === shown) return;
    shown = key;
    events.emit('streich.view', { view: on ? { streak: streak.streak, points: streak.points, best: streak.best, left, note: line.text, tone: line.tone, said: text } : null });
  }

  return {
    update(dt, quiet, free) {
      quietNow = quiet || !free;
      if (!free && (visits.length || wakes.length)) clear();
      const p = player.getPosition();
      const foot = free && player.mode === 'foot' && !player.flying;
      looked.in -= dt;
      if (foot && (looked.in <= 0 || Math.hypot(p.x - looked.x, p.z - looked.z) > 3)) {
        looked = { x: p.x, z: p.z, in: 1.5 };
        homes = homesNear(chunks(), p.x, p.z, 7);
      }
      const was = at;
      const bell = foot && visits.length < MOST ? bellAt(homes, p) : null;
      at = bell && !visits.some((v) => v.home.id === bell.id) ? bell : null;
      if (at && !was && !told) {
        told = true;
        events.emit('toast', { text: 'Klingelstreich: klingeln, abhauen, nicht sehen lassen. Jede Tür in Folge zählt mehr.', seconds: 6 });
      }
      // a list or a talk stops the neighbours too: nobody hides in his bag
      if (!quiet) for (let i = visits.length - 1; i >= 0; i--) if (!step(visits[i]!, dt)) end(visits.splice(i, 1)[0]!);
      for (let i = wakes.length - 1; i >= 0; i--) {
        const w = wakes[i]!;
        w.on -= dt;
        w.off -= dt;
        if (w.on <= 0) (w.lit ??= new Lit(c.scene, w.at, 'room')).open = w.off > 0;
        if (w.lit && !w.lit.update(dt)) (w.lit.dispose(), wakes.splice(i, 1));
      }
      bubbles = bubbles.filter(({ bubble, who }) => {
        if (who) bubble.move(who.head);
        return bubble.update(dt) || (bubble.dispose(), false);
      });
      if (streak.update(dt, quiet || visits.length > 0)) {
        dare.lost();
        tell('Serie eingeschlafen.', 'wait');
      }
      show(dt, free);
    },
    action(e) {
      if (!at) return null;
      const home = at;
      return { hint: `${e} – klingeln${home.kind === 'flats' ? `   ${prompt('decline')} – alle Klingeln` : ''}`, run: () => press(home, 'one') };
    },
    is: (what) => what === 'won' && dare.done,
    save: () => ({ ...streak.save(), wette: dare.done, told }),
    restore(raw) {
      clear();
      streak.restore(raw);
      const s = (raw && typeof raw === 'object' ? raw : {}) as { wette?: unknown; told?: unknown };
      dare.done = s.wette === true;
      dare.count = 0;
      told = explained = s.told === true;
    },
    debugState: () => ({
      streak: streak.streak, points: streak.points, best: streak.best, left: streak.left, dare: { count: dare.count, done: dare.done }, at: at && { ...at, ...before(at, player.getPosition()) },
      visits: visits.map((v) => ({ id: v.home.id, how: v.how, who: v.answer.who, waiting: v.answer.waiting, phase: v.look.phase, t: v.look.t, then: v.then, near: v.look.near, x: v.home.x, z: v.home.z, yaw: v.home.yaw, resident: v.who && { ...v.who.at } })),
      wakes: wakes.filter((w) => w.lit).length, note: note.left > 0 ? note.text : null, said: said.left > 0 ? said.text : null,
    }),
    homes: (x, z, r) => homesNear(chunks(), x, z, r),
  };
}
