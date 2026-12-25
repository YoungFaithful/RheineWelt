// What jobs pay grows with the career: every sum a job works out goes through this factor (content/career.json, `jobs`),
// so plate, panel and purse say the same. 1 without the career.
let factor: () => number = () => 1;
/** Euros one won race brings; without the career half of what the biggest getaway paid before there was one. */
const ALONE = 1500;
let race: () => number = () => ALONE;

/** The street mode says who knows the factor, and what a won race brings. */
export function payBy(f: () => number, prize: () => number = () => ALONE): void {
  factor = f;
  race = prize;
}
export const payFactor = (): number => factor();
export const racePay = (): number => race();
