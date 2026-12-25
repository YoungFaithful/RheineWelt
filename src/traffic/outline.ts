// The outline of the vehicles in plan, for their solid bodies: a car is round at its corners, and a plain box
// stands up to a third of a metre into the air there. No three.js in here.
// Printed by tools/assets/street/outlines.ts; tests/unit/solid-fit.test.ts holds it against the drawn models.

/** The right half from the front to the rear, x and z in turn, metres from the pivot; mirrors left out. */
const HALF: Readonly<Record<string, readonly number[]>> = {
  car_small_a: [0.26, -1.931, 0.501, -1.788, 0.742, -1.429, 0.745, 1.394, 0.622, 1.676, 0.26, 1.773],
  car_small_b: [0.26, -1.913, 0.599, -1.767, 0.659, -1.701, 0.78, -1.398, 0.779, 1.355, 0.724, 1.517, 0.594, 1.664, 0.302, 1.739, 0, 1.761],
  car_hatch_b: [0.26, -2.196, 0.613, -1.988, 0.875, -1.642, 0.883, 1.256, 0.872, 1.629, 0.732, 1.925, 0.678, 1.981, 0.26, 2.114],
  car_hatch_a: [0.26, -2.154, 0.639, -1.906, 0.839, -1.617, 0.85, -1.558, 0.85, 1.553, 0.782, 1.697, 0.615, 1.837, 0.461, 1.883, 0, 1.906],
  car_estate_a: [0.26, -2.207, 0.699, -2.046, 0.842, -1.875, 0.913, -1.664, 0.944, 1.573, 0.806, 2.056, 0.769, 2.111, 0.564, 2.201, 0.006, 2.254],
  car_estate_b: [0.26, -2.346, 0.552, -2.214, 0.75, -2.05, 0.877, -1.652, 0.892, -1.427, 0.895, 1.57, 0.806, 2.135, 0.757, 2.268, 0.642, 2.367, 0.516, 2.406, 0, 2.45],
  car_saloon_a: [0.26, -2.174, 0.695, -1.994, 0.806, -1.892, 0.853, -1.78, 0.906, 0.292, 0.881, 1.671, 0.756, 2.237, 0.697, 2.297, 0.268, 2.398],
  car_van_a: [0.26, -2.412, 0.531, -2.346, 0.757, -2.251, 0.828, -2.15, 0.903, -1.785, 0.9, 1.822, 0.804, 2.384, 0.738, 2.436, 0.501, 2.5, 0, 2.534],
  car_suv_a: [0.26, -2.286, 0.539, -2.158, 0.65, -2.071, 0.929, -1.71, 0.938, 1.309, 0.926, 1.697, 0.777, 2.005, 0.72, 2.064, 0.26, 2.201],
  car_suv_b: [0.26, -2.287, 0.681, -2.157, 0.75, -2.109, 0.865, -1.83, 0.87, 1.721, 0.786, 2.228, 0.742, 2.316, 0.313, 2.392, 0, 2.403],
  van_delivery: [0.26, -2.488, 0.537, -2.42, 0.765, -2.322, 0.837, -2.218, 0.913, -1.835, 0.91, 1.874, 0.812, 2.459, 0.746, 2.513, 0.506, 2.578, 0, 2.614],
  // buses and trams, by the pieces they are drawn with (src/traffic/stock/)
  bus: [0.91, -5.99, 1.222, -5.667, 1.265, -5.548, 1.31, 2.725, 1.264, 5.68, 1.175, 5.831, 1.021, 5.909, 0.8, 5.955, 0.26, 5.989],
  bus_front: [0.91, -4.94, 1.222, -4.617, 1.265, -4.498, 1.31, 3.775, 1.21, 4.975],
  bus_rear: [1.13, -4.095, 1.21, -4.028, 1.265, -3.695, 1.31, 0.805, 1.264, 3.75, 1.175, 3.901, 1.021, 3.979, 0.8, 4.025, 0.26, 4.059],
  low_head: [0.95, -4.15, 1.2, -3.8, 1.2, 3.95, 1.05, 4.17],
  low_short: [1.05, -1.97, 1.2, -1.75, 1.2, 1.54, 1.2, 1.75, 1.05, 1.97],
  low_long: [1.05, -2.97, 1.2, -2.75, 1.2, 2.75, 1.05, 2.97],
  new_head: [0.55, -4.2, 0.95, -4.1, 1.2, -3.75, 1.2, 3.69, 1.05, 4.12],
  new_short: [1.05, -1.92, 1.2, -1.7, 1.2, 1.49, 1.2, 1.7, 1.05, 1.92],
  new_long: [1.05, -3.07, 1.2, -2.85, 1.2, 2.64, 1.05, 3.07],
  old_front: [0.2, -4.9, 0.696, -4.8, 0.905, -4.68, 1.067, -4.45, 1.16, -4, 1.16, 4.64, 1.03, 4.82],
};
/** The same body under another name. */
const SAME: Readonly<Record<string, string>> = { car_estate_box: 'car_estate_a', car_taxi: 'car_estate_b', low_tail: 'low_head', low_mid: 'low_short', old_rear: 'old_front' };

const whole = new Map<string, readonly number[] | null>();

/** The outline all round, x and z in turn, or null: then the plain box is its body. */
export function outlineOf(model: string): readonly number[] | null {
  let out = whole.get(model);
  if (out === undefined) {
    const half = HALF[SAME[model] ?? model];
    out = half ? half.concat(half.map((v, i) => (i % 2 ? v : -v))) : null; // the left half is its mirror image
    whole.set(model, out);
  }
  return out;
}
