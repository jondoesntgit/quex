/** Merchants: travelling traders who call at each village every day (not on
 *  the Sabbath) and barter, Dwarf Fortress style. Each kind of merchant
 *  carries its own wares and wants its own goods; you pick what you'd like
 *  from their packs and what you'll hand over from your stores, and they
 *  accept when your side is worth enough to them.
 *
 *  How well connected a village is decides who comes and on what terms: a
 *  coast brings ships, a river brings barges, a road network brings overland
 *  caravans, and a pedlar always walks in. A remote village with none of these
 *  gets only the pedlar, with a thin pack and steep prices.
 *
 *  Everything here is a pure function of the world, the state and the day, so
 *  every client agrees on what's for sale. */
import { islandOf } from '../world/modes'
import { spiral } from '../world/hex'
import { COPPER_PER_SILVER, priced } from './prices'
import { treeCount } from '../world/land'
import { clayAt, outpostRadius } from './reducer'
import { rngFor } from '../world/rng'
import type { World } from '../world/types'
import { addDays, isSabbath } from './calendar'
import { GOODS, type Good, type Goods } from './data'
import type { GameState, ISODate, Village } from './types'
import { herdLeft, herdersNear, nearOf, onShore, postNear } from './nomad'

/** What a good is worth, in grain, as set by hand: what nobody makes (crops, flocks, game, gathered goods, loot,
 *  trophies, livestock) keeps it; everything made is worked out from the work that goes into it (see prices.ts),
 *  and these only share a workshop's worth among the things it makes at once. */
export const BASE_VALUE: Record<Good, number> = {
  grain: 1, barley: 0.9, maize: 0.9, linseed: 1.2, flour: 1.1, barley_flour: 1, cornmeal: 1, barley_bread: 1.8, cornbread: 1.8, quern: 3, hay: 0.6, fish: 1, timber: 1, peat: 1, rice: 1, stone: 1, clay: 1, berries: 1.5, game: 1.5, wool: 1.5, herbs: 2, worts: 1, turnips: 1.3, salt: 0.0267,
  copper_ore: 2, chalcopyrite: 1.5, limonite: 2, iron_ore: 2.5, magnetite: 3, silver_ore: 4, tin: 6,
  bread: 2, smoked_fish: 2.5, cheese: 0.2, milk: 0.1, cured_meat: 0.22, biscuit: 2, dried_peas: 1.5, honey: 4, bricks: 2, charcoal: 1.5, coal: 1.2, coke: 2.2, planks: 2, leather: 3, cloth: 4,
  copper: 5, iron: 7, pig_iron: 5, bronze: 10, steel: 15, silver: 50,
  relic: 25, dragon_scale: 40,
  tusk_ivory: 45, warg_pelt: 30, war_banner: 35, black_iron: 40, amber: 30, chieftain_torc: 60, war_horn: 35, troll_pearl: 70, goblin_gold: 50,
  glass_beads: 12, silk_scarf: 18, spice_box: 22, porcelain_cup: 35, jade_figure: 45, astrolabe: 80,
  saltpetre: 4, sulfur: 4, gunpowder: 12, cannonballs: 6, musket: 25, cannon: 120, ram: 30, siege_tower: 60,
  flax: 1.2, linen: 3.5, clothes: 0.6, shoes: 0.4, sheep: 14, donkey: 12, dog: 4, gem: 30, dried_mushrooms: 0.3, marble: 4, ashlar: 3.5, marble_slab: 9, sea_ship: 60, tent: 12, wheel: 2, ox: 30, forge_kit: 30, loom: 12, workbench: 14, smoking_rack: 8, field_oven: 20, scythe: 8, fishing_spear: 6, boat: 25, hunting_bow: 5, mine_cart: 12, ploughshare: 9, pot: 4, stove: 18, anvil: 25, musket_barrel: 10, lead: 6, shot: 0.6, pitch: 3, spear: 5, sword: 14, bow: 4, shield: 5, helmet: 5, jerkin: 5, mail: 22, ladder: 2,
}

/** What a good is worth to a merchant, in grain (see prices.ts). Copper and silver are the currency (no gold in
 *  Quex): every merchant takes them at face value and none sells them; prices are shown in copper, or silver at
 *  COPPER_PER_SILVER copper. A worker's day comes to about half a copper. */
