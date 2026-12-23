/** Where a nomad camp's goods are, and the weather and the goblins on what's left out.
 *
 *  A camp keeps its goods in its wagons. The hearth, living and store wagons are covered (canvas); a workshop wagon's
 *  bed and a cart are open. Each night the goods are stowed: finished goods (tools, kit, clothes, fittings: see
 *  isFinished) in the chests of the hearth and living wagons, and nowhere else under cover; then the people's food
 *  under canvas, then the rest of what spoils in the rain (RAIN_SPOILS), hay after it, then the rest by worth (the
 *  dearest under cover); then the open carts; what's left lies on the ground. A
 *  camp hay barn keeps HAY_BARN loads of hay dry while the camp is by it.
 *
 *  In the open (an open cart or the ground), what spoils in the rain loses RAIN_ROT a night (hay HAY_ROT). On the
 *  ground, goblins from a camp within GOBLIN_REACH carry off GOBLIN_TAKE of everything a night.
 *
 *  A cart is pulled by one ox or one donkey (whatever's left once the big wagons have their yokes); with none it's a
 *  handcart, pushed by two people, carrying HANDCART. Carts away with a caravan carry nothing at home, nor do store
 *  wagons (a caravan can take them too: they go with their own yoke, and what was in them is left out at home).
 *
 *  Pure, like the rest of the rules. Settled worlds don't use any of this. */
import { BUILDINGS, FOOD, goodKind, isBulk, LIVESTOCK, type Good, type Goods } from './data'
import { VALUE, WAGON_LB, WEIGHT } from './market'
import { distance } from '../world/hex'
import { rngFor } from '../world/rng'
import { dogJobs, WATCH_ALL, WATCH_CUT } from './livestock'
import type { Building, GameState, Village } from './types'

/** Pounds the hearth wagon carries (covered), and the finished goods its chest keeps besides. */
export const HEARTH_CARRY = 500
export const HEARTH_CHEST = 400
/** Made things that are raw stuff for another trade, not finished goods: they ride in the store wagons. */
const MATERIALS: readonly Good[] = ['cloth', 'linen', 'leather', 'copper', 'iron', 'pig_iron', 'bronze', 'steel', 'silver', 'lead', 'pitch', 'gunpowder', 'shot', 'cannonballs', 'cannon', 'ram', 'siege_tower', 'sea_ship']
/** Finished goods: what's made to be used (tools, kit, clothes and shoes, fittings, wheels, tents) and treasures.
 *  They're kept in the chests of the hearth and living wagons (HEARTH_CHEST, a living wagon's `chest`). */
export const isFinished = (g: Good) => (goodKind(g) === 'made' || goodKind(g) === 'treasure') && !isBulk(g) && !MATERIALS.includes(g)
/** What a cart carries pulled by an ox or a donkey, and pushed by hand. */
export const CART_CARRY = 1000
export const HANDCART = 300
/** Oxen to each big wagon (the hearth wagon's too); a cart takes one ox or donkey. */
export const OXEN_PER_WAGON = 2
/** Loads a camp barn keeps dry (hay first, then the rest that spoils in the rain), and the oxen and donkeys it
 *  shelters from goblins. */
export const HAY_BARN = 10
export const BARN_BEASTS = 8
/** Goods that spoil in the rain, and how much a night in the open. */
export const RAIN_SPOILS: readonly Good[] = ['hay', 'grain', 'barley', 'maize', 'flour', 'barley_flour', 'cornmeal', 'bread', 'barley_bread', 'cornbread', 'biscuit', 'wool', 'cloth', 'linen']
export const RAIN_ROT = 0.1
export const HAY_ROT = 0.25
/** How far goblins come to pick over what a camp leaves on the ground, and what they take a night. */
export const GOBLIN_REACH = 20
export const GOBLIN_TAKE = 0.1
/** Animals goblins nearby drive off a night: Poisson, this many on average (an ox or a donkey, the likelier the
 *  more of them there are, past what a barn shelters; sheep are safe in their pens). */
export const GOBLIN_BEASTS = 0.1

