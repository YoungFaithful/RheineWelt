// The people of a taxi fare as one sees them (switch `jobTaxi`): they wave at the kerb, walk to the door of the player's
// car, sit in it, get out again and stay on the pavement until nobody looks. The rules are in jobs/taxi.ts.
// And a few who get in and out at the stops of the line he drives; the seats are those of crowd.ts.
import * as THREE from 'three';
import type { Figure } from '../../../people/figure';
import { pickPerson } from '../../../people/mix';
import { ROWS } from './crowd';
import { kindOf } from '../../../vehicles/kinds';
import { dark } from '../../../world/night/dark';
import type { JobsContext } from '../jobs';
import type { TaxiCab } from '../jobs/taxi-kind';
import type { Waiting } from '../jobs/work';

type State = 'wait' | 'come' | 'in' | 'sit' | 'stand' | 'board';
interface Person {
  figure: Figure;
  state: State;
  /** Which of the seats. */
  seat: number;
  x: number;
  z: number;
  heading: number;
  /** Seconds in this state. */
  t: number;
  /** Where he goes when he has got out. */
  to: { x: number; z: number } | null;
  /** m/s, for whoever has to be in before the doors shut. */
  pace?: number;
}

/** Seats: metres to the right of the car's middle and behind the driver's seat. */
const SEATS = [{ x: 0.37, back: 1.1 }, { x: -0.37, back: 1.1 }, { x: 0.36, back: 0.12 }] as const;
/** Metres of the hips above the feet in `sit`, and above the driver's seat point; passengers lean back, or their heads reach the roof. */
const HIPS = 0.59;
const ABOVE = 0.22;
const LEAN = 0.25;
/** Share of their shins that is drawn: with all of them the shoes stick out under the car. */
const SHINS = 0.5;
/** Metres to the right of the way a car stands at the kerb, and between two who wait. */
const KERB = 2.6;
const APART = 0.8;
const WALK = 1.7;
/** Seconds at the door between the last step and the seat, and back. */
const BLINK = 0.35;
/** Metres from the player beyond which somebody who got out is taken away, and seconds after which it may be nearer if nobody looks. */
const GONE = 55;
/** Seconds somebody may need to the car; then he sits. */
const LONGEST = 9;
const turned = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** So many of those at a stop are seen on foot, by door; the others sit all the same. */
const SHOWN = 4;
/** Metres from the middle of a bus, or from the front of a tram, to its doors, behind; and from its middle to beside the door. */
const TRAM = { doors: [2.5, 9], side: 1.7 };
const BUS_SIDE = 1.7;
/** Seconds the last of them takes to the door. */
const IN = 2.5;

type Handed = Pick<Person, 'figure' | 'x' | 'z' | 'heading'>;

export interface Cabin extends TaxiCab {
  /** `change`: so many get in and out at a stop just now; `waiting` hands over up to so many of those who stand there. */
  update(dt: number, change?: { inward: number; outward: number } | null, waiting?: (most: number) => Handed[]): void;
}

