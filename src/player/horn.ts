// A simple two-tone horn, made here (no sound file).
import { effectsOut } from '../audio/mixer';

let ctx: AudioContext | null = null;
let out: AudioNode | null = null;

/** The recorded horn takes over when the world's sounds are on. */
let recorded: (() => void) | null = null;
export function useHorn(play: (() => void) | null): void {
  recorded = play;
}

export function beep(): void {
  if (recorded) return recorded();
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    const t = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.09, t + 0.02);
    gain.gain.setValueAtTime(0.09, t + 0.32);
    gain.gain.linearRampToValueAtTime(0, t + 0.38);
    gain.connect((out ??= effectsOut(ctx)));
    for (const hz of [392, 494]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = hz;
      o.connect(gain);
      o.start(t);
      o.stop(t + 0.4);
    }
  } catch {
    /* no sound before the first click in the page */
  }
}
