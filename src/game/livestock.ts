/** Oxen and donkeys: animals a village owns, counted by the head (sheep live in their pens, see herds.ts).
 *
 *  None come from nothing: they're bought from herders (see market.ts) and then bred. In a settled world they
 *  live in stables (STABLE_HOLDS a stable, with a stable hand to keep them); a nomad camp's walk with the wagons
 *  and graze (graze.ts). Each spring a herd of two or more grows (OX_BIRTH, DONKEY_BIRTH), as far as there's room.
 *  Donkeys are pack animals and never go for meat.
 *
 *  What they do: a caravan's donkeys carry DONKEY_LOAD each; oxen pull carts (a pair to a cart, CART_LOAD a cart)
 *  where there's road to roll on and a cart shed to keep the carts. Pure, like the rest of the rules. */
import type { Village } from './types'
import type { Building } from './types'

/** Oxen and donkeys a stable keeps. */
export const STABLE_HOLDS = 16
/** What a donkey carries on a caravan, in pounds. */
export const DONKEY_LOAD = 200
/** What an ox cart carries on the road (a pair of oxen to each), in pounds. */
export const CART_LOAD = 1000
/** Calves and foals each spring, as a share of the herd (a herd of two or more). */
export const OX_BIRTH = 0.25
export const DONKEY_BIRTH = 0.2
/** What the beasts eat, in sheep (graze.ts counts its pasture in sheep). */
export const DONKEY_SHEEP = 2

const finished = (v: Village, type: string) => v.buildings.filter((b) => b.type === type && b.progress >= 1)

export const oxenOf = (v: Village) => Math.floor(v.goods.ox ?? 0)
export const donkeysOf = (v: Village) => Math.floor(v.goods.donkey ?? 0)

/** Room for oxen and donkeys: a settled village's stables (a nomad camp's are only limited by its pasture). */
export const stableRoom = (v: Village) => finished(v, 'stable').length * STABLE_HOLDS

/** Which of the village's beasts a caravan can take: donkeys, and oxen with carts. Only the ones a staffed stable
 *  keeps (a nomad camp's all go). */
export function beastsAtWork(v: Village, staffed: (b: Building) => boolean) {
  const stable = v.nomad || finished(v, 'stable').some(staffed)
  const carts = finished(v, 'cart_shed').some(staffed) && stable
  return { donkeys: stable ? donkeysOf(v) : 0, carts: carts ? Math.floor(oxenOf(v) / 2) : 0 }
}

/** Spring: calves and foals, as far as `room` (heads) allows; returns how many of each were born. */
export function breed(v: Village, room: number): { ox: number; donkey: number } {
  const want = (n: number, rate: number) => (n >= 2 ? Math.floor(n * rate) : 0)
  let ox = want(oxenOf(v), OX_BIRTH), donkey = want(donkeysOf(v), DONKEY_BIRTH)
  room = Math.max(0, Math.floor(room))
  if (ox + donkey > room) {
    // share the room by how many each herd would bear
    const all = ox + donkey
    const o = Math.floor(room * ox / all)
    donkey = Math.min(donkey, room - o)
    ox = o
  }
  if (ox) v.goods.ox = (v.goods.ox ?? 0) + ox
  if (donkey) v.goods.donkey = (v.goods.donkey ?? 0) + donkey
  return { ox, donkey }
}
