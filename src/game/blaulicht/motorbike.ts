// The police motorbike and its officer: a white tourer with a green band, a high screen, cases and blue lights; he sits
// upright with his hands on the grips and his boots on the rests, puts a foot down at a stop and leans with it in bends.
import * as THREE from 'three';
import type { Models } from '../../core/models';
import { painted } from '../../core/shapes';
import type { Car } from '../../player/car';
import { twoWheelerView } from '../../vehicles/models/two-wheels';
import { legStand } from '../../vehicles/models/kickstand';
import { MAT, Sketch, paint, type V3 } from '../../vehicles/sketch';
import type { Unit } from './crew';
import { dress } from './uniform';

const WHEEL_RADIUS = 0.31;
/** The movers (movers.ts) count the steering of everything for a car of this wheelbase. */
const WHEELBASE = 2.6;
/** Radians it leans at the most. */
const MOST_LEAN = 0.72;

/** Radians a two-wheeler leans to the left at this speed (m/s) and steering angle (positive = left). */
export const leanOf = (speed: number, steer: number): number => Math.max(-MOST_LEAN, Math.min(MOST_LEAN, Math.atan((speed * speed * Math.tan(steer)) / (WHEELBASE * 9.81))));

let word: THREE.MeshStandardMaterial | null = null;
const lettered = (): THREE.MeshStandardMaterial =>
  (word ??= new THREE.MeshStandardMaterial({
    roughness: 0.4,
    map: painted(512, 128, true, (g) => {
      g.fillStyle = '#0d5c36';
      g.fillRect(0, 0, 512, 128);
      g.fillStyle = '#e6e9e6';
      g.font = '700 96px Helvetica, Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('POLIZEI', 256, 68);
    }),
  }));

