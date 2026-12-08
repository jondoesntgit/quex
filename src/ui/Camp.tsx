/** A nomad world on the hex card: the place on this hex (a trading post, a ferry landing, a castle, the goal town,
 *  an old mine), the grass left on it, and what a wagon train can do here: break camp and roll here, stop on the
 *  road, move a wagon here, pull a building down. */
import { BUILDINGS, type ActionKind } from '../game/data'
import { buildingAt, cellIndex, fmtCost, landFn, refundOf } from '../game/reducer'
import { CAMP_RADIUS, GOAL_REACH, REOPEN_COST, SHELTER_RADIUS, campProblem, fareFor, isMobile, oldMineAt, oldMineKind, payFare, placeAt, planTrek, trekEnd, wagonSpotProblem, wagonsOf } from '../game/nomad'
import { grassLeft } from '../game/graze'
import { PASTURE } from '../game/herds'
import { VALUE } from '../game/market'
import { distance } from '../world/hex'
import { NOMAD_SEAS } from '../world/modes'
import { hasTrees } from '../world/land'
import type { Player } from '../game/types'
import { eventId, type Game } from '../app/store'
import { canPay } from './helpers'
import { clockTime } from './Caravans'
import { jobs, needOf, roomIn } from '../game/workers'
import { sharedFor } from '../game/nomad'
import { weekSeason } from '../game/calendar'

const PLACE_NOTE = {
  post: `A trading post: merchants call at camps within ${SHELTER_RADIUS} hexes of it (overland caravans with anvils and hay, ships too on the shore), and its guards keep raiders off.`,
  ferry: `A ferry landing: it trades like a post, and raiders keep away from camps within ${SHELTER_RADIUS} hexes.`,
  castle: `A castle: its riders keep orcs and goblins off camps within ${SHELTER_RADIUS} hexes. It doesn't trade.`,
  goal: `The town every wagon train is making for. Make camp within ${GOAL_REACH} hexes of it to arrive. It trades, and nothing raids near it.`,
} as const

