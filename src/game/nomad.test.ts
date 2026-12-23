import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { islandOf } from '../world/modes'
import { START_RADIUS } from '../world/nomad'
import { spiral } from '../world/hex'
import { hasTrees } from '../world/land'
import { distance } from '../world/hex'
import { playerDate, isSabbath } from './calendar'
import { BUILDINGS } from './data'
import { apply, buildSiteError, foundingProblem, landFn, newGame, popCap, setWork, storageCap, territory, validate } from './reducer'
import { CAMP_RADIUS, GOAL_REACH, HERD_ROAM, herdAt, herdersNear, campProblem, fareValue, payFare, planTrek, trekStep } from './nomad'
import { campPasture, GRAZE_DAYS, grassLeft, grazeNight, HAY_SHEEP_DAYS, OXEN_PER_WAGON, OX_SHEEP, penPasture } from './graze'
import type { Building, GameEvent, GameState, Token } from './types'

const world = generateWorld('nomad-test')
const MON = '2026-12-07T10:00:00.000Z'
let n = 0
const ev = <T extends GameEvent['t']>(t: T, playerId: string, at: string, rest: Omit<Extract<GameEvent, { t: T }>, 't' | 'id' | 'at' | 'playerId'>) =>
  ({ t, id: `e${n++}`, at, playerId, ...rest }) as GameEvent
const token = (s: GameState, who: string, size: Token['size']) => {
  const t: Token = { id: `tok${n++}`, size, strength: 1, date: '2026-12-07', slot: 0 }
  s.players[who].tokens.push(t)
  return t.id
}
const start = world.nomad!.start
/** a free spot near the start */
const startSite = (s: GameState) => {
  for (let r = 0; r <= 10; r++) for (let dc = -r; dc <= r; dc++) {
    const site = { col: start.col + dc, row: start.row + r - Math.abs(dc) }
    if (!foundingProblem(s, world, site)) return site
  }
  throw new Error('no site')
}
const setup = (who = 'ann') => {
  const s = newGame(world, '2026-12-06')
  apply(s, world, ev('join', who, MON, { name: 'Ann', site: startSite(s), resetHour: 0, tz: 0 }))
  return { s, v: s.villages[`v_${who}`], p: s.players[who] }
}
/** every hex seen (so a path can be planned anywhere) */
const seeAll = (s: GameState) => { s.revealed = world.cells.map((_, i) => i) }
/** a camp spot about `d` hexes east of the village, on the same land */
const eastOf = (s: GameState, v: { col: number; row: number }, d: number) => {
  for (let dc = d; dc < d + 30; dc++) for (let dr = 0; dr < 20; dr++) for (const sg of [1, -1]) {
    const to = { col: v.col + dc, row: v.row + sg * dr }
    if (to.row < 0 || to.row >= world.height) continue
    if (campProblem(world, s, landFn(world, s), s.villages.v_ann, to.col, to.row)) continue
    if (typeof planTrek(world, s, landFn(world, s), s.villages.v_ann, to) === 'string') continue
    return to
  }
  throw new Error('nowhere to go')
}

