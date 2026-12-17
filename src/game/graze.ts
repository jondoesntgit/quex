/** Grazing in a nomad world: the pasture round a camp runs down as its animals eat it, and comes back slowly.
 *
 *  A camp keeps oxen (OXEN_PER_WAGON to each wagon, the hearth wagon's too) and whatever sheep it drives along.
 *  Each night but the winter one they graze the open grassland within GRAZE_RADIUS of the hearth wagon (and a hex
 *  round each flock): a hex holds PASTURE[terrain] sheep's grazing for GRAZE_DAYS days when it's at its best, and
 *  is eaten down as they graze it, the greenest first. Bare pasture grows back over REGROW_DAYS (not in winter);
 *  a hex mown for hay is bare too. What the pasture can't give they eat from the stores: hay, then grain at a
 *  worse rate (FEED_PER_HEAD rations a sheep). On the winter night snow covers the grass: everything comes from
 *  the stores. Oxen that went hungry pull slower the next day; sheep there's no feed for are slaughtered.
 *  On the road the animals graze the verges as they go (nothing in store is needed), except on the winter day.
 *
 *  Units: sheep-days (what one sheep eats in a day); an ox eats OX_SHEEP of them.
 *
 *  Pure, like the rest of the rules. */
import { distance, spiral } from '../world/hex'
import { hasTrees } from '../world/land'
import type { World } from '../world/types'
import { daysBetween, weekSeason } from './calendar'
import { FOOD, type Goods } from './data'
import { FEED_PER_HEAD, PASTURE, sheepOf } from './herds'
import { DONKEY_SHEEP } from './livestock'
import { isMobile, type LandFn } from './nomad'
import type { GameState, ISODate, Village } from './types'

export const GRAZE_RADIUS = 3
/** A hex at its best feeds PASTURE[terrain] sheep for this many days before it's bare. */
export const GRAZE_DAYS = 2
/** Days bare pasture takes to grow back. */
export const REGROW_DAYS = 14
export { OXEN_PER_WAGON } from './cover'
/** What an ox eats, in sheep. */
export const OX_SHEEP = 4
/** Sheep a wagon load of hay feeds for a day. */
export const HAY_SHEEP_DAYS = 50
/** Hay left out of the stores (more than the wagons hold, with the food) spoils this much a night. */
export const HAY_ROT = 0.25

const r2 = (x: number) => Math.round(x * 100) / 100

/** How much of its grass a hex has left (0 bare .. 1 at its best) on a day. */
export function grassLeft(s: GameState, i: number, today: ISODate): number {
  const g = s.grazed?.[i]
  if (!g) return 1
  const days = Math.max(0, daysBetween(g.date, today))
  return Math.min(1, g.left + (days * 6 / 7) / REGROW_DAYS)
}

/** A hex mown for hay (or grazed to the ground): bare as of the day. */
export function grazeOut(s: GameState, i: number, at: string) {
  ;(s.grazed ??= {})[i] = { left: 0, date: at.slice(0, 10) }
}

/** The pasture a camp's animals can reach: open grassland round the hearth wagon and round each flock, with nothing built on it. */
export function pastureHexes(world: World, s: GameState, land: LandFn, v: Village): number[] {
  const taken = new Set<number>()
  for (const o of Object.values(s.villages)) {
    taken.add(o.row * world.width + o.col)
    for (const b of o.buildings) taken.add(b.row * world.width + b.col)
  }
  const centres = [{ col: v.col, row: v.row, r: GRAZE_RADIUS }, ...v.buildings.filter((b) => b.type === 'pen' && isMobile(v, b) && b.progress >= 1).map((b) => ({ col: b.col, row: b.row, r: PEN_GRAZE }))]
  const out = new Set<number>()
  for (const c of centres) for (const i of grassRound(world, land, taken, c, c.r)) out.add(i)
  return [...out].sort((a, b) => a - b)
}

/** How far round its pen a camp's flock grazes. */
export const PEN_GRAZE = 1
function grassRound(world: World, land: LandFn, taken: Set<number>, c: { col: number; row: number }, r: number): number[] {
  const out: number[] = []
  for (const o of spiral(c, r)) {
    if (o.col < 0 || o.row < 0 || o.col >= world.width || o.row >= world.height) continue
    const i = o.row * world.width + o.col
    if (taken.has(i) || world.cells[i].tier === 0) continue
    const l = land(i)
    if (!PASTURE[l.terrain] || hasTrees(l)) continue
    out.push(i)
  }
  return out
}

/** One flock's own grazing: the open grass round its pen, how many sheep it feeds now and at its best, and how much
 *  of it no other flock or the hearth wagon's ground already counts (what this pen adds to the camp's pasture). */
export function penPasture(world: World, s: GameState, land: LandFn, v: Village, pen: { id: string; col: number; row: number }, today: ISODate) {
  const taken = new Set<number>()
  for (const o of Object.values(s.villages)) {
    taken.add(o.row * world.width + o.col)
    for (const b of o.buildings) taken.add(b.row * world.width + b.col)
  }
  const hexes = grassRound(world, land, taken, pen, PEN_GRAZE)
  const others = new Set(grassRound(world, land, taken, v, GRAZE_RADIUS))
  for (const b of v.buildings) if (b.id !== pen.id && b.type === 'pen' && isMobile(v, b) && b.progress >= 1) for (const i of grassRound(world, land, taken, b, PEN_GRAZE)) others.add(i)
  const feeds = (list: number[], left: boolean) => list.reduce((a, i) => a + PASTURE[land(i).terrain] * (left ? grassLeft(s, i, today) : 1), 0)
  const own = hexes.filter((i) => !others.has(i))
  return { hexes, left: hexes.map((i) => grassLeft(s, i, today)), now: feeds(hexes, true), best: feeds(hexes, false), adds: feeds(own, true) }
}

