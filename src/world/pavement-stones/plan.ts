// Stones with a picture set into a pavement (content/pavement-stones of the region): where their corners lie and which part of
// the picture each one wears. Pure.
export interface StoneRow {
  /** All stones in one picture, and how many columns and rows it has. */
  picture: string;
  grid: number[];
  /** Edge of a stone in metres. */
  size: number;
  /** Compass bearing the heads of the pictures point to. */
  top: number;
  stones: { id: string; cell: number; x: number; z: number }[];
}

/** So much of a field is left out at its edge, or the next one shines in from afar. */
const INSET = 0.012;

/** Four corners of each stone: x, z, and the place in the picture (v from its top). Order: head left, head right, foot right, foot left. */
export function corners(row: StoneRow): { x: number; z: number; u: number; v: number }[] {
  const a = (row.top * Math.PI) / 180;
  const [hx, hz] = [Math.sin(a), -Math.cos(a)]; // to the head
  const [rx, rz] = [-hz, hx]; // to the right of it
  const [columns, rows] = row.grid as [number, number];
  return row.stones.flatMap(({ cell, x, z }) =>
    ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([right, up]) => ({
      x: x + ((rx * right + hx * up) * row.size) / 2,
      z: z + ((rz * right + hz * up) * row.size) / 2,
      u: ((cell % columns) + 0.5 + right * (0.5 - INSET)) / columns,
      v: (Math.floor(cell / columns) + 0.5 - up * (0.5 - INSET)) / rows,
    })),
  );
}
