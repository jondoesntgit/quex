/** Clothes and shoes, and calling on the neighbours for aid.
 *
 *  Everyone wears out their clothes (garments of wool or linen cloth, from a tailor) and their shoes (leather, from
 *  the same tailor) a little every night: WEAR of a set each. The wear comes out of the stores' spare sets; a
 *  village with too few goes ragged or barefoot: morale drops a little each night (RAGGED_MORALE, BAREFOOT_MORALE at
 *  worst), and on the winter night people in rags burn more to keep warm (RAGGED_FUEL).
 *
 *  A player who calls in sick (see the 'dayoff' event) can't see to the village that day; if its stores won't see it
 *  through the night (food, fuel in winter, clothes, shoes), its neighbours see a call for aid with what it lacks,
 *  and can send it at once, free (the 'aid' event). If nobody does, the night is softened (see SICK_EASE). */
import { playerDate, weekSeason } from './calendar'
import { EAT, FOOD, FUEL_PEOPLE, type Good, type Goods } from './data'
import { people } from './workers'
import type { GameState, ISODate, Player, Village } from './types'

/** From this moment people wear out their clothes and shoes (and every village is handed its first spare sets). */
export const CLOTHES_FROM = '2026-12-14T18:00:00.000Z'
/** A set of clothes (or a pair of shoes) lasts a person this many nights. */
export const WEAR_NIGHTS = 30
export const WEAR = 1 / WEAR_NIGHTS
/** Morale lost on a night with nobody's clothes replaced (in proportion, for some). */
export const RAGGED_MORALE = 4
export const BAREFOOT_MORALE = 2
/** On the winter night, people in rags burn this much more to keep warm (all in rags: half as much again). */
export const RAGGED_FUEL = 0.5
/** How much of the night's harm a sick day spares the village (hunger, cold, rags), and it never loses a family. */
export const SICK_EASE = 0.5
/** Morale a village gets for answering a call for aid (once a day for each village it helps). */
export const AID_MORALE = 3
/** Fuel, and what each unit burns for (a load of coal lasts two of wood). */
export const FUEL: Partial<Record<Good, number>> = { peat: 1, coal: 2, timber: 1 }

/** Tonight's wear, and what it leaves short (0..1 of it: the share of people who go without). */
export function wear(v: Village, pop: number): { clothes: number; shoes: number; ragged: number; barefoot: number } {
  const want = pop * WEAR
  const take = (g: 'clothes' | 'shoes') => {
    const n = Math.min(want, v.goods[g] ?? 0)
    if (n > 0) v.goods[g] = Math.round(((v.goods[g] ?? 0) - n) * 100) / 100
    if (!v.goods[g]) delete v.goods[g]
    return n
  }
  const clothes = take('clothes'), shoes = take('shoes')
  return { clothes, shoes, ragged: want > 0 ? 1 - clothes / want : 0, barefoot: want > 0 ? 1 - shoes / want : 0 }
}

/** What a village is short of for the night, by kind: rations of food, units of fuel (winter), sets of clothes,
 *  pairs of shoes. */
export interface Needs { food: number; fuel: number; clothes: number; shoes: number }
export type NeedKind = keyof Needs
export const NEED_LABEL: Record<NeedKind, (n: number) => string> = {
  food: (n) => `${fmt(n)} rations of food`,
  fuel: (n) => `${fmt(n)} loads of fuel`,
  clothes: (n) => `${fmt(n)} sets of clothes`,
  shoes: (n) => `${fmt(n)} pairs of shoes`,
}
const fmt = (n: number) => (Math.ceil(n * 10) / 10).toString()

/** The kind of need a good meets, and how much of it a unit covers. */
export function covers(g: Good): { kind: NeedKind; each: number } | null {
  if (FOOD[g]) return { kind: 'food', each: FOOD[g]!.value }
  if (FUEL[g]) return { kind: 'fuel', each: FUEL[g]! }
  if (g === 'clothes' || g === 'shoes') return { kind: g, each: 1 }
  return null
}

