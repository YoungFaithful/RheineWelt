// The fireworks at night: they run on their own for who only watches, or the player fires them at the desk (desk.ts).
import * as THREE from 'three';
import site from '@region/content/japan-day/site.json';
import plan from '@region/content/japan-day/fireworks.json';
import { burstLight } from '../../../world/night/fire-light';
import { compassToHeading } from '../../../core/coords';
import type { CameraPose } from '../../../core/types';
import type { EventPart, EventRun } from '../../calendar';
import type { Action, EventContext } from '..';
import { PICTURE_NAMES, PICTURES } from './pictures';
import { Play, type Piece } from './play';
import { APART, CLIMB, fire, timeline, type Cue, type Ground, type ShowPlan } from './show';
import { japanDaySite, type JapanDaySite } from './site';
import { Sky } from './sky';
import { Sounds } from './sounds';
import { WayIn } from './way-in';

const PLAN = plan as unknown as ShowPlan;
const EVENT = 'japan-tag-feuerwerk';
/** Metres sound travels in a second, and metres round the desk in which one can step up to it. */
const SOUND = 343;
const NEAR = 6;
/** Seconds before the first shell of an act when the player begins there. */
const LEAD = 3.2;

export class Fireworks implements EventPart {
  readonly sky = new Sky(PICTURE_NAMES.map((n) => PICTURES[n]!));
  readonly line = timeline(PLAN);
  private next = 0;
  private t = 0;
  private running = false;
  private ground: Ground;
  readonly site: JapanDaySite;
  readonly sounds: Sounds;
  readonly play: Play;
  private way: WayIn;
  readonly pieces: readonly (Piece & { act: number | null })[];

  constructor(private c: EventContext) {
    this.sounds = new Sounds(() => c.desk());
    // what all batteries fire together goes by itself; the rest is the player's
    const { acts, cues, seconds } = this.line;
    const part = (id: string, name: string, line: string, from: number, to: number, act: number | null): Piece & { act: number | null } => {
      const notes = cues.filter((q) => q.key !== '*' && q.at >= from && q.at < to);
      return { id, name, line, notes, from: (notes[0]?.at ?? from) - LEAD, to, beat: 60 / PLAN.acts[act ?? 0]!.bpm, act };
    };
    this.pieces = [
      ...acts.map((a, i) => part(`feuerwerk-${i + 1}`, a.name, `Bild ${i + 1} von ${acts.length}.`, a.from, i + 1 < acts.length ? a.to + PLAN.pause * 0.9 : seconds, i)),
      part('feuerwerk', 'Das ganze Feuerwerk', `Alle ${acts.length} Bilder am Stück, ${Math.round(seconds / 60)} Minuten.`, 0, seconds, null),
    ];
    this.play = new Play(c, {
      kind: 'desk', id: 'japan-feuerwerk', name: 'Am Zündpult', rule: 'Zünde, wenn der Funke am Rohr ist.', ahead: 2.6, window: { great: 0.07, good: 0.17 },
      pieces: () => this.pieces,
      lag: () => this.sounds.lag(),
      begin: (p) => this.from(p.from),
      hit: (s) => this.shoot(s.note as Cue, s.grade === 'great' ? 1 : 0.6, this.t),
      miss: (n) => this.shoot(n as Cue, 0.1, this.t + 0.35),
      stray: () => this.sounds.play('tick', 0.4),
      done: (share) => share !== null && this.cheer(0.3 + 0.7 * share),
      left: () => {},
      camera: () => this.view(),
    });
    this.way = new WayIn(c, EVENT, 'Japanisches Feuerwerk am Rhein', site.desk);
    c.actions.push((key) => this.action(key));
    const { x, z, right } = site.fireworks;
    this.site = japanDaySite(c);
    this.ground = { x, y: 30, z, right: right as [number, number] };
    this.sky.front = this.ground.right;
    this.sky.water = site.fireworks.water;
    c.scene.add(this.sky.root);
    this.sky.update(c.camera as THREE.PerspectiveCamera, 1000);
  }

  begin(run: EventRun): void {
    this.sky.clear();
    this.running = true;
    this.sounds.prepare();
    this.site.want('fireworks', 'night');
    this.c.events.emit('look.night', { who: 'japanFireworks', level: 0.3 });
    this.t = run.share * this.line.seconds;
    this.next = this.line.cues.findIndex((q) => q.at >= this.t - 12);
    if (this.next < 0) this.next = this.line.cues.length;
  }

  update(dt: number, run: EventRun): void {
    if (this.play.on) {
      this.play.update(dt);
      if (this.play.phase === 'go') this.t = this.play.t;
      else this.t += dt;
    } else if (run.phase === 'on') this.t += dt;
    this.due();
    for (const [i, a] of this.line.acts.entries()) if (this.t >= a.to + 1 && this.t - dt < a.to + 1) this.cheer(i + 1 === this.line.acts.length ? 1 : 0.5);
    this.site.update('fireworks', dt);
    if (!this.play.on) this.way.update(dt, run, true, 'am Zündpult auf der Rheinwiese: selbst zünden');
  }

  /** Lets go what is due; what the player has to fire himself waits for him. */
  private due(): void {
    const { cues } = this.line;
    for (; this.next < cues.length && cues[this.next]!.at <= this.t; this.next++) {
      const q = cues[this.next]!;
      if (!this.play.on || q.key === '*') this.shoot(q, 1);
    }
  }

