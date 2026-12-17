import { useState } from 'react'
import { fmtGoods, routeProblem, validate } from '../game/reducer'
import type { Player } from '../game/types'
import { eventId, type Game } from '../app/store'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Village → Trade: the weekly caravans that set out by themselves, whether each could go now, and stopping one.
 *  (A new one is set up from the caravan form: "Send this every week".) */
export function Routes({ game, p }: { game: Game; p: Player }) {
  const v = game.state.villages[p.villageId]
  const [msg, setMsg] = useState<string | null>(null)
  if (!v) return null
  const stop = async (id: string) => {
    const ev = { t: 'route' as const, id: eventId(), at: game.now().toISOString(), playerId: p.id, remove: id }
    const err = validate(game.state, game.world, ev)
    if (err) return setMsg(err)
    await game.dispatch(ev)
    setMsg('Stopped.')
  }
  return (
    <>
      <h4>Weekly caravans</h4>
      {!v.routes?.length ? (
        <p className="muted" style={{ marginTop: 0 }}>None yet. Send a caravan to a neighbour a road reaches and tick "Send this every week": it then sets out by itself, without an action, with provisions packed from your stores.</p>
      ) : (
        <ul className="caravan-list">
          {v.routes.map((r) => {
            const now = routeProblem(game.world, game.state, p, v, r, game.now().toISOString())
            return (
              <li key={r.id}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <span>To <b>{game.state.villages[r.to]?.name ?? 'a village since abandoned'}</b> every {DAYS[r.day]}</span>
                  <button className="btn small" onClick={() => void stop(r.id)}>Stop</button>
                </div>
                <div className="muted">{fmtGoods(r.goods)}</div>
                <div className={typeof now === 'string' ? 'deal-no' : 'muted'}>{typeof now === 'string' ? `Couldn't go now: ${now}.` : `If it went now: ${fmtGoods(now.goods)}, ${now.crew} ${now.crew === 1 ? 'person' : 'people'}.`}</div>
              </li>
            )
          })}
        </ul>
      )}
      {msg && <p className="muted">{msg}</p>}
    </>
  )
}
