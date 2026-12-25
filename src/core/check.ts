// Checks of single content files: every message names the file and the field, in words a
// person who writes content can act on. Used by content.ts.

type Rec = Record<string, unknown>;
export const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Something read from a save or a file as an object to look into; anything else counts as an empty one. */
export const recordOf = (v: unknown): Rec => (isRec(v) ? v : {});
export const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export class FileCheck {
  private known = new Set<string>();

  constructor(
    /** e.g. "content/items/kaffee.json" */
    readonly file: string,
    private data: unknown,
    private problems: string[],
    /** Path of a nested object, e.g. "steps[2]." */
    private prefix = '',
  ) {}

  fail(field: string, message: string): void {
    this.problems.push(`${this.file}, field "${this.prefix}${field}": ${message}`);
  }

  private get(field: string): unknown {
    this.known.add(field);
    return isRec(this.data) ? this.data[field] : undefined;
  }

  /** The value when it is there and `ok`. Reports a missing required one, and with `must` one that is wrong. */
  private value<T>(field: string, required: boolean, ok: (v: unknown) => v is T, must: (is: string) => string): T | undefined {
    const v = this.get(field);
    if (v === undefined || v === null) {
      if (required) this.fail(field, 'is missing');
    } else if (ok(v)) return v;
    else this.fail(field, must(`, but is ${show(v)}`));
    return undefined;
  }

  text(field: string, required = true): string | undefined {
    return this.value(field, required, isText, (is) => `must be a text${is}`);
  }

  texts(field: string, required = true): void {
    this.value(field, required, (v): v is string[] => Array.isArray(v) && (!required || v.length > 0) && v.every(isText), () => `must be a list of texts${required ? ' with at least one entry' : ''}`);
  }

  number(field: string, o: { required?: boolean; min?: number; max?: number; whole?: boolean } = {}): number | undefined {
    const v = this.value(field, o.required ?? true, isNumber, (is) => `must be a number${is}`);
    if (v === undefined) return undefined;
    if (o.min !== undefined && v < o.min) this.fail(field, `must be at least ${o.min}, but is ${v}`);
    else if (o.max !== undefined && v > o.max) this.fail(field, `must be at most ${o.max}, but is ${v}`);
    else if (o.whole && !Number.isInteger(v)) this.fail(field, `must be a whole number, but is ${v}`);
    else return v;
    return undefined;
  }

  /** Euros with at most two decimals, not negative. */
  euros(field: string, required = false): number | undefined {
    const v = this.number(field, { required, min: 0 });
    if (v !== undefined && Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) this.fail(field, `is an amount in euros and may have at most two decimals, but is ${v}`);
    return v;
  }

  oneOf(field: string, allowed: readonly string[], required = true): void {
    this.value(field, required, (v): v is string => allowed.includes(v as string), (is) => `must be one of ${allowed.join(', ')}${is}`);
  }

  /** The id of something defined in another file. */
  ref(field: string, kind: string, known: { has(id: string): boolean }, required = true): void {
    const id = this.text(field, required);
    if (id !== undefined && !known.has(id)) this.fail(field, `unknown ${kind} "${id}"`);
  }

  latLon(field: string): void {
    this.value(field, true, isLatLon, (is) => `must be [latitude, longitude], e.g. [51.16, 6.87]${is}`);
  }

  list(field: string, required = true): unknown[] {
    const v = this.value(field, required, Array.isArray, () => 'must be a list [ … ]') ?? null;
    if (required && v?.length === 0) this.fail(field, 'needs at least one entry');
    return v ?? [];
  }

  /** A check for a nested object, or null when it is missing. */
  part(field: string, required = false): FileCheck | null {
    const v = this.value(field, required, isRec, () => 'must be an object { … }');
    return v ? new FileCheck(this.file, v, this.problems, `${this.prefix}${field}.`) : null;
  }

  /** Checks for every object in a list. */
  parts(field: string, required = true): FileCheck[] {
    return this.list(field, required).map((v, i) => {
      if (!isRec(v)) this.fail(`${field}[${i}]`, 'must be an object { … }');
      return new FileCheck(this.file, v, this.problems, `${this.prefix}${field}[${i}].`);
    });
  }

  /** Fields that exist in the format but have no effect yet, or are checked elsewhere. */
  allow(...fields: string[]): void {
    for (const f of fields) this.known.add(f);
  }

  keys(): string[] {
    return isRec(this.data) ? Object.keys(this.data) : [];
  }

  /** Call last: a field nobody asked for is most likely a typing mistake. */
  done(): void {
    for (const k of this.keys()) if (!this.known.has(k) && k !== 'note') this.fail(k, `is not known here (typing mistake?). Known: ${[...this.known].join(', ')}`);
  }
}

export function isLatLon(v: unknown): v is [number, number] {
  return Array.isArray(v) && v.length === 2 && v.every(isNumber) && Math.abs(v[0]) <= 90 && Math.abs(v[1]) <= 180;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

function show(v: unknown): string {
  return JSON.stringify(v) ?? 'nothing';
}
