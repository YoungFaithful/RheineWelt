// The fish market on the bank below the concert hall (switch `fishmarket`, event part `fishmarket`): two lanes of stalls and sales vans,
// people who sell, buy, eat and walk, and a crier who throws bags of fish from his trailer: one catches them, left or right,
// in time. Rules: rules.ts, stalls: stalls.ts, people: people.ts, places and words: content/fishmarket/market.json of the region.
import * as THREE from 'three';
import def from '@region/content/fishmarket/market.json';
import { KEY_LABELS, prompt } from '../../../core/actions';
import { compassToHeading } from '../../../core/coords';
import { wood } from '../../../world/riverside/build';
import { bankMaterial } from '../../../world/riverside/look';
import { Shape } from '../../../world/riverside/shape';
import { Puffs } from '../../../world/weather/puffs';
import { Strollers, strolling, type Stroll } from '../../../world/riverside/strollers';
import type { EventPart, EventRun } from '../../calendar';
import { Crowds, type Lot, type Reveller } from '../shared/crowd';
import { WayIn } from '../way-in';
import type { Action, EventContext } from '..';
import { atStalls, audience, CARRIED, COSTUMES, KINDS, MOVES } from './people';
import { Auction, COUNT, plan, rank, type Call, type Hand } from './rules';
import { bag, buildStall, buildTrailer, DECK, solids, type Kind, type Stall } from './stalls';
import { bunting, CHIMNEY, gull, paving } from './trimmings';

/** Metres of our setts over the ground of the car park; a player's soles go in by as much. */
const SETTS_UP = 0.05;
const BUILD = 230;
const LEAVE = 340;
/** Seconds before the first cry. */
const READY = 2.4;
/** Metres round the start in which E joins. */
const NEAR = 4;
const EYES = 1.62;

const stallOf = ([kind, x, z, to]: (string | number)[]): Stall => ({ kind: kind as Kind, x: x as number, z: z as number, heading: compassToHeading(to as number) });

export class FishMarket implements EventPart {
  private readonly stalls = def.stalls.map(stallOf);
  private readonly trailer: Stall = stallOf(['fish', ...def.trailer]);
  private readonly start = { x: def.start[0]!, z: def.start[1]! };
  private readonly way: WayIn;
  private crowds: Crowds | null = null;
  private lots: Lot[] = [];
  private crier: Lot | null = null;
  private strollers: Strollers | null = null;
  private stage: THREE.Mesh | null = null;
  private readonly smoke = new Puffs(48, new THREE.Color(0.82, 0.84, 0.88));
  private puff = 0;
  private readonly gulls: THREE.Mesh[] = [];
  private readonly bag: THREE.Mesh;
  private running: EventRun | null = null;
  private pending = 0;
  private heights = new Map<number, number>();

  private auction: Auction | null = null;
  private playing = false;
  private wait = 0;
  private word = '';
  private wordFor = 0;
  private cry = 0;

  constructor(private c: EventContext) {
    this.way = new WayIn(c, def.event, def.text.banner, this.start);
    c.actions.push((key) => this.action(key));
    c.player.input.onAction('drumLeft', () => this.press('left'));
    c.player.input.onAction('drumRight', () => this.press('right'));
    c.player.input.onAction('fire', () => this.playing && this.auction?.done && this.begins());
    c.events.on('input.decline', () => this.stop());
    const m = new Shape();
    bag(m, 0, -0.2, 0);
    this.bag = new THREE.Mesh(m.geometry(), bankMaterial(c.world.night));
    this.bag.name = 'bag of fish';
    this.bag.visible = false;
    this.bag.userData.shadow = 'cast';
    c.scene.add(this.bag);
    this.smoke.mesh.renderOrder = 20;
    c.scene.add(this.smoke.mesh);
    for (let k = 0; k < 3; k++) this.gulls.push(this.flock(k));
    void Crowds.make(c.models.figures, { kinds: KINDS, only: ['idle', 'clap', 'walk'], moves: MOVES, costumes: COSTUMES, wear: CARRIED, heads: 0.45 }).then((crowds) => {
      this.crowds = crowds;
      c.scene.add(crowds.warm());
    });
  }

  /** Where our setts lie: whole metres. */
  private readonly place = ((xs: number[], zs: number[]) => ({ x0: Math.floor(Math.min(...xs)) - 2, x1: Math.ceil(Math.max(...xs)) + 2, z0: Math.floor(Math.min(...zs)) - 4, z1: Math.ceil(Math.max(...zs)) + 4 }))(def.stalls.map((s) => s[1] as number), def.stalls.map((s) => s[2] as number));

