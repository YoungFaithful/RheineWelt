// The big drums on the promenade: by day the group plays its three pieces for who listens, and the player can take the drum in
// the middle of the front row. Everybody strikes on the beat: sounds are handed to the audio system a little ahead of time,
// and the arms are led there by the same numbers.
import * as THREE from 'three';
import site from '@region/content/japan-day/site.json';
import pieces from '@region/content/japan-day/pieces.json';
import type { CameraPose } from '../../../core/types';
import type { EventPart, EventRun } from '../../calendar';
import type { Action, EventContext } from '..';
import { read, type Note } from './beats';
import { Play, type Piece } from './play';
import { japanDaySite, type JapanDaySite } from './site';
import { Sounds } from './sounds';
import { STAGE } from './build';
import { WayIn } from './way-in';

export const DAY_EVENT = 'japan-tag';
/** Seconds a sound is started ahead of its beat, and between two pieces when nobody plays along. */
const EARLY = 0.12;
const REST = 9;
/** Metres round the stage in which one can step up. */
const NEAR = 13;
/** Who of the group plays which line: the row in front, the two behind with their rims, the big drum. */
const PLAYS: Readonly<Record<string, readonly number[]>> = { d: [1, 2, 3, 4], k: [5, 6], O: [7] };
/** Seconds an arm is on its way down, and back up. */
const DOWN = 0.2;
const BACK = 0.16;

interface Part extends Piece {
  group: Note[];
}
export const PIECES: readonly Part[] = pieces.pieces.map((p) => {
  const { notes, seconds } = read(p.beats, p.bpm);
  return { id: p.id, name: p.name, line: p.line, notes, group: read(p.group, p.bpm).notes, from: -0.6, to: seconds + 1.4, beat: 60 / p.bpm };
});

/** One drummer's arms: which strike comes next or was the last, and with which hand. */
interface Arms {
  at: number;
  right: boolean;
}

export class Drums implements EventPart {
  readonly play: Play;
  readonly site: JapanDaySite;
  readonly sounds: Sounds;
  private way: WayIn;
  private running: EventRun | null = null;
  private part: Part = PIECES[0]!;
  /** Seconds of the piece the group plays by itself. */
  private t = -3;
  private next = 0;
  private own = 0;
  private arms: Arms[] = Array.from({ length: 8 }, () => ({ at: -9, right: false }));
  private from = 0;

  constructor(private c: EventContext) {
    this.site = japanDaySite(c);
    this.way = new WayIn(c, DAY_EVENT, 'Japan-Tag am Rheinufer', site.stage);
    this.sounds = new Sounds(() => c.desk());
    this.play = new Play(c, {
      kind: 'drums', id: 'japan-trommeln', name: 'Die großen Trommeln', rule: 'Schlag, wenn die Zeichen auf der Trommel sind.', ahead: 2.1,
      pieces: () => PIECES,
      lag: () => this.sounds.lag(),
      begin: (p) => this.count(p as Part),
      hit: (s) => this.strike(s.note.key, s.grade === 'great' ? 1 : 0.72),
      stray: (key) => this.strike(key, 0.4),
      miss: () => {},
      done: (share) => this.over(share),
      left: () => this.count(PIECES[0]!, -4),
      camera: () => this.view(),
    });
    c.actions.push((key) => this.action(key));
  }

  begin(run: EventRun): void {
    this.running = run;
    this.site.want('drums', 'day');
    this.sounds.prepare();
    this.count(PIECES[0]!, -3);
  }

  end(): void {
    this.play.stop();
    this.way.end();
    this.running = null;
    this.site.want('drums', null);
  }

  update(dt: number, run: EventRun): void {
    this.running = run;
    this.site.update('drums', dt);
    if (!this.play.on) this.way.update(dt, run, this.site.standing, 'an der Bühne: mittrommeln');
    this.from += dt;
    if (this.play.on) {
      this.play.update(dt);
      if (this.play.phase === 'go') this.t = this.play.t;
      else this.t += dt;
    } else if (run.phase === 'on') {
      this.t += dt;
      if (this.t > this.part.to + REST) this.count(PIECES[(PIECES.indexOf(this.part) + 1) % PIECES.length]!, -1);
    } else return;
    if (this.play.phase !== 'pick') this.beat();
  }

  draw(): void {
    if (!this.running) return;
    this.swing();
    this.site.draw('drums');
  }

  private count(p: Part, from = p.from): void {
    this.part = p;
    this.t = from;
    this.next = this.own = 0;
    for (const a of this.arms) a.at = -9;
  }