export function CampCard({ game, p, col, row, ask, notify }: {
  game: Game; p: Player; col: number; row: number
  ask: (action: ActionKind, extra?: { goods?: Record<string, number>; building?: import('../game/data').BuildingId }, need?: 'big' | 'medium' | 'small', title?: string) => void
  notify: (s: string) => void
}) {
  const { world, state } = game
  const v = state.villages[p.villageId]
  if (!v?.nomad || !world.nomad) return null
  const i = cellIndex(world, col, row)
  const known = state.revealed.includes(i)
  const land = landFn(world, state)
  const place = placeAt(world, i)
  const here = buildingAt(state, col, row)
  const own = here && here.village.id === v.id ? here.building : null
  const now = game.now().toISOString()
  const dispatch = (ev: Parameters<Game['dispatch']>[0]) => { void game.dispatch(ev).catch(() => notify("That didn't go through: try again")) }

  // a ferry landing: where it goes, and what it costs this camp
  const ferries = place?.kind === 'ferry' ? world.nomad.ferries.filter((f) => world.nomad!.places[f.a].i === i || world.nomad!.places[f.b].i === i) : []
  const old = known && !here ? oldMineAt(world, state, i) : null
  const l = known ? land(i) : null
  const grass = l && PASTURE[l.terrain] && !hasTrees(l) && !here ? grassLeft(state, i, game.today(p.id)) : null

  // breaking camp to here: the way, and the ferry fare paid from the stores (metal first, then barter)
  const isHearth = v.col === col && v.row === row
  const campBad = known && !v.trek && !isHearth ? campProblem(world, state, land, v, col, row) : 'no'
  const plan = !campBad ? planTrek(world, state, land, v, { col, row }) : null
  const fare = plan && typeof plan !== 'string' ? plan.fares.reduce((a, n) => a + n, 0) : 0
  const pay = fare > 0 ? payFare(v.goods, fare) : {}
  // a wagon (or flock) that could be moved here
  const movable = !v.trek && known && !here && distance(v, { col, row }) <= CAMP_RADIUS
    ? v.buildings.filter((b) => isMobile(v, b) && !wagonSpotProblem(world, state, land, v, b, col, row)) : []

  return (
    <>
      {place && <p style={{ margin: '4px 0' }}><b>{place.name}</b>. {PLACE_NOTE[place.kind]}</p>}
      {here && here.village.id !== v.id && sharedFor(v).includes(here.building) && (() => {
        const season = weekSeason(game.today(p.id))
        const mine = jobs(v, season)[here.building.id] ?? 0
        const crew = needOf(here.building, season)
        const who = state.players[here.village.playerId]?.name ?? here.village.name
        return <p style={{ margin: '4px 0' }}>🤝 Shared: {who} built it, and your camp can work it too. {crew ? `${mine} of your people work here, of a crew of ${crew} (room for ${Math.max(0, roomIn(v, here.building, season) - mine)} more). What they make is yours.` : 'It needs no crew.'}</p>
      })()}
      {ferries.map((f) => {
        const other = world.nomad!.places[world.nomad!.places[f.a].i === i ? f.b : f.a]
        const cost = fareFor(f, wagonsOf(v))
        return <p key={f.name} className="muted" style={{ margin: '4px 0' }}>⛴ {f.name[0].toUpperCase() + f.name.slice(1)} crosses to {other.name} ({f.hexes} hexes of water). Your {wagonsOf(v)} wagons: {Math.ceil(cost)} grain's worth ({Math.ceil(cost / VALUE.copper)} copper, or {Math.round(cost / VALUE.silver * 10) / 10} silver), in metal or bartered goods.</p>
      })}
      {old && <p className="deposit" style={{ margin: '4px 0' }}>⛏ An old {oldMineKind(world, old) === 'quarry' ? 'quarry' : 'mine'}, worked out at the top and left long ago{old.depth > 1 ? `: its shaft still goes ${old.depth} levels down` : ''}. Opening it again costs {fmtCost(REOPEN_COST)} (a medium task): Build… here.</p>}
      {grass !== null && <p className="muted" style={{ margin: '4px 0' }}>🌾 Pasture: {grass >= 0.995 ? 'lush' : grass < 0.05 ? 'grazed bare' : `${Math.round(grass * 100)}% of its grass left`}. It grows back over two weeks.</p>}
      {isHearth && v.trek && (
        <>
          <p style={{ margin: '4px 0' }}>🛞 On the road: in camp by {clockTime(trekEnd(v.trek), game.now())}. Nothing rolls on the winter day.</p>
          <div className="actions">
            <button className="btn action" onClick={() => dispatch({ t: 'halt', id: eventId(), at: now, playerId: p.id })}>Stop here and make camp<small>free: the wagons pull up where they are{v.trek.ferries?.length ? ', and fares for ferries not yet crossed come back' : ''}</small></button>
          </div>
        </>
      )}
      {isHearth && !v.trek && <p className="muted" style={{ margin: '4px 0' }}>🔥 The hearth wagon: your camp works the land within {CAMP_RADIUS} hexes of it. Tap a hex further on to break camp and roll there.</p>}
      <div className="actions">
        {!campBad && plan && typeof plan !== 'string' && (
          <button className={`btn medium action${canPay(p, 'medium') && pay ? '' : ' cant'}`} disabled={!pay}
            onClick={() => ask('move', fare > 0 ? { goods: pay as Record<string, number> } : {}, 'medium', 'Break camp and roll here?')}>
            Break camp: roll here<small>{!pay ? `the ferry wants ${Math.ceil(fare)} grain's worth: you haven't enough to pay or barter` : `medium task · ${plan.path.length - 1} hexes${fare > 0 ? ` · ferry ${fmtCost(pay!)}` : ''}`}</small>
          </button>
        )}
        {known && !v.trek && !isHearth && campBad && campBad !== 'no' && distance(v, { col, row }) > 1 && !here && (
          <button className="btn action cant" disabled title={campBad}>Break camp: roll here<small>{campBad}</small></button>
        )}
        {plan && typeof plan === 'string' && <button className="btn action cant" disabled>Break camp: roll here<small>{plan}</small></button>}
        {movable.map((b) => (
          <button key={b.id} className="btn small action" onClick={() => dispatch({ t: 'wagon', id: eventId(), at: now, playerId: p.id, building: b.id, col, row })}>
            Move the {BUILDINGS[b.type].name.toLowerCase()} here<small>free</small>
          </button>
        ))}
        {own && (
          <button className={`btn small action${canPay(p, 'small') ? '' : ' cant'}`} onClick={() => ask('teardown', {}, 'small', `Pull down the ${BUILDINGS[own.type].name.toLowerCase()}?`)}>
            Pull down<small>small task · {fmtCost(refundOf(v, own, now)) || 'nothing'} back</small>
          </button>
        )}
      </div>
    </>
  )
}

/** The journey so far, for the village panel: how far to go, and who has got there. */
export function Journey({ game, p }: { game: Game; p: Player }) {
  const { world, state } = game
  const v = state.villages[p.villageId]
  const goal = world.nomad?.goal
  if (!v?.nomad || !goal) return null
  const left = Math.max(0, distance(v, goal) - GOAL_REACH)
  const trains = Object.values(state.villages).filter((o) => o.nomad)
  return (
    <div style={{ margin: '6px 0' }}>
      <h3 className="sub">The journey to {goal.name}</h3>
      {state.won ? <p>🎉 Every wagon train has reached {goal.name}. The journey is done!</p>
        : <p>{state.reached?.[p.id] ? `You're in ${goal.name}. ` : `About ${left} hexes to go (as the crow flies, over ${NOMAD_SEAS.length} seas). `}{trains.filter((o) => state.reached?.[o.playerId]).length} of {trains.length} trains have arrived.</p>}
      <ul className="muted" style={{ margin: '4px 0', paddingLeft: 18 }}>
        {trains.sort((a, b) => distance(a, goal) - distance(b, goal)).map((o) => (
          <li key={o.id}>{state.players[o.playerId]?.name ?? o.name}: {state.reached?.[o.playerId] ? 'arrived' : `${Math.max(0, distance(o, goal) - GOAL_REACH)} hexes to go${o.trek ? ', on the road' : ''}`}</li>
        ))}
      </ul>
    </div>
  )
}
