/** A closed box 2 × 1.6 × 1.6 m as triangles, on request with a window in front above 0.8 m. */
export const FROM_ROOF = 0.2;
type P = [number, number, number];
export function room(window: boolean): number[][] {
  const quad = (a: P, b: P, c: P, d: P): number[][] => [[...a, ...b, ...c], [...a, ...c, ...d]];
  const [x, y0, y1, z] = [1, 0.1, 1.7, 0.8];
  return [
    ...quad([-x, y0, -z], [x, y0, -z], [x, y0, z], [-x, y0, z]),
    ...quad([-x, y1, -z], [x, y1, -z], [x, y1, z], [-x, y1, z]),
    ...quad([-x, y0, z], [x, y0, z], [x, y1, z], [-x, y1, z]),
    ...quad([-x, y0, -z], [-x, y0, z], [-x, y1, z], [-x, y1, -z]),
    ...quad([x, y0, -z], [x, y0, z], [x, y1, z], [x, y1, -z]),
    ...quad([-x, y0, -z], [x, y0, -z], [x, window ? 0.8 : y1, -z], [-x, window ? 0.8 : y1, -z]),
  ];
}
