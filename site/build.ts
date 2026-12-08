/** The site around the game: /news/ and /almanac/, as static pages.
 *
 *  `npm run build` runs this after Vite (it writes into dist/), then Pagefind indexes the pages for search.
 *  `npm run dev` serves the same pages from memory (see the site plugin in vite.config.ts): edit a .md file and
 *  reload. Run it by hand with `npx tsx site/build.ts [out dir]`. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import { Almanac } from './almanac'
import { News } from './news'
import { page } from './layout'
import { readDocs, render } from './md'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** Every page: its path on the site (/news/, /news/feed.xml…) → its contents. */
export function renderSite(site = ''): Map<string, string> {
  const almanac = new Almanac(ROOT)
  const news = new News(ROOT, almanac)
  const out = new Map<string, string>()
  for (const p of almanac.pages()) out.set(p.path, page({ ...p, section: 'almanac', site, sidebar: almanac.sidebar(p.path) }))
  for (const p of news.pages()) out.set(p.path, page({ ...p, section: 'news', site }))
  out.set('/news/feed.xml', news.feed(site))
  // standalone pages, site/pages/<slug>.md → /<slug>/ (privacy, support: the app stores link to them)
  for (const d of readDocs(join(ROOT, 'site/pages'))) {
    if (!d.meta.title) throw new Error(`${d.file}: needs a title`)
    const ctx = { link: (n: string) => almanac.link(n), fact: (n: string) => (n === 'UPDATED' ? d.meta.updated : almanac.fact(n)) }
    out.set(`/${d.slug}/`, page({ path: `/${d.slug}/`, title: d.meta.title, description: d.meta.description, section: 'page', site, body: render(d.body, ctx, d.file) }))
  }
  // Cloudflare Pages serves this for any address it has no file for
  out.set('/404.html', page({
    path: '/404.html', title: 'Not found', section: 'news', site,
    body: `<h1>Nothing here</h1>
<p class="lede">That page doesn't exist, or it has moved.</p>
<ul class="cards"><li><a href="/game/"><b>Play Quex</b></a></li><li><a href="/almanac/"><b>The Almanac</b></a>: how the game works</li><li><a href="/news/"><b>News</b></a>: what's changed</li></ul>`,
  }))
  return out
}

/** Where a path is saved: /news/ → news/index.html. */
export const fileFor = (path: string) => (path.endsWith('/') ? `${path.slice(1)}index.html` : path.slice(1))

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? join(ROOT, 'dist'))
  // the address link previews and the feed use: .env.production's, as the game's build uses
  const site = (process.env.VITE_SITE_URL ?? loadEnv('production', ROOT, 'VITE_').VITE_SITE_URL ?? '').replace(/\/+$/, '')
  const pages = renderSite(site)
  for (const [path, html] of pages) {
    const f = join(dir, fileFor(path))
    mkdirSync(dirname(f), { recursive: true })
    writeFileSync(f, html)
  }
  console.log(`site: ${pages.size} pages in ${dir}`)
}
