// The horns made in code, measured: pitch, body and strength follow the class of the vehicle.
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hornOfModel } from '../../src/player/parked';
import { HORN_SOUNDS, HORN_TUNES, horn, isMadeHorn, type HornId } from '../../src/vehicles/horns';
import { KINDS, STREET_KINDS, kindOf } from '../../src/vehicles/kinds';

const ids = Object.keys(HORN_TUNES) as HornId[];

/** Strength of one frequency in the steady middle. */
function at(data: Float32Array, rate: number, hz: number): number {
  const [from, to] = [Math.round(data.length * 0.35), Math.round(data.length * 0.75)];
  let [re, im] = [0, 0];
  for (let i = from; i < to; i++) {
    const a = (2 * Math.PI * hz * i) / rate;
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - from)) / (to - from));
    re += data[i]! * w * Math.cos(a);
    im += data[i]! * w * Math.sin(a);
  }
  return (4 * Math.hypot(re, im)) / (to - from);
}
const measured = Object.fromEntries(ids.map((id) => {
  const { rate, data } = horn(id);
  let [peak, sum, low] = [0, 0, 0];
  const [from, to] = [Math.round(data.length * 0.35), Math.round(data.length * 0.75)];
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  for (let i = from; i < to; i++) sum += data[i]! ** 2;
  for (let hz = 60; hz < 500; hz += 4) low += at(data, rate, hz) ** 2;
  return [id, { rate, data, peak, level: Math.sqrt(sum / (to - from)), low: Math.sqrt(low), seconds: data.length / rate }];
})) as Record<HornId, { rate: number; data: Float32Array; peak: number; level: number; low: number; seconds: number }>;

/** HORNS_OUT=<folder>: the horns as files, to listen to. */
if (process.env.HORNS_OUT) {
  mkdirSync(process.env.HORNS_OUT, { recursive: true });
  for (const id of ids) {
    const { rate, data } = measured[id];
    const b = Buffer.alloc(44 + data.length * 2);
    b.write('RIFF', 0); b.writeUInt32LE(36 + data.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(data.length * 2, 40);
    data.forEach((v, i) => b.writeInt16LE(Math.round(v * 32000), 44 + i * 2));
    writeFileSync(`${process.env.HORNS_OUT}/${id}.wav`, b);
  }
}

describe('horns', () => {
  it('sound at their notes, never clip, and end in silence', () => {
    for (const id of ids) {
      const m = measured[id];
      expect(m.peak, id).toBeLessThan(0.95);
      expect(m.data.every(Number.isFinite), id).toBe(true);
      expect(Math.abs(m.data.at(-1)!), id).toBeLessThan(0.01);
      for (const note of HORN_TUNES[id].notes) expect(at(m.data, m.rate, note), `${id} ${note}`).toBeGreaterThan(3 * at(m.data, m.rate, note * 1.06));
    }
  });

  it('small is high and thin, big is low and strong, a lorry lower still', () => {
    const m = measured;
    const lowest = (id: HornId): number => Math.min(...HORN_TUNES[id].notes);
    const order: HornId[] = ['horn_air', 'horn_coach', 'horn_deep', 'horn_full', 'horn_van', 'horn_twin', 'horn_sharp', 'horn_thin'];
    for (let i = 1; i < order.length; i++) expect(lowest(order[i - 1]!), order[i]).toBeLessThan(lowest(order[i]!));
    expect(m.horn_deep.level).toBeGreaterThan(1.7 * m.horn_thin.level);
    expect(m.horn_deep.low, 'body below 500 Hz').toBeGreaterThan(4 * m.horn_thin.low);
    expect(m.horn_deep.low).toBeGreaterThan(1.3 * m.horn_twin.low);
    expect(m.horn_air.seconds).toBeGreaterThan(1);
    console.log(ids.map((id) => `${id}: ${HORN_TUNES[id].notes.join('+')} Hz, level ${m[id].level.toFixed(2)}, below 500 Hz ${m[id].low.toFixed(3)}, peak ${m[id].peak.toFixed(2)}`).join('\n'));
  });

  it('every vehicle with a horn has one that exists; the classes differ', () => {
    for (const k of [...KINDS.values(), ...STREET_KINDS.values()]) {
      const id = k.sounds.horn;
      if (id && id !== 'horn_moped' && id !== 'bicycle_bell_1') expect(isMadeHorn(id), k.id).toBe(true);
      if (k.group === 'car') expect(id, k.id).toBeDefined();
    }
    expect(['mini_retro', 'hatch', 'suv_turbo', 'sport', 'lorry', 'bus', 'motorbike', 'van'].map((id) => kindOf(id).sounds.horn)).toEqual(['horn_thin', 'horn_twin', 'horn_deep', 'horn_sharp', 'horn_air', 'horn_coach', 'horn_single', 'horn_van']);
    expect(HORN_SOUNDS.map((s) => s.id)).toEqual(ids);
    expect([hornOfModel('car_small_a'), hornOfModel('bus_18m'), hornOfModel('van_delivery'), hornOfModel('who knows')]).toEqual(['horn_thin', 'horn_coach', 'horn_van', 'horn_twin']);
  });
});
