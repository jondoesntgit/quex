// The landing page's still (public/landing/hero.png): a demo world (demo/raids/<name>.json) with the game's
// panels hidden. Run against the offline dev server:
//   VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npx vite --port 5199
//   node e2e/hero-shot.mjs <out dir> [demo name, default cassie]
import { chromium } from 'playwright'
const out = process.argv[2], demo = process.argv[3] ?? 'cassie'
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(`${process.env.APP_URL ?? 'http://localhost:5199'}/game/?demo=${demo}`)
await page.waitForSelector('.map canvas', { timeout: 30000 })
await page.waitForTimeout(6000)
await page.addStyleTag({ content: 'body > #root .app > :not(.map) { display: none !important } .modal, .confirm-scrim { display:none !important }' })
await page.waitForTimeout(800)
await page.screenshot({ path: `${out}/hero-${demo}.png` })
console.log('errors', errors.slice(0, 3))
await browser.close()
