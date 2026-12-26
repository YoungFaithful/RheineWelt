// The look of the start screen, the pause menu and the two pages with the keys (docs/dev/menu.md), as on the
// project's site: the list lies on the river, the page is a light card beside it, buttons are round-ended, and only
// the highlight is orange. Nothing leans here; that is kept for driving. Only transform and opacity are animated.
import { ACCENT, ALARM, FONT, HEADING, INK, LABEL, LAND, LOSS, LOSS_ON_SHEET, QUIET, RIVER, SHEET, WARN, ink, land } from './look';

/** The two menus; ALL: with the pages that lie over them. */
const BRAND = 'brand/logo.svg'; // relative to the page, as all files under public/
const M = '#ui :is(#start, #pause)';
const ALL = '#ui :is(#start, #pause, #controls, #remap)';
/** The bank of the river: the right edge of the list, stretched to the height of the window. */
const BANK = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 460 720' preserveAspectRatio='none'><path fill='${RIVER}' d='M0 0H428C446 50 452 100 440 160S404 270 408 340S452 470 444 560S416 660 420 720H0Z'/></svg>`)}")`;
/** What can be pressed and is not chosen: an outline. */
const PILL = `border: 2px solid ${RIVER}; border-radius: 99px;`;

export const SCREENS_CSS = `
${ALL} { font: 500 20px/1.35 ${FONT}; color: ${INK}; }
${M} { position: absolute; inset: 0; overflow: hidden; pointer-events: auto; background: none; z-index: 5; }
#ui:has(#pause:not([hidden])) #hud { opacity: 0; }

/* ---- behind it all: the game, taken back */
${M} .pm-back { position: absolute; inset: 0; background: ${ink(0.5)}; backdrop-filter: blur(4px) saturate(.8); }
${M} .pm-side { position: absolute; left: 0; top: 0; bottom: 0; width: 460px; color: ${LAND}; background: ${BANK} 0 0 / 100% 100% no-repeat; }

/* ---- the list */
${M} h1 { ${HEADING} font-size: 80px; margin: 36px 0 0 46px; }
${M} .pm-nav { position: absolute; left: 0; right: 0; top: 176px; }
${ALL} button { font: inherit; color: inherit; background: none; border: 0; border-radius: 0; margin: 0; padding: 0; text-align: left; filter: none; cursor: pointer; pointer-events: auto; }
${ALL} :is(button, input, summary, .pm-host):is(:focus, :focus-visible) { outline: none; }
${M} .pm-entry { position: relative; display: flex; align-items: center; width: 100%; height: 52px; padding-left: 48px; ${LABEL} font-size: 27px; }
${M} .pm-entry:hover { color: #fff; }
${M} .pm-entry.on { color: ${INK}; }
${M}.in-page .pm-entry.on { color: ${LAND}; }
${M} .pm-bar { position: absolute; left: 24px; top: 2px; width: 348px; height: 48px; box-sizing: border-box; border-radius: 99px; background: ${ACCENT}; transition: transform .14s cubic-bezier(.2,.8,.3,1); }
${M}.in-page .pm-bar { background: none; border: 2px solid ${LAND}; }
${M} #pause-note { position: absolute; z-index: 1; left: 48px; top: 126px; width: 330px; margin: 0; font-size: 17px; line-height: 1.15; }

/* ---- the page: a card, as high as what stands on it */
${M} .pm-page { position: absolute; left: 490px; right: 40px; top: 36px; max-width: 1000px; max-height: calc(100% - 116px); box-sizing: border-box; padding: 28px 18px 0 32px; container: page / inline-size; display: flex; flex-direction: column; background: ${SHEET}; border-radius: 6px; }
${M} .pm-title { ${HEADING} font-size: 46px; margin: 0 0 20px; }
${M} .pm-host { flex: 0 1 auto; min-height: 0; overflow: hidden auto; padding: 2px 14px 0 0; scroll-padding-bottom: 44px; }
/* what goes on below fades out; it sticks to the lower edge and lies under the last line once that is reached */
${M} .pm-host::after { content: ''; position: sticky; bottom: 0; z-index: 1; display: block; height: 40px; background: linear-gradient(transparent, ${SHEET}); pointer-events: none; }
${ALL}::-webkit-scrollbar, ${ALL} ::-webkit-scrollbar { width: 8px; }
${ALL}::-webkit-scrollbar-track, ${ALL} ::-webkit-scrollbar-track { background: ${LAND}; border-radius: 99px; }
${ALL}::-webkit-scrollbar-thumb, ${ALL} ::-webkit-scrollbar-thumb { background: ${RIVER}; border-radius: 99px; }
${M} .pm-said { font-size: 19px; font-weight: 600; }
${M} .pm-said:not(:empty) { padding-bottom: 18px; }
${M} .pm-text { max-width: 34em; font-size: 23px; line-height: 1.4; }
${ALL} p { margin: 0 0 16px; }
${M} .pm-text > p:last-child { margin-bottom: 4px; }
${ALL} h3 { ${LABEL} font-size: 22px; margin: 24px 0 10px; opacity: 1; }
${M} .pm-host h3:first-child { margin-top: 4px; }
${ALL} :is(.pm-hint, .note) { font-size: 17px; margin: 14px 0; opacity: 1; color: ${QUIET}; }

/* ---- a row of choices, the tabs of a page */
${M} .pm-tabs { display: flex; flex-wrap: wrap; gap: 6px; white-space: nowrap; margin: 0 0 18px; }
${M} .pm-choices { display: flex; flex-wrap: wrap; gap: 10px; }
${ALL} :is(.pm-tab, .pm-choice, .second) { ${LABEL} ${PILL} font-size: 20px; padding: 9px 20px 10px; color: ${INK}; background: none; }
${M} .pm-tab { font-size: 18px; padding: 7px 14px 8px; }
${M} .pm-tabs:has(> :nth-child(8)) { gap: 4px; }
${M} .pm-tabs:has(> :nth-child(8)) .pm-tab { padding-inline: 10px; font-size: 17px; }
${M} .pm-choice { font-size: 22px; padding: 12px 26px 13px; }

/* ---- the date (date-page.ts) */
${M} .pm-month { display: flex; align-items: center; gap: 14px; margin: 0 0 10px; }
${M} .pm-month b { min-width: 210px; text-align: center; font-size: 22px; }
${M} .pm-month .pm-choice { font-size: 17px; padding: 6px 16px 7px; }
${M} .pm-choice[disabled], ${M} .pm-day[disabled] { opacity: 0.35; }
${M} .pm-sheet { display: grid; grid-template-columns: repeat(7, 58px); gap: 5px; margin: 0 0 18px; text-align: center; }
${M} .pm-sheet small { font-size: 15px; color: ${QUIET}; }
${M} .pm-day { height: 38px; border-radius: 6px; font-size: 19px; background: ${land(0.55)}; color: ${INK}; }
${M} .pm-day:hover { background: ${LAND}; }
${M} .pm-day.event { box-shadow: inset 0 -5px 0 ${ACCENT}; }
${M} .pm-day.on { background: ${RIVER}; color: ${SHEET}; }
${M} .pm-day:focus { background: ${ACCENT}; color: ${INK}; }
${ALL} :is(.pm-tab, .pm-choice, .second):is(:hover, .on) { background: ${RIVER}; color: ${SHEET}; }
${ALL} :is(.pm-tab, .pm-choice, .second):focus { background: ${ACCENT}; border-color: ${ACCENT}; color: ${INK}; }
${ALL} :is(.pm-tab, .pm-choice, .second).on:focus { border-color: ${INK}; }

/* ---- lists */
${M} .pm-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
${M} .pm-list.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
${M} .pm-row { display: flex; align-items: center; gap: 18px; min-height: 54px; box-sizing: border-box; padding: 6px 18px; border-radius: 6px; background: ${land(0.55)}; }
${M} .pm-row:hover { background: ${LAND}; }
${M} .pm-row.on { box-shadow: inset 6px 0 0 ${RIVER}; }
${M} .pm-row:focus { background: ${ACCENT}; }
${M} .pm-main { flex: 1; min-width: 0; }
${M} .pm-row b { display: block; font-size: 22px; line-height: 1.15; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${M} .pm-row small { display: block; font-size: 16px; line-height: 1.2; color: ${QUIET}; }
${M} .pm-row:focus small { color: inherit; }
${M} .pm-race { gap: 10px; padding: 5px 14px; }
${M} .pm-race b { font-size: 19px; white-space: normal; }
${M} .pm-kind { width: 98px; ${LABEL} font-size: 17px; }
${M} .pm-far { width: 80px; font-size: 18px; line-height: 1.1; text-align: right; }
${M} .pm-best { width: 82px; font-size: 18px; line-height: 1.1; text-align: right; }
${M} .pm-prize { width: 82px; text-align: right; font-weight: 600; }
${M} .pm-car { min-height: 84px; }
${M} .pm-car b { font-size: 28px; }
${M} .pm-where { width: 130px; text-align: right; }
${M} .pm-health { width: 170px; }
${M} .pm-health em { display: block; height: 9px; margin-top: 5px; border-radius: 99px; overflow: hidden; background: ${ink(0.18)}; }
${M} .pm-health i { display: block; height: 100%; background: ${RIVER}; transform-origin: 0 0; }
${M} .pm-health.low i { background: ${WARN}; }
${M} .pm-health.dead i { background: ${ALARM}; }
${M} .pm-health.dead span { color: ${LOSS_ON_SHEET}; }
${M} .pm-row:focus .pm-health i { background: ${INK}; }
${M} .pm-row:focus .pm-health span { color: inherit; }
${M} .pm-state { ${LABEL} font-size: 20px; }
${M} .pm-stand { display: flex; flex-wrap: wrap; gap: 22px 60px; }
${M} .pm-stand b { display: block; ${HEADING} font-size: 62px; }
${M} .pm-stand span { font-size: 20px; color: ${QUIET}; }
/* the cheats' own section: only the mark of the save is needed here, the list stands above */
${M} .pm-mark :is(h3, #cheats-open) { display: none; }
${M} .pm-mark .note { margin: 0; }

/* a narrow window: the name has the first line of a row to itself, the figures stand below it */
@container page (max-width: 640px) {
  ${M} .pm-list.two { grid-template-columns: minmax(0, 1fr); }
  ${M} :is(.pm-race, .pm-car) { flex-wrap: wrap; row-gap: 5px; }
  ${M} :is(.pm-race, .pm-car) .pm-main { flex: 1 0 100%; order: -1; }
  ${M} .pm-kind, ${M} .pm-where { flex: 1; text-align: left; }
}

/* ---- car radio (src/audio/panel.ts) */
${M} #radio-menu label { display: inline-flex; align-items: center; gap: 14px; margin: 6px 34px 6px 0; font-size: 21px; }
${M} #radio-menu input[type=checkbox] { appearance: none; position: relative; width: 68px; height: 32px; margin: 0; border-radius: 99px; background: ${ink(0.18)}; cursor: pointer; }
${M} #radio-menu input[type=checkbox]::after { content: 'aus'; position: absolute; inset: 3px 50% 3px 3px; border-radius: 99px; display: grid; place-items: center; font-size: 15px; font-weight: 600; background: ${SHEET}; color: ${INK}; }
${M} #radio-menu input[type=checkbox]:checked { background: ${RIVER}; }
${M} #radio-menu input[type=checkbox]:checked::after { content: 'an'; inset: 3px 3px 3px 50%; }
${M} #radio-menu input[type=range] { appearance: none; width: 320px; height: 28px; margin: 0; border-radius: 99px; background: linear-gradient(${RIVER}, ${RIVER}) center / 100% 4px no-repeat; cursor: pointer; }
${M} #radio-menu input[type=range]::-webkit-slider-thumb { appearance: none; width: 24px; height: 24px; border-radius: 50%; background: ${RIVER}; }
${M} #radio-menu input[type=range]::-moz-range-thumb { width: 24px; height: 24px; border: 0; border-radius: 50%; background: ${RIVER}; }
${M} #radio-menu input:focus { box-shadow: 0 0 0 3px ${ACCENT}; }
${M} #radio-menu .second { margin: 6px 12px 6px 0; }

/* ---- keys and credits */
${ALL} table { margin: 14px 0 0; border-spacing: 0 5px; text-align: left; font-size: 19px; }
${ALL} td { padding: 1px 18px 1px 0; vertical-align: top; }
${ALL} td:first-child { white-space: nowrap; text-align: right; }
${ALL} h4 { ${LABEL} font-size: 20px; text-align: left; margin: 18px 0 0; opacity: 1; }
${ALL} kbd { display: inline-block; min-width: 14px; padding: 0 8px 1px; border-radius: 4px; background: ${INK}; color: ${SHEET}; text-align: center; font: inherit; font-weight: 600; font-size: .9em; }
${ALL} .pad-key.bare { color: inherit; }
${ALL} ul { list-style: none; margin: 0; padding: 0; font-size: 17px; line-height: 1.4; opacity: 1; }
${ALL} li { margin: 0 0 7px; overflow-wrap: anywhere; user-select: text; }
${M} .pm-credits { max-width: 720px; }
${M} .pm-credits summary { ${LABEL} font-size: 22px; margin: 24px 0 10px; list-style: none; }
${M} .pm-credits a { color: inherit; }

/* ---- the keys that work now */
${M} .pm-keys { position: absolute; right: 40px; bottom: 20px; }
${ALL} .pm-keys { display: flex; gap: 26px; white-space: nowrap; padding: 8px 20px 9px; border-radius: 99px; background: ${INK}; color: ${LAND}; font-size: 18px; }
${ALL} .pm-keys span { display: inline-flex; align-items: center; }
${ALL} .pm-keys kbd { margin-right: 10px; background: ${LAND}; color: ${INK}; }

/* a narrow window: smaller, and in two lines if it must, so that it stays off the river */
@media (max-width: 1180px) {
  ${ALL} .pm-keys { flex-wrap: wrap; justify-content: flex-end; gap: 4px 12px; padding: 6px 14px 7px; border-radius: 20px; font-size: 15px; }
  ${M} .pm-keys { bottom: 14px; max-width: calc(100% - 500px); box-sizing: border-box; }
  ${ALL} .pm-keys kbd { margin-right: 6px; padding: 0 6px 1px; }
}

/* ---- start screen: while it loads there is no game to see yet */
#ui #start:not(.loading) .pm-back { background: ${ink(0.2)}; backdrop-filter: blur(2px); }
#ui #start.loading .pm-back { backdrop-filter: none; background: ${INK}; }
#ui #start.loading :is(.pm-nav, .pm-page, .pm-keys) { visibility: hidden; }
#ui #start h1 { font-size: 60px; margin-top: 78px; }
#ui #start .dedication { margin: 26px 0 0 48px; font-size: 21px; }
#ui #start .pm-nav { top: 226px; }
#ui #start h1.marked { display: flex; align-items: flex-end; gap: 24px; margin-left: 48px; font-weight: 600; font-size: 43px; line-height: 33px; white-space: nowrap; }
#ui #start h1 .brand { display: block; width: 236px; height: 37px; background: ${LAND}; -webkit-mask: url(${BRAND}) left center / contain no-repeat; mask: url(${BRAND}) left center / contain no-repeat; } /* the engine's word mark, flat, no box or glow; as much room as its "e" is high stays free round it, then the region's number follows as text */
#ui #start .pm-loading { position: fixed; left: 510px; right: 60px; bottom: 100px; color: ${LAND}; }
#ui #start .pm-percent { ${HEADING} font-size: 56px; font-variant-numeric: tabular-nums; }
#ui #start .pm-percent b { font-weight: 500; font-size: 150px; }
#ui #start .pm-load { height: 16px; margin-top: 18px; border-radius: 99px; overflow: hidden; background: ${RIVER}; }
#ui #start .pm-load i { display: block; height: 100%; border-radius: 99px; background: ${ACCENT}; transform: scaleX(0); transform-origin: 0 0; }
#ui #start .status { position: fixed; left: 510px; right: 60px; bottom: 54px; margin: 0; font-size: 21px; color: ${LAND}; opacity: 1; }
#ui #start .status.error { bottom: 100px; font-size: 25px; color: ${LOSS}; overflow-wrap: anywhere; }

/* ---- the pages with all keys and the controller (controls.ts): a whole page of the site's own ground */
#ui :is(#controls, #remap) { display: block; padding: 40px 56px 40px 64px; box-sizing: border-box; background: ${LAND}; z-index: 6; }
#ui :is(#controls, #remap)::-webkit-scrollbar-track { background: ${SHEET}; }
#ui :is(#controls, #remap) .card { max-width: none; width: auto; margin: 0; padding: 0; text-align: left; }
#ui :is(#controls, #remap) h2 { ${HEADING} font-size: 54px; margin: 0 0 18px; }
#ui #controls #controls-close { position: absolute; right: 60px; top: 42px; }
#ui #controls .columns { display: grid; grid-template-columns: 1.15fr 1fr; gap: 48px; }
#ui #controls h3 { margin-top: 12px; }
#ui #controls .option { max-width: none; margin: 8px 0; justify-content: flex-start; }
#ui #controls .option > span { width: 150px; }
#ui #controls .second { font-size: 18px; padding: 5px 15px 6px; margin: 2px 6px 2px 0; }
#ui #controls #pad-remap { margin: 10px 0; }
#ui #controls table { font-size: 17px; border-spacing: 0 3px; }
/* the page scrolls as a whole; its foot fades the lines out above the keys that work */
#ui #controls .pm-foot { position: sticky; bottom: 0; z-index: 1; display: flex; justify-content: flex-end; margin: 0 -56px 0 -64px; padding: 44px 60px 20px; background: linear-gradient(transparent, ${LAND} 55%); pointer-events: none; }
#ui #controls { padding-bottom: 0; scroll-padding-bottom: 110px; }
#ui #remap .ask { font-size: 38px; margin: 26px 0; }
#ui #remap .second { margin: 10px 14px 0 0; }
`;
