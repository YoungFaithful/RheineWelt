// What the ground of gardens is made of, in cells of half a metre: lawn, bed, paving. Written by design.ts in the worker,
// laid over the ground round the camera by ground.ts. Pure.

/** Metres of a cell, and cells along one side of a block. */
export const PAINT_CELL = 0.5;
export const BLOCK = 32;
const BYTES = 3;

export const enum Paving {
  /** Grey concrete slabs, half a metre. */
  slabs = 0,
  /** Red-brown bricks. */
  brick = 1,
  gravel = 2,
  /** Washed pebble concrete. */
  pebble = 3,
}

/**
 * Per cell three bytes: lawn and bed (0..15 each), paving (0..15) with its kind (2 bits) and the lawn's tone (2 bits; 3 on
 * a bed = vegetable rows), and the way the house stands (256 = a quarter turn).
 */
export interface Paint {
  /** Block x, block z, … */
  blocks: Int32Array;
  data: Uint8Array;
}

export class Painter {
  private blocks = new Map<number, { i: number; j: number; data: Uint8Array }>();
  private last: { i: number; j: number; data: Uint8Array } | null = null;

  /** Cell (gx, gz); the shares are 0..1. */
  put(gx: number, gz: number, lawn: number, bed: number, pave: number, kind: number, tone: number, turn: number): void {
    const [i, j] = [Math.floor(gx / BLOCK), Math.floor(gz / BLOCK)];
    let b = this.last;
    if (!b || b.i !== i || b.j !== j) {
      const key = i * 100003 + j;
      b = this.blocks.get(key) ?? null;
      if (!b) this.blocks.set(key, (b = { i, j, data: new Uint8Array(BLOCK * BLOCK * BYTES) }));
      this.last = b;
    }
    const k = ((gz - j * BLOCK) * BLOCK + (gx - i * BLOCK)) * BYTES;
    const q = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * 15);
    b.data[k] = q(lawn) | (q(bed) << 4);
    b.data[k + 1] = q(pave) | (kind << 4) | (tone << 6);
    b.data[k + 2] = turn;
  }
  done(): Paint {
    const list = [...this.blocks.values()].sort((a, b) => a.i - b.i || a.j - b.j);
    const out: Paint = { blocks: new Int32Array(list.length * 2), data: new Uint8Array(list.length * BLOCK * BLOCK * BYTES) };
    list.forEach((b, n) => {
      out.blocks.set([b.i, b.j], n * 2);
      out.data.set(b.data, n * BLOCK * BLOCK * BYTES);
    });
    return out;
  }
}
export const PAINT_BYTES = BYTES;
