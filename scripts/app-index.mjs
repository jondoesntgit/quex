// After `QUEX_APP=1 vite build` (npm run build:app): dist-app/ is what the iOS and Android apps ship. The game
// becomes the app's root page (its files are linked from /, so nothing else moves): Capacitor serves the root
// index.html for any path it has no file for, /game/ included, so a page that redirected there would loop.
// Files only the website needs are left out.
import { renameSync, rmSync } from 'node:fs'

const out = new URL('../dist-app/', import.meta.url)
renameSync(new URL('game/index.html', out), new URL('index.html', out))
rmSync(new URL('game', out), { recursive: true, force: true })
for (const f of ['landing', 'og.png', 'sw.js', '_headers', '_redirects', 'manifest.webmanifest', 'app.json', 'site.css']) {
  rmSync(new URL(f, out), { recursive: true, force: true })
}
console.log('dist-app ready for npx cap sync')
