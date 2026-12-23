/** Nomad camps: the rules of a nomad world (see src/world/modes.ts), where each player's village is a wagon train.
 *
 *  - The **hearth wagon** is the village's centre (the village's col/row): the camp works the land within
 *    CAMP_RADIUS of it (three times a village's territory, as a nomad world is drawn at three times the scale).
 *  - Its other wagons are buildings that roll with it: living wagons (homes), store wagons (stores) and a forge
 *    wagon (a smithy that needs an anvil). A camp's sheep pens go with it too: the flock is driven along.
 *    Everything else (fields, wells, mines) stays where it was built, and works only while the camp is near.
 *  - **Breaking camp** (a medium action) sends the train to a new camp: the wagons fall in behind the hearth
 *    wagon and roll there hex by hex, at the speed the ground allows, and spread out round it when they arrive
 *    (after which the player may move each one where they like, free). Only over land the players have seen,
 *    and across the seas only by ferry, for a fare. Nothing rolls in winter: a train still on the road on the
 *    winter day halts where it is, and sets off again the next morning. On the road the camp works nothing.
 *  - Nobody owns land: camps share it (players are on one side), and anyone can work anywhere their camp reaches.
 *  - A building can be pulled down (a small action) for half of what went into it.
 *  - The trains are making for a town in the far east; the world is won when every one of them has got there.
 *
 *  Pure (the server and every screen agree). Takes the land as a function, so as not to depend on the reducer. */
import { distance, neighbours, spiral } from '../world/hex'
import { cellLand, hasTrees, isOpen, MOUNTAIN_TERRAIN, type Land } from '../world/land'
import { rngFor } from '../world/rng'
import type { Ferry, OldMine, Place, World } from '../world/types'
import { addDays, isSabbath, playerDate } from './calendar'
import { NOMAD_SEAS, NOMAD_SIZE } from '../world/modes'
import { BUILDINGS, type Good, type Goods } from './data'
import { VALUE, weightOf } from './market'
import type { Building, GameState, Player, Village } from './types'

/** How far a camp's work reaches from its hearth wagon (a village's is 3). */
export const CAMP_RADIUS = 9
/** People the hearth wagon itself sleeps, and wagon loads of food it holds (rations' room, for the old rules: a
 *  camp's stores are weighed now, see carryCap). */
export const HEARTH_CAP = 4
export const HEARTH_STORAGE = 10
/** Pounds the hearth wagon carries. */
export { HEARTH_CARRY } from './cover'
import { holds } from './cover'
/** Tents: each sleeps TENT_SLEEPS; a living wagon has room for TENTS_PER_WAGON round it, the hearth wagon for
 *  HEARTH_TENTS. (Tents beyond that are carried, not pitched.) */
export const TENT_SLEEPS = 4
export const TENTS_PER_WAGON = 3
export const HEARTH_TENTS = 2
/** How close to the goal town a camp has to be to have arrived. */
export const GOAL_REACH = 4
/** How far a scouting party from a camp sees (a village's sees 3, or 2 on half an action). */
export const CAMP_SCOUT = { full: 9, half: 6 }
/** A camp reveals this far round it when it arrives (and when it's founded). */
export const CAMP_SIGHT = 12

/** Minutes a wagon train takes to roll onto a hex: three times as fast across country as a caravan
 *  (a nomad world is drawn at three times the scale). */
export const TREK_MINUTES: Record<string, number> = {
  grass: 80, meadow: 80, savannah: 80, beach: 80, desert: 100, tundra: 100, hills: 160, forest: 240, swamp: 360, rock: 480, snow: 480,
}
/** On a road (anyone's): */
export const TREK_ROAD = 40
/** Fording a river with no bridge: */
export const TREK_FORD = 80
/** A ferry: boarding and unloading, and each hex of open water. */
export const FERRY_BOARD = 120
export const FERRY_HEX = 60
/** A ferry's fare, in what a merchant would give in grain: for each wagon (the hearth wagon and each wagon or flock
 *  that goes with it), a base and a bit for each hex of water. */
