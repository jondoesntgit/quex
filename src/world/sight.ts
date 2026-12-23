/** What a village can see: fog of war worked out from walking time (prototype, not wired into the game yet).
 *
 *  1. Flood out from the village on foot (Dijkstra over the hex grid): every land hex reachable within `hours` is
 *     known. Roads are a flat pace by type; other ground slows you by terrain, and climbing costs extra.
 *  2. High ground sees further: every reached hex sees `sightRange(tier)` hexes, blocked by anything higher in the way.
 *  3. Water: you see 5 hexes out from any shore you can see, but only the first hex of land on the far side,
 *     and further inland only while the ground keeps rising away from the water.
 *
 *  Pure, like the rest of the rules. All numbers are in SIGHT, to tune. */
import type { World } from './types'
import { distance, line, neighbours, spiral } from './hex'

export const SIGHT = {
  /** minutes to walk into a hex of each terrain (open ground: 30, so a hex is about 2 km on foot) */
  terrain: {
    beach: 30, grass: 30, meadow: 30, savannah: 32, desert: 45, tundra: 45,
    forest: 55, hills: 60, swamp: 80, rock: 90, snow: 90,
  } as Record<string, number>,
  /** extra for a mountain on the hex */
  mountain: 70,
  /** extra minutes for every tier climbed (going down is free) */
  climb: 25,
  /** extra for fording a river hex */
  ford: 15,
  /** flat pace on a road, whatever is under it */
  road: 12,
  paved: 6,
  /** how far you see to either side of a road you can walk: the cleared strip, the farms and fences along it */
  roadSight: { road: 2, paved: 3 },
  /** how far over water you see from a shore, in hexes */
  water: 5,
  /** sight from a hex of this tier: 1 + (tier - 2) * perTier, never less than 1 */
  perTier: 1,
  /** how high the eye is above the ground, in tiers */
  eye: 0.6,
}

export const sightRange = (tier: number) => 1 + Math.max(0, tier - 2) * SIGHT.perTier

export type Roads = { road?: Set<number>; paved?: Set<number> }

/** Minutes to step from hex `from` into hex `to` (Infinity: water). */
export function stepMinutes(world: World, from: number, to: number, roads: Roads = {}): number {
  const c = world.cells[to], f = world.cells[from]
  if (c.tier === 0) return Infinity
  let m = SIGHT.terrain[c.terrain] ?? 40
  if (c.feature === 'mountain' || c.feature === 'mountain_snow') m += SIGHT.mountain
  if (c.riverTo !== -1) m += SIGHT.ford
  m += Math.max(0, c.tier - f.tier) * SIGHT.climb
  if (roads.paved?.has(to)) m = Math.min(m, SIGHT.paved)
  else if (roads.road?.has(to)) m = Math.min(m, SIGHT.road)
  return m
}

/** Walking minutes from `origin` to every land hex (Infinity: out of reach), stopping at `maxMinutes`. */
export function walkTimes(world: World, origin: number, maxMinutes: number, roads: Roads = {}): Float32Array {
  const W = world.width, H = world.height
  const dist = new Float32Array(W * H).fill(Infinity)
  // binary heap of [minutes, index]
  const heap: [number, number][] = [[0, origin]]
  dist[origin] = 0
  const up = (k: number) => { while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p } }
  const down = (k: number) => {
    for (;;) {
      let s = k; const l = 2 * k + 1, r = l + 1
      if (l < heap.length && heap[l][0] < heap[s][0]) s = l
      if (r < heap.length && heap[r][0] < heap[s][0]) s = r
      if (s === k) break
      ;[heap[s], heap[k]] = [heap[k], heap[s]]; k = s
    }
  }
  while (heap.length) {
    const [d, i] = heap[0]
    const last = heap.pop()!
    if (heap.length) { heap[0] = last; down(0) }
    if (d > dist[i]) continue
    const col = i % W, row = (i - col) / W
    for (const [nc, nr] of neighbours(col, row)) {
      if (nc < 0 || nr < 0 || nc >= W || nr >= H) continue
      const j = nr * W + nc
      const nd = d + stepMinutes(world, i, j, roads)
      if (nd <= maxMinutes && nd < dist[j]) { dist[j] = nd; heap.push([nd, j]); up(heap.length - 1) }
    }
  }
  return dist
}

