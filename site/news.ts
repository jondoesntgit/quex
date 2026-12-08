/** News (/news/): developer notes (site/news/*.md, front matter: title, date, summary) and the changelog, which is
 *  the same list the game shows as What's new (src/app/news.ts). Plus an RSS feed of both. */
import { join } from 'node:path'
import { NEWS, type NewsEntry } from '../src/app/news'
import { esc, inline, readDocs, render, type Doc, type Links } from './md'
import type { Out } from './almanac'

const longDate = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

export class News {
  posts: Doc[]
  private links: Links

  constructor(root: string, links: Links) {
    this.links = links
    this.posts = readDocs(join(root, 'site/news')).sort((a, b) => (b.meta.date ?? '').localeCompare(a.meta.date ?? ''))
    for (const p of this.posts) {
      if (!p.meta.title || !/^\d{4}-\d{2}-\d{2}$/.test(p.meta.date ?? '')) throw new Error(`${p.file}: needs a title and a date (YYYY-MM-DD)`)
    }
    for (const e of NEWS) {
      if (e.post && !this.posts.some((p) => p.slug === e.post)) throw new Error(`src/app/news.ts: ${e.date} links to a post "${e.post}" that isn't in site/news/`)
    }
  }

  entry(e: NewsEntry, heading = 'h3') {
    return `<section class="update" id="${e.date}">
<${heading}>${esc(e.title)} <span class="muted date">${longDate(e.date)}</span></${heading}>
<ul>${e.items.map((x) => `<li>${inline(esc(x))}</li>`).join('')}</ul>
${e.fixes?.length ? `<h4>Bug fixes</h4>\n<ul>${e.fixes.map((x) => `<li>${inline(esc(x))}</li>`).join('')}</ul>\n` : ''}${e.post ? `<p><a href="/news/${e.post}/">Read the developer note →</a></p>` : ''}
</section>`
  }

  pages(): Out[] {
    const postList = this.posts.map((p) => `<li><a href="/news/${p.slug}/"><b>${esc(p.meta.title)}</b></a> <span class="muted date">${longDate(p.meta.date)}</span>${p.meta.summary ? `<br />${esc(p.meta.summary)}` : ''}</li>`).join('')
    const index: Out = {
      path: '/news/', title: 'News',
      body: `<h1>News</h1>
<p class="lede">Developer notes on how Quex is made and why the rules are what they are, and a list of every change. <a href="/news/feed.xml">Follow by RSS</a>.</p>
<h2>Developer notes</h2>
<ul class="cards">${postList}</ul>
<h2>Latest changes</h2>
${NEWS.slice(0, 3).map((e) => this.entry(e)).join('\n')}
<p><a href="/news/changelog/">Every change →</a></p>`,
    }
    const changelog: Out = {
      path: '/news/changelog/', title: 'Changelog', description: 'Every change to Quex, newest first.',
      body: `<p class="crumbs"><a href="/news/">News</a></p>
<h1>Changelog</h1>
<p class="lede">Every change players will notice, newest first. The game shows the newest ones as <b>What's new</b>.</p>
${NEWS.map((e) => this.entry(e, 'h2')).join('\n')}`,
    }
    const posts: Out[] = this.posts.map((p) => {
      const updates = NEWS.filter((e) => e.post === p.slug)
      return {
        path: `/news/${p.slug}/`, title: p.meta.title, description: p.meta.summary,
        body: `<p class="crumbs"><a href="/news/">News</a></p>
<article>
<h1>${esc(p.meta.title)}</h1>
<p class="muted date">${longDate(p.meta.date)}${p.meta.author ? ` · ${esc(p.meta.author)}` : ''}</p>
${render(p.body, this.links, p.file)}
</article>
${updates.length ? `<h2>The changes</h2>${updates.map((e) => this.entry(e)).join('\n')}` : ''}`,
      }
    })
    return [index, changelog, ...posts]
  }

  /** RSS 2.0: posts and updates, newest first. */
  feed(site: string): string {
    const base = site || ''
    const items = [
      ...this.posts.map((p) => ({ date: p.meta.date, title: p.meta.title, link: `${base}/news/${p.slug}/`, text: p.meta.summary ?? '' })),
      ...NEWS.map((e) => ({ date: e.date, title: `Update: ${e.title}`, link: `${base}/news/changelog/#${e.date}`, text: [...e.items, ...(e.fixes ?? []).map((x) => `Fixed: ${x}`)].join(' ') })),
    ].sort((a, b) => b.date.localeCompare(a.date))
    const rfc = (d: string) => new Date(`${d}T12:00:00Z`).toUTCString()
    return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0">
<channel>
<title>Quex news</title>
<link>${base}/news/</link>
<description>Developer notes and changes from Quex.</description>
<language>en</language>
${items.map((i) => `<item><title>${esc(i.title)}</title><link>${esc(i.link)}</link><guid>${esc(i.link)}</guid><pubDate>${rfc(i.date)}</pubDate><description>${esc(i.text)}</description></item>`).join('\n')}
</channel>
</rss>
`
  }
}