describe('a nomad world', () => {
  it('is a long strip, with a start in the west, a goal in the east and ferries over its seas', () => {
    expect(world.width).toBe(480)
    expect(world.height).toBe(96)
    expect(start.col).toBeLessThan(40)
    // Dawnhaven: on the west side of the far shore
    expect(islandOf(world.nomad!.goal.col, world.width)).toBe(4)
    expect(world.nomad!.goal.col).toBeLessThan(0.8 * world.width + 30)
    // five islands, four crossings: two ferries, the regent's ship, and the ship the trains build
    expect(world.nomad!.ferries.map((f) => f.kind)).toEqual(['ferry', 'ferry', 'regent', 'ship'])
    const kinds = world.nomad!.places.map((p) => p.kind)
    expect(kinds.filter((k) => k === 'town')).toHaveLength(1)
    // villages, miners and woodsmen on the first two islands; nobody at all in the waste
    for (const k of [0, 1]) for (const kind of ['post', 'mine', 'lumber', 'herders']) expect(world.nomad!.places.some((p) => p.kind === kind && islandOf(p.col, world.width) === k)).toBe(true)
    expect(world.nomad!.places.filter((p) => islandOf(p.col, world.width) === 3).map((p) => p.kind).sort()).toEqual(['landing', 'slipway'])
    expect(kinds.filter((k) => k === 'herders').length).toBeGreaterThanOrEqual(4)
    expect(world.nomad!.ferries[2].camps).toHaveLength(3)
    // the big town is by the start
    expect(distance(world.nomad!.places.find((p) => p.kind === 'town')!, start)).toBeLessThan(START_RADIUS)
    expect(world.nomad!.mines.length).toBeGreaterThan(4)
  })

  it('a train starts in the far west with a hearth, a living wagon and a store wagon, and neighbours camp side by side', () => {
    const { s, v } = setup()
    expect(v.nomad).toBe(true)
    expect(v.name).toBe("Ann's Wagon Train")
    expect(v.buildings.map((b) => b.type).sort()).toEqual(['living_wagon', 'store_wagon'])
    for (const b of v.buildings) {
      expect(distance(b, v)).toBeGreaterThan(0)
      expect(distance(b, v)).toBeLessThanOrEqual(4)
    }
    // beds: 4 in the hearth wagon, 6 in the living wagon, and 5 tents of 4 pitched round them
    expect(popCap(v)).toBe(4 + 6 + 5 * 4)
    // the stores are weighed: the hearth wagon, the living wagon and the store wagon carry 2,700 lb
    expect(storageCap(v)).toBe(2700 / 2)
    expect(territory(v)[0].radius).toBe(CAMP_RADIUS)
    const far = world.cells.find((c) => c.tier > 0 && distance(c, start) > 20 && distance(c, start) < 30)!
    expect(foundingProblem(s, world, far)).toMatch(/far west/)
    // no gap between camps: a second train right next door
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    expect(s.villages.v_bob).toBeTruthy()
    expect(distance(s.villages.v_bob, v)).toBeLessThan(8)
  })

  it('breaking camp: the train rolls hex by hex, works nothing on the road, and spreads out round the hearth when it gets in', () => {
    const { s, v, p } = setup()
    seeAll(s)
    const to = eastOf(s, v, 14)
    const before = { col: v.col, row: v.row }
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'small'), action: 'move', col: to.col, row: to.row }))).toMatch(/medium/)
    p.tokens = []
    apply(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))
    expect(v.trek).toBeTruthy()
    expect(v.trek!.path[0]).toBe(before.row * world.width + before.col)
    expect(territory(v)).toEqual([])
    expect(buildSiteError(world, s, v, BUILDINGS.field, to.col, to.row)).toMatch(/road/)
    // halfway: the train (and its wagons) is somewhere along the way
    const mid = v.trek!.times[Math.floor(v.trek!.times.length / 2)]
    apply(s, world, ev('roads', 'ann', mid, {}))
    expect(v.trek).toBeTruthy()
    expect(distance(v, before)).toBeGreaterThan(0)
    expect(v.buildings.every((b) => b.col === v.col && b.row === v.row)).toBe(true)
    // in: camped, wagons out round it
    const end = v.trek!.times[v.trek!.times.length - 1]
    apply(s, world, ev('roads', 'ann', end, {}))
    expect(v.trek).toBeUndefined()
    expect({ col: v.col, row: v.row }).toEqual(to)
    for (const b of v.buildings) expect(distance(b, v)).toBeGreaterThan(0)
    expect(new Set(v.buildings.map((b) => `${b.col},${b.row}`)).size).toBe(v.buildings.length)
    // and a wagon can be moved anywhere free in the camp, for nothing
    const w = v.buildings[0]
    const spot = { col: v.col + 2, row: v.row }
    if (!validate(s, world, ev('wagon', 'ann', end, { building: w.id, ...spot }))) {
      apply(s, world, ev('wagon', 'ann', end, { building: w.id, ...spot }))
      expect({ col: w.col, row: w.row }).toEqual(spot)
    }
    expect(validate(s, world, ev('wagon', 'ann', end, { building: w.id, col: v.col + CAMP_RADIUS + 2, row: v.row }))).toMatch(/far/)
  })

  it('nothing rolls in winter: a train still on the road on Saturday waits for Sunday', () => {
    const { s, v, p } = setup()
    seeAll(s)
    const to = eastOf(s, v, 40)
    const fri = '2026-12-11T20:00:00.000Z'
    expect(validate(s, world, ev('act', 'ann', '2026-12-12T10:00:00.000Z', { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))).toMatch(/winter/)
    p.tokens = []
    apply(s, world, ev('act', 'ann', fri, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))
    const t = v.trek!
    expect(Date.parse(t.times[t.times.length - 1]) - Date.parse(fri)).toBeGreaterThan(24 * 3_600_000)
    // no hex is begun on the Saturday
    let from = fri
    for (const x of t.times) {
      expect(isSabbath(playerDate(from, 0, 0)) && isSabbath(playerDate(x, 0, 0))).toBe(false)
      from = x
    }
    expect(t.times.some((x) => playerDate(x, 0, 0) === '2026-12-13')).toBe(true)
  })

  it('stopping short: the train makes camp where it has got to', () => {
    const { s, v } = setup()
    seeAll(s)
    const to = eastOf(s, v, 20)
    apply(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))
    const at = v.trek!.times[3]
    const k = trekStep(v.trek!, at)
    const hex = v.trek!.path[k]
    apply(s, world, ev('halt', 'ann', at, {}))
    expect(v.trek).toBeUndefined()
    expect(v.row * world.width + v.col).toBe(hex)
  })

  it('pulling a building down gives back half; building over one does too', () => {
    const { s, v } = setup()
    const spot = v.buildings[0]
    v.buildings.push({ id: 'f', type: 'palisade', col: v.col, row: v.row + 3, progress: 1 })
    const timber = v.goods.timber ?? 0
    apply(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'small'), action: 'teardown', col: v.col, row: v.row + 3 }))
    expect(v.buildings.some((b) => b.id === 'f')).toBe(false)
    expect(v.goods.timber).toBe(timber + BUILDINGS.palisade.cost.timber! / 2)
    expect(spot).toBeTruthy()
  })

  it('hay is cut in summer and autumn on open grass, and leaves the hex bare', () => {
    const { s, v } = setup()
    const meadow = territoryHexes(s, v).find((i) => ['meadow', 'grass'].includes(landFn(world, s)(i).terrain) && !s.villages.v_ann.buildings.some((b) => b.row * world.width + b.col === i) && i !== v.row * world.width + v.col)!
    const c = world.cells[meadow]
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'small'), action: 'hay', col: c.col, row: c.row }))).toMatch(/summer/)
    const TUE = '2026-12-08T10:00:00.000Z'
    const hay = v.goods.hay ?? 0
    apply(s, world, ev('act', 'ann', TUE, { tokenId: token(s, 'ann', 'small'), action: 'hay', col: c.col, row: c.row }))
    expect(v.goods.hay).toBe(hay + 3)
    expect(grassLeft(s, meadow, '2026-12-08')).toBe(0)
    expect(grassLeft(s, meadow, '2026-12-22')).toBeLessThan(1) // winters don't count
    expect(grassLeft(s, meadow, '2026-12-25')).toBe(1)
  })

  it('the oxen graze the pasture down, and eat hay in winter', () => {
    const { s, v } = setup()
    const oxen = 3 * OXEN_PER_WAGON * OX_SHEEP
    // a summer night: all from the pasture
    const g = grazeNight(world, s, landFn(world, s), v, '2026-12-08')
    expect(g.grazed).toBeCloseTo(oxen)
    expect(g.hay).toBe(0)
    // the grass round camp is eaten down, night after night, until the hay has to make up the rest
    let hayDay = -1
    for (let d = 0; d < 200 && hayDay < 0; d++) if (grazeNight(world, s, landFn(world, s), v, '2026-12-09').hay > 0) hayDay = d
    expect(hayDay).toBeGreaterThanOrEqual(1)
    // winter: snow on the grass, so it's hay
    v.goods.hay = 10
    const w = grazeNight(world, s, landFn(world, s), v, '2026-12-12')
    expect(w.grazed).toBe(0)
    expect(w.hay).toBeCloseTo(oxen / HAY_SHEEP_DAYS)
    expect(GRAZE_DAYS).toBeGreaterThan(0)
  })

  it("a pen shows its flock's own grazing, and what it adds to the camp's pasture", () => {
    const { s, v } = setup()
    const land = landFn(world, s), d = '2026-12-08'
    const base = campPasture(world, s, land, v, d)
    // a pen out on its own, on open grass well away from the hearth wagon
    const spot = spiral(v, CAMP_RADIUS).find((o) => distance(v, o) >= 6 && spiral(o, 1).every((x) => { const l = land(x.row * world.width + x.col); return ['meadow', 'grass'].includes(l.terrain) && !hasTrees(l) }))
    if (!spot) throw new Error('no open meadow near the start')
    const pen = { id: 'pen1', type: 'pen', col: spot.col, row: spot.row, progress: 1, herd: [2, 0, 3, 2, 0] } as Building
    v.buildings.push(pen)
    const g = penPasture(world, s, land, v, pen, d)
    expect(g.hexes.length).toBe(6) // the six round it (its own hex is built on)
    expect(g.now).toBeCloseTo(g.best)
    expect(g.adds).toBeCloseTo(g.now)
    expect(campPasture(world, s, land, v, d)).toBeCloseTo(base + g.adds)
    // grazed down, the grass shows it
    grazeNight(world, s, land, v, d)
    expect(Math.min(...penPasture(world, s, land, v, pen, d).left)).toBeLessThanOrEqual(1)
  })

  it('the seas are crossed by ferry, for a fare in metal or barter', () => {
    const { s, v } = setup()
    seeAll(s)
    const f = world.nomad!.ferries[0]
    const far = world.nomad!.places[f.b]
    const to = spiralOf(far, 6).find((x) => islandOf(x.col, world.width) === 1 && !campProblem(world, s, landFn(world, s), v, x.col, x.row))!
    const plan = planTrek(world, s, landFn(world, s), v, to)
    if (typeof plan === 'string') throw new Error(plan)
    expect(plan.ferries.length).toBeGreaterThan(0)
    const fare = plan.fares.reduce((a, x) => a + x, 0)
    v.goods = { silver: 0, ox: 6 }
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))).toMatch(/ferry wants/)
    v.goods = { silver: 10, cloth: 5, ox: 6 }
    const pay = payFare(v.goods, fare)!
    expect(fareValue(pay)).toBeGreaterThanOrEqual(fare)
    expect(Object.keys(pay)).toEqual(['silver'])
    expect(payFare({ cloth: 60 }, fare)).toBeTruthy() // barter: cloth at three quarters of its worth
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row, goods: pay }))).toBeNull()
  })

  it('the world is won when every train has reached the goal town', () => {
    const { s, v, p } = setup()
    const goal = world.nomad!.goal
    // put the train on the road, all but in
    const near = spiralOf(goal, GOAL_REACH).find((x) => distance(x, goal) > 0 && !campProblem(world, s, landFn(world, s), v, x.col, x.row))!
    v.trek = { path: [v.row * world.width + v.col, near.row * world.width + near.col], times: ['2026-12-07T11:00:00.000Z'], departAt: MON }
    apply(s, world, ev('roads', 'ann', '2026-12-07T12:00:00.000Z', {}))
    expect(s.reached?.[p.id]).toBeTruthy()
    expect(s.won).toBeTruthy()
  })

  it('other worlds are as they were', () => {
    const w = generateWorld('test-seed')
    expect(w.nomad).toBeUndefined()
    expect(w.width).toBe(128)
  })
})