export function createCabin(c: Pick<JobsContext, 'scene' | 'models' | 'player' | 'world' | 'events' | 'door'>): Cabin {
  const { player, world, models } = c;
  let people: Person[] = [];
  const sky = {
    get night() {
      return dark.value > 0.6;
    },
    get wet() {
      const { x, z } = player.getPosition();
      return /regen|gewitter|schnee/i.test(c.door()?.weather(x, z).label ?? '');
    },
  };

  /** Counts how often he got into something. */
  let visits = 0;
  let riding = false;
  const taxi = (): string | null => {
    const car = player.mode === 'car' ? c.door()?.current() : null;
    return car?.kind.includes('taxi') ? `${car.id} ${visits}` : null;
  };

  const ground = (x: number, z: number): number => (world.standAt(x, z) ?? 0) + world.roadLiftAt(x, z);
  const go = (p: Person, state: State): void => {
    p.state = state;
    p.t = 0;
  };
  /** Its middle, the way it looks, and half its size. */
  function car(): { x: number; z: number; heading: number; hw: number; hl: number } | null {
    const b = player.mode === 'car' ? c.door()?.body() : null;
    return b ? { x: b.x, z: b.z, heading: b.heading, hw: b.hw, hl: b.hl } : null;
  }
  type Car = NonNullable<ReturnType<typeof car>>;
  const local = (o: Car, x: number, z: number): { side: number; back: number } => {
    const [dx, dz, s, k] = [x - o.x, z - o.z, Math.sin(o.heading), Math.cos(o.heading)];
    return { side: dx * k - dz * s, back: dx * s + dz * k };
  };
  const inWorld = (o: Car, side: number, back: number): { x: number; z: number } => {
    const [s, k] = [Math.sin(o.heading), Math.cos(o.heading)];
    return { x: o.x + side * k + back * s, z: o.z - side * s + back * k };
  };
  const driverSeat = (): { x: number; y: number; z: number } => kindOf(c.door()?.current()?.kind ?? 'taxi').profile.seat;
  const doorBack = (seat: number): number => driverSeat().z + SEATS[seat]!.back - 0.25;

  function remove(p: Person): void {
    models.figures.remove(p.figure);
    people = people.filter((q) => q !== p);
  }

  const m = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), LEAN);
  /** Into the seat of the car as it is drawn in this picture. */
  function sit(p: Person): void {
    const { body } = player.drawn().vehicle;
    const s = SEATS[p.seat]!;
    const d = driverSeat();
    body.updateWorldMatrix(true, false);
    m.copy(body.matrixWorld);
    // turned about the hips
    p.figure.root.position.copy(at.set(s.x, d.y + ABOVE - HIPS * Math.cos(LEAN), d.z + s.back - HIPS * Math.sin(LEAN)).applyMatrix4(m));
    p.figure.root.quaternion.setFromRotationMatrix(m).multiply(lean);
  }

  function shins(figure: Figure, share: number): void {
    figure.over = () => ['L_Foot', 'R_Foot'].forEach((n) => figure.root.getObjectByName(n)?.parent?.scale.setScalar(share));
  }

  function walk(p: Person, dt: number, x: number, z: number, pace = WALK): boolean {
    const [dx, dz] = [x - p.x, z - p.z];
    const d = Math.hypot(dx, dz);
    if (d < 0.12) return true;
    const step = Math.min(d, pace * dt);
    p.x += (dx / d) * step;
    p.z += (dz / d) * step;
    p.heading += turned(Math.atan2(-dx, -dz) - p.heading) * Math.min(1, dt * 9);
    p.figure.move(pace);
    return false;
  }

  /** Nobody is driven through: whoever stands where the car comes steps to its side. */
  function dodge(p: Person, o: Car, dt: number): boolean {
    const { side, back } = local(o, p.x, p.z);
    const room = o.hw + 0.35;
    if (Math.abs(side) >= room || Math.abs(back) >= o.hl + 0.5) return false;
    const to = inWorld(o, (side < 0 ? -1 : 1) * Math.min(room, Math.abs(side) + 5 * dt), back);
    p.x = to.x;
    p.z = to.z;
    return true;
  }

  function step(p: Person, dt: number, o: Car | null): void {
    p.t += dt;
    const { figure } = p;
    if (p.state === 'wait' || p.state === 'stand') {
      if (o && o.hl < 4) dodge(p, o, dt);
      if (p.state === 'stand' && p.to) {
        if (walk(p, dt, p.to.x, p.to.z)) {
          p.to = null;
          figure.move(0);
        }
      } else if (p.state === 'wait') {
        // towards the taxi that comes
        const me = player.getPosition();
        if (o && Math.hypot(me.x - p.x, me.z - p.z) < 60) p.heading += turned(Math.atan2(-(me.x - p.x), -(me.z - p.z)) - p.heading) * Math.min(1, dt * 3);
        if (figure.playing.clip !== 'wave' && figure.has('wave') && p.t > 0.4 + p.seat * 0.5) figure.play('wave', { then: () => ((p.t = -0.3), figure.play('idle')) });
      }
    } else if (p.state === 'board') {
      // through the door: the next picture has him on a seat
      if (!p.to || p.t > LONGEST || walk(p, dt, p.to.x, p.to.z, p.pace)) return remove(p);
    } else if (p.state === 'come' && o) {
      const { side, back } = local(o, p.x, p.z);
      const right = (p.seat === 1 ? -1 : 1) as 1 | -1;
      const beside = right * (o.hw + 0.45);
      const door = doorBack(p.seat);
      const across = Math.sign(side) !== right;
      // round the car: first to its end, then along its side
      const end = o.hl + 0.6;
      const goal = across && Math.abs(back) < end - 0.1 ? inWorld(o, Math.sign(side) * (o.hw + 0.5), end)
        : across || (Math.abs(side) < o.hw + 0.3 && Math.abs(back) > o.hl) ? inWorld(o, beside, Math.sign(back || 1) * end)
        : inWorld(o, beside, door);
      const there = walk(p, dt, goal.x, goal.z);
      dodge(p, o, dt);
      const now = local(o, p.x, p.z);
      if ((there && Math.abs(now.back - door) < 0.3 && Math.abs(now.side - beside) < 0.3) || p.t > LONGEST) {
        go(p, 'in');
        figure.root.visible = false;
        c.events.emit('sound.play', { name: 'car_door_close', gain: 0.6 });
      }
    } else if (p.state === 'in' && p.t > BLINK) {
      go(p, 'sit');
      figure.setGear(false);
      figure.lifted = true;
      shins(figure, SHINS);
      figure.play('sit', { fade: 0, at: Math.random() * 5 });
      figure.root.visible = true;
    }
    if (p.state === 'sit') sit(p);
    else {
      figure.root.position.set(p.x, ground(p.x, p.z), p.z);
      figure.root.rotation.set(0, p.heading, 0, 'XYZ');
    }
    figure.update(dt);
  }

  function person(x: number, z: number, heading: number, state: State, seat: number): Person | null {
    let who = pickPerson('street', sky.night ? 23 : 15, Math.random);
    while (who.group === 'pupil') who = pickPerson('street', 15, Math.random);
    const figure = models.figures.make(who.look, { variant: Math.floor(Math.random() * 4) });
    if (!figure) return null;
    const p: Person = { figure, state, seat, x, z, heading, t: 0, to: null };
    figure.play('idle');
    c.scene.add(figure.root);
    people.push(p);
    return p;
  }

  /** A stop of the line: some come out of the doors and walk off; those who stand there get in, and when they are too few some hurry up. */
  function stop({ inward, outward }: { inward: number; outward: number }, waiting: (most: number) => Handed[]): void {
    const me = player.getPosition();
    const o = { x: me.x, z: me.z, heading: player.getHeading(), hw: 0, hl: 0 };
    const rows = ROWS[c.door()?.current()?.kind ?? ''];
    const doors = rows && player.mode === 'car' ? rows[0]!.doors : TRAM.doors;
    const side = rows ? BUS_SIDE : TRAM.side;
    const some = Math.min(SHOWN, outward);
    for (let i = 0; i < some; i++) {
      const [at, to] = [inWorld(o, side + (i >> 1) * 0.7, doors[i % doors.length]! + 0.3), inWorld(o, side + 2.5 + i * 0.5, doors[i % doors.length]! + 3 + i * 1.1)];
      const p = person(at.x, at.z, o.heading - Math.PI / 2, 'stand', i);
      if (p) p.to = to;
    }
    const inside = side - 0.3;
    const stood = waiting(inward);
    for (const h of stood) {
      const back = local(o, h.x, h.z).back;
      const to = inWorld(o, inside, doors.reduce((a, b) => (Math.abs(b - back) < Math.abs(a - back) ? b : a)));
      people.push({ ...h, state: 'board', seat: 0, t: 0, to, pace: Math.min(3, Math.max(WALK, Math.hypot(to.x - h.x, to.z - h.z) / IN)) });
    }
    for (let i = 0; i < Math.min(SHOWN, inward) - stood.length; i++) {
      const [at, to] = [inWorld(o, side + 2 + i * 0.4, doors[i % doors.length]! - 1.6 - i * 0.8), inWorld(o, inside, doors[i % doors.length]! - 0.3)];
      const p = person(at.x, at.z, o.heading + Math.PI / 2, 'board', i);
      if (p) p.to = to;
    }
  }
  let served: object | null = null;

  return {
    sky: () => sky,
    taxi,
    open() {
      const door = c.door();
      if (!door || player.mode !== 'foot' || player.vehicleInReach()) return null;
      const p = player.getPosition();
      const loot = door.takeable(p.x, p.z, 3.4).find((l) => l.from === 'parked' && /taxi:/.test(l.id));
      return loot ? () => void door.take(loot) : null;
    },
    call(place: Waiting, n: number) {
      for (const p of people.filter((q) => q.state === 'wait')) remove(p);
      const { x, z, heading } = place;
      for (let i = 0; i < n; i++) {
        const along = (i - (n - 1) / 2) * APART;
        const p = person(x + Math.cos(heading) * KERB - Math.sin(heading) * along, z - Math.sin(heading) * KERB - Math.cos(heading) * along, heading + Math.PI / 2, 'wait', i);
        if (p) step(p, 0, null);
      }
    },
    board() {
      for (const p of people) if (p.state === 'wait') go(p, 'come');
    },
    stay() {
      for (const p of people) if (p.state === 'come') go(p, 'wait');
    },
    // without the people pack nobody is seen, and the fare is in at once
    seated: () => (people.some((p) => p.state === 'wait' || p.state === 'come' || p.state === 'in') ? people.filter((p) => p.state === 'sit').length : 3),
    alight() {
      const o = car() ?? { ...player.getPosition(), heading: player.getHeading(), hw: 0.9, hl: 2.3 };
      for (const p of [...people]) {
        if (p.state === 'wait') {
          remove(p);
          continue;
        }
        if (p.state !== 'sit' && p.state !== 'in' && p.state !== 'come') continue;
        if (p.state !== 'come') {
          // on the side of the kerb, whichever door he sat at
          const spot = inWorld(o, o.hw + 0.45, doorBack(0) + p.seat * 0.7);
          Object.assign(p, { ...spot, heading: o.heading - Math.PI / 2 });
        }
        go(p, 'stand');
        p.to = inWorld(o, o.hw + 2.2, 1.6 + p.seat * 0.9);
        p.figure.setGear(true);
        p.figure.lifted = false;
        shins(p.figure, 1);
        p.figure.root.visible = true;
        p.figure.move(WALK);
      }
    },
    update(dt, change = null, waiting = () => []) {
      if (change && !served) stop(change, waiting);
      served = change;
      const now = player.mode === 'car';
      if (now && !riding) visits++;
      riding = now;
      if (!people.length) return;
      const o = car();
      const me = player.getPosition();
      for (const p of [...people]) {
        step(p, dt, o);
        if (p.state === 'stand' && Math.hypot(me.x - p.x, me.z - p.z) > GONE) remove(p);
      }
    },
  };
}
