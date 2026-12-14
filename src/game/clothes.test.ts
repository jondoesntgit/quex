import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import type { World } from '../world/types'
import { addDays } from './calendar'
import { apply, newGame, validate } from './reducer'
import { AID_MORALE, WEAR, aidFrom, callForAid } from './clothes'
import { people } from './workers'
import type { GameEvent, GameState } from './types'

const world: World = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const SUN = '2026-12-20' // a Sunday, after CLOTHES_FROM
const MON = addDays(SUN, 1)

let n = 0
function ev<T extends GameEvent['t']>(t: T, who: string, at: string, rest: Omit<Extract<GameEvent, { t: T }>, 't' | 'id' | 'at' | 'playerId'>): GameEvent {
  return { t, id: `c${++n}`, at, playerId: who, ...rest } as unknown as GameEvent
}
const night = (s: GameState, who: string, date: string) => apply(s, world, ev('tick', who, `${addDays(date, 1)}T00:30:00Z`, { date }))
function setup(): GameState {
  const s = newGame(world, SUN)
  apply(s, world, ev('join', 'ann', `${SUN}T08:00:00Z`, { name: 'Ann', site: sites[0], resetHour: 0, tz: 0 }))
  apply(s, world, ev('join', 'bob', `${SUN}T08:00:00Z`, { name: 'Bob', site: sites[sites.length - 1], resetHour: 0, tz: 0 }))
  apply(s, world, ev('seen', 'ann', `${SUN}T08:01:00Z`, { ids: [] }))
  return s
}
const vil = (s: GameState, who: string) => s.villages[s.players[who].villageId]

describe('clothes and shoes', () => {
  it('every village gets a spare set for everyone, once', () => {
    const s = setup()
    const v = vil(s, 'ann')
    expect(v.goods.clothes).toBe(Math.ceil(v.population))
    expect(v.goods.shoes).toBe(Math.ceil(v.population))
    apply(s, world, ev('seen', 'ann', `${SUN}T09:00:00Z`, { ids: [] }))
    expect(v.goods.clothes).toBe(Math.ceil(v.population))
  })

  it('wear out a little every night, and a village with none goes ragged', () => {
    const a = setup(), b = setup()
    const before = vil(a, 'ann').goods.clothes!
    delete vil(b, 'ann').goods.clothes
    delete vil(b, 'ann').goods.shoes
    night(a, 'ann', SUN)
    night(b, 'ann', SUN)
    expect(vil(a, 'ann').goods.clothes).toBeCloseTo(before - people(vil(a, 'ann')) * WEAR, 1)
    expect(vil(b, 'ann').morale).toBeLessThan(vil(a, 'ann').morale)
    expect(b.log.at(-1)?.text).toMatch(/ragged and barefoot/)
  })
})

describe('calling for aid', () => {
  const sickMorning = `${MON}T08:00:00Z`
  function sick(): GameState {
    const s = setup()
    night(s, 'ann', SUN); night(s, 'bob', SUN)
    apply(s, world, ev('dayoff', 'ann', sickMorning, { date: MON, off: [0, 1, 2, 3, 4, 5], sick: true }))
    return s
  }

  it('nobody calls unless sick and short', () => {
    const s = sick()
    expect(s.players.ann.days[MON].sick).toBe(true)
    expect(callForAid(s, s.players.ann, sickMorning)).toBeNull() // the stores will see it through
    expect(callForAid(s, s.players.bob, sickMorning)).toBeNull() // not sick
  })

  it('neighbours can send what it lacks, and are cheered once a day', () => {
    const s = sick()
    const a = vil(s, 'ann'), b = vil(s, 'bob')
    a.goods = {}
    const needs = callForAid(s, s.players.ann, sickMorning)!
    expect(needs.food).toBeGreaterThan(0)
    expect(needs.clothes).toBeGreaterThan(0)
    const goods = aidFrom(b, needs)
    expect(validate(s, world, ev('aid', 'bob', sickMorning, { to: a.id, goods: { stone: 1 } }))).toMatch(/not stone/)
    expect(validate(s, world, ev('aid', 'bob', sickMorning, { to: a.id, goods: { grain: 999 } }))).toMatch(/don't have|more food/i)
    const m0 = b.morale
    apply(s, world, ev('aid', 'bob', sickMorning, { to: a.id, goods }))
    expect(b.morale).toBe(Math.min(150, m0 + AID_MORALE))
    expect(callForAid(s, s.players.ann, sickMorning)).toBeNull()
    expect(validate(s, world, ev('aid', 'bob', sickMorning, { to: a.id, goods: { grain: 0.5 } }))).toMatch(/calling for aid/)
  })

  it('a sick night with nothing to eat loses no family, and half the morale', () => {
    const s = sick(), t = setup()
    night(t, 'ann', SUN)
    vil(s, 'ann').goods = {}
    vil(t, 'ann').goods = {}
    const p0 = vil(s, 'ann').population
    night(s, 'ann', MON)
    night(t, 'ann', MON)
    expect(vil(s, 'ann').population).toBe(p0)
    expect(vil(s, 'ann').morale).toBeGreaterThan(vil(t, 'ann').morale)
  })
})

describe('flax on a wheat field', () => {
  it('is picked before the sowing, and reaped in autumn instead of grain', () => {
    const s = setup()
    const v = vil(s, 'ann')
    const field = v.buildings.find((b) => b.type === 'field')!
    const order = (at: string) => ev('order', 'ann', at, { building: field.id, recipe: 'flax' })
    // the starter field counts as sown already
    expect(validate(s, world, order(`${SUN}T09:00:00Z`))).toMatch(/crop is in/)
    field.sown = 0
    expect(validate(s, world, order(`${SUN}T09:00:00Z`))).toBeNull()
    apply(s, world, order(`${SUN}T09:00:00Z`))
    expect(field.order).toBe('flax')
    for (let k = 0; k < 5; k++) night(s, 'ann', addDays(SUN, k)) // spring sowing, summer, the autumn harvest
    expect(v.goods.flax ?? 0).toBeGreaterThan(0)
  })
})

describe('boats and ships', () => {
  it("don't go by caravan", () => {
    const s = setup()
    const v = vil(s, 'ann')
    v.goods.boat = 1
    s.players.ann.tokens.push({ id: 't1', size: 'medium', strength: 1, date: SUN, slot: 1 })
    const err = validate(s, world, ev('act', 'ann', `${SUN}T10:00:00Z`, { tokenId: 't1', action: 'caravan', col: v.col, row: v.row, to: vil(s, 'bob').id, goods: { boat: 1 }, crew: 2, food: { grain: 5 } }))
    expect(err).toMatch(/Boats and ships/)
  })
})