function territoryHexes(_s: GameState, v: { col: number; row: number }) {
  const out: number[] = []
  for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
    const c = v.col + dc, r = v.row + dr
    if (c >= 0 && r >= 0 && c < world.width && r < world.height && distance({ col: c, row: r }, v) <= 4) out.push(r * world.width + c)
  }
  return out
}

describe('towns and villages have streets, outposts cottages', () => {
  const places = world.nomad!.places
  it('every town and village covers 7 hexes or more (the big towns 12 or more), all distinct and on land', () => {
    const all = new Set<number>()
    for (const p of places) {
      const want = p.kind === 'town' || p.kind === 'goal' ? 12 : p.kind === 'post' || p.kind === 'ferry' ? 7 : 0
      if (!want) continue
      expect(p.hexes!.length, p.name).toBeGreaterThanOrEqual(want)
      expect(p.hexes![0]).toBe(p.i)
      expect(p.hexes).toContain(p.centre)
      for (const h of p.hexes!) { expect(all.has(h)).toBe(false); all.add(h); expect(world.cells[h].tier).toBeGreaterThan(0) }
    }
  })
  it('a mine or mill outpost has cottages beside it; no old mine stands in a town', () => {
    for (const p of places.filter((x) => x.kind === 'mine' || x.kind === 'lumber')) {
      expect(p.hexes!.length, p.name).toBeGreaterThanOrEqual(2)
      for (const h of p.hexes!) expect(distance(world.cells[h], p)).toBeLessThanOrEqual(1)
    }
    const covered = new Set(places.flatMap((p) => p.hexes ?? []))
    for (const m of world.nomad!.mines) { expect(covered.has(m.i)).toBe(false); expect(covered.has(m.dig)).toBe(false) }
  })
  it('nobody camps in a town\'s streets', () => {
    const { s } = setup()
    const town = places.find((p) => p.kind === 'town')!
    const street = town.hexes!.find((h) => h !== town.i)!
    const c = world.cells[street]
    expect(campProblem(world, s, landFn(world, s), null, c.col, c.row)).toMatch(/stands here/)
  })
})

describe('trading posts, castles, old mines and the forge wagon', () => {
  it('merchants call only by a trading post (a caravan with anvils and hay); elsewhere just a pedlar', async () => {
    const { merchants } = await import('./market')
    const { s, v } = setup()
    const post = world.nomad!.places.find((p) => p.kind === 'post')!
    // out in the waste, away from every village
    const waste = world.cells.find((c) => c.tier > 0 && islandOf(c.col, world.width) === 3 && world.nomad!.places.every((p) => distance(p, c) > 12))!
    const far = merchants(world, s, { ...v, col: waste.col, row: waste.row }, '2026-12-08').map((m) => m.kind)
    const near = { ...v, col: post.col + 2, row: post.row }
    const there = merchants(world, s, near, '2026-12-08')
    expect(far).toEqual(['pedlar'])
    expect(there.map((m) => m.kind)).toContain('caravan')
    expect(there.find((m) => m.kind === 'caravan')!.wares.anvil).toBeGreaterThanOrEqual(1)
  })

  it('a camp by a post or castle is sheltered from raids', async () => {
    const { shelterOf } = await import('./nomad')
    const castle = world.nomad!.places.find((p) => p.kind === 'castle')!
    expect(shelterOf(world, { col: castle.col + 3, row: castle.row })).toBe(castle)
    expect(shelterOf(world, { col: castle.col + 30, row: castle.row })).toBeNull()
  })

  it('an old mine opens again for a little timber, at its old depth', () => {
    const { s, v, p } = setup()
    const m = world.nomad!.mines[0]
    const c = world.cells[m.i]
    // camp beside it
    v.col = c.col; v.row = c.row + 2
    if (campProblem(world, s, landFn(world, s), null, v.col, v.row)) v.row = c.row - 2
    v.buildings = []
    setWork(world, s) // (moved by hand: its work area follows)
    v.goods = { timber: 5, planks: 2 }
    const kind = world.cells[m.dig].resource === 'stone' ? 'quarry' : 'mine'
    p.tokens = []
    const e = ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'build', col: c.col, row: c.row, building: kind })
    expect(validate(s, world, e)).toBeNull()
    apply(s, world, e)
    const b = v.buildings.find((x) => x.type === kind)!
    expect(b.reopened).toBe(true)
    expect(b.depth).toBe(m.depth)
    expect(v.goods.timber).toBe(3)
  })

  it('old lumber camps, lodges, beehives and docks stand on every settled island, and open again at their level', () => {
    const olds = world.nomad!.mines.filter((m) => m.kind)
    for (const kind of ['lumber_camp', 'hunting_lodge', 'beehive', 'docks'] as const) expect(olds.some((m) => m.kind === kind), kind).toBe(true)
    expect(world.nomad!.mines.filter((m) => !m.kind).every((m) => m.depth >= 3)).toBe(true)
    const { s, v, p } = setup()
    const m = olds.find((x) => x.kind === 'lumber_camp')!
    const c = world.cells[m.i]
    for (const [dc, dr] of [[0, 2], [0, -2], [2, 0], [-2, 0], [1, 2], [-1, -2]]) {
      v.col = c.col + dc; v.row = c.row + dr
      if (!campProblem(world, s, landFn(world, s), null, v.col, v.row)) break
    }
    v.buildings = []
    setWork(world, s)
    v.goods = { timber: 5, planks: 2 }
    p.tokens = []
    const e = ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'build', col: c.col, row: c.row, building: 'lumber_camp' })
    expect(buildSiteError(world, s, v, BUILDINGS.lumber_camp, c.col, c.row)).toBeNull()
    expect(validate(s, world, e)).toBeNull()
    apply(s, world, e)
    const b = v.buildings.find((x) => x.type === 'lumber_camp')!
    expect(b).toMatchObject({ reopened: true, level: 3 })
    expect(v.goods.timber).toBe(3)
  })

  it('a workshop wagon fitted with a forge needs an anvil, and wears it down', () => {
    const { s, v } = setup()
    v.buildings.push({ id: 'forge', type: 'workshop_wagon', col: v.col, row: v.row - 1, progress: 1, order: 'helmets', fitting: 'forge_kit' })
    v.goods = { ...v.goods, copper: 10, charcoal: 10 }
    v.population = 40
    const night = (date: string) => apply(s, world, ev('tick', 'ann', `${date}T23:30:00.000Z`, { date }))
    night('2026-12-07')
    expect(v.goods.helmet ?? 0).toBe(0)
    v.goods.anvil = 1
    night('2026-12-08')
    expect(v.goods.helmet).toBeGreaterThan(0)
    expect(v.goods.anvil).toBeLessThan(1)
  })
})

