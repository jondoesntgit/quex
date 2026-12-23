/** A nomad world's fixed places, chosen when the world is made (a pure function of the seed). The strip is five
 *  islands (see ISLANDS in modes.ts), each a stage of the journey:
 *   1. the home island: the start on the far west coast, a big trading town beside it, and a ferry on;
 *   2. the settled island: a trading village at the landing, a castle, and another village by the next ferry;
 *   3. the marches: a ferry landing, herders, and the regent's castle by the shore, whose ship carries the trains
 *      on only once the three orc camps near it are broken;
 *   4. the waste: a bare landing and nobody else (no villages, no herders); the trains build a ship at the slipway on its east
 *      shore to cross the last sea;
 *   5. the far shore: a bare landing, and Dawnhaven, the goal, on its west side not far inland; a castle beyond.
 *  Old mines are scattered over every island, and old lumber camps, hunting lodges, beehives and docks left standing. Each island's places are on its biggest piece of land, so a train
 *  can always roll from one crossing to the next. */
import { distance, spiral } from './hex'
import { cellLand, hasTrees, isOpen, isVillageSite } from './land'
import { NOMAD_SEAS, type NomadSpec } from './modes'
import { rngFor } from './rng'
import type { Cell, Ferry, Lair, NomadWorld, NpcRoad, OldBuilding, OldMine, Place } from './types'

/** How far from the start point a player may begin. */
export const START_RADIUS = 10
/** The regent's orc camps: how many, and how strong each is (one good raid or two breaks one). */
export const REGENT_CAMPS = 3
export const REGENT_CAMP_STRENGTH = 14

const TOWN_NAMES = ['Westmarch', 'Harrowgate', 'Kingsbridge']
const POST_NAMES = ['Saltwell', 'Greyford', 'Fallowmere', 'Oxbow', 'Ninefields', 'Brindle', 'Mossbridge']
const FERRY_NAMES = ['Gull', 'Heron', 'Cormorant', 'Tern', 'Petrel', 'Osprey']
const CASTLE_NAMES = ['Castle Ardent', 'Wardenhold', 'Castle Brae', 'Stonewatch']
const REGENT_NAMES = ["the Regent's Quay", 'Regent Aldric\'s Hall', 'Thornmere Keep']
const HERDER_NAMES = ['the Ashgrass herders', 'the Long Valley shepherds', 'the Redhill drovers', 'the Saltflat herdsmen', 'the Cold Fell shepherds']
const LANDING_NAMES = ['Bleak Strand', 'the Grey Shingle', 'Farshore Landing', 'Windcut Bay']
const MINE_NAMES = ['Copperdelve', 'Irongate Diggings', 'Deepcut', 'Old Kettle Pit', 'Greyrock Works']
const LUMBER_NAMES = ['Sawpit Hollow', 'Oakmere Mill', 'Pinewater', 'Tallwood', 'Ashbourne Mill']

/** How many hexes of streets each kind of town or village covers (a range: each picks its own). */
export const CITY_SIZE: Partial<Record<Place['kind'], [number, number]>> = { goal: [14, 15], town: [12, 14], post: [7, 9], ferry: [7, 8] }
/** An outpost's cottages: so many hexes of them beside its mine or mill. */
export const HAMLET_SIZE: Partial<Record<Place['kind'], number>> = { mine: 2, lumber: 2 }

/** Each town's and village's streets, and each outpost's cottages (Place.hexes): grown from its square over
 *  level land (fields, woods and bogs alike), clear of the other places, the old mines, the lairs and any deposit. Its own random stream, so the
 *  rest of the world is as it was. */
