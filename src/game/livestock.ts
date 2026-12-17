/** Oxen and donkeys: animals a village owns, counted by the head (sheep live in their pens, see herds.ts).
 *
 *  None come from nothing: they're bought from herders (see market.ts) and then bred. In a settled world they
 *  live in stables (STABLE_HOLDS a stable, with a stable hand to keep them); a nomad camp's walk with the wagons
 *  and graze (graze.ts). Each spring a herd of two or more grows (OX_BIRTH, DONKEY_BIRTH), as far as there's room.
 *  Donkeys are pack animals and never go for meat.
 *
 *  What they do: a caravan's donkeys carry DONKEY_LOAD each; oxen pull carts (a pair to a cart, CART_LOAD a cart)
 *  where there's road to roll on and a cart shed to keep the carts. Pure, like the rest of the rules. */
import type { Building, Village } from './types'
import { FOOD, type Good } from './data'

/** Oxen and donkeys a stable keeps (with a hayloft, level 2, HAYLOFT_HOLDS: fodder enough over its head for more),
 *  and how many one stable hand looks after. */
export const STABLE_HOLDS = 16
export const HAYLOFT_HOLDS = 24
export const holdsIn = (b: Building) => ((b.level ?? 1) >= 2 ? HAYLOFT_HOLDS : STABLE_HOLDS)
export const PER_STABLE_HAND = 8
/** On a caravan, each person leads this many donkeys, or drives one ox cart. */
export const LEADS = 3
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
export const stableRoom = (v: Village) => finished(v, 'stable').reduce((a, b) => a + holdsIn(b), 0)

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

// ------------------------------------------------------------------ dogs

/** What a dog eats a night (rations), from these: never raw grain. Dogs eat only from what's left once everyone has
 *  eaten; short of that, they go hungry so the people don't. */
export const DOG_EATS = 0.5
export const DOG_FOOD: readonly Good[] = ['game', 'cured_meat', 'fish', 'smoked_fish', 'bread', 'barley_bread', 'cornbread', 'biscuit', 'milk']
/** Pups each spring, as a share of the pack (two or more), as far as there are no more dogs than PEOPLE_PER_DOG allow. */
export const DOG_BIRTH = 0.5
export const PEOPLE_PER_DOG = 4
/** Hounds a hunting lodge keeps, and what they bring in; a sheepdog to each pen, and what it adds. */
export const HOUNDS = 2
export const HOUND_LIFT = 0.3
export const SHEEPDOG_LIFT = 0.2
/** Watchdogs halve what goblins take a night, and with WATCH_ALL of them no beast goes. */
export const WATCH_CUT = 0.5
export const WATCH_ALL = 3

export const dogsOf = (v: Village) => Math.floor(v.goods.dog ?? 0)
/** Dogs that ate last night (only they work). */
export const fedDogs = (v: Village) => Math.floor(dogsOf(v) * (v.dogsFed ?? 1) + 1e-9)

/** Where the fed dogs work: hounds at the hunting lodges, a sheepdog at each sheep pen, the rest on watch. */
export function dogJobs(v: Village): { hounds: Record<string, number>; sheepdogs: Record<string, number>; watch: number } {
  let left = fedDogs(v)
  const hounds: Record<string, number> = {}, sheepdogs: Record<string, number> = {}
  for (const b of finished(v, 'hunting_lodge')) { const n = Math.min(HOUNDS, left); if (n) hounds[b.id] = n; left -= n }
  for (const b of finished(v, 'pen')) { if (left <= 0) break; sheepdogs[b.id] = 1; left-- }
  return { hounds, sheepdogs, watch: left }
}

