// Text for the kit's street-name blade and stop panel, drawn on a canvas. The font is Barlow Semi
// Condensed SemiBold (SIL OFL, file fonts/barlow-semi-condensed-latin-600-normal.woff2).
import * as THREE from 'three';
const FONT = '600 {}px "Barlow Semi Condensed"';
export async function loadSignFont(url = '/street/fonts/barlow-semi-condensed-latin-600-normal.woff2') { const f = new FontFace('Barlow Semi Condensed', `url(${url})`, { weight: '600' }); await f.load(); document.fonts.add(f); }
function toTexture(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
/** -> { texture, width }: blade width in metres for a 0.175 m high sign */
export function streetNameTexture(name) {
  const H = 128, c = document.createElement('canvas'), g = c.getContext('2d'); g.font = FONT.replace('{}', 86);
  const w = Math.max(300, Math.ceil(g.measureText(name).width) + 84); c.width = w; c.height = H;
  g.fillStyle = '#14161c'; g.fillRect(0, 0, w, H); g.strokeStyle = g.fillStyle = '#eeeeea'; g.lineWidth = 3.5;
  const m = 8, r = 16; g.beginPath(); g.moveTo(m + r, m); g.lineTo(w - m - r, m); g.arc(w - m, m, r, Math.PI, Math.PI / 2, true); g.lineTo(w - m, H - m - r); g.arc(w - m, H - m, r, 1.5 * Math.PI, Math.PI, true); g.lineTo(m + r, H - m); g.arc(m, H - m, r, 0, -Math.PI / 2, true); g.lineTo(m, m + r); g.arc(m, m, r, Math.PI / 2, 0, true); g.stroke();
  g.font = FONT.replace('{}', 86); g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(name, w / 2, 92);
  return { texture: toTexture(c), width: (w / H) * 0.175 };
}
/** the 0.60 x 0.938 m stop panel: name, platform number, lines [[number, destination], ...] */
export function stopPanelTexture(name, lines = [], platform = '1') {
  const c = document.createElement('canvas'); c.width = 384; c.height = 600; const g = c.getContext('2d'); g.scale(0.64, 0.64);
  g.fillStyle = '#e9eaea'; g.fillRect(0, 0, 600, 938); const disc = (r, f) => { g.fillStyle = f; g.beginPath(); g.arc(190, 190, r, 0, 7); g.fill(); }; disc(150, '#1e8a3c'); disc(118, '#f5d211');
  g.fillStyle = '#1e8a3c'; g.fillRect(126, 121, 33, 138); g.fillRect(221, 121, 33, 138); g.fillRect(126, 174, 128, 33);
  g.fillStyle = '#24507c'; g.fillRect(28, 380, 100, 108); g.fillStyle = '#4a5661'; g.fillRect(136, 380, 436, 108); g.fillStyle = '#eeeeea'; g.textAlign = 'center'; g.font = FONT.replace('{}', 92); g.fillText(platform, 78, 465); g.textAlign = 'left'; g.font = FONT.replace('{}', 66); g.fillText(name, 156, 455, 400);
  lines.slice(0, 5).forEach(([n, d], i) => { g.fillStyle = '#d9c93a'; g.fillRect(28, 520 + i * 78, 112, 58); g.fillStyle = '#17171a'; g.textAlign = 'center'; g.font = FONT.replace('{}', 48); g.fillText(n, 84, 566 + i * 78); g.textAlign = 'left'; g.font = FONT.replace('{}', 42); g.fillText(d, 160, 564 + i * 78, 410); });
  return toTexture(c);
}
/** blade with its own text: replaces the prints part, stretches frame and plate to the text width */
export async function streetBlade(kit, name) {
  const { texture, width } = streetNameTexture(name), g = new THREE.Group(), k = width / 0.7;
  for (const p of await kit.parts('sign-street-blade')) {
    const geo = p.geometry.clone(), P = geo.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i); if (x > 0.12) P.setX(i, x > 0.7 ? x + width - 0.7 : 0.1 + (x - 0.1) * k); }
    let mat = p.material;
    if (mat === kit.materials['street-prints']) { mat = mat.clone(); mat.map = texture; mat.vertexColors = false; const uv = geo.attributes.uv, out = new Float32Array(uv.count * 2); let a = 9, b = -9, c = 9, d = -9; for (let i = 0; i < uv.count; i++) { a = Math.min(a, uv.getX(i)); b = Math.max(b, uv.getX(i)); c = Math.min(c, uv.getY(i)); d = Math.max(d, uv.getY(i)); } for (let i = 0; i < uv.count; i++) { out[2 * i] = (uv.getX(i) - a) / (b - a); out[2 * i + 1] = 1 - (uv.getY(i) - c) / (d - c); } geo.setAttribute('uv', new THREE.BufferAttribute(out, 2)); }
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; g.add(m);
  }
  return g;
}
