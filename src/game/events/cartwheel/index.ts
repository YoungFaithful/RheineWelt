// The children's cartwheel contest on the quay (switch `cartwheel`, event part `cartwheel`): lanes with arches, judges and spectators, heats that run by
// themselves all afternoon, and a last one in which the player turns cartwheels against the children. Rules: rules.ts, the body:
// src/people/cartwheel.ts. It stands on the river wall (switch `riverside`), whose lanes it uses.
import * as THREE from 'three';
import def from '@region/content/cartwheel/contest.json';
import { KEY_LABELS, prompt } from '../../../core/actions';
import { figureOf } from '../../../people/cast';
import { Cartwheel } from '../../../people/cartwheel';
import type { Figure } from '../../../people/figure';
import { Bank, PLACES } from '../../../world/riverside/bank';
import { bankMaterial } from '../../../world/riverside/look';
import type { EventPart, EventRun } from '../../calendar';
import { Crowds, type Lot, type Reveller } from '../shared/crowd';
import { costume } from '../shared/crowd/costumes';
import { WayIn } from '../way-in';
import type { Action, EventContext } from '..';
import { HALF, LANE, ranking, Rival, Wheel, type Call, type Key } from './rules';
import { buildStage, type Course } from './stage';

const BUILD = 200;
const LEAVE = 320;
/** Seconds of the count, and how long one looks at the result before the next heat of the children. */
const COUNT = 3.2;
const REST = 9;
/** Metres round the start in which E joins. */
const NEAR = 7;

const KINDS = ['man_office', 'man_red', 'man_sweater', 'man_senior', 'woman_pink', 'woman_cardigan', 'woman_skirt', 'woman_dress', 'woman_senior'];
const TOPS: [string, string][] = [['#f1efe9', '#ffffff'], ['#5d87b5', '#ffffff'], ['#b63a32', '#ffffff'], ['#dfc37a', '#ffffff'], ['#7c9a77', '#ffffff'], ['#e3a3b0', '#ffffff'], ['#30496b', '#ffffff']];
const LEGS: [string, string][] = [['#3f5676', '#ffffff'], ['#a8987a', '#ffffff'], ['#2a2b31', '#ffffff']];
const COSTUMES = {
  parent: costume(TOPS, 'plain', LEGS, 'plain', []), child: costume([['#ffd23e', '#ffffff'], ['#e2571e', '#ffffff'], ['#4aa3d8', '#ffffff'], ['#f2efe6', '#ffffff']], 'plain', LEGS, 'plain', []),
  judge: costume([['#f3f1ea', '#ffffff']], 'plain', [['#24304e', '#ffffff']], 'plain', []),
};

interface Runner {
  name: string;
  figure: Figure;
  pose: Cartwheel;
  size: number;
  wheel: Wheel;
  rival: Rival | null;
  lane: number;
  /** It stands, sits on the ground, or turns. */
  as: 'stands' | 'down' | 'turns';
}

export class CartwheelContest implements EventPart {
  private readonly bank = new Bank(PLACES.find((p) => p.id === def.bank)!);
  private readonly course: Course = this.bank.data.lanes!;
  private readonly length = this.course.to - this.course.from;
  private readonly start = this.bank.at(this.course.from - 1.5, this.course.near + this.course.wide * (def.own + 0.5));
  private crowds: Crowds | null = null;
  private lot: Lot | null = null;
  private stage: THREE.Mesh | null = null;
  private runners: Runner[] = [];
  private way: WayIn;
  private running: EventRun | null = null;
  private playing = false;
  /** Seconds: below 0 the count, then the race; `rest` after it. */
  private clock = 0;
  private rest = 0;
  private word = '';
  private wordFor = 0;
  private over = false;
  private pending = 0;
  private heat = 0;

  constructor(private c: EventContext) {
    this.way = new WayIn(c, def.event, def.text.banner, this.start);
    c.actions.push((key) => this.action(key));
    c.player.input.onAction('drumLeft', () => this.press('left'));
    c.player.input.onAction('drumRight', () => this.press('right'));
    c.player.input.onAction('fire', () => this.over && this.playing && this.rest < REST - 0.8 && this.line(true));
    c.events.on('input.decline', () => this.stop());
    void Crowds.make(c.models.figures, { kinds: KINDS, only: ['idle', 'cheer', 'wave', 'clap'], costumes: COSTUMES }).then((crowds) => {
      this.crowds = crowds;
      c.scene.add(crowds.warm());
    });
  }

  // ---------------------------------------------------------------- by the calendar

  begin(run: EventRun): void {
    this.running = run;
  }

