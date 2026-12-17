import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { levelWorld } from './city'
import { HEADS } from './data'
import { reserveAt } from './deposits'
import { apply, cellIndex, COAL_SHARE, newGame, produce, upgradeState, validate } from './reducer'
import type { GameEvent, GameState } from './types'

const world = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const DAY = '2026-11-26' // a Thursday: autumn
const AT = `${DAY}T10:00:00.000Z`
let n = 0

function setup(): GameState {
  const s = newGame(world, '2026-11-15')
  apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 })
  return s
}
const run = (s: GameState, ev: GameEvent) => { const err = validate(s, world, ev); if (!err) apply(s, world, ev); return err }
const night = (s: GameState) => produce(s, world, s.villages.v_ann, s.players.ann, { habitsDone: [] } as never, DAY, 1, AT)

describe('coal seams', () => {
  it('a tenth or so of the stone deposits nobody uses turn to coal, once; the world shows them', () => {
    const fresh = generateWorld('test-seed')
    const stone = fresh.cells.flatMap((c, i) => (c.resource === 'stone' && c.tier > 0 ? [i] : []))
    const s = setup()
    // a quarry already standing on a stone deposit keeps its stone
    const q = stone[0]
    s.villages.v_ann.buildings.push({ id: 'q', type: 'quarry', col: fresh.cells[q].col, row: fresh.cells[q].row, progress: 1 })
    s.coal = undefined
    levelWorld(world, s.levelled, [])
    upgradeState(s, world, AT)
    expect(s.coal!.length).toBeGreaterThan(stone.length * COAL_SHARE * 0.5)
    expect(s.coal!.length).toBeLessThan(stone.length * COAL_SHARE * 1.6)
    expect(s.coal).not.toContain(q)
    for (const i of s.coal!) expect(world.cells[i].resource).toBe('coal')
    expect(reserveAt(world, s.coal![0])!.ore).toBe('coal')
    const before = [...s.coal!]
    upgradeState(s, world, AT)
    expect(s.coal).toEqual(before) // once
    // a state without seams puts the stone back
    levelWorld(world, s.levelled, [])
    expect(world.cells[before[0]].resource).toBe('stone')
    levelWorld(world, s.levelled, s.coal)
  })
})

describe('coke, pig iron and steel', () => {
  it('coke oven bakes coal into coke and pitch; the blast furnace runs pig iron; the steelworks makes steel', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 20 * HEADS
    v.buildings.push(
      { id: 'c', type: 'coke_oven', col: 0, row: 0, progress: 1 },
      { id: 'b', type: 'blast_furnace', col: 0, row: 1, progress: 1 },
      { id: 'w', type: 'steelworks', col: 0, row: 2, progress: 1 },
    )
    v.goods = { coal: 10, iron_ore: 4, stone: 2 }
    const first = night(s)
    expect(first.coke ?? 0).toBeGreaterThan(0)
    expect(first.pitch ?? 0).toBeGreaterThan(0)
    v.goods.coke = 4
    v.goods.iron_ore = 4
    const second = night(s)
    expect(second.pig_iron ?? 0).toBeGreaterThan(0)
    v.goods.pig_iron = 4
    v.goods.coke = 4
    expect(night(s).steel ?? 0).toBeGreaterThan(0)
  })

  it('a charcoal kiln bakes coke only once improved to level 2 (6 bricks, 2 stone); coke ovens become such kilns', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 'k', type: 'charcoal_kiln', col: 0, row: 0, progress: 1 })
    expect(run(s, { t: 'order', id: `o${++n}`, at: AT, playerId: 'ann', building: 'k', recipe: 'coke' })).toMatch(/level 2 first/)
    v.goods = { timber: 4, coal: 4 }
    const first = night(s)
    expect(first.charcoal ?? 0).toBeGreaterThan(0)
    expect(first.coke ?? 0).toBe(0)
    const k = v.buildings.find((b) => b.id === 'k')!
    // improving it takes 2 big actions at once and the bricks and stone
    const LATER = '2026-12-18T15:00:00.000Z'
    s.players.ann.tokens = [0, 1].map((j) => ({ id: `big${j}`, size: 'big' as const, strength: 1, date: '2026-12-18', slot: j }))
    const improve = { t: 'act', id: `i${++n}`, at: LATER, playerId: 'ann', tokenId: 'big0', action: 'improve', col: k.col, row: k.row } as GameEvent
    v.goods = { bricks: 5, stone: 2 }
    expect(validate(s, world, improve)).toMatch(/takes 6 bricks, 2 stone too/)
    v.goods = { bricks: 6, stone: 2 }
    expect(run(s, improve)).toBeNull()
    expect(k.level).toBe(2)
    expect(v.goods.bricks ?? 0).toBe(0)
    expect(run(s, { t: 'order', id: `o${++n}`, at: AT, playerId: 'ann', building: 'k', recipe: 'coke' })).toBeNull()
    v.goods = { coal: 4 }
    expect(night(s).coke ?? 0).toBeGreaterThan(0)
    // the one-time merge
    delete s.cokeMerged
    v.buildings.push({ id: 'c', type: 'coke_oven', col: 0, row: 1, progress: 1 })
    upgradeState(s, world, AT)
    expect(v.buildings.find((b) => b.id === 'c')).toMatchObject({ type: 'charcoal_kiln', level: 2, order: 'coke' })
  })

  it('a steelworks can burn charcoal instead of coke', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 'w', type: 'steelworks', col: 0, row: 2, progress: 1 })
    expect(run(s, { t: 'order', id: `o${++n}`, at: AT, playerId: 'ann', building: 'w', recipe: 'charcoal' })).toBeNull()
    v.goods = { pig_iron: 4, charcoal: 4 }
    expect(night(s).steel ?? 0).toBeGreaterThan(0)
  })
})