export const VALUE: Record<Good, number> = priced(BASE_VALUE)

/** A worth (in grain) as copper. */
export const inCopper = (x: number) => x / VALUE.copper
export { COPPER_PER_SILVER }

/** What one unit of each good weighs, in pounds. Bulk goods (timber, stone, clay, bricks, ore) come in
 *  wagon loads of WAGON_LB. Food comes in units worth FOOD[g].value rations, at the weight a ration of it
 *  really has (grain 2 lb, bread 1.5, fresh fish 4, cheese 1.6, berries 5...). Metals are counted in
 *  ingots (copper, iron, bronze, steel 50 lb; tin 25; silver 12). Planks are seasoned and squared, with no bark,
 *  offcuts or sap: half the weight of the green logs they were sawn from, so they travel twice as far a wagon. Cheese and cured meat are counted in rations, and salt in pinches (one a ration). */
export const WAGON_LB = 1000
export const WEIGHT: Record<Good, number> = {
  grain: 20, barley: 20, maize: 20, flour: 20, barley_flour: 20, cornmeal: 20, barley_bread: 22, cornbread: 22, linseed: 20, quern: 60, hay: 1000, fish: 40, timber: 1000, peat: 800, rice: 20, stone: 1000, clay: 1000, berries: 40, game: 30, wool: 400, herbs: 100, worts: 30, turnips: 50, salt: 0.05,
  copper_ore: 1000, chalcopyrite: 1000, limonite: 1000, iron_ore: 1000, magnetite: 1000, silver_ore: 1000, tin: 25,
  bread: 22, smoked_fish: 18, cheese: 1.6, milk: 3, cured_meat: 1.2, biscuit: 12, dried_peas: 15, honey: 14, bricks: 1000, charcoal: 500, coal: 600, coke: 300, planks: 500, leather: 200, cloth: 200,
  copper: 50, iron: 50, pig_iron: 50, bronze: 50, steel: 50, silver: 12,
  relic: 10, dragon_scale: 50,
  tusk_ivory: 20, warg_pelt: 15, war_banner: 10, black_iron: 50, amber: 2, chieftain_torc: 3, war_horn: 25, troll_pearl: 1, goblin_gold: 12,
  glass_beads: 0.5, silk_scarf: 0.3, spice_box: 3, porcelain_cup: 1, jade_figure: 2, astrolabe: 6,
  saltpetre: 200, sulfur: 200, gunpowder: 200, cannonballs: 1000, musket: 20, cannon: 1500, ram: 800, siege_tower: 4000,
  flax: 400, linen: 150, clothes: 6, shoes: 2, sheep: 120, donkey: 400, dog: 60, gem: 0.1, dried_mushrooms: 0.3, marble: 1000, ashlar: 1000, marble_slab: 1000, sea_ship: 20000, tent: 40, wheel: 60, ox: 1500, forge_kit: 400, loom: 200, workbench: 200, smoking_rack: 100, field_oven: 300, scythe: 6, fishing_spear: 8, boat: 3, hunting_bow: 6, mine_cart: 4, ploughshare: 6, pot: 12, stove: 3, anvil: 150, musket_barrel: 10, lead: 50, shot: 500, pitch: 40, spear: 6, sword: 4, bow: 3, shield: 10, helmet: 5, jerkin: 8, mail: 25, ladder: 40,
}

/** Goods that go on their own feet (or float): never part of a load. */
export const WALKS: readonly Good[] = ['ox', 'sheep', 'donkey', 'dog', 'sea_ship']
/** Boats and ships: bought and sold only with a merchant ship tied up at a harbour (see Merchant.docked), and never
 *  sent by caravan. */
export const VESSELS: readonly Good[] = ['boat', 'sea_ship']
/** What goods weigh to carry, in pounds (animals walk and ships float: they weigh nothing on a cart). */
export const weightOf = (g: Goods) => Object.entries(g).reduce((a, [x, n]) => a + (WALKS.includes(x as Good) ? 0 : (n ?? 0) * WEIGHT[x as Good]), 0)

export type MerchantKind = 'ship' | 'barge' | 'caravan' | 'pedlar' | 'herder' | 'miner' | 'woodsman'

interface Kind {
  name: string
  blurb: string
  /** what they may carry (a day's pack is drawn from this) */
  pool: Good[]
  /** what they'd pay extra for */
  wants: Good[]
  /** a bigger or smaller pack than usual */
  size: number
}

