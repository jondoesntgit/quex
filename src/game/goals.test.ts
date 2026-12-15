import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import type { World } from '../world/types'
import { addDays } from './calendar'
import { apply, newGame, validate } from './reducer'
import { goalShare, goalWeek, habitDay, trinketFor, TRINKETS } from './goals'
import type { GameEvent, GameState } from './types'
import { TREASURES } from './data'

const world: World = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const SUN = '2026-11-15' // a Sunday
const FRI = addDays(SUN, 5)

let n = 0
function ev<T extends GameEvent['t']>(t: T, playerId: string, at: string, rest: Omit<Extract<GameEvent, { t: T }>, 't' | 'id' | 'at' | 'playerId'>): GameEvent {
  return { t, id: `g${++n}`, at, playerId, ...rest } as unknown as GameEvent
}
function setup(): GameState {
  const s = newGame(world, SUN)
  apply(s, world, ev('join', 'ann', `${SUN}T08:00:00Z`, { name: 'Ann', site: sites[0], resetHour: 0, tz: 0 }))
  const far = sites.find((x) => Math.abs(x.col - sites[0].col) + Math.abs(x.row - sites[0].row) > 12) ?? sites[1]
  apply(s, world, ev('join', 'bob', `${SUN}T08:00:00Z`, { name: 'Bob', site: far, resetHour: 0, tz: 0 }))
  return s
}
const night = (s: GameState, who: string, date: string) => apply(s, world, ev('tick', who, `${addDays(date, 1)}T00:05:00Z`, { date }))

describe('habits on chosen weekdays', () => {
  it('a day counts only by the habits due that day', () => {
    const legs = { id: 'legs', name: 'Legs', effect: 'movement' as const, days: [0, 2, 4] }
    const read = { id: 'read', name: 'Read', effect: 'library' as const }
    expect(habitDay([legs], [], addDays(SUN, 1))).toBe('none') // Monday: nothing due
    expect(habitDay([legs], ['legs'], SUN)).toBe('perfect')
    expect(habitDay([legs, read], ['read'], addDays(SUN, 1))).toBe('perfect')
    expect(habitDay([legs, read], ['read'], SUN)).toBe('missed')
  })
  it('custom habits: any name, a known effect, valid days; two may share an effect', () => {
    const s = setup()
    s.players.ann.habitSlots = 3
    const at = `${SUN}T07:00:00Z`
    expect(validate(s, world, ev('habitAdd', 'ann', at, { habit: { id: 'c1', name: 'Legs', effect: 'nonsense' as never, days: [0] } }))).toMatch(/does/)
    expect(validate(s, world, ev('habitAdd', 'ann', at, { habit: { id: 'c1', name: 'Legs', effect: 'movement', days: [9] } }))).toMatch(/days/)
    expect(validate(s, world, ev('habitAdd', 'ann', at, { habit: { id: 'c1', name: '  ', effect: 'movement' } }))).toMatch(/name/)
    apply(s, world, ev('habitAdd', 'ann', at, { habit: { id: 'c1', name: 'Legs', effect: 'movement', days: [0, 2, 4] } }))
    apply(s, world, ev('habitAdd', 'ann', at, { habit: { id: 'c2', name: 'Arms', effect: 'movement', days: [1, 3, 5] } }))
    expect(s.players.ann.habits.map((h) => h.name)).toEqual(['Legs', 'Arms'])
    apply(s, world, ev('habitEdit', 'ann', at, { habitId: 'c1', name: 'Leg day', days: null }))
    expect(s.players.ann.habits[0]).toMatchObject({ name: 'Leg day' })
    expect(s.players.ann.habits[0].days).toBeUndefined()
  })
  it('days with nothing due neither build nor break the slot streak', () => {
    const s = setup()
    const p = s.players.ann
    apply(s, world, ev('habitAdd', 'ann', `${SUN}T07:00:00Z`, { habit: { id: 'c1', name: 'Legs', effect: 'movement', days: [0] } }))
    for (let d = 0; d < 7; d++) {
      const date = addDays(SUN, d)
      if (d === 0) apply(s, world, ev('habit', 'ann', `${date}T12:00:00Z`, { date, habitId: 'c1', done: true }))
      night(s, 'ann', date)
    }
    // one Sunday kept, six days with nothing due: one day toward the slot, no more
    expect(p.perfectStreak).toBe(1)
    expect(p.habitSlots).toBe(1)
  })
})

