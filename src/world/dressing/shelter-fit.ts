// Sizes of the modelled shelters (tools/assets/props/shelters.py), for the planner as well as for the picture (shelter-look.ts).
export const BIN = 'bin-green-pole';
export const isShelter = (model: string): boolean => model === 'shelter' || model === BIN;

export const FIELDS = ['two', 'three', 'four'] as const;
const FIELD = 1.34;
/** The street kit's shelter is this long at scale 1. */
const KIT = 4;

/** Middle of the poster case across the shelter, how far the paper lies out from it, and the tube light. */
export const CASE_OUT = 0.0735;
export const SHELTER_LIGHT = [0, 2.3, -0.14] as const;

/** The sheet on the timetable's board in a shelter: x, y, z of its middle, width, height; a finger before the printed one of the file, behind its pane. */
export const shelterSheet = (look: (typeof FIELDS)[number]): readonly number[] => [-((FIELDS.indexOf(look) + 2) * FIELD) / 2 + 0.36, 1.52, 0.4908, 0.42, 0.594];

export function shelterFit(scaleX = 1): { model: string; scale: number; end: number } {
  const n = Math.max(2, Math.min(4, Math.round((KIT * scaleX - 0.26) / FIELD)));
  const scale = Math.max(0.88, Math.min(1.15, (KIT * scaleX) / (n * FIELD + 0.26)));
  return { model: FIELDS[n - 2]!, scale, end: (n * FIELD * scale) / 2 };
}
