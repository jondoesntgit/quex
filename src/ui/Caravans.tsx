import { useEffect, useState } from 'react'
import { fmtGoods, returnCap, validate } from '../game/reducer'
import type { Caravan, Player } from '../game/types'
import { FOOD, GOOD_LABEL, type Good, type Goods } from '../game/data'
import { weightOf } from '../game/market'
import { fmtLb, perStep, qtyOf, shownStock, stepOf } from '../game/units'
import { eventId, type Game } from '../app/store'
import { Icon } from './Icon'
import { sendAgain, useGame } from './helpers'
import { Market } from './Market'
import { useBack } from './back'

/** How long arrived caravans stay on the page. */
const RECENT_MS = 3 * 86_400_000

/** A time on this device's clock: "3:40 PM", with the weekday when it isn't today. */
export function clockTime(at: Date | string, now: Date): string {
  const d = typeof at === 'string' ? new Date(at) : at
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return time
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1)
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === tomorrow.toDateString()) return `tomorrow ${time}`
  if (d.toDateString() === yesterday.toDateString()) return `yesterday ${time}`
  return `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${time}`
}

/** "1 h 20 min", "45 min", "under a minute" */
export function span(ms: number): string {
  const m = Math.round(ms / 60_000)
  if (m < 1) return 'under a minute'
  const h = Math.floor(m / 60)
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`
}

/** Goods to send home with a neighbour's caravan on its way to you: its crew carries them back, free (no action). */
function SendBack({ game, p, c, onDone }: { game: Game; p: Player; c: Caravan; onDone: () => void }) {
  const v = game.state.villages[p.villageId]
  const [load, setLoad] = useState<Goods>({})
  const cap = returnCap(game.world, game.state, c)
  const used = weightOf(c.back ?? {}) + weightOf(load)
  const goods = (Object.entries(v.goods) as [Good, number][]).filter(([, n]) => n >= 1).sort((a, b) => GOOD_LABEL[a[0]].localeCompare(GOOD_LABEL[b[0]]))
  const step = (g: Good, d: number) => setLoad({ ...load, [g]: Math.max(0, Math.min(Math.floor(v.goods[g] ?? 0), (load[g] ?? 0) + d * stepOf(g))) })
  const ev = { t: 'sendBack' as const, id: 'check', at: game.now().toISOString(), playerId: p.id, caravan: c.id, goods: Object.fromEntries(Object.entries(load).filter(([, n]) => (n ?? 0) > 0)) as Goods }
  const why = validate(game.state, game.world, ev)
  return (
    <div className="sendback" style={{ marginTop: 6 }}>
      <p className="muted" style={{ margin: '2px 0' }}>Their crew carries these home for you: no action needed. Room left: {fmtLb(Math.max(0, cap - used))}.</p>
      {goods.map(([g, n]) => (
        <div key={g} className="row barter-row">
          <span className="barter-label"><Icon name={g} /> <span>{GOOD_LABEL[g]} <span className="muted">×{shownStock(g, n)}{FOOD[g] ? ' rations' : ''}</span><small className="muted">{perStep(g).weight}</small></span></span>
          <span className="row stepper">
            <button className="btn icon" onClick={() => step(g, -1)}>−</button>
            <b className="qty">{qtyOf(g, load[g] ?? 0)}</b>
            <button className="btn icon" disabled={(load[g] ?? 0) + stepOf(g) > Math.floor(n)} onClick={() => step(g, 1)}>+</button>
          </span>
        </div>
      ))}
      <div className="row" style={{ gap: 6, marginTop: 4 }}>
        <button className="btn primary" disabled={!!why} onClick={() => { void game.dispatch({ ...ev, id: eventId() }); onDone() }}>Send these back with them</button>
        <button className="btn ghost" onClick={onDone}>Cancel</button>
        {why && Object.keys(ev.goods).length > 0 && <small className="deal-no">{why}</small>}
      </div>
    </div>
  )
}

/** Every caravan on the world's roads, and the ones that arrived lately. */
export function Caravans({ game, onClose }: { game: Game; onClose: () => void }) {
  useBack(true, onClose)
  useGame(game)
  // keep the countdowns moving
  const [, tick] = useState(0)
  const [backFor, setBackFor] = useState<string | null>(null)
  const [again, setAgain] = useState<{ id: string; msg: string } | null>(null)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(t) }, [])
  const now = game.now()
  const s = game.state
  const name = (id: string, kept?: string) => s.villages[id]?.name ?? kept ?? 'a village since abandoned'
  const me = game.meta.activePlayer ? s.players[game.meta.activePlayer] : undefined
  const mine = new Set(game.meta.localPlayers.map((pid) => s.players[pid]?.villageId).filter(Boolean))
  const road = [...s.caravans].sort((a, b) => a.arriveAt.localeCompare(b.arriveAt))
  const recent = (s.arrived ?? []).filter((c) => now.getTime() - Date.parse(c.arriveAt) < RECENT_MS).reverse()
  /** one tap: the same caravan again (as much of the goods as is in store, provisions packed for you) */
  const repeat = (c: Caravan) => me && c.from === me.villageId && s.villages[c.to] && (
    <div>
      <button className="btn small" style={{ marginTop: 4 }} onClick={async () => setAgain({ id: c.id, msg: (await sendAgain(game, me, c.to, c.goods, c.crew ?? 1)) ?? 'Sent again.' })}>Send again</button>
      {again?.id === c.id && <small className="muted"> {again.msg}</small>}
    </div>
  )
  const who = (c: Caravan) => (
    <>
      <b className={mine.has(c.from) ? 'mine' : ''}>{name(c.from, c.fromName)}</b> → <b className={mine.has(c.to) ? 'mine' : ''}>{name(c.to, c.toName)}</b>
    </>
  )
  return (
    <div className="modal account" onClick={onClose}>
      <div className="card caravans" onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Caravans</h2>
          <button className="btn ghost" onClick={onClose} aria-label="close">✕</button>
        </div>
        {me && <Market game={game} p={me} />}
        <h3>On the road</h3>
        {road.length === 0 && <p className="muted">No caravans on the road right now.</p>}
        <ul className="caravan-list">
          {road.map((c) => (
            <li key={c.id}>
              {who(c)}
              <div className="muted">{fmtGoods(c.goods)}</div>
              <div>Arrives {clockTime(c.arriveAt, now)} <span className="muted">(in {span(Date.parse(c.arriveAt) - now.getTime())})</span></div>
              {c.back && Object.keys(c.back).length > 0 && <div className="muted">Going home with: {fmtGoods(c.back)}</div>}
              {repeat(c)}
              {me && mine.has(c.to) && c.to === me.villageId && c.crew && c.homeAt && s.villages[c.from] && (
                backFor === c.id
                  ? <SendBack game={game} p={me} c={c} onDone={() => setBackFor(null)} />
                  : <button className="btn small" style={{ marginTop: 4 }} onClick={() => setBackFor(c.id)}>Send goods back with them…</button>
              )}
            </li>
          ))}
        </ul>
        <h3>Arrived lately</h3>
        {recent.length === 0 && <p className="muted">None in the last three days.</p>}
        <ul className="caravan-list">
          {recent.map((c) => (
            <li key={c.id}>
              {who(c)}
              <div className="muted">{fmtGoods(c.goods)}</div>
              <div>Arrived {clockTime(c.arriveAt, now)}</div>
              {repeat(c)}
            </li>
          ))}
        </ul>
        <p className="muted" style={{ marginBottom: 0 }}>Times are on this device's clock.</p>
      </div>
    </div>
  )
}
