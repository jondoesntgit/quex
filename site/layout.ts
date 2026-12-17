/** The page shell shared by /news/, /almanac/ and the standalone pages (/privacy/, /support/): header, optional
 *  sidebar, footer. */
import { esc } from './md'

export interface PageOpts {
  /** the page's path on the site, e.g. /almanac/buildings/field/ */
  path: string
  title: string
  description?: string
  section: 'news' | 'almanac' | 'page'
  body: string
  sidebar?: string
  /** the site's address (for link previews and the feed); '' leaves links relative */
  site: string
}

export function page(o: PageOpts): string {
  const full = o.path === '/news/' ? 'News · Quex' : o.path === '/almanac/' ? 'The Almanac · Quex' : `${o.title} · Quex`
  const desc = o.description ?? (o.section === 'almanac' ? 'The Quex Almanac: how the game works.' : 'News and developer notes from Quex.')
  const nav = (href: string, label: string, on: boolean) => `<a href="${href}"${on ? ' aria-current="page"' : ''}>${label}</a>`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(full)}</title>
<meta name="description" content="${esc(desc)}" />
<meta name="theme-color" content="#141424" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="stylesheet" href="/site.css" />
<link rel="alternate" type="application/rss+xml" title="Quex news" href="/news/feed.xml" />
<meta property="og:type" content="${o.section === 'news' && o.path !== '/news/' ? 'article' : 'website'}" />
<meta property="og:site_name" content="Quex" />
<meta property="og:title" content="${esc(o.title)}" />
<meta property="og:description" content="${esc(desc)}" />
<meta property="og:url" content="${o.site}${o.path}" />
<meta property="og:image" content="${o.site}/og.png" />
<meta name="twitter:card" content="summary_large_image" />
${o.sidebar ? '<link rel="stylesheet" href="/pagefind/pagefind-ui.css" />' : ''}
</head>
<body class="site">
<header class="site-head">
  <a class="logo" href="/">QUEX</a>
  <nav>${nav('/news/', 'News', o.section === 'news')}${nav('/almanac/', 'Almanac', o.section === 'almanac')}</nav>
  <a class="play" href="/game/">Play</a>
</header>
<div class="site-wrap${o.sidebar ? ' with-side' : ''}">
${o.sidebar ? `<aside class="side">${o.sidebar}</aside>\n<script>if (matchMedia('(min-width: 761px)').matches) document.querySelector('.side-nav')?.setAttribute('open', '')</script>` : ''}
<main${o.path === '/404.html' ? '' : ' data-pagefind-body'}>
${o.body}
</main>
</div>
<footer class="site-foot">
  <a href="/">Quex</a> · <a href="/game/">Play</a> · <a href="/news/">News</a> · <a href="/almanac/">The Almanac</a> · <a href="/news/feed.xml">RSS</a> · <a href="/support/">Support</a> · <a href="/privacy/">Privacy</a>
</footer>
${o.sidebar ? SEARCH : ''}
${o.body.includes('class="mermaid"') ? MERMAID : ''}
</body>
</html>
`
}

/** Draws the tech trees ({{TREE …}}, pre.mermaid) in the browser, in the site's light or dark colours; building
 *  boxes link to their pages. */
const MERMAID = `<script type="module">
import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs'
const dark = matchMedia('(prefers-color-scheme: dark)').matches
mermaid.initialize({ startOnLoad: false, securityLevel: 'loose', theme: dark ? 'dark' : 'neutral', flowchart: { htmlLabels: true, curve: 'basis' } })
await mermaid.run({ querySelector: 'pre.mermaid' })
</script>`

/** Pagefind's search box (its files are made after the build; without them the box just stays empty). */
const SEARCH = `<script>
(function () {
  var el = document.getElementById('search')
  if (!el) return
  var s = document.createElement('script')
  s.src = '/pagefind/pagefind-ui.js'
  s.onload = function () { new PagefindUI({ element: '#search', showImages: false, resetStyles: false }) }
  s.onerror = function () { el.hidden = true }
  document.body.appendChild(s)
})()
</script>`