export const FARE_BASE = 10
export const FARE_HEX = 2
/** Goods other than metal count for this share of their worth at the ferry (barter; metal is taken at face value). */
export const BARTER_SHARE = 0.75
const METALS: Good[] = ['copper', 'bronze', 'silver', 'iron', 'steel', 'tin']

export interface Trek {
  /** hex indices from where the train set out (first) to the new camp (last) */
  path: number[]
  /** when it rolls onto each hex after the first */
  times: string[]
  departAt: string
  /** path positions where a ferry crossing starts (the next hex is the far landing), and the ferry */
  ferries?: { at: number; ferry: number }[]
  /** what was paid for each ferry ahead, refunded if the train stops short of it */
  fares?: Goods[]
  /** its own ships, sailing with it: the path position where each is launched, the water hex it moors in at the
   *  far side (its path position), and where it came from (a mooring, or null: the stores) in case the train stops
   *  short */
  sails?: { launch: number; moor: number; from: { col: number; row: number } | null }[]
}

export type LandFn = (i: number) => Land & { resource?: string | null }

export const isNomad = (v: Village) => !!v.nomad
/** Does this building roll with the train? Its wagons, and its flocks. */
export const isMobile = (v: Village, b: { type: Building['type'] }) => !!BUILDINGS[b.type].wagon || (!!v.nomad && b.type === 'pen')
/** Is this building part of the camp: everything that rolls with it, and what it has built within reach of where it stands now. */
export const reaches = (v: Village, b: Building) => !v.nomad || isMobile(v, b) || inWork(v, b.col, b.row)

/** A nomad world's width in hexes (every one is NOMAD_SIZE): a hex's index is row * NOMAD_W + col. */
const NOMAD_W = NOMAD_SIZE.regionsX * NOMAD_SIZE.regionSize
/** How much further than the standard pace a camp's people get in an hour, in a nomad world's smaller hexes (see
 *  world/sight.ts workArea: forest and swamp slow them, climbing too, roads speed them, never past 20 hexes). */
export const WORK_SPEED = 1.5
/** A camp that has rolled at least once works this share of the area it had when first founded (its first camp is big,
 *  so a new train can settle in; after that it works about a village's worth). */
export const MOVED_WORK = 1 / 3
const workSets = new WeakMap<number[], Set<number>>()
/** Can a camp work this hex: inside its work area, a 6-hour walk from its hearth wagon (the dashed line on the map);
 *  nothing while it rolls. A state saved before work areas were kept: within CAMP_RADIUS. */
export function inWork(v: Village, col: number, row: number): boolean {
  if (v.trek) return false
  if (!v.work) return distance(v, { col, row }) <= CAMP_RADIUS
  let set = workSets.get(v.work)
  if (!set) { set = new Set(v.work); workSets.set(v.work, set) }
  return set.has(row * NOMAD_W + col)
}
/** Is the camp on the road? */
export const onTheRoad = (v: Village) => !!v.nomad && !!v.trek

/** The place (post, ferry landing, castle, the goal) on a hex, if there is one: its own hex, or any of its streets
 *  or cottages. */
export function placeAt(world: World, i: number): Place | null {
  return world.nomad?.places.find((p) => p.i === i || !!p.hexes?.includes(i)) ?? null
}

/** The camp's wagons: the hearth and the wagons that roll with it, each wanting a yoke of oxen (and a fare on a
 *  ferry). Its flocks go too, but they're driven along on foot, not pulled. */
export const wagonsOf = (v: Village) => 1 + v.buildings.filter((b) => !!BUILDINGS[b.type].wagon).length

const inMap = (world: World, c: number, r: number) => c >= 0 && r >= 0 && c < world.width && r < world.height
const idx = (world: World, c: number, r: number) => r * world.width + c

/** Ground a wagon (or the hearth) can stand on. */
function wagonGround(world: World, land: LandFn, i: number): string | null {
  const cell = world.cells[i]
  if (!cell || cell.tier === 0) return 'Wagons stand on land'
  const l = land(i)
  if (MOUNTAIN_TERRAIN.includes(l.terrain)) return 'Too steep for wagons'
  if (l.terrain === 'swamp') return 'Too boggy for wagons'
  if (hasTrees(l)) return 'Too thick with trees: pick open ground'
  return null
}