/** A Poisson draw with mean `mean`, from a uniform source. */
export function poisson(mean: number, u: () => number): number {
  const L = Math.exp(-mean)
  let k = 0, p = u()
  while (p > L) { k++; p *= u() }
  return k
}

const r2 = (x: number) => Math.round(x * 100) / 100
const finished = (v: Village) => v.buildings.filter((b) => b.progress >= 1)

/** Is a wagon open to the weather (a workshop wagon's bed, a cart)? */
export const isOpen = (b: { type: Building['type'] }) => !!BUILDINGS[b.type].open
/** The big wagons that need a yoke of oxen each: the hearth wagon and every wagon but carts. */
export const bigWagons = (v: Village) => 1 + finished(v).filter((b) => BUILDINGS[b.type].wagon && b.type !== 'cart').length
/** Carts at home (not away with a caravan). */
export function cartsHome(v: Village, at?: string): number {
  const all = finished(v).filter((b) => b.type === 'cart').length
  return Math.max(0, all - cartsAway(v, at))
}
/** Carts away with caravans now. */
export const cartsAway = (v: Village, at?: string) => (v.cartsOut ?? []).filter((c) => !at || c.until > at).reduce((a, c) => a + c.n, 0)
/** Store wagons away with caravans now (they take their own yoke of oxen, and their cover goes with them). */
export const wagonsAway = (v: Village, at?: string) => (v.cartsOut ?? []).filter((c) => !at || c.until > at).reduce((a, c) => a + (c.wagons ?? 0), 0)
/** Store wagons at home, free to go with a caravan. */
export const storeWagonsHome = (v: Village, at?: string) => Math.max(0, finished(v).filter((b) => b.type === 'store_wagon').length - wagonsAway(v, at))
/** Beasts free to pull carts: the oxen past the big wagons' yokes, and the donkeys. */
export const pullers = (v: Village) => Math.max(0, Math.floor(v.goods.ox ?? 0) - bigWagons(v) * OXEN_PER_WAGON) + Math.floor(v.goods.donkey ?? 0)
/** What `n` carts carry with the beasts there are (the rest pushed by hand). */
export const cartCarry = (v: Village, n: number) => Math.min(n, pullers(v)) * CART_CARRY + Math.max(0, n - pullers(v)) * HANDCART

/** What the camp's wagons hold: finished goods in the chests, the rest under canvas, and in the open (wagon beds
 *  and the carts at home). */
export function holds(v: Village, at?: string): { chest: number; covered: number; open: number } {
  let covered = HEARTH_CARRY, open = 0, chest = HEARTH_CHEST
  // store wagons away with a caravan carry nothing at home
  let gone = wagonsAway(v, at)
  for (const b of finished(v)) {
    const def = BUILDINGS[b.type]
    if (!def.wagon || b.type === 'cart') continue
    if (b.type === 'store_wagon' && gone > 0) { gone--; continue }
    chest += def.chest ?? 0
    if (isOpen(b)) open += def.carries ?? 0
    else covered += def.carries ?? 0
  }
  return { chest, covered, open: open + cartCarry(v, cartsHome(v, at)) }
}

/** The camp's own barns within reach (`near` says what's in reach). */
const barnsNear = (v: Village, near: (b: Building) => boolean) => finished(v).filter((b) => b.type === 'hay_barn' && near(b)).length
/** Pounds the barns in reach keep dry. */
export const barnRoom = (v: Village, near: (b: Building) => boolean) => barnsNear(v, near) * HAY_BARN * WAGON_LB
/** Oxen and donkeys sheltered from goblins in the barns. */
export const barnBeasts = (v: Village, near: (b: Building) => boolean) => barnsNear(v, near) * BARN_BEASTS

export interface Stowed { chest: Goods; covered: Goods; open: Goods; ground: Goods; barn: Goods }

