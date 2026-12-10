/** A nomad world's towns and villages, laid out on their streets (Place.hexes, see world/nomad.ts): a well in the
 *  middle of the market square with stalls round it, then the town's big buildings (a church, a manor, halls), then
 *  town houses near the square and cottages and barns further out. The big towns have a wall round them, with a
 *  gate wherever a road comes in.
 *
 *  Laid out with the same rules as a player's city (game/city.ts findHome), as a stand-in village that the map
 *  draws like one and its folk walk like one. Scenery only: never in the game state. Pure and deterministic. */
import { centreOf, findHome, SQUARE, type TownWall } from '../game/city'
import type { Home, Village } from '../game/types'
import { neighbours } from '../world/hex'
import type { Place, World } from '../world/types'
import { pick01 } from './townlayout'

/** Towns with a wall round them. */
export const WALLED: Place['kind'][] = ['town', 'goal']

/** The big buildings each kind of town or village has, by its square. */
const LANDMARKS: Partial<Record<Place['kind'], string[][]>> = {
  goal: [['church'], ['manor'], ['h_L_tile_x', 'h_L_tile_y'], ['h_L_slate_x', 'h_L_slate_y'], ['h_L_shingle_y', 'h_L_shingle_x'], ['h_M_tile_x', 'h_M_tile_y'], ['h_M_slate_y', 'h_M_slate_x']],
  town: [['church'], ['manor'], ['h_L_tile_x', 'h_L_tile_y'], ['h_L_shingle_x', 'h_L_shingle_y']],
  post: [['church'], ['h_M_tile_x', 'h_M_tile_y'], ['h_M_shingle_y', 'h_M_shingle_x']],
  ferry: [['h_L_shingle_x', 'h_L_shingle_y'], ['h_M_slate_x', 'h_M_slate_y'], ['b_shingle']],
}
/** Market stalls round the well. */
const STALLS: Partial<Record<Place['kind'], number>> = { goal: 6, town: 6, post: 4, ferry: 3 }
/** How many buildings to a hex of streets, at most (they stop sooner where there's no room). */
const PER_HEX = 3.2

export interface NpcTown extends Village {
  /** the place it is */
  place: Place
  /** where roads come in through the wall: [city hex, the hex outside], by index */
  gates: [number, number][]
  walled: boolean
  /** how its folk walk it, with its wall up (walled towns) */
  wall?: TownWall
}

const cache = new WeakMap<World, Map<number, NpcTown | null>>()

/** Worlds whose towns are being laid out by the world worker (src/world/load.ts): the map waits for them instead of
 *  laying them out itself, and redraws as each batch comes (onTownsReady). */
const fed = new WeakSet<World>()
export function townsFed(world: World): boolean { return fed.has(world) }
export function setTownsFed(world: World, on: boolean) { if (on) fed.add(world); else fed.delete(world) }
const listeners = new Set<(world: World) => void>()
export function onTownsReady(cb: (world: World) => void): () => void { listeners.add(cb); return () => { listeners.delete(cb) } }

/** A town laid out elsewhere (the world worker, or the device's saved copy), as data: its wall's shape is worked out
 *  again here (it's a function, so it can't be sent). */
export function primeTowns(world: World, towns: { i: number; town: NpcTown | null }[]) {
  let byPlace = cache.get(world)
  if (!byPlace) { byPlace = new Map(); cache.set(world, byPlace) }
  const places = new Map((world.nomad?.places ?? []).map((p) => [p.i, p]))
  for (const { i, town } of towns) {
    if (byPlace.has(i)) continue
    if (town) {
      town.place = places.get(i) ?? town.place
      if (town.walled) town.wall = wallFor(world, town)
    }
    byPlace.set(i, town)
  }
  for (const cb of listeners) cb(world)
}

/** A town as data, to send from the worker (without its wall's function; primeTowns puts it back). */
export function townData(t: NpcTown | null): NpcTown | null {
  if (!t) return null
  const { wall: _wall, ...rest } = t
  return rest
}

/** Has the town at this place been laid out already (npcTown is then quick)? */
export function npcTownReady(world: World, p: Place): boolean {
  return !!cache.get(world)?.has(p.i)
}

/** The town or village at a place, laid out (null: the place has no streets). */
export function npcTown(world: World, p: Place, population: number): NpcTown | null {
  let byPlace = cache.get(world)
  if (!byPlace) { byPlace = new Map(); cache.set(world, byPlace) }
  if (byPlace.has(p.i)) return byPlace.get(p.i)!
  const t = p.centre === undefined ? null : layOut(world, p, population)
  byPlace.set(p.i, t)
  return t
}