describe('the order buildings work in', () => {
  it('a hunting lodge built after the smokehouse still brings its game in first, so it is cured that night', async () => {
    const { workOrder } = await import('./reducer')
    const { needOf } = await import('./workers')
    const { v } = setup()
    v.buildings.push({ id: 'smoke', type: 'smokehouse', col: v.col, row: v.row - 1, progress: 1, order: 'cure' })
    v.buildings.push({ id: 'lodge', type: 'hunting_lodge', col: v.col, row: v.row + 1, progress: 1 })
    v.buildings.push({ id: 'ws', type: 'workshop_wagon', col: v.col + 1, row: v.row, progress: 1, order: 'planks', fitting: 'workbench' })
    v.buildings.push({ id: 'saw', type: 'lumber_camp', col: v.col - 1, row: v.row, progress: 1 })
    const ids = workOrder(v).map((b) => b.id)
    expect(ids.indexOf('lodge')).toBeLessThan(ids.indexOf('smoke'))
    expect(ids.indexOf('saw')).toBeLessThan(ids.indexOf('ws'))
    // a workshop wagon takes a crew to work its fitting, none with nothing fitted
    expect(needOf(v.buildings.find((b) => b.id === 'ws')!)).toBe(3)
    expect(needOf({ type: 'workshop_wagon', order: 'planks' })).toBe(0)
  })
})

describe('caravans with a store wagon', () => {
  it('a store wagon goes with its driver, carries 2,000 lb, takes its cover with it, and the camp waits for it', async () => {
    const { holds, wagonsAway } = await import('./cover')
    const { caravanCarry } = await import('./reducer')
    const { s, v } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    const bob = s.villages.v_bob
    v.goods = { ...v.goods, grain: 115 }
    const plain = caravanCarry(world, s, v, bob, 2).cap
    expect(caravanCarry(world, s, v, bob, 2, 1).cap - plain).toBeGreaterThanOrEqual(2000)
    expect(caravanCarry(world, s, v, bob, 2, 5).wagons).toBe(1) // there's only the one
    const covered = holds(v, MON).covered
    const send = (wagons: number, crew: number) => ev('act', 'ann', MON, { tokenId: 'free', action: 'caravan', col: bob.col, row: bob.row, to: 'v_bob', goods: { grain: 100 }, crew, food: { grain: 10 }, wagons })
    expect(validate(s, world, send(1, 1))).toBeNull()
    expect(validate(s, world, send(2, 2))).toMatch(/1 store wagon at home/)
    apply(s, world, send(1, 1))
    expect(wagonsAway(v, MON)).toBe(1)
    expect(holds(v, MON).covered).toBe(covered - 2000)
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: v.col + 3, row: v.row }))).toMatch(/store wagon is away/)
  })
})

describe('shared buildings', () => {
  it("a camp works another camp's building within reach, as far as there's room in its crew; each keeps what its own people make", async () => {
    const { jobs, needOf } = await import('./workers')
    const { s, v } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    const bob = s.villages.v_bob
    // Ann's lumber camp (a crew of 10) between the two camps; Ann has only 4 spare hands for it
    const spot = { col: v.col, row: v.row + 2 }
    v.buildings.push({ id: 'lumber', type: 'lumber_camp', col: spot.col, row: spot.row, progress: 1 })
    const b = v.buildings.find((x) => x.id === 'lumber')!
    expect(needOf(b, 'summer')).toBe(10)
    v.population = 4
    bob.population = 30
    apply(s, world, ev('seen', 'ann', MON, { ids: ['x'] })) // links the camps
    expect(jobs(v, 'summer').lumber).toBe(4)
    expect(jobs(bob, 'summer').lumber).toBe(6) // the room left
    // Bob's people make Bob's timber
    const before = bob.goods.timber ?? 0
    apply(s, world, ev('tick', 'bob', '2026-12-08T23:30:00.000Z', { date: '2026-12-08' }))
    expect(bob.goods.timber ?? 0).toBeGreaterThan(before)
    // with Ann's camp gone, Bob may fill it
    v.trek = { path: [0, 1], times: ['2030-01-01T00:00:00.000Z'], departAt: MON }
    expect(jobs(bob, 'summer').lumber).toBe(10)
  })

  it("tonight's forecast counts what a camp's people make in another camp's building, on a fresh copy of the state", async () => {
    const { tonight } = await import('./reducer')
    const { s, v } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    const bob = s.villages.v_bob
    v.buildings.push({ id: 'lumber', type: 'lumber_camp', col: v.col, row: v.row + 2, progress: 1 })
    v.population = 4
    bob.population = 30
    apply(s, world, ev('jobs', 'bob', MON, { auto: false, jobs: { lumber: 6 } }))
    const fresh = structuredClone(s) // as the app holds it: nothing linked
    const t = tonight(fresh, world, fresh.players.bob, new Date('2026-12-08T12:00:00.000Z'))
    expect(t.sources.find((x) => x.id === 'lumber')?.delta.timber ?? 0).toBeGreaterThan(0)
    // working a shift there (an action) is checked without falling over
    const tok = token(s, 'bob', 'small')
    expect(() => validate(fresh, world, ev('act', 'bob', MON, { tokenId: tok, action: 'work', col: v.col, row: v.row + 2 }))).not.toThrow()
  })

  it('its owner can keep a building to their own camp, and open it again; new ones start kept', async () => {
    const { jobs } = await import('./workers')
    const { s, v } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    const bob = s.villages.v_bob
    v.buildings.push({ id: 'lumber', type: 'lumber_camp', col: v.col, row: v.row + 2, progress: 1 })
    v.population = 4
    bob.population = 30
    apply(s, world, ev('seen', 'ann', MON, { ids: ['x'] }))
    expect(jobs(bob, 'summer').lumber).toBe(6) // built before SHARE_FROM: open
    expect(validate(s, world, ev('share', 'bob', MON, { building: 'lumber', open: false }))).toMatch(/your buildings/)
    apply(s, world, ev('share', 'ann', MON, { building: 'lumber', open: false }))
    expect(v.buildings.find((x) => x.id === 'lumber')!.closed).toBe(true)
    expect(jobs(bob, 'summer').lumber).toBeUndefined()
    apply(s, world, ev('share', 'ann', MON, { building: 'lumber', open: true }))
    expect(jobs(bob, 'summer').lumber).toBe(6)
    // a building put up from SHARE_FROM starts kept to its camp
    const tok = token(s, 'ann', 'medium')
    v.goods = { ...v.goods, timber: 50, stone: 50 }
    const late = '2026-12-16T10:00:00.000Z'
    let site: { col: number; row: number; type: string } | undefined
    for (const c of spiral(v, 4)) for (const type of ['field', 'garden', 'lumber_camp', 'quarry']) {
      if (!site && !validate(s, world, ev('act', 'ann', late, { tokenId: tok, action: 'build', building: type as 'field', col: c.col, row: c.row }))) site = { col: c.col, row: c.row, type }
    }
    expect(site).toBeDefined()
    if (site) {
      apply(s, world, ev('act', 'ann', late, { tokenId: tok, action: 'build', building: site.type as 'field', col: site.col, row: site.row }))
      expect(v.buildings.find((x) => x.col === site.col && x.row === site.row)?.closed).toBe(true)
    }
  })

  it("people can be put to work in another camp's building on a state just loaded, as the server checks them", () => {
    const { s, v } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    v.buildings.push({ id: 'quarry', type: 'quarry', col: v.col, row: v.row + 2, progress: 1 })
    s.villages.v_bob.population = 30
    // a copy, as the server loads it: nothing has linked its camps yet
    const fresh = structuredClone(s)
    expect(validate(fresh, world, ev('jobs', 'bob', MON, { auto: false, jobs: { quarry: 3 } }))).toBeNull()
    expect(validate(fresh, world, ev('jobs', 'bob', MON, { auto: false, jobs: { nowhere: 3 } }))).toMatch(/No such building/)
  })
})