/** What a hex is to the viewer. */
export const SEEN = { fog: 0, walk: 1, sight: 2, water: 3, far: 4, road: 5 } as const

/** Everything a village sees: 0 fog, 1 within the walk, 2 seen from higher ground, 3 water in view, 4 the far shore. */
export function visibleFrom(world: World, origin: number, hours: number, roads: Roads = {}): Uint8Array {
  const W = world.width, H = world.height, cells = world.cells
  const out = new Uint8Array(W * H)
  const walk = walkTimes(world, origin, hours * 60, roads)
  const land: number[] = []
  for (let i = 0; i < out.length; i++) if (walk[i] < Infinity) { out[i] = SEEN.walk; land.push(i) }

  // roads: land along any road you can walk, a few hexes to each side
  const inMap0 = (c: number, r: number) => c >= 0 && r >= 0 && c < W && r < H
  const roadSeen: number[] = []
  for (const i of land) {
    const rad = roads.paved?.has(i) ? SIGHT.roadSight.paved : roads.road?.has(i) ? SIGHT.roadSight.road : 0
    if (!rad) continue
    for (const o of spiral(cells[i], rad)) {
      if (!inMap0(o.col, o.row)) continue
      const j = o.row * W + o.col
      if (!out[j] && cells[j].tier > 0) { out[j] = SEEN.road; roadSeen.push(j) }
    }
  }

  // high ground: LOS from every reached hex that stands above the lowlands
  const inMap = (c: number, r: number) => c >= 0 && r >= 0 && c < W && r < H
  const seeLand: number[] = [...land, ...roadSeen]
  for (const i of land) {
    const h = cells[i], range = sightRange(h.tier)
    if (range <= 1) { for (const [nc, nr] of neighbours(h.col, h.row)) if (inMap(nc, nr)) { const j = nr * W + nc; if (cells[j].tier > 0 && !out[j]) { out[j] = SEEN.sight; seeLand.push(j) } } ; continue }
    const eye = h.tier + SIGHT.eye
    for (const o of spiral(h, range)) {
      if (!inMap(o.col, o.row)) continue
      const j = o.row * W + o.col
      if (out[j] || cells[j].tier === 0) continue
      const tt = cells[j].tier, ray = line(h, o)
      let blocked = false
      for (let k = 1; k < ray.length - 1; k++) {
        const m = ray[k]
        if (!inMap(m.col, m.row)) { blocked = true; break }
        const at = cells[m.row * W + m.col].tier
        if (at > eye + (tt - eye) * (k / (ray.length - 1))) { blocked = true; break }
      }
      if (!blocked) { out[j] = SEEN.sight; seeLand.push(j) }
    }
  }

  // water: up to SIGHT.water hexes out over water from any seen land hex that touches it
  const wdist = new Int16Array(W * H).fill(-1)
  let frontier: number[] = []
  for (const i of seeLand) {
    for (const [nc, nr] of neighbours(cells[i].col, cells[i].row)) {
      if (!inMap(nc, nr)) continue
      const j = nr * W + nc
      if (cells[j].tier === 0 && wdist[j] < 0) { wdist[j] = 1; frontier.push(j) }
    }
  }
  const watery: number[] = []
  while (frontier.length) {
    const next: number[] = []
    for (const j of frontier) {
      out[j] = SEEN.water; watery.push(j)
      if (wdist[j] >= SIGHT.water) continue
      for (const [nc, nr] of neighbours(cells[j].col, cells[j].row)) {
        if (!inMap(nc, nr)) continue
        const k = nr * W + nc
        if (cells[k].tier === 0 && wdist[k] < 0) { wdist[k] = wdist[j] + 1; next.push(k) }
      }
    }
    frontier = next
  }

  // the far shore: the first hex of land past seen water, then only ground that keeps rising away from it
  const queue: number[] = []
  for (const j of watery) {
    for (const [nc, nr] of neighbours(cells[j].col, cells[j].row)) {
      if (!inMap(nc, nr)) continue
      const k = nr * W + nc
      if (cells[k].tier > 0 && !out[k]) { out[k] = SEEN.far; queue.push(k) }
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]
    for (const [nc, nr] of neighbours(cells[i].col, cells[i].row)) {
      if (!inMap(nc, nr)) continue
      const k = nr * W + nc
      if (!out[k] && cells[k].tier > cells[i].tier) { out[k] = SEEN.far; queue.push(k) }
    }
  }
  return out
}