function layOut(world: World, p: Place, population: number): NpcTown {
  const centre = world.cells[p.centre!]
  // a ferry's landing stays the landing (its pier); the rest are streets
  const city = (p.hexes ?? [p.i]).filter((i) => p.kind !== 'ferry' || i !== p.i)
  const citySet = new Set(city)
  // where the roads come in (and a ferry village's way down to its landing)
  const gates: [number, number][] = []
  const seen = new Set<string>()
  const gate = (inside: number, outside: number) => { const k = `${inside}:${outside}`; if (!seen.has(k)) { seen.add(k); gates.push([inside, outside]) } }
  for (const r of world.nomad?.roads ?? []) {
    for (let k = 1; k < r.path.length; k++) {
      const a = r.path[k - 1], b = r.path[k]
      if (citySet.has(a) && !citySet.has(b)) gate(a, b)
      if (citySet.has(b) && !citySet.has(a)) gate(b, a)
    }
  }
  if (p.kind === 'ferry') for (const [c, r] of neighbours(world.cells[p.i].col, world.cells[p.i].row)) {
    const j = r * world.width + c
    if (citySet.has(j)) { gate(j, p.i); break }
  }
  const v: NpcTown = {
    id: `npc:${p.i}`, playerId: `npc:${p.i}`, name: p.name, col: centre.col, row: centre.row, population, morale: 100,
    goods: { grain: 100 }, buildings: [], outposts: [], roads: [], planted: [], cleared: [], winterForecast: 'stocked',
    city, homes: [], starter: { x: 0, y: 0, square: 8 },
    place: p, gates, walled: WALLED.includes(p.kind),
  }
  // a walled town's wall first: nothing is built in it (a lane runs along inside)
  if (v.walled) v.wall = wallFor(world, v)
  const homes = v.homes!
  const salt = p.i * 31
  // keep the way in through each gate clear: a marker just inside it while the town is laid out (taken away after)
  const markers: Home[] = gates.map(([a, b]) => {
    const ca = centreOf(world, v, a), cb = centreOf(world, v, b)
    return { kind: 'barn', key: 'well', x: ca[0] + (cb[0] - ca[0]) * 0.36, y: ca[1] + (cb[1] - ca[1]) * 0.36, side: 'front' }
  })
  homes.push(...markers)
  const put = (kind: Home['kind'], keys?: string[], near?: [number, number] | null) => {
    const h = findHome(world, v, kind, null, near ?? null, keys, v.wall)
    if (h) homes.push(h)
    return !!h
  }
  // the market: stalls in a ring round the well, red and blue
  const stalls = STALLS[p.kind] ?? 0
  for (let k = 0; k < stalls; k++) {
    const a = (k / stalls) * Math.PI * 2 + pick01(p.i, 3) * Math.PI
    put('barn', [pick01(p.i, 10 + k) < 0.5 ? 'stall_r' : 'stall_b'], [Math.cos(a) * 17, Math.sin(a) * 15])
  }
  // the square stays open beyond the stalls
  v.starter = { x: 0, y: 0, square: Math.max(SQUARE, stalls ? 24 : SQUARE) }
  for (const keys of LANDMARKS[p.kind] ?? []) put('barn', keys)
  // then homes: town houses round the square, cottages beyond, a barn here and there
  const want = Math.round(city.length * PER_HEX)
  let misses = 0
  for (let k = 0; homes.length - markers.length < want && misses < 4; k++) {
    const r = pick01(salt, 100 + k)
    const share = homes.length / Math.max(1, want)
    const kind: Home['kind'] = share < 0.45 && r < 0.75 ? 'townhouse' : r < 0.12 ? 'barn' : 'cottage'
    if (put(kind)) misses = 0
    else misses++
  }
  v.homes = homes.filter((h) => !markers.includes(h))
  return v
}

/** A wall's run along one edge of the town: from corner `a` to corner `b` (ground px from the town's square), the
 *  way inward (a unit vector), the level of the hex it stands on, and whether a gate opens in its middle. */
export interface WallEdge { a: Pt; b: Pt; n: Pt; /** the way inward at each end, mitred with the next run of wall there */ ma: Pt; mb: Pt; tier: number; /** the level of the run of wall it meets at each end */ ta: number; tb: number; gate: boolean }
type Pt = [number, number]

/** The wall stands this far in from the town's edge (ground px), and is this thick; a gate is the middle of an edge,
 *  between GATE and 1 - GATE of the way along. */
