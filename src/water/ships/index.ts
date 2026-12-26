// Ships on the Rhine (switch `ships`): barges, white day-trip ships and party boats. The rules are in traffic.ts, the models in
// barges.ts and passenger.ts. Every ship is one mesh, near by a second one with what only counts there, and all share one
// material and shader program with the Christmas markets and stations. Wakes are one more mesh, lamps at night one more.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import fairwayFile from '@region/content/ships/fairway.json';
import fleet from '@region/content/ships/fleet.json';
import type { Mixer } from '../../audio/mixer';
import { businessName } from '../../core/names';
import type { Player } from '../../player/player';
import type { World } from '../../world/world';
import { dark, lampOn, seedOf, warmUp } from '../../world/night/dark';
import { lampPoints } from '../../world/night/glow';
import type { Shape } from '../../world/market/shape';
import { barge, beamOf, type Cargo, lengthOf, paintOf } from './barges';
import { Fairway } from './fairway';
import { CLOSED, riverRise } from './level';
import { PICTURE, shipMaterial, type Word } from './look';
import type { Built } from './parts';
import { PARTY, partyBoat, WHITE, whiteShip } from './passenger';
import { aside, Solid } from './solid';
import { ShipSounds, side } from './sound';
import { DECK, gangway, HALF, layGangway, pontoon, type StageSpec } from './stages';
import { type Dir, type Kind, PACE, Ship, ShipTraffic, type Stop } from './traffic';
import { begun, type Track, trail, Wakes, type Waking } from './wake';

/** Metres from the eye at which each thing is drawn. */
const SEEN = { ship: 3400, fine: 480, dancers: 420, shadow: 420, lamps: 2600, wake: 1300 };
/** Metres from the player at which a ship is solid; it goes again a little farther off. */
const SOLID = 170;
/** m/s of the current that ships feel. */
const CURRENT = 1.4;
/** Seconds between two horns of a passing ship, at least and at most. */
const HORN = [70, 210] as const;

interface Afloat {
  ship: Ship | null;
  at: { x: number; y: number; z: number; heading: number };
  length: number;
  beam: number;
  built: Built;
  root: THREE.Group;
  fine: THREE.Mesh | null;
  body: THREE.Mesh;
  dancers: THREE.Mesh[];
  solid: Solid | null;
  track: Track | null;
  /** High water: it lies in a harbour somewhere, out of the game. */
  away: boolean;
}

export interface ShipsSetting {
  scene: THREE.Scene;
  world: World;
  player: Player;
  desk: () => Mixer | null;
}

export class Ships {
  readonly traffic: ShipTraffic;
  readonly sounds: ShipSounds;
  private way = new Fairway(fairwayFile);
  private group = new THREE.Group();
  private material: THREE.MeshStandardMaterial;
  private words: Word[] = [];
  private all: Afloat[] = [];
  private bridges: { mesh: THREE.Group; stage: Afloat; shore: readonly [number, number, number]; length: number; gate: Solid | null }[] = [];
  private wakes: Wakes;
  private lamps = lampPoints(700, 0.85);
  private clock = 0;
  private quiet = 25;
  private warned = 0;
  private eye = new THREE.Vector3();
  private look = new THREE.Vector3();
  private v = new THREE.Vector3();
  private started = false;
  private rise = 0;

