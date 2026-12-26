// The look of everything that shows while playing (docs/dev/hud.md): bare slanted type on a soft dark
// at the edges of the picture, slanted bars, no boxes with round corners. One typeface: upright for
// words, heavy and leaning for numbers and headings (the browser makes both from the one file).
export const FACE = "'Street Hud'";
const DISPLAY = `font-family: ${FACE}, 'Arial Narrow', sans-serif; font-weight: 800; font-style: italic; line-height: .9;`;
const SHADE = 'rgba(6, 9, 13, .84)';
/** A dark strip with one leaning end that fades out to the other side. */
const STRIP = `background: linear-gradient(90deg, ${SHADE} 45%, rgba(6, 9, 13, .3)); clip-path: polygon(0 0, 100% 0, calc(100% - 14px) 100%, 0 100%); padding: 8px 30px 9px 14px;`;

export const HUD_CSS = `
@font-face { font-family: ${FACE}; src: url(models/street/barlow-semi-condensed-600.woff2) format('woff2'); font-weight: 400; font-display: swap; }
#hud { font-family: ${FACE}, 'Arial Narrow', sans-serif; font-size: 18px; line-height: 1.3; }
#ui #hud .panel { background: none; border-radius: 0; padding: 0; text-shadow: 0 1px 3px rgba(0,0,0,.9), 0 0 12px rgba(0,0,0,.45); }
#ui .dash { display: none; }
#ui #hud kbd { display: inline-block; min-width: 14px; margin: 0 8px 0 4px; padding: 1px 8px 2px; border-radius: 0; background: #f3f5f7; color: #0b0e13; text-align: center; text-shadow: none; font-weight: 800; line-height: 1.25; transform: skewX(-12deg); }


/* ---- top right: money, stars, what changed */
#purse { position: absolute; right: 22px; top: 14px; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; z-index: 3; }
#purse::before, #dial::before, #hud.in-world #arcade-info::before { content: ''; position: absolute; z-index: -1; pointer-events: none; }
#purse::before { inset: -14px -22px -50px -130px; background: radial-gradient(ellipse at 100% 0, rgba(6,9,13,.62), transparent 70%); }
#wallet { ${DISPLAY} font-size: 30px; color: #ffd08a; transition: color .3s; }
#wallet.gain { color: #9fe08a; }
#wallet.loss { color: #ff9a86; }
#ui #pursuit { display: flex; gap: 4px; }
#ui #pursuit.stars[data-stage="0"] { display: none; }
#pursuit .lamp { width: 23px; height: 23px; display: block; }
#pursuit svg { width: 100%; height: 100%; display: block; overflow: visible; }
#pursuit.stars .lamp .star { fill: rgba(6,9,13,.5); stroke: rgba(255,255,255,.45); stroke-width: 1; }
#pursuit.stars .lamp.on .star { fill: #ffd23e; stroke: #fff3b0; }
#pursuit.stars .lamp.on { animation: slam .25s ease-out; }
#pursuit .dome { fill: rgba(255,255,255,.06); stroke: rgba(255,255,255,.42); stroke-width: 1.3; }
#pursuit .foot { fill: rgba(255,255,255,.42); }
#pursuit .rays { fill: none; stroke: #8fd0ff; stroke-width: 1.5; stroke-linecap: round; opacity: 0; }
#pursuit .on .dome { fill: #2f8fff; stroke: #cfe8ff; }
#pursuit .on .foot { fill: #e8eef5; }
#pursuit .on .rays { opacity: 1; }
#pursuit.searching .on, #pursuit.stars.searching .on { animation: lamp-search 1s steps(1) infinite; }
#effect { font-size: 16px; }
#money-notes { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
#ui #money-notes .note { font-size: 17px; margin: 0; opacity: 1; animation: from-right .2s ease-out; }
#money-notes b { ${DISPLAY} font-size: 20px; margin-right: 4px; }
#money-notes .gain b { color: #9fe08a; }
#money-notes .loss b { color: #ff9a86; }
@keyframes lamp-search { 50% { opacity: .25; } }
@keyframes slam { from { transform: scale(1.8); opacity: 0; } }
@keyframes from-right { from { transform: translateX(60px); opacity: 0; } }
@keyframes to-right { to { transform: translateX(60px); opacity: 0; } }

/* ---- messages: at the right edge, above the car radio */
#toasts { position: absolute; right: 0; bottom: 326px; width: 300px; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
#ui #hud .toast { box-sizing: border-box; max-width: 100%; font-size: 16px; padding: 8px 18px 9px 26px; background: linear-gradient(270deg, ${SHADE} 45%, rgba(6, 9, 13, .4)); clip-path: polygon(14px 0, 100% 0, 100% 100%, 0 100%); border-right: 5px solid #ff7a1a; animation: from-right .2s ease-out, to-right .2s ease-in calc(var(--stay) - .2s) forwards; }

/* ---- near bottom centre: what a key does here; a talk */
#hint { position: absolute; left: 50%; bottom: 92px; transform: translateX(-50%); font-size: 22px; white-space: nowrap; }
/* from the driver's seat the middle belongs to the instruments; the dial's corner is free */
#hud.from-seat #hint { left: auto; right: 22px; transform: none; }
#ui #hud #dialogue { position: absolute; left: 50%; bottom: 92px; transform: translateX(-50%); width: min(720px, 90%); box-sizing: border-box; padding: 16px 40px; background: ${SHADE}; clip-path: polygon(20px 0, 100% 0, calc(100% - 20px) 100%, 0 100%); }
#dialogue .speaker { ${DISPLAY} font-size: 24px; color: #ffd08a; }
#dialogue .text { font-size: 20px; margin: 6px 0 10px; min-height: 2.7em; }
#dialogue .keys { display: flex; gap: 26px; justify-content: flex-end; }

/* ---- bottom right: speed, and the state of the car beside it; the car radio's display sits above (src/audio/panel.ts) */
#dial { position: absolute; right: 22px; bottom: 16px; width: 250px; height: 142px; z-index: 0; pointer-events: none; text-shadow: 0 2px 6px rgba(0,0,0,.7); }
#dial::before { inset: -70px -22px -16px -260px; background: radial-gradient(ellipse at 100% 100%, rgba(6,9,13,.72), transparent 70%); }
#hud.arcade:not(.in-world):not(.with-dial) #dial { display: none; }
#dial .ladder { display: flex; align-items: flex-end; gap: 3px; height: 50px; transform: skewX(-16deg); }
#dial .ladder i { flex: 1; background: #fff; opacity: .2; }
#dial .ladder i.on { opacity: 1; }
#dial .ladder i.hot { background: #ff7a1a; opacity: .4; }
#dial .ladder i.hot.on { opacity: 1; }
#dial .read { position: absolute; left: 0; right: 0; bottom: 0; display: flex; align-items: baseline; justify-content: flex-end; ${DISPLAY} }
#dial .kmh { font-size: 104px; line-height: .8; font-weight: 800; }
#dial small { font-size: 20px; margin-left: 8px; }
#dial .reverse, #dial .handbrake { position: absolute; left: 0; bottom: 0; font-size: 34px; opacity: 0; }
#dial .handbrake { left: 30px; color: #ff5a46; }
#dial :is(.reverse, .handbrake).on { opacity: 1; }
#dial .reverse { display: none; }
#dial .gear { position: absolute; left: 0; bottom: 44px; font-size: 40px; min-width: 26px; text-align: center; color: #ffd08a; }
#hud:has(#wear:not([hidden])) #damage { display: none !important; } /* the free-roam game shows the state of the car in its own bar */
#ui #wear { position: absolute; z-index: 1; right: 296px; bottom: 20px; width: 170px; font-size: 17px; line-height: 1.1; }
#ui #hud.arcade:not(.in-world):not(.with-dial) #wear { display: none; }
#wear .name { display: block; text-align: right; }
#wear .bar { display: block; height: 9px; margin-top: 6px; background: rgba(255,255,255,.24); transform: skewX(-16deg); overflow: hidden; }
#wear .bar i { display: block; height: 100%; background: #f3f5f7; transform-origin: 0 0; transition: transform .2s; }
#wear.low .bar i { background: #ffc14a; }
#wear.dead .bar i { background: #ff5a46; }
#wear .bar.nitro i { background: #58c8ff; }
#wear.blowing .bar.nitro { box-shadow: 0 0 14px #58c8ff; }
#wear.blowing .bar.nitro i { background: #d8f4ff; }
#wear.blowing + #dial .kmh { color: #bfeaff; }

/* ---- above the radar while the police are out */
#pursuit-panel { position: absolute; left: 18px; bottom: 246px; width: 240px; font-size: 16px; line-height: 1.25; }
#pursuit-panel .title { ${DISPLAY} font-size: 21px; }
#pursuit-panel .bar { height: 6px; margin: 7px 0; background: rgba(255,255,255,.24); transform: skewX(-16deg); overflow: hidden; }
#pursuit-panel .bar i { display: block; height: 100%; background: #6fa8ff; transform-origin: 0 0; }
#pursuit-panel .ok { color: #9fe0ae; }
#pursuit-panel .bad { color: #ff9a7a; }
#ui #pursuit-panel .note { font-size: 16px; margin-top: 5px; opacity: 1; }
#hud.arcade:not(.in-world) #pursuit-panel { display: none; }

/* ---- lists: shop, bag, garage, the end of a race */
#ui #hud #menu { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(620px, 92%); max-height: 84%; box-sizing: border-box; padding: 22px 0 18px; background: linear-gradient(180deg, rgba(6,9,13,.95), rgba(6,9,13,.84)); clip-path: polygon(26px 0, 100% 0, calc(100% - 26px) 100%, 0 100%); display: flex; flex-direction: column; z-index: 2; }
#menu > * { padding-left: 42px; padding-right: 42px; }
#menu .head { display: flex; justify-content: space-between; align-items: baseline; gap: 20px; }
#menu .head .title { ${DISPLAY} font-size: 34px; text-wrap: balance; }
#menu .balance { ${DISPLAY} font-size: 24px; color: #ffd08a; white-space: nowrap; }
#ui #menu .note { margin: 8px 0 0; font-size: 18px; opacity: .9; }
#menu .rows { margin-top: 14px; padding: 0 20px; overflow: hidden auto; min-height: 0; scrollbar-width: none; }
#menu .row { position: relative; z-index: 0; display: flex; justify-content: space-between; align-items: center; gap: 18px; padding: 8px 22px; pointer-events: auto; cursor: pointer; }
#menu .row.on { color: #0b0e13; text-shadow: none; }
#menu .row.on::before { content: ''; position: absolute; inset: 1px 6px; z-index: -1; background: #ff7a1a; transform: skewX(-16deg); }
#menu .row.off .what, #menu .row.off .price { opacity: .55; }
#menu .row.off.on .what, #menu .row.off.on .price { opacity: .75; }
#menu .label { ${DISPLAY} font-size: 22px; line-height: 1.15; }
#menu .owned { margin-left: 10px; font-size: 17px; opacity: .8; }
#menu .detail { font-size: 16px; opacity: .85; }
#menu .row.on .detail { opacity: 1; }
#menu .right { text-align: right; flex: none; }
#menu .price { ${DISPLAY} font-size: 21px; }
#menu .price.gain { color: #9fe08a; }
#menu .reason { font-size: 16px; color: #ffb4a8; }
#menu .row.on :is(.price.gain, .reason) { color: inherit; }
#menu .keys { display: flex; gap: 26px; justify-content: flex-end; margin-top: 14px; }
#menu[data-menu="race-result"] .balance { display: none; }
#ui #menu .note ol { margin: 10px 0 0; padding: 0; list-style: none; counter-reset: place; }
#ui #menu .note li { counter-increment: place; display: flex; gap: 14px; padding: 4px 12px; font-size: 20px; white-space: pre; background: rgba(255,255,255,.06); margin-top: 2px; }
#ui #menu .note li::before { content: counter(place) '.'; width: 1.6em; opacity: .7; }
#ui #menu .note li.me { background: #ff7a1a; color: #14171c; font-weight: 800; }
/* the car stands while the result is read: no speed, no gear behind the plate */
body:has(#menu[data-menu="race-result"]:not([hidden])) #dial { visibility: hidden; }
/* the radio's display is one line while a list or a race is on the screen */
body:has(#menu:not([hidden])) #radio, body:has(#arcade.race:not([hidden])) #radio { width: 230px; bottom: 176px; padding: 4px 6px; }
body:has(#menu:not([hidden])) #radio :is(.station, .bars, .foot), body:has(#arcade.race:not([hidden])) #radio :is(.station, .bars, .foot) { display: none; }
#menu[data-menu="race-result"] .title b { display: block; font-size: 84px; line-height: .95; color: #ff7a1a; animation: slam .3s ease-out; }
#menu[data-menu="race-result"] .title small { font-size: 28px; }

/* ---- sitting by the fire: only what one asks for */
#ui #hud.quiet > :not(#menu, #toasts, #arcade, #dialogue), body:has(#hud.quiet) #radio { visibility: hidden; }

/* ---- a race or a job: the hint waits until it is over */
#hud.arcade #hint { display: none !important; }
#hud.arcade #effect { visibility: hidden; }
#arcade { position: absolute; inset: 0; }
#arcade .cover { position: absolute; inset: 0; background: #07090d; opacity: 0; }
#ui #hud #arcade-head { position: absolute; left: 0; top: 18px; max-width: 348px; box-sizing: border-box; ${STRIP} padding-left: 18px; }
#arcade-head .title { ${DISPLAY} font-size: 22px; }
#arcade-head .rule { margin-top: 5px; }
#arcade-head .tries { display: flex; gap: 6px; margin-top: 8px; }
#arcade-head .tries:empty { display: none; }
#arcade-head .tries i { width: 12px; height: 16px; background: #ffd08a; transform: skewX(-16deg); }
#arcade-head .tries i.used { background: rgba(255,255,255,.24); }
#ui #hud #arcade-bars { position: absolute; left: 0; bottom: 32px; display: grid; gap: 7px; width: 340px; box-sizing: border-box; ${STRIP} padding-left: 18px; }
#ui #hud #arcade-bars:empty { display: none; }
#arcade-bars .bar-row { display: grid; grid-template-columns: 60px 1fr 84px; gap: 10px; align-items: center; font-size: 16px; }
#arcade-bars .track { position: relative; height: 8px; background: rgba(255,255,255,.24); transform: skewX(-16deg); overflow: hidden; }
#arcade-bars .track div { position: absolute; inset: 0; background: #f3f5f7; transform: scaleX(0); transform-origin: 0 0; }
#arcade-bars .signed .track::after { content: ''; position: absolute; left: calc(50% - 1px); top: 0; width: 2px; height: 100%; background: #ff7a1a; }
#arcade-bars .alarm .track div { background: #ff5a46; }
#arcade-bars .alarm em { color: #ff5a46; }
#arcade-bars em { ${DISPLAY} font-size: 20px; white-space: nowrap; }
#arcade .cross { position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; box-sizing: border-box; border: 1.5px solid rgba(255,255,255,.75); box-shadow: 0 0 0 1px rgba(0,0,0,.4); }
#arcade .cross::before, #arcade .cross::after { content: ''; position: absolute; background: #ff7a1a; }
#arcade .cross::before { left: 50%; top: 50%; width: 4px; height: 4px; margin: -2px 0 0 -2px; border-radius: 50%; }
#arcade .cross::after { left: 50%; bottom: -12px; width: 1.5px; height: 10px; margin-left: -.75px; background: rgba(255,255,255,.75); }
#arcade .count { position: absolute; left: 0; right: 0; top: 20%; text-align: center; ${DISPLAY} font-size: 190px; text-shadow: 0 4px 24px rgba(0,0,0,.6); }
#arcade-note { position: absolute; left: 50%; top: 66%; transform: translateX(-50%); font-size: 22px; text-align: center; max-width: 70%; }
#arcade-keys { position: absolute; left: 50%; bottom: 28px; transform: translateX(-50%); display: flex; gap: 20px; font-size: 16px; white-space: nowrap; }

/* in the open world the race stands in one block at the top left; the middle, with the car, stays free */
#hud.in-world #arcade-info { position: absolute; left: 22px; top: 16px; width: 270px; z-index: 0; display: flex; flex-direction: column; gap: 6px; }
#hud.in-world #arcade-info::before { inset: -16px -140px -60px -22px; background: radial-gradient(ellipse at 0 0, rgba(6,9,13,.68), transparent 70%); }
#ui #hud.in-world :is(#arcade-head, #arcade-bars, #arcade-note) { position: static; width: auto; max-width: none; padding: 0; background: none; clip-path: none; transform: none; text-align: left; }
#hud.in-world .race:not(.counting) #arcade-head .rule { display: none; }
#hud.in-world #arcade-note { font-size: 18px; color: #ffd08a; }
#hud.in-world #arcade-bars .bar-row { grid-template-columns: 1fr auto; gap: 3px 10px; align-items: baseline; width: 210px; }
#hud.in-world #arcade-bars em { grid-area: 1 / 2; font-size: 26px; }
#hud.in-world #arcade-bars .track { grid-area: 2 / 1 / 3 / 3; height: 6px; }
#hud.in-world #arcade-bars .bare .track { display: none; }
#hud.in-world #arcade-bars [data-bar="place"] { display: block; }
#hud.in-world #arcade-bars [data-bar="place"] > :not(em) { display: none; }
#hud.in-world #arcade-bars [data-bar="place"] em { display: inline-block; transform-origin: 0 50%; }
#arcade-bars [data-bar="place"] b { font-size: 84px; line-height: .85; }
#arcade-bars [data-bar="place"] small { font-size: 36px; }

@media (max-width: 1180px) { #hud:not(.in-world) #arcade-keys { bottom: 170px; } }
@media (prefers-reduced-motion: reduce) { #hud *, #hud *::before { animation-duration: .01s !important; } }
`;
