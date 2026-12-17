import { useState } from 'react'
import { GOOD_LABEL, type Good, type Goods } from '../game/data'
import { playerDate } from '../game/calendar'
import { askFor, coinFor, COPPER_PER_SILVER, inCopper, merchants } from '../game/market'
import { heads } from '../game/herds'
import { CART_LOAD, DOG_EATS, DONKEY_BIRTH, DONKEY_LOAD, HOUND_LIFT, HOUNDS, OX_BIRTH, SHEEPDOG_LIFT, STABLE_HOLDS, HAYLOFT_HOLDS, dogJobs, dogsOf, donkeysOf, fedDogs, oxenOf, stableRoom } from '../game/livestock'
import { validate } from '../game/reducer'
import type { Player } from '../game/types'
import { eventId, type Game } from '../app/store'
import { Icon } from './Icon'

const ANIMALS: Good[] = ['sheep', 'ox', 'donkey', 'dog']
const WHAT: Record<string, string> = {
  sheep: 'Wool and milk all year, lambs each spring, mutton at the autumn cull. They live in a sheep pen.',
  ox: `Pull carts: with a Cart shed each pair carries ${CART_LOAD.toLocaleString()} lb on a caravan where there are roads. Calves each spring.`,
  donkey: `Carry ${DONKEY_LOAD} lb each on a caravan, roads or not. Foals each spring. Never kept for meat.`,
  dog: `Hounds at a hunting lodge (${HOUNDS} each: +${HOUND_LIFT * 100}% game), a sheepdog at each pen (+${SHEEPDOG_LIFT * 100}%), the rest watchdogs (they halve what goblins take). Each eats ${DOG_EATS} ration a night of meat, fish or bread, only what's left once everyone has eaten. Pups each spring.`,
}

const coinText = (g: Goods) => [g.silver && `${g.silver} silver`, g.copper && `${g.copper} copper`].filter(Boolean).join(' and ') || 'nothing'

/** Village → Livestock: the village's animals, and the herders' to buy (with coin, in one tap). */
export function Livestock({ game, p }: { game: Game; p: Player }) {
  const v = game.state.villages[p.villageId]
  const [msg, setMsg] = useState<string | null>(null)
  if (!v) return null
  const date = playerDate(game.now(), p.resetHour, p.tz)
  const herders = merchants(game.world, game.state, v, date).find((m) => m.kind === 'herder')
  const pens = v.buildings.filter((b) => b.type === 'pen' && b.progress >= 1)
  const sheep = pens.reduce((a, b) => a + heads(b), 0)
  const have: Record<string, number> = { sheep, ox: oxenOf(v), donkey: donkeysOf(v), dog: dogsOf(v) }
  const dj = dogJobs(v)
  const houndsAt = Object.values(dj.hounds).reduce((a, n) => a + n, 0), sheepdogs = Object.keys(dj.sheepdogs).length
  const room = stableRoom(v)
  const kept = oxenOf(v) + donkeysOf(v)

  async function buy(g: Good, n: number) {
    if (!herders) return
    const give = coinFor(v.goods, askFor(herders, g) * n)
    if (!give) return setMsg('Not enough coin: sell something to a merchant first (Market).')
    const ev = { t: 'barter' as const, id: eventId(), at: game.now().toISOString(), playerId: p.id, merchant: herders.kind, give, take: { [g]: n } }
    const err = validate(game.state, game.world, ev)
    if (err) return setMsg(err)
    await game.dispatch(ev)
    setMsg(`Bought ${n} ${GOOD_LABEL[g].toLowerCase()} for ${coinText(give)}.`)
  }

  return (
    <div>
      <p className="muted" style={{ marginTop: 0 }}>
        Animals come from the herders, and then from your own herds: sheep, oxen and donkeys each have young in spring, as
        far as there's room (pasture for sheep{v.nomad ? ', and for a camp\'s oxen and donkeys too' : `; a Stable keeps ${STABLE_HOLDS} oxen and donkeys, ${HAYLOFT_HOLDS} once it has a hayloft`}).
      </p>
      {ANIMALS.map((g) => (
        <div key={g} className="row barter-row">
          <span className="barter-label"><Icon name={g} /> <span><b>{GOOD_LABEL[g]}</b> <span className="muted">×{have[g]}</span><small className="muted">{WHAT[g]}</small></span></span>
        </div>
      ))}
      {dogsOf(v) > 0 && <p className="muted" style={{ margin: '4px 0' }}>🐕 {houndsAt ? `${houndsAt} hound${houndsAt === 1 ? '' : 's'}, ` : ''}{sheepdogs ? `${sheepdogs} sheepdog${sheepdogs === 1 ? '' : 's'}, ` : ''}{dj.watch} on watch.{fedDogs(v) < dogsOf(v) ? ` ${dogsOf(v) - fedDogs(v)} went hungry last night and won't work today.` : ''}</p>}
      {!v.nomad && <p className="muted" style={{ margin: '4px 0' }}>
        {room ? `Stables: ${kept} of ${room} places taken.` : 'No stable yet: build one to keep oxen and donkeys.'}
        {' '}{pens.length ? `${pens.length} sheep pen${pens.length === 1 ? '' : 's'}.` : 'No sheep pen yet: build one to keep sheep.'}
        {oxenOf(v) >= 2 || donkeysOf(v) >= 2 ? ` Next spring: about ${Math.floor(oxenOf(v) * OX_BIRTH)} calves and ${Math.floor(donkeysOf(v) * DONKEY_BIRTH)} foals, room allowing.` : ' A herd of two or more has young.'}
      </p>}

      <h4>Herders here today</h4>
      {!herders ? <p className="muted">No herders today{v.nomad ? ': they camp at the trading posts and out on the steppe' : ' (they rest on the Sabbath)'}.</p> : (
        <>
          {ANIMALS.filter((g) => (herders.wares[g] ?? 0) > 0).map((g) => {
            const each = askFor(herders, g)
            const c = inCopper(each)
            const price = c >= COPPER_PER_SILVER ? `${Math.round(c / COPPER_PER_SILVER * 10) / 10} silver` : `${Math.round(c * 10) / 10} copper`
            return (
              <div key={g} className="row barter-row">
                <span className="barter-label"><Icon name={g} /> <span>{GOOD_LABEL[g]} <span className="muted">×{herders.wares[g]}</span><small className="muted">{price} each</small></span></span>
                <span className="row" style={{ gap: 4 }}>
                  <button className="btn" disabled={!coinFor(v.goods, each)} onClick={() => void buy(g, 1)}>Buy 1</button>
                  {(herders.wares[g] ?? 0) >= 2 && <button className="btn" disabled={!coinFor(v.goods, each * 2)} onClick={() => void buy(g, 2)}>Buy 2</button>}
                </span>
              </div>
            )
          })}
          {!ANIMALS.some((g) => (herders.wares[g] ?? 0) > 0) && <p className="muted">They've sold all their animals today.</p>}
          <p className="muted" style={{ margin: '4px 0' }}>Paid in coin from your purse ({Math.floor(v.goods.silver ?? 0)} silver, {Math.floor(v.goods.copper ?? 0)} copper). To pay in goods, trade with them at the Market.</p>
        </>
      )}
      {msg && <p className="muted">{msg}</p>}
    </div>
  )
}