  constructor(private c: ShipsSetting) {
    const { scene, world } = c;
    this.group.name = 'ships';
    this.traffic = new ShipTraffic(this.way);
    this.sounds = new ShipSounds(c.desk);
    const operator = this.word(businessName({ id: fleet.operator.id, type: fleet.operator.type, invented: fleet.operator.invented, name: fleet.operator.real }), 'blue');
    const stages = fleet.stages as unknown as StageSpec[];
    const build: (() => void)[] = [];

    stages.forEach((g, i) => {
      const sign = this.word(g.sign, 'blue');
      const at = this.way.nearest(g.x, g.z);
      const here = this.way.at(at.s, at.d);
      build.push(() => {
        const stage = this.launch(null, pontoon(g.length, sign, operator, i), { x: here.x, y: here.y, z: here.z, heading: Math.atan2(here.tx, here.tz) }, g.length, 2 * HALF);
        if (!g.shore) return;
        const mesh = new THREE.Group();
        const from = this.edge(stage);
        const length = Math.hypot(g.shore[0] - from.x, g.shore[2] - from.z, g.shore[1] - from.y);
        const b = gangway(length, operator);
        mesh.add(this.mesh(b.shape, 'both'), this.mesh(b.fine, 'receive'));
        layGangway(mesh, from, g.shore, length);
        this.group.add(mesh);
        this.bridges.push({ mesh, stage, shore: g.shore, length, gate: null });
      });
    });

    // barges, evenly along the river but not too evenly
    let id = 0;
    const { names, ports } = fleet.barges;
    for (const dir of [-1, 1] as Dir[]) {
      const list = (dir < 0 ? fleet.barges.up : fleet.barges.down) as Cargo[];
      list.forEach((cargo, i) => {
        const seed = id;
        const name = names[seed % names.length]!;
        const [bow, home] = [this.word(name, 'white'), this.word(`${name} · ${ports[(seed * 5) % ports.length]!}`, 'white')];
        const kind: Kind = cargo === 'convoy' ? 'convoy' : 'barge';
        const share = ((seed * 7) % 10) / 9;
        const pace = PACE[kind];
        const ship = new Ship(id++, kind, cargo, name, lengthOf(cargo, seed), beamOf(cargo), { up: pace.up[0] + (pace.up[1] - pace.up[0]) * share, down: pace.down[0] + (pace.down[1] - pace.down[0]) * share });
        this.traffic.add(ship, ((i + 0.5 + (((seed * 13) % 10) / 10 - 0.5) * 0.5) / list.length) * this.way.length, dir);
        build.push(() => this.launch(ship, barge({ cargo, length: ship.length, ...paintOf(seed), name: bow, home, seed }), ship, ship.length, ship.beam));
      });
    }

    fleet.tours.forEach((t, i) => {
      const kind = t.kind as 'white' | 'party';
      const size = kind === 'white' ? WHITE : PARTY;
      const stops: Stop[] = t.stops.map((q) => {
        if ('turn' in q) return { turn: this.way.nearest(q.turn![0]!, q.turn![1]!).s };
        const g = stages.find((p) => p.id === q.stage)!;
        const at = this.way.nearest(g.x, g.z);
        return { stage: g.id, s: at.s, d: at.d - HALF - size.beam / 2 - 0.45, wait: q.minutes! * 60 };
      });
      const [bow, home] = [this.word(t.name, 'white'), this.word('Düsseldorf', 'white')];
      const ship = new Ship(id++, kind, kind, t.name, size.length, size.beam, { up: PACE[kind].up[0], down: PACE[kind].down[0] }, { stops, sails: t.sails as 'day' | 'night' });
      this.traffic.add(ship, this.way.length / 2, 1);
      const first = t.from ?? 0;
      const q = stops[first]!;
      if ('turn' in q) {
        // from the turn before it on its way there
        const last = stops[(first + stops.length - 1) % stops.length]!;
        const s = 'turn' in last ? last.turn : last.s;
        this.traffic.put(ship, (s + q.turn) / 2, q.turn > s ? 1 : -1);
        ship.stop = first;
      } else this.traffic.moor(ship, first);
      build.push(() => this.launch(ship, kind === 'white' ? whiteShip(bow, home, operator, i) : partyBoat(bow, home, i), ship, size.length, size.beam));
    });

    this.material = shipMaterial(this.words, world.night, 8);
    for (const f of build) f();
    // its shader is there before the first ship comes into sight
    const speck = warmUp(new THREE.Mesh(this.all[0]!.body.geometry, this.material));
    speck.scale.setScalar(1e-4);
    speck.userData.shadow = 'none';
    this.wakes = new Wakes((x, z) => world.groundAt(x, z) ?? 0);
    this.group.add(speck, this.wakes.mesh, this.lamps.root);
    scene.add(this.group);
    this.traffic.onCall = (ship, what) => what !== 'arrives' && this.blow(ship, what === 'leaves' ? 3 : 1);
  }