/** Is anything standing on this hex (a building, a camp's hearth, a monster camp, a place)? */
function occupied(world: World, s: GameState, i: number, except?: string): string | null {
  for (const o of Object.values(s.villages)) {
    if (idx(world, o.col, o.row) === i) return `${o.name} is camped here`
    if (o.buildings.some((b) => b.id !== except && idx(world, b.col, b.row) === i)) return 'Something stands here already'
  }
  if (s.lairs.some((l) => !l.cleared && idx(world, l.col, l.row) === i)) return 'Monsters live here'
  const p = placeAt(world, i)
  if (p) return `${p.name} stands here: camp beside it`
  return null
}

/** Why the hearth wagon can't make camp here (null: it can). */
export function campProblem(world: World, s: GameState, land: LandFn, v: Village | null, col: number, row: number): string | null {
  if (!inMap(world, col, row)) return 'Off the map'
  const i = idx(world, col, row)
  if (v && v.col === col && v.row === row) return 'You are camped here already'
  return wagonGround(world, land, i) ?? occupied(world, s, i)
}

/** Why a wagon (or a flock) can't stand on this hex in its camp (null: it can). */
export function wagonSpotProblem(world: World, s: GameState, land: LandFn, v: Village, b: Building, col: number, row: number): string | null {
  if (!inMap(world, col, row)) return 'Off the map'
  if (v.trek) return 'The train is on the road'
  if (distance(v, { col, row }) > CAMP_RADIUS) return 'Too far from the hearth wagon'
  const i = idx(world, col, row)
  const def = BUILDINGS[b.type]
  if (def.terrain && !def.terrain.includes(land(i).terrain)) return `${def.name} needs ${def.terrain.join('/')}`
  return wagonGround(world, land, i) ?? occupied(world, s, i, b.id)
}

/** Minutes for the train to roll onto hex i (Infinity: it can't). */
export function trekMinutes(world: World, _s: GameState, land: LandFn, i: number, roads: Set<number>): number {
  const cell = world.cells[i]
  if (!cell || cell.tier === 0) return Infinity
  if (roads.has(i)) return TREK_ROAD
  const l = land(i)
  const t = TREK_MINUTES[l.terrain] ?? 160
  // a forest that has been felled rolls like open ground (landAt says grass); a river with no bridge is forded
  return t + (cell.riverTo !== -1 ? TREK_FORD : 0)
}

/** A ferry's fare for a camp, in grain's worth. */
export const fareFor = (f: Ferry, wagons: number) => ((f.kind ?? 'ferry') === 'ferry' ? (FARE_BASE + FARE_HEX * f.hexes) * wagons : 0)

/** What the trains have to build to sail from the waste: a seagoing ship, given goods by any camp at the slipway. */
export const SHIP_COST: Goods = { planks: 30, timber: 10, cloth: 8, pitch: 8, iron: 6 }
/** What's still wanted for a ship crossing. */
export function shipLeft(s: GameState, k: number): Goods {
  const got = s.ships?.[k] ?? {}
  const out: Goods = {}
  for (const [g, n] of Object.entries(SHIP_COST) as [Good, number][]) {
    const left = Math.round((n - (got[g] ?? 0)) * 100) / 100
    if (left > 0.001) out[g] = left
  }
  return out
}
/** Why a crossing can't be made yet (null: it sails): the regent's ship waits for his orc camps to be broken, and
 *  the last crossing for the trains to finish their ship. */
export function ferryShut(world: World, s: GameState, k: number): string | null {
  const f = world.nomad?.ferries[k]
  if (!f) return 'No such crossing'
  if (f.kind === 'regent') {
    const left = (f.camps ?? []).filter((j) => s.lairs[j] && !s.lairs[j].cleared).length
    return left ? `The regent's ship sails for you once his ${left === 1 ? 'last orc camp is' : `${left} orc camps are`} broken` : null
  }
  if (f.kind === 'ship') return Object.keys(shipLeft(s, k)).length ? 'Nobody sails from the waste: build a ship at the Old Slipway together' : null
  return null
}
/** What goods are worth to a ferryman: metal at face value, anything else bartered at BARTER_SHARE. */
export function fareValue(g: Goods): number {
  return Object.entries(g).reduce((a, [x, n]) => a + Math.max(0, n ?? 0) * VALUE[x as Good] * (METALS.includes(x as Good) ? 1 : BARTER_SHARE), 0)
}
/** The fare paid from a camp's stores, metal first (silver, bronze, copper...), then the rest as barter, most
 *  valuable first: what a player who doesn't choose would hand over. null: they can't pay it. */