  /** Height of the paving, asked once per metre: that of our setts over the car park, whose ground is not quite even. */
  private readonly ground = (x: number, z: number): number => {
    const k = Math.round(x) * 65536 + Math.round(z);
    let y = this.heights.get(k);
    if (y === undefined) {
      const at = this.c.world.standAt(Math.round(x), Math.round(z));
      y = at === null || Math.abs(at - def.ground) > 1.5 ? def.ground : at;
      const { x0, x1, z0, z1 } = this.place;
      if (Math.round(x) >= x0 && Math.round(x) <= x1 && Math.round(z) >= z0 && Math.round(z) <= z1) y += SETTS_UP;
      this.heights.set(k, y);
    }
    return y;
  };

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
    if (!this.playing) this.way.update(dt, run, !!this.stage, `am Wagen: ${def.text.join.toLowerCase()}`);
    if (this.playing) this.play(dt);
  }

  draw(): void {
    if (!this.stage || !this.crowds) return;
    const now = this.running;
    this.strollers?.update(this.pending, now && now.phase === 'on' ? strolling({ month: 6, hour: 14, rain: false }) : 0.25, this.c.camera.position);
    this.crowds.update(this.pending, this.c.camera);
    this.air(this.pending);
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
    const { c } = this;
    this.heights.clear();
    const origin = [this.start.x, def.ground, this.start.z] as const;
    const m = new Shape();
    const place = (q: Stall): void => {
      const [k, s, y] = [Math.cos(q.heading), Math.sin(q.heading), this.ground(q.x, q.z)];
      m.warp = ([u, h, w]) => [q.x - u * k - w * s - origin[0], y + h - origin[1], q.z + u * s - w * k - origin[2]];
    };
    this.stalls.forEach((q, i) => (place(q), buildStall(m, q, i)));
    place(this.trailer);
    buildTrailer(m);
    m.warp = ([x, y, z]) => [x - origin[0], y - origin[1], z - origin[2]];
    paving(m, this.place.x0, this.place.x1, this.place.z0, this.place.z1, this.ground);
    this.lines(m);
    const mesh = new THREE.Mesh(m.geometry(), bankMaterial(c.world.night));
    mesh.name = 'fish market';
    mesh.userData.shadow = 'both';
    mesh.position.set(...origin);
    c.scene.add(mesh);
    this.stage = mesh;
    c.player.physics.addObstacles('fish market', solids(this.stalls, this.ground, this.trailer));
    const crowds = this.crowds!;
    const people = [...atStalls(this.stalls.filter((q) => q.kind !== 'tables'), this.ground), ...audience(this.start.x, this.start.z, this.ground), ...this.eaters()];
    this.crier = crowds.lot('fish market crier', [{ x: this.trailer.x, z: this.trailer.z, y: this.ground(this.trailer.x, this.trailer.z) + DECK, heading: this.trailer.heading, kind: 'man_vest', costume: 'crier', move: 'cries', size: 1.04, chance: 0.2, star: true }]);
    this.lots = [crowds.lot('fish market', people), this.crier];
    this.strollers = new Strollers(crowds, def.strolls as unknown as Stroll[], KINDS.slice(0, 8), this.ground, ['own', 'shopping', 'basket', 'own', 'summer']);
    for (const o of [...this.lots.map((l) => l.root), this.strollers.root]) c.scene.add(o);
  }

  /** Bunting to and fro over the lanes, from masts between the stalls. */
  private lines(m: Shape): void {
    const lanes = def.strolls.map((s) => s.line[0]![0]!);
    const mast = (x: number, z: number): [number, number, number] => {
      const y = this.ground(x, z);
      m.rod([x, y, z], [x, y + 3.7, z], 0.028, wood('#d8d2c2'), 6);
      return [x, y + 3.65, z];
    };
    for (const [i, x] of lanes.entries()) for (let k = 0; k < 7; k++) {
      const z = def.stalls[0]![2] as number;
      const e = (k + i) % 2 ? 1 : -1;
      bunting(m, mast(x + e * 3.2, z - 3.7 - k * 7.4), mast(x - e * 3.2, z - 3.7 - (k + 1) * 7.4), 0.45, k + i * 2);
    }
  }

  /** Gulls that circle together. */
  private flock(k: number): THREE.Mesh {
    const m = new Shape();
    for (let i = 0; i < 5; i++) {
      const [a, r] = [i * 1.31 + k, 7 + ((i * 5 + k * 3) % 11)];
      gull(m, Math.cos(a) * r, ((i * 7) % 5) * 0.7, -Math.sin(a) * r, false, a);
    }
    const mesh = new THREE.Mesh(m.geometry(), bankMaterial(this.c.world.night));
    mesh.name = 'gulls';
    mesh.visible = false;
    mesh.userData.shadow = 'none';
    this.c.scene.add(mesh);
    return mesh;
  }

  /** Smoke from the smokers' chimneys, and the gulls. */
  private air(dt: number): void {
    this.puff -= dt;
    if (this.puff <= 0) {
      this.puff = 0.3;
      for (const q of this.stalls) if (q.kind === 'smoked') {
        const [c, s] = [Math.cos(q.heading), Math.sin(q.heading)];
        const [u, up, w] = CHIMNEY;
        this.smoke.add({ x: q.x - u * c - w * s, y: this.ground(q.x, q.z) + up, z: q.z + u * s - w * c }, [0.35 + Math.random() * 0.2, 0.75, 0.15], 5, 0.25, 2.1, 0.5);
      }
    }
    this.smoke.update(dt);
    this.gulls.forEach((g, k) => {
      g.visible = true;
      g.position.set(this.start.x + [-3, 9, 2][k]!, def.ground + [6.5, 9, 12][k]!, this.start.z - [4, 24, 48][k]!);
      g.rotation.y += dt * [0.42, 0.33, 0.27][k]!;
    });
  }

  /** Two or three round each standing table. */
  private eaters(): Reveller[] {
    return this.stalls.filter((q) => q.kind === 'tables').flatMap((q, i) => [-1.5, 0, 1.5].flatMap((u, k) => Array.from({ length: 2 + ((i + k) % 2) }, (_, n): Reveller => {
      const [cos, sin, t] = [Math.cos(q.heading), Math.sin(q.heading), n * 2.2 + k];
      const [tx, tz] = [q.x - u * cos, q.z + u * sin];
      const [x, z] = [tx + Math.sin(t) * 0.62, tz + Math.cos(t) * 0.62];
      return { x, z, y: this.ground(x, z), heading: t, kind: KINDS[(i * 5 + k * 3 + n) % KINDS.length]!, costume: n ? 'summer' : 'beer', move: n % 2 ? 'talks' : 'eats', chance: ((i * 7 + k * 3 + n) % 10) / 10, size: 0.96 + n * 0.03 };
    })));
  }

  private takeDown(): void {
    if (!this.stage) return;
    this.c.scene.remove(this.stage);
    this.stage.geometry.dispose();
    this.smoke.mesh.visible = false;
    for (const g of this.gulls) g.visible = false;
    this.stage = null;
    for (const l of this.lots) l.drop();
    this.strollers?.drop();
    this.lots = [];
    this.crier = this.strollers = null;
    this.c.player.physics.addObstacles('fish market', []);
  }

  // ---------------------------------------------------------------- the auction

  private action(key: string): Action | null {
    if (this.playing || this.c.player.mode !== 'foot') return null;
    const p = this.c.player.getPosition();
    if (Math.hypot(p.x - this.start.x, p.z - this.start.z) > NEAR) return null;
    if (this.running?.phase === 'on' && this.stage) return { hint: `${key} – ${def.text.join}`, run: () => this.way.begin(() => this.join()) };
    return this.running ? null : this.way.offer(key);
  }

  private join(): void {
    if (this.playing || !this.stage) return;
    const { player, events } = this.c;
    events.emit('screen.dip', {});
    this.playing = true;
    player.teleport(this.start.x, this.start.z, this.facing);
    player.setInputMode('arcade');
    events.emit('hud.quiet', { on: true });
    events.emit('arcade.start', { id: 'tüten', name: def.text.name, rule: def.text.rule, keys: [`${KEY_LABELS.drumLeft} – linke Hand`, `${KEY_LABELS.drumRight} – rechte Hand`, `${prompt('decline')} – aufhören`], world: true });
    this.begins();
  }

  private begins(): void {
    this.auction = new Auction(plan(Math.random));
    this.wait = READY;
    this.say(def.text.rule, READY);
  }

  stop(): void {
    if (!this.playing) return;
    const { player, events } = this.c;
    this.playing = false;
    this.auction = null;
    this.bag.visible = false;
    player.setCamera(null);
    player.setInputMode('normal');
    events.emit('hud.quiet', { on: false });
    events.emit('arcade.close', {});
    events.emit('screen.dip', {});
  }

  /** The way from the player to the crier, radians. */
  private get facing(): number {
    return Math.atan2(this.start.x - this.trailer.x, this.start.z - this.trailer.z);
  }

  private press(hand: Hand): void {
    if (!this.playing || this.wait > 0) return;
    const said = this.auction?.press(hand);
    if (said) this.call(said);
  }

  private play(dt: number): void {
    const a = this.auction!;
    this.wordFor -= dt;
    if (this.wait > 0) this.wait -= dt;
    else {
      const [phase, index, before] = [a.phase, a.index, a.done];
      const said = a.step(dt);
      if (said) this.call(said);
      if (a.phase === 'flies' && phase === 'calls') this.sound('cloth', 0.45);
      if (a.done && !before) this.ends(a);
      else if (a.index !== index) this.cry++;
    }
    this.show(a);
  }

  private ends(a: Auction): void {
    this.sound('ui_confirm', 1);
    this.say(`${a.caught} Tüten gefangen, ${a.points} Punkte. ${def.text.places[rank(a.points)]} ${prompt('fire')} – noch einmal`, 999);
  }

  private call(said: Call): void {
    this.say(def.text.calls[said], 0.9);
    this.sound(said === 'caught' || said === 'wise' ? 'ui_confirm' : said === 'fumbled' ? 'cloth' : 'drip', 0.5);
  }
  private say(word: string, seconds: number): void {
    this.word = word;
    this.wordFor = seconds;
  }
  private sound(name: string, gain: number): void {
    this.c.events.emit('sound.play', { name, gain });
  }

  private show(a: Auction): void {
    const { start, trailer } = this;
    const h = this.facing;
    const y = this.ground(start.x, start.z) + EYES;
    this.c.player.setCamera({ x: start.x, y, z: start.z, heading: h, pitch: 0.1, fov: 56 });
    const flight = a.flight;
    this.bag.visible = flight !== null || (this.wait <= 0 && a.phase === 'calls');
    const from = { x: trailer.x + Math.cos(h) * 0.42, y: this.ground(trailer.x, trailer.z) + DECK + 1.5, z: trailer.z - Math.sin(h) * 0.42 };
    if (flight === null) this.bag.position.set(from.x, from.y + 0.04 * Math.sin(a.time * 9), from.z);
    else {
      // to the left or right hand, an arm's length before the eyes
      const side = a.now.hand === 'left' ? -0.62 : 0.62;
      const [tx, tz] = [start.x + Math.cos(h) * side - Math.sin(h) * 0.85, start.z - Math.sin(h) * side - Math.cos(h) * 0.85];
      const high = 1.5 * 4 * flight * (1 - flight);
      this.bag.position.set(from.x + (tx - from.x) * flight, from.y + (y - 0.28 - from.y) * flight + high, from.z + (tz - from.z) * flight);
      this.bag.rotation.set(flight * 5, h, flight * 3);
    }
    const near = flight !== null && Math.abs(a.time - a.now.flies) < 0.16;
    this.c.events.emit('arcade.state', {
      countdown: this.wait > 0 ? Math.ceil(this.wait) : null, score: a.points, left: Math.max(0, COUNT - a.index), total: COUNT, crosshair: false, cover: 0,
      bars: a.done ? [] : [{ id: 'bag', label: 'Tüte', value: flight === null ? 0 : Math.min(1, flight), text: flight === null ? '' : a.now.hand === 'left' ? 'links' : 'rechts', alarm: near }],
      note: this.wordFor > 0 ? this.word : a.phase === 'calls' && this.wait <= 0 ? def.text.cries[this.cry % def.text.cries.length]! : '',
      ...(near && { big: KEY_LABELS[a.now.hand === 'left' ? 'drumLeft' : 'drumRight'] }),
    });
  }

  // ---------------------------------------------------------------- for tests and pictures

  state(): Record<string, unknown> {
    const a = this.auction;
    return {
      built: !!this.stage, playing: this.playing, wait: this.wait, word: this.word, people: this.lots.reduce((n, l) => n + l.list.length, 0) + (this.strollers?.count ?? 0),
      triangles: this.stage ? this.stage.geometry.getAttribute('position').count / 3 : 0,
      auction: a && { phase: a.phase, time: a.time, index: a.index, points: a.points, caught: a.caught, done: a.done, last: a.last, now: a.now },
    };
  }
}