  update(dt: number, run: EventRun): void {
    this.running = run;
    this.pending += dt;
    const p = this.c.player.getPosition();
    const away = Math.hypot(p.x - this.start.x, p.z - this.start.z);
    if (!this.stage && this.crowds && away < BUILD && this.c.world.isSolid(this.start.x, this.start.z)) this.build();
    else if (this.stage && away > LEAVE) this.takeDown();
    if (!this.playing) this.way.update(dt, run, !!this.stage, `am Start: ${def.text.join.toLowerCase()}`);
    if (this.stage && (this.playing || run.phase === 'on')) this.race(dt);
  }

  draw(): void {
    if (!this.stage) return;
    this.crowds!.update(this.pending, this.c.camera as THREE.PerspectiveCamera);
    this.pending = 0;
  }

  end(): void {
    this.stop();
    this.way.end();
    this.takeDown();
    this.running = null;
  }

  // ---------------------------------------------------------------- setting up

  private build(): void {
    const { c, bank: b, course: l } = this;
    const mid = b.at((l.from + l.to) / 2, l.near);
    const origin = [mid.x, b.data.foot, mid.z] as const;
    const { shape, solids } = buildStage(b, l, origin);
    const mesh = new THREE.Mesh(shape.geometry(), bankMaterial(c.world.night));
    mesh.name = 'cartwheel contest';
    mesh.userData.shadow = 'both';
    mesh.position.set(...origin);
    c.scene.add(mesh);
    this.stage = mesh;
    c.player.physics.addObstacles('cartwheel contest', solids);
    this.lot = this.crowds!.lot('cartwheel contest', this.people());
    c.scene.add(this.lot.root);
    for (let i = 0; i < l.count; i++) {
      const child = def.children[i % def.children.length]!;
      const figure = c.models.figures.make(child.figure, { variant: i, size: child.size });
      if (figure) this.runners.push(this.runner(child.name, figure, child.size, i, child.skill));
    }
    this.line(false);
  }

  private runner(name: string, figure: Figure, size: number, lane: number, skill: number | null): Runner {
    const pose = new Cartwheel();
    this.c.scene.add(figure.root);
    const rival = skill === null ? null : new Rival(this.length, skill, Math.random);
    return { name, figure, pose, size, lane, rival, wheel: rival?.wheel ?? new Wheel(this.length), as: 'stands' };
  }

  private people(): Reveller[] {
    const { bank: b, course: l } = this;
    const out: Reveller[] = [];
    const far = l.near + l.wide * l.count;
    const add = (s: number, d: number, face: number, who: string, i: number, small = false): void => {
      const [p, [tx, tz]] = [b.at(s, d), b.dir(s)];
      // face: 0 = along the lanes, a quarter turn = out to the river
      const [x, z] = [tx * Math.cos(face) - tz * Math.sin(face), tz * Math.cos(face) + tx * Math.sin(face)];
      const r = (k: number): number => ((Math.sin(i * 12.9 + k * 78.2) * 43758.5) % 1 + 1) % 1;
      out.push({ x: p.x, z: p.z, y: b.floor(s, d), heading: Math.atan2(-x, -z) + (r(1) - 0.5) * 0.5, kind: KINDS[Math.floor(r(2) * KINDS.length)]!, costume: who, move: who === 'judge' ? 'idle' : r(3) < 0.4 ? 'clap' : r(3) < 0.62 ? 'cheer' : r(3) < 0.7 ? 'wave' : 'idle', size: small ? 0.64 + r(4) * 0.14 : 0.94 + r(4) * 0.12, pace: 0.8 + r(5) * 0.4, chance: r(6) });
    };
    let n = 0;
    // along the river side in two loose rows, children in front
    for (let s = l.from - 1.5; s < l.to + 3; s += 0.62) {
      n++;
      add(s, far + 1.15 + (n % 3) * 0.12, -Math.PI / 2, n % 5 < 2 ? 'child' : 'parent', n, n % 5 < 2);
      if (n % 4) add(s + 0.3, far + 1.95 + (n % 2) * 0.3, -Math.PI / 2, 'parent', n + 400);
    }
    // at the wall, only before the start and behind the finish: from there one looks along
    for (let i = 0; i < 16; i++) add(l.from - 3 - (i % 5) * 0.75, l.near - 0.5 + Math.floor(i / 5) * 1.9 + (i % 2) * 0.5, 0, i % 2 ? 'child' : 'parent', 900 + i, i % 2 === 1);
    for (let i = 0; i < 22; i++) add(l.to + 5.4 + (i % 4) * 0.8, l.near + 0.3 + Math.floor(i / 4) * 1.5 + (i % 2) * 0.45, Math.PI, i % 3 ? 'parent' : 'child', 700 + i, i % 3 === 0);
    // two judges at the table, one beside the finish
    add(l.to + 4.5, l.near + 0.8, Math.PI, 'judge', 31);
    add(l.to + 4.5, l.near + 1.9, Math.PI, 'judge', 32);
    add(l.to + 1.2, far + 0.4, -Math.PI / 2, 'judge', 33);
    return out;
  }