export function payFare(goods: Goods, fare: number): Goods | null {
  const out: Goods = {}
  let left = fare
  const order = (Object.keys(goods) as Good[]).filter((g) => (goods[g] ?? 0) > 0)
    .sort((a, b) => Number(METALS.includes(b)) - Number(METALS.includes(a)) || VALUE[b] - VALUE[a])
  for (const g of order) {
    if (left <= 1e-9) break
    const each = VALUE[g] * (METALS.includes(g) ? 1 : BARTER_SHARE)
    if (each <= 0) continue
    // whole units where it's money, as little as covers it otherwise
    const want = METALS.includes(g) ? Math.ceil(left / each - 1e-9) : Math.ceil((left / each) * 100 - 1e-9) / 100
    const n = Math.min(goods[g] ?? 0, want)
    if (n <= 0) continue
    out[g] = n
    left -= n * each
  }
  return left <= 1e-6 ? out : null
}

/** A train's own seagoing ship (from a shipyard) sails it over the first two seas, a ship to each crossing; the ship
 *  moors offshore where the train lands, and stays the train's, to sail again from there. The regent's navy patrols
 *  the third sea and turns back private ships, and none lives through the last. Rough water far to the north and
 *  south keeps ships to the middle of the strip (SAIL_ROWS). Sailing a hex takes SAIL_HEX minutes, and loading the
 *  wagons aboard LAUNCH. */
export const OPEN_SEAS = [0, 1]
export const SAIL_ROWS = [0.2, 0.8]
export const SAIL_HEX = 90
export const LAUNCH = 240
/** Can a train with its own ship sail this hex (water on one of the open seas)? */
export function sailable(world: World, i: number): boolean {
  const c = world.cells[i]
  if (!c || c.tier > 0) return false
  if (c.row < SAIL_ROWS[0] * world.height || c.row > SAIL_ROWS[1] * world.height) return false
  const seas = NOMAD_SEAS.map((f) => f * world.width)
  const k = seas.reduce((best, x, j) => (Math.abs(c.col - x) < Math.abs(c.col - seas[best]) ? j : best), 0)
  return OPEN_SEAS.includes(k)
}

/** The ships a train can sail: those moored within its reach (nearest first), then those in its stores (null each). */
export function shipsFor(v: Village): ({ col: number; row: number } | null)[] {
  const near = v.trek ? [] : (v.moored ?? []).filter((m) => distance(v, m) <= CAMP_RADIUS).sort((a, b) => distance(a, v) - distance(b, v))
  return [...near, ...Array.from({ length: Math.floor(v.goods.sea_ship ?? 0) }, () => null)]
}

export interface TrekPlan {
  /** crossings in the train's own ships (a ship to each) */
  sails: number
  path: number[]
  minutes: number[]
  ferries: { at: number; ferry: number }[]
  /** the fare for each ferry, in grain's worth */
  fares: number[]
}

/** The quickest way for a camp's train to a new camp, over land anyone has seen and across the seas by ferry.
 *  A string says why there's none. */