/** The places goods go, in the order they're filled (the ground takes whatever is left). */
export const STOW_PLACES = ['barn', 'chest', 'covered', 'open', 'ground'] as const
export type StowPlace = typeof STOW_PLACES[number]
/** Places a player can keep goods out of (the ground takes anything). */
export const FILTERED = ['barn', 'chest', 'covered', 'open'] as const
export type Filtered = typeof FILTERED[number]
/** A player's filters, like a stockpile's: for each place, the goods kept out of it. Every place takes every good it
 *  can unless it's listed here, so a good that's new to the camp goes in by the usual rule. */
export type StowPlan = Partial<Record<Filtered, Good[]>>
/** Can this good go in this place at all? The chests take finished goods only, and finished goods go in no other cover. */
export const stowsIn = (g: Good, at: StowPlace) => at === 'chest' ? isFinished(g) : at === 'covered' || at === 'barn' ? !isFinished(g) : true
/** Does this place take this good, with the player's filters? */
export const takes = (plan: StowPlan | undefined, g: Good, at: StowPlace) => stowsIn(g, at) && (at === 'ground' || !plan?.[at]?.includes(g))
/** What's wrong with a set of filters, if anything. */
export function stowPlanProblem(plan: StowPlan): string | null {
  if (!plan || typeof plan !== 'object') return 'Not a set of filters'
  for (const [at, list] of Object.entries(plan)) {
    if (!(FILTERED as readonly string[]).includes(at)) return 'No such place'
    if (!Array.isArray(list) || list.length > 200) return 'Not a list of goods'
    if (new Set(list).size !== list.length) return 'A good is listed twice'
    for (const g of list) if (!(g in WEIGHT) || LIVESTOCK.includes(g) || g === 'sea_ship') return 'That is not something you stow'
  }
  return null
}

/** Where each good is tonight: food under canvas first, then rain-spoilers (hay last of them), the dearest first, then the open carts, then the
 *  ground (the cheapest for its weight end up there). Animals walk, and aren't stowed. */
export function stow(v: Village, near: (b: Building) => boolean, at?: string): Stowed {
  const out: Stowed = { chest: {}, covered: {}, open: {}, ground: {}, barn: {} }
  const left: Goods = {}
  for (const [g, n] of Object.entries(v.goods) as [Good, number][]) if (n > 0 && WEIGHT[g] > 0 && !LIVESTOCK.includes(g) && g !== 'sea_ship') left[g] = n
  const room = holds(v, at)
  const worth = (g: Good) => VALUE[g] / Math.max(1e-9, WEIGHT[g])
  const fill = (into: Goods, lb: number, order: Good[]) => {
    for (const g of order) {
      if (lb <= 1e-9) break
      const n = left[g] ?? 0
      if (n <= 0) continue
      const k = Math.min(n, lb / WEIGHT[g])
      into[g] = r2((into[g] ?? 0) + k)
      left[g] = n - k
      lb -= k * WEIGHT[g]
    }
  }
  // the player's filters keep goods out of a place (they go on to the next that takes them)
  const usual = (at: StowPlace, order: Good[]) => order.filter((g) => takes(v.stowing, g, at))
  const all = () => (Object.keys(left) as Good[]).filter((g) => (left[g] ?? 0) > 1e-9)
  // the barns first: hay, then the rest that spoils in the rain (the barn is the place for bulk)
  const barnLb = barnRoom(v, near)
  if (barnLb > 0) fill(out.barn, barnLb, usual('barn', ['hay', ...all().filter((g) => g !== 'hay' && RAIN_SPOILS.includes(g)).sort((a, b) => worth(a) - worth(b))]))
  // finished goods in the chests, the dearest first; what doesn't fit can't go in with the freight
  fill(out.chest, room.chest, usual('chest', all().filter(isFinished).sort((a, b) => worth(b) - worth(a))))
  const goods = all()
  const wet = goods.filter((g) => RAIN_SPOILS.includes(g)).sort((a, b) => worth(b) - worth(a))
  const dry = goods.filter((g) => !RAIN_SPOILS.includes(g)).sort((a, b) => worth(b) - worth(a))
  // under canvas: the people's food first (what spoils in the rain, then what keeps), then the rest that spoils in the
  // rain, then hay (bulky and cheap: it goes in once the food is in), then the rest by worth
  const food = (g: Good) => !!FOOD[g]
  fill(out.covered, room.covered, usual('covered', [...wet.filter(food), ...dry.filter(food), ...wet.filter((g) => !food(g) && g !== 'hay'), ...wet.filter((g) => g === 'hay'), ...dry.filter((g) => !food(g) && !isFinished(g))]))
  // in the open: the dry goods first (they come to no harm there), then what's left of the wet
  fill(out.open, room.open, usual('open', [...dry, ...wet]))
  for (const [g, n] of Object.entries(left) as [Good, number][]) if (n > 1e-6) out.ground[g] = r2(n)
  for (const k of ['chest', 'covered', 'open', 'ground', 'barn'] as const) for (const [g, n] of Object.entries(out[k])) if (!((n ?? 0) > 0.005)) delete out[k][g as Good]
  return out
}

