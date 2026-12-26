// The instrument panels that are drawn after a real one, by the vehicle's id (src/vehicles/kinds.ts). Format: format.ts;
// drawing: draw.ts. A vehicle without an entry keeps the plain dials of its class.
import type { Cluster } from './format';
import { bus } from './models/bus';
import { coupe_six } from './models/coupe_six';
import { estate } from './models/estate';
import { estate_long } from './models/estate_long';
import { gt_track } from './models/gt_track';
import { hatch } from './models/hatch';
import { hatch_2000 } from './models/hatch_2000';
import { hatch_nineties } from './models/hatch_nineties';
import { hatch_turbo } from './models/hatch_turbo';
import { lorry } from './models/lorry';
import { mini_retro } from './models/mini_retro';
import { moped, moped_tuned } from './models/moped';
import { motorbike } from './models/motorbike';
import { muscle_v8 } from './models/muscle_v8';
import { offroad } from './models/offroad';
import { flat_twelve, gt_sixties, proto_silver } from './models/racers';
import { saloon_1997 } from './models/saloon_1997';
import { saloon_2005, sport } from './models/saloon_2005';
import { saloon_80s } from './models/saloon_80s';
import { saloon_diesel } from './models/saloon_diesel';
import { saloon_v8 } from './models/saloon_v8';
import { small_2000 } from './models/small_2000';
import { small_nineties } from './models/small_nineties';
import { suv_turbo } from './models/suv_turbo';
import { van } from './models/van';
import { van_small } from './models/van_small';
import { wedge_v10 } from './models/wedge_v10';

export const CLUSTERS: Readonly<Record<string, Cluster>> = {
  // one body, one panel
  estate, estate_camper: estate, car_estate_a: estate, car_estate_box: estate, streifenwagen: estate, car_estate_b: estate_long, taxi: estate_long,
  hatch, hatch_2000, hatch_turbo, car_hatch_b: hatch_nineties, mini_retro, car_small_a: small_2000, car_small_b: small_nineties,
  saloon_80s, saloon_diesel, saloon_1997, saloon_v8, car_saloon_a: saloon_2005, sport,
  coupe_six, muscle_v8, wedge_v10, suv_turbo, offroad, car_suv_b: offroad, gt_track,
  flat_twelve, gt_sixties, proto_silver,
  van, rettungswagen: van, car_van_a: van_small, lorry, tipper: lorry, bus, bus_12m: bus, motorbike, moped, moped_tuned,
};