/** Sheep the camp's pasture feeds now (how far a flock can grow), counting what's been eaten down. */
export function campPasture(world: World, s: GameState, land: LandFn, v: Village, today: ISODate): number {
  return pastureHexes(world, s, land, v).reduce((a, i) => a + PASTURE[land(i).terrain] * grassLeft(s, i, today), 0)
}

/** What a camp's animals eat a day, in sheep-days: its oxen and its sheep. */
export function appetite(v: Village): { oxen: number; sheep: number } {
  // the oxen the camp keeps (two to a wagon pull it)
  const oxen = v.goods.ox ?? 0
  // (their donkeys eat with the oxen)
  return { oxen: oxen * OX_SHEEP + (v.goods.donkey ?? 0) * DONKEY_SHEEP, sheep: sheepOf(v) }
}

export interface GrazeNight {
  grazed: number
  hay: number
  grain: number
  /** sheep-days nobody could feed: the oxen's share first, then the sheep's */
  oxenShort: number
  sheepShort: number
  rotted: number
}

/** A camp's animals eat for a night (the pasture, then hay, then grain), and hay there's no room for spoils. */
export function grazeNight(world: World, s: GameState, land: LandFn, v: Village, date: ISODate): GrazeNight {
  const out: GrazeNight = { grazed: 0, hay: 0, grain: 0, oxenShort: 0, sheepShort: 0, rotted: 0 }
  const want = appetite(v)
  let need = want.oxen + want.sheep
  const winter = weekSeason(date) === 'winter'
  if (v.trek && !winter) return out // the verges along the road
  if (!winter && !v.trek) {
    const hexes = pastureHexes(world, s, land, v)
      .map((i) => ({ i, left: grassLeft(s, i, date), full: PASTURE[land(i).terrain] * GRAZE_DAYS }))
      .filter((h) => h.left > 0.001)
      .sort((a, b) => b.left - a.left || a.i - b.i)
    // the greenest first, each down to the next one's level, so the camp grazes evenly
    const g = (s.grazed ??= {})
    for (const h of hexes) {
      if (need <= 1e-9) break
      const take = Math.min(need, h.left * h.full)
      need -= take
      out.grazed += take
      g[h.i] = { left: r2(Math.max(0, h.left - take / h.full) * 1000) / 1000, date }
    }
  }
  if (need > 1e-9 && (v.goods.hay ?? 0) > 0) {
    const loads = Math.min(v.goods.hay ?? 0, need / HAY_SHEEP_DAYS)
    v.goods.hay = r2((v.goods.hay ?? 0) - loads)
    if ((v.goods.hay ?? 0) <= 1e-6) delete v.goods.hay
    need -= loads * HAY_SHEEP_DAYS
    out.hay = r2(loads)
  }
  // then grain: barley first (the beasts' feed), then maize, then wheat. A sheep-day of feed is FEED_PER_HEAD rations
  for (const g of ['barley', 'maize', 'grain'] as const) {
    if (need <= 1e-9 || (v.goods[g] ?? 0) <= 0) continue
    const rations = Math.min((v.goods[g] ?? 0) * FOOD[g]!.value, need * FEED_PER_HEAD)
    v.goods[g] = r2((v.goods[g] ?? 0) - rations / FOOD[g]!.value)
    if ((v.goods[g] ?? 0) <= 1e-6) delete v.goods[g]
    need -= rations / FEED_PER_HEAD
    out.grain = r2(out.grain + rations / FOOD[g]!.value)
  }
  if (need > 1e-6) {
    // the oxen are fed before the sheep
    const fed = want.oxen + want.sheep - need
    out.oxenShort = r2(Math.max(0, want.oxen - fed))
    out.sheepShort = r2(need - out.oxenShort)
  }
  return out
}

/** Hay the wagons can't carry (by weight: a load is 1,000 lb) is stacked in the open, and spoils a little each
 *  night. Returns what rotted. */
export function rotHay(v: Village, capLb: number, carriedLb: number): Goods {
  const hay = v.goods.hay ?? 0
  if (hay <= 0) return {}
  const over = Math.min(hay, (carriedLb - capLb) / 1000)
  if (over <= 0.01) return {}
  const lost = r2(over * HAY_ROT)
  if (lost <= 0) return {}
  v.goods.hay = r2(hay - lost)
  if ((v.goods.hay ?? 0) <= 1e-6) delete v.goods.hay
  return { hay: lost }
}

/** Oxen that went hungry pull slower: minutes on the road are multiplied by this the day after. */
export const WEAK_OXEN = 1.5
export const weakOxen = (v: Village, today: ISODate) => !!v.weakOxen && daysBetween(v.weakOxen, today) <= 1

/** Hexes a camp's grazing reaches, within this distance of a point (for the map). */
export const grazeReach = (v: Village, col: number, row: number) => distance(v, { col, row }) <= GRAZE_RADIUS