describe('the weekly goal', () => {
  it('shares: all when met, half from halfway, none below', () => {
    expect(goalShare(3, 3)).toBe(1)
    expect(goalShare(2, 3)).toBe(0.5)
    expect(goalShare(2, 4)).toBe(0.5)
    expect(goalShare(1, 4)).toBe(0)
  })
  it('pays fresh berries on Friday night, scaled by how far it got', () => {
    const run = (days: number) => {
      const s = setup()
      apply(s, world, ev('goal', 'ann', `${SUN}T07:00:00Z`, { kind: 'berries', target: 4 }))
      for (let d = 0; d < days; d++) apply(s, world, ev('goalTick', 'ann', `${addDays(SUN, d)}T12:00:00Z`, { date: addDays(SUN, d), done: true }))
      const v = s.villages[s.players.ann.villageId]
      for (let d = 0; d < 5; d++) night(s, 'ann', addDays(SUN, d))
      v.goods.berries = 0
      night(s, 'ann', FRI)
      return v.lastNight!.sources.find((x) => x.label === 'Weekly goal')?.delta.berries ?? 0
    }
    const full = run(4), half = run(2), none = run(1)
    expect(full).toBeGreaterThan(0)
    expect(half).toBeCloseTo(full / 2, 1)
    expect(none).toBe(0)
  })
  it('is the village\'s own: not on the person\'s task list', () => {
    const s = setup()
    apply(s, world, ev('goal', 'ann', `${SUN}T07:00:00Z`, { kind: 'fish', target: 2 }))
    apply(s, world, ev('goalTick', 'ann', `${SUN}T12:00:00Z`, { date: SUN, done: true }))
    expect(s.players.ann.goal).toMatchObject({ kind: 'fish', done: [SUN] })
    expect(JSON.stringify(s.players.ann.days[SUN] ?? {})).not.toContain('goal')
    expect(goalWeek(s.players.ann, addDays(SUN, 3))).toEqual({ done: 1, target: 2 })
  })
  it('writing leaves a trinket, a treasure', () => {
    const s = setup()
    apply(s, world, ev('goal', 'ann', `${SUN}T07:00:00Z`, { kind: 'writing', target: 1 }))
    apply(s, world, ev('goalTick', 'ann', `${SUN}T12:00:00Z`, { date: SUN, done: true }))
    for (let d = 0; d <= 5; d++) night(s, 'ann', addDays(SUN, d))
    const v = s.villages[s.players.ann.villageId]
    const got = TRINKETS.flat().filter((g) => (v.goods[g] ?? 0) > 0)
    expect(got).toHaveLength(1)
    expect(TREASURES).toContain(got[0])
    expect(s.players.ann.goalWeeks).toBe(1)
  })
  it('trinkets get rarer with weeks in a row; a half week brings a common one', () => {
    expect(TRINKETS[0]).toContain(trinketFor(20, true, 0, 0.5))
    expect(TRINKETS[2]).toContain(trinketFor(20, false, 0.01, 0))
  })
  it('calling family: a peddler carries a greeting and goods free, within its weight', () => {
    const s = setup()
    const ann = s.players.ann, v = s.villages[ann.villageId]
    apply(s, world, ev('goal', 'ann', `${SUN}T07:00:00Z`, { kind: 'family', target: 1 }))
    apply(s, world, ev('goalTick', 'ann', `${SUN}T12:00:00Z`, { date: SUN, done: true }))
    for (let d = 0; d <= 5; d++) night(s, 'ann', FRI === addDays(SUN, d) ? FRI : addDays(SUN, d))
    expect(ann.peddler?.lb).toBeGreaterThan(0)
    const at = `${addDays(SUN, 6)}T10:00:00Z`
    v.goods.grain = 50
    expect(validate(s, world, ev('peddler', 'ann', at, { to: 'v_bob', goods: { grain: 50 }, greeting: 0 }))).toMatch(/lb/)
    expect(validate(s, world, ev('peddler', 'ann', at, { to: 'v_bob', goods: {}, greeting: 99 }))).toMatch(/greeting/)
    const tokens = ann.tokens.length
    apply(s, world, ev('peddler', 'ann', at, { to: 'v_bob', goods: { grain: 1 }, greeting: 2 }))
    expect(ann.tokens.length).toBe(tokens)
    expect(ann.peddler).toBeUndefined()
    const c = s.caravans.find((x) => x.peddler)!
    expect(c.crew).toBeUndefined()
    // it arrives with the greeting
    apply(s, world, ev('habit', 'bob', c.arriveAt, { date: SUN, habitId: 'nope', done: true }))
    expect(s.log.some((l) => l.text.includes('Hope the harvest is kind to you'))).toBe(true)
    expect(s.villages.v_bob.goods.grain).toBeGreaterThanOrEqual(1)
  })
})
