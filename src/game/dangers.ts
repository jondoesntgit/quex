/** What could go badly for a village soon: the ⚠ button at the top of the screen lists these, each with what to do
 *  about it. Read from the rules as they stand (the same numbers the night itself uses), never stored. */
import { distance } from '../world/hex'
import type { World } from '../world/types'
import { isSabbath, weekSeason, weekday } from './calendar'
import { BUILDINGS, EAT, GOOD_LABEL, seedOf, seedPerField, type Good } from './data'
import { CAMP_RAID_REACH } from './nomad'
import { LEAN_DAYS, sheepOf } from './herds'
import { RAIDS_FROM, foodStock, raidChance, winterOutlook } from './reducer'
import { shortfall, todayOf } from './clothes'
import { people, pottageTonight } from './workers'
import { weakOxen } from './graze'
import type { GameState, Player } from './types'

export type DangerPage = 'food' | 'workers' | 'defence' | 'goods' | 'advice'
export interface Danger { id: string; icon: string; title: string; detail: string; page?: DangerPage; severe?: boolean }

export function dangers(s: GameState, world: World, p: Player, now: Date): Danger[] {
  const v = s.villages[p.villageId]
  if (!v) return []
  const at = now.toISOString()
  const today = todayOf(p, at)
  const season = weekSeason(today)
  const out: Danger[] = []
  const pop = people(v)

  // food tonight
  const short = shortfall(v, today, at)
  if (short.food > 0.5) out.push({ id: 'food', icon: '🍞', severe: true, title: 'Not enough food for tonight', detail: `${Math.ceil(short.food)} rations short, unless today's work brings it in. A hungry night costs morale, and on the winter night a family may leave.`, page: 'food' })
  if (short.fuel > 0.05) out.push({ id: 'fuel', icon: '🔥', severe: true, title: 'Not enough fuel for the winter night', detail: `${Math.ceil(short.fuel)} short: wood, peat or coal keep the homes warm.`, page: 'food' })
  if (short.clothes > 0.05 || short.shoes > 0.05) out.push({ id: 'clothes', icon: '👕', title: 'Clothes or shoes running out', detail: 'Everyone wears out a set a month. Ragged and barefoot, morale drops and winter takes more fuel. A Tailor & cobbler makes them; merchants sell them.', page: 'goods' })

  // the winter ahead
  const o = winterOutlook(s, world, p, now)
  if (!o.fed && season !== 'winter') out.push({ id: 'winter', icon: '❄️', severe: weekday(today) >= 4, title: 'A hungry winter ahead', detail: 'At the rate things are going, the food that keeps won\'t last the Saturday winter. Raiders grow bolder against a village facing a hungry winter.', page: 'food' })

  // grain nobody grinds
  const pot = pottageTonight(v, season)
  if (pot > 0.25) out.push({ id: 'pottage', icon: '🫓', title: 'Nobody to grind the grain', detail: `${Math.round(pot * 100)}% of tonight's meal will be grain boiled whole, and morale suffers. Put people at the querns, or build a mill.`, page: 'workers' })

  // seed for the spring sowing (once the harvest is in: Thursday to Saturday)
  if (weekday(today) >= 4 || isSabbath(today)) {
    const fields = v.buildings.filter((b) => b.progress >= 1 && BUILDINGS[b.type].crops)
    const want = new Map<Good, number>()
    for (const b of fields) want.set(seedOf(b.order), (want.get(seedOf(b.order)) ?? 0) + seedPerField(b.order))
    for (const [g, n] of want) {
      if (g === 'linseed' && v.goods.linseed === undefined && !v.flaxSeed) continue // the first sowing's seed is given
      if ((v.goods[g] ?? 0) < n - 1e-9) out.push({ id: `seed:${g}`, icon: '🌱', title: g === 'grain' ? 'Not enough seed grain for spring' : `Not enough ${GOOD_LABEL[g].toLowerCase()} for spring`, detail: `Your fields take ${Math.round(n * 100) / 100} ${g === 'grain' ? 'loads of grain' : GOOD_LABEL[g].toLowerCase()} to sow on Sunday and Monday; you have ${Math.floor((v.goods[g] ?? 0) * 100) / 100}. Unsown, a field gives only a quarter. Keep it back, or buy it from merchants or a neighbour.`, page: 'goods' })
    }
  }

  // the flock
  if (sheepOf(v) > 0 && season !== 'winter' && foodStock(v) < LEAN_DAYS * pop * EAT) out.push({ id: 'sheep', icon: '🐑', severe: true, title: 'Sheep will be slaughtered tonight', detail: `The stores are under ${LEAN_DAYS} days of food, so a quarter of the flock is slaughtered to eat. Bring in food to spare them.`, page: 'food' })
  if (v.nomad && weakOxen(v, today)) out.push({ id: 'oxen', icon: '🐂', severe: true, title: 'The oxen are weak', detail: 'There wasn\'t enough grazing, hay or grain for them: the train rolls slower. Make camp by fresh pasture, or carry hay.', page: 'food' })
  const lastFlock = v.lastNight?.sources.find((x) => x.label === 'The flock')
  if (lastFlock?.factors.some((f) => f.label.includes('no pasture'))) out.push({ id: 'graze', icon: '🐑', title: 'Sheep went without last night', detail: 'There was no pasture, hay or grain for some of them, and they were slaughtered. Move camp to fresh pasture, or cut hay.', page: 'food' })

  // raiders
  if (at >= RAIDS_FROM && season !== 'spring') {
    const reach = v.nomad ? CAMP_RAID_REACH : 7
    const odds = s.lairs.filter((l) => !l.cleared && distance(l, v) <= reach).map((l) => raidChance(s, v, l, at, season === 'winter'))
    const any = 1 - odds.reduce((a, c) => a * (1 - c), 1)
    if (any >= 0.08) out.push({ id: 'raid', icon: '⚔', severe: any >= 0.2, title: `Raiders nearby: ${Math.round(any * 100)}% a night`, detail: `${odds.length} monster camp${odds.length === 1 ? '' : 's'} within reach, bolder as the season goes on. A palisade, troops from a neighbour, or a raid on the camp makes you safer.`, page: 'defence' })
  }
  return out
}
