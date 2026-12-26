// Who the named people are: person id → figure of the people pack.
export const CAST: Readonly<Record<string, string>> = {
  player: 'teen_player',
  'herr-kappes': 'man_vest',
  'frau-sommerfeld': 'woman_senior',
  'frau-aydin': 'woman_cardigan',
  // the police (src/game/blaulicht/uniform.ts dyes their cloth)
  'polizist-jung': 'man_jacket',
  'polizist-aelter': 'man_office',
  // nameless, of the getaway job (src/game/street/flucht/)
  'crew-jacke': 'man_jacket',
  'crew-jeans': 'man_denim',
};
/** A named person nobody has cast yet still gets a body. */
const ANYBODY = 'man_sweater';

export const figureOf = (person: string): string => CAST[person] ?? ANYBODY;
