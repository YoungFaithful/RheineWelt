// Places where no grass and no flowers stand: under a tent, round a fire. Whoever puts something there says so here.
export interface Trodden {
  x: number;
  z: number;
  r: number;
}
const places = new Map<string, readonly Trodden[]>();
/** Which circles touch a square of so many metres: hundreds lie on a camp site, and every blade of grass asks. */
const SQUARE = 8;
const squares = new Map<string, Trodden[]>();
const told = new Set<(changed: readonly Trodden[]) => void>();

export function setTrodden(id: string, circles: readonly Trodden[]): void {
  const before = places.get(id) ?? [];
  if (!before.length && !circles.length) return;
  if (circles.length) places.set(id, circles);
  else places.delete(id);
  // only the squares of this place: the whole city has thousands
  const gone = new Set(before);
  for (const key of new Set(squaresOf(before, SQUARE))) {
    const rest = (squares.get(key) ?? []).filter((c) => !gone.has(c));
    if (rest.length) squares.set(key, rest);
    else squares.delete(key);
  }
  for (const c of circles) for (const key of squaresOf([c], SQUARE)) {
    const list = squares.get(key);
    if (list) list.push(c);
    else squares.set(key, [c]);
  }
  for (const f of told) f([...before, ...circles]);
}
export const isTrodden = (x: number, z: number): boolean => {
  for (const c of squares.get(`${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`) ?? []) if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) return true;
  return false;
};
export const onTrodden = (f: (changed: readonly Trodden[]) => void): void => void told.add(f);
/** Keys "cx,cz" of the squares of this size that a circle touches. */
export function squaresOf(circles: readonly Trodden[], size: number): string[] {
  const keys: string[] = [];
  for (const c of circles) {
    for (let i = Math.floor((c.x - c.r) / size); i <= Math.floor((c.x + c.r) / size); i++) for (let j = Math.floor((c.z - c.r) / size); j <= Math.floor((c.z + c.r) / size); j++) keys.push(`${i},${j}`);
  }
  return keys;
}