export function planTrek(world: World, s: GameState, land: LandFn, v: Village, to: { col: number; row: number }): TrekPlan | string {
  const from = idx(world, v.col, v.row)
  const goal = idx(world, to.col, to.row)
  // land seen, or heard of by this camp (a train can make for what the gossip told it of)
  const seen = new Set([...s.revealed, ...(v.rumoured ?? [])])
  if (!seen.has(goal)) return 'Scout there first'
  const ships = shipsFor(v).length
  const roads = new Set<number>()
  for (const o of Object.values(s.villages)) for (const r of o.roads) roads.add(r)
  // the NPC roads between the islands' towns and villages roll as well as anyone's
  for (const r of world.nomad?.roads ?? []) for (const i of r.path) roads.add(i)
  // and the towns' and villages' cobbled streets
  for (const p of world.nomad?.places ?? []) if (p.centre !== undefined) for (const i of p.hexes ?? []) roads.add(i)
  // ferry links: from each landing to the other
  const links = new Map<number, { to: number; ferry: number; minutes: number }[]>()
  for (const [k, f] of (world.nomad?.ferries ?? []).entries()) {
    if (ferryShut(world, s, k)) continue
    const a = world.nomad!.places[f.a].i, b = world.nomad!.places[f.b].i
    const m = FERRY_BOARD + FERRY_HEX * f.hexes
    links.set(a, [...(links.get(a) ?? []), { to: b, ferry: k, minutes: m }])
    links.set(b, [...(links.get(b) ?? []), { to: a, ferry: k, minutes: m }])
  }
  const N = world.cells.length
  const dist = new Float64Array(N).fill(Infinity)
  const prev = new Int32Array(N).fill(-1)
  const via = new Int32Array(N).fill(-1)
  dist[from] = 0
  const heap = new Heap()
  heap.push(from, 0)
  while (heap.size) {
    const [i, d] = heap.pop()
    if (d > dist[i]) continue
    if (i === goal) break
    const c = world.cells[i]
    const step = (j: number, m: number, ferry: number) => {
      const nd = d + m
      if (nd < dist[j]) { dist[j] = nd; prev[j] = i; via[j] = ferry; heap.push(j, nd) }
    }
    for (const [nc, nr] of neighbours(c.col, c.row)) {
      if (!inMap(world, nc, nr)) continue
      const j = idx(world, nc, nr)
      if (!seen.has(j)) continue
      const m = trekMinutes(world, s, land, j, roads)
      if (m < Infinity) step(j, m, -1)
      // with a ship of its own, the train can put to sea on the open seas
      else if (ships > 0 && sailable(world, j)) step(j, SAIL_HEX + (c.tier > 0 ? LAUNCH : 0), -1)
    }
    for (const l of links.get(i) ?? []) if (seen.has(l.to)) step(l.to, l.minutes, l.ferry)
  }
  if (dist[goal] === Infinity) {
    const shut = (world.nomad?.ferries ?? []).map((_, k) => ferryShut(world, s, k)).find(Boolean)
    return `No way there that anyone has seen: scout a way (the seas are crossed by ferry)${shut ? `. ${shut}` : ''}`
  }
  const path: number[] = []
  for (let j = goal; j !== -1; j = prev[j]) path.unshift(j)
  const minutes: number[] = [], ferries: TrekPlan['ferries'] = [], fares: number[] = []
  const wagons = wagonsOf(v)
  for (let k = 1; k < path.length; k++) {
    minutes.push(dist[path[k]] - dist[path[k - 1]])
    const f = via[path[k]]
    if (f >= 0) { ferries.push({ at: k - 1, ferry: f }); fares.push(fareFor(world.nomad!.ferries[f], wagons)) } // free crossings fare 0
  }
  let sails = 0
  for (let k = 1; k < path.length; k++) if (world.cells[path[k]].tier === 0 && world.cells[path[k - 1]].tier > 0 && via[path[k]] < 0) sails++
  return { path, minutes, ferries, fares, sails }
}

/** When the train rolls onto each hex, setting off at `departAt`: nothing rolls on the player's winter day
 *  (a hex begun before it is finished), so the train waits for the next morning. */
export function trekTimes(p: Player, departAt: string, minutes: number[]): string[] {
  const dayStart = (d: string) => Date.parse(d + 'T00:00:00Z') - p.tz * 60_000 + p.resetHour * 3_600_000
  let t = Date.parse(departAt)
  const out: string[] = []
  for (const m of minutes) {
    const d = playerDate(new Date(t), p.resetHour, p.tz)
    if (isSabbath(d)) t = dayStart(addDays(d, 1))
    t += m * 60_000
    out.push(new Date(t).toISOString())
  }
  return out
}