/** After the people have eaten: the dogs eat from what's left (DOG_FOOD). Records the share that ate. */
export function feedDogs(v: Village, peopleShort: boolean): number {
  const n = dogsOf(v)
  if (!n) { delete v.dogsFed; return 0 }
  if (peopleShort) { v.dogsFed = 0; return 0 }
  let need = n * DOG_EATS
  for (const g of DOG_FOOD) {
    const f = FOOD[g]
    if (!f || need <= 1e-9) continue
    const k = Math.min(v.goods[g] ?? 0, need / f.value)
    if (k <= 0) continue
    v.goods[g] = Math.round(((v.goods[g] ?? 0) - k) * 1000) / 1000
    if ((v.goods[g] ?? 0) <= 1e-9) delete v.goods[g]
    need -= k * f.value
  }
  const fed = Math.max(0, Math.min(1, 1 - need / (n * DOG_EATS)))
  if (fed >= 1) delete v.dogsFed
  else v.dogsFed = Math.round(fed * 100) / 100
  return n * DOG_EATS - Math.max(0, need)
}

/** Spring: pups, as far as the village has people to keep them. */
export function whelp(v: Village, people: number): number {
  const n = dogsOf(v)
  if (n < 2) return 0
  const pups = Math.max(0, Math.min(Math.floor(n * DOG_BIRTH), Math.floor(people / PEOPLE_PER_DOG) - n))
  if (pups) v.goods.dog = (v.goods.dog ?? 0) + pups
  return pups
}

// ------------------------------------------------------------------ dung

/** Dung a night, by the head (in sheep's worth): nothing stored, it goes straight where it's needed. */
export const DUNG: Partial<Record<Good, number>> = { sheep: 1, donkey: 2, ox: 3 }
/** What a full night's work takes: nitre beds (saltpetre is leached from dung heaps) and a mine's mushroom beds. */
export const DUNG_NEED: Partial<Record<string, number>> = { nitre_beds: 20, mushrooms: 6, manured: 10 }

/** The dung the village's animals give a night. */
export const dungOf = (v: Village, sheep: number) =>
  sheep * (DUNG.sheep ?? 0) + Math.floor(v.goods.ox ?? 0) * (DUNG.ox ?? 0) + Math.floor(v.goods.donkey ?? 0) * (DUNG.donkey ?? 0)
/** What the village's nitre beds and mushroom beds need a full night. */
export const dungNeed = (v: Village) => v.buildings.reduce((a, b) => a + (b.progress < 1 ? 0 : b.type === 'nitre_beds' ? DUNG_NEED.nitre_beds ?? 0 : b.type === 'mine' && b.beds ? DUNG_NEED.mushrooms ?? 0 : b.type === 'irrigation' && (b.level ?? 1) >= 2 ? DUNG_NEED.manured ?? 0 : 0), 0)
/** How far the dung goes: 1 if there's enough for all of them, less and they all slow alike. */
export const dungShare = (v: Village, sheep: number) => { const need = dungNeed(v); return need > 0 ? Math.min(1, dungOf(v, sheep) / need) : 1 }

/** Share the village's oxen and donkeys among its stables (each keeps a count, for its crew: see needOf). */
export function settleStables(v: Village) {
  if (v.nomad) return
  const stables = finished(v, 'stable')
  let left = Math.floor(v.goods.ox ?? 0) + Math.floor(v.goods.donkey ?? 0)
  for (const b of stables) {
    const k = Math.min(holdsIn(b), left)
    if (k) b.keeps = k
    else delete b.keeps
    left -= k
  }
}

/** Who does what on a caravan of `crew` people: carts first where a cart carries more than a string of donkeys
 *  (on good road), donkeys first otherwise. */
export function leadOut(crew: number, carts: number, donkeys: number, cartLb: number, donkeyLb: number) {
  const cartFirst = cartLb >= LEADS * donkeyLb
  let people = crew, c = 0, d = 0
  if (cartFirst) { c = Math.min(carts, people); people -= c; d = Math.min(donkeys, people * LEADS) }
  else { d = Math.min(donkeys, people * LEADS); people -= Math.ceil(d / LEADS); c = Math.min(carts, Math.max(0, people)) }
  return { carts: c, donkeys: d }
}