import { HAYLOFT_HOLDS, stableRoom, STABLE_HOLDS } from './livestock'
export const KINDS: Record<MerchantKind, Kind> = {
  ship: {
    name: 'Sea traders', blurb: 'A trading ship from over the horizon.', size: 1.4,
    pool: ['tin', 'salt', 'cloth', 'iron', 'bronze', 'smoked_fish', 'planks', 'herbs'],
    wants: ['linen', 'cloth', 'cheese', 'smoked_fish', 'planks', 'relic', 'dragon_scale', 'tusk_ivory', 'troll_pearl', 'chieftain_torc', 'goblin_gold', 'porcelain_cup', 'jade_figure', 'astrolabe'],
  },
  barge: {
    name: 'River barge', blurb: 'Bargemen poling goods up and down the river.', size: 1.2,
    pool: ['grain', 'flour', 'clay', 'fish', 'bread', 'planks', 'charcoal', 'bricks', 'berries', 'linseed'],
    wants: ['bread', 'bricks', 'cheese', 'cured_meat', 'pot', 'warg_pelt', 'black_iron'],
  },
  caravan: {
    name: 'Overland caravan', blurb: 'Pack mules up the long roads.', size: 1,
    pool: ['tin', 'leather', 'cloth', 'cheese', 'wool', 'copper_ore', 'iron_ore', 'stone', 'bricks', 'clothes', 'shoes', 'quern', 'linseed'],
    wants: ['bread', 'smoked_fish', 'cured_meat', 'linen', 'planks', 'war_banner', 'war_horn', 'tusk_ivory', 'chieftain_torc', 'glass_beads', 'silk_scarf', 'spice_box'],
  },
  herder: {
    name: 'Herders', blurb: 'Herdsmen driving their flocks: cheese, wool and meat, and sheep, oxen and donkeys to sell.', size: 0.9,
    pool: ['cheese', 'wool', 'cured_meat', 'leather'],
    wants: ['bread', 'cloth', 'shoes', 'pot', 'scythe', 'hunting_bow', 'biscuit'],
  },
  miner: {
    name: 'Miners', blurb: 'Miners up from their outpost, with ore, stone and a little metal, hungry for food and timber.', size: 1,
    pool: ['stone', 'copper_ore', 'limonite', 'iron_ore', 'coal', 'copper', 'iron', 'tin'],
    wants: ['bread', 'cheese', 'cured_meat', 'smoked_fish', 'mine_cart', 'pot', 'clothes', 'shoes'],
  },
  woodsman: {
    name: 'Woodsmen', blurb: 'Woodsmen from the sawmill village, with logs, sawn planks, charcoal and pitch.', size: 1,
    pool: ['timber', 'planks', 'charcoal', 'pitch', 'game', 'leather', 'workbench', 'smoking_rack'],
    wants: ['bread', 'cheese', 'scythe', 'cloth', 'pot', 'clothes'],
  },
  pedlar: {
    name: 'Pedlar', blurb: 'A lone pedlar with a pack on their back.', size: 0.6,
    pool: ['berries', 'herbs', 'salt', 'game', 'wool', 'timber', 'clay', 'leather', 'clothes', 'shoes', 'quern'],
    wants: ['bread', 'cheese', 'smoked_fish', 'linen', 'cloth', 'amber', 'goblin_gold'],
  },
}

/** Merchants want finished goods (and trophies), never raw ones: they pay WANT times the usual for them, but only
 *  for a little each day (about WANT_WORTH grain-worth of each, by the size of their outfit); past that, the usual
 *  price. Goods the village bought from any merchant that day don't count, so buying from one to sell to another
 *  never pays. Goods they carry themselves are worth GLUT to them (they have plenty). */
export const WANT = 2
export const WANT_WORTH = 15
const GLUT = 0.5

/** How well a village is connected to the wider world (0 = remote, 1 = a hub). */
export interface Reach {
  score: number
  coast: boolean
  river: boolean
  /** road hexes the village has laid */
  roads: number
  market: boolean
  docks: boolean
  harbour: boolean
  shipyard: boolean
}

/** Road hexes it takes to bring the overland caravans. */
export const CARAVAN_ROADS = 4
/** ...and to bring wagons instead of mules. */
export const WAGON_ROADS = 8

