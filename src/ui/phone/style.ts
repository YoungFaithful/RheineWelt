// The look of the phone: a dark handset with a small lit screen, as phones were in 2005; no maker's shape, no logo.
// The list menu itself stays as it is (src/ui/menu.ts), it only wears a case while its id begins with "phone".
import { FACE } from '../hud-style';

const HEAVY = `font-family: ${FACE}, 'Arial Narrow', sans-serif; font-weight: 800; font-style: italic; text-transform: uppercase;`;
const PIXEL = `font-family: ui-monospace, Menlo, Consolas, monospace;`;
const P = '#ui #hud #menu[data-menu^="phone"]';
const [LIT, DARK] = ['#a9c98f', '#17230f'];

export const PHONE_CSS = `
#phone-plate { position: absolute; left: 0; top: 43%; z-index: 2; display: flex; align-items: center; gap: 16px; box-sizing: border-box; width: 280px; padding: 10px 30px 11px 20px; color: #fff; pointer-events: none;
  background: linear-gradient(90deg, rgba(6,9,13,.9) 60%, rgba(6,9,13,.7)); clip-path: polygon(0 0, 100% 0, calc(100% - 16px) 100%, 0 100%); font-family: ${FACE}, 'Arial Narrow', sans-serif; }
#phone-plate .title { ${HEAVY} font-size: 22px; line-height: 1; white-space: nowrap; }
#phone-plate .who { font-size: 19px; line-height: 1.2; color: #ffd08a; }
#phone-plate .key { font-size: 16px; line-height: 1.3; opacity: .92; }
#phone-plate kbd { display: inline-block; min-width: 14px; margin-right: 4px; padding: 0 7px 1px; background: #f3f5f7; color: #0b0e13; text-align: center; font: inherit; font-weight: 800; transform: skewX(-12deg); }
#phone-plate .set { position: relative; flex: none; width: 26px; height: 52px; background: #2b323c; border-radius: 6px 6px 9px 9px; box-shadow: inset 0 0 0 1px #59636f; animation: phone-shake .42s linear 2; }
#phone-plate .set::before { content: ''; position: absolute; left: 4px; right: 4px; top: 6px; height: 17px; background: ${LIT}; }
#phone-plate .set::after { content: ''; position: absolute; left: 5px; right: 5px; bottom: 6px; height: 17px; background: repeating-linear-gradient(90deg, #8b96a3 0 4px, transparent 4px 6px); -webkit-mask: repeating-linear-gradient(0deg, #000 0 3px, transparent 3px 5px); mask: repeating-linear-gradient(0deg, #000 0 3px, transparent 3px 5px); }
@keyframes phone-shake { 0%, 66%, 100% { rotate: 0deg; } 8%, 24%, 40%, 56% { rotate: -5deg; } 16%, 32%, 48% { rotate: 5deg; } }
@media (prefers-reduced-motion: reduce) { #phone-plate .set { animation: none; } }

${P} { width: 372px; height: min(620px, 92%); max-height: none; padding: 50px 26px 172px; clip-path: none; border-radius: 34px 34px 46px 46px; text-shadow: none;
  background: linear-gradient(100deg, #333b46, #1c2129 30%, #14181e 75%, #262c35); box-shadow: inset 0 0 0 2px #4a545f, inset 0 0 0 5px #11151a, 0 18px 50px rgba(0,0,0,.6); }
${P}::before { content: ''; position: absolute; left: 50%; top: 22px; width: 74px; height: 6px; margin-left: -37px; border-radius: 3px; background: repeating-linear-gradient(90deg, #05070a 0 4px, #39424d 4px 7px); }
/* the keys: three by four */
${P}::after { content: ''; position: absolute; left: 50%; bottom: 26px; width: 230px; height: 88px; margin-left: -115px; border-radius: 8px;
  background: repeating-linear-gradient(90deg, #aab4bf 0 68px, transparent 68px 81px); opacity: .62; -webkit-mask: repeating-linear-gradient(0deg, #000 0 16px, transparent 16px 24px); mask: repeating-linear-gradient(0deg, #000 0 16px, transparent 16px 24px); }
${P} > * { padding-left: 16px; padding-right: 16px; background: ${LIT}; color: ${DARK}; ${PIXEL} }
${P} .head { padding-top: 12px; padding-bottom: 7px; border-bottom: 2px solid ${DARK}; box-shadow: inset 0 3px 6px rgba(0,0,0,.35); }
${P} .head .title { ${PIXEL} font-size: 20px; font-weight: 700; font-style: normal; line-height: 1.1; }
${P} .balance { display: none; }
${P} .note { margin: 0; padding-top: 12px; padding-bottom: 14px; font-size: 18px; line-height: 1.35; opacity: 1; flex: 1; overflow-wrap: break-word; }
${P} .rows { margin: 0; padding: 6px 6px 8px; flex: 1; }
${P} .note:not([hidden]) + .rows { flex: none; border-top: 2px solid ${DARK}; }
${P} .row { padding: 5px 10px; }
${P} .row.on { color: ${LIT}; }
${P} .row.on::before { inset: 0; background: ${DARK}; transform: none; }
${P} .label { ${PIXEL} font-size: 17px; font-weight: 700; font-style: normal; line-height: 1.2; }
${P} .detail { font-size: 13px; line-height: 1.25; white-space: nowrap; }
${P} .keys { position: absolute; left: 12px; right: 12px; bottom: 124px; margin: 0; padding: 0; justify-content: center; flex-wrap: nowrap; gap: 12px; white-space: nowrap; font: 400 15px/1.4 ${FACE}, 'Arial Narrow', sans-serif; background: none; color: #dfe5ea; }
`;