function machine() {
  const [r, zf, zr] = [WHEEL_RADIUS, -0.72, 0.7];
  const [white, green] = [paint(0xe6e9e6, 0.1), paint(0x0d5c36, 0.1)];
  const brakeLamp = MAT.lampRed.clone();
  const head: V3 = [0, 0.82, -0.42];
  const s = new Sketch()
    // tank and seat
    .ball(white, [0.17, 0.14, 0.3], [0, 0.87, -0.1], [0.1, 0, 0], 22)
    .slab(green, [[-0.34, 0.82], [0.12, 0.8], [0.16, 0.74], [-0.3, 0.72]], 0.33, 0, 0.02)
    .slab(MAT.seat, [[0.08, 0.86], [0.2, 0.81], [0.46, 0.82], [0.56, 0.86], [0.56, 0.78], [0.42, 0.73], [0.1, 0.74]], 0.28, 0, 0.03)
    .slab(white, [[0.4, 0.76], [0.62, 0.8], [0.9, 0.84], [0.88, 0.76], [0.6, 0.68], [0.38, 0.64]], 0.22, 0, 0.02)
    // the boxer engine: case, a cylinder to each side, gearbox
    .box(MAT.engine, [0.28, 0.3, 0.42], [0, 0.42, -0.02], [0, 0, 0], 0.06)
    .box(MAT.dullSteel, [0.24, 0.22, 0.26], [0, 0.42, 0.28], [0, 0, 0], 0.05)
    .ring(MAT.black, r + 0.045, 0.01, [0, r, zr], 1.7, 0.75, 24, 0.09)
    .box(MAT.lampRed, [0.16, 0.06, 0.02], [0, 0.79, 0.905]).box(brakeLamp, [0.13, 0.04, 0.025], [0, 0.79, 0.907])
    .box(MAT.plate, [0.2, 0.17, 0.008], [0, 0.6, 0.98], [-0.25, 0, 0])
    // radio case behind the seat
    .box(white, [0.3, 0.17, 0.3], [0, 0.97, 0.72], [0, 0, 0], 0.045)
    .box(green, [0.302, 0.05, 0.302], [0, 0.95, 0.72], [0, 0, 0], 0.02)
    // the nose of the fairing, fixed to the frame, with two lamps
    .ball(white, [0.27, 0.23, 0.24], [0, 0.95, -0.6], [0.15, 0, 0], 24)
    .box(MAT.black, [0.36, 0.05, 0.16], [0, 1.1, -0.5], [0.35, 0, 0], 0.02)
    .ball(MAT.lampWhite, [0.15, 0.075, 0.05], [0, 0.96, -0.81], [0.1, 0, 0], 20);
  for (const x of [-1, 1]) {
    s.box(MAT.engine, [0.17, 0.13, 0.19], [x * 0.24, 0.4, -0.12], [0, 0, 0], 0.03);
    for (let i = 0; i < 5; i++) s.box(MAT.engine, [0.008, 0.165, 0.215], [x * (0.17 + i * 0.026), 0.4, -0.12]);
    s.box(MAT.dullSteel, [0.05, 0.12, 0.17], [x * 0.335, 0.4, -0.12], [0, 0, 0], 0.025)
      // sides of the fairing down to the engine
      .slab(white, [[-0.72, 0.98], [-0.42, 1.02], [-0.22, 0.86], [-0.24, 0.62], [-0.46, 0.54], [-0.62, 0.72]], 0.035, x * 0.225, 0.012)
      .slab(green, [[-0.7, 0.86], [-0.225, 0.82], [-0.23, 0.72], [-0.63, 0.74]], 0.042, x * 0.226, 0.01)
      // cases, their lids, the bars they hang on
      .box(white, [0.19, 0.34, 0.46], [x * 0.33, 0.66, 0.66], [0, 0, 0], 0.045)
      .box(MAT.black, [0.196, 0.012, 0.466], [x * 0.33, 0.755, 0.66], [0, 0, 0], 0.005)
      .print(lettered(), 0.4, 0.1, [x * 0.4265, 0.66, 0.66], [0, x > 0 ? -Math.PI / 2 : Math.PI / 2, 0])
      .tube(MAT.steel, [x * 0.15, 0.24, 0.1], [x * 0.17, 0.3, 0.95], 0.035, 14, 0.045)
      .pipe(MAT.steel, [[x * 0.26, 0.38, -0.22], [x * 0.2, 0.22, -0.2], [x * 0.15, 0.22, 0.12]], 0.02)
      // engine guard, rests, mirrors, indicators
      .pipe(MAT.black, [[x * 0.12, 0.62, -0.26], [x * 0.36, 0.56, -0.28], [x * 0.38, 0.34, -0.27], [x * 0.12, 0.26, -0.24]], 0.013)
      .tube(MAT.rubber, [x * 0.15, 0.31, 0.2], [x * 0.3, 0.31, 0.2], 0.019)
      .ball(white, [0.075, 0.05, 0.045], [x * 0.38, 1.13, -0.52]).tube(MAT.black, [x * 0.24, 1.04, -0.54], [x * 0.35, 1.12, -0.52], 0.012)
      .ball(MAT.lampAmber, [0.035, 0.022, 0.03], [x * 0.24, 0.9, -0.72]).ball(MAT.lampAmber, [0.03, 0.022, 0.022], [x * 0.14, 0.72, 0.9]);
  }
  const frame = s.build('frame');
  // the screen: bent round the front, leaning back
  const screen = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.29, 0.42, 20, 1, true, Math.PI - 0.85, 1.7), MAT.glass);
  screen.position.set(0, 1.27, -0.36);
  screen.rotation.x = 0.36;
  screen.renderOrder = 1;
  frame.add(screen);

  const at = (p: V3): V3 => [p[0] - head[0], p[1] - head[1], p[2] - head[2]];
  const f = new Sketch();
  for (const x of [-0.1, 0.1]) f.tube(MAT.steel, at([x, 0.9, -0.42]), at([x, 0.46, -0.62]), 0.02).tube(MAT.dullSteel, at([x, 0.54, -0.585]), at([x, r - 0.03, zf]), 0.029);
  f.ring(white, r + 0.035, 0.009, at([0, r, zf]), Math.PI * 0.75, 0.55, 26, 0.075)
    .pipe(MAT.black, [at([-0.36, 1.06, -0.16]), at([-0.22, 1.07, -0.26]), at([-0.07, 0.98, -0.38]), at([0.07, 0.98, -0.38]), at([0.22, 1.07, -0.26]), at([0.36, 1.06, -0.16])], 0.013);
  for (const x of [-1, 1]) {
    f.tube(MAT.rubber, at([x * 0.25, 1.07, -0.24]), at([x * 0.37, 1.057, -0.153]), 0.019).tube(MAT.steel, at([x * 0.23, 1.055, -0.3]), at([x * 0.36, 1.045, -0.215]), 0.006)
      .drum(MAT.steel, 0.14, 0.006, at([x * 0.075, r, zf]), 24);
  }
  const wheel = (wide: number): THREE.Object3D => {
    const w = new Sketch().ring(MAT.rubber, r - 0.05, 0.05, [0, 0, 0], Math.PI * 2, 0, 36, wide).ring(MAT.dullSteel, r - 0.105, 0.018, [0, 0, 0], Math.PI * 2, 0, 36, wide * 0.7).drum(MAT.dullSteel, 0.05, 0.14, [0, 0, 0], 14);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      w.box(MAT.dullSteel, [0.03, r - 0.12, 0.04], [0, Math.cos(a) * (r - 0.12) * 0.5, Math.sin(a) * (r - 0.12) * 0.5], [a, 0, 0]);
    }
    return w.build('wheel');
  };
  return twoWheelerView({
    id: 'motorbike', frame, front: f.build('front'), wheels: [wheel(0.055), wheel(0.078)], brakeLamp, stand: legStand(MAT.dullSteel, [-0.12, 0.26, 0.1], [-0.2, 0.02, 0.14], 0.012),
    seating: { hip: [0, 0.93, 0.32], crouch: 0.2, grip: [-0.31, 1.063, -0.197], bar: [-0.12, -0.013, 0.087], head, axis: [0, 0.92, 0.4], peg: [-0.22, 0.42, 0.24], toes: 0.05 },
  });
}