function layOutPlaces(seed: string, places: Place[], mines: OldMine[], lairs: Lair[], cells: Cell[], W: number, H: number, nbrs: (i: number) => number[]) {
  const rng = rngFor(seed, 'nomad-streets')
  // deposits stay open to be dug (fields, woods and bogs are paved over)
  const DUG = new Set(['copper', 'iron', 'silver', 'coal', 'stone', 'salt', 'clay', 'gold'])
  const used = new Set<number>([...places.map((p) => p.i), ...mines.flatMap((m) => [m.i, m.dig]), ...lairs.map((l) => l.row * W + l.col)])
  const ok = (i: number) => {
    const c = cells[i]
    return !used.has(i) && c.tier > 0 && c.riverTo === -1 && !DUG.has(c.resource ?? '') && c.feature !== 'mountain' && c.feature !== 'mountain_snow' &&
      !['snow', 'rock'].includes(c.terrain) && c.row > 0 && c.row < H - 1 && c.col > 0 && c.col < W - 1
  }
  const trees = (i: number) => hasTrees(cells[i])
  // the biggest first, so a town gets the land it needs before a village next to it
  const order = places.map((_, k) => k).filter((k) => CITY_SIZE[places[k].kind] || HAMLET_SIZE[places[k].kind])
    .sort((a, b) => (CITY_SIZE[places[b].kind]?.[0] ?? 0) - (CITY_SIZE[places[a].kind]?.[0] ?? 0) || a - b)
  for (const k of order) {
    const p = places[k]
    const range = CITY_SIZE[p.kind]
    const tier = (i: number) => cells[i].tier
    if (!range) {
      // an outpost: its cottages on open ground beside it, on its level where it can
      const n = HAMLET_SIZE[p.kind]!
      const near = nbrs(p.i).filter(ok).sort((a, b) => Number(trees(a)) - Number(trees(b)) || Math.abs(tier(a) - tier(p.i)) - Math.abs(tier(b) - tier(p.i)) || a - b)
      p.hexes = [p.i, ...near.slice(0, n)]
      for (const i of p.hexes) used.add(i)
      continue
    }
    const want = range[0] + Math.floor(rng() * (range[1] - range[0] + 1))
    // the square: the place's own hex, or (a ferry's landing on the shore) the best open land beside it
    let centre = p.i
    if (p.kind === 'ferry' || !ok2(p.i)) {
      const room = (i: number) => nbrs(i).filter(ok).length
      const c = nbrs(p.i).filter(ok).sort((a, b) => room(b) - room(a) || a - b)[0]
      if (c !== undefined) centre = c
    }
    const town = new Set<number>([centre])
    const base = tier(centre)
    while (town.size < want) {
      let best = -1, bs = -Infinity
      for (const h of town) for (const j of nbrs(h)) {
        if (town.has(j) || !ok(j) || Math.abs(tier(j) - base) > 1) continue
        // compact (touching many of the town's hexes), level, open, and near the square
        const touching = nbrs(j).filter((x) => town.has(x)).length
        const s = touching * 3 - Math.abs(tier(j) - base) * 4 - (trees(j) ? 1.5 : 0) - distanceOf(j, centre) * 1.2 + rng()
        if (s > bs) { bs = s; best = j }
      }
      if (best < 0) break
      town.add(best)
    }
    p.centre = centre
    p.hexes = [p.i, ...[...town].filter((i) => i !== p.i)]
    for (const i of p.hexes) used.add(i)
  }
  /** the place's own hex makes a square (a landing on the beach does too) */
  function ok2(i: number) { const c = cells[i]; return c.tier > 0 && c.riverTo === -1 && c.feature !== 'mountain' && c.feature !== 'mountain_snow' && !['snow', 'rock'].includes(c.terrain) }
  function distanceOf(a: number, b: number) { return distance(cells[a], cells[b]) }
}

/** The NPC settlements each island has, besides its crossings, castles and herders' (see placeNomad). */
const SETTLE: { posts: number; mines: number; lumber: number; herders: number }[] = [
  { posts: 2, mines: 1, lumber: 1, herders: 2 }, // home: plenty to trade with
  { posts: 2, mines: 1, lumber: 1, herders: 2 }, // settled: villages besides the two at the crossings
  { posts: 0, mines: 1, lumber: 0, herders: 1 }, // the marches: a miners' outpost, herders
  { posts: 0, mines: 0, lumber: 0, herders: 0 }, // the waste: nobody at all
  { posts: 1, mines: 0, lumber: 1, herders: 0 }, // the far shore
]

