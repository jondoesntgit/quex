// Look at something on the map, offline: found a village, set the scene up, centre and zoom on a hex, and save
// crops round it (several frames, for animations). For checking art and animations by eye.
//
//   VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npx vite --port 5199 &     (the offline build: nothing touches the live database)
//   node e2e/look.mjs --out /tmp/shots [--setup scene.js] [--at dc,dr] [--zoom 3] [--frames 3] [--gap 600] [--size 3]
//                     [--seed nomad-look] [--desktop] [--full]
//
//   --setup   a JS file evaluated in the page as the body of `(g, v, p) => { ... }` (g = the Game, v = your village,
//             p = your player), after founding. Push buildings, set goods, levels... It may return { col, row } to look
//             at; otherwise --at is an offset (columns, rows) from the village hex (default 0,0).
//             The map redraws after it (state.version is bumped for you).
//   --zoom    a map zoom level (the map snaps to its nearest step; 2-4 are close-ups)
//   --size    the crop's half-width in hexes (default 3); --full saves the whole screen instead
//   --frames / --gap   how many shots, and ms between them (animations: compare the frames)
//   --seed    the world (a seed starting `nomad-` makes a nomad world; default: the normal test world)
// Prints the hex it looked at, the files written, and any page errors (exit 1 if there were errors).
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1] }
const flag = (k) => process.argv.includes(`--${k}`)
const out = arg('out', '.'), url = arg('url', 'http://localhost:5199/game/')
const zoom = Number(arg('zoom', 3)), frames = Number(arg('frames', 1)), gap = Number(arg('gap', 600)), size = Number(arg('size', 3))
const seed = arg('seed', null)
const setup = arg('setup', null) ? readFileSync(arg('setup'), 'utf8') : ''
const [dc, dr] = (arg('at', '0,0')).split(',').map(Number)
mkdirSync(out, { recursive: true })

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const page = await browser.newPage(flag('desktop') ? { viewport: { width: 1280, height: 800 } } : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true })
page.setDefaultTimeout(10000)
const errors = []
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })

// a fresh offline game in its own world
await page.goto(seed ? `${url}?seed=${encodeURIComponent(seed)}` : url)
await page.evaluate(() => localStorage.clear())
await page.goto(seed ? `${url}?seed=${encodeURIComponent(seed)}` : url)
await page.getByPlaceholder('Your name').waitFor({ timeout: 20000 })
await page.getByPlaceholder('Your name').fill('Looker')
await page.getByText('Choose where to settle').click()
await page.waitForTimeout(1200)
const found = page.locator('button', { hasText: /Found village|Draw up the wagons/ })
const map = await page.locator('.map').boundingBox()
let settled = false
for (const [fx, fy] of [[0.5, 0.4], [0.33, 0.41], [0.45, 0.35], [0.55, 0.5], [0.4, 0.6], [0.3, 0.3], [0.6, 0.3], [0.5, 0.65], [0.7, 0.45]]) {
  await page.mouse.click(map.x + map.width * fx, map.y + map.height * fy)
  await page.waitForTimeout(400)
  if (await found.first().isEnabled().catch(() => false)) { settled = true; break }
}
if (!settled) { console.log('could not find a spot to settle'); await browser.close(); process.exit(1) }
await found.first().click({ force: true })
await page.waitForTimeout(2000)
// the What's new window may be up: close it
await page.locator('.whatsnew button[aria-label=close]').click({ timeout: 1500 }).catch(() => {})

// the scene, then the camera: collapse the sheet so the map is clear, zoom, centre on the hex
const at = await page.evaluate(({ setup, dc, dr }) => {
  const g = window.quexGame
  const p = g.state.players[g.meta.activePlayer], v = g.state.villages[p.villageId]
  const fn = new Function('g', 'v', 'p', setup)
  const r = setup ? fn(g, v, p) : null
  g.state.version++
  g.emit()
  return r && typeof r.col === 'number' ? { col: r.col, row: r.row } : { col: v.col + dc, row: v.row + dr }
}, { setup, dc, dr })
const sheet = async () => (await page.locator('.sheet').getAttribute('class')) ?? ''
if (!/peek/.test(await sheet())) await page.locator('.tab.on').click().catch(() => {})
await page.waitForTimeout(300)
await page.evaluate(({ at, zoom }) => { window.quexView.setZoom(zoom); window.quexView.centreOn(at.col, at.row, 0, 0.4) }, { at, zoom })
await page.waitForTimeout(800)

const files = []
for (let k = 0; k < frames; k++) {
  if (k) await page.waitForTimeout(gap)
  const box = await page.locator('.map').boundingBox()
  const c = await page.evaluate(({ at }) => window.quexView.screenOf(at.col, at.row), { at })
  const half = c.hex * size
  const clip = flag('full') ? undefined : {
    x: Math.max(0, box.x + c.x - half), y: Math.max(0, box.y + c.y - half * 0.8),
    width: Math.min(half * 2, box.width), height: Math.min(half * 1.6, box.height),
  }
  const f = `${out}/look-${String(k + 1).padStart(2, '0')}.png`
  await page.screenshot({ path: f, ...(clip ? { clip } : {}) })
  files.push(f)
}
console.log(JSON.stringify({ at, files, errors }, null, 1))
await browser.close()
process.exit(errors.length ? 1 : 0)