export const WALL_INSET = 2.5, WALL_THICK = 3.5, GATE = 0.25
/** A run of wall climbs to a higher one over the last 1/CLIMB of its length. */
const CLIMB = 3
const SQ = 0.5774
/** A flat-top hex's corners in ground px (a regular hexagon: screen y is ground y * SQ), and which two each edge
 *  joins, by neighbour (hex.ts order: NE, SE, S, SW, NW, N). */
const R = 32, RY = 16 / SQ
const CORNERS: Pt[] = [[R, 0], [R / 2, RY], [-R / 2, RY], [-R, 0], [-R / 2, -RY], [R / 2, -RY]]
const EDGE: [number, number][] = [[5, 0], [0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]

/** Every edge of a walled town that the wall runs along. */
export function wallEdges(world: World, t: NpcTown): WallEdge[] {
  const city = new Set(t.city ?? [])
  const gateSet = new Set(t.gates.map(([a, b]) => `${a}:${b}`))
  const out: WallEdge[] = []
  for (const h of city) {
    const c = world.cells[h], o = centreOf(world, t, h)
    neighbours(c.col, c.row).forEach(([nc, nr], k) => {
      const j = nc < 0 || nr < 0 || nc >= world.width || nr >= world.height ? -1 : nr * world.width + nc
      if (j >= 0 && city.has(j)) return
      const [e0, e1] = EDGE[k].map((m) => CORNERS[m])
      const mx = (e0[0] + e1[0]) / 2, my = (e0[1] + e1[1]) / 2, L = Math.hypot(mx, my)
      const n: Pt = [-mx / L, -my / L]
      out.push({ a: [o[0] + e0[0], o[1] + e0[1]], b: [o[0] + e1[0], o[1] + e1[1]], n, ma: n, mb: n, tier: c.tier, ta: c.tier, tb: c.tier, gate: j >= 0 && gateSet.has(`${h}:${j}`) })
    })
  }
  // where two runs of wall meet at a corner, each is set in along the line halfway between them (a mitre), so
  // they meet cleanly instead of leaving a notch
  const key = (q: Pt) => `${Math.round(q[0] * 2)},${Math.round(q[1] * 2)}`
  const ends = new Map<string, WallEdge[]>()
  for (const e of out) for (const q of [e.a, e.b]) ends.set(key(q), [...(ends.get(key(q)) ?? []), e])
  const mitre = (e: WallEdge, q: Pt): Pt => {
    const other = ends.get(key(q))?.find((x) => x !== e)
    if (!other) return e.n
    const d = 1 + e.n[0] * other.n[0] + e.n[1] * other.n[1]
    return d < 0.2 ? e.n : [(e.n[0] + other.n[0]) / d, (e.n[1] + other.n[1]) / d]
  }
  const next = (e: WallEdge, q: Pt) => ends.get(key(q))?.find((x) => x !== e)
  for (const e of out) { e.ma = mitre(e, e.a); e.mb = mitre(e, e.b); e.ta = next(e, e.a)?.tier ?? e.tier; e.tb = next(e, e.b)?.tier ?? e.tier }
  return out
}

/** A point `f` of the way along a run of wall, set `d` in from the town's edge (mitred at the corners). */
function inset(e: WallEdge, f: number, d: number): Pt {
  const m: Pt = [e.ma[0] + (e.mb[0] - e.ma[0]) * f, e.ma[1] + (e.mb[1] - e.ma[1]) * f]
  return [e.a[0] + (e.b[0] - e.a[0]) * f + m[0] * d, e.a[1] + (e.b[1] - e.a[1]) * f + m[1] * d]
}

/** How the town's folk walk it with its wall up: the wall is solid but for its gates, and the gates are the ways
 *  in and out (see game/city.ts townOf). */
export function wallFor(world: World, t: NpcTown): TownWall {
  const edges = wallEdges(world, t)
  const along = (e: WallEdge, f: number): Pt => [e.a[0] + (e.b[0] - e.a[0]) * f, e.a[1] + (e.b[1] - e.a[1]) * f]
  // the stretches of wall, as segments along the middle of its thickness
  const segs: [Pt, Pt][] = []
  const mid = (e: WallEdge, f: number) => inset(e, f, WALL_INSET + WALL_THICK / 2)
  for (const e of edges) {
    if (e.gate) segs.push([mid(e, 0), mid(e, GATE)], [mid(e, 1 - GATE), mid(e, 1)])
    else segs.push([mid(e, 0), mid(e, 1)])
  }
  const near = (g: Pt, [p, q]: [Pt, Pt]) => {
    const dx = q[0] - p[0], dy = q[1] - p[1]
    const k = Math.max(0, Math.min(1, ((g[0] - p[0]) * dx + (g[1] - p[1]) * dy) / (dx * dx + dy * dy)))
    return Math.hypot(g[0] - p[0] - dx * k, g[1] - p[1] - dy * k)
  }
  // a gate: in the opening, a little inside the town
  const gates = edges.filter((e) => e.gate).map((e) => { const m = along(e, 0.5); return [m[0] + e.n[0] * 5, m[1] + e.n[1] * 5] as Pt })
  // laying a town out asks this hundreds of thousands of times: each stretch of wall is filed under the squares of
  // ground it comes near, so a question only looks at the stretches near it (the same answer as asking them all)
  const reach = WALL_THICK / 2 + 1.5, B = 16
  const buckets = new Map<number, [Pt, Pt][]>()
  const key = (bx: number, by: number) => bx * 65536 + by
  for (const s of segs) {
    const [p, q] = s
    for (let bx = Math.floor((Math.min(p[0], q[0]) - reach) / B); bx <= Math.floor((Math.max(p[0], q[0]) + reach) / B); bx++) {
      for (let by = Math.floor((Math.min(p[1], q[1]) - reach) / B); by <= Math.floor((Math.max(p[1], q[1]) + reach) / B); by++) {
        const k = key(bx, by)
        const list = buckets.get(k)
        if (list) list.push(s)
        else buckets.set(k, [s])
      }
    }
  }
  const solid = (g: Pt) => {
    const list = buckets.get(key(Math.floor(g[0] / B), Math.floor(g[1] / B)))
    if (!list) return false
    for (const s of list) if (near(g, s) < reach) return true
    return false
  }
  return { solid, gates }
}

/** The wall to draw (screen px, each hex's top lifted to its level): the stretches of wall, each sorted by `z` (how
 *  far forward it stands) among the town's buildings and folk, and each gate's two pillars and the beam over it. */
export interface WallPiece { a: Pt; b: Pt; /** a point inward of a, and of b */ ai: Pt; bi: Pt; z: number; front: boolean; /** how much higher its top is at a, and at b (climbing to meet a run of wall a level up) */ ha?: number; hb?: number }
export interface GatePost { x: number; y: number; z: number }
export interface Gate { posts: [GatePost, GatePost]; beam: WallPiece }

export function wallOf(world: World, t: NpcTown, W: number, TP: number, pixel: (col: number, row: number) => { x: number; y: number }): { pieces: WallPiece[]; gates: Gate[] } {
  const o = pixel(t.col, t.row), k = W / 64
  const PARTS = 4
  const pieces: WallPiece[] = [], gates: Gate[] = []
  for (const e of wallEdges(world, t)) {
    const lift = e.tier * TP
    /** ground -> screen (and its unlifted y, to sort by) */
    const scr = (g: Pt): Pt => [o.x + g[0] * k, o.y + g[1] * SQ * k - lift]
    const at = (f: number, d: number): Pt => scr(inset(e, f, d))
    // where it meets a run of wall a level or more up, its top climbs over its last third to meet that one's top
    // (its foot stays on its own ground, so the wall rises up the cliff corner)
    const upA = Math.max(0, e.ta - e.tier) * TP, upB = Math.max(0, e.tb - e.tier) * TP
    const climb = (f: number) => Math.round(upA * Math.max(0, 1 - f * CLIMB) + upB * Math.max(0, 1 - (1 - f) * CLIMB))
    const piece = (f0: number, f1: number): WallPiece => {
      const a = at(f0, WALL_INSET), b = at(f1, WALL_INSET), ai = at(f0, WALL_INSET + WALL_THICK), bi = at(f1, WALL_INSET + WALL_THICK)
      return { a, b, ai, bi, z: Math.max(a[1], b[1], ai[1], bi[1]) + lift, front: e.n[1] < 0, ha: climb(f0), hb: climb(f1) }
    }
    for (let s = 0; s < PARTS; s++) {
      const f0 = s / PARTS, f1 = (s + 1) / PARTS
      if (!e.gate) { pieces.push(piece(f0, f1)); continue }
      // a gate: the wall stops either side of the opening
      if (f1 <= GATE) pieces.push(piece(f0, f1))
      else if (f0 >= 1 - GATE) pieces.push(piece(f0, f1))
      else if (f0 < GATE) pieces.push(piece(f0, GATE))
      else if (f1 > 1 - GATE) pieces.push(piece(1 - GATE, f1))
    }
    if (e.gate) {
      const post = (f: number): GatePost => { const p = at(f, WALL_INSET + WALL_THICK / 2); return { x: p[0], y: p[1], z: p[1] + lift + 3 } }
      gates.push({ posts: [post(GATE), post(1 - GATE)], beam: piece(GATE, 1 - GATE) })
    }
  }
  return { pieces, gates }
}