export function placeNomad(seed: string, spec: NomadSpec, cells: Cell[], W: number, H: number, nbrs: (i: number) => number[]): { world: NomadWorld; lairs: Lair[] } {
  const rng = rngFor(seed, 'nomad')
  const land = (i: number) => cells[i].tier > 0
  // landmasses
  const comp = new Int32Array(cells.length).fill(-1)
  let n = 0
  for (let i = 0; i < cells.length; i++) {
    if (!land(i) || comp[i] >= 0) continue
    const q = [i]
    comp[i] = n
    for (let h = 0; h < q.length; h++) for (const j of nbrs(q[h])) if (land(j) && comp[j] < 0) { comp[j] = n; q.push(j) }
    n++
  }
  const seas = NOMAD_SEAS.map((f) => Math.round(f * W))
  const bounds = [0, ...seas, W]
  // the main landmass of each island
  const mains = bounds.slice(0, -1).map((x0, k) => {
    const x1 = bounds[k + 1]
    const count = new Map<number, number>()
    for (let r = 0; r < H; r++) for (let c = x0; c < x1; c++) {
      const i = r * W + c
      if (comp[i] >= 0) count.set(comp[i], (count.get(comp[i]) ?? 0) + 1)
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1
  })
  const on = (k: number, i: number) => comp[i] === mains[k]
  const site = (i: number) => isVillageSite(cellLand(cells[i])) && cells[i].terrain !== 'beach'
  const coastal = (i: number) => nbrs(i).some((j) => !land(j))
  const mid = (i: number) => cells[i].row > H * 0.22 && cells[i].row < H * 0.78
  const all = cells.map((_, i) => i)

  const places: Place[] = []
  const place = (i: number, name: string, kind: Place['kind']): number => {
    places.push({ i, col: cells[i].col, row: cells[i].row, name, kind })
    return places.length - 1
  }
  const names = (xs: string[]) => { const left = [...xs]; return () => left.length ? left.splice(Math.floor(rng() * left.length), 1)[0] : `${xs[0]} ${places.length}` }
  const postName = names(POST_NAMES), ferryName = names(FERRY_NAMES), castleName = names(CASTLE_NAMES), herderName = names(HERDER_NAMES), landingName = names(LANDING_NAMES)
  const mineName = names(MINE_NAMES), lumberName = names(LUMBER_NAMES)
  const ring = (i: number, r: number) => spiral(cells[i], r).filter((o) => o.col >= 0 && o.row >= 0 && o.col < W && o.row < H).map((o) => o.row * W + o.col)
  const taken = (i: number, gap: number) => places.some((p) => distance(cells[i], p) < gap)
  /** the open spot on island k nearest a column and row, clear of other places */
  const near = (k: number, col: number, row: number, gap: number, ok: (i: number) => boolean = site) =>
    all.filter((i) => on(k, i) && ok(i) && !taken(i, gap))
      .sort((a, b) => distance(cells[a], { col, row }) - distance(cells[b], { col, row }))[0]

  // the start: the westernmost open ground of the home island; the goal: on the west side of the far shore, inland a
  // little from where the trains land
  const startAt = all.filter((i) => on(0, i) && site(i) && mid(i) && !coastal(i)).sort((a, b) => cells[a].col - cells[b].col)[0]
    ?? all.filter((i) => on(0, i)).sort((a, b) => cells[a].col - cells[b].col)[0]
  const start = { col: cells[startAt].col, row: cells[startAt].row, radius: START_RADIUS }
  const last = mains.length - 1
  const west = bounds[last] + 14
  const goalAt = all.filter((i) => on(last, i) && site(i) && mid(i) && !coastal(i) && cells[i].col >= bounds[last] + 6)
    .sort((a, b) => Math.abs(cells[a].col - west) + Math.abs(cells[a].row - H / 2) / 2 - Math.abs(cells[b].col - west) - Math.abs(cells[b].row - H / 2) / 2)[0]
    ?? all.filter((i) => on(last, i)).sort((a, b) => cells[a].col - cells[b].col)[0]
  place(goalAt, spec.goal, 'goal')

  // the big town beside the start: on open ground a few hexes from it
  // (within the start: every train sets out with it in reach)
  const townAt = all.filter((i) => on(0, i) && site(i) && distance(cells[i], start) >= 5 && distance(cells[i], start) <= START_RADIUS - 1)
    .sort((a, b) => Math.abs(distance(cells[a], start) - 7) - Math.abs(distance(cells[b], start) - 7) || a - b)[0]
  if (townAt !== undefined) place(townAt, TOWN_NAMES[Math.floor(rng() * TOWN_NAMES.length)], 'town')

  // each sea's crossing: the shortest one in the middle rows, open ground at the landings where there is any
  // a landing needs open ground near it, for the trains to camp on
  const roomy = (k: number, i: number) => spiral(cells[i], 3).some((o) => o.col >= 0 && o.row >= 0 && o.col < W && o.row < H && (o.col !== cells[i].col || o.row !== cells[i].row) && on(k, o.row * W + o.col) && site(o.row * W + o.col))
  const crossing = (k: number) => {
    const x = seas[k]
    const west = all.filter((i) => on(k, i) && coastal(i) && mid(i) && cells[i].col > x - 30 && cells[i].col < x + 6 && roomy(k, i))
    const east = all.filter((i) => on(k + 1, i) && coastal(i) && mid(i) && cells[i].col > x - 6 && cells[i].col < x + 30 && roomy(k + 1, i))
    let best: [number, number] = [west[0], east[0]], bestD = Infinity
    for (const a of west) for (const b of east) {
      const d = distance(cells[a], cells[b]) + (site(a) ? 0 : 2) + (site(b) ? 0 : 2)
      if (d < bestD) { bestD = d; best = [a, b] }
    }
    return best
  }
  const ferries: Ferry[] = []
  const lairs: Lair[] = []
  const kinds: [Place['kind'], Place['kind'], Ferry['kind']][] = [
    ['ferry', 'post', 'ferry'], // home island → a trading village at the landing
    ['post', 'ferry', 'ferry'], // a village before the crossing → the marches
    ['regent', 'landing', 'regent'], // the regent's quay → a bare landing in the waste
    ['slipway', 'landing', 'ship'], // the slipway, where the trains build their ship → the far shore
  ]
  seas.forEach((_, k) => {
    const [a, b] = crossing(k)
    const fname = ferryName()
    const [ka, kb, kind] = kinds[k]
    const label = (kk: Place['kind'], side: string) =>
      kk === 'post' ? postName() : kk === 'regent' ? REGENT_NAMES[Math.floor(rng() * REGENT_NAMES.length)] : kk === 'slipway' ? 'the Old Slipway'
        : kk === 'landing' ? landingName() : `${fname} Landing (${side})`
    const pa = place(a, label(ka, 'west'), ka)
    const pb = place(b, label(kb, 'east'), kb)
    const f: Ferry = { a: pa, b: pb, hexes: Math.max(1, distance(cells[a], cells[b]) - 1), kind,
      name: kind === 'regent' ? "the regent's ship" : kind === 'ship' ? 'your own ship' : `the ${fname} ferry` }
    if (kind === 'regent') {
      // the three orc camps that plague the regent: in rough country a short march from the quay
      const quay = cells[a]
      const spots = all.filter((i) => on(k, i) && !site(i) && distance(cells[i], quay) >= 6 && distance(cells[i], quay) <= 14)
      f.camps = []
      for (let m = 0; m < REGENT_CAMPS && spots.length; m++) {
        const j = spots.splice(Math.floor(rng() * spots.length), 1)[0]
        if (lairs.some((l) => distance(l, cells[j]) < 5)) { m--; continue }
        lairs.push({ col: cells[j].col, row: cells[j].row, kind: 'orcs', strength: REGENT_CAMP_STRENGTH })
        f.camps.push(lairs.length - 1)
      }
    }
    ferries.push(f)
  })

  // castles: in the middle of the settled island and of the far shore
  for (const k of [1, 4]) {
    const x = (bounds[k] + bounds[k + 1]) >> 1
    const at = near(k, x, Math.round(H * (0.35 + 0.3 * rng())), 14, (i) => site(i) || cells[i].terrain === 'hills')
    if (at !== undefined) place(at, castleName(), 'castle')
  }
  // the islands' own settlements: trading villages, miners' outposts by ore, woodsmen's villages by the woods, and
  // herders out on the grass, spread across each island (a slot each along it, at a random height)
  const ORES = new Set(['copper', 'iron', 'silver', 'coal', 'stone'])
  const byOre = (i: number) => site(i) && ring(i, 3).some((j) => ORES.has(cells[j].resource ?? '') && (cells[j].terrain === 'rock' || cells[j].terrain === 'hills'))
  const byWoods = (i: number) => site(i) && ring(i, 2).filter((j) => cells[j].terrain === 'forest').length >= 4
  const grass = (i: number) => isOpen(cellLand(cells[i])) && ['grass', 'meadow', 'savannah', 'tundra', 'hills'].includes(cells[i].terrain)
  SETTLE.forEach((want, k) => {
    const todo: [Place['kind'], () => string, (i: number) => boolean][] = [
      ...Array.from({ length: want.posts }, () => ['post', postName, site] as [Place['kind'], () => string, (i: number) => boolean]),
      ...Array.from({ length: want.mines }, () => ['mine', mineName, byOre] as [Place['kind'], () => string, (i: number) => boolean]),
      ...Array.from({ length: want.lumber }, () => ['lumber', lumberName, byWoods] as [Place['kind'], () => string, (i: number) => boolean]),
      ...Array.from({ length: want.herders }, () => ['herders', herderName, grass] as [Place['kind'], () => string, (i: number) => boolean]),
    ]
    const x0 = bounds[k] + 8, x1 = bounds[k + 1] - 8
    todo.forEach(([kind, name, ok], m) => {
      const x = x0 + Math.round((x1 - x0) * (m + 0.5 + (rng() - 0.5) * 0.6) / todo.length)
      const at = near(k, x, Math.round(H * (0.25 + 0.5 * rng())), 12, ok) ?? near(k, x, Math.round(H / 2), 10)
      if (at !== undefined && distance(cells[at], start) > START_RADIUS + 2) place(at, name(), kind)
    })
  })

  // old mines: a few on each island, on a deposit (or at the foot of a mountain with one)
  const ORE = new Set(['copper', 'iron', 'silver', 'stone', 'coal'])
  const mines: OldMine[] = []
  for (let k = 0; k < mains.length; k++) {
    const spots: OldMine[] = []
    for (const i of all) {
      if (!on(k, i) || !cells[i].resource || !ORE.has(cells[i].resource!)) continue
      const t = cells[i].terrain
      if (t === 'hills') spots.push({ i, dig: i, depth: 1 })
      else if (t === 'rock') {
        const foot = nbrs(i).find((j) => on(k, j) && isOpen(cellLand(cells[j])))
        if (foot !== undefined) spots.push({ i: foot, dig: i, depth: 1 })
      }
    }
    for (let m = 0; m < 3 && spots.length; m++) {
      const s = spots.splice(Math.floor(rng() * spots.length), 1)[0]
      if (mines.some((o) => distance(cells[o.i], cells[s.i]) < 16 || o.i === s.i) || taken(s.i, 5) || distance(cells[s.i], start) <= START_RADIUS) { m--; continue }
      // deep shafts left behind: worth a train's while to stop and work (the draw kept, so nothing else moves)
      s.depth = rng() < 0.2 ? 4 : 3
      mines.push(s)
    }
  }

  // roads: on each island (none in the waste), the places tied together the shortest way (a spanning tree by
  // distance), each road laid over the easiest ground; paved between towns, villages and landings on the home, settled
  // and far-shore islands, dirt to outposts and castles and all through the marches
  const ROADED: Place['kind'][] = ['town', 'post', 'ferry', 'landing', 'regent', 'slipway', 'mine', 'lumber', 'castle', 'goal']
  const TRADE: Place['kind'][] = ['town', 'post', 'ferry', 'goal']
  const roads: NpcRoad[] = []
  for (let k = 0; k < mains.length; k++) {
    if (k === 3) continue
    const nodes = places.map((_, j) => j).filter((j) => ROADED.includes(places[j].kind) && on(k, places[j].i))
    if (nodes.length < 2) continue
    // the trading places first, linked to each other (paved but in the marches), then dirt out to the rest
    const trade = nodes.filter((j) => TRADE.includes(places[j].kind))
    const others = nodes.filter((j) => !TRADE.includes(places[j].kind))
    const tree = trade.length ? [trade[0]] : [others.shift()!]
    const link = (pending: number[], paved: boolean) => {
      while (pending.length) {
        let best: [number, number] = [tree[0], pending[0]], bd = Infinity
        for (const a of tree) for (const b of pending) { const d = distance(places[a], places[b]); if (d < bd) { bd = d; best = [a, b] } }
        tree.push(best[1]); pending.splice(pending.indexOf(best[1]), 1)
        const path = roadPath(places[best[0]].i, places[best[1]].i, (i) => on(k, i))
        if (path) roads.push({ a: best[0], b: best[1], paved, path })
      }
    }
    link(trade.slice(1), k !== 2)
    link(others, false)
  }

  layOutPlaces(seed, places, mines, lairs, cells, W, H, nbrs)
  mines.push(...oldBuildings())
  townHerders()
  return { world: { start, goal: places[0], places, ferries, mines, roads }, lairs }

  /** Drovers camped a few hexes from the big town by the start, so the first camps have herders to trade with (they
   *  roam about it each day, see game/nomad.ts herdAt). Laid out last, from their own random stream, so nothing else
   *  on the map moves for them. */
  function townHerders() {
    const town = places.find((p) => p.kind === 'town')
    if (!town) return
    const rr = rngFor(seed, 'nomad-town-herders')
    const busy = new Set<number>([...places.flatMap((p) => [p.i, ...(p.hexes ?? [])]), ...roads.flatMap((r) => r.path), ...mines.flatMap((m) => [m.i, m.dig])])
    const grassy = (i: number) => ['grass', 'meadow', 'savannah', 'tundra', 'hills'].includes(cellLand(cells[i]).terrain) && isOpen(cellLand(cells[i]))
    const spots = all.filter((i) => on(0, i) && grassy(i) && !busy.has(i) && distance(cells[i], town) >= 5 && distance(cells[i], town) <= 8
      && !places.some((p) => distance(cells[i], p) < 4) && !lairs.some((l) => distance(cells[i], l) < 6))
    if (!spots.length) return
    place(spots[Math.floor(rr() * spots.length)], `the ${town.name} drovers`, 'herders')
  }

  /** Buildings left standing at a high level on each island, clear of the places, their streets, the roads, the
   *  mines and the lairs: worth moving the camp beside. Their own random stream, laid out after everything else, so
   *  nothing else on the map moves for them. */
  function oldBuildings(): OldMine[] {
    const rr = rngFor(seed, 'nomad-old-buildings')
    const out: OldMine[] = []
    const busy = new Set<number>([...places.flatMap((p) => [p.i, ...(p.hexes ?? [])]), ...roads.flatMap((r) => r.path), ...mines.flatMap((m) => [m.i, m.dig])])
    const clear = (i: number) => !busy.has(i) && !taken(i, 5) && distance(cells[i], start) > START_RADIUS + 4
      && ![...mines, ...out].some((m) => distance(cells[m.i], cells[i]) < 8) && !lairs.some((l) => distance(cells[i], l) < 6)
    const terr = (i: number) => cellLand(cells[i]).terrain
    const KINDS: { kind: OldBuilding; level: number; n: number; ok: (k: number, i: number) => boolean }[] = [
      { kind: 'lumber_camp', level: 3, n: 2, ok: (k, i) => on(k, i) && terr(i) === 'forest' },
      { kind: 'hunting_lodge', level: 1, n: 2, ok: (k, i) => on(k, i) && ['forest', 'tundra', 'savannah'].includes(terr(i)) },
      { kind: 'beehive', level: 3, n: 1, ok: (k, i) => on(k, i) && ['grass', 'meadow', 'savannah'].includes(terr(i)) && !hasTrees(cellLand(cells[i])) },
      { kind: 'docks', level: 3, n: 1, ok: (k, i) => cells[i].tier === 0 && cells[i].terrain === 'shallow' && nbrs(i).some((j) => on(k, j) && isOpen(cellLand(cells[j]))) },
    ]
    for (let k = 0; k < mains.length; k++) for (const o of KINDS) {
      const spots = all.filter((i) => o.ok(k, i))
      for (let m = 0; m < o.n && spots.length;) {
        const i = spots.splice(Math.floor(rr() * spots.length), 1)[0]
        if (!clear(i)) continue
        out.push({ i, dig: i, depth: 1, kind: o.kind, level: o.level })
        m++
      }
    }
    return out
  }

  /** The easiest way over the land from one hex to another on the same island (null: none). */
  function roadPath(from: number, to: number, ok: (i: number) => boolean): number[] | null {
    const COST: Record<string, number> = { grass: 1, meadow: 1, savannah: 1, beach: 1.5, desert: 1.5, tundra: 1.5, hills: 2.5, forest: 2.5, swamp: 4, rock: 9, snow: 9 }
    const dist = new Float64Array(cells.length).fill(Infinity), prev = new Int32Array(cells.length).fill(-1)
    dist[from] = 0
    const open = [from]
    while (open.length) {
      // a small binary-heap-free search: the open list is short (roads are local), pick the nearest
      let bi = 0
      for (let j = 1; j < open.length; j++) if (dist[open[j]] < dist[open[bi]]) bi = j
      const i = open.splice(bi, 1)[0]
      if (i === to) break
      for (const j of nbrs(i)) {
        if (!land(j) || !ok(j)) continue
        const d = dist[i] + (COST[cells[j].terrain] ?? 2) + (cells[j].riverTo !== -1 ? 1 : 0)
        if (d < dist[j]) { if (dist[j] === Infinity) open.push(j); dist[j] = d; prev[j] = i }
      }
    }
    if (dist[to] === Infinity) return null
    const path: number[] = []
    for (let j = to; j !== -1; j = prev[j]) path.unshift(j)
    return path
  }
}