/** What the village lacks for tonight, by its stores (not counting what tonight's work will bring in). */
export function shortfall(v: Village, date: ISODate, at: string): Needs {
  const pop = people(v)
  const stock = { food: 0, fuel: 0, clothes: v.goods.clothes ?? 0, shoes: v.goods.shoes ?? 0 }
  for (const [g, n] of Object.entries(v.goods)) {
    const c = covers(g as Good)
    if (c && (c.kind === 'food' || c.kind === 'fuel')) stock[c.kind] += (n ?? 0) * c.each
  }
  const worn = at >= CLOTHES_FROM ? pop * WEAR : 0
  const need = (want: number, have: number) => Math.max(0, Math.round((want - have) * 100) / 100)
  return {
    food: need(pop * EAT, stock.food),
    fuel: weekSeason(date) === 'winter' ? need(pop / FUEL_PEOPLE, stock.fuel) : 0,
    clothes: need(worn, stock.clothes),
    shoes: need(worn, stock.shoes),
  }
}

/** The day a village's player is in (their own calendar). */
export const todayOf = (p: Player, at: string) => playerDate(at, p.resetHour, p.tz)

/** A village calling for aid: its player called in sick today, and the stores won't see it through the night.
 *  Null when it isn't. */
export function callForAid(s: GameState, p: Player | undefined, at: string): Needs | null {
  const v = p && s.villages[p.villageId]
  if (!p || !v) return null
  const date = todayOf(p, at)
  if (!p.days[date]?.sick || p.days[date]?.ticked) return null
  const n = shortfall(v, date, at)
  return Object.values(n).some((x) => x > 0.005) ? n : null
}

/** What `from` could send to cover `needs`, from its own stores: food that keeps first (it travels), the fuel that
 *  goes furthest, and clothes and shoes as they are. Never more than it has, nor more than is needed. */
export function aidFrom(from: Village, needs: Needs): Goods {
  const out: Goods = {}
  const left = { ...needs }
  const order = (Object.keys(from.goods) as Good[])
    .filter((g) => covers(g) && (from.goods[g] ?? 0) > 0.005)
    .sort((a, b) => Number(!!FOOD[b]?.keeps) - Number(!!FOOD[a]?.keeps) || covers(b)!.each - covers(a)!.each)
  for (const g of order) {
    const c = covers(g)!
    if (left[c.kind] <= 0.005) continue
    const k = Math.min(Math.floor((from.goods[g] ?? 0) * 100) / 100, Math.ceil((left[c.kind] / c.each) * 100) / 100)
    if (k <= 0) continue
    out[g] = k
    left[c.kind] = Math.max(0, left[c.kind] - k * c.each)
  }
  return out
}

/** Why `goods` can't go as aid from `from` to a village calling with `needs`; null if it can. */
export function aidProblem(from: Village, needs: Needs | null, goods: Goods): string | null {
  if (!needs) return "They aren't calling for aid"
  const sent: Needs = { food: 0, fuel: 0, clothes: 0, shoes: 0 }
  const entries = Object.entries(goods).filter(([, n]) => (n ?? 0) !== 0)
  if (!entries.length) return 'Pick what to send'
  for (const [g, n] of entries) {
    const c = covers(g as Good)
    if (!c) return `They need food, fuel, clothes and shoes, not ${g.replace('_', ' ')}`
    if (!Number.isFinite(n) || (n ?? 0) < 0) return 'Send a positive amount'
    if ((from.goods[g as Good] ?? 0) + 1e-9 < (n ?? 0)) return `You don't have that much ${g.replace('_', ' ')}`
    sent[c.kind] += (n ?? 0) * c.each
  }
  for (const k of Object.keys(sent) as NeedKind[]) {
    if (sent[k] > 0 && needs[k] <= 0.005) return `They have enough ${k}`
    // up to one unit over (goods come in hundredths of a unit)
    const unit = Math.max(...entries.map(([g]) => covers(g as Good)).filter((c) => c?.kind === k).map((c) => c!.each), 0)
    if (sent[k] > needs[k] + unit * 0.01 + 1e-6) return `More ${k} than they need tonight`
  }
  return null
}

/** Keep only today's helpers on the village's list (see Village.aided). */
export function aidedToday(v: Village, date: ISODate): string[] {
  return v.aided?.date === date ? v.aided.from : []
}

