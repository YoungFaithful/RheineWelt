// The instrument panels that are drawn after a real one, by the vehicle's id (src/vehicles/kinds.ts). Format: format.ts;
// drawing: draw.ts. A vehicle without an entry keeps the plain dials of its class.
import type { Cluster } from './format';
import { estate } from './models/estate';
import { gt_track } from './models/gt_track';
import { hatch } from './models/hatch';
import { saloon_80s } from './models/saloon_80s';
import { saloon_diesel } from './models/saloon_diesel';
import { suv_turbo } from './models/suv_turbo';

export const CLUSTERS: Readonly<Record<string, Cluster>> = { estate, estate_camper: estate, hatch, saloon_80s, saloon_diesel, suv_turbo, gt_track };
