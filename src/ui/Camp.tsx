import { useState } from 'react'
/** A nomad world on the hex card: the place on this hex (a trading post, a ferry landing, a castle, the goal town,
 *  an old mine), the grass left on it, and what a wagon train can do here: break camp and roll here, stop on the
 *  road, move a wagon here, pull a building down. */
import { BUILDINGS, FITTINGS, GOOD_LABEL, type ActionKind, type Fitting } from '../game/data'
import { buildingAt, cellIndex, fmtCost, landFn, refundOf } from '../game/reducer'
import { SHIP_COST, ferryShut, shipLeft, CAMP_RADIUS, HERD_ROAM, GOAL_REACH, REOPEN_COST, SHELTER_RADIUS, campProblem, fareFor, isMobile, oldMineAt, oldSiteText, payFare, placeAt, planTrek, trekEnd, wagonSpotProblem, wagonsOf } from '../game/nomad'
import { appetite, campPasture, grassLeft, penPasture } from '../game/graze'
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
import { GOSSIPS, direction, heardToday, rumourAt } from '../game/gossip'
import { createPortal } from 'react-dom'
import { dayName } from './NightReport'
import { weekSeason } from '../game/calendar'
import { useBack } from './back'

const PLACE_NOTE: Record<import('../world/types').Place['kind'], string> = {
  town: `A big trading town: the best market on the journey (ships, barges, caravans and pedlars, at good prices) for camps within ${SHELTER_RADIUS} hexes, and its watch keeps raiders off.`,
  post: `A trading village: merchants call at camps within ${SHELTER_RADIUS} hexes of it (overland caravans with anvils and hay, ships too on the shore), and its people keep raiders off.`,
  ferry: `A ferry landing: it trades like a village, and raiders keep away from camps within ${SHELTER_RADIUS} hexes.`,
  landing: 'A bare landing place: nobody lives here, and nobody trades.',
  castle: `A castle: its riders keep orcs and goblins off camps within ${SHELTER_RADIUS} hexes. It doesn't trade.`,
  regent: `The regent's castle and quay. His ship will carry the trains over the sea, but only once the orc camps that plague his land are broken: raid them from a palisade. His navy patrols the sea and turns back any private ship. Camps within ${SHELTER_RADIUS} hexes are safe from raiders.`,
  slipway: 'An old slipway on the shore of the waste. Nobody sails from here: the trains have to build a ship together to cross the last sea. Any camp within reach can bring goods to it.',
  mine: `A miners' outpost: its miners trade ore, stone and some metal with camps within ${SHELTER_RADIUS} hexes, for food, timber and tools, and they keep raiders off.`,
  lumber: `A woodsmen's village with a sawmill: they trade logs, planks, charcoal and pitch with camps within ${SHELTER_RADIUS} hexes, for food, salt and iron, and they keep raiders off.`,
  herders: `Herdsmen and their flocks. Their tents stay put (the anchor), but the flocks graze somewhere within ${HERD_ROAM} hexes of them, a different pasture each day. They come to trade with camps within ${SHELTER_RADIUS} hexes of where they graze that day: cheese, wool, cured meat and leather, and a few sheep they can spare (only so many, ever).`,
  goal: `The town every wagon train is making for. Make camp within ${GOAL_REACH} hexes of it to arrive. It trades, and nothing raids near it.`,
}