  private word(text: string, on: Word['on']): ReturnType<typeof PICTURE.word> {
    return PICTURE.word(this.words.push({ text, on }) - 1);
  }

  private mesh(s: Shape, shadow: 'both' | 'receive'): THREE.Mesh {
    let g = s.geometry();
    if (shadow === 'both') {
      // rounded plating looks rounded, edges stay edges
      g = toCreasedNormals(g, 0.5);
      const n = g.getAttribute('normal');
      g.setAttribute('normal', new THREE.BufferAttribute(Int8Array.from({ length: n.count * 3 }, (_, i) => Math.round(n.getComponent(Math.floor(i / 3), i % 3) * 127)), 3, true));
      g.computeBoundingSphere();
    }
    const m = new THREE.Mesh(g, this.material);
    m.userData.shadow = shadow;
    return m;
  }

  private launch(ship: Ship | null, built: Built, at: Afloat['at'], length: number, beam: number): Afloat {
    const root = new THREE.Group();
    const body = this.mesh(built.shape, 'both');
    const fine = built.fine.points ? this.mesh(built.fine, 'receive') : null;
    const dancers = built.dancers.map((d) => this.mesh(d, 'receive'));
    root.name = ship?.name ?? 'stage';
    root.add(body, ...(fine ? [fine] : []), ...dancers);
    root.visible = false;
    this.group.add(root);
    const o: Afloat = { ship, at, length, beam, built: { ...built, shape: null!, fine: null!, dancers: [] }, root, fine, body, dancers, solid: null, track: null, away: false };
    this.all.push(o);
    return o;
  }

  /** The middle of a pontoon's land side, on deck. */
  private edge(o: Afloat): THREE.Vector3 {
    const { x, y, z, heading: h } = o.at;
    return new THREE.Vector3(x - Math.cos(h) * (HALF - 0.4), y + DECK + 0.1, z + Math.sin(h) * (HALF - 0.4));
  }

  /** One fixed step of the game, before the physics. */
  step(dt: number): void {
    const { player } = this.c;
    if (!this.started) {
      this.started = true;
      if (dark.value > 0.3) for (const o of this.traffic.ships) if (o.tour?.sails === 'night' && o.doing === 'moored') o.t = 1e4;
    }
    this.clock += dt;
    this.traffic.step(dt, dark.value > 0.3);
    const me = player.getPosition();
    this.harbour(me);
    const w = player.walker;
    for (const o of this.all) {
      const { at, ship } = o;
      const away = o.away ? Infinity : Math.hypot(at.x - me.x, at.z - me.z) - o.length / 2;
      if (away < SOLID && !o.solid) o.solid = new Solid(player.physics, o.built, at);
      else if (away > SOLID * 1.3 && o.solid) {
        o.solid.remove();
        o.solid = null;
      }
      if (!ship) {
        at.y = this.way.at(this.way.nearest(at.x, at.z).s).y;
        o.solid?.move(at);
        continue;
      }
      o.solid?.move(at);
      if (away < 25 && w && player.wet.swims) {
        const to = aside({ ...at, length: o.length, beam: o.beam }, w.curr, dt);
        if (to) w.carry({ x: to.x, y: w.curr.y, z: to.z });
      } else if (away < 25 && player.mode === 'car' && player.car && player.driven()?.group === 'boat') {
        // a boat in the way slides off along the bow, it is not shoved up the whole Rhine
        const p = player.car.position();
        const to = aside({ ...at, length: o.length, beam: o.beam + 1 }, p, dt);
        if (to) player.car.body.setTranslation({ x: to.x, y: p.y, z: to.z }, true);
      }
      if (away > SEEN.wake) {
        o.track = null;
        continue;
      }
      const [fx, fz] = [-Math.sin(at.heading), -Math.cos(at.heading)];
      const half = o.length / 2;
      o.track ??= ship.doing === 'moored' ? { way: 0, points: [] } : begun((m) => this.way.at(ship.s - ship.dir * (half + m), ship.d));
      const f = this.way.at(ship.s);
      trail(o.track, at.x - fx * half, at.z - fz * half, ship.v * dt, { x: f.tx * CURRENT * dt, z: f.tz * CURRENT * dt });
    }
    // the shut gates at the quay
    for (const b of this.bridges) {
      const [x, y, z] = b.shore;
      const away = Math.hypot(x - me.x, z - me.z);
      if (away < 60 && !b.gate) b.gate = new Solid(player.physics, { outlines: [], solids: [{ x0: -0.1, x1: 0.35, y1: 2.2, z0: -1.25, z1: 1.25 }] }, { x, y, z, heading: b.mesh.rotation.y });
      else if (away > 90 && b.gate) {
        b.gate.remove();
        b.gate = null;
      }
    }
    this.horns(dt, me);
  }

