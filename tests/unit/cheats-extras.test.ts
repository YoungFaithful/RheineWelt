// The cheats on the vehicles that stand about: mending the nearest one, the roof tent, the list of places to jump to.
import { expect, it, vi } from 'vitest';

const tents = vi.hoisted(() => new Map<unknown, string>());
vi.mock('../../src/vehicles/roof-tent', () => ({ roofTentOf: (c: unknown) => tents.get(c) ?? 'off', setRoofTent: (c: unknown, t: string) => (tents.set(c, t), true) }));
const { Extras } = await import('../../src/cheats/extras');

const car = (x: number, id = 'hatch') => ({
  kind: id,
  car: { profile: { id }, damage: 'dented' as string | null, rideHeight: 0.5, put: null as number[] | null, position: () => ({ x, y: 10, z: 0 }), heading: () => 1, placeUpright(...at: number[]) { this.put = at; } },
});
function setUp(mode: string, cars: ReturnType<typeof car>[]) {
  const extras = Object.create(Extras.prototype);
  Object.assign(extras, { cheats: { ctx: { player: { mode, cars: () => cars, getPosition: () => ({ x: 0, y: 10, z: 0 }) } } } });
  return extras as { mend(): string | null; tent(): string };
}

it('mends the nearest vehicle, or the one he sits in, and says nothing without one', () => {
  const [far, near] = [car(9), car(-3)];
  expect(setUp('foot', [far, near]).mend()).toBe('Wie neu, und steht wieder');
  expect([near.car.put, near.car.damage, far.car.damage]).toEqual([[-3, 0, 1, 9.5], null, 'dented']);
  setUp('car', [far, near]).mend(); // the one he drives comes first
  expect(far.car.damage).toBeNull();
  expect(setUp('foot', []).mend()).toBeNull();
});

it('the roof tent goes on the nearest car that can carry one', () => {
  const [far, near, other] = [car(9, 'suv_turbo'), car(-5, 'suv_turbo'), car(1)];
  const e = setUp('foot', [far, near, other]);
  expect([e.tent(), e.tent(), e.tent()]).toEqual(['Dachzelt drauf, zugeklappt', 'Dachzelt aufgeklappt', 'Dachzelt ab']);
  expect([...tents.keys()]).toEqual([near.car]);
  expect(setUp('foot', [other]).tent()).toMatch(/^Dafür braucht es/);
});
