// How the cars feel, as numbers: donut, handbrake turn, slides per ground, top speed, and what
// happens at top speed against a wall and at the edge of the area. On the real terrain.
import { beforeAll, describe, expect, it } from 'vitest';
import { Car, CAR, type CarControls } from '../../src/player/car';
import { FIXED_DT, G_BUILDING, G_WALL, Physics, initPhysics } from '../../src/player/physics';
import { PROFILES, type CarProfile } from '../../src/player/profiles';
import { loadWorld, rng } from './helpers';

const world = loadWorld();
const { groundAt } = world.field;
const { bounds } = world.manifest;
let physics: Physics;
/** The square east of the Schloss, heading east. The tests set the grip themselves. */
const START = { x: 230, z: -893, heading: -Math.PI / 2 };
const CARS = Object.values(PROFILES) as CarProfile[];
const DEG = 180 / Math.PI;

beforeAll(async () => {
  await initPhysics();
  physics = new Physics();
  for (const t of world.tiles) physics.addTile(t);
  physics.setBounds(bounds, 30, 50);
  physics.step();
});

function put(profile: CarProfile, grip = 1, at = START): Car {
  const car = new Car(physics, groundAt, at.x, at.z, at.heading, profile);
  car.gripAt = () => grip;
  run(car, 0.6, null);
  return car;
}

function run(car: Car, seconds: number, c: CarControls | null, each?: (t: number) => boolean | void): void {
  for (let f = 0; f < seconds / FIXED_DT; f++) {
    car.fixedUpdate(c, FIXED_DT);
    physics.step();
    car.afterStep(FIXED_DT);
    if (each?.(f * FIXED_DT)) return;
  }
}

function launch(car: Car, kmh: number): void {
  const f = car.forward();
  car.body.setLinvel({ x: (f.x * kmh) / 3.6, y: 0, z: (f.z * kmh) / 3.6 }, true);
}

/** Adds up the turning, so that more than a full turn counts. Radians, positive = left. */
function turnMeter(car: Car): () => number {
  let last = car.heading();
  let sum = 0;
  return () => {
    const h = car.heading();
    sum += Math.atan2(Math.sin(h - last), Math.cos(h - last));
    last = h;
    return sum;
  };
}

/** Diameter of the smallest circle round the points, to a centimetre (walks towards the farthest point). */
function circle(points: [number, number][]): number {
  let [x, z] = points[0]!;
  let r = 0;
  for (let i = 1; i <= 4000; i++) {
    let far = points[0]!;
    r = 0;
    for (const p of points) {
      const d = Math.hypot(p[0] - x, p[1] - z);
      if (d > r) [r, far] = [d, p];
    }
    x += (far[0] - x) / (i + 1);
    z += (far[1] - z) / (i + 1);
  }
  return 2 * r;
}

/** The four corners of the body on the ground. */
function corners(car: Car): [number, number][] {
  const p = car.position();
  const h = car.heading();
  const [fx, fz] = [-Math.sin(h), -Math.cos(h)];
  const { x: hx, z: hz } = CAR.halfExtents;
  return ([[1, 1], [1, -1], [-1, 1], [-1, -1]] as const).map(([a, b]) => [p.x + fx * hz * a + fz * hx * b, p.z + fz * hz * a - fx * hx * b]);
}