export function reach(world: World, v: Village): Reach {
  const cells = new Set<number>()
  const centres = [{ col: v.col, row: v.row, radius: 2 }, ...v.outposts.map((o) => ({ ...o, radius: outpostRadius(o) }))]
  for (const t of centres) {
    for (const o of spiral(t, t.radius)) {
      if (o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height) cells.add(o.row * world.width + o.col)
    }
  }
  let coast = false, river = false
  for (const i of cells) {
    const c = world.cells[i]
    if (c.terrain === 'ocean' || c.terrain === 'shallow' || c.terrain === 'deep') coast = true
    if (c.tier > 0 && c.riverTo !== -1) river = true
  }
  const built = (type: string) => v.buildings.some((b) => b.type === type && b.progress >= 1)
  const market = built('market'), docks = built('docks'), harbour = built('harbour'), shipyard = built('shipyard')
  const roads = v.roads.length
  let score = 0
  if (coast) score += 0.3 + (docks ? 0.1 : 0) + (shipyard ? 0.1 : 0) + (harbour ? 0.2 : 0)
  if (river) score += 0.2
  score += Math.min(roads, 10) * 0.03
  if (market) score += 0.15
  return { score: Math.min(1, Math.round(score * 100) / 100), coast, river, roads, market, docks, harbour, shipyard }
}

/** Their asking price, as a multiple of a good's value, and what they pay for yours. */
export function rates(score: number) {
  return { sell: 2.4 - 1.3 * score, buy: 0.4 + 0.5 * score }
}

export interface Merchant {
  kind: MerchantKind
  name: string
  blurb: string
  /** what's left in their pack today */
  wares: Goods
  wants: Good[]
  /** asking price (multiple of value) */
  sell: number
  /** what they pay for your goods (multiple of value) */
  buy: number
  /** the most weight they can carry away */
  cap: number
  /** the weight they're carrying now (their pack plus what they've bought today) */
  load: number
  /** a merchant ship tied up at a harbour: the only one who deals in boats and ships */
  docked?: boolean
  /** how many more of each wanted good they'll pay WANT times the price for today */
  premium: Goods
}

/** The outfit a merchant comes with: bigger trade routes bring bigger ones,
 *  which carry more. */
function outfit(kind: MerchantKind, r: Reach): { name: string; blurb: string; cap: number; size: number } {
  const k = KINDS[kind]
  switch (kind) {
    case 'ship': return r.harbour
      ? { name: 'Merchant ship', blurb: 'A deep-hulled trading ship, tied up at your harbour.', cap: 60000, size: 1.6 }
      : { name: 'Coasting boat', blurb: 'A small boat working along the shore. A harbour would bring the big ships.', cap: 12000, size: 1.1 }
    case 'barge': return { name: k.name, blurb: k.blurb, cap: 30000, size: 1.1 }
    case 'caravan': return r.roads >= WAGON_ROADS
      ? { name: 'Wagon caravan', blurb: 'Ox wagons, rolling in on your long roads.', cap: 9000, size: 1.3 }
      : { name: 'Mule train', blurb: `A string of pack mules. ${WAGON_ROADS} road hexes would bring the wagons.`, cap: 3000, size: 0.9 }
    case 'pedlar': return { name: k.name, blurb: k.blurb, cap: 1200, size: 0.6 }
    case 'herder': return { name: k.name, blurb: k.blurb, cap: 6000, size: 0.9 }
    case 'miner': case 'woodsman': return { name: k.name, blurb: k.blurb, cap: 12000, size: 1 }
  }
}

/** What the pedlar always brings a village that's short of it: building basics it can't get at home. */
const STAPLES: Goods = { timber: 1, clay: 1 }

/** Staples a village is out of, or has no source of in its own land (no trees, no riverbank, marsh or clay). */
export function lacks(world: World, s: GameState, v: Village): Good[] {
  const near = spiral(v, 2).filter((o) => o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height)
    .map((o) => o.row * world.width + o.col)
  const trees = near.some((i) => { const w = s.woods?.[i]; return w ? w.n + w.young > 0 : treeCount(world.cells[i]) > 0 })
  const clay = near.some((i) => world.cells[i].resource === 'clay' || clayAt(world, i) > 0)
  const out: Good[] = []
  if (!trees || (v.goods.timber ?? 0) < 2) out.push('timber')
  if (!clay || (v.goods.clay ?? 0) < 1) out.push('clay')
  return out
}