describe('the crossings and the herders', () => {
  const across = (s: GameState, k: number) => {
    const pl = world.nomad!.places[world.nomad!.ferries[k].b]
    const x = spiralOf(pl, 8).find((o) => islandOf(o.col, world.width) === k + 1 && !campProblem(world, s, landFn(world, s), null, o.col, o.row))
    if (!x) throw new Error('nowhere to camp')
    return x
  }
  const campBy = (s: GameState, v: GameState['villages'][string], k: number) => {
    const pl = world.nomad!.places[world.nomad!.ferries[k].a]
    const x = spiralOf(pl, 8).find((o) => islandOf(o.col, world.width) === k && distance(o, pl) >= 2 && !campProblem(world, s, landFn(world, s), null, o.col, o.row))!
    v.col = x.col; v.row = x.row
  }

  it("the regent's ship sails, free, once his three orc camps are broken", async () => {
    const { ferryShut } = await import('./nomad')
    const { s, v } = setup()
    seeAll(s)
    campBy(s, v, 2)
    const to = across(s, 2)
    expect(ferryShut(world, s, 2)).toMatch(/3 orc camps/)
    expect(planTrek(world, s, landFn(world, s), v, to)).toMatch(/regent/)
    for (const j of world.nomad!.ferries[2].camps!) s.lairs[j].cleared = true
    const plan = planTrek(world, s, landFn(world, s), v, to)
    if (typeof plan === 'string') throw new Error(plan)
    expect(plan.ferries.map((f) => f.ferry)).toContain(2)
    expect(plan.fares.reduce((a, x) => a + x, 0)).toBe(0)
  })

  it('the last sea is crossed in a ship the trains build together at the slipway', async () => {
    const { SHIP_COST, ferryShut } = await import('./nomad')
    const { s, v } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    const bob = s.villages.v_bob
    seeAll(s)
    campBy(s, v, 3); bob.col = v.col; bob.row = v.row + 1
    expect(ferryShut(world, s, 3)).toMatch(/build a ship/)
    v.goods = { planks: 30, timber: 10, cloth: 4 }
    bob.goods = { cloth: 4, pitch: 8, iron: 6 }
    expect(validate(s, world, ev('contribute', 'ann', MON, { ferry: 3, goods: { planks: 31 } }))).toMatch(/still wants|Not enough/)
    apply(s, world, ev('contribute', 'ann', MON, { ferry: 3, goods: { planks: 30, timber: 10, cloth: 4 } }))
    expect(ferryShut(world, s, 3)).toBeTruthy()
    apply(s, world, ev('contribute', 'bob', MON, { ferry: 3, goods: { cloth: 4, pitch: 8, iron: 6 } }))
    expect(ferryShut(world, s, 3)).toBeNull()
    expect(s.ships![3]).toEqual(SHIP_COST)
    const plan = planTrek(world, s, landFn(world, s), v, across(s, 3))
    if (typeof plan === 'string') throw new Error(plan)
    expect(plan.ferries.map((f) => f.ferry)).toContain(3)
  })

  it('herders sell cheese, wool and meat, and a limited number of sheep, which go into a pen', async () => {
    const { merchants } = await import('./market')
    const { HERD_SPARE } = await import('./nomad')
    const { s, v } = setup()
    const band = world.nomad!.places.find((p) => p.kind === 'herders')!
    v.col = band.col + 2; v.row = band.row
    const h = merchants(world, s, v, '2026-12-08').find((m) => m.kind === 'herder')!
    expect(h).toBeTruthy()
    expect(h.wares.sheep).toBeGreaterThan(0)
    v.goods = { silver: 5 }
    expect(validate(s, world, ev('barter', 'ann', MON, { merchant: 'herder', give: { silver: 5 }, take: { sheep: 2 } }))).toMatch(/pen/)
    v.buildings.push({ id: 'pen', type: 'pen', col: v.col + 1, row: v.row, progress: 1 })
    apply(s, world, ev('barter', 'ann', MON, { merchant: 'herder', give: { silver: 5 }, take: { sheep: 2 } }))
    expect(v.goods.sheep).toBeUndefined()
    expect(v.buildings.find((b) => b.id === 'pen')!.herd![1]).toBe(3 + 2)
    expect(s.herdsSold![world.nomad!.places.indexOf(band)]).toBe(2)
    s.herdsSold![world.nomad!.places.indexOf(band)] = HERD_SPARE
    expect(merchants(world, s, v, '2026-12-09').find((m) => m.kind === 'herder')!.wares.sheep).toBeUndefined()
  })
})

/** hexes round a point, nearest first, on the map */
function spiralOf(c: { col: number; row: number }, r: number) {
  return spiral(c, r).filter((o) => o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height).sort((a, b) => distance(a, c) - distance(b, c))
}

