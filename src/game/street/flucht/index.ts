// The getaway driver in the world: the dark van, the two of the crew, the bell, the police and the press at the
// scrapyard. The rules are in getaway.ts, the places in places.ts. A kind of job like the others (jobs/kind.ts).
import * as THREE from 'three';
import type { Events } from '../../../core/events';
import type { Models, PersonModel } from '../../../core/models';
import type { PlayerApi, PursuitApi, WorldApi } from '../../../core/types';
import { START } from '../catalogue';
import type { Door, Spot as Stand } from '../door';
import { kerb, type Address, type Roads } from '../jobs/addresses';
import type { JobKind } from '../jobs/kind';
import { Getaway, type Stage, type Way } from './getaway';
import { HEISTS, HOMES, YARDS, type Heist, type HomeId, type Spot } from './places';

export interface FluchtContext {
  scene: THREE.Scene;
  events: Events;
  world: WorldApi;
  player: PlayerApi;
  models: Models;
  door(): Door | null;
  pursuit(): PursuitApi;
}

const VAN = 'fluchtwagen';
/** The biggest job sets the measure, the others pay less by their `pay`. */
const MOST = Math.max(...HEISTS.map((h) => h.pay));
/** Dull and nearly black: a workman's van nobody has washed. */
const PAINT = '#23272b';
const NOTE = 'dunkler Lieferwagen, schwarze Scheiben';
const CREW = ['crew-jacke', 'crew-jeans'];
/** Metres the crew goes at most, until a wall takes them out of sight. */
const PATH = 16;
const BELL_FAR = 260;

/** The place at the kerb of a street, the way one comes from `from`; null without ground, or without a way there. */
export function placeOn(world: Roads, from: { x: number; z: number }, spot: Spot, label: string): Address | null {
  const b = world.bounds;
  if (spot.x < b.x0 + 20 || spot.x > b.x1 - 20 || spot.z < b.z0 + 20 || spot.z > b.z1 - 20) return null;
  // the nearest stretch may be closed off, or the far side of a parted street: then the next one, a car's length and more away
  const tried: { x: number; z: number }[] = [];
  for (const road of world.roadSpots(spot.x, spot.z, { for: 'car', maxDistance: 160 })) {
    if ((spot.street && road.name !== spot.street) || tried.some((t) => Math.hypot(t.x - road.x, t.z - road.z) < 8)) continue;
    const at = kerb(world, from, road, label);
    if (at) return at;
    if (tried.push(road) > 12) break;
  }
  return null;
}

/** The whole way of a job: a home one can drive to, and its yard. */
export function wayOf(world: Roads, heist: Heist, from: { x: number; z: number }, random: () => number): Way | null {
  const target = placeOn(world, from, heist.target, heist.victim());
  if (!target) return null;
  const left: HomeId[] = [...heist.homes];
  while (left.length) {
    const h = HOMES[left.splice(Math.floor(random() * left.length), 1)[0]!];
    const home = placeOn(world, target, h, h.street);
    const yard = home && placeOn(world, home, YARDS[h.yard], YARDS[h.yard].name);
    if (home && yard) return { target, home, yard, victim: heist.victim(), quarter: h.quarter, yardName: YARDS[h.yard].name, inside: heist.inside, pay: heist.pay / MOST };
  }
  return null;
}

/** What the press leaves of a van: dented sheet metal in a block. */
function pressed(): THREE.Mesh {
  const g = new THREE.BoxGeometry(1.5, 1.1, 1.3, 7, 5, 6);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const dent = 1 - 0.035 * (1 + Math.sin(x * 9 + z * 5) * Math.cos(y * 11 - x * 4)); // by the place, so that the edges stay closed
    p.setXYZ(i, x * dent, y * (y < 0 ? 1 : dent), z * dent);
  }
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ color: 0x3a4046, roughness: 0.5, metalness: 0.35, flatShading: true }));
}

