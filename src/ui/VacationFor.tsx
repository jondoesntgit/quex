import { useState } from 'react'
import { onVacation, validate, VACATION_BACK } from '../game/reducer'
import { addDays } from '../game/calendar'
import type { Player } from '../game/types'
import { eventId, type Game } from '../app/store'

const dayLabel = (d: string, today: string) =>
  d === today ? 'Today' : d === addDays(today, -1) ? 'Yesterday' : new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })

/** A parent or world admin putting another player on vacation (from today or a few days back), or bringing them back.
 *  Shown on the Party tab; the server checks they may, and stamps who did it. */
export function VacationFor({ game, o }: { game: Game; o: Player }) {
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const today = game.today(o.id)
  const [from, setFrom] = useState(today)
  const by = game.isGuardianOf(o.id) ? 'parent' as const : 'admin' as const
  const away = onVacation(o)
  const go = async (on: boolean) => {
    const ev = { t: 'vacation' as const, id: eventId(), at: game.now().toISOString(), playerId: o.id, on, date: today, by, ...(on && from < today ? { from } : {}) }
    const err = validate(game.state, game.world, ev)
    if (err) return setMsg(err)
    setOpen(false)
    await game.dispatch(ev)
    setMsg(on ? `🏖️ ${o.name} is on vacation: their villages wait for them.` : `${o.name} is back: their tasks start again today.`)
  }
  const earliest = [addDays(today, -VACATION_BACK), o.joined].filter(Boolean).sort().pop()!
  const days: string[] = []
  for (let d = today; d >= earliest; d = addDays(d, -1)) days.push(d)

  return (
    <div style={{ marginTop: 4 }}>
      {away ? (
        <button className="btn" onClick={() => void go(false)}>🏖️ Bring {o.name} back</button>
      ) : open ? (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span>Vacation from</span>
          <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Vacation from">
            {days.map((d) => <option key={d} value={d}>{dayLabel(d, today)}</option>)}
          </select>
          <button className="btn primary" onClick={() => void go(true)}>Put on vacation</button>
          <button className="btn" onClick={() => setOpen(false)}>Cancel</button>
          {from < today && <p className="muted" style={{ margin: '4px 0 0', flexBasis: '100%' }}>
            The nights since then stay as they went; from tonight their villages (in every world) wait for them.
          </p>}
        </div>
      ) : (
        <button className="btn" onClick={() => setOpen(true)}>🏖️ Put on vacation…</button>
      )}
      {msg && <p className="muted" style={{ margin: '4px 0 0' }}>{msg}</p>}
    </div>
  )
}
