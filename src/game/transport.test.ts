import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { line, spiral } from '../world/hex'
import { apply, caravanCarry, cellIndex, homeNetwork, roadReach, clayAt, clayLeft, clayRenews, mountainSpring, newGame, produce, route, validate } from './reducer'
import { hasWater, waterAt } from './water'
import { HEADS } from './data'
import { addDays } from './calendar'
import { lacks, merchants } from './market'
import type { GameEvent, GameState } from './types'

const world = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const DAY = '2026-11-23'
const AT = `${DAY}T10:00:00.000Z`
let n = 0

function setup(): GameState {
  const s = newGame(world, '2026-11-15')
  apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 })
  apply(s, world, { t: 'join', id: 'jb', at: '2026-11-16T08:00:00Z', playerId: 'bob', name: 'Bob', site: sites[1], resetHour: 0, tz: 0 })
  return s
}
function act(s: GameState, action: string, col: number, row: number, extra: object = {}, size: 'small' | 'medium' = 'small') {
  const id = `t${++n}`
  s.players.ann.tokens.push({ id, size, strength: 1, date: DAY, slot: 0 })
  const ev = { t: 'act', id: `a${n}`, at: AT, playerId: 'ann', tokenId: id, action, col, row, ...extra } as GameEvent
  const err = validate(s, world, ev)
  if (!err) apply(s, world, ev)
  return err
}

describe('caravans carry by weight', () => {
  it('porters, then donkeys, then ox carts (on roads), and paving carries more', () => {
    const s = setup()
    const ann = s.villages.v_ann, bob = s.villages.v_bob
    // (no cobbled cities: their cobblestone is paved road, see below)
    ann.city = []; bob.city = []
    expect(caravanCarry(world, s, ann, bob, 5 * HEADS)).toMatchObject({ animals: 'foot', cap: 1000 }) // 25 people, 40 lb each
    ann.buildings.push({ id: 'st', type: 'stable', col: ann.col, row: ann.row, progress: 1 })
    s.wells = { [cellIndex(world, ann.col, ann.row)]: true }
    // a stable with no animals in it adds nothing
    expect(caravanCarry(world, s, ann, bob, 4)).toMatchObject({ animals: 'foot', cap: 160 })
    ann.goods.donkey = 10
    // four people lead three donkeys each: all ten go
    expect(caravanCarry(world, s, ann, bob, 4)).toMatchObject({ animals: 'mules', cap: 2160, donkeys: 10 })
    // one person leads only three
    expect(caravanCarry(world, s, ann, bob, 1)).toMatchObject({ donkeys: 3, cap: 640 })
    ann.buildings.push({ id: 'cs', type: 'cart_shed', col: 0, row: 1, progress: 1 })
    ann.goods.ox = 4
    // off the road a cart carries little: the people lead donkeys instead
    expect(caravanCarry(world, s, ann, bob, 4).cap).toBeLessThan(4000)
    // a road the whole way, then paved: two drive the carts, four lead the donkeys
    const way = line(ann, bob).map((o) => cellIndex(world, o.col, o.row))
    ann.roads = way
    expect(route(world, s, ann, bob).road).toBe(1)
    expect(caravanCarry(world, s, ann, bob, 6)).toMatchObject({ animals: 'carts', carts: 2, donkeys: 10, cap: 4240 })
    ann.paved = way
    expect(caravanCarry(world, s, ann, bob, 6).cap).toBe(6360)
  })

  it('refuses a load that is too heavy', () => {
    const s = setup()
    const ann = s.villages.v_ann
    ann.city = []; s.villages.v_bob.city = []
    ann.goods = { wool: 20, cheese: 450 }
    // 25 people carry 1000 lb, provisions included: a long cross-country trip takes 135 rations of cheese (216 lb), leaving 784 lb for wool (400 lb a bale)
    expect(act(s, 'caravan', 0, 0, { to: 'v_bob', goods: { wool: 2 }, crew: 5 * HEADS, food: { cheese: 135 } }, 'medium')).toMatch(/Too heavy: .* 1000 lb/)
    expect(act(s, 'caravan', 0, 0, { to: 'v_bob', goods: { wool: 1 }, crew: 5 * HEADS, food: { cheese: 135 } }, 'medium')).toBeNull()
  })

  it('a cart shed needs a stable first', () => {
    const s = setup()
    const ann = s.villages.v_ann
    ann.goods = { planks: 10, timber: 10 }
    const c = spiral(ann, 2).map((o) => world.cells[cellIndex(world, o.col, o.row)])
      .find((x) => x.tier > 0 && !x.feature && ['grass', 'meadow', 'savannah'].includes(x.terrain) && (x.col !== ann.col || x.row !== ann.row))
    if (!c) return
    expect(act(s, 'build', c.col, c.row, { building: 'cart_shed' }, 'medium')).toMatch(/Stable first/)
  })
})