  private takeDown(): void {
    if (!this.stage) return;
    this.c.scene.remove(this.stage);
    this.stage.geometry.dispose();
    this.stage = null;
    this.lot?.drop();
    this.lot = null;
    for (const r of this.runners) this.c.models.figures.remove(r.figure);
    this.runners = [];
    this.c.player.physics.addObstacles('cartwheel contest', []);
  }

  // ---------------------------------------------------------------- the race

  /** Everybody to the start. */
  private line(own: boolean): void {
    this.clock = -COUNT;
    this.rest = 0;
    this.over = false;
    this.heat++;
    this.say(own ? def.text.rule : '', COUNT);
    for (const r of this.runners) {
      const skill = def.children.find((k) => k.name === r.name)?.skill;
      r.rival = skill === undefined ? null : new Rival(this.length, Math.min(0.9, skill + (Math.random() - 0.5) * 0.12), Math.random);
      r.wheel = r.rival?.wheel ?? new Wheel(this.length);
    }
  }

  private race(dt: number): void {
    const before = this.clock;
    this.clock += dt;
    this.wordFor -= dt;
    const own = this.runners.find((r) => !r.rival);
    if (before < 0 && this.clock >= 0) this.sound('ui_confirm', 0.8);
    if (this.clock >= 0) for (const r of this.runners) {
      const said = r.rival ? r.rival.step(dt) : r.wheel.step(dt);
      if (r === own && said) this.call(said);
    }
    if (!this.over && (own ? own.wheel.done : this.runners.every((r) => r.wheel.done))) this.finish(own);
    if (this.over && (this.rest += dt) > REST && !this.playing) this.line(false);
    for (const r of this.runners) this.place(r, dt);
    if (this.playing && own) this.show(own);
  }

  private place(r: Runner, dt: number): void {
    const { bank: b, course: l } = this;
    const { wheel: w } = r;
    const s = l.from + w.at + (w.done ? 0.9 : 0);
    const d = l.near + l.wide * (r.lane + 0.5) + w.side;
    const [p, y, [tx, tz]] = [b.at(s, d), b.floor(s, d) + 0.02, b.dir(s)];
    const travel = Math.atan2(-tx, -tz);
    const as = w.down > 0 ? 'down' : this.clock >= 0 && !w.done ? 'turns' : 'stands';
    const { root } = r.figure;
    root.position.set(p.x, y, p.z);
    if (as !== r.as) {
      r.as = as;
      r.figure.over = as === 'turns' ? () => r.pose.lay(root) : null;
      if (as === 'down') r.figure.play('sit_ground');
      else r.figure.play('idle', { at: Math.random() * 3 });
    }
    if (as === 'turns') r.pose.set(p.x, y, p.z, travel, w.halves * Math.PI, r.size, 2 * HALF);
    else root.rotation.set(0, travel + (w.done ? Math.PI : Math.PI / 2), 0);
    r.figure.update(dt);
  }

  private finish(own: Runner | undefined): void {
    this.over = true;
    this.rest = 0;
    this.sound('ui_confirm', 1);
    if (!own) return;
    const place = ranking(this.runners.map((r) => r.wheel))[this.runners.indexOf(own)]!;
    const best = this.best();
    const time = own.wheel.time;
    const record = best === null || time < best;
    if (record) this.c.save.set('cartwheel', { best: Math.round(time * 100) / 100 });
    this.say(`Platz ${place} in ${time.toFixed(1).replace('.', ',')} Sekunden${record ? ', Bestzeit' : `, Bestzeit ${best!.toFixed(1).replace('.', ',')}`}. ${def.text.places[place - 1]} ${prompt('fire')} – noch einmal`, 999);
  }
  private best(): number | null {
    const raw = this.c.save.get('cartwheel') as { best?: unknown } | undefined;
    return typeof raw?.best === 'number' ? raw.best : null;
  }

  // ---------------------------------------------------------------- the player

  private action(key: string): Action | null {
    if (this.playing || this.c.player.mode !== 'foot') return null;
    const p = this.c.player.getPosition();
    if (Math.hypot(p.x - this.start.x, p.z - this.start.z) > NEAR) return null;
    if (this.running?.phase === 'on' && this.stage) return { hint: `${key} – ${def.text.join}`, run: () => this.way.begin(() => this.join()) };
    return this.running ? null : this.way.offer(key);
  }

