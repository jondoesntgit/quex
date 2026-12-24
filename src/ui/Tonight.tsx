/** What a building will do tonight, as the night's forecast has it: what it makes from what, with how many hands, or
 *  why it makes nothing. And, in a nomad camp, the switch that lets other camps work in it. */
import { useMemo } from 'react'
import { eventId, type Game } from '../app/store'
import { BUILDINGS, type Good, type Goods } from '../game/data'
import { fmtGoods, tonight } from '../game/reducer'
import { isMobile } from '../game/nomad'
import { cached } from './helpers'
import type { Building, Player } from '../game/types'

/** Tonight's forecast lines by building id (worked out once per change of state). */
export function useTonight(game: Game, p: Player) {
  return useMemo(() => {
    const t = cached(game, `tonight:${p.id}`, () => tonight(game.state, game.world, p, game.now()))
    return new Map(t.sources.filter((x) => x.id).map((x) => [x.id!, x]))
  }, [game.state.version, p.id]) // eslint-disable-line react-hooks/exhaustive-deps
}

const split = (d: Goods) => {
  const plus: Goods = {}, minus: Goods = {}
  for (const [g, n] of Object.entries(d) as [Good, number | undefined][]) {
    if ((n ?? 0) > 0.005) plus[g] = n
    else if ((n ?? 0) < -0.005) minus[g] = -(n ?? 0)
  }
  return { plus, minus }
}
/** "+0.4 planks from 0.4 timber", or null when it makes nothing. */
export function tonightText(d: Goods | undefined): string | null {
  if (!d) return null
  const { plus, minus } = split(d)
  if (!Object.keys(plus).length) return null
  return `+${fmtGoods(plus)}${Object.keys(minus).length ? ` from ${fmtGoods(minus)}` : ''}`
}

export function TonightLine({ game, p, b }: { game: Game; p: Player; b: Building }) {
  const lines = useTonight(game, p)
  const src = lines.get(b.id)
  const def = BUILDINGS[b.type]
  if (!def.produces && !def.recipes && !def.mine && !def.smelts && !def.herd) return null
  const made = tonightText(src?.delta)
  // why nothing: the first thing that brought it to zero
  const zero = src?.factors.find((f) => /×0$/.test(f.value) || f.value === 'nothing to make' || f.value === 'reaped in autumn')
  const crew = src?.factors.find((f) => f.label.startsWith('Workers:'))
  return (
    <p className="tonight" style={{ margin: '4px 0' }}>
      🌙 <b>Tonight:</b> {made ?? <span className="muted">nothing</span>}
      {crew && <span className="muted"> · {crew.label.replace('Workers: ', '')} workers</span>}
      {!made && zero && <span className="muted"> ({zero.label}{zero.value && !/×0/.test(zero.value) ? `: ${zero.value}` : ''})</span>}
      {!made && !zero && !src && <span className="muted"> (it makes nothing at night)</span>}
    </p>
  )
}

/** A nomad camp's own building: open it to other camps' workers, or keep it to yourselves. */
export function ShareSwitch({ game, p, b }: { game: Game; p: Player; b: Building }) {
  const v = game.state.villages[p.villageId]
  if (!v?.nomad || isMobile(v, b) || b.progress < 1 || !BUILDINGS[b.type].produces && !BUILDINGS[b.type].recipes && !BUILDINGS[b.type].mine) return null
  return (
    <label className="row" style={{ gap: 6, margin: '4px 0' }}>
      <input type="checkbox" checked={!b.closed} disabled={game.guest}
        onChange={(e) => void game.dispatch({ t: 'share', id: eventId(), at: game.now().toISOString(), playerId: p.id, building: b.id, open: e.target.checked })} />
      Let other camps work here <span className="muted">(their people, their goods: what they make is theirs)</span>
    </label>
  )
}