describe('coal as fuel', () => {
  it('smelts copper when the charcoal runs out, never iron', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 's', type: 'smelter', col: 0, row: 0, progress: 1 }, { id: 'b', type: 'bloomery', col: 0, row: 1, progress: 1 })
    v.goods = { copper_ore: 2, iron_ore: 2, coal: 10 }
    const made = night(s)
    expect(made.copper ?? 0).toBeGreaterThan(0)
    expect(made.iron).toBeUndefined()
    expect(v.goods.iron_ore).toBe(2)
  })

  it('keeps a village warm on the winter night at half the loads of wood', () => {
    const s = setup()
    const v = s.villages.v_ann
    const sat = '2026-11-28'
    v.goods = { coal: 100 }
    const pop = v.population
    apply(s, world, { t: 'tick', id: `t${++n}`, at: `${sat}T23:00:00.000Z`, playerId: 'ann', date: sat })
    const used = 100 - (v.goods.coal ?? 0)
    expect(used).toBeGreaterThan(0)
    expect(used).toBeLessThanOrEqual(pop / 100 / 2 + 0.02)
    expect(cellIndex(world, 0, 0)).toBe(0)
  })
})

describe('siege engines are built on site', () => {
  it('towers first, then rams, from iron and hides in the stores; timber cut on the spot where there is wood', async () => {
    const { siegeEngines, ENGINE } = await import('./reducer')
    const { strongholdsOf, wallsAfter, WALLS } = await import('./strongholds')
    const s = setup()
    const v = s.villages.v_ann
    const forts = strongholdsOf(world)
    expect(forts.length).toBeGreaterThan(0)
    const f = forts[0]
    v.goods = {}
    expect(siegeEngines(world, s, v, f.i)).toMatchObject({ ram: 0, siege_tower: 0 })
    v.goods = { timber: 40, iron: 10, leather: 20 }
    const b = siegeEngines(world, s, v, f.i)
    expect(b.siege_tower).toBe(2)
    expect(b.ram).toBe(3)
    expect(b.cost.iron).toBe(2 * ENGINE.siege_tower.iron! + 3 * ENGINE.ram.iron!)
    if (!b.wood) expect(b.cost.timber).toBe(2 * ENGINE.siege_tower.timber! + 3 * ENGINE.ram.timber!)
    else expect(b.cost.timber).toBeUndefined()
    expect(wallsAfter(b, 0)).toBeLessThan(WALLS)
    // rams already in the stores count toward the most that help
    v.goods.ram = 3
    expect(siegeEngines(world, s, v, f.i).ram).toBe(0)
  })
})
