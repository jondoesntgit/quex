// The site around the game: the landing page, /news/ and /almanac/ load without errors, the landing page forwards
// old game links to /game/, and the Almanac's links all lead somewhere. Saves screenshots; exits 1 on a failure.
//   node e2e/site.mjs [screenshot dir] [url]
import { chromium } from 'playwright'
const out = process.argv[2] ?? '.'
const base = (process.argv[3] ?? process.env.APP_URL ?? 'http://localhost:5199').replace(/\/+$/, '')
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const failed = []
const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) failed.push(what) }

for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
  const page = await browser.newPage({ viewport })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)))
  await page.goto(`${base}/`)
  await page.locator('#latest .update').first().waitFor()
  check(await page.locator('h1').innerText() === 'Your to-do list builds a tiny village.', `${name}: landing page`)
  check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: landing page fits the width`)
  await page.screenshot({ path: `${out}/site-${name}-landing.png`, fullPage: true })
  for (const path of ['/news/', '/news/changelog/', '/news/hello/', '/almanac/', '/almanac/food-and-winter/', '/almanac/buildings/', '/almanac/buildings/field/', '/almanac/goods/grain/']) {
    const r = await page.goto(`${base}${path}`)
    check(r?.ok() && (await page.locator('main h1').count()) === 1, `${name}: ${path}`)
    check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: ${path} fits the width`)
  }
  await page.goto(`${base}/almanac/buildings/field/`)
  await page.screenshot({ path: `${out}/site-${name}-almanac.png`, fullPage: true })
  check(!errors.length, `${name}: no page errors ${errors.join(' | ')}`)
  await page.close()
}

// search (a production build only: Pagefind indexes dist/ after the build)
{
  const page = await browser.newPage()
  if ((await page.request.get(`${base}/pagefind/pagefind-ui.js`)).ok()) {
    await page.goto(`${base}/almanac/`)
    await page.locator('#search input').fill('smokehouse')
    await page.locator('.pagefind-ui__result').first().waitFor({ timeout: 10000 }).catch(() => {})
    check(await page.locator('.pagefind-ui__result a[href*="/almanac/buildings/smokehouse/"]').count() > 0, 'search finds the Smokehouse')
  } else console.log('skip search (no Pagefind index: not a production build)')
  await page.close()
}

// an old shared link (?seed=…&at=…) lands in the game, with its query kept
const page = await browser.newPage()
await page.goto(`${base}/?seed=quex-sandbox&at=3,4`)
await page.waitForURL(/\/game\/\?seed=quex-sandbox&at=3,4$/)
check(true, 'old game link forwards to /game/')

// every link on the Almanac's and the news's pages goes somewhere
const seen = new Set(), queue = ['/almanac/', '/news/']
let broken = 0
while (queue.length) {
  const path = queue.shift()
  if (seen.has(path)) continue
  seen.add(path)
  const r = await page.request.get(`${base}${path}`)
  if (!r.ok()) { broken++; console.log('FAIL broken link', path); continue }
  if (!/^\/(almanac|news)\//.test(path) || path.endsWith('.xml')) continue
  const html = await r.text()
  for (const m of html.matchAll(/href="(\/[^"#]*)/g)) if (!seen.has(m[1]) && !m[1].startsWith('/pagefind')) queue.push(m[1])
}
check(!broken, `links: ${seen.size} pages and files, ${broken} broken`)

await browser.close()
if (failed.length) { console.log(`\n${failed.length} failed`); process.exit(1) }
