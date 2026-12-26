// Which roads the river covers, and where barriers stand before them (content/water/roads.json, made by the region's
// tools/water/river.py from the terrain). Pure.

export interface RoadsFile {
  /** Metres of a cell. */
  cell: number;
  /** By z the x of the cells, each with the rise in cm from which the road there is under water. */
  cells: Record<string, number[]>;
  /** [x, z, compass degrees towards the water, width of the road, rise in cm] */
  barriers: number[][];
}

export interface Barrier {
  x: number;
  z: number;
  /** Turn about the upright axis; its front looks away from the water, at those who come. */
  turn: number;
  width: number;
  /** Rise in metres from which the road behind it is under water. */
  rise: number;
}

/** The town closes a road before the water is there: metres. */
export const AHEAD = 0.4;

export class FloodRoads {
  readonly barriers: Barrier[];
  private cells = new Map<number, Map<number, number>>();

  constructor(private file: RoadsFile) {
    for (const [z, list] of Object.entries(file.cells)) {
      const row = new Map<number, number>();
      for (let i = 0; i < list.length; i += 2) row.set(list[i]!, list[i + 1]! / 100);
      this.cells.set(Number(z), row);
    }
    this.barriers = file.barriers.map(([x, z, deg, width, cm]) => ({ x: x!, z: z!, turn: (-deg! * Math.PI) / 180, width: width!, rise: cm! / 100 }));
  }

  /** Is the road here closed when the river stands `rise` metres above normal? */
  shut(x: number, z: number, rise: number): boolean {
    const from = this.cells.get(Math.floor(z / this.file.cell))?.get(Math.floor(x / this.file.cell));
    return from !== undefined && from <= rise + AHEAD;
  }
}