/** a dry land hex beside Ann's village (no river: that would be a bridge) */
function landBeside(s: GameState) {
  const ann = s.villages.v_ann
  // dry land near the village but off its cobbles (those are paved already)
  for (const o of spiral(ann, 3)) {
    const i = cellIndex(world, o.col, o.row)
    const c = world.cells[i]
    if (c && c.tier > 0 && c.riverTo === -1 && !homeNetwork(world, s, ann).has(i) && roadReach(world, s, ann, c)) return c
  }
  throw new Error('no dry land beside Ann')
}

describe('paving', () => {
  it('lays stone on your own road', () => {
    const s = setup()
    const ann = s.villages.v_ann
    const h = landBeside(s)
    const i = cellIndex(world, h.col, h.row)
    ann.goods = { stone: 3 }
    ann.roads.push(i)
    expect(act(s, 'pave', h.col, h.row)).toBeNull()
    expect(ann.paved).toEqual([i])
    expect(ann.goods.stone).toBe(1)
    expect(act(s, 'pave', h.col, h.row)).toMatch(/Already paved/)
  })

  it('lays a paved road straight onto open land, and takes it off the road plan', () => {
    const s = setup()
    const ann = s.villages.v_ann
    const h = landBeside(s)
    const i = cellIndex(world, h.col, h.row)
    ann.goods = { stone: 2 }
    ann.roadPlan = [i]
    expect(ann.roads).not.toContain(i)
    expect(act(s, 'pave', h.col, h.row)).toBeNull()
    expect(ann.roads).toContain(i)
    expect(ann.paved).toEqual([i])
    expect(ann.roadPlan).toEqual([])
    expect(ann.goods.stone ?? 0).toBe(0)
  })
})

describe('clay', () => {
  it('lies along rivers and in marshes, a little in the hills, and at some mountain springs', () => {
    const river = world.cells.findIndex((c) => c.tier > 0 && c.riverTo !== -1 && c.resource !== 'clay' && c.terrain !== 'swamp')
    expect(clayAt(world, river)).toBe(9)
    const peaks = world.cells.map((_, i) => i).filter((i) => world.cells[i].terrain === 'rock')
    const springs = peaks.filter((i) => mountainSpring(world, i))
    expect(springs.length).toBeGreaterThan(0)
    expect(springs.length).toBeLessThan(peaks.length)
    expect(clayAt(world, springs[0])).toBe(6)
    const dry = world.cells.findIndex((c) => c.terrain === 'desert' && c.riverTo === -1 && c.resource !== 'clay')
    if (dry >= 0) expect(clayAt(world, dry)).toBe(0)
  })

  it('is dug by hand until the bank is dug out', () => {
    const s = setup()
    const ann = s.villages.v_ann
    const i = world.cells.findIndex((c, k) => clayAt(world, k) > 0 && Math.abs(c.col - ann.col) + Math.abs(c.row - ann.row) <= 2)
    if (i < 0) return
    const c = world.cells[i]
    let dug = 0
    while (act(s, 'dig_clay', c.col, c.row) === null && dug < 10) dug++
    expect(clayLeft(world, s, i)).toBe(0)
    expect(ann.goods.clay).toBe(clayAt(world, i))
  })
})

