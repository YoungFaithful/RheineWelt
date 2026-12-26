// node tools/assets/vegetation-viewer/bare.mjs <port of the game's dev server>
// Writes public/vegetation/textures/impostors_twigs.webp and _n: the leafy pictures with the rows of the broadleaf trees drawn bare,
// their twigs with true coverage (switch plantVariety). impostors_bare.webp, for the game without that switch, stays as it is.
// Needs ImageMagick (magick).
import { chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const tex = new URL('../../../public/vegetation/textures/', import.meta.url).pathname, dir = mkdtempSync(join(tmpdir(), 'bare-'))
const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage()
page.on('pageerror', (e) => console.error(String(e)))
await page.goto(`http://127.0.0.1:${process.argv[2] ?? 5173}/tools/assets/vegetation-viewer/bare.html?on=plantVariety`)
await page.waitForFunction(() => window.ready)
const { rows, width, cell } = await page.evaluate(() => window.bake())
await browser.close()
for (const [part, from, to] of [['color', 'impostors.webp', 'impostors_twigs.webp'], ['normal', 'impostors_n.webp', 'impostors_twigs_n.webp']]) {
  const args = [join(tex, from)]
  for (const r of rows) {
    const f = join(dir, `${part}${r.row}.rgba`)
    writeFileSync(f, Buffer.from(r[part], 'base64'))
    args.push('(', '-size', `${width}x${cell}`, '-depth', '8', f, ')', '-geometry', `+0+${r.row * cell}`, '-compose', 'copy', '-composite')
  }
  execFileSync('magick', [...args, '-quality', '86', '-define', 'webp:exact=true', '-define', 'webp:alpha-quality=95', join(tex, to)])
}
console.log(rows.map((r) => r.row).sort((a, b) => a - b).join(' '))