describe('private ships', () => {
  it('a shipyard builds a seagoing ship (only in a nomad world), a train sails it over an open sea, and it moors there', async () => {
    const { BUILDINGS: B } = await import('./data')
    const { s, v } = setup()
    seeAll(s)
    const yard = { id: 'yard', type: 'shipyard' as const, col: v.col, row: v.row, progress: 1, order: '' }
    v.buildings.push(yard)
    expect(validate(s, world, ev('order', 'ann', MON, { building: 'yard', recipe: 'sea_ships' }))).toBeNull()
    expect(B.shipyard.recipes!.find((r) => r.id === 'sea_ships')!.nomad).toBe(true)
    v.buildings = v.buildings.filter((b) => b.id !== 'yard')
    // across the first sea, away from the ferry
    const f = world.nomad!.ferries[0]
    const far = world.nomad!.places[f.b]
    // a stretch of the first sea's shores well away from the ferry (and clear of the rough water north and south)
    const sea = 0.2 * world.width
    const shore = (k: number, row: number) => world.cells.find((c) => c.tier > 0 && islandOf(c.col, world.width) === k && c.row === row && Math.abs(c.col - sea) < 14 && !campProblem(world, s, landFn(world, s), null, c.col, c.row))
    v.goods = { sea_ship: 1, ox: 6 }
    // a pair of shores where sailing beats going round by the ferry
    let to: { col: number; row: number } | null = null, plan: ReturnType<typeof planTrek> = 'none'
    for (const r0 of [28, 32, 36, 40, 44, 60, 64, 68]) for (const r1 of [28, 32, 36, 40, 44, 48, 52, 56, 60, 64, 68]) {
      if (to) break
      const a = shore(0, r0), b = shore(1, r1)
      if (!a || !b || Math.abs(r1 - far.row) < 4) continue
      v.col = a.col; v.row = a.row
      const pl = planTrek(world, s, landFn(world, s), v, b)
      if (typeof pl !== 'string' && pl.sails === 1 && !pl.ferries.length) { to = b; plan = pl }
    }
    if (!to || typeof plan === 'string') throw new Error('no crossing to sail')
    // far from the ferry, the train sails its own ship over
    expect(plan.ferries).toEqual([])
    expect(plan.sails).toBe(1)
    apply(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))
    expect(v.trek).toBeTruthy()
    expect(v.goods.sea_ship).toBeUndefined()
    // and nobody makes camp at sea
    const atSea = v.trek!.times[v.trek!.path.findIndex((i) => world.cells[i].tier === 0)]
    expect(validate(s, world, ev('halt', 'ann', atSea, {}))).toMatch(/At sea/)
    // in: the ship stays, moored offshore beside where the train landed, and sails again from there
    apply(s, world, ev('roads', 'ann', v.trek!.times[v.trek!.times.length - 1], {}))
    expect(v.moored).toHaveLength(1)
    const m = v.moored![0]
    expect(world.cells[m.row * world.width + m.col].tier).toBe(0)
    expect(distance(m, v)).toBeLessThanOrEqual(CAMP_RADIUS)
    const { shipsFor } = await import('./nomad')
    expect(shipsFor(v)).toEqual([m])
  })

  it("the regent's sea and the last sea are closed to private ships", async () => {
    const { sailable } = await import('./nomad')
    const strait = (k: number) => world.cells.findIndex((c) => c.tier === 0 && c.row === 48 && Math.abs(c.col - [0.2, 0.4, 0.6, 0.8][k] * world.width) < 2)
    expect(sailable(world, strait(0))).toBe(true)
    expect(sailable(world, strait(1))).toBe(true)
    expect(sailable(world, strait(2))).toBe(false)
    expect(sailable(world, strait(3))).toBe(false)
    // rough water: nobody sails the far north or south
    const north = world.cells.findIndex((c) => c.tier === 0 && c.row === 5 && Math.abs(c.col - 0.2 * world.width) < 2)
    expect(sailable(world, north)).toBe(false)
  })

  it('news travels the paved roads: see one end and the other is known; dirt roads carry none', async () => {
    const { roadNews } = await import('./nomad')
    const { s } = setup()
    const paved = world.nomad!.roads.find((r) => r.paved)!
    const dirt = world.nomad!.roads.find((r) => !r.paved && !world.nomad!.roads.some((q) => q.paved && (q.a === r.b || q.b === r.b)))!
    const pl = world.nomad!.places
    s.revealed = [pl[paved.a].i]
    roadNews(world, s)
    expect(s.revealed).toContain(pl[paved.b].i)
    expect(paved.path.every((i) => s.revealed.includes(i))).toBe(true)
    s.revealed = [pl[dirt.a].i]
    roadNews(world, s)
    expect(s.revealed).not.toContain(pl[dirt.b].i)
  })
})

describe('gossip', () => {
  it('the folk at a village tell of something nobody has seen, and the map shows it; once a day each', async () => {
    const { rumourAt } = await import('./gossip')
    const { s, v } = setup()
    const town = world.nomad!.places.findIndex((p) => p.kind === 'town')
    const pl = world.nomad!.places[town]
    v.col = pl.col + 2; v.row = pl.row
    const r = rumourAt(world, s, v, town, '2026-12-07')!
    expect(r).toBeTruthy()
    expect(r.text).toMatch(/north|south|east|west/)
    const i = r.row * world.width + r.col
    expect(s.revealed.includes(i)).toBe(false)
    apply(s, world, ev('gossip', 'ann', MON, { place: town }))
    expect(v.rumoured!.includes(i)).toBe(true)
    expect(v.rumours).toHaveLength(1)
    // the world log says she listened, not what she heard
    expect(s.log.at(-1)!.text).not.toContain(r.text)
    expect(validate(s, world, ev('gossip', 'ann', MON, { place: town }))).toMatch(/today/)
    // too far away to hear
    v.col = pl.col + 30
    expect(validate(s, world, ev('gossip', 'ann', '2026-12-08T10:00:00.000Z', { place: town }))).toMatch(/Make camp/)
  })

  it('the folk talk only of their own island, day after day', async () => {
    const { rumourAt, rumourHexes } = await import('./gossip')
    const { islandOf } = await import('../world/modes')
    const { s, v } = setup()
    for (const [k, pl] of world.nomad!.places.entries()) {
      if (!['town', 'post', 'mine', 'herders'].includes(pl.kind)) continue
      v.col = pl.col; v.row = pl.row
      for (let d = 1; d <= 20; d++) {
        const r = rumourAt(world, s, v, k, `2026-12-${String(d).padStart(2, '0')}`)
        if (!r) break
        expect(islandOf(r.col, world.width)).toBe(islandOf(pl.col, world.width))
        v.rumoured = [...(v.rumoured ?? []), ...rumourHexes(world, r)]
      }
    }
  })

  it('miners talk of silver and old mines; herders of orcs and dragons', async () => {
    const { rumourAt } = await import('./gossip')
    const { s } = setup()
    const mine = world.nomad!.places.findIndex((p) => p.kind === 'mine')
    const herd = world.nomad!.places.findIndex((p) => p.kind === 'herders' && islandOf(p.col, world.width) === 2)
    const v = Object.values(s.villages)[0]
    const kinds = (k: number) => new Set(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map((d) => rumourAt(world, s, v, k, d)?.kind))
    for (const kind of kinds(mine)) expect(['silver', 'mine', 'dragon']).toContain(kind)
    for (const kind of kinds(herd)) expect(['orcs', 'dragon']).toContain(kind)
  })

  it("a rumour is the hearer's own: it isn't on anyone else's map, and they can still hear it themselves", async () => {
    const { rumourAt, hearsayOf } = await import('./gossip')
    const { s, v } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    const b = s.villages.v_bob
    const town = world.nomad!.places.findIndex((p) => p.kind === 'town')
    const pl = world.nomad!.places[town]
    v.col = pl.col + 2; v.row = pl.row
    b.col = pl.col - 2; b.row = pl.row
    const r = rumourAt(world, s, v, town, '2026-12-07')!
    apply(s, world, ev('gossip', 'ann', MON, { place: town }))
    expect(hearsayOf(s, 'ann').length).toBeGreaterThan(0)
    expect(hearsayOf(s, 'bob')).toEqual([])
    expect(b.rumoured ?? []).toEqual([])
    // Bob hears the same news fresh when he listens
    expect(rumourAt(world, s, b, town, '2026-12-07')).toEqual(r)
    // and only Ann's train can make for the hex she heard of
    const i = r.row * world.width + r.col
    expect(v.rumoured).toContain(i)
    expect(b.rumoured?.includes(i)).toBeFalsy()
  })

  it('old shared rumours go back to the camps that heard them', async () => {
    const { upgradeState } = await import('./reducer')
    const { s, v } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    const c = world.cells.find((o) => o.tier > 0 && o.col > 100 && !s.revealed.includes(o.row * world.width + o.col))!
    const i = c.row * world.width + c.col
    s.rumoured = [i]
    v.rumours = [{ at: MON, text: 'news', col: c.col, row: c.row, place: 'Somewhere' }]
    upgradeState(s, world, MON)
    expect(s.rumoured).toBeUndefined()
    expect(v.rumoured).toEqual([i])
    expect(s.villages.v_bob.rumoured).toBeUndefined()
  })
})

