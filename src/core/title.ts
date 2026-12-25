// The title players see comes from the region (regions/<id>/region.json, `title`): start screen, browser tab, credits.
// The engine's own name is set here. (The storage keys keep their old technical names on purpose, so a change of
// title never loses anybody's progress.)
import { REGION } from './region';

export const GAME_TITLE = REGION.title;
export const ENGINE_TITLE = 'RheineWelt';