  join(): void {
    const { player, events, models } = this.c;
    if (this.playing || !this.stage) return;
    const size = 1;
    const figure = models.figures.make(figureOf(player.drawn().kind), { size });
    if (!figure) return;
    events.emit('screen.dip', {});
    // his lane is the one at the wall; the child of that lane has a rest
    const out = this.runners.findIndex((r) => r.lane === def.own);
    if (out >= 0) models.figures.remove(this.runners.splice(out, 1)[0]!.figure);
    this.runners.unshift(this.runner(def.text.own, figure, size, def.own, null));
    this.playing = true;
    player.teleport(this.start.x, this.start.z, player.getHeading());
    player.setInputMode('arcade');
    events.emit('hud.quiet', { on: true });
    events.emit('arcade.start', { id: 'radschlag', name: def.text.name, rule: def.text.rule, keys: [`${KEY_LABELS.drumLeft} – links`, `${KEY_LABELS.drumRight} – rechts`, `${prompt('decline')} – aufhören`], world: true });
    this.line(true);
  }

  stop(): void {
    if (!this.playing) return;
    const { player, events } = this.c;
    this.playing = false;
    player.setCamera(null);
    player.setInputMode('normal');
    events.emit('hud.quiet', { on: false });
    events.emit('arcade.close', {});
    events.emit('screen.dip', {});
    const own = this.runners.shift()!;
    this.c.models.figures.remove(own.figure);
    const child = def.children[def.own]!;
    const figure = this.c.models.figures.make(child.figure, { variant: def.own, size: child.size });
    if (figure) this.runners.unshift(this.runner(child.name, figure, child.size, def.own, child.skill));
    this.line(false);
  }

  private press(key: Key): void {
    if (!this.playing || this.clock < 0) return;
    const said = this.runners[0]!.wheel.press(key);
    if (said) this.call(said);
  }

  private call(said: Call): void {
    this.say(def.text.calls[said], said === 'fell' ? 1.3 : 0.55);
    this.sound(said === 'good' ? 'cloth' : said === 'fell' ? 'ui_back' : 'drip', said === 'good' ? 0.5 : 0.35);
  }
  private say(word: string, seconds: number): void {
    this.word = word;
    this.wordFor = seconds;
  }
  private sound(name: string, gain: number): void {
    if (this.playing) this.c.events.emit('sound.play', { name, gain });
  }

  private show(own: Runner): void {
    const { wheel: w } = own;
    const { bank: b, course: l } = this;
    // from behind, at the wall's side, over all the lanes to the river
    const s = l.from + w.at;
    const eye = b.at(s - 3.1, l.near - 2.1);
    const to = b.at(s + 1.7, l.near + 1.6);
    const y = b.floor(s, l.near) + 1.55;
    this.c.player.setCamera({ x: eye.x, y, z: eye.z, heading: Math.atan2(eye.x - to.x, eye.z - to.z), pitch: -0.13, fov: 58 });
    const near = w.beat > 0.72 || w.beat < 0.14;
    const place = ranking(this.runners.map((r) => r.wheel))[0]!;
    this.c.events.emit('arcade.state', {
      countdown: this.clock < 0 ? Math.ceil(-this.clock) : null, score: place, left: 0, total: 0, crosshair: false, cover: 0,
      bars: this.over ? [] : [
        { id: 'beat', label: `Taste ${KEY_LABELS[w.wants === 'left' ? 'drumLeft' : 'drumRight']}`, value: w.beat, text: w.wants === 'left' ? 'links' : 'rechts', alarm: near },
        { id: 'line', label: 'Linie', value: w.side / LANE, signed: true, text: Math.abs(w.side) < 0.15 ? 'gerade' : w.side < 0 ? 'zu weit links' : 'zu weit rechts', alarm: Math.abs(w.side) > LANE * 0.7 },
        { id: 'way', label: 'Strecke', value: w.at / this.length, text: `${Math.ceil(this.length - w.at)} m` },
      ],
      note: this.wordFor > 0 ? this.word : '',
      ...(!this.over && this.clock >= 0 && near && w.down <= 0 && { big: KEY_LABELS[w.wants === 'left' ? 'drumLeft' : 'drumRight'] }),
    });
  }

  // ---------------------------------------------------------------- for tests and pictures

  state(): Record<string, unknown> {
    return {
      built: !!this.stage, playing: this.playing, clock: this.clock, over: this.over, word: this.word, people: this.lot?.list.length ?? 0, heat: this.heat, start: this.start, best: this.best(),
      runners: this.runners.map((r) => ({ name: r.name, at: r.wheel.at, side: r.wheel.side, halves: r.wheel.halves, wants: r.wheel.wants, flow: r.wheel.flow, down: r.wheel.down, done: r.wheel.done, time: r.wheel.time })),
    };
  }
}