describe('woods run out', () => {
  it('cutting wood fells a tree at a time, and the hex goes bare', async () => {
    const { standingTrees } = await import('./reducer')
    const { s, v } = setup()
    const wood = spiralOf(v, CAMP_RADIUS).map((o) => o.row * world.width + o.col).find((i) => world.cells[i].terrain === 'forest' && standingTrees(world, s, i) >= 2 && !v.buildings.some((b) => b.row * world.width + b.col === i))!
    const c = world.cells[wood]
    const n = standingTrees(world, s, wood)
    for (let k = 0; k < n; k++) apply(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'small'), action: 'chop', col: c.col, row: c.row }))
    expect(standingTrees(world, s, wood)).toBe(0)
    expect(v.goods.timber).toBeGreaterThanOrEqual(3 * n - 0.01)
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'small'), action: 'chop', col: c.col, row: c.row }))).toMatch(/No trees/)
  })
})

describe('wagons, fittings and oxen', () => {
  it('a train sets out with oxen, wheels and a carpenter\'s bench, and builds wagons from wheels and canvas', () => {
    const { v } = setup()
    expect(v.goods.ox).toBe(6)
    expect(v.goods.wheel).toBe(4)
    expect(v.goods.workbench).toBe(1)
    expect(BUILDINGS.living_wagon.cost).toEqual({ wheel: 4, planks: 3, cloth: 2 })
    expect(BUILDINGS.workshop_wagon.cost).toEqual({ wheel: 4, planks: 4 })
  })

  it('a workshop wagon works at the trade it is fitted for, and fittings go in and out', () => {
    const { s, v } = setup()
    const spot = spiralOf(v, 3).find((o) => distance(o, v) > 0 && !wagonBusy(s, o))!
    v.buildings.push({ id: 'ws', type: 'workshop_wagon', col: spot.col, row: spot.row, progress: 1, order: '' })
    v.goods = { ...v.goods, timber: 10, planks: 4, iron: 2, loom: 1 }
    const refit = (fitting?: 'workbench' | 'loom') => ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'small'), action: 'refit', col: spot.col, row: spot.row, ...(fitting ? { fitting } : {}) })
    expect(validate(s, world, refit())).toMatch(/Nothing is fitted/)
    apply(s, world, refit('workbench'))
    const b = v.buildings.find((x) => x.id === 'ws')!
    expect(b.fitting).toBe('workbench')
    expect(v.goods.workbench).toBeUndefined()
    // only the bench's own work: wheels, yes; cloth, no
    expect(validate(s, world, ev('order', 'ann', MON, { building: 'ws', recipe: 'cloth' }))).toMatch(/loom/)
    apply(s, world, ev('order', 'ann', MON, { building: 'ws', recipe: 'wheels' }))
    v.population = 30
    apply(s, world, ev('tick', 'ann', '2026-12-07T23:30:00.000Z', { date: '2026-12-07' }))
    expect(v.goods.wheel).toBeGreaterThan(4)
    // swap the bench for the loom: the bench goes back in the stores
    apply(s, world, refit('loom'))
    expect(b.fitting).toBe('loom')
    expect(v.goods.workbench).toBe(1)
  })

  it('every wagon needs a yoke of oxen to roll', () => {
    const { s, v } = setup()
    seeAll(s)
    const to = eastOf(s, v, 14)
    v.goods.ox = 4
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))).toMatch(/6 oxen/)
    v.goods.ox = 6
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))).toBeNull()
    // a flock is driven along on foot: its pen needs no oxen
    v.buildings.push({ id: 'pen1', type: 'pen', col: v.col + 1, row: v.row, progress: 1, herd: [2, 0, 3, 2, 0] } as Building)
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))).toBeNull()
  })
})

/** Is a hex no good for a wagon (bad ground, or something already standing there)? */
function wagonBusy(s: GameState, o: { col: number; row: number }) {
  return !!campProblem(world, s, landFn(world, s), null, o.col, o.row)
}

describe('weight and beds', () => {
  it("a train's goods are weighed against what its wagons carry; too heavy, it can't roll until it leaves some behind", async () => {
    const { carried, carryCap } = await import('./nomad')
    const { s, v } = setup()
    seeAll(s)
    // (and the chests: 400 lb in the hearth wagon, 800 in the living wagon, for finished goods)
    expect(carryCap(v)).toBe(500 + 200 + 2000 + 400 + 800)
    expect(carried(v)).toBeLessThanOrEqual(carryCap(v))
    // oxen walk: they weigh nothing on the wagons
    const before = carried(v)
    v.goods.ox = 20
    expect(carried(v)).toBe(before)
    v.goods.timber = 2 // two wagon loads: 2,000 lb more
    const to = eastOf(s, v, 14)
    v.goods.ox = 6
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))).toMatch(/Too heavy/)
    apply(s, world, ev('dump', 'ann', MON, { goods: { timber: 2 } }))
    expect(v.goods.timber).toBeUndefined()
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))).toBeNull()
  })

  it('tents sleep four, as many as there is room for round the hearth and living wagons', async () => {
    const { tentsPitched } = await import('./nomad')
    const { v } = setup()
    v.goods.tent = 9
    expect(tentsPitched(v)).toBe(2 + 3) // the hearth wagon's 2, the living wagon's 3
    expect(popCap(v)).toBe(4 + 6 + 5 * 4)
  })
})