const seated = new THREE.Matrix4();
/** `blueLights` puts lamps on a group and returns what makes them flash. */
export function policeMotorbike(scene: THREE.Object3D, models: Models, blueLights: (width: number) => { group: THREE.Group; blink(on: boolean, time: number): void }) {
  const view = machine();
  const rider = models.person('polizist-jung', '#0d5c36');
  // the figure is posed in the coordinates of the world, so it does not hang on the machine
  scene.add(rider.root);
  const front = blueLights(0.56);
  front.group.position.set(0, 1.12, -0.6);
  const rear = blueLights(0.2);
  rear.group.position.set(0, 1.06, 0.76);
  const frame = view.body.getObjectByName('frame') ?? view.body;
  frame.add(front.group, rear.group);
  view.root.traverse((o) => void ((o as THREE.Mesh).isMesh && (o.castShadow = true)));
  view.root.rotation.order = 'YXZ';
  // what the machine's model asks of a vehicle that is ridden (src/vehicles/two-wheeler.ts)
  const now = { steer: 0, crank: 0, sprinting: false, ridden: true, wheelSpin: 0, wheelie: 0, rearLock: { amount: 0 }, speed: 0, forwardSpeed: (): number => now.speed };
  const car = now as unknown as Car;
  let lean = 0;
  /** Where he sits on the machine since he was last posed: from afar that is not in every picture, and he rides along between. */
  const seat = new THREE.Matrix4();
  const pose = (): void => {
    dress(rider, 'rider'); // before he bends over: his head is straight now
    view.rider!(rider.root, car);
    rider.root.updateMatrix();
    seat.copy(view.body.matrixWorld).invert().multiply(rider.root.matrix);
  };
  if (rider.figure) rider.figure.over = pose;
  return {
    root: view.root,
    /** Radians it leans to the left. */
    get lean(): number {
      return lean;
    },
    update(u: Unit, dt: number, time: number): void {
      now.speed = u.speed;
      now.steer += (Math.max(-0.4, Math.min(0.4, u.steer * 0.55)) - now.steer) * Math.min(1, dt * 8);
      lean += (leanOf(u.speed, u.steer) - lean) * Math.min(1, dt * 5);
      view.body.rotation.set(0, 0, lean);
      view.animate?.(car, dt, 1);
      view.setLamp('brake', Math.abs(u.speed) < 0.4 ? 1 : 0);
      front.blink(u.blue, time);
      rear.blink(u.blue, time + 0.24);
      rider.setMotion('drive');
      rider.update(dt);
      // also before he is posed: the library poses only whom it finds in the picture
      view.root.updateWorldMatrix(true, true);
      if (rider.figure) seated.multiplyMatrices(view.body.matrixWorld, seat).decompose(rider.root.position, rider.root.quaternion, rider.root.scale);
      else rider.root.position.copy(view.root.position).setY(view.root.position.y + 0.4);
    },
    dispose(): void {
      if (rider.figure) rider.figure.over = null;
      rider.root.removeFromParent();
      if (rider.figure) models.figures.remove(rider.figure);
    },
  };
}
