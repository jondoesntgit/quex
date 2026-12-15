// Phone-sized: the to-do list (drag one onto a day), recurring tasks, a habit's weekdays, the weekly goal, Back.
import { chromium, devices } from 'playwright'
const out = process.argv[2] ?? '.'
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const ctx = await browser.newContext({ ...devices['iPhone 13'] })
const page = await ctx.newPage()
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
await page.goto(process.env.APP_URL ?? 'http://localhost:5199/game/')
await page.evaluate(() => localStorage.clear()); await page.reload()
await page.waitForSelector('text=Choose where to settle', { timeout: 60000 })
await page.fill('input[type=text]', 'Tess')
await page.click('text=Choose where to settle')
await page.waitForSelector('.placebar')
const box = await page.locator('.map').boundingBox()
const cx = box.x + box.width / 2, cy = box.y + box.height / 2
for (let r = 0; r <= 300; r += 30) { let ok = false; for (let a = 0; a < 6; a++) { await page.mouse.click(cx + r * Math.cos(a), cy + r * 0.5 * Math.sin(a)); await page.waitForTimeout(100); if ((await page.locator('.placebar').innerText()).includes('Settle here')) { ok = true; break } } if (ok) break }
await page.click('.placebar >> text=Found village')
await page.waitForTimeout(1200)
for (let k = 0; k < 3; k++) { const b = page.locator('.card .btn.primary').first(); if (await b.count()) await b.click({ force: true }).catch(() => {}); await page.waitForTimeout(300) }
const shot = (n) => page.screenshot({ path: `${out}/fl-${n}.png` })
await page.click('.sheet-handle') // full height
// to-do list
await page.click('text=📝 To-do list')
for (const [t, sz, pr] of [['Fix the gate', 'small', '3'], ['Call the plumber', 'small', '1'], ['Write report', 'big', '2'], ['Paint the shed', 'small', '2'], ['Book flights', 'small', '2']]) {
  await page.fill('.todo-add input', t); await page.selectOption('.todo-add select >> nth=0', sz); await page.selectOption('.todo-add select >> nth=1', pr); await page.click('.todo-add .btn')
}
// drag "Paint the shed" onto the 3rd calendar day
const grip = page.locator('.todo-row:has-text("Paint the shed") .grip'); await grip.scrollIntoViewIfNeeded()
const g2 = await grip.boundingBox()
await page.mouse.move(g2.x + 5, g2.y + 5); await page.mouse.down()
// drag up to the panel's top edge until the calendar day scrolls into view
const top = (await page.locator('.sheet-body').boundingBox()).y
for (let k = 0; k < 60; k++) { await page.mouse.move(g2.x + 40, top + 20 + (k % 2)); await page.waitForTimeout(16); const b = await page.locator('.todo-day').nth(2).boundingBox(); if (b && b.y > top + 60) break }
await page.mouse.move(g2.x + 40, top + 120, { steps: 3 }); await page.waitForTimeout(100)
const d = await page.locator('.todo-day').nth(2).boundingBox()
await page.mouse.move(d.x + 20, d.y + 20, { steps: 8 })
await page.mouse.up()
await page.waitForTimeout(200)
console.log('pinned:', await page.locator('.todo-day').nth(2).innerText())
await page.locator('.sheet-body').evaluate((b) => b.scrollTo(0, 0)); await shot('todos')
await page.click('.page-head .back')
// slots now show to-dos
const ph = await page.locator('.slot input').evaluateAll((xs) => xs.map((x) => x.placeholder))
console.log('slot placeholders:', ph)
// tick the first small slot (plumber, high priority) full -> done
await page.locator('.slot').nth(3).locator('button[title=full]').click(); await page.waitForTimeout(300)
console.log('slot 3 value after tick:', await page.locator('.slot input').nth(3).inputValue())
console.log('open todos:', await page.evaluate(() => JSON.parse(localStorage.getItem('quex:meta:v1')).todos.filter((t) => !t.done).map((t) => t.text)))
// recurring task
await page.click('text=↻ Recurring')
await page.fill('.habit-form input[type=text]', 'Make supper'); await page.selectOption('.habit-form select >> nth=1', 'day'); await page.click('.habit-form .btn.primary')
await page.click('text=+ Add a recurring task')
await page.fill('.habit-form input[type=text]', 'Family budget'); await page.selectOption('.habit-form select >> nth=0', 'medium'); await page.selectOption('.habit-form select >> nth=1', 'month')
await page.click('.habit-form .btn.primary')
await shot('repeats')
console.log('repeats page:', (await page.locator('.sheet-body').innerText()).replace(/\s+/g, ' ').slice(0, 300))
await page.goBack(); await page.waitForTimeout(300)
console.log('back to today via Back:', await page.locator('.slot').count())
// custom habit on chosen days
await page.click('button:has-text("✎ Drink water")')
for (const dd of ['Sun', 'Tue', 'Thu', 'Sat']) await page.click(`.habit-form .daypick button:has-text("${dd}")`)
await page.click('.habit-form .btn.primary'); await page.waitForTimeout(300)
console.log('habits:', (await page.locator('.habit').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')))
// weekly goal
await page.click('text=Pick a weekly goal'); await page.click('.goal-pick:has-text("Write")'); await page.selectOption('.goal-card select', '2'); await page.click('.goal-card .btn.primary')
await page.waitForTimeout(300)
await page.click('.goal-card label:has-text("Done today") input'); await page.waitForTimeout(300)
console.log('goal:', (await page.locator('.goal-card').innerText()).replace(/\s+/g, ' '))
await page.locator('.goal-card').scrollIntoViewIfNeeded(); await shot('today')
console.log('errors', errors.slice(0, 5))
await browser.close()