// ---------------------------------------------------------------- reach model
/** The second model: no flood over open ground. A hearth sees `hearth` hexes, every manned building `manned`; and a
 *  hearth within `roadNear` hexes of a road lights up the whole connected road network within `roadHours` of walking
 *  along it, with the hexes beside each road hex that are no higher than the road. */
export const REACH = { hearth: 7, manned: 3, roadNear: 2, roadHours: 6 }
export const SEEN2 = { fog: 0, hearth: 1, manned: 2, road: 3, roadside: 4 } as const

export function visibleByReach(world: World, hearth: number, manned: number[], roads: Roads): Uint8Array {
  const W = world.width, H = world.height, cells = world.cells
  const out = new Uint8Array(W * H)
  const inMap = (c: number, r: number) => c >= 0 && r >= 0 && c < W && r < H
  const paint = (centre: number, radius: number, code: number) => {
    for (const o of spiral(cells[centre], radius)) if (inMap(o.col, o.row)) { const j = o.row * W + o.col; if (!out[j]) out[j] = code }
  }
  // roads first, so the circles (painted after, but only into empty hexes) never hide them: priority hearth > manned > road
  const net = new Set<number>([...(roads.road ?? []), ...(roads.paved ?? [])])
  const near = spiral(cells[hearth], REACH.roadNear).map((o) => o.row * W + o.col).filter((i) => net.has(i))
  const lit = new Map<number, number>()
  if (near.length) {
    // minutes along the road network from the hearth's nearest road hexes
    const pace = (i: number) => (roads.paved?.has(i) ? SIGHT.paved : SIGHT.road)
    const heap = near.map((i) => [0, i] as [number, number]); for (const i of near) lit.set(i, 0)
    while (heap.length) {
      heap.sort((a, b) => a[0] - b[0])
      const [d, i] = heap.shift()!
      if (d > lit.get(i)!) continue
      for (const [nc, nr] of neighbours(cells[i].col, cells[i].row)) {
        if (!inMap(nc, nr)) continue
        const j = nr * W + nc
        if (!net.has(j)) continue
        const nd = d + pace(j)
        if (nd <= REACH.roadHours * 60 && nd < (lit.get(j) ?? Infinity)) { lit.set(j, nd); heap.push([nd, j]) }
      }
    }
  }
  const roadside: number[] = []
  for (const i of lit.keys()) {
    out[i] = SEEN2.road
    for (const [nc, nr] of neighbours(cells[i].col, cells[i].row)) {
      if (!inMap(nc, nr)) continue
      const j = nr * W + nc
      if (cells[j].tier <= cells[i].tier) roadside.push(j)
    }
  }
  for (const j of roadside) if (!out[j]) out[j] = SEEN2.roadside
  const stamp = (centre: number, radius: number, code: number) => {
    for (const o of spiral(cells[centre], radius)) if (inMap(o.col, o.row)) { const j = o.row * W + o.col; if (out[j] !== SEEN2.hearth && (code === SEEN2.hearth || out[j] !== SEEN2.manned)) out[j] = code }
  }
  for (const m of manned) stamp(m, REACH.manned, SEEN2.manned)
  stamp(hearth, REACH.hearth, SEEN2.hearth)
  void paint
  return out
}