describe('work area (a 6-hour walk from the hearth wagon)', () => {
  it('is worked out for each camp, stops at the radius cap, and grows along a road', async () => {
    const { generateWorld } = await import('../world/generate')
    const { distance } = await import('../world/hex')
    const { WORK } = await import('../world/sight')
    const w = generateWorld('nomad-work')
    const s = newGame(w, '2026-12-07')
    const st = w.nomad!.start
    apply(s, w, { t: 'join', id: 'j', at: '2026-12-08T12:00:00.000Z', playerId: 'p1', name: 'Ann', tz: 0, resetHour: 3, site: { col: st.col, row: st.row } } as never)
    const v = Object.values(s.villages)[0]
    if (!v) return // (the start hex can't be camped on in this world: nothing to check)
    expect(v.work?.length).toBeGreaterThan(20)
    for (const i of v.work!) expect(distance(v, w.cells[i])).toBeLessThanOrEqual(WORK.maxRadius)
    const before = v.work!.length
    // a paved road running east from the hearth
    v.paved = []
    for (let c = v.col + 1; c < v.col + 25; c++) v.paved.push(v.row * w.width + c)
    setWork(w, s)
    expect(v.work!.length).toBeGreaterThanOrEqual(before)
  })
})

describe('starting places', () => {
  it('no train starts on an island off the mainland', async () => {
    const { generateWorld } = await import('../world/generate')
    const { mainland } = await import('./reducer')
    const w = generateWorld('quex-nomad-1')
    const s = newGame(w, '2026-12-07')
    const main = mainland(w)
    expect(main.has(w.nomad!.places.find((p) => p.kind === 'town')!.i)).toBe(true)
    // the little island a player started on in the live world
    expect(main.has(15 * w.width + 8)).toBe(false)
    expect(foundingProblem(s, w, { col: 8, row: 15 })).toMatch(/island/)
  })
})

describe('the party log', () => {
  const TUE = '2026-12-08T10:00:00.000Z'
  it('takes pages from any player, with the place they give, or else where the train was', () => {
    const { s } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    apply(s, world, ev('journal', 'ann', TUE, { title: 'Day one', where: '  the ford below the old mine ', text: '  The oxen smell orc.  ' }))
    apply(s, world, ev('journal', 'bob', TUE, { text: 'Ann says that every day.' }))
    expect(s.journal).toHaveLength(2)
    expect(s.journal![0]).toMatchObject({ playerId: 'ann', name: 'Ann', title: 'Day one', text: 'The oxen smell orc.', where: 'the ford below the old mine' })
    expect(s.journal![1].where).toBe('camped on the home island')
    expect(s.log.at(-1)!.text).toContain('wrote in the party log')
  })

  it('refuses empty or overlong pages, and more than ten a day', () => {
    const { s } = setup()
    expect(validate(s, world, ev('journal', 'ann', TUE, { text: '   ' }))).toBe('Write something first')
    expect(validate(s, world, ev('journal', 'ann', TUE, { text: 'x'.repeat(2001) }))).toMatch(/at most 2000/)
    expect(validate(s, world, ev('journal', 'ann', TUE, { text: 'hi', where: 'x'.repeat(61) }))).toMatch(/location/)
    for (let k = 0; k < 10; k++) apply(s, world, ev('journal', 'ann', TUE, { text: `page ${k}` }))
    expect(validate(s, world, ev('journal', 'ann', TUE, { text: 'one more' }))).toMatch(/tomorrow/)
    expect(validate(s, world, ev('journal', 'ann', '2026-12-09T10:00:00.000Z', { text: 'a new day' }))).toBeNull()
  })

  it('lets only the writer tear a page out, and forgets a deleted account\'s pages', () => {
    const { s } = setup()
    apply(s, world, ev('join', 'bob', MON, { name: 'Bob', site: startSite(s), resetHour: 0, tz: 0 }))
    apply(s, world, ev('journal', 'ann', TUE, { text: 'mine' }))
    apply(s, world, ev('journal', 'bob', TUE, { text: 'his' }))
    const page = s.journal![0].id
    expect(validate(s, world, ev('unjournal', 'bob', TUE, { entry: page }))).toMatch(/own pages/)
    apply(s, world, ev('unjournal', 'ann', TUE, { entry: page }))
    expect(s.journal!.map((e) => e.text)).toEqual(['his'])
    apply(s, world, ev('abandon', 'bob', TUE, { forget: true }))
    expect(s.journal).toEqual([])
  })

  it('is a world setting: worlds without it refuse pages', () => {
    const plain = generateWorld('plain-test', { regionsX: 2, regionsY: 2 })
    const s = newGame(plain, '2026-12-06')
    let site: { col: number; row: number } | null = null
    for (let i = 0; i < plain.cells.length && !site; i++) { const c = { col: i % plain.width, row: Math.floor(i / plain.width) }; if (!foundingProblem(s, plain, c)) site = c }
    apply(s, plain, ev('join', 'cat', MON, { name: 'Cat', site: site!, resetHour: 0, tz: 0 }))
    expect(validate(s, plain, ev('journal', 'cat', TUE, { text: 'hello' }))).toBe('This world keeps no party log')
  })
})

describe('herders by the big town', () => {
  const town = world.nomad!.places.find((p) => p.kind === 'town')!
  const k = world.nomad!.places.findIndex((p) => p.kind === 'herders' && p.name === `the ${town.name} drovers`)
  it('camp a few hexes from the town', () => {
    expect(k).toBeGreaterThanOrEqual(0)
    const d = distance(world.nomad!.places[k], town)
    expect(d).toBeGreaterThanOrEqual(5)
    expect(d).toBeLessThanOrEqual(8)
  })
  it('graze somewhere new within reach of their tents each day, the same for everyone', () => {
    const anchor = world.nomad!.places[k]
    const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']
    const at = days.map((d) => herdAt(world, k, d))
    for (const a of at) expect(distance(a, anchor)).toBeLessThanOrEqual(HERD_ROAM)
    expect(new Set(at.map((a) => `${a.col},${a.row}`)).size).toBeGreaterThan(1)
    expect(herdAt(world, k, days[0])).toEqual(at[0])
  })
  it('trade with a camp only on the days they graze within its reach', () => {
    const anchor = world.nomad!.places[k]
    const camp = { col: anchor.col + CAMP_RADIUS + 3, row: anchor.row }
    const hits = Array.from({ length: 30 }, (_, i) => herdersNear(world, camp, `2026-12-${String(i + 1).padStart(2, '0')}`)).filter(Boolean).length
    expect(hits).toBeGreaterThan(0)
    expect(hits).toBeLessThan(30)
  })
})
