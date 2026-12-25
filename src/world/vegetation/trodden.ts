// Places where no grass and no flowers stand: under a tent, round a fire. Whoever puts something there says so here.
export interface Trodden {
  x: number;
  z: number;
  r: number;
}
const places = new Map<string, readonly Trodden[]>();
let list: Trodden[] = [];
const told = new Set<(changed: readonly Trodden[]) => void>();

export function setTrodden(id: string, circles: readonly Trodden[]): void {
  const before = places.get(id) ?? [];
  if (!before.length && !circles.length) return;
  if (circles.length) places.set(id, circles);
  else places.delete(id);
  list = [...places.values()].flat();
  for (const f of told) f([...before, ...circles]);
}
export const isTrodden = (x: number, z: number): boolean => {
  for (const c of list) if ((x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r) return true;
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
