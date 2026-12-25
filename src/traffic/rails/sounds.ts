// What one hears of the trains: wheels on the rails, the tram's bell, the S-Bahn's horn, doors.
// Only sounds of the recorded pack. It has no horn of a train: the bus horn, lower, stands in.
import type { LoopVoice, SoundBank } from '../../audio/world/bank';
import { boxDistance } from '../sim';
import type { Train } from './train';

const NEEDED = ['tram_wheels', 'tram_motor', 'tram_bell', 'horn_bus', 'tram_door', 'train_door', 'train_door_beeps'];
/** Seconds between two warnings while somebody stays on the track. */
const AGAIN = 2.5;
/** Metres at which the wheels can no longer be heard. */
const FAR = { tram: 90, sbahn: 170 } as const;

export class RailSounds {
  private wheels: LoopVoice | null = null;
  private motor: LoopVoice | null = null;
  private asked = false;
  private known = new Map<number, { warn: number; stood: number }>();

  constructor(private bank: () => SoundBank | null) {}

  update(trains: readonly Train[], me: { x: number; z: number }, dt: number): void {
    const bank = this.bank();
    if (!bank) return;
    if (!this.asked) {
      this.asked = true;
      void bank.preload(NEEDED);
    }
    let [loudest, rate, motor] = [0, 1, 0];
    for (const id of this.known.keys()) if (!trains.some((t) => t.id === id)) this.known.delete(id);
    for (const t of trains) {
      const boxes = t.boxes().filter((b) => b.solid);
      if (!boxes.length) continue;
      const tram = t.line.kind === 'tram';
      const away = Math.min(...boxes.map((b) => boxDistance(b, me.x, me.z)));
      const near = Math.max(0, 1 - away / FAR[t.line.kind]) ** 2;
      const wheels = near * Math.min(1, t.v / (tram ? 10 : 22)) * 0.5;
      if (wheels > loudest) [loudest, rate] = [wheels, tram ? 0.8 + t.v / 60 : 0.65 + t.v / 90];
      if (tram && t.a > 0.2) motor = Math.max(motor, near * 0.3);
      let k = this.known.get(t.id);
      if (!k) this.known.set(t.id, (k = { warn: 0, stood: t.staying }));
      k.warn -= dt;
      if (t.warns && k.warn <= 0) {
        k.warn = AGAIN;
        bank.shot(tram ? 'tram_bell' : 'horn_bus', 0.25 + 0.75 * near, tram ? 1 : 0.72);
      }
      if (away < 45) {
        if (k.stood <= 0 && t.staying > 0) bank.shot(tram ? 'tram_door' : 'train_door', near);
        const leaves = tram ? 1 : 3;
        if (k.stood > leaves && t.staying <= leaves) bank.shot(tram ? 'tram_bell' : 'train_door_beeps', near * (tram ? 0.5 : 1));
      }
      k.stood = t.staying;
    }
    if (loudest > 0) this.wheels ??= bank.loop('tram_wheels');
    if (motor > 0) this.motor ??= bank.loop('tram_motor');
    this.wheels?.set(loudest, rate, 0.2);
    this.motor?.set(motor, 1, 0.4);
  }

  /** The game is paused. */
  hush(): void {
    this.wheels?.set(0);
    this.motor?.set(0);
  }
}