/** How far along its path a train is at a moment: the index of the hex it has reached. */
export function trekStep(t: Trek, at: string | number): number {
  const now = typeof at === 'number' ? at : Date.parse(at)
  let k = 0
  while (k < t.times.length && Date.parse(t.times[k]) <= now) k++
  return k
}
/** When the train gets in. */
export const trekEnd = (t: Trek) => t.times[t.times.length - 1] ?? t.departAt

/** Spread a camp's wagons and flocks out round its hearth wagon: each on the nearest free hex its kind can stand
 *  on, wagons first, close in. (Whatever finds no room waits by the hearth, to be moved by hand.) */
export function arrange(world: World, s: GameState, land: LandFn, v: Village) {
  const mobile = v.buildings.filter((b) => isMobile(v, b))
  // out of the way while the rest find places
  for (const b of mobile) { b.col = v.col; b.row = v.row }
  const ring = spiral(v, 4).filter((o) => inMap(world, o.col, o.row) && (o.col !== v.col || o.row !== v.row))
    .sort((a, b) => distance(a, v) - distance(b, v))
  const order = [...mobile].sort((a, b) => Number(!!BUILDINGS[b.type].wagon) - Number(!!BUILDINGS[a.type].wagon))
  for (const b of order) {
    const spot = ring.find((o) => !wagonSpotProblem(world, s, land, v, b, o.col, o.row))
    if (spot) { b.col = spot.col; b.row = spot.row }
  }
}

/** The hexes a camp's train fills on its way, hearth first: the hearth on the hex it has reached, each wagon behind
 *  it on the hexes it came through (for drawing a train in a line). */
export function trainAt(v: Village, at: number): { hearth: number; wagons: { id: string; i: number }[] } | null {
  if (!v.trek) return null
  const k = trekStep(v.trek, at)
  const mobile = v.buildings.filter((b) => isMobile(v, b))
  return { hearth: v.trek.path[k], wagons: mobile.map((b, n) => ({ id: b.id, i: v.trek!.path[Math.max(0, k - 1 - n)] })) }
}

// ------------------------------------------------------------------ a small binary heap for the path search
class Heap {
  private ids: number[] = []
  private keys: number[] = []
  get size() { return this.ids.length }
  push(id: number, key: number) {
    this.ids.push(id); this.keys.push(key)
    let i = this.ids.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (this.keys[p] <= this.keys[i]) break
      this.swap(i, p); i = p
    }
  }
  pop(): [number, number] {
    const top: [number, number] = [this.ids[0], this.keys[0]]
    const id = this.ids.pop()!, key = this.keys.pop()!
    if (this.ids.length) {
      this.ids[0] = id; this.keys[0] = key
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1
        let m = i
        if (l < this.ids.length && this.keys[l] < this.keys[m]) m = l
        if (r < this.ids.length && this.keys[r] < this.keys[m]) m = r
        if (m === i) break
        this.swap(i, m); i = m
      }
    }
    return top
  }
  private swap(a: number, b: number) {
    ;[this.ids[a], this.ids[b]] = [this.ids[b], this.ids[a]]
    ;[this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]]
  }
}

/** Grassland where hay is cut, and wagon loads a small action cuts (a third more with scythes). */
export const HAY_LAND = ['meadow', 'grass', 'savannah']
export const HAY_CUT = 3

/** How near a trading post, ferry landing, castle or the goal town a camp has to be for its merchants to call
 *  and its walls (or its guards) to keep the orcs and goblins off. */