export function CampCard({ game, p, col, row, ask, notify }: {
  game: Game; p: Player; col: number; row: number
  ask: (action: ActionKind, extra?: { goods?: Record<string, number>; building?: import('../game/data').BuildingId; fitting?: Fitting }, need?: 'big' | 'medium' | 'small', title?: string) => void
  notify: (s: string) => void
}) {
  const { world, state } = game
  const v = state.villages[p.villageId]
  // what the folk just said (shown at once: the rumour a place tells is settled before you listen)
  const [heard, setHeard] = useState<{ place: string; text: string } | null>(null)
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
  const ferries = place?.kind === 'ferry' ? world.nomad.ferries.filter((f) => world.nomad!.places[f.a] === place || world.nomad!.places[f.b] === place) : []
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
      {own && own.type === 'workshop_wagon' && <p style={{ margin: '4px 0' }}>🛠 {own.fitting ? `Fitted with a ${GOOD_LABEL[own.fitting].toLowerCase()}.` : 'No fitting installed: it makes nothing until you install one.'}{own.fitting === 'forge_kit' ? ` Anvil: ${Math.round((v.goods.anvil ?? 0) * 100) / 100} (worn down by the work).` : ''}</p>}
      {own && own.type === 'pen' && own.progress >= 1 && (() => {
        const today = game.today(p.id)
        const g = penPasture(world, state, land, v, own, today)
        const camp = campPasture(world, state, land, v, today)
        const a = appetite(v)
        const sheep = Math.round(a.sheep), oxen = Math.round(a.oxen / 4)
        return <p style={{ margin: '4px 0' }}>🌿 The flock grazes this hex and the six round it (green on the map): {g.hexes.length ? `${g.hexes.length} hexes of open grass, feeding about ${Math.round(g.now)} sheep now${Math.round(g.best) > Math.round(g.now) ? ` (${Math.round(g.best)} once grown back)` : ''}${g.adds < g.now - 0.5 ? `, ${Math.round(g.adds)} of it grass no other flock or the hearth wagon's ground already counts` : ''}.` : 'no open grass here at all: move the pen onto meadow or grassland.'} All the camp's pasture together feeds about {Math.round(camp)} sheep: your flocks can grow that far. Each night your {sheep} sheep and {oxen} oxen (4 sheep's worth each) eat it down, and bare grass takes two weeks to grow back, so a pen on fresh meadow away from the others feeds the most. Move it free: tap an open hex within reach and choose it there.</p>
      })()}
      {here && here.village.id !== v.id && sharedFor(v).includes(here.building) && (() => {
        const season = weekSeason(game.today(p.id))
        const mine = jobs(v, season)[here.building.id] ?? 0
        const crew = needOf(here.building, season)
        const who = state.players[here.village.playerId]?.name ?? here.village.name
        return <p style={{ margin: '4px 0' }}>🤝 Shared: {who} built it, and your camp can work it too. {crew ? `${mine} of your people work here, of a crew of ${crew} (room for ${Math.max(0, roomIn(v, here.building, season) - mine)} more). What they make is yours.` : 'It needs no crew.'}</p>
      })()}
      {ferries.filter((f) => (f.kind ?? 'ferry') === 'ferry').map((f) => {
        const other = world.nomad!.places[world.nomad!.places[f.a] === place ? f.b : f.a]
        const cost = fareFor(f, wagonsOf(v))
        return <p key={f.name} className="muted" style={{ margin: '4px 0' }}>⛴ {f.name[0].toUpperCase() + f.name.slice(1)} crosses to {other.name} ({f.hexes} hexes of water). Your {wagonsOf(v)} wagons: {Math.ceil(cost)} grain's worth ({Math.ceil(cost / VALUE.copper)} copper, or {Math.round(cost / VALUE.silver * 10) / 10} silver), in metal or bartered goods.</p>
      })}
      {place && (() => {
        const k = world.nomad!.ferries.findIndex((f) => world.nomad!.places[f.a] === place)
        const f = k >= 0 ? world.nomad!.ferries[k] : null
        if (!f || (f.kind !== 'regent' && f.kind !== 'ship')) return null
        const shut = ferryShut(world, state, k)
        if (f.kind === 'regent') {
          const left = (f.camps ?? []).filter((j) => !state.lairs[j]?.cleared).length
          return <p style={{ margin: '4px 0' }}>⚔ {shut ? `${left} of his ${f.camps?.length ?? 0} orc camps still stand (marked on the map near here).` : 'His orc camps are broken: the regent\'s ship carries the trains across, free.'}</p>
        }
        return <ShipCard game={game} p={p} k={k} />
      })()}
      {place && GOSSIPS.includes(place.kind) && (() => {
        const k = world.nomad!.places.indexOf(place)
        const today = game.today(p.id)
        const near = !v.trek && distance(v, place) <= CAMP_RADIUS
        const done = heardToday(v, k, today)
        const news = near && !done ? rumourAt(world, state, v, k, today) : null
        if (!near) return <p className="muted" style={{ margin: '4px 0' }}>💬 Make camp within {CAMP_RADIUS} hexes to hear the news here.</p>
        return (
          <div className="actions">
            <button className="btn small action" disabled={!news} onClick={() => { if (news) setHeard({ place: place.name, text: news.text }); dispatch({ t: 'gossip', id: eventId(), at: now, playerId: p.id, place: k }) }}>
              Listen to the gossip<small>{done ? 'heard today: come back tomorrow' : news ? 'free: rumours of what lies ahead, and the map shows it' : 'nothing new to hear'}</small>
            </button>
            {heard && <Heard place={heard.place} text={heard.text} onClose={() => setHeard(null)} />}
          </div>
        )
      })()}
      {old && <p className="deposit" style={{ margin: '4px 0' }}>{old.kind ? '🏚' : '⛏'} {(t => t[0].toUpperCase() + t.slice(1))(oldSiteText(world, old))}, {old.kind ? 'left standing long ago' : 'worked out at the top and left long ago'}. Opening it again costs {fmtCost(REOPEN_COST)} (a medium task): Build… here{old.kind ? ', and it is yours at the level it was left at' : ''}.</p>}
      {grass !== null && <p className="muted" style={{ margin: '4px 0' }}>🌾 Pasture: {grass >= 0.995 ? 'lush' : grass < 0.05 ? 'grazed bare' : `${Math.round(grass * 100)}% of its grass left`}. It grows back over two weeks.</p>}
      {isHearth && v.trek && (
        <>
          <p style={{ margin: '4px 0' }}>🛞 On the road: in camp by {clockTime(trekEnd(v.trek), game.now())}. Nothing rolls on the winter day.</p>
          <div className="actions">
            <button className="btn action" onClick={() => dispatch({ t: 'halt', id: eventId(), at: now, playerId: p.id })}>Stop here and make camp<small>free: the wagons pull up where they are{v.trek.ferries?.length ? ', and fares for ferries not yet crossed come back' : ''}</small></button>
          </div>
        </>
      )}
      {isHearth && !v.trek && <p className="muted" style={{ margin: '4px 0' }}>🔥 The hearth wagon: your camp works the land within a 6-hour walk of it, inside the dashed line (further along roads, less far through forest, swamp and uphill, never past 20 hexes). Tap a hex further on to break camp and roll there.</p>}
      <div className="actions">
        {!campBad && plan && typeof plan !== 'string' && (
          <button className={`btn medium action${canPay(p, 'medium') && pay ? '' : ' cant'}`} disabled={!pay}
            onClick={() => ask('move', fare > 0 ? { goods: pay as Record<string, number> } : {}, 'medium', 'Break camp and roll here?')}>
            Break camp: roll here<small>{!pay ? `the ferry wants ${Math.ceil(fare)} grain's worth: you haven't enough to pay or barter` : `medium task · ${plan.path.length - 1} hexes${fare > 0 ? ` · ferry ${fmtCost(pay!)}` : ''}${plan.sails ? ` · sails ${plan.sails} of your ships` : ''}`}</small>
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
        {own && own.type === 'workshop_wagon' && own.progress >= 1 && (
          <>
            {FITTINGS.filter((f) => f !== own.fitting && (v.goods[f] ?? 0) >= 1).map((f) => (
              <button key={f} className={`btn small action${canPay(p, 'small') ? '' : ' cant'}`} onClick={() => ask('refit', { fitting: f }, 'small', `Install the ${GOOD_LABEL[f].toLowerCase()}?`)}>
                Install the {GOOD_LABEL[f].toLowerCase()}<small>small task{own.fitting ? ` · the ${GOOD_LABEL[own.fitting].toLowerCase()} goes back in the stores` : ''}</small>
              </button>
            ))}
            {own.fitting && (
              <button className={`btn small action${canPay(p, 'small') ? '' : ' cant'}`} onClick={() => ask('refit', {}, 'small', `Take out the ${GOOD_LABEL[own.fitting!].toLowerCase()}?`)}>
                Take out the {GOOD_LABEL[own.fitting].toLowerCase()}<small>small task · back in the stores</small>
              </button>
            )}
          </>
        )}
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
/** What the folk said, the moment you listen. */
function Heard({ place, text, onClose }: { place: string; text: string; onClose: () => void }) {
  useBack(true, onClose)
  return createPortal(
    <div className="modal account" onClick={onClose}>
      <div className="card gossip" onClick={(e) => e.stopPropagation()}>
        <h2 style={{ marginTop: 0 }}>💬 Gossip at {place}</h2>
        <p className="rumour">“{text}”</p>
        <p className="muted">The land it speaks of shows on your map under a haze, until someone gets there. Everything you've heard is in your gossip log (💬 at the top).</p>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" onClick={onClose}>Thanks</button></div>
      </div>
    </div>,
    document.body,
  )
}

/** Every rumour the camp has heard, newest first: where, when, what, and which way it lies from the camp now. */
export function GossipLog({ game, p, onClose }: { game: Game; p: Player; onClose: () => void }) {
  useBack(true, onClose)
  const v = game.state.villages[p.villageId]
  const all = [...(v?.rumours ?? [])].reverse()
  return (
    <div className="modal account" onClick={onClose}>
      <div className="card partylog" onClick={(e) => e.stopPropagation()}>
        <h2 style={{ marginTop: 0 }}>💬 What you've heard</h2>
        {!all.length ? <p className="muted">Nothing yet. Make camp near a town, outpost, mine or herders' camp and tap it: you can stop to listen to the gossip at each place once a day. It's free, and the folk tell of what lies ahead.</p> : (
          <ul className="gossiplog">
            {all.map((r) => {
              const far = v ? distance(v, r) : 0
              return (
                <li key={r.at}>
                  <div className="muted"><b>{r.place}</b> · {dayName(r.at.slice(0, 10))}{v && far > 0 && ` · now ${far} hexes ${direction(v, r)} of you`}</div>
                  <div>“{r.text}”</div>
                </li>
              )
            })}
          </ul>
        )}
        <p className="muted">Only you hear these: tell the party in the party log if you like.</p>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" onClick={onClose}>Close</button></div>
      </div>
    </div>
  )
}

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
      {(v.rumours ?? []).length > 0 && (
        <>
          <h3 className="sub">What you've heard</h3>
          <ul className="muted" style={{ margin: '4px 0', paddingLeft: 18 }}>
            {[...v.rumours!].reverse().slice(0, 8).map((r) => <li key={r.at}><b>{r.place}:</b> {r.text}</li>)}
          </ul>
        </>
      )}
    </div>
  )
}

/** The ship the trains are building at the slipway: what it has, what it still wants, and goods to give it. */
function ShipCard({ game, p, k }: { game: Game; p: Player; k: number }) {
  const { world, state } = game
  const v = state.villages[p.villageId]
  const left = shipLeft(state, k)
  const [give, setGive] = useState<Record<string, number>>({})
  if (!Object.keys(left).length) return <p style={{ margin: '4px 0' }}>⛵ The ship is built: it carries every train across the last sea, free.</p>
  const slip = world.nomad!.places[world.nomad!.ferries[k].a]
  const near = !v.trek && distance(v, slip) <= CAMP_RADIUS
  const items = Object.keys(SHIP_COST) as import('../game/data').Good[]
  const send = () => {
    const goods = Object.fromEntries(Object.entries(give).filter(([, n]) => n > 0))
    void game.dispatch({ t: 'contribute', id: eventId(), at: game.now().toISOString(), playerId: p.id, ferry: k, goods }).then(() => setGive({}))
  }
  return (
    <div style={{ margin: '4px 0' }}>
      <p style={{ margin: '2px 0' }}>⛵ <b>The ship</b>: still wants {fmtCost(left)} (of {fmtCost(SHIP_COST)} in all). Every camp can give to it; it carries all the trains across once it's built.</p>
      {near ? (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {items.filter((g) => (left[g] ?? 0) > 0 && (v.goods[g] ?? 0) > 0).map((g) => {
            const most = Math.floor(Math.min(left[g] ?? 0, v.goods[g] ?? 0))
            return (
              <label key={g} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                {g.replace('_', ' ')}
                <input type="number" min={0} max={most} value={give[g] ?? 0} style={{ width: 56 }}
                  onChange={(e) => setGive({ ...give, [g]: Math.max(0, Math.min(most, Math.floor(Number(e.target.value) || 0))) })} />
                <small className="muted">/{most}</small>
              </label>
            )
          })}
          <button className="btn small action" disabled={!Object.values(give).some((n) => n > 0)} onClick={send}>Give to the ship<small>free</small></button>
        </div>
      ) : <p className="muted" style={{ margin: '2px 0' }}>Make camp within {CAMP_RADIUS} hexes of the slipway to bring goods.</p>}
    </div>
  )
}
