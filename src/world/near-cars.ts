// How far cars, parked and driving, keep their full model: until one is so small in the picture that its simple shape
// looks the same. main.ts sets it once per picture; dressing/index.ts and traffic/view.ts read it.
import { isOn } from '../core/switches';

/** Height of a car in metres, and in drawn pixels where the simple shape takes over. */
const HIGH = 1.45;
const PIXELS = 40;

/** Metres. */
export const nearCars = { metres: 28 };

/** `zoom`: element 5 of the camera's projection matrix; `rows`: height of the drawn picture in pixels; `most`: what the quality setting allows. */
export const carsInFull = (zoom: number, rows: number, most: number): number => Math.min(most, (HIGH * zoom * rows) / 2 / PIXELS);

const TALL = isOn('tallBySize');
/** The same for a vehicle of this height, metres: with the switch `tallBySize` a lorry keeps its full shape until it is as small in the picture as a car is then. */
export const inFull = (height: number): number => nearCars.metres * (TALL ? Math.max(1, height / HIGH) : 1);