  /** The show from here on, with an empty sky. */
  private from(t: number): void {
    this.sky.clear();
    this.t = t;
    this.next = this.line.cues.findIndex((q) => q.at >= t);
    if (this.next < 0) this.next = this.line.cues.length;
  }

  shoot(cue: Cue, good: number, at = cue.at): void {
    if (Math.abs(this.t - at) < 0.6) this.loud(cue, good, at - this.t);
    this.ground.y = this.c.world.standAt(this.ground.x, this.ground.z) ?? 30;
    for (const s of fire(PLAN, cue, at, this.ground, PICTURE_NAMES, good)) this.sky.light(s);
  }

  /** The blow of the mortar and of the shell, as late and as quiet as they are far away. */
  private loud(cue: Cue, good: number, wait: number): void {
    const [eye, g] = [this.c.camera.position, this.ground];
    const flat = Math.hypot(eye.x - g.x, eye.z - g.z);
    const [low, up] = [flat, Math.hypot(flat, 280)];
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.c.camera.quaternion);
    const rack = cue.key === '*' ? 0 : (Number(cue.key) - 2.5) * APART;
    const side = ((g.x + g.right[0] * rack - eye.x) * right.x + (g.z + g.right[1] * rack - eye.z) * right.z) / Math.max(60, flat);
    const all = cue.key === '*' ? 1.35 : 1;
    this.sounds.play('thump', (0.5 * all) / (1 + (low / 220) ** 2), wait + low / SOUND, 0.92 + 0.16 * ((cue.at * 3.3) % 1), side);
    const act = PLAN.acts[cue.act]!;
    const sort = (cue.key === '*' ? act.all?.[0] : act.racks[Number(cue.key) - 1])?.sort;
    if (sort === 'fan') return;
    const loud = ((0.3 + 0.5 * good) * all) / (1 + (up / 520) ** 2);
    this.sounds.play('burst', loud, wait + CLIMB + up / SOUND, (1.18 - 0.3 * good) * (0.94 + 0.12 * ((cue.at * 7.1) % 1)), side * 0.8);
    if (good > 0.5 && (sort === 'kamuro' || sort === 'yanagi' || sort === 'senrin')) this.sounds.play('crackle', loud * 0.7, wait + CLIMB + 1.1 + up / SOUND, 1, side * 0.8);
  }

  /** The people on the promenade: from the desk they are heard over the river. */
  private cheer(how: number): void {
    const [eye, s] = [this.c.camera.position, site.stage];
    const d = Math.hypot(eye.x - s.x, eye.z - s.z);
    this.sounds.play('cheer', (0.75 * how) / (1 + (d / 420) ** 2), 0.4 + d / SOUND);
  }

  /** Behind the desk, the head up: the racks, the river and the lit town below, the sky above. */
  private view(): CameraPose {
    const d = site.desk;
    const y = (this.c.world.standAt(d.x, d.z) ?? 30) + 1.9;
    const heading = compassToHeading(d.to);
    return { x: d.x + Math.sin(heading) * 1.9, y, z: d.z + Math.cos(heading) * 1.9, heading, pitch: 0.62, fov: 72 };
  }

  private action(key: string): Action | null {
    if (this.play.on) return null;
    const p = this.c.player.getPosition();
    if (Math.hypot(p.x - site.desk.x, p.z - site.desk.z) > NEAR) return null;
    if (this.running) return { hint: `${key} – Feuerwerk zünden`, run: () => this.way.begin(() => this.play.start()) };
    return this.way.offer(key);
  }

  /** On every day of the year: the post by the stage and the desk, which show where the day begins. */
  picture(): void {
    this.site.posts();
  }

  /** Right before the picture. */
  draw(): void {
    if (this.running) this.site.draw('fireworks');
    this.sky.setShare({ low: 0.45, medium: 0.8, high: 1 }[this.c.quality()]);
    this.sky.time = this.t;
    this.sky.update(this.c.camera as THREE.PerspectiveCamera, innerHeight * devicePixelRatio);
    // the bursts light the town from where they hang; a tenth of the moon each, together never more than an early dusk
    const [{ flash }, eye] = [this.sky, this.c.camera.position];
    const k = 0.11 / (1 + 0.1 * Math.max(flash.r, flash.g, flash.b));
    burstLight.set(this.ground.x - eye.x, 260, this.ground.z - eye.z, flash.r * k, flash.g * k, flash.b * k);
  }

  /** For pictures: exactly this second of the show, everything before it already in the air. */
  seek(t: number): void {
    this.sky.clear();
    this.t = t;
    this.next = this.line.cues.findIndex((q) => q.at >= t - 18);
    if (this.next < 0) this.next = this.line.cues.length;
    this.due();
    this.draw();
  }

  end(): void {
    this.play.stop();
    this.way.end();
    this.running = false;
    this.site.want('fireworks', null);
    burstLight.set(0, 1, 0, 0, 0, 0);
    this.c.events.emit('look.night', { who: 'japanFireworks', level: null });
    this.sky.clear();
    this.draw();
  }

  state(): Record<string, unknown> {
    return { running: this.running, second: this.t, seconds: this.line.seconds, cues: this.line.cues.length, ...this.sky.state(), site: this.site.state(), play: this.play.state() };
  }
}
