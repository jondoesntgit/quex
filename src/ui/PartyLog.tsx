import { useEffect, useState } from 'react'
import { JOURNAL, validate, whereNow } from '../game/reducer'
import type { GameEvent, JournalEntry } from '../game/types'
import { eventId, type Game } from '../app/store'
import { useGame } from './helpers'
import { useBack } from './back'

/** When this device last opened the party log, per world (a convenience only: unread pages get a count on the chip). */
const readKey = (seed: string) => `quex:partylog:read:${seed}`
function lastRead(seed: string): string {
  try { return localStorage.getItem(readKey(seed)) ?? '' } catch { return '' }
}
function markRead(seed: string, at: string) {
  try { localStorage.setItem(readKey(seed), at) } catch { /* private window: no count kept */ }
}

/** Pages others wrote since this device last opened the log. */
export function unreadPages(game: Game): number {
  const since = lastRead(game.meta.worldSeed)
  const mine = new Set(game.meta.localPlayers)
  return (game.state.journal ?? []).filter((e) => e.at > since && !mine.has(e.playerId)).length
}

/** "Tue 8 Dec, 3:40 PM" on this device's clock */
function when(at: string) {
  const d = new Date(at)
  return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}

/** The party log: every train's leader writes pages that the whole party reads, in their own voice or in character. */
export function PartyLog({ game, onClose }: { game: Game; onClose: () => void }) {
  useBack(true, onClose)
  useGame(game)
  const s = game.state
  const pid = game.meta.activePlayer
  const p = pid ? s.players[pid] : undefined
  const pages = [...(s.journal ?? [])].reverse()
  const newest = pages[0]?.at
  useEffect(() => { if (newest) markRead(game.meta.worldSeed, newest) }, [newest, game.meta.worldSeed])
  const [title, setTitle] = useState('')
  // the location starts as where the train is; the writer can put anything ("the ford below the old mine")
  const [where, setWhere] = useState('')
  const [text, setText] = useState('')
  const [writing, setWriting] = useState(false)
  const v = p ? s.villages[p.villageId] : undefined
  const here = whereNow(game.world, v, game.now().toISOString())
  const ev: GameEvent | null = p ? { t: 'journal', id: 'check', at: game.now().toISOString(), playerId: p.id, text, ...(title.trim() ? { title } : {}), ...(where.trim() ? { where } : {}) } : null
  const why = ev && !game.guest ? validate(s, game.world, ev) : 'Only players in this world can write here'
  const send = () => {
    if (!ev || why) return
    void game.dispatch({ ...ev, id: eventId() })
    setTitle(''); setText(''); setWriting(false)
  }
  const tear = (e: JournalEntry) => {
    if (!p || !confirm('Tear this page out of the party log? Everyone loses it.')) return
    void game.dispatch({ t: 'unjournal', id: eventId(), at: game.now().toISOString(), playerId: p.id, entry: e.id })
  }
  const nameOf = (e: JournalEntry) => s.players[e.playerId]?.name ?? e.name
  return (
    <div className="modal account" onClick={onClose}>
      <div className="card partylog" onClick={(e) => e.stopPropagation()}>
        <div className="row sticky-head" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Party log</h2>
          <button className="btn ghost" onClick={onClose} aria-label="close">✕</button>
        </div>
        {p && !game.guest && (writing ? (
          <div className="journal-write">
            <label className="journal-field">Location
              <input type="text" placeholder={here ?? undefined} maxLength={JOURNAL.where} value={where} onChange={(e) => setWhere(e.target.value)} />
            </label>
            <label className="journal-field">Title
              <input type="text" maxLength={JOURNAL.title} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="journal-field">Entry
              <textarea rows={7} maxLength={JOURNAL.text} value={text} onChange={(e) => setText(e.target.value)} />
            </label>
            <div className="row" style={{ gap: 6, alignItems: 'center' }}>
              <button className="btn primary" disabled={!!why} onClick={send}>Add to the log</button>
              <button className="btn ghost" onClick={() => setWriting(false)}>Cancel</button>
              <small className="muted">{text.trim().length}/{JOURNAL.text}</small>
              {why && text.trim() && <small className="deal-no">{why}</small>}
            </div>
          </div>
        ) : (
          <button className="btn action" onClick={() => setWriting(true)}>Write a page<small>free: no action needed</small></button>
        ))}
        {pages.length === 0 && <p className="muted">No pages yet.</p>}
        {pages.map((e) => (
          <article key={e.id} className="journal-page">
            {e.title && <h3>{e.title}</h3>}
            <div className="muted journal-when">{when(e.at)}{e.where ? ` · ${e.where}` : ''}</div>
            <p className="journal-text">{e.text}</p>
            <div className="journal-sign">
              — <b>{nameOf(e)}</b>
              {p && e.playerId === p.id && !game.guest && <button className="tear" onClick={() => tear(e)}>tear out</button>}
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}
