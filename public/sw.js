/* Quex service worker: keeps the game playable with no connection.
 * - The game's page (/game/): network first, falling back to the cached copy when offline.
 * - The rest of the site (the landing page, /news/, /almanac/): straight to the network, so the game is never
 *   served in their place.
 * - The art's JSON (sprite sheets' frame lists and the hash of their image): network first, so new art shows up
 *   at once (their images are fetched by that hash, so they stay cache first).
 * - Built files (/assets/*, hashed names), tile art, icons, fonts: cache first.
 * - Everything else (Supabase API, realtime) goes straight to the network.
 * Bump VERSION to drop old caches. */
const VERSION = 'quex-v4'
const GAME = '/game/'
const STATIC = /^\/(assets|art|icons)\/|\.(woff2?|ttf|png|svg|webmanifest)$/

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll([GAME, '/manifest.webmanifest'])).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  if (req.mode === 'navigate') {
    // the landing page: when offline, the game (home-screen apps installed before the game moved open "/")
    if (url.pathname === '/') { e.respondWith(fetch(req).catch(() => caches.match(GAME).then((r) => r || Response.error()))); return }
    if (url.pathname !== GAME && url.pathname !== '/game' && url.pathname !== '/game/index.html') return
    // the game's page: fresh when online, cached when not
    e.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone()
        if (res.status === 200 && !res.redirected) caches.open(VERSION).then((c) => c.put(GAME, copy))
        return res
      }).catch(() => caches.match(GAME).then((r) => r || caches.match(req))),
    )
    return
  }

  if (/^\/art\/.*\.json$/.test(url.pathname)) {
    e.respondWith(
      fetch(req).then((res) => {
        if (res.status === 200 && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)) }
        return res
      }).catch(() => caches.match(req).then((r) => r || Response.error())),
    )
    return
  }

  if (STATIC.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        // only keep complete, ordinary responses (never partial or opaque ones)
        if (res.status === 200 && res.type === 'basic') { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)) }
        return res
      })),
    )
  }
})
