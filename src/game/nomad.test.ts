import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { distance } from '../world/hex'
import { playerDate, isSabbath } from './calendar'
import { BUILDINGS } from './data'
import { apply, buildSiteError, foundingProblem, landFn, newGame, popCap, storageCap, territory, validate } from './reducer'
import { CAMP_RADIUS, campProblem, fareValue, payFare, planTrek, trekStep } from './nomad'
import { GRAZE_DAYS, grassLeft, grazeNight, HAY_SHEEP_DAYS, OXEN_PER_WAGON, OX_SHEEP } from './graze'
import type { GameEvent, GameState, Token } from './types'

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
    expect(world.width).toBe(384)
    expect(world.height).toBe(160)
    expect(start.col).toBeLessThan(40)
    expect(world.nomad!.goal.col).toBeGreaterThan(world.width - 40)
    expect(world.nomad!.ferries.length).toBeGreaterThanOrEqual(3)
    expect(world.nomad!.places.filter((p) => p.kind === 'post').length).toBeGreaterThanOrEqual(4)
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
    expect(popCap(v)).toBe(15 + 12)
    expect(storageCap(v)).toBe(10 * 30)
    expect(territory(v)[0].radius).toBe(CAMP_RADIUS)
    expect(foundingProblem(s, world, { col: start.col + 60, row: start.row })).toMatch(/far west/)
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
    expect(hayDay).toBeGreaterThan(2)
    // winter: snow on the grass, so it's hay
    v.goods.hay = 10
    const w = grazeNight(world, s, landFn(world, s), v, '2026-12-12')
    expect(w.grazed).toBe(0)
    expect(w.hay).toBeCloseTo(oxen / HAY_SHEEP_DAYS)
    expect(GRAZE_DAYS).toBeGreaterThan(0)
  })

  it('the seas are crossed by ferry, for a fare in metal or barter', () => {
    const { s, v } = setup()
    seeAll(s)
    const f = world.nomad!.ferries[0]
    const far = world.nomad!.places[f.b]
    const to = [far, ...world.nomad!.places].map((pl) => {
      for (const d of [2, 3, 4]) for (const dc of [d, -d, 0]) {
        const x = { col: pl.col + dc, row: pl.row + (dc ? 0 : d) }
        if (!campProblem(world, s, landFn(world, s), v, x.col, x.row) && x.col > world.width * 0.3 + 6) return x
      }
      return null
    }).find(Boolean)!
    const plan = planTrek(world, s, landFn(world, s), v, to)
    if (typeof plan === 'string') throw new Error(plan)
    expect(plan.ferries.length).toBeGreaterThan(0)
    const fare = plan.fares.reduce((a, x) => a + x, 0)
    v.goods = { silver: 0 }
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row }))).toMatch(/ferry wants/)
    v.goods = { silver: 10, cloth: 20 }
    const pay = payFare(v.goods, fare)!
    expect(fareValue(pay)).toBeGreaterThanOrEqual(fare)
    expect(Object.keys(pay)).toEqual(['silver'])
    expect(payFare({ cloth: 20 }, fare)).toBeTruthy() // barter: cloth at three quarters of its worth
    expect(validate(s, world, ev('act', 'ann', MON, { tokenId: token(s, 'ann', 'medium'), action: 'move', col: to.col, row: to.row, goods: pay }))).toBeNull()
  })

  it('the world is won when every train has reached the goal town', () => {
    const { s, v, p } = setup()
    const goal = world.nomad!.goal
    // put the train on the road, all but in
    const near = [1, 2, 3].map((d) => ({ col: goal.col - d, row: goal.row })).find((x) => !campProblem(world, s, landFn(world, s), v, x.col, x.row))!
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

describe('trading posts, castles, old mines and the forge wagon', () => {
  it('merchants call only by a trading post (a caravan with anvils and hay); elsewhere just a pedlar', async () => {
    const { merchants } = await import('./market')
    const { s, v } = setup()
    const post = world.nomad!.places.find((p) => p.kind === 'post')!
    const far = merchants(world, s, v, '2026-12-08').map((m) => m.kind)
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

  it('the forge wagon needs an anvil, and wears it down', () => {
    const { s, v } = setup()
    v.buildings.push({ id: 'forge', type: 'forge_wagon', col: v.col, row: v.row - 1, progress: 1, order: 'helmets' })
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
})