/** Goblins near enough to pick over what a camp leaves on the ground: the nearest goblin camp within reach. */
export function goblinsNear(s: GameState, v: Village) {
  return s.lairs.filter((l) => l.kind === 'goblins' && !l.cleared && distance(l, v) <= GOBLIN_REACH).sort((a, b) => distance(a, v) - distance(b, v))[0] ?? null
}

/** A night: the rain on what's in the open, and the goblins on what's on the ground. Returns what was lost. */
export function weatherNight(s: GameState, v: Village, near: (b: Building) => boolean, at: string): { rotted: Goods; stolen: Goods } {
  const st = stow(v, near, at)
  const rotted: Goods = {}, stolen: Goods = {}
  const take = (g: Good, n: number, into: Goods) => {
    n = r2(Math.min(n, v.goods[g] ?? 0))
    if (n <= 0) return
    v.goods[g] = r2((v.goods[g] ?? 0) - n)
    if ((v.goods[g] ?? 0) <= 1e-6) delete v.goods[g]
    into[g] = r2((into[g] ?? 0) + n)
  }
  for (const where of [st.open, st.ground]) for (const [g, n] of Object.entries(where) as [Good, number][]) {
    if (RAIN_SPOILS.includes(g)) take(g, n * (g === 'hay' ? HAY_ROT : RAIN_ROT), rotted)
  }
  // watchdogs bark them off: half as much goes, and with enough of them no beast at all
  const watch = goblinsNear(s, v) ? dogJobs(v).watch : 0
  const cut = watch > 0 ? WATCH_CUT : 1
  if (goblinsNear(s, v) && watch < WATCH_ALL) {
    // and they drive off an animal now and then
    const rng = rngFor(s.worldSeed, 'goblin-beasts', v.id, at)
    for (let k = poisson(GOBLIN_BEASTS * cut, rng); k > 0; k--) {
      // the barns shelter oxen first, then donkeys
      let safe = barnBeasts(v, near)
      const ox = Math.max(0, Math.floor(v.goods.ox ?? 0) - safe)
      safe = Math.max(0, safe - Math.floor(v.goods.ox ?? 0))
      // (sheep are safe in their pens)
      const herd = [ox, Math.max(0, Math.floor(v.goods.donkey ?? 0) - safe)]
      const all = herd.reduce((a, n) => a + n, 0)
      if (!all) break
      let pick = Math.floor(rng() * all), j = 0
      while (pick >= herd[j]) pick -= herd[j++]
      take(j === 0 ? 'ox' : 'donkey', 1, stolen)
    }
  }
  if (goblinsNear(s, v)) for (const [g, n] of Object.entries(st.ground) as [Good, number][]) {
    const still = Math.min(n, v.goods[g] ?? 0)
    // whole things go whole (a goblin can't carry off half an anvil): a bulk good by the tenth of a load
    const k = WEIGHT[g] >= WAGON_LB / 2 ? r2(still * GOBLIN_TAKE * cut) : Math.floor(still * GOBLIN_TAKE * cut)
    if (k > 0) take(g, k, stolen)
  }
  return { rotted, stolen }
}
