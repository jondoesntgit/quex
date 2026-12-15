/** What's new: the changelog (app/news.ts). It opens by itself once after an update that the player hasn't seen
 *  (after any newcomers' note and the morning report), and any time from How to play. */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Game } from '../app/store'
import { NEWS, newsId, type NewsEntry } from '../app/news'
import { siteLink } from '../app/site'
import type { Player, Village } from '../game/types'
import { arrivalPending } from './Arrivals'
import { closeNotice, hadNotice, markNotice, onScreen, useNoticeClosed } from './notices'
import { useBack } from './back'

/** An update stays news this long: a player back after a long break isn't greeted by an old list. */
const NEWS_DAYS = 14

const dateLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })

/** The newest earlier update this player has had (on any device), if any. */
function lastHad(v: Village): string | null {
  return NEWS.slice(1).find((e) => hadNotice(v, newsId(e)))?.date ?? null
}

export function WhatsNewCard({ since, onClose }: { since?: string | null; onClose: () => void }) {
  useBack(true, onClose)
  const [all, setAll] = useState(false)
  const fresh = since === undefined ? [] : NEWS.filter((e) => !since || e.date > since)
  const list = all ? NEWS : NEWS.slice(0, Math.max(3, fresh.length))
  return createPortal(
    <div className="modal fixed" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card help whatsnew" role="dialog" aria-modal="true" aria-label="What's new">
        <div className="row sticky-head" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>What's new</h2>
          <button className="btn ghost" onClick={onClose} aria-label="close">✕</button>
        </div>
        {list.map((e) => <Entry key={`${e.date} ${e.title}`} e={e} isNew={fresh.includes(e)} />)}
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          {!all && list.length < NEWS.length ? <button className="btn" onClick={() => setAll(true)}>Older updates</button> : <span />}
          <span className="muted">
            <a href={siteLink('/news/')} target="_blank" rel="noopener">Developer notes</a> · <a href={siteLink('/almanac/')} target="_blank" rel="noopener">The Almanac</a>
          </span>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
          <button className="btn primary" onClick={onClose}>Back to the village</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function Entry({ e, isNew }: { e: NewsEntry; isNew: boolean }) {
  return (
    <section className={`news-entry ${isNew ? 'new' : ''}`}>
      <h3>
        {isNew && <span className="news-badge">New</span>} {e.title} <span className="muted news-date">{dateLabel(e.date)}</span>
      </h3>
      <ul>{e.items.map((x, k) => <li key={k}>{x}</li>)}</ul>
      {!!e.fixes?.length && <><h4>Bug fixes</h4><ul>{e.fixes.map((x, k) => <li key={k}>{x}</li>)}</ul></>}
      {e.post && <p><a href={siteLink(`/news/${e.post}/`)} target="_blank" rel="noopener">Read the developer note →</a></p>}
    </section>
  )
}

/** Shown by itself once per update, when nothing else is on screen. */
export function WhatsNewNotice({ game, p }: { game: Game; p: Player }) {
  useNoticeClosed()
  const v: Village | undefined = game.state.villages[p.villageId]
  const [, bump] = useState(0)
  const latest = NEWS[0]
  const id = latest ? newsId(latest) : ''
  const now = game.now()
  const joined = game.meta.joinedOn[p.id]
  const nightPending = !!v?.lastNight && !hadNotice(v, `night:${v.lastNight.date}`)
  const show = !!v && !!latest && !game.guest && (onScreen.has(id) || (
    !hadNotice(v, id)
    // a brand-new player has nothing to compare with
    && !(joined && joined >= latest.date)
    && now.getTime() - Date.parse(`${latest.date}T00:00:00Z`) <= NEWS_DAYS * 86_400_000
    && ![...onScreen].some((x) => x !== id) && !arrivalPending(v, now) && !nightPending
  ))
  useEffect(() => {
    if (!show || !v || onScreen.has(id)) return
    onScreen.add(id)
    markNotice(game, p, v, id)
  }, [show, id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!show) return null
  // what counts as new: since the last update the player saw, else since they joined, at most NEWS_DAYS back
  const floor = joined ?? new Date(now.getTime() - NEWS_DAYS * 86_400_000).toISOString().slice(0, 10)
  const had = lastHad(v!)
  const since = had && had > floor ? had : floor
  return <WhatsNewCard since={since} onClose={() => { closeNotice(id); bump((x) => x + 1) }} />
}
