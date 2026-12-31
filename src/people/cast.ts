// Who the named people are: person id → figure of the people pack.
import { avatarFigure } from '../avatar/choice';

export const CAST: Readonly<Record<string, string>> = {
  'frau-sommerfeld': 'woman_senior',
  'frau-aydin': 'woman_cardigan',
  // the police (src/game/blaulicht/uniform.ts dyes their cloth)
  'polizist-jung': 'man_jacket',
  'polizist-aelter': 'man_office',
  // nameless, waves for a lift (src/game/street/jobs/)
  'waver-vest': 'man_vest',
  // nameless, of the getaway job (src/game/street/flucht/)
  'crew-jacke': 'man_jacket',
  'crew-jeans': 'man_denim',
};
/** A named person nobody has cast yet still gets a body. */
const ANYBODY = 'man_sweater';

/** `player`: whoever the player has chosen to be (src/avatar/). */
export const figureOf = (person: string): string => (person === 'player' ? avatarFigure() : (CAST[person] ?? ANYBODY));
