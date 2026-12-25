// The sounds of the Klingelstreich, made in code: a two-tone gong, an old clapper bell, the buzzer of a block, a dead
// button, a door. Nothing is a recording. The dog comes from the pack (`dog_near`).

export interface Out {
  ctx: BaseAudioContext;
  effects: AudioNode;
}
export type Bell = 'gong' | 'schelle' | 'summer';

function tone(o: Out, type: OscillatorType, hz: number, at: number, length: number, gain: number, fall: boolean, low = 9000): void {
  const { ctx } = o;
  const [osc, g, f] = [ctx.createOscillator(), ctx.createGain(), ctx.createBiquadFilter()];
  const t = ctx.currentTime + 0.01 + at;
  osc.type = type;
  osc.frequency.value = hz;
  f.type = 'lowpass';
  f.frequency.value = low;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.006);
  if (fall) g.gain.exponentialRampToValueAtTime(0.0005, t + length);
  else {
    g.gain.setValueAtTime(gain, t + length - 0.015);
    g.gain.linearRampToValueAtTime(0, t + length);
  }
  osc.connect(f).connect(g).connect(o.effects);
  osc.start(t);
  osc.stop(t + length + 0.02);
  osc.onended = () => g.disconnect();
}

/** A bar that is struck: its own tone and the two that ring with it. */
const bar = (o: Out, hz: number, at: number, length: number, gain: number): void => {
  for (const [k, share] of [[1, 1], [2.76, 0.28], [5.4, 0.1]] as const) tone(o, 'sine', hz * k, at, length / Math.sqrt(k), gain * share, true);
};

/** Behind a door one hears less of the high notes and less of everything. */
export function ring(o: Out, bell: Bell, gain = 1): void {
  if (bell === 'gong') {
    bar(o, 659, 0, 1.5, 0.16 * gain);
    bar(o, 523, 0.42, 1.9, 0.16 * gain);
  } else if (bell === 'schelle') {
    for (let i = 0; i < 20; i++) bar(o, 1870 + (i % 2) * 14, i * 0.043, 0.22, 0.045 * gain);
  } else {
    tone(o, 'sawtooth', 100, 0, 0.75, 0.07 * gain, false, 1400);
    tone(o, 'square', 201, 0, 0.75, 0.03 * gain, false, 1900);
  }
}

/** Every button of the panel, one after the other, in every flat. */
export function ringAll(o: Out): void {
  for (let i = 0; i < 7; i++) {
    const at = i * 0.11;
    tone(o, 'sawtooth', 92 + (i * 37) % 31, at, 0.6, 0.035, false, 900 + 180 * i);
    if (i % 3 === 1) bar(o, 520 + 60 * i, at, 1.1, 0.05);
  }
}

function thump(o: Out, at: number, hz: number, length: number, gain: number): void {
  const { ctx } = o;
  const n = Math.round(ctx.sampleRate * length);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
  const [src, f, g] = [ctx.createBufferSource(), ctx.createBiquadFilter(), ctx.createGain()];
  src.buffer = buf;
  f.type = 'lowpass';
  f.frequency.value = hz;
  g.gain.value = gain;
  src.connect(f).connect(g).connect(o.effects);
  src.start(ctx.currentTime + 0.01 + at);
  src.onended = () => g.disconnect();
}

/** A button nobody hears any more. */
export const click = (o: Out): void => thump(o, 0, 2600, 0.03, 0.2);

/** The latch, then the leaf; shut: the leaf falls to. */
export function door(o: Out, opens: boolean, gain: number): void {
  if (opens) {
    thump(o, 0, 3200, 0.04, 0.35 * gain);
    thump(o, 0.09, 700, 0.16, 0.3 * gain);
  } else {
    thump(o, 0, 260, 0.22, 1.1 * gain);
    thump(o, 0.02, 2200, 0.05, 0.3 * gain);
  }
}