export function createFlucht(c: FluchtContext): JobKind {
  const { world, player, events } = c;
  let running: Getaway | null = null;
  /** The vehicle he came in: it stands at the yard when the van is gone. */
  let own: { id: string; kind: string } = { id: START.vehicleId, kind: START.vehicle };
  let vanAt: { x: number; z: number; heading: number } = { x: 0, z: 0, heading: 0 };
  let cube: THREE.Mesh | null = null;
  const figures: { model: PersonModel; bag: THREE.Mesh }[] = [];

  events.on('player.horn', () => running?.horn());

  const inVan = (): boolean => player.mode === 'car' && c.door()?.current()?.id === VAN;
  const floor = (x: number, z: number): number => (world.standAt(x, z) ?? 0) + world.roadLiftAt(x, z);

  function people(): typeof figures {
    if (!figures.length) {
      for (const id of CREW) {
        const model = c.models.person(id, '#3b3f45');
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.55), new THREE.MeshStandardMaterial({ color: 0x1c1f1a, roughness: 0.95 }));
        bag.position.set(0.36, 0.62, 0);
        bag.castShadow = true;
        model.root.add(bag);
        model.root.visible = false;
        c.scene.add(model.root);
        figures.push({ model, bag });
      }
    }
    return figures;
  }

  /** From the van's right side to where a wall, a hedge or a corner takes them out of sight. */
  function pathFrom(v: typeof vanAt): { x: number; z: number }[] {
    const from = { x: v.x + Math.cos(v.heading) * 1.9, z: v.z - Math.sin(v.heading) * 1.9 };
    const y = floor(from.x, from.z) + 0.9;
    let best = { ...from, score: -1 };
    for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05]) {
      const [dx, dz] = [Math.cos(v.heading + turn), -Math.sin(v.heading + turn)];
      let free = 0;
      while (free < PATH && player.body.walks({ x: from.x, y, z: from.z }, { x: from.x + dx * (free + 1), y: floor(from.x + dx * (free + 1), from.z + dz * (free + 1)) + 0.9, z: from.z + dz * (free + 1) })) free++;
      const score = free + (free < PATH ? 8 : 0); // rather up to a wall than off into the open
      if (free >= 3 && score > best.score) best = { x: from.x + dx * (free - 0.4), z: from.z + dz * (free - 0.4), score };
    }
    return [from, best];
  }

  function stage(target: Address): Stage {
    const pursuit = c.pursuit();
    let walk: { path: { x: number; z: number }[]; speed: number; done: number; length: number; gone: boolean } | null = null;
    let ringing = false;
    let ring = 0;

    const show = (on: boolean, bags: boolean): void => {
      for (const f of people()) {
        f.model.root.visible = on;
        f.bag.visible = bags;
      }
    };
    const go = (path: { x: number; z: number }[], speed: number, gone: boolean): void => {
      const [a, b] = [path[0]!, path[path.length - 1]!];
      walk = { path, speed, done: 0, length: Math.hypot(b.x - a.x, b.z - a.z), gone };
    };
    /** Both on their way, the second a step behind and beside. */
    function place(dt: number): void {
      if (!walk) return;
      const [a, b] = [walk.path[0]!, walk.path[walk.path.length - 1]!];
      walk.done = Math.min(walk.length + 1.2, walk.done + walk.speed * dt);
      const [ux, uz] = walk.length > 0.1 ? [(b.x - a.x) / walk.length, (b.z - a.z) / walk.length] : [-Math.cos(vanAt.heading), Math.sin(vanAt.heading)];
      people().forEach(({ model }, i) => {
        const at = Math.max(0, Math.min(walk!.length, walk!.done - i * 1.2));
        const beside = i ? 0.5 : -0.5;
        const [x, z] = [a.x + ux * at - uz * beside, a.z + uz * at + ux * beside];
        model.root.position.set(x, floor(x, z), z);
        model.root.rotation.y = Math.atan2(-ux, -uz);
        const moving = walk!.speed > 0 && at < walk!.length && walk!.done > 0;
        model.setMotion(moving ? (walk!.speed > 2.5 ? 'run' : 'walk') : 'idle', walk!.speed);
        if (walk!.gone && at >= walk!.length) model.root.visible = false;
        model.update(dt);
      });
    }

    return {
      inside: inVan,
      van() {
        const door = c.door();
        const v = door?.current();
        if (v?.id === VAN) vanAt = { x: v.x, z: v.z, heading: v.heading };
        else if (!door?.has(VAN)) return null;
        return { x: vanAt.x, z: vanAt.z };
      },
      crew(what) {
        if (what === 'aboard') {
          walk = null;
          return show(false, false);
        }
        const path = what === 'wait' ? [pathFrom(vanAt)[0]!] : pathFrom(vanAt);
        show(true, what === 'out' || what === 'home');
        if (what === 'wait') go(path, 0, false);
        else if (what === 'out') go(path.reverse(), 4.6, false);
        else go(path, 1.6, true);
        place(0);
      },
      bell(on) {
        ringing = on;
        ring = 0;
      },
      step(dt) {
        const door = c.door();
        // the model from the file may arrive late
        door?.paint(VAN, PAINT);
        door?.darken?.(VAN);
        place(dt);
        if (ringing && (ring -= dt) <= 0) {
          ring = 5;
          const p = player.getPosition();
          const near = 1 - Math.hypot(p.x - target.x, p.z - target.z) / BELL_FAR;
          if (near > 0) events.emit('sound.play', { name: 'school_bell', gain: near * near });
        }
      },
      police() {
        const s = pursuit.state();
        return { stage: s.stage, seen: s.seen, unseenFor: s.unseenFor };
      },
      call: (known) => void pursuit.alarm({ x: target.x, z: target.z }, known),
      scrap() {
        const door = c.door();
        if (!door) return;
        events.emit('screen.dip', {});
        const at: Stand = { ...vanAt };
        // his own car, as it is; one that is gone comes back
        if (!door.has(own.id) && !door.put(own.id, own.kind, { x: at.x - Math.sin(at.heading) * 7, z: at.z - Math.cos(at.heading) * 7, heading: at.heading })) return;
        // a few steps off first: getting in takes whatever is nearest, and that is the van
        if (player.mode === 'car' && !player.exitVehicle()) return;
        player.teleport(at.x - Math.sin(at.heading) * 14, at.z - Math.cos(at.heading) * 14, at.heading);
        if (!door.enter(own.id) || door.current()?.id !== own.id) return;
        door.remove(VAN);
        // where the van stood, or a little back: his own car may be longer, and there may be a wall in front
        const [bx, bz] = [Math.sin(at.heading), Math.cos(at.heading)];
        const back = [0, 2, 4, 6, 8].find((d) => door.fits(at.x + bx * d, at.z + bz * d, at.heading, own.kind)) ?? 0;
        player.teleport(at.x + bx * back, at.z + bz * back, at.heading);
        cube ??= pressed();
        const [x, z] = [at.x + Math.cos(at.heading) * 2.6, at.z - Math.sin(at.heading) * 2.6];
        cube.position.set(x, floor(x, z) + 0.55, z);
        cube.rotation.y = at.heading + 0.3;
        cube.castShadow = true;
        c.scene.add(cube);
      },
      dispose() {
        ringing = false;
        walk = null;
        if (figures.length) show(false, false);
        pursuit.setJob(null);
        running = null;
        const door = c.door();
        if (door?.has(VAN) && !inVan() && door.current()?.id !== VAN) door.remove(VAN);
      },
    };
  }

  /** The van at the kerb, a few steps from where he stands. */
  function putVan(heist: Heist): boolean {
    const door = c.door();
    if (!door) return false;
    const mine = door.current();
    if (mine && mine.id !== VAN) own = { id: mine.id, kind: mine.kind };
    const p = player.getPosition();
    const from = Math.hypot(p.x - heist.start.x, p.z - heist.start.z) < 150 ? p : heist.start;
    const road = world.nearestRoad(from.x, from.z, { for: 'car', maxDistance: 60 });
    if (!road) return false;
    const [fx, fz] = [-Math.sin(road.heading), -Math.cos(road.heading)];
    const out = Math.max(0.8, road.width / 2 - 1.3);
    const spot = door.put(VAN, 'van', { x: road.x + fx * 11 - fz * out, z: road.z + fz * 11 + fx * out, heading: road.heading });
    if (!spot) return false;
    vanAt = { x: spot.x, z: spot.z, heading: spot.heading };
    door.paint(VAN, PAINT);
    door.darken?.(VAN);
    return true;
  }

  return {
    id: 'flucht',
    map: 'flucht',
    colour: 0x8f7bd8,
    word: 'Fluchtwagen',
    verb: 'Fahrerjob',
    onFoot: null, // the van stands there
    none: '„Heute nicht. Zu viele Leute unterwegs.“',
    again: 'Noch ein Ding',
    places: HEISTS.map((h) => ({ id: h.id, name: h.name, x: h.start.x, z: h.start.z, street: h.start.street })),
    offer(place, { done, best }) {
      const heist = HEISTS.find((h) => h.id === place.id);
      if (!heist) return null;
      return {
        note: `„${heist.teaser}“${done && best[1] ? ` · Bester Lohn: ${Math.round(best[1])} €` : ''}`,
        rows: [
          {
            id: 'start', label: 'Fahrer machen', step: 1, detail: `${heist.victim()}, dann ein Wohnhaus, dann der Schrottplatz · mehr Geld ohne Aufsehen`,
            make(out) {
              if (c.pursuit().state().stage > 0) {
                out.say('„Mit der Polizei am Hals? Komm später wieder.“');
                return null;
              }
              const way = wayOf(world, heist, heist.start, Math.random);
              if (!way || !putVan(heist)) return null;
              if (cube) c.scene.remove(cube);
              const work = new Getaway(heist.name, way, stage(way.target), out);
              const visit = Math.random() < 0.6;
              c.pursuit().setJob({
                burden: () => (work.loaded ? { fine: 4, keen: 1.25 } : { fine: 1, keen: 1 }),
                vehicle: () => (inVan() ? NOTE : null),
                patrol: () => (visit && work.calm && Math.hypot(player.getPosition().x - way.target.x, player.getPosition().z - way.target.z) < 400 ? way.target : null),
              });
              return (running = work);
            },
          },
        ],
      };
    },
  };
}