  /** Ships go to harbour and come back at high water where nobody sees it, or at once when the level jumps. */
  private harbour(me: { x: number; z: number }): void {
    const rise = riverRise();
    const jump = Math.abs(rise - this.rise) > 0.45;
    this.rise = rise;
    for (const o of this.all) {
      if (!o.ship) continue;
      const away = rise > (o.ship.tour ? CLOSED.tours : CLOSED.all);
      if (away !== o.away && (jump || Math.hypot(o.at.x - me.x, o.at.z - me.z) > SEEN.ship)) o.away = away;
    }
  }

  private horns(dt: number, me: { x: number; z: number }): void {
    this.quiet -= dt;
    this.warned -= dt;
    const afloat = this.c.player.wet.swims || this.c.player.driven()?.group === 'boat';
    for (const { ship: o, away } of this.all) {
      if (!o || o.doing === 'moored' || away) continue;
      const [dx, dz] = [me.x - o.x, me.z - o.z];
      const d = Math.hypot(dx, dz);
      if (d > 900) continue;
      const ahead = -dx * Math.sin(o.heading) - dz * Math.cos(o.heading) - o.length / 2;
      const across = Math.abs(dx * Math.cos(o.heading) - dz * Math.sin(o.heading));
      if (afloat && this.warned <= 0 && ahead > 0 && ahead < 170 && across < o.beam / 2 + 12) {
        this.warned = 9;
        this.blow(o, 2.4);
      } else if (this.quiet <= 0) {
        this.quiet = HORN[0] + ((this.clock * 7.3) % 1) * (HORN[1] - HORN[0]);
        this.blow(o, 1.4);
      }
    }
  }

  private blow(o: Ship, long: number): void {
    const at = { x: o.x, z: o.z };
    if (!this.all.find((q) => q.ship === o)?.away) this.sounds.blow(Math.hypot(o.x - this.eye.x, o.z - this.eye.z), side(this.eye, this.yaw(), at), (o.kind === 'convoy' ? 0.8 : o.kind === 'barge' ? 0.92 : 1.25) + ((o.id * 0.37) % 1) * 0.12, long);
  }

  private yaw(): number {
    return Math.atan2(-this.look.x, -this.look.z);
  }

