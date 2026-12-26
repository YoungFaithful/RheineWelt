// The look of the project ("Strom") for everything a player reads: colours, typeface and the few shapes.
// Every screen takes them from here; docs/dev/hud.md says which is for what. The route and the way-point
// have their own two colours, shared with the arrows on the road: src/core/guide-colours.ts.

// ---- the six colours of the project
/** Light land: the word mark, headings and quiet marks on dark ground. */
export const LAND = '#d5e4dc';
/** The river: large surfaces and outlines. */
export const RIVER = '#0d4650';
/** Text on light and on the accent; the darkest ground. */
export const INK = '#0a2b32';
/** Quiet text on light. */
export const QUIET = '#35575c';
/** A card one reads: lists, a talk. */
export const SHEET = '#f3f7f4';
/** The one thing that is chosen or happens now. Text on it is always INK. */
export const ACCENT = '#ff6b1a';

// ---- colours that mean something; they are the same on every screen
export const GAIN = '#9fe08a';
export const LOSS = '#ff9a86';
/** Half broken, waiting. */
export const WARN = '#ffc14a';
/** Broken, too late, hand brake. */
export const ALARM = '#ff5a46';
export const NITRO = '#58c8ff';
/** The stars of the police, a record. */
export const STAR = '#ffd23e';
/** Gain and refusal on a light card. */
export const [GAIN_ON_SHEET, LOSS_ON_SHEET] = ['#1d6b34', '#9c2200'];

const tint = (hex: string) => (alpha: number): string => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, ${alpha})`;
/** Dark ground that lets the picture through; from .8 on small text is readable over snow and sky. */
export const ink = tint(INK);
/** Light marks on dark ground: the empty part of a bar, a row under the mouse. */
export const land = tint(LAND);

// ---- typeface: 500 for words and headings, 600 for buttons, labels and numbers
export const FACE = "'Barlow UI'";
export const FONT = `${FACE}, 'Arial Narrow', sans-serif`;
const file = (weight: number): string => `url(fonts/barlow-semi-condensed-latin-${weight}-normal.woff2) format('woff2')`;
/** 'Street Hud' is the earlier name of the same face; src/traffic/rails/ still asks for it. */
export const FACE_CSS = `
@font-face { font-family: ${FACE}; src: ${file(500)}; font-weight: 400 500; font-display: swap; }
@font-face { font-family: ${FACE}; src: ${file(600)}; font-weight: 600 900; font-display: swap; }
@font-face { font-family: 'Street Hud'; src: ${file(600)}; font-weight: 400 900; font-display: swap; }
`;
/** Fetches both cuts; pictures on a canvas need them before they are drawn. */
export const loadFace = (): Promise<unknown> => Promise.all([500, 600].map((weight) => document.fonts.load(`${weight} 20px ${FACE}`)));

/** A heading. */
export const HEADING = `font-family: ${FONT}; font-weight: 500; font-style: normal; letter-spacing: -.018em; line-height: 1;`;
/** A button, a label, a word that stands for a state. */
export const LABEL = `font-family: ${FONT}; font-weight: 600; font-style: normal; line-height: 1.1;`;
/** A number that runs: speed, money, place. It leans like the bars; the browser slants it. */
export const NUMBER = `font-family: ${FONT}; font-weight: 600; font-style: italic; font-variant-numeric: tabular-nums; line-height: .9;`;

// ---- shapes: the leaning bars are the game's own, the project's site has none
/** A plate that leans on both sides by `px`. */
export const leaning = (px: number): string => `clip-path: polygon(${px}px 0, 100% 0, calc(100% - ${px}px) 100%, 0 100%);`;
/** The dark ground of a plate, a little lighter towards the right. */
export const PLATE = `color: ${SHEET}; background: linear-gradient(90deg, ${ink(0.93)} 55%, ${ink(0.8)});`;
/** The cap of a key: light on dark ground. */
export const KEY = `display: inline-block; min-width: 14px; border-radius: 0; background: ${SHEET}; color: ${INK}; text-align: center; text-shadow: none; font-weight: 600; transform: skewX(-9deg);`;