describe('clay comes back', () => {
  it('fully to riverbanks, marshes and springs every winter, and a load at a time to pits in the plains', () => {
    const s = setup()
    const river = world.cells.findIndex((c) => c.tier > 0 && c.riverTo !== -1 && c.resource !== 'clay' && c.terrain !== 'swamp')
    const plain = world.cells.findIndex((c) => c.tier > 0 && c.riverTo === -1 && c.terrain === 'grass' && c.resource !== 'clay')
    expect(clayRenews(world, river)).toBe(true)
    expect(clayRenews(world, plain)).toBe(false)
    expect(clayAt(world, plain)).toBe(4)
    s.clayDug = { [river]: 9, [plain]: 4 }
    for (const d of ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21'])
      apply(s, world, { t: 'tick', id: `c${++n}`, at: `${d}T23:00:00.000Z`, playerId: 'ann', date: d })
    expect(clayLeft(world, s, river)).toBe(9)
    expect(clayLeft(world, s, plain)).toBe(1) // one load seeped back
  })
})

describe('the pedlar', () => {
  it('always brings timber and clay to a village that is out of them', () => {
    const s = setup()
    const ann = s.villages.v_ann
    ann.goods = { timber: 0, clay: 0, grain: 5 }
    expect(lacks(world, s, ann)).toEqual(['timber', 'clay'])
    const p = merchants(world, s, ann, '2026-11-23').find((m) => m.kind === 'pedlar')!
    expect(p.wares.timber).toBeGreaterThan(0)
    expect(p.wares.clay).toBeGreaterThan(0)
    ann.goods = { timber: 10, clay: 5 }
    expect(lacks(world, s, ann).length).toBeLessThan(2)
  })
})

describe('wild saplings', () => {
  it('come up each winter on bare land around a village, once', () => {
    const s = setup()
    const before = Object.keys(s.woods ?? {}).length
    const tick = (date: string) => apply(s, world, { t: 'tick', id: `k${++n}`, at: `${date}T23:00:00.000Z`, playerId: 'ann', date })
    for (const d of ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21']) tick(d)
    const after = Object.entries(s.woods ?? {})
    expect(after.length).toBeGreaterThan(before)
    expect(after.some(([, w]) => w.young > 0 && w.n === 0)).toBe(true)
    for (const [i] of after) expect(world.cells[Number(i)].terrain).not.toBe('desert')
  })
})

describe('water for the herds', () => {
  it('comes from rivers, marshes, springs, wells and (in old saves) ponds; ponds dry in summer', () => {
    const s = setup()
    const river = world.cells.findIndex((c) => c.tier > 0 && c.riverTo !== -1)
    expect(waterAt(world, s, river)?.kind).toBe('river')
    const plain = world.cells.findIndex((c) => c.tier > 0 && c.riverTo === -1 && c.terrain === 'grass' && c.resource !== 'clay')
    expect(waterAt(world, s, plain)).toBeNull()
    // a dug-out pit no longer becomes a pond (it seeps back clay); ponds from before still hold water
    s.clayDug = { [plain]: 4 }
    for (const d of ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21'])
      apply(s, world, { t: 'tick', id: `w${++n}`, at: `${d}T23:00:00.000Z`, playerId: 'ann', date: d })
    expect(s.ponds?.[plain]).toBeUndefined()
    expect(waterAt(world, s, plain, '2026-11-23')).toBeNull()
    s.ponds = { [plain]: '2026-11-21' }
    expect(waterAt(world, s, plain, '2026-11-23')).toEqual({ kind: 'pond', dry: false })
    expect(waterAt(world, s, plain, '2026-11-24')).toEqual({ kind: 'pond', dry: true }) // a summer day
  })

  it('a dry pen gives half; a well fixes it', () => {
    const s = setup()
    const ann = s.villages.v_ann
    const i = world.cells.findIndex((c, k) => c.tier > 0 && !hasWater(world, s, k) && c.terrain === 'grass')
    const c = world.cells[i]
    ann.buildings.push({ id: 'pen', type: 'pen', col: c.col, row: c.row, progress: 1 })
    const night = () => produce(s, world, ann, s.players.ann, { habitsDone: [] } as never, '2026-11-23', 1, AT).wool ?? 0
    const dry = night()
    s.wells = { [i]: true }
    expect(night()).toBeCloseTo(dry * 2, 1)
  })

  it('every pen, dairy and stable without water gets a free well, once', () => {
    const s = newGame(world, '2026-11-15')
    s.wellsGiven = false
    apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 })
    const i = world.cells.findIndex((c, k) => c.tier > 0 && !hasWater(world, s, k) && c.terrain === 'grass')
    const c = world.cells[i]
    s.villages.v_ann.buildings.push({ id: 'pen', type: 'pen', col: c.col, row: c.row, progress: 1 })
    s.wellsGiven = undefined
    apply(s, world, { t: 'resetHour', id: 'r', at: AT, playerId: 'ann', hour: 0 })
    expect(s.wells?.[i]).toBe(true)
    expect(s.wellsGiven).toBe(true)
  })
})

describe('roads beyond your land', () => {
  it('city cobblestone is paved road for caravans', () => {
    const s = setup()
    const ann = s.villages.v_ann, bob = s.villages.v_bob
    ann.city = []; bob.city = []
    const bare = caravanCarry(world, s, ann, bob, 5 * HEADS).cap
    const way = line(ann, bob).map((o) => cellIndex(world, o.col, o.row))
    ann.city = way.slice(0, Math.ceil(way.length / 2))
    expect(route(world, s, ann, bob).paved).toBeGreaterThan(0)
    expect(caravanCarry(world, s, ann, bob, 5 * HEADS).cap).toBeGreaterThan(bare)
    // and paving it again is refused
    const c = world.cells[ann.city[ann.city.length - 1]]
    ann.goods = { stone: 5 }
    expect(act(s, 'pave', c.col, c.row)).toMatch(/Already paved/)
  })

  it('a dirt road or a paved one can run on from your roads, a hex at a time, outside your land', async () => {
    const { inTerritory, territory } = await import('./reducer')
    const { distance, neighbours } = await import('../world/hex')
    const s = setup()
    const ann = s.villages.v_ann
    const reach = Math.max(...territory(ann).map((t) => t.radius)) + 1
    // a land hex just past where roads could reach before, and its neighbour one further out
    const ring = spiral(ann, reach + 2).filter((o) => distance(o, ann) === reach + 1 && world.cells[cellIndex(world, o.col, o.row)]?.tier > 0)
    const far = ring.find((o) => neighbours(o.col, o.row).some(([c, r]) => distance({ col: c, row: r }, ann) === reach && world.cells[cellIndex(world, c, r)]?.tier > 0))!
    const [nc, nr] = neighbours(far.col, far.row).find(([c, r]) => distance({ col: c, row: r }, ann) === reach && world.cells[cellIndex(world, c, r)]?.tier > 0)!
    s.revealed = [...new Set([...s.revealed, cellIndex(world, far.col, far.row), cellIndex(world, nc, nr)])]
    expect(inTerritory(ann, far.col, far.row)).toBe(false)
    // nothing beside it leads home yet
    expect(act(s, 'road', far.col, far.row, {}, 'small')).toMatch(/leads back to your square/)
    // roads from the square out to the hex next to it, then on out
    for (const o of line(ann, { col: nc, row: nr })) { const j = cellIndex(world, o.col, o.row); if (!(o.col === ann.col && o.row === ann.row) && !ann.roads.includes(j)) ann.roads.push(j) }
    const size = world.cells[cellIndex(world, far.col, far.row)].riverTo !== -1 ? 'medium' : 'small'
    expect(act(s, 'road', far.col, far.row, {}, size)).toBeNull()
    expect(ann.roads).toContain(cellIndex(world, far.col, far.row))
  })
})

describe('roads lead home', () => {
  it("a road, a paved road or a road plan has to join the network that leads to your square, anyone's roads and cities included", async () => {
    const { homeNetwork } = await import('./reducer')
    const s = setup()
    const ann = s.villages.v_ann, bob = s.villages.v_bob
    ann.goods = { stone: 20 }
    // Bob's road runs from his square toward Ann's, and stops a hex short of her cobbles
    const path = line(bob, ann).slice(1, -1).map((o) => cellIndex(world, o.col, o.row)).filter((j) => !ann.city?.includes(j) && !bob.city?.includes(j))
    const gap = path[path.length - 1]
    bob.roads.push(...path.filter((j) => j !== gap))
    s.revealed = [...new Set([...s.revealed, ...path])]
    const far = path[0]
    // not joined to Ann's square yet: she can't pave Bob's road, nor plan past it
    expect(homeNetwork(world, s, ann).has(far)).toBe(false)
    expect(act(s, 'pave', world.cells[far].col, world.cells[far].row)).toMatch(/leads back to your square/)
    // fill the gap from her side: now Bob's road (and his city) lead home for her too
    ann.roads.push(gap)
    expect(homeNetwork(world, s, ann).has(far)).toBe(true)
    expect(act(s, 'pave', world.cells[far].col, world.cells[far].row)).toBeNull()
    expect(ann.paved).toContain(far)
    expect(act(s, 'pave', world.cells[far].col, world.cells[far].row)).toMatch(/Already paved/)
    // a plan has to join the network too: a hex out on its own is refused
    const lonely = world.cells.findIndex((c, j) => c.tier > 0 && s.revealed.includes(j) && !homeNetwork(world, s, ann).has(j) && line(c, ann).length > 6)
    const plan = (h: number) => validate(s, world, { t: 'roadplan', id: `rp${++n}`, at: AT, playerId: 'ann', plan: [{ col: world.cells[h].col, row: world.cells[h].row }] } as GameEvent)
    if (lonely >= 0) expect(plan(lonely)).toMatch(/leads back to your square|Already a road/)
  })
})

describe('trade routes', () => {
  const tick = (s: GameState, date: string) => apply(s, world, { t: 'tick', id: `tk${++n}`, at: `${addDays(date, 1)}T00:30:00Z`, playerId: 'ann', date } as GameEvent)
  const road = (s: GameState) => { const ann = s.villages.v_ann, bob = s.villages.v_bob; ann.roads = line(ann, bob).map((o) => cellIndex(world, o.col, o.row)) }

  it('needs a road, and a weekday but the Sabbath', () => {
    const s = setup()
    const route = (day: number) => ({ t: 'route', id: `r${++n}`, at: AT, playerId: 'ann', route: { to: 'v_bob', goods: { grain: 2 }, day } }) as GameEvent
    expect(validate(s, world, route(1))).toMatch(/road/)
    road(s)
    expect(validate(s, world, route(6))).toMatch(/Sabbath/)
    expect(validate(s, world, route(1))).toBeNull()
  })

  it('sets out by itself on its day, with provisions packed, and as much as there is', () => {
    const s = setup()
    road(s)
    const ann = s.villages.v_ann
    ann.goods = { grain: 50, timber: 1, donkey: 10 }
    ann.buildings.push({ id: 'st', type: 'stable', col: ann.col, row: ann.row, progress: 1 })
    s.wells = { [cellIndex(world, ann.col, ann.row)]: true }
    const mon = '2026-11-23' // a Monday
    apply(s, world, { t: 'route', id: 'r1', at: `${mon}T09:00:00Z`, playerId: 'ann', route: { to: 'v_bob', goods: { timber: 3 }, day: 2 } } as GameEvent)
    expect(ann.routes).toHaveLength(1)
    const before = s.caravans.length
    tick(s, mon) // the night into Tuesday
    const c = s.caravans.at(-1)!
    expect(s.caravans.length).toBe(before + 1)
    expect(c).toMatchObject({ from: 'v_ann', to: 'v_bob', goods: { timber: 1 }, crew: 2 }) // two people leading six donkeys carry it
    expect(ann.goods.timber ?? 0).toBe(0)
    expect(ann.goods.grain).toBeLessThan(50) // provisions
    // nothing left to send next week: it says so in the log
    tick(s, addDays(mon, 7))
    expect(s.log.at(-1)!.text).toMatch(/didn't go: none of the goods/)
  })
})