  /** Once per picture. */
  update(camera: THREE.Camera): void {
    const { eye, v } = this;
    camera.getWorldPosition(eye);
    camera.getWorldDirection(this.look);
    const night = dark.value > 0;
    const waking: (Waking & { away: number })[] = [];
    let music: { distance: number; pan: number } | null = null;
    let engine: { distance: number; pan: number; pitch: number } | null = null;
    this.lamps.begin();
    for (const o of this.all) {
      const { at, ship, root } = o;
      const middle = Math.hypot(at.x - eye.x, at.z - eye.z);
      const away = Math.max(1, middle - o.length / 2);
      root.visible = away < SEEN.ship && !o.away;
      if (!root.visible) continue;
      const sway = ship ? Math.sin(this.clock * 0.5 + ship.id) : 0;
      root.position.set(at.x, at.y + sway * 0.025, at.z);
      root.rotation.set(0, at.heading, ship && o.beam < 12 ? sway * 0.003 : 0);
      if (o.fine) o.fine.visible = away < SEEN.fine;
      o.body.castShadow = away < SEEN.shadow;
      const party = ship?.kind === 'party' && night && lampOn(0.4) > 0.5;
      o.dancers.forEach((d, i) => {
        d.visible = party && away < SEEN.dancers;
        const beat = this.clock * (124 / 60) * Math.PI + (i * Math.PI) / 2;
        d.position.set(Math.sin(beat / 2) * 0.05, Math.abs(Math.sin(beat)) * 0.09, Math.cos(beat / 2 + i) * 0.04);
      });
      if (night && away < SEEN.lamps) {
        root.updateMatrixWorld();
        o.built.lamps.forEach((l, i) => {
          const on = lampOn(seedOf(i + (ship?.id ?? 50) * 3));
          if (on > 0) this.lamps.add(v.set(l.x, l.y, l.z).applyMatrix4(root.matrixWorld), l.colour[0] * on, l.colour[1] * on, l.colour[2] * on);
        });
      }
      if (!ship) continue;
      const pan = side(eye, this.yaw(), at);
      if (party && (!music || away < music.distance)) music = { distance: away, pan };
      if (ship.doing !== 'moored' && ship.kind !== 'party') {
        // the engine is aft
        const [x, z] = [at.x + Math.sin(at.heading) * o.length * 0.42, at.z + Math.cos(at.heading) * o.length * 0.42];
        const distance = Math.hypot(x - eye.x, z - eye.z, at.y + 3 - eye.y);
        if (distance < 380 && (!engine || distance < engine.distance)) engine = { distance, pan: side(eye, this.yaw(), { x, z }), pitch: 0.85 + ((ship.id * 0.29) % 1) * 0.3 };
      }
      if (o.track && ship.v > 0.2 && away < SEEN.wake) waking.push({ x: at.x, z: at.z, heading: at.heading, length: o.length, beam: o.beam, speed: Math.max(0.4, ship.v - (ship.doing === 'sail' ? ship.dir : -1) * CURRENT), track: o.track, away });
    }
    this.lamps.end();
    waking.sort((a, b) => a.away - b.away);
    this.wakes.draw(waking);
    for (const b of this.bridges) if (b.stage.root.visible) layGangway(b.mesh, this.edge(b.stage), b.shore, b.length);
    this.sounds.update(music, engine);
  }

  /** For tests and pictures: every ship with its place; `put(name, x, z, dir)` sets one on its lane near a point, `moor(name, stop)` at a stage. */
  state(): { name: string; kind: Kind; model: string; x: number; y: number; z: number; heading: number; v: number; dir: Dir; doing: string; solid: boolean; away: boolean; drawn: boolean }[] {
    return this.all.flatMap((o) => (o.ship ? [{ name: o.ship.name, kind: o.ship.kind, model: o.ship.model, x: o.at.x, y: o.at.y, z: o.at.z, heading: o.at.heading, v: o.ship.v, dir: o.ship.dir, doing: o.ship.doing, solid: !!o.solid, away: o.away, drawn: o.root.visible }] : []));
  }

  put(name: string, x: number, z: number, dir: Dir): void {
    const o = this.all.find((q) => q.ship?.name === name);
    if (!o) return;
    this.traffic.put(o.ship!, this.way.nearest(x, z).s, dir);
    o.track = null;
  }

  moor(name: string, stop: number): void {
    const o = this.all.find((q) => q.ship?.name === name);
    if (o) this.traffic.moor(o.ship!, stop);
  }
}
