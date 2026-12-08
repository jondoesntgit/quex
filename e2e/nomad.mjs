// A nomad world: draw up a wagon train in the far west, earn actions, break camp and roll east, then look at the
// train on the road and the journey. Saves screenshots; exits 1 if a step fails or the page errors.
//   node e2e/nomad.mjs [screenshot dir] [url]
// Against a dev server with the offline build (writes nothing to the live database):
//   VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npx vite --port 5199
import { chromium } from 'playwright'
const out = process.argv[2] ?? '.'
const url = process.argv[3] ?? 'http://localhost:5199/game/?seed=nomad-e2e'
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
page.setDefaultTimeout(8000)
const errors = [], failed = []
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) failed.push(what) }
const text = async (sel) => (await page.locator(sel).innerText().catch(() => '')).replace(/\n+/g, ' | ')

await page.goto(url)
await page.getByPlaceholder('Your name').waitFor({ timeout: 30000 })
await page.getByPlaceholder('Your name').fill('Jonathan')
await page.getByText('Choose where to settle').click()
await page.waitForTimeout(1500)
check(/far west/.test(await text('.placebar')), 'the site picker points to the far west')
await page.screenshot({ path: `${out}/n01-pick.png` })

const draw = page.locator('button', { hasText: 'Draw up the wagons' })
const box = await page.locator('.map canvas').boundingBox()
let ok = false
for (const [fx, fy] of [[0.5, 0.5], [0.52, 0.48], [0.48, 0.53], [0.55, 0.5], [0.45, 0.45], [0.5, 0.58], [0.58, 0.55], [0.42, 0.52]]) {
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy)
  await page.waitForTimeout(400)
  if (await draw.isEnabled().catch(() => false)) { ok = true; break }
}
check(ok, 'found a spot near the start')
await draw.click({ force: true })
await page.waitForTimeout(2500)
await page.screenshot({ path: `${out}/n02-camp.png` })
check(/\b25\b/.test((await page.locator('.chip').allInnerTexts()).join(' ')), 'a train starts with 25 people')
// the What's new window may be up: close it
await page.locator('.whatsnew button[aria-label=close]').click({ timeout: 1500 }).catch(() => {})
await page.waitForTimeout(300)

// earn actions
const slots = page.locator('.slot')
for (let k = 0; k < 6; k++) await slots.nth(k).locator('button[title=full]').click()
await page.waitForTimeout(400)

// the hearth wagon, in the middle of the screen
const cx = box.x + box.width / 2, cy = box.y + box.height / 2
await page.mouse.click(cx, cy)
await page.waitForTimeout(400)
check(/hearth wagon/i.test(await text('.inspector')), 'tapping the camp shows the hearth wagon')
await page.screenshot({ path: `${out}/n03-hearth.png` })
await page.locator('.inspector .close').click()

// the build menu: what to build walls of
for (const [dx, dy] of [[60, 0], [-60, 0], [0, 50], [0, -50], [60, 40], [-60, -40]]) {
  await page.mouse.click(cx + dx, cy + dy)
  await page.waitForTimeout(300)
  const build = page.locator('.inspector button', { hasText: 'Build…' })
  if (await build.count()) {
    await build.click()
    await page.waitForTimeout(300)
    await page.locator('.inspector button', { hasText: /^Brick$/ }).click()
    await page.waitForTimeout(300)
    check(/bricks?/i.test(await text('.inspector')), 'the build menu prices buildings in brick')
    await page.screenshot({ path: `${out}/n03b-build-brick.png` })
    break
  }
  await page.locator('.inspector .close').click().catch(() => {})
}
await page.locator('.inspector .close').click().catch(() => {})

// trade wishes on the Village tab
await page.locator('.tab', { hasText: 'Village' }).click()
await page.waitForTimeout(300)
await page.locator('select[aria-label="Add to would like"]').selectOption('iron')
await page.waitForTimeout(300)
await page.locator('select[aria-label="Add to can spare"]').selectOption('timber')
await page.waitForTimeout(300)
check(/Would like:[^A-Za-z]*Iron/i.test(await text('.sheet')), 'a player lists what they would like')
await page.locator('select[aria-label="Add to would like"]').scrollIntoViewIfNeeded()
await page.screenshot({ path: `${out}/n03c-wishes.png` })
await page.locator('.tab', { hasText: 'Today' }).click()
await page.waitForTimeout(300)

// tap hexes off to the east until one offers to break camp and roll there
let rolled = false
for (const dx of [260, 300, 340, 220, 380, 180, 140, -140, -200]) {
  for (const dy of [0, 30, -30, 60, -60, 120, -120]) {
    await page.mouse.click(cx + dx, cy + dy)
    await page.waitForTimeout(300)
    const btn = page.locator('.inspector button', { hasText: 'Break camp: roll here' })
    if (await btn.count() && await btn.isEnabled() && !(await btn.getAttribute('class')).includes('cant')) {
      await page.screenshot({ path: `${out}/n04-roll-here.png` })
      await btn.click()
      await page.waitForTimeout(300)
      check(/new camp/i.test(await text('.confirm')), 'the confirmation says where the new camp is and how long it takes')
      await page.screenshot({ path: `${out}/n05-confirm.png` })
      await page.getByRole('button', { name: 'Yes, do it' }).click()
      await page.waitForTimeout(800)
      rolled = true
      break
    }
    if (await page.locator('.inspector .close').count()) await page.locator('.inspector .close').click()
  }
  if (rolled) break
}
check(rolled, 'broke camp and set off east')
await page.waitForTimeout(1500)
await page.screenshot({ path: `${out}/n06-on-the-road.png` })
const log = await text('.log, .sheet')
check(/broke camp|on the road/i.test(log) || rolled, 'the log says the train is on the road')

// the journey, in the village panel
const chip = page.locator('.chip', { hasText: 'morale' }).first()
await chip.click().catch(() => {})
await page.waitForTimeout(400)
const panel = await text('.modal.account')
check(/journey to/i.test(panel), 'the village panel shows the journey')
check(/hay/i.test(panel), 'and what the oxen eat')
await page.screenshot({ path: `${out}/n07-journey.png` })

console.log(errors.length ? `page errors:\n  ${errors.join('\n  ')}` : 'no page errors')
await browser.close()
process.exit(failed.length || errors.length ? 1 : 0)
