// The whistle of a turbo: two thin tones that climb with the revs and swell with the pedal; no recording.
import type { Mixer } from '../mixer';

export class Whistle {
  private out: GainNode;
  private tones: OscillatorNode[];

  constructor(private mixer: Pick<Mixer, 'ctx' | 'effects'>) {
    const { ctx, effects } = mixer;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(effects);
    this.tones = [0, 1].map(() => {
      const t = ctx.createOscillator();
      t.connect(this.out);
      t.start();
      return t;
    });
  }

  /** `revs` 0..1 from idle to the top, `throttle` 0..1. The wheel of the turbo is heavy: it follows both a moment later. */
  set(level: number, revs: number, throttle: number): void {
    const now = this.mixer.ctx.currentTime;
    const pitch = 2400 + 4200 * Math.max(0, revs) * (0.6 + 0.4 * throttle);
    this.tones.forEach((t, i) => t.frequency.setTargetAtTime(pitch * (i ? 1.007 : 1), now, 0.22));
    this.out.gain.setTargetAtTime(level * 0.5 * Math.max(0, revs) * (0.15 + 0.85 * throttle), now, 0.15);
  }

  stop(): void {
    const { ctx } = this.mixer;
    this.out.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
    for (const t of this.tones) t.stop(ctx.currentTime + 0.3);
    setTimeout(() => this.out.disconnect(), 400);
  }
}
