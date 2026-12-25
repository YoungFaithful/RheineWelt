// Work that would stall the picture is cut into slices: long loaders call `await breathe()`
// between steps. While the world first loads (behind the progress bar) it lets them run through;
// once the game runs, each picture gets one slice of a few milliseconds, which all loaders share.

/** Milliseconds of loading work per picture, all loaders together. A single step can take longer: keep the steps small. */
const SLICE = 5;

let streaming = false;
let began = 0;
/** Who waits for the next picture, and who waited for this one but had no turn yet. */
const waiting: (() => void)[] = [];
const turn: (() => void)[] = [];

const next = (): Promise<void> => new Promise<void>((r) => waiting.push(r));

/** Between two steps of a loader: goes on at once while there is time left in this picture. */
export function breathe(): Promise<void> | undefined {
  if (!streaming || performance.now() - began < SLICE) return undefined;
  return next();
}

/** Goes on with the next picture (at once behind the progress bar). */
export function nextPicture(): Promise<void> | undefined {
  return streaming ? next() : undefined;
}

export function setStreaming(on: boolean): void {
  streaming = on;
  if (!on) picture();
}

/** Counts the pictures: a word from the last one no longer counts. */
let round = 0;
let door: MessageChannel | null = null;

/** Calls `goOn` once everything that can run right now has run: the loader before has used its time, or waits for a file. */
function soon(): void {
  if (!door) {
    door = new MessageChannel();
    door.port1.onmessage = (e: MessageEvent<number>) => {
      if (e.data === round && (!streaming || performance.now() - began < SLICE)) goOn();
    };
  }
  door.port2.postMessage(round);
}

/** Lets one loader go on, and the next one after it if this picture has time left. */
function goOn(): void {
  turn.shift()?.();
  if (turn.length) soon();
}

/** Called once per picture by World. */
export function picture(): void {
  turn.push(...waiting.splice(0));
  if (!turn.length) return;
  round++;
  // the loaders go on after the picture has been drawn: the slice begins there
  void Promise.resolve().then(() => {
    began = performance.now();
    goOn();
  });
}