/** What merchants carry for nomad camps, besides their usual wares. */
const CAMP_WARES: Partial<Record<MerchantKind, Good[]>> = { caravan: ['iron', 'planks', 'charcoal', 'grain', 'tent', 'loom', 'field_oven', 'forge_kit', 'smoking_rack', 'workbench'], pedlar: ['hay'], ship: ['grain', 'iron', 'cloth'] }

/** The grain the traders of an island have besides wheat (a trading post's caravans always carry some, to eat or to
 *  sow): maize on the settled island (the second), barley in the marches (the third). The home island has neither. */
function islandSeed(world: World, post: import('../world/types').Place | null): Goods {
  if (!post) return {}
  const k = islandOf(post.col, world.width)
  return k === 1 ? { maize: 3 } : k === 2 ? { barley: 12 } : {}
}

/** A nomad camp's reach: what calls at the trading post it is camped by (the goal town best), or nothing but a pedlar. */
export function campReach(world: World, post: import('../world/types').Place | null): Reach {
  const none: Reach = { score: 0, coast: false, river: false, roads: 0, market: false, docks: false, harbour: false, shipyard: false }
  if (!post) return none
  const coast = onShore(world, post)
  // the big town by the start is the best market on the journey (barges too, up its river); Dawnhaven next
  const big = post.kind === 'town' || post.kind === 'goal'
  return { ...none, score: post.kind === 'town' ? 0.9 : post.kind === 'goal' ? 0.8 : 0.55, coast, river: post.kind === 'town', roads: WAGON_ROADS, market: true, docks: coast, harbour: big && coast }
}

/** The merchants calling at a village on a day (the player's own day), with
 *  what they've still got after today's trades. None on the Sabbath. */