for (const profile of CARS) {
  describe(`handling: ${profile.name}`, () => {
    it('a donut on dry asphalt: a full turn, all four corners inside a circle of 12 m', () => {
      for (const side of [1, -1]) {
        const car = put(profile);
        const turned = turnMeter(car);
        const swept: [number, number][] = [];
        let seconds = 0;
        let up = 1;
        run(car, 8, { throttle: 1, steer: side, handbrake: true }, (t) => {
          swept.push(...corners(car));
          seconds = t;
          up = Math.min(up, car.upY());
          return Math.abs(turned()) >= 2 * Math.PI;
        });
        const d = circle(swept);
        console.log(`${profile.name}: donut ${side > 0 ? 'left' : 'right'}: one turn in ${seconds.toFixed(1)} s inside ${d.toFixed(1)} m`);
        expect(turned() * side).toBeGreaterThanOrEqual(2 * Math.PI - 0.01);
        expect(d).toBeLessThan(12);
        expect(up).toBeGreaterThan(0.9);
        car.dispose();
      }
    });

    it('a handbrake turn at 50 km/h turns the car by at least 120 degrees and stays on its wheels', () => {
      for (const side of [1, -1]) {
        const car = put(profile);
        launch(car, 50);
        const turned = turnMeter(car);
        let up = 1;
        let most = 0;
        run(car, 3, { throttle: 0, steer: side, handbrake: true }, () => {
          up = Math.min(up, car.upY());
          most = Math.max(most, turned() * side * DEG);
        });
        console.log(`${profile.name}: handbrake turn ${side > 0 ? 'left' : 'right'}: ${most.toFixed(0)}° (at rest ${(turned() * side * DEG).toFixed(0)}°), least upright ${up.toFixed(2)}`);
        expect(turned() * side * DEG).toBeGreaterThan(120);
        expect(up).toBeGreaterThan(0.9);
        expect(car.recoveries).toBe(0);
        car.dispose();
      }
    });

    it('the same handbrake slide goes further on gravel and grass than on asphalt', () => {
      const slide = (grip: number): number => {
        const car = put(profile, grip);
        launch(car, 50);
        const from = { ...car.position() };
        run(car, 8, { throttle: 0, steer: 1, handbrake: true }, () => car.speed() < 0.4);
        const p = car.position();
        car.dispose();
        return Math.hypot(p.x - from.x, p.z - from.z);
      };
      const [asphalt, gravel, grass] = [slide(1), slide(0.7), slide(0.6)];
      console.log(`${profile.name}: slide from 50 km/h: asphalt ${asphalt.toFixed(1)} m, gravel ${gravel.toFixed(1)} m, grass ${grass.toFixed(1)} m`);
      expect(gravel).toBeGreaterThan(asphalt * 1.3);
      expect(grass).toBeGreaterThan(gravel);
    });

    it('full lock and full gas at 100 km/h: the tail may come out, the car does not spin', () => {
      for (const grip of [1, 0.6]) {
        const car = put(profile, grip);
        launch(car, 100);
        let slip = 0;
        run(car, 2, { throttle: 1, steer: 1, handbrake: false }, () => void (slip = Math.max(slip, Math.abs(car.slipAngle()) * DEG)));
        console.log(`${profile.name}: full lock at 100 km/h, grip ${grip}: tail out by ${slip.toFixed(0)}° at most`);
        expect(slip).toBeLessThan(55);
        expect(car.slipAngle() * DEG).toBeLessThan(45);
        expect(car.upY()).toBeGreaterThan(0.9);
        car.dispose();
      }
    });

    it('at top speed it never passes through a house, the edge of the area or the ground', () => {
      const r = rng(11);
      let walls = 0;
      let edges = 0;
      let hardest = 0;
      for (let tries = 0; tries < 4000 && (walls < 40 || edges < 20); tries++) {
        const x = bounds.x0 + 8 + r() * (bounds.x1 - bounds.x0 - 16);
        const z = bounds.z0 + 8 + r() * (bounds.z1 - bounds.z0 - 16);
        const heading = r() * 2 * Math.PI;
        const [dx, dz] = [-Math.sin(heading), -Math.cos(heading)];
        const g = groundAt(x, z);
        if (g === null || !physics.boxFits(x, g + 1, z, { x: 1.1, y: 0.45, z: 2.4 }, { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) })) continue;
        const house = physics.castRay(x, g + 0.9, z, dx, 0, dz, 25, G_BUILDING);
        const edge = physics.castRay(x, g + 0.9, z, dx, 0, dz, 25, G_WALL);
        if (house === null && edge === null) continue;
        if (house !== null ? walls >= 40 : edges >= 20) continue;
        if ((house ?? edge)! < 4) continue;
        if (house !== null) walls++;
        else edges++;
        const car = put(profile, 1, { x, z, heading });
        const settled = car.recoveries;
        launch(car, profile.maxSpeed * 3.6);
        let last = { ...car.position() };
        run(car, 1.5, { throttle: 1, steer: 0, handbrake: false }, () => {
          const p = car.position();
          const d = Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z);
          const at = `${profile.name} from ${x.toFixed(1)}, ${z.toFixed(1)}, heading ${heading.toFixed(2)}`;
          if (d > 1e-4 && car.recoveries === settled) {
            expect(physics.castRay(last.x, last.y, last.z, (p.x - last.x) / d, (p.y - last.y) / d, (p.z - last.z) / d, d, G_BUILDING | G_WALL), `through a wall: ${at}`).toBeNull();
          }
          const ground = groundAt(p.x, p.z);
          expect(ground, `out of the area: ${at}`).not.toBeNull();
          expect(p.y - ground!, `below the ground: ${at}`).toBeGreaterThan(-0.2);
          if (car.recoveries === settled) hardest = Math.max(hardest, d / FIXED_DT); // righting itself also moves the car
          last = { ...p };
        });
        car.dispose();
      }
      console.log(`${profile.name}: ${walls} walls and ${edges} times the edge at up to ${(hardest * 3.6).toFixed(0)} km/h: nothing passed through`);
      expect(walls).toBe(40);
      expect(edges).toBe(20);
    });
  });
}

describe('estate and sports car differ', () => {
  it('the sports car is clearly quicker, faster and holds better', () => {
    const measure = (p: CarProfile): { to50: number; corner: number; stop: number } => {
      const car = put(p, 1, { ...START, x: 215 });
      const out = { to50: 0, corner: 0, stop: 0 };
      run(car, 8, { throttle: 1, steer: 0, handbrake: false }, (t) => {
        const kmh = car.forwardSpeed() * 3.6;
        if (!out.to50 && kmh >= 50) out.to50 = t;
        return out.to50 > 0;
      });
      launch(car, 100);
      const from = car.position().x;
      run(car, 8, { throttle: -1, steer: 0, handbrake: false }, () => car.forwardSpeed() < 0.8);
      out.stop = car.position().x - from;
      car.dispose();
      const c = put(p);
      launch(c, 70);
      const turned = turnMeter(c);
      run(c, 1, { throttle: 0.3, steer: 1, handbrake: false });
      out.corner = turned() * DEG;
      c.dispose();
      return out;
    };
    const [estate, sport] = [measure(PROFILES.estate), measure(PROFILES.sport)];
    console.log('estate', JSON.stringify(estate), 'sport', JSON.stringify(sport));
    expect(estate.to50).toBeLessThan(3.2);
    expect(sport.to50).toBeLessThan(estate.to50 * 0.8);
    expect(sport.corner).toBeGreaterThan(estate.corner * 1.1);
    expect(sport.stop).toBeLessThan(estate.stop);
    expect(PROFILES.sport.maxSpeed).toBeGreaterThan(PROFILES.estate.maxSpeed * 1.25);
  });
});
