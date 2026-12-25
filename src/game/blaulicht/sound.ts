// Two-tone horn and rotor, made in code. Loudness follows the distance; nothing plays before the
// first key press, and nothing at all when the browser has no sound.
import { effectsOut } from '../../audio/mixer';
import { apart, headingTo, type Pose } from '../../core/coords';
import type { Unit } from './crew';

export class PoliceSound {
  private audio: AudioContext | null = null;
  /** Silent while the game is paused, like every other effect. */
  private out: AudioNode | null = null;
  private horn: { osc: OscillatorNode; gain: GainNode; pan: StereoPannerNode } | null = null;
  private rotor: { gain: GainNode; beat: OscillatorNode } | null = null;
  private time = 0;
  private dead = false;

  update(dt: number, units: readonly Unit[], ear: Pose): void {
    this.time += dt;
    const near = (kinds: Unit['kind'][]): { d: number; pan: number } | null => {
      let best: { d: number; pan: number } | null = null;
      for (const u of units) {
        if (!kinds.includes(u.kind) || !u.blue) continue;
        const d = apart(u, ear);
        if (!best || d < best.d) best = { d, pan: -Math.sin(headingTo(ear, u) - ear.heading) * Math.min(1, d / 15) };
      }
      return best;
    };
    const car = near(['car', 'bike']);
    const sky = near(['sky']);
    if (this.dead || (!this.audio && !car && !sky)) return;
    try {
      const a = (this.audio ??= new AudioContext());
      if (a.state === 'suspended') void a.resume();
      const out = (this.out ??= effectsOut(a));
      const now = a.currentTime;
      if (!this.horn) {
        const osc = a.createOscillator();
        osc.type = 'sawtooth';
        const soft = a.createBiquadFilter();
        soft.type = 'lowpass';
        soft.frequency.value = 1500;
        const gain = a.createGain();
        gain.gain.value = 0;
        const pan = a.createStereoPanner();
        osc.connect(soft).connect(gain).connect(pan).connect(out);
        osc.start();
        this.horn = { osc, gain, pan };
      }
      this.horn.osc.frequency.setValueAtTime(this.time % 1.6 < 0.8 ? 440 : 585, now);
      this.horn.gain.gain.setTargetAtTime(car ? 0.05 * Math.min(1, (22 / Math.max(22, car.d)) ** 1.3) : 0, now, 0.08);
      this.horn.pan.pan.setTargetAtTime(car?.pan ?? 0, now, 0.1);
      if (sky && !this.rotor) {
        const noise = a.createBufferSource();
        const b = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
        const s = b.getChannelData(0);
        for (let i = 0; i < s.length; i++) s[i] = Math.random() * 2 - 1;
        noise.buffer = b;
        noise.loop = true;
        const low = a.createBiquadFilter();
        low.type = 'lowpass';
        low.frequency.value = 260;
        const chop = a.createGain();
        chop.gain.value = 0.5;
        const beat = a.createOscillator();
        beat.frequency.value = 11;
        beat.connect(chop.gain);
        const gain = a.createGain();
        gain.gain.value = 0;
        noise.connect(low).connect(chop).connect(gain).connect(out);
        noise.start();
        beat.start();
        this.rotor = { gain, beat };
      }
      this.rotor?.gain.gain.setTargetAtTime(sky ? 0.35 * Math.min(1, 60 / Math.max(60, sky.d)) : 0, now, 0.4);
    } catch {
      this.dead = true;
    }
  }

  silence(): void {
    this.update(0, [], { x: 0, z: 0, heading: 0 });
  }
}