export function merchants(world: World, s: GameState, v: Village, date: ISODate): Merchant[] {
  if (isSabbath(date)) return []
  // a nomad camp trades at the trading posts (see campReach); out in the wilds only a pedlar finds it
  const post = v.nomad ? postNear(world, v) : null
  const r = v.nomad ? campReach(world, post) : reach(world, v)
  const { sell, buy } = rates(r.score)
  const kinds: MerchantKind[] = []
  if (r.coast) kinds.push('ship')
  if (r.river) kinds.push('barge')
  if (r.roads >= CARAVAN_ROADS) kinds.push('caravan')
  kinds.push('pedlar')
  // herders camped nearby come to trade too (a nomad world's), with the sheep they can still spare
  const herders = v.nomad ? herdersNear(world, v, date) : null
  // in a settled world herders come by every day with sheep, oxen and donkeys to sell (see livestock.ts)
  if (herders || !v.nomad) kinds.push('herder')
  // so do miners from an outpost, and woodsmen from a sawmill village
  const miners = v.nomad ? nearOf(world, v, 'mine') : null, woods = v.nomad ? nearOf(world, v, 'lumber') : null
  if (miners) kinds.push('miner')
  if (woods) kinds.push('woodsman')
  const took = v.trade?.date === date ? v.trade.took : {}
  const got = v.trade?.date === date ? v.trade.got ?? {} : {}
  return kinds.map((kind) => {
    const k = KINDS[kind]
    const o = outfit(kind, r)
    const rng = rngFor(s.worldSeed, `merchant:${v.id}:${kind}:${date}`)
    const pool = [...k.pool, ...(v.nomad ? CAMP_WARES[kind] ?? [] : [])]
    const n = Math.min(pool.length, Math.max(2, Math.round((2 + r.score * 4) * o.size)))
    const full: Goods = {}
    // the pedlar always brings what the village is short of (timber, clay), the rest of the pack around it
    const staples: Goods = kind === 'pedlar' ? Object.fromEntries(lacks(world, s, v).map((g) => [g, STAPLES[g]]))
      // the caravans at a trading post always have an anvil or two, and hay
      // the caravans at a trading post always have anvils, hay, oxen and wheels
      : kind === 'caravan' && v.nomad ? { anvil: 1 + Math.floor(rng() * 2), hay: 4, ox: 2 + Math.floor(rng() * 3), wheel: 4 + Math.floor(rng() * 5), ...islandSeed(world, post) }
      : kind === 'woodsman' ? { wheel: 2 + Math.floor(rng() * 4) }
      : kind === 'herder' && herders ? { ox: 1 + Math.floor(rng() * 2), donkey: 1 + Math.floor(rng() * 3), dog: 1 + Math.floor(rng() * 2), ...(herdLeft(s, world.nomad!.places.indexOf(herders)) > 0 ? { sheep: Math.min(6, herdLeft(s, world.nomad!.places.indexOf(herders))) } : {}) }
      : kind === 'herder' ? { sheep: 4 + Math.floor(rng() * 5), ox: 1 + Math.floor(rng() * 3), donkey: 2 + Math.floor(rng() * 4), dog: 1 + Math.floor(rng() * 3) } : {}
    for (let j = 0; j < n; j++) {
      const g = pool.splice(Math.floor(rng() * pool.length), 1)[0]
      if (staples[g]) continue
      full[g] = Math.max(1, Math.round((3 + rng() * 5) * (0.5 + r.score) * o.size / Math.sqrt(VALUE[g])))
    }
    // a full pack leaves room to buy: trim it to two thirds of what they can carry
    const room = o.cap * 2 / 3 - weightOf(staples)
    const order = Object.keys(full) as Good[]
    for (let j = 0; order.length && weightOf(full) > room && j < 500; j++) {
      const g = order[j % order.length]
      if ((full[g] ?? 0) > 1) full[g]! -= 1
      else if (order.every((x) => (full[x] ?? 0) <= 1)) { delete full[order.pop()!] }
    }
    Object.assign(full, staples)
    const wares: Goods = {}
    for (const [g, q] of Object.entries(full)) {
      const left = (q ?? 0) - (took[kind]?.[g as Good] ?? 0)
      if (left > 0) wares[g as Good] = left
    }
    // herders trade fairly, wherever they are
    const local = kind === 'herder' ? herders : kind === 'miner' ? miners : kind === 'woodsman' ? woods : null
    const rt = local ? rates(0.55) : { sell, buy }
    // what they still want today (at the premium): a little of each, less what they've had of it, and never for what
    // the village bought from a merchant today
    const bought = (g: Good) => Object.values(took).reduce((a, t) => a + (t?.[g] ?? 0), 0)
    const premium: Goods = {}
    for (const g of k.wants) {
      const n = Math.max(1, Math.round((WANT_WORTH * o.size) / VALUE[g])) - (got[kind]?.[g] ?? 0)
      const own = Math.max(0, (v.goods[g] ?? 0) - bought(g))
      if (n > 0 && own > 0) premium[g] = Math.min(n, Math.floor(own))
    }
    return { kind, name: local ? `${o.name} of ${local.name.replace(/^the /, '')}` : o.name, blurb: o.blurb, wares, wants: k.wants, sell: rt.sell, buy: rt.buy, cap: o.cap, load: weightOf(wares) + weightOf(got[kind] ?? {}), premium, ...(kind === 'ship' && r.harbour ? { docked: true } : {}) }
  })
}

/** What one of your goods is worth to this merchant, each: `wanted`, at the premium (see Merchant.premium). */
export function bidFor(m: Merchant, g: Good, wanted = false): number {
  if (g === 'copper' || g === 'silver') return VALUE[g] // money: taken at face value by everyone
  const carry = KINDS[m.kind].pool.includes(g)
  return VALUE[g] * m.buy * (wanted ? WANT : 1) * (carry ? GLUT : 1)
}

/** What `n` of a good fetch from this merchant: the first ones at the premium, while they still want them. */
export function bidForMany(m: Merchant, g: Good, n: number): number {
  const p = Math.min(n, m.premium[g] ?? 0)
  return p * bidFor(m, g, true) + (n - p) * bidFor(m, g)
}

/** What one of their goods costs you, each. */
export function askFor(m: Merchant, g: Good): number {
  return VALUE[g] * m.sell
}

const total = (g: Goods, each: (x: Good) => number) =>
  Object.entries(g).reduce((a, [x, n]) => a + (n ?? 0) * each(x as Good), 0)

