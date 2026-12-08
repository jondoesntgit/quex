// After `QUEX_APP=1 vite build` (npm run build:app): dist-app/ is what the iOS and Android apps ship. The game is
// at /game/, so the app's start page just goes there; files only the website needs are left out.
import { rmSync, writeFileSync } from 'node:fs'

const out = new URL('../dist-app/', import.meta.url)
writeFileSync(new URL('index.html', out), `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
<title>Quex</title><style>html,body{margin:0;height:100%;background:#141424}</style>
<script>location.replace('/game/' + location.search + location.hash)</script></head><body></body></html>
`)
for (const f of ['landing', 'og.png', 'sw.js', '_headers', '_redirects', 'manifest.webmanifest', 'app.json', 'site.css']) {
  rmSync(new URL(f, out), { recursive: true, force: true })
}
console.log('dist-app ready for npx cap sync')
