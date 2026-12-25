// The driver's head: where it looks and how it is thrown about. Numbers only, no drawing (tests/unit/inside.test.ts).
// Angles as everywhere: yaw positive = left, here against the vehicle's nose; pitch positive = up.
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export const HEAD = {
  /** Radians the stick and the keys turn the head, at full deflection. */
  stick: { yaw: 1.75, up: 0.45, down: 0.75 },
  keys: 1.3,
  /** The furthest the head goes. */
  most: { yaw: 2.5, up: 0.7, down: 0.95 },
  /** Down, in an aircraft: almost straight. */
  deep: 1.4,
  /** Over the right shoulder. */
  back: -2.85,
  /** Seconds the head stays where the mouse put it, once the vehicle moves faster than `moving` (m/s). */
  stays: 1.4,
  moving: 3,
  /** Glance into a bend: radians at full lock, and share of the slide angle; together at most. */
  bend: 0.17,
  slide: 0.4,
  glance: 0.26,
  /** Metres per m/s² the head gives way, and at most: along, across, up. */
  give: { along: 0.0055, across: 0.0045, up: 0.0022 },
  way: { along: 0.05, across: 0.045, up: 0.025 },
  /** Radians per m/s² it nods and tilts. */
  nod: 0.0018,
  tilt: 0.0026,
  /** m/s² beyond this is a crash, not driving. */
  hardest: 14,
  /** Per second. */
  ease: { feel: 9, head: 7, look: 9, back: 13, glance: 3 },
} as const;

/** Degrees of the picture from the seat, and how much wider it gets towards 40 m/s. */
export const SEAT_FOV = { rest: 56, wide: 9, at: 40, nitro: 3 };
export const seatFov = (speed: number, nitro: number): number => SEAT_FOV.rest + SEAT_FOV.wide * Math.min(1.2, Math.abs(speed) / SEAT_FOV.at) + SEAT_FOV.nitro * nitro;

export interface LookInput {
  /** Radians the mouse asks for in this picture: left, up. */
  mouse: { left: number; up: number };
  /** The stick −1..1: right, down; null = the mouse has the camera. */
  stick: { x: number; y: number } | null;
  /** Keys: −1 right, 1 left. */
  keys: number;
  behind: boolean;
}

export interface Motion {
  /** m/s forwards. */
  speed: number;
  /** −1..1, positive = left. */
  steer: number;
  /** Radians between the nose and the way it really goes, positive = left. */
  slip: number;
}

export class Head {
  /** Where he looks in the end, against the nose. */
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** Metres off the place of the eye: to the right, up, back. */
  x = 0;
  y = 0;
  z = 0;
  /** What he turned to by himself; `yaw` adds the glance into the bend. */
  look = { yaw: 0, pitch: 0 };
  /** He may look almost straight down: from an aircraft. */
  deep = false;
  private held = 0;
  private wasHeld = false;
  private glance = 0;
  private a = { along: 0, across: 0, up: 0 };
  private nod = 0;

  /** `still`: the computer asks for calm pictures; the head only turns, it is not thrown about. */
  constructor(private still = false) {}

  /** Every physics step: what the driver feels, m/s², forwards, to the right, up. */
  feel(along: number, across: number, up: number, dt: number): void {
    const k = 1 - Math.exp(-HEAD.ease.feel * dt);
    const cut = (v: number): number => clamp(v, -HEAD.hardest, HEAD.hardest);
    this.a.along += (cut(along) - this.a.along) * k;
    this.a.across += (cut(across) - this.a.across) * k;
    this.a.up += (cut(up) - this.a.up) * k;
  }

  /** Every picture. */
  update(dt: number, i: LookInput, m: Motion, atOnce = false): void {
    const k = (rate: number): number => (atOnce ? 1 : 1 - Math.exp(-rate * dt));
    const { look } = this;
    const stick = i.stick && Math.hypot(i.stick.x, i.stick.y) > 0.02 ? i.stick : null;
    this.held += dt;
    if (i.behind) {
      this.toward(HEAD.back, -0.02, k(HEAD.ease.back));
      this.wasHeld = true;
    } else if (i.keys || stick) {
      const yaw = i.keys ? i.keys * HEAD.keys : -stick!.x * HEAD.stick.yaw;
      const pitch = stick ? -stick.y * (stick.y < 0 ? HEAD.stick.up : this.deep ? HEAD.deep : HEAD.stick.down) : 0;
      this.toward(yaw, pitch, k(HEAD.ease.look));
      this.wasHeld = true;
    } else if (i.mouse.left || i.mouse.up) {
      look.yaw += i.mouse.left;
      look.pitch += i.mouse.up;
      this.held = 0;
      this.wasHeld = false;
    } else if (this.wasHeld || (this.held > HEAD.stays && Math.abs(m.speed) > HEAD.moving)) {
      this.toward(0, 0, k(this.wasHeld ? HEAD.ease.look : HEAD.ease.glance));
      if (Math.abs(look.yaw) + Math.abs(look.pitch) < 0.01) this.wasHeld = false;
    }
    const most = i.behind || this.wasHeld ? Math.PI : HEAD.most.yaw;
    look.yaw = clamp(look.yaw, -most, most);
    look.pitch = clamp(look.pitch, -(this.deep ? HEAD.deep : HEAD.most.down), HEAD.most.up);

    // into the bend, as far as he looks ahead at all
    const ahead = clamp(1 - Math.abs(look.yaw) / 0.5, 0, 1);
    const wish = clamp(HEAD.bend * m.steer * clamp(m.speed / 6, 0, 1) + (m.speed > 5 ? HEAD.slide * m.slip : 0), -HEAD.glance, HEAD.glance) * ahead;
    this.glance += (wish - this.glance) * k(HEAD.ease.glance);
    this.yaw = look.yaw + this.glance;

    const { give, way } = HEAD;
    const to = this.still ? { along: 0, across: 0, up: 0 } : this.a;
    const h = k(HEAD.ease.head);
    this.x += (clamp(-to.across * give.across, -way.across, way.across) - this.x) * h;
    this.y += (clamp(-to.up * give.up, -way.up, way.up) - this.y) * h;
    this.z += (clamp(to.along * give.along, -way.along, way.along) - this.z) * h;
    this.nod += (to.along * HEAD.nod - this.nod) * h;
    this.roll += (-to.across * HEAD.tilt * ahead - this.roll) * h;
    this.pitch = look.pitch + this.nod * ahead;
  }

  private toward(yaw: number, pitch: number, k: number): void {
    this.look.yaw += (yaw - this.look.yaw) * k;
    this.look.pitch += (pitch - this.look.pitch) * k;
  }

  reset(): void {
    this.look = { yaw: 0, pitch: 0 };
    this.a = { along: 0, across: 0, up: 0 };
    this.yaw = this.pitch = this.roll = this.x = this.y = this.z = this.glance = this.nod = 0;
    this.held = 0;
    this.wasHeld = false;
  }
}