/** A proposed deal from the merchant's side: what they'd get, what they'd give up. */
export function weigh(m: Merchant, give: Goods, take: Goods) {
  const offered = Object.entries(give).reduce((a, [x, n]) => a + bidForMany(m, x as Good, n ?? 0), 0)
  const asked = total(take, (g) => askFor(m, g))
  const load = m.load - weightOf(take) + weightOf(give)
  const fits = load <= m.cap + 1e-9
  return { offered, asked, load, fits, accept: asked > 0 && offered + 1e-9 >= asked && fits }
}

/** Why this barter can't happen (null = the merchant agrees). */
export function barterProblem(world: World, s: GameState, v: Village, date: ISODate,
  ev: { merchant: MerchantKind; give: Goods; take: Goods }): string | null {
  if (isSabbath(date)) return 'Merchants rest on the Sabbath'
  const m = merchants(world, s, v, date).find((x) => x.kind === ev.merchant)
  if (!m) return "That merchant doesn't call here"
  const whole = (g: Goods) => Object.entries(g).every(([x, n]) => (GOODS as readonly string[]).includes(x) && Number.isInteger(n) && (n ?? 0) > 0)
  if (!whole(ev.give) || !whole(ev.take)) return 'Trade whole goods'
  if (!Object.keys(ev.take).length) return 'Pick something to buy'
  for (const [x, n] of Object.entries(ev.take)) if ((m.wares[x as Good] ?? 0) < (n ?? 0)) return `${m.name} hasn't that much ${x.replace('_', ' ')}`
  for (const [x, n] of Object.entries(ev.give)) if ((v.goods[x as Good] ?? 0) + 1e-9 < (n ?? 0)) return `Not enough ${x.replace('_', ' ')}`
  if (ev.take.sheep && !v.buildings.some((b) => b.type === 'pen' && b.progress >= 1)) return 'Build a sheep pen first, to keep them in'
  const beasts = (ev.take.ox ?? 0) + (ev.take.donkey ?? 0)
  if (beasts && !v.nomad) {
    const room = stableRoom(v) - Math.floor(v.goods.ox ?? 0) - Math.floor(v.goods.donkey ?? 0) + (ev.give.ox ?? 0) + (ev.give.donkey ?? 0)
    if (!stableRoom(v)) return 'Build a stable first, to keep them in'
    if (beasts > room) return `Your stables have room for ${Math.max(0, room)} more (${STABLE_HOLDS} oxen and donkeys a stable, ${HAYLOFT_HOLDS} with a hayloft)`
  }
  if (ev.give.sheep) return 'Your sheep are in their pens: herders buy wool, cheese and meat, not the flock'
  if (!m.docked && [...Object.keys(ev.give), ...Object.keys(ev.take)].some((g) => VESSELS.includes(g as Good))) return 'Boats and ships change hands only with a merchant ship, tied up at a harbour'
  const w = weigh(m, ev.give, ev.take)
  if (!w.fits) return `${m.name} can't carry that much`
  if (!w.accept) return `${m.name} won't take that offer`
  return null
}

/** Record a barter in the village's day of trading. */
export function noteTrade(v: Village, date: ISODate, kind: MerchantKind, take: Goods, give: Goods) {
  if (v.trade?.date !== date) v.trade = { date, took: {}, got: {} }
  const add = (into: Goods, g: Goods) => { for (const [x, n] of Object.entries(g)) into[x as Good] = (into[x as Good] ?? 0) + (n ?? 0) }
  add(v.trade.took[kind] ??= {}, take)
  add((v.trade.got ??= {})[kind] ??= {}, give)
}

/** The next day the merchants call (skipping the Sabbath). */
export function nextMarketDay(date: ISODate): ISODate {
  const d = addDays(date, 1)
  return isSabbath(d) ? addDays(d, 1) : d
}

/** The coin to pay `worth` (in grain) with what's in the purse: the least overpaid, silver first where it fits. */
export function coinFor(have: Goods, worth: number): Goods | null {
  let best: Goods | null = null, over = Infinity
  for (let s = 0; s <= Math.floor(have.silver ?? 0); s++) {
    const c = Math.max(0, Math.ceil((worth - s * VALUE.silver) / VALUE.copper - 1e-9))
    if (c > Math.floor(have.copper ?? 0)) continue
    const o = s * VALUE.silver + c * VALUE.copper - worth
    if (o < over - 1e-9) { over = o; best = { ...(s ? { silver: s } : {}), ...(c ? { copper: c } : {}) } }
    if (c === 0) break
  }
  return best
}