// ---------------------------------------------------------------- flood + cone model
/** Third model. Movement points, not minutes: a step onto open ground costs 1.
 *  - Flood: from the hearth (budget `hearth`) and every manned building (`manned`). Forest and swamp cost 2, each
 *    tier climbed +2 more; mountains and water can't be entered but are seen from the hexes beside them.
 *  - Cone (blocked by any ground in the way): from each of those places, eye `up` tiers above the ground, you see every hex inside a downward cone:
 *    a hex `d` away and `dz` tiers below the eye is seen when d <= dz * cone (cone = tan of the half-angle from
 *    straight down). High ground sees a long way over low ground; level ground only a hex or two.
 *  - Roads: a hearth within `roadNear` of a road discovers the connected road network out to `roadMoves` of
 *    movement (dirt 1/2 a hex, paved 1/3), with the hexes beside it no higher than the road. That is only
 *    *discovered*: it shows through the haze, behind the fog of war. */
export const FLOOD = {
  hearth: 7, manned: 3,
  cost: { forest: 2, swamp: 2 } as Record<string, number>,
  climb: 2,
  up: 2, cone: 1.5,
  roadNear: 2, roadMoves: 12, roadPace: { road: 1 / 2, paved: 1 / 3 },
}
export const SEEN3 = { fog: 0, hearth: 1, manned: 2, cone: 3, haze: 4 } as const

/** The ground on a hex as it is now (cleared forest is open ground): the world's own, unless the game says otherwise. */
export type GroundFn = (i: number) => { terrain: string; feature: string | null }

export const blocked = (world: World, i: number, ground?: GroundFn) => {
  const c = world.cells[i]
  const f = ground ? ground(i).feature : c.feature
  return c.tier === 0 || f === 'mountain' || f === 'mountain_snow'
}

/** Movement points left after flooding from `origin` with `budget`: reached hexes only (impassable ones are not). */
export function floodFrom(world: World, origin: number, budget: number, roads?: Roads, maxRadius = Infinity, ground?: GroundFn): Map<number, number> {
  const W = world.width, H = world.height, cells = world.cells
  const left = new Map<number, number>([[origin, budget]])
  // a max-heap of [points left, hex]
  const heap: [number, number][] = [[budget, origin]]
  const up = (k: number) => { while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] >= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p } }
  const down = (k: number) => {
    for (;;) {
      let m = k; const l = 2 * k + 1, r = l + 1
      if (l < heap.length && heap[l][0] > heap[m][0]) m = l
      if (r < heap.length && heap[r][0] > heap[m][0]) m = r
      if (m === k) return
      ;[heap[m], heap[k]] = [heap[k], heap[m]]; k = m
    }
  }
  while (heap.length) {
    const [b, i] = heap[0]
    const last = heap.pop()!
    if (heap.length) { heap[0] = last; down(0) }
    if (b < left.get(i)!) continue
    for (const [nc, nr] of neighbours(cells[i].col, cells[i].row)) {
      if (nc < 0 || nr < 0 || nc >= W || nr >= H) continue
      const j = nr * W + nc
      if (blocked(world, j, ground) || distance(cells[origin], cells[j]) > maxRadius) continue
      const terrain = ground ? ground(j).terrain : cells[j].terrain
      let step = (FLOOD.cost[terrain] ?? 1) + Math.max(0, cells[j].tier - cells[i].tier) * FLOOD.climb
      // a road hex ignores the ground under it: no forest or swamp, no climbing, and 2x (dirt) or 3x (paved) speed
      if (roads) {
        const pace = roads.paved?.has(j) ? FLOOD.roadPace.paved : roads.road?.has(j) ? FLOOD.roadPace.road : 0
        if (pace) step = pace
      }
      const nb = b - step
      if (nb >= -1e-9 && nb > (left.get(j) ?? -1)) { left.set(j, nb); heap.push([nb, j]); up(heap.length - 1) }
    }
  }
  return left
}