export const SHELTER_RADIUS = CAMP_RADIUS
/** The trading place a camp is near (the nearest; castles don't trade), if any. */
const TRADES: Place['kind'][] = ['town', 'post', 'ferry', 'goal']
const SHELTERS: Place['kind'][] = ['town', 'post', 'ferry', 'castle', 'regent', 'mine', 'lumber', 'goal']
export const tradesAt = (p: Place) => TRADES.includes(p.kind)
export const sheltersAt = (p: Place) => SHELTERS.includes(p.kind)
export function postNear(world: World, v: { col: number; row: number }): Place | null {
  const near = (world.nomad?.places ?? []).filter((p) => tradesAt(p) && distance(p, v) <= SHELTER_RADIUS)
  return near.sort((a, b) => distance(a, v) - distance(b, v))[0] ?? null
}
/** The post, landing, castle or town keeping a camp safe from raiders, if any. */
export function shelterOf(world: World, v: { col: number; row: number }): Place | null {
  const near = (world.nomad?.places ?? []).filter((p) => sheltersAt(p) && distance(p, v) <= SHELTER_RADIUS)
  return near.sort((a, b) => distance(a, v) - distance(b, v))[0] ?? null
}
/** Is a place on the shore (so ships call there)? */
export const onShore = (world: World, p: Place) => neighbours(p.col, p.row).some(([c, r]) => inMap(world, c, r) && world.cells[idx(world, c, r)].tier === 0)
/** How far a monster camp's raiders come for a nomad camp (a village's: 7 hexes). */
export const CAMP_RAID_REACH = 12

/** The forge wagon's anvil: the share of one worn away by a night's full work at the forge. */
export const ANVIL_WEAR = 0.05
/** What reopening an old mine costs (instead of a new one), and the task it takes. */
export const REOPEN_COST: Goods = { timber: 2, planks: 1 }
export const REOPEN_SIZE = 'medium' as const
/** An old mine left on this hex (its head), if one is there and nobody has reopened it. */
export function oldMineAt(world: World, s: GameState, i: number) {
  const m = world.nomad?.mines.find((x) => x.i === i)
  if (!m) return null
  const c = world.cells[i]
  if (Object.values(s.villages).some((v) => v.buildings.some((b) => b.col === c.col && b.row === c.row))) return null
  return m
}
/** Which building an old one is: an old building's own kind, else a quarry for stone, else a mine. */
export const oldMineKind = (world: World, m: OldMine) => m.kind ?? (world.cells[m.dig].resource === 'stone' ? 'quarry' : 'mine')
/** "An old mine, its shaft still 3 levels deep" / "An old lumber camp, left at level 3": what a player is told of it. */
export function oldSiteText(world: World, m: OldMine): string {
  const kind = oldMineKind(world, m)
  const name = kind === 'mine' || kind === 'quarry' ? kind : BUILDINGS[kind].name.toLowerCase()
  if (!m.kind) return `an old ${name}${m.depth > 1 ? `, its shaft still ${m.depth} levels deep` : ''}`
  return `an old ${name}${(m.level ?? 1) > 1 ? `, left at level ${m.level}` : ''}`
}

// ------------------------------------------------------------------ shared buildings
/** In a nomad world buildings are shared: a camp can put its people to work in any finished building that stands
 *  (not a wagon or a flock) within its reach, whoever built it, as far as there's room in its crew. Its builder's
 *  camp staffs it first (if it's there); other camps fill what's left, one after another (see workers.ts), and each
 *  camp keeps what its own people make. (Rules need the whole state for this: `linkCamps` ties each village to it.) */
const states = new WeakMap<Village, GameState>()
export function linkCamps(s: GameState) {
  for (const v of Object.values(s.villages)) states.set(v, s)
}
/** Other camps' buildings this camp can work now. */
export function sharedFor(v: Village): Building[] {
  const s = states.get(v)
  if (!s || !v.nomad || v.trek) return []
  const out: Building[] = []
  for (const o of Object.values(s.villages)) {
    if (o.id === v.id || !o.nomad) continue
    // (not those its owner keeps to their camp)
    for (const b of o.buildings) if (b.progress >= 1 && !b.closed && !isMobile(o, b) && inWork(v, b.col, b.row)) out.push(b)
  }
  return out
}
/** Who built a building (the village whose it is). */
export function builderOf(v: Village, b: Building): Village | null {
  const s = states.get(v)
  return s ? Object.values(s.villages).find((o) => o.buildings.includes(b)) ?? null : null
}
/** The other camps that can work a building, in the order they fill the room left in its crew (by id). */
export function sharersOf(v: Village, b: Building): Village[] {
  const s = states.get(v)
  if (!s) return []
  const owner = builderOf(v, b)
  return Object.values(s.villages).filter((o) => o.nomad && o !== owner && !o.trek && inWork(o, b.col, b.row)).sort((a, c) => (a.id < c.id ? -1 : 1))
}

