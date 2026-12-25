// The mixing desk: one AudioContext with a bus each for music, effects and voice.
// Later sounds (engine, steps, speech) connect to `effects` or `voice`.
// Effects and voices leave through one gate that closes while the game stands still (pause menu,
// map, title, hidden tab): `hush` below. Music is the radio's and keeps its own rules.

export interface Mixer {
  ctx: AudioContext;
  music: GainNode;
  effects: GainNode;
  voice: GainNode;
}

/** Call from a user gesture (the "Play" click), otherwise the browser keeps the context silent. */
export function createMixer(): Mixer {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  const master = ctx.createDynamicsCompressor(); // only catches peaks when the buses add up
  master.threshold.value = -3;
  master.ratio.value = 12;
  master.knee.value = 3;
  master.connect(ctx.destination);
  const bus = (to: AudioNode): GainNode => {
    const g = ctx.createGain();
    g.connect(to);
    return g;
  };
  const gate = effectsOut(ctx, master);
  return { ctx, music: bus(master), effects: bus(gate), voice: bus(gate) };
}

/** Seconds until the effects are silent, and until they are back. */
export const HUSH_FADE = { out: 0.15, in: 0.3 };

const gates = new Set<GainNode>();
const reasons = new Set<string>();
const stops = new Set<() => void>();

/**
 * Where the game's effects leave a context: silent while anything hushes the game. A sound with a
 * context of its own connects here and not to the destination, then the pause covers it too.
 */
export function effectsOut(ctx: BaseAudioContext, to: AudioNode = ctx.destination): GainNode {
  const g = ctx.createGain();
  g.gain.value = reasons.size ? 0 : 1;
  g.connect(to);
  gates.add(g);
  return g;
}

/**
 * Silences all effects and voices within a moment, or lets them back in. Each cause has a name
 * ('pause', 'hidden', 'title'); only when none is left does anything sound again. The levels of
 * the buses are not touched, so the settings hold.
 */
export function hush(why: string, on: boolean): void {
  const was = reasons.size > 0;
  if (on) reasons.add(why);
  else reasons.delete(why);
  const now = reasons.size > 0;
  if (now === was) return;
  for (const g of gates) {
    const t = g.context.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(now ? 0 : 1, t + (now ? HUSH_FADE.out : HUSH_FADE.in));
  }
  if (now) for (const stop of stops) stop();
}

/** Called when the effects fall silent: ends single sounds that would otherwise still ring afterwards. */
export function whenHushed(stop: () => void): void {
  stops.add(stop);
}

export const hushed = (): boolean => reasons.size > 0;