export function visibleByFlood(world: World, hearth: number, manned: number[], roads: Roads, cone = FLOOD.cone, speed = 1): Uint8Array {
  const W = world.width, H = world.height, cells = world.cells
  const out = new Uint8Array(W * H)
  const inMap = (c: number, r: number) => c >= 0 && r >= 0 && c < W && r < H
  const mark = (set: Iterable<number>, code: number) => {
    for (const i of set) {
      if (!out[i]) out[i] = code
      for (const [nc, nr] of neighbours(cells[i].col, cells[i].row)) {
        if (!inMap(nc, nr)) continue
        const j = nr * W + nc
        if (!out[j] && blocked(world, j)) out[j] = code // a mountain or the water's edge, seen from the hex beside it
      }
    }
  }
  mark(floodFrom(world, hearth, FLOOD.hearth).keys(), SEEN3.hearth)
  for (const m of manned) mark(floodFrom(world, m, FLOOD.manned).keys(), SEEN3.manned)

  // the cone of downward view
  for (const s of [hearth, ...manned]) {
    const eye = cells[s].tier + FLOOD.up
    const reach = Math.ceil(eye * cone)
    for (const o of spiral(cells[s], reach)) {
      if (!inMap(o.col, o.row)) continue
      const j = o.row * W + o.col
      if (out[j]) continue
      const dz = eye - cells[j].tier
      if (dz <= 0 || distance(cells[s], o) > dz * cone) continue
      // line of sight: nothing in between may stand above the line from the eye down to the target
      const ray = line(cells[s], o)
      let clear = true
      for (let k = 1; k < ray.length - 1 && clear; k++) {
        const m = ray[k]
        if (!inMap(m.col, m.row) || cells[m.row * W + m.col].tier > eye + (cells[j].tier - eye) * (k / (ray.length - 1))) clear = false
      }
      if (clear) out[j] = SEEN3.cone
    }
  }

  // roads: discovered, behind the fog
  const net = new Set<number>([...(roads.road ?? []), ...(roads.paved ?? [])])
  const near = spiral(cells[hearth], FLOOD.roadNear).map((o) => o.row * W + o.col).filter((i) => net.has(i))
  if (near.length) {
    const used = new Map<number, number>(near.map((i) => [i, 0]))
    const heap = near.map((i) => [0, i] as [number, number])
    while (heap.length) {
      heap.sort((a, b) => a[0] - b[0])
      const [d, i] = heap.shift()!
      if (d > used.get(i)!) continue
      for (const [nc, nr] of neighbours(cells[i].col, cells[i].row)) {
        if (!inMap(nc, nr)) continue
        const j = nr * W + nc
        if (!net.has(j)) continue
        const nd = d + (roads.paved?.has(j) ? FLOOD.roadPace.paved : FLOOD.roadPace.road)
        if (nd <= FLOOD.roadMoves * speed && nd < (used.get(j) ?? Infinity)) { used.set(j, nd); heap.push([nd, j]) }
      }
    }
    for (const i of used.keys()) {
      if (!out[i]) out[i] = SEEN3.haze
      for (const [nc, nr] of neighbours(cells[i].col, cells[i].row)) {
        if (!inMap(nc, nr)) continue
        const j = nr * W + nc
        if (!out[j] && cells[j].tier <= cells[i].tier) out[j] = SEEN3.haze
      }
    }
  }
  return out
}

/** Where a camp may work: everything within `workHours` of walking from its hearth, the same going as the flood
 *  (forest and swamp 2, climbing +2, dirt roads 1/2 and paved 1/3, whatever the ground, mountains and water closed). One movement point is
 *  half an hour on open ground. Clearing forest and laying roads widens it. */
/** `maxRadius`: a hard cap in hexes from the hearth, so a long run of road can't stretch the work area into a corridor. */
export const WORK = { hours: 6, perHour: 2, maxRadius: 20 }
/** `speed` scales how far an hour takes you (a nomad world uses WORK_SPEED, see game/nomad.ts). */
export const workArea = (world: World, hearth: number, roads?: Roads, speed = 1, ground?: GroundFn, radius = WORK.maxRadius) => new Set(floodFrom(world, hearth, WORK.hours * WORK.perHour * speed, roads, radius, ground).keys())
