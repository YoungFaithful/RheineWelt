// The look of the start screen, the pause menu and the two pages with the keys (docs/dev/menu.md): a screen
// over the game, leaning type and bars, one accent colour; a biro stroke here and there. Only transform and
// opacity are animated.
const FACE = "'Menu Face'";
const HEAVY = `font-family: ${FACE}, 'Arial Narrow', sans-serif; font-weight: 800; font-style: italic; text-transform: uppercase; line-height: .9;`;
const HOT = '#ff7a1a';
const INK = '#0b0e13';
/** The two menus; ALL: with the pages that lie over them. */
const BRAND = 'brand/logo.svg'; // relative to the page, as all files under public/
const M = '#ui :is(#start, #pause)';
const ALL = '#ui :is(#start, #pause, #controls, #remap)';

export const SCREENS_CSS = `
/* declared as weight 400 on purpose: the browser thickens it for 800 */
@font-face { font-family: ${FACE}; src: url(models/street/barlow-semi-condensed-600.woff2) format('woff2'); font-weight: 400; font-display: swap; }
${ALL} { font: 400 20px/1.3 ${FACE}, 'Arial Narrow', sans-serif; color: #fff; }
${M} { position: absolute; inset: 0; overflow: hidden; pointer-events: auto; background: none; z-index: 5; }
#ui:has(#pause:not([hidden])) #hud { opacity: 0; }

/* ---- behind it all: the game, taken back; the dark block of the list leans into it */
${M} .pm-back { position: absolute; inset: 0; background: linear-gradient(90deg, rgba(8,11,16,.5), rgba(8,11,16,.3) 70%, rgba(8,11,16,.42)); backdrop-filter: blur(4px) saturate(.55) brightness(.95); }
${M} .pm-side { position: absolute; left: 0; top: 0; bottom: 0; width: 440px; }
${M} .pm-side::before, ${M} .pm-side::after { content: ''; position: absolute; top: -10px; bottom: -10px; transform: skewX(-9deg); }
${M} .pm-side::before { left: -140px; right: 34px; background: rgba(8,11,16,.86); }
${M} .pm-side::after { right: 22px; width: 6px; background: ${HOT}; }
${M} .pm-side > * { position: relative; z-index: 1; }

/* ---- the list */
${M} h1 { ${HEAVY} font-size: 92px; margin: 38px 0 0 44px; letter-spacing: -.01em; }
${M} .pm-nav { position: absolute; left: 0; right: 0; top: 176px; }
${ALL} button { font: inherit; color: inherit; background: none; border: 0; border-radius: 0; margin: 0; padding: 0; text-align: left; filter: none; cursor: pointer; pointer-events: auto; }
${ALL} :is(button, input, summary, .pm-host):is(:focus, :focus-visible) { outline: none; }
${M} .pm-entry { position: relative; display: flex; align-items: center; gap: 14px; width: 100%; height: 52px; padding-left: 48px; ${HEAVY} font-size: 34px; color: rgba(255,255,255,.72); }
${M} .pm-entry:hover { color: #fff; }
${M} .pm-entry.on { color: ${INK}; }
${M}.in-page .pm-entry.on { color: #fff; }
${M} .pm-bar { position: absolute; left: -30px; top: 0; width: 400px; height: 52px; transition: transform .14s cubic-bezier(.2,.8,.3,1); }
${M} .pm-bar::before { content: ''; position: absolute; inset: 2px 0; background: ${HOT}; transform: skewX(-9deg); }
${M}.in-page .pm-bar::before { background: rgba(255,122,26,.34); }
${M} .pm-tick { width: 26px; height: 23px; opacity: 0; }
${M} .pm-entry.on .pm-tick { opacity: .9; }
${M} :is(.pm-tick, .pm-line) path { fill: none; stroke: currentColor; stroke-width: 3.4; stroke-linecap: round; stroke-linejoin: round; }
${M} #pause-note { position: absolute; z-index: 1; left: 48px; top: 122px; width: 330px; margin: 0; font-size: 17px; line-height: 1.15; color: #ffd08a; }

/* ---- the page */
${M} .pm-page { position: absolute; left: 474px; right: 48px; top: 44px; bottom: 74px; display: flex; flex-direction: column; }
${M} .pm-title { position: relative; align-self: flex-start; ${HEAVY} font-size: 56px; margin: 0 0 26px; padding-right: 20px; }
${M} .pm-title .pm-line { position: absolute; left: -4px; bottom: -17px; width: 100%; height: 15px; color: #ffd08a; }
${M} .pm-title .pm-line path { stroke-width: 2.6; vector-effect: non-scaling-stroke; opacity: .85; }
${M} .pm-host { flex: 1; min-height: 0; overflow: hidden auto; padding: 4px 16px 10px 0; }
${ALL}::-webkit-scrollbar, ${ALL} ::-webkit-scrollbar { width: 7px; }
${ALL}::-webkit-scrollbar-track, ${ALL} ::-webkit-scrollbar-track { background: rgba(255,255,255,.1); }
${ALL}::-webkit-scrollbar-thumb, ${ALL} ::-webkit-scrollbar-thumb { background: ${HOT}; }
${M} .pm-page { text-shadow: 0 1px 4px rgba(0,0,0,.75); }
${M} :is(button:focus, kbd) { text-shadow: none; }
${M} .pm-said { min-height: 28px; padding-top: 8px; font-size: 20px; color: #ffd08a; }
${M} .pm-text { max-width: 620px; font-size: 25px; line-height: 1.35; }
${ALL} p { margin: 0 0 18px; }
${ALL} h3 { ${HEAVY} font-size: 23px; margin: 24px 0 10px; opacity: 1; color: #ffd08a; }
${M} .pm-host h3:first-child { margin-top: 4px; }
${ALL} :is(.pm-hint, .note) { font-size: 18px; margin: 14px 0; opacity: .82; }

/* ---- a row of choices, the tabs of a page */
${M} .pm-tabs { display: flex; gap: 5px; white-space: nowrap; margin: 0 0 18px 8px; }
${M} .pm-choices { display: flex; flex-wrap: wrap; gap: 10px; margin-left: 8px; }
${ALL} :is(.pm-tab, .pm-choice, .second) { position: relative; z-index: 0; ${HEAVY} font-size: 22px; padding: 11px 20px 12px; color: #fff; }
${M} .pm-tab { font-size: 20px; padding: 10px 13px 11px; }
${M} .pm-tabs:has(> :nth-child(8)) .pm-tab { padding-inline: 8px; }
${M} .pm-choice { font-size: 25px; padding: 14px 28px 15px; }
${ALL} :is(.pm-tab, .pm-choice, .second)::before { content: ''; position: absolute; z-index: -1; inset: 0; transform: skewX(-14deg); background: rgba(255,255,255,.13); box-shadow: inset 0 -4px 0 transparent; }
${ALL} :is(.pm-tab, .pm-choice, .second):hover::before { background: rgba(255,255,255,.24); }
${ALL} :is(.pm-tab, .pm-choice, .second).on::before { background: rgba(255,255,255,.2); box-shadow: inset 0 -4px 0 ${HOT}; }
${ALL} :is(.pm-tab, .pm-choice, .second):focus { color: ${INK}; }
${ALL} :is(.pm-tab, .pm-choice, .second):focus::before { background: ${HOT}; }
${ALL} :is(.pm-tab, .pm-choice, .second).on:focus::before { box-shadow: inset 0 -4px 0 #fff; }

/* ---- lists */
${M} .pm-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; margin: 0 10px; }
${M} .pm-list.two { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 14px; }
${M} .pm-row { position: relative; z-index: 0; display: flex; align-items: center; gap: 18px; min-height: 54px; padding: 5px 20px; }
${M} .pm-row::before { content: ''; position: absolute; z-index: -1; inset: 0; transform: skewX(-9deg); background: rgba(8,11,16,.6); }
${M} .pm-row:hover::before { background: rgba(255,255,255,.16); }
${M} .pm-row.on::before { box-shadow: inset 5px 0 0 ${HOT}; }
${M} .pm-row:focus { color: ${INK}; }
${M} .pm-row:focus::before { background: ${HOT}; }
${M} .pm-main { flex: 1; min-width: 0; }
${M} .pm-row b { display: block; font-size: 23px; line-height: 1.1; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${M} .pm-row small { display: block; font-size: 16px; line-height: 1.2; opacity: .78; }
${M} .pm-race { gap: 12px; padding: 5px 18px; }
${M} .pm-race b { font-size: 21px; }
${M} .pm-kind { width: 98px; ${HEAVY} font-size: 17px; color: ${HOT}; }
${M} .pm-row:focus .pm-kind { color: inherit; }
${M} .pm-far { width: 76px; font-size: 18px; text-align: right; }
${M} .pm-best { width: 82px; font-size: 18px; line-height: 1.1; text-align: right; }
${M} .pm-prize { width: 82px; text-align: right; color: #ffd08a; }
${M} .pm-row:focus .pm-prize { color: inherit; }
${M} .pm-car { min-height: 84px; }
${M} .pm-car b { ${HEAVY} font-size: 30px; line-height: 1.1; }
${M} .pm-where { width: 130px; text-align: right; }
${M} .pm-health { width: 170px; }
${M} .pm-health em { display: block; height: 9px; margin-top: 5px; background: rgba(255,255,255,.2); transform: skewX(-20deg); }
${M} .pm-health i { display: block; height: 100%; background: #fff; transform-origin: 0 0; }
${M} .pm-health.low i { background: #ffc14a; }
${M} .pm-health.dead span { color: #ff7a66; }
${M} .pm-row:focus :is(.pm-health i) { background: ${INK}; }
${M} .pm-row:focus .pm-health span { color: inherit; }
${M} .pm-state { ${HEAVY} font-size: 21px; }
${M} .pm-stand { display: flex; flex-wrap: wrap; gap: 26px 64px; padding-top: 16px; }
${M} .pm-stand b { display: block; ${HEAVY} font-size: 74px; }
${M} .pm-stand span { font-size: 22px; opacity: .8; }
/* the cheats' own section: only the mark of the save is needed here, the list stands above */
${M} .pm-mark :is(h3, #cheats-open) { display: none; }
${M} .pm-mark .note { color: #ffd08a; opacity: 1; margin: 0; }

/* ---- car radio (src/audio/panel.ts) */
${M} #radio-menu label { display: inline-flex; align-items: center; gap: 14px; margin: 6px 34px 6px 8px; font-size: 22px; }
${M} #radio-menu input[type=checkbox] { appearance: none; position: relative; width: 62px; height: 28px; margin: 0; background: rgba(255,255,255,.16); transform: skewX(-14deg); cursor: pointer; }
${M} #radio-menu input[type=checkbox]::after { content: 'aus'; position: absolute; inset: 3px 50% 3px 3px; display: grid; place-items: center; font-size: 15px; background: rgba(255,255,255,.3); }
${M} #radio-menu input[type=checkbox]:checked::after { content: 'an'; inset: 3px 3px 3px 50%; background: ${HOT}; color: ${INK}; }
${M} #radio-menu input[type=range] { appearance: none; width: 320px; height: 28px; margin: 0; background: linear-gradient(rgba(255,255,255,.25), rgba(255,255,255,.25)) center / 100% 9px no-repeat; transform: skewX(-14deg); cursor: pointer; }
${M} #radio-menu input[type=range]::-webkit-slider-thumb { appearance: none; width: 16px; height: 28px; border-radius: 0; background: ${HOT}; }
${M} #radio-menu input[type=range]::-moz-range-thumb { width: 16px; height: 28px; border: 0; border-radius: 0; background: ${HOT}; }
${M} #radio-menu input:focus { box-shadow: 0 0 0 3px #fff; }
${M} #radio-menu .second { margin: 6px 12px 6px 8px; }

/* ---- keys and credits */
${ALL} table { margin: 18px 0 0; border-spacing: 0 5px; text-align: left; font-size: 19px; }
${ALL} td { padding: 1px 18px 1px 0; vertical-align: top; }
${ALL} td:first-child { white-space: nowrap; text-align: right; }
${ALL} h4 { ${HEAVY} font-size: 20px; text-align: left; margin: 18px 0 0; opacity: 1; color: #ffd08a; }
${ALL} kbd { display: inline-block; min-width: 14px; padding: 0 8px 1px; border-radius: 0; background: #f3f5f7; color: ${INK}; text-align: center; font: inherit; font-size: .9em; transform: skewX(-9deg); }
${ALL} ul { list-style: none; margin: 0; padding: 0; font-size: 17px; line-height: 1.35; opacity: .9; }
${ALL} li { margin: 0 0 7px; overflow-wrap: anywhere; user-select: text; }
${M} .pm-credits { max-width: 720px; }
${M} .pm-credits summary { ${HEAVY} font-size: 23px; margin: 24px 0 10px; color: #ffd08a; list-style: none; }
${M} .pm-credits a { color: inherit; }

/* ---- the keys that work now */
${M} .pm-keys { position: absolute; right: 48px; bottom: 22px; display: flex; gap: 30px; font-size: 19px; }
${M} .pm-keys span { display: inline-flex; align-items: center; }
${M} .pm-keys kbd { margin-right: 10px; }

/* ---- start screen: while it loads there is no game to see yet */
#ui #start:not(.loading) .pm-back { background: linear-gradient(90deg, rgba(8,11,16,.5), rgba(8,11,16,.16) 60%, rgba(8,11,16,.3)); backdrop-filter: blur(2px) saturate(.7) brightness(.8); }
#ui #start.loading .pm-back { backdrop-filter: none; background: repeating-linear-gradient(99deg, transparent 0 130px, rgba(255,255,255,.028) 130px 260px), linear-gradient(115deg, #141b26, ${INK} 65%); }
#ui #start.loading :is(.pm-nav, .pm-page, .pm-keys) { visibility: hidden; }
#ui #start h1 { font-size: 72px; margin-top: 86px; letter-spacing: -.02em; } /* eleven letters within the list's width */
#ui #start .dedication { margin: 6px 0 0 50px; font-size: 21px; opacity: .9; }
#ui #start .pm-nav { top: 226px; }
#ui #start h1.marked { display: flex; align-items: center; gap: 18px; font-size: 56px; }
#ui #start h1 .brand { display: block; width: 300px; height: 47px; background: #d5e4dc; -webkit-mask: url(${BRAND}) left center / contain no-repeat; mask: url(${BRAND}) left center / contain no-repeat; } /* the engine's word mark, flat, no box or glow; the region's number follows as text */
#ui #start .pm-loading { position: fixed; left: 474px; right: 60px; bottom: 96px; }
#ui #start .pm-percent { ${HEAVY} font-size: 60px; }
#ui #start .pm-percent b { font-size: 150px; letter-spacing: -.03em; }
#ui #start .pm-load { height: 16px; margin-top: 18px; background: rgba(255,255,255,.14); transform: skewX(-24deg); }
#ui #start .pm-load i { display: block; height: 100%; background: ${HOT}; transform: scaleX(0); transform-origin: 0 0; }
#ui #start .status { position: fixed; left: 474px; right: 60px; bottom: 54px; margin: 0; font-size: 22px; opacity: .85; }
#ui #start .status.error { bottom: 96px; opacity: 1; font-size: 26px; color: #ffb4a8; overflow-wrap: anywhere; }

/* ---- the pages with all keys and the controller (controls.ts) */
#ui :is(#controls, #remap) { display: block; padding: 40px 56px 40px 64px; box-sizing: border-box; background: repeating-linear-gradient(99deg, transparent 0 130px, rgba(255,255,255,.028) 130px 260px), linear-gradient(100deg, #10161f, ${INK} 70%); z-index: 6; }
#ui :is(#controls, #remap) .card { max-width: none; width: auto; margin: 0; padding: 0; text-align: left; }
#ui :is(#controls, #remap) h2 { ${HEAVY} font-size: 56px; margin: 0 0 18px; }
#ui #controls #controls-close { position: absolute; right: 60px; top: 42px; }
#ui #controls .columns { display: grid; grid-template-columns: 1.15fr 1fr; gap: 48px; }
#ui #controls h3 { margin-top: 12px; }
#ui #controls .option { max-width: none; margin: 8px 0; justify-content: flex-start; }
#ui #controls .option > span { width: 150px; }
#ui #controls .second { font-size: 19px; padding: 7px 15px 8px; margin: 2px 5px; }
#ui #controls #pad-remap { margin: 10px 8px; }
#ui #controls table { font-size: 17px; border-spacing: 0 3px; }
#ui #remap .ask { font-size: 38px; margin: 26px 0; }
#ui #remap .second { margin: 10px 14px 0 8px; }
`;