  /** How loud the stage is from here, and on which side. */
  private near(): { gain: number; side: number } {
    if (this.play.on) return { gain: 1, side: 0 };
    const [eye, s] = [this.c.camera.position, this.site.stage];
    const d = Math.hypot(eye.x - s.x, eye.z - s.z);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.c.camera.quaternion);
    return { gain: d > 260 ? 0 : 1 / (1 + (d / 26) ** 2), side: (((s.x - eye.x) * right.x + (s.z - eye.z) * right.z) / Math.max(12, d)) * 0.7 };
  }

  /** Hands the next beats to the audio system. */
  private beat(): void {
    const { gain, side } = this.near();
    const { group, notes } = this.part;
    for (; this.next < group.length && group[this.next]!.at <= this.t + EARLY; this.next++) {
      const n = group[this.next]!;
      const wait = n.at - this.t;
      if (wait < -0.1) continue;
      if (n.key === 'O') this.sounds.play('big', 0.75 * gain, wait, 1, side);
      else if (n.key === 'd') [0.94, 1.03].forEach((pitch, i) => this.sounds.play('skin', 0.2 * gain, wait + i * 0.006, pitch, side + (i ? 0.35 : -0.35)));
      else this.sounds.play('rim', 0.16 * gain, wait, 0.95, side);
    }
    if (this.play.phase === 'go') return;
    for (; this.own < notes.length && notes[this.own]!.at <= this.t + EARLY; this.own++) {
      const n = notes[this.own]!;
      if (n.at - this.t >= -0.1) this.sound(n.key, 0.5 * gain, n.at - this.t, side);
    }
  }

  private sound(key: string, gain: number, wait = 0, side = 0): void {
    const right = key === 'R' || key === 'r';
    this.sounds.play(key === 'L' || key === 'R' ? 'skin' : 'rim', gain, wait, right ? 1.02 : 0.985, side);
  }

  /** The player's own strike, at once. */
  private strike(key: string, good: number): void {
    this.sound(key, 0.75 * good);
    this.arms[0] = { at: this.t, right: key === 'R' || key === 'r' };
    const streak = this.play.score?.streak ?? 0;
    if (streak && streak % 20 === 0) this.sounds.play('call', 0.5, 0.05);
  }

  private over(share: number | null): void {
    if (share === null) return;
    this.sounds.play('call', 0.6);
    this.sounds.play('cheer', 0.25 + 0.6 * share, 0.35);
    // nothing of the piece is left to be played by itself
    [this.next, this.own] = [this.part.group.length, this.part.notes.length];
  }

  /** The arms: down on the beat, then up again. */
  private swing(): void {
    const lot = this.site.drummers;
    if (!lot) return;
    const { group, notes } = this.part;
    const heard = this.t - this.sounds.lag();
    const lead = (who: number, list: readonly Note[], is: (k: string) => boolean, from: number, right: (n: Note) => boolean): void => {
      // the beat that is due next, or the one just struck
      for (let i = Math.max(0, from - 12); i < list.length; i++) {
        const n = list[i]!;
        if (!is(n.key) || heard - n.at > BACK) continue;
        if (n.at - heard < DOWN) this.arms[who] = { at: n.at, right: right(n) };
        break;
      }
    };
    for (const [line, who] of Object.entries(PLAYS)) for (const w of who) lead(w, group, (k) => k === line || (line === 'k' && k === 'd'), this.next, (n) => Math.round(n.at / this.part.beat) % 2 === 0);
    if (this.play.phase !== 'go') lead(0, notes, () => true, this.own, (n) => n.key === 'R' || n.key === 'r');
    const quiet = this.t < 0 || this.t > this.part.to || (this.play.on && this.play.phase !== 'go');
    this.arms.forEach((a, i) => {
      const p = lot.list[i];
      if (!p) return;
      const off = heard - a.at;
      p.move = quiet && off > 0.6 ? 'sticksUp' : 'taiko';
      // 0.9 = the stick is on the skin
      const u = off < -DOWN || off > BACK ? 0 : off < 0 ? 0.9 * (1 + off / DOWN) : 0.9 + (0.099 * off) / BACK;
      p.chance = (a.right ? 0 : 0.5) + u * 0.5;
    });
    lot.moved();
  }

  /** From the crowd over the heads to the stage, moving a little. */
  private view(): CameraPose {
    const { stage } = this.site;
    const a = 0.34 + 0.05 * Math.sin(this.from * 0.11);
    const far = 8.4;
    const [sx, cx] = [Math.sin(stage.heading + a), Math.cos(stage.heading + a)];
    return { x: stage.x - sx * far, y: stage.y + STAGE.high + 2.1, z: stage.z - cx * far, heading: stage.heading + a + Math.PI, pitch: -0.13, fov: 46 };
  }

  private action(key: string): Action | null {
    if (this.play.on) return null;
    const p = this.c.player.getPosition();
    if (Math.hypot(p.x - site.stage.x, p.z - site.stage.z) > NEAR) return null;
    // who has come before the beginning need not wait for it
    if (this.running && this.running.phase !== 'after' && this.site.standing) return { hint: `${key} – Mittrommeln`, run: () => this.way.begin(() => this.play.start()) };
    return this.running ? null : this.way.offer(key);
  }

  state(): Record<string, unknown> {
    return { running: !!this.running, phase: this.running?.phase ?? null, part: this.part.id, second: this.t, play: this.play.state(), card: this.way.open, site: this.site.state() };
  }
}