/** The nearest place of a kind within reach of a camp (herders, a miners' outpost, a woodsmen's village: each sends its
 *  own traders), if any. */
export function nearOf(world: World, v: { col: number; row: number }, kind: Place['kind'], date?: string): Place | null {
  const near = (world.nomad?.places ?? []).filter((p, k) => p.kind === kind && distance(kind === 'herders' && date ? herdAt(world, k, date) : p, v) <= SHELTER_RADIUS)
  return near.sort((a, b) => distance(a, v) - distance(b, v))[0] ?? null
}
/** The herders a camp is near (they come to trade cheese, wool, meat and a few sheep), if any. */
export const herdersNear = (world: World, v: { col: number; row: number }, date?: string) => nearOf(world, v, 'herders', date)
/** How far herders roam from their anchor point (the tents on the map) over the days, hexes. */
export const HERD_ROAM = 6
const ROAM_GROUND = ['grass', 'meadow', 'savannah', 'tundra', 'hills']
/** Where a band of herders (a place's index) grazes its flock on a day: somewhere within HERD_ROAM of its anchor, on
 *  open grass, the same for everyone. Their tents on the map stay at the anchor. */
export function herdAt(world: World, place: number, date: string): { col: number; row: number } {
  const p = world.nomad!.places[place]
  const spots = spiral(p, HERD_ROAM).filter((o) => inMap(world, o.col, o.row)
    && world.cells[idx(world, o.col, o.row)].tier !== 0 && ROAM_GROUND.includes(cellLand(world.cells[idx(world, o.col, o.row)]).terrain) && isOpen(cellLand(world.cells[idx(world, o.col, o.row)])))
  if (!spots.length) return p
  return spots[Math.floor(rngFor(world.seed, 'herd-roam', place, date)() * spots.length)]
}
/** Sheep a band of herders will ever part with: once sold, they're gone. */
export const HERD_SPARE = 30
export const herdLeft = (s: GameState, place: number) => Math.max(0, HERD_SPARE - (s.herdsSold?.[place] ?? 0))

/** News travels the paved roads: trade goes up and down them all the time, so once anyone has seen a place at one
 *  end of a paved road, the road and the place at its other end are known too (and so on down the line). A dirt
 *  road carries too little trade for that. Returns the hexes newly shown. */
export const ROAD_NEWS_SIGHT = 3
export function roadNews(world: World, s: GameState): number[] {
  const roads = (world.nomad?.roads ?? []).filter((r) => r.paved)
  if (!roads.length) return []
  const seen = new Set(s.revealed)
  const shown: number[] = []
  const show = (i: number) => { if (!seen.has(i)) { seen.add(i); shown.push(i) } }
  const places = world.nomad!.places
  for (let changed = true; changed;) {
    changed = false
    for (const r of roads) {
      const a = places[r.a], b = places[r.b]
      const ka = seen.has(a.i), kb = seen.has(b.i)
      if (ka === kb) continue
      const other = ka ? b : a
      for (const i of r.path) show(i)
      for (const o of spiral(other, ROAD_NEWS_SIGHT)) if (o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height) show(o.row * world.width + o.col)
      changed = true
    }
  }
  if (shown.length) s.revealed = [...seen]
  return shown
}

/** Tents pitched in camp: as many as the camp has, as far as there's room round its hearth and living wagons. */
export function tentsPitched(v: Village): number {
  const living = v.buildings.filter((b) => b.type === 'living_wagon' && b.progress >= 1).length
  return Math.min(Math.floor(v.goods.tent ?? 0), HEARTH_TENTS + TENTS_PER_WAGON * living)
}
/** Pounds a camp's wagons carry: the hearth wagon and each finished wagon. */
export function carryCap(v: Village, at?: string): number {
  const h = holds(v, at)
  return h.chest + h.covered + h.open
}
/** Pounds of goods a camp has to carry. */
export function carried(v: Village): number {
  return Math.round(weightOf(Object.fromEntries(Object.entries(v.goods).filter(([, n]) => (n ?? 0) > 0))))
}
