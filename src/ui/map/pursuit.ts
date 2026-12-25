// The police on the radar: where they are and look, the circle they search, the last place seen.
import type { PursuitView } from '../../core/events';
import { stickToRim, toPicture, type MapView } from './geometry';

export function drawPursuit(g: CanvasRenderingContext2D, view: MapView, v: PursuitView, rim: number): void {
  const at = (x: number, z: number): { x: number; y: number } => toPicture(view, x, z);
  g.save();
  g.beginPath();
  g.arc(view.ox, view.oy, rim + 13, 0, 7);
  g.clip();
  if (v.search) {
    const p = at(v.search.x, v.search.z);
    g.beginPath();
    g.arc(p.x, p.y, v.search.radius * view.scale, 0, 7);
    g.fillStyle = 'rgba(70,130,255,.16)';
    g.fill();
    g.setLineDash([6, 5]);
    g.strokeStyle = '#7fb0ff';
    g.lineWidth = 1.8;
    g.stroke();
    g.setLineDash([]);
  }
  for (const u of v.units) {
    if (u.kind === 'sky' || u.kind === 'block') continue;
    const p = at(u.x, u.z);
    const reach = (u.kind === 'foot' ? 40 : 60) * view.scale;
    const half = ((u.kind === 'foot' ? 120 : 110) * Math.PI) / 360;
    const up = -Math.PI / 2 + view.up - u.heading;
    g.beginPath();
    g.moveTo(p.x, p.y);
    g.arc(p.x, p.y, reach, up - half, up + half);
    g.closePath();
    g.fillStyle = u.sees ? 'rgba(255,90,60,.28)' : 'rgba(120,170,255,.2)';
    g.fill();
  }
  if (v.last) {
    const p = at(v.last.x, v.last.z);
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(p.x, p.y - 4, 3, 0, 7);
    g.moveTo(p.x, p.y - 1);
    g.lineTo(p.x, p.y + 6);
    g.stroke();
  }
  g.restore();
  for (const u of v.units) {
    const p = stickToRim({ ...at(u.x, u.z) }, { x: view.ox, y: view.oy }, rim);
    g.beginPath();
    if (u.kind === 'block') g.rect(p.x - 7, p.y - 3, 14, 6);
    else g.arc(p.x, p.y, u.kind === 'foot' ? 4.5 : u.kind === 'sky' ? 8 : 6.5, 0, 7);
    g.fillStyle = u.sees ? '#ff5a3c' : u.blue ? '#2f7bff' : '#2c8a55';
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.8;
    g.stroke();
  }
}
