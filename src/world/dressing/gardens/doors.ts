// The doors and garages the houses of a tile are drawn with, from its `instances.bin` (docs/contracts/world.md, houses/). Pure.
import type { Door } from './plots';

/** The model's front (−z) looks into the house, so +z is the way out. Bytes of one part: x, height, z (float32), turn (int16, 1/10000 rad), part, seed, size (3 × uint16, mm), 10 more. */
const RECORD = 32;

export function doorsOf(file: ArrayBuffer, parts: readonly { id: number; name: string }[]): Door[] {
  const kind = new Uint8Array(256);
  for (const p of parts) if (/^(door[1-5]|shop)$/.test(p.name)) kind[p.id] = 1;
    else if (/^garage/.test(p.name)) kind[p.id] = 2;
  const v = new DataView(file);
  const out: Door[] = [];
  for (let o = 0; o + RECORD <= file.byteLength; o += RECORD) {
    const k = kind[v.getUint8(o + 14)]!;
    if (!k) continue;
    const yaw = v.getInt16(o + 12, true) / 1e4;
    out.push({ x: v.getFloat32(o, true), z: v.getFloat32(o + 8, true), nx: Math.sin(yaw), nz: Math.cos(yaw), garage: k === 2, wide: v.getUint16(o + 16, true) / 1000 });
  }
  return out;
}

/** Middle of the ground each wheelie bin of the houses stands on: they are part of the walls, with their backs to them. */
export function binsOf(file: ArrayBuffer, parts: readonly { id: number; name: string }[]): { x: number; z: number }[] {
  const bin = parts.find((p) => p.name === 'bin')?.id;
  const v = new DataView(file);
  const out: { x: number; z: number }[] = [];
  for (let o = 0; o + RECORD <= file.byteLength; o += RECORD) {
    if (v.getUint8(o + 14) !== bin) continue;
    const yaw = v.getInt16(o + 12, true) / 1e4;
    out.push({ x: v.getFloat32(o, true) + 0.4 * Math.sin(yaw), z: v.getFloat32(o + 8, true) + 0.4 * Math.cos(yaw) });
  }
  return out;
}
