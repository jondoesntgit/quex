import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import type { World } from '../world/types'
import { addDays } from './calendar'
import { apply, dayScore, lightDayDone, moraleParts, newGame, offPoints, streakAfter, validate } from './reducer'
import { merge } from '../server/ledger'
import type { GameEvent, GameState } from './types'

const world: World = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const SUN = '2026-11-29' // a Sunday
const MON = addDays(SUN, 1), TUE = addDays(SUN, 2)

let n = 0
function ev<T extends GameEvent['t']>(t: T, at: string, rest: Omit<Extract<GameEvent, { t: T }>, 't' | 'id' | 'at' | 'playerId'>): GameEvent {
  return { t, id: `d${++n}`, at, playerId: 'ann', ...rest } as unknown as GameEvent
}
function setup(): GameState {
  const s = newGame(world, SUN)
  apply(s, world, ev('join', `${SUN}T08:00:00Z`, { name: 'Ann', site: sites[0], resetHour: 0, tz: 0 }))
  return s
}
const tasksPart = (s: GameState, date: string) => {
  const p = s.players.ann
  return moraleParts(s.villages[p.villageId], p, p.days[date], dayScore(p.days[date]), 0)[1].value
}

describe('days off', () => {
  it('a slot planned off counts half for morale and nothing for the work', () => {
    const s = setup()
    apply(s, world, ev('dayoff', `${SUN}T20:00:00Z`, { date: MON, off: [3, 4, 5] }))
    const d = s.players.ann.days[MON]
    expect(offPoints(d)).toBe(15)
    expect(dayScore(d)).toBe(0)
    // the three smalls off, the rest not done: (15 - 50) / 5
    expect(tasksPart(s, MON)).toBe(-7)
    for (const k of [0, 1, 2]) apply(s, world, ev('progress', `${MON}T10:00:00Z`, { date: MON, slot: k, status: 'full' }))
    expect(dayScore(d)).toBe(70)
    expect(tasksPart(s, MON)).toBe((85 - 50) / 5)
  })

  it('a whole holiday is neutral for morale and holds the streak', () => {
    const s = setup()
    apply(s, world, ev('dayoff', `${SUN}T20:00:00Z`, { date: MON, off: [0, 1, 2, 3, 4, 5] }))
    const p = s.players.ann
    expect(tasksPart(s, MON)).toBe(0)
    p.taskStreak = 3
    expect(lightDayDone(p.days[MON])).toBe(true)
    expect(streakAfter(p, p.days[MON], MON, `${TUE}T00:30:00Z`)).toBe(3)
  })

  it('a light day with a task left breaks the streak', () => {
    const s = setup()
    apply(s, world, ev('dayoff', `${SUN}T20:00:00Z`, { date: MON, off: [5] }))
    const p = s.players.ann
    p.taskStreak = 3
    for (const k of [0, 1, 2, 3]) apply(s, world, ev('progress', `${MON}T10:00:00Z`, { date: MON, slot: k, status: 'full' }))
    expect(streakAfter(p, p.days[MON], MON, `${TUE}T00:30:00Z`)).toBe(0)
    apply(s, world, ev('progress', `${MON}T11:00:00Z`, { date: MON, slot: 4, status: 'full' }))
    expect(streakAfter(p, p.days[MON], MON, `${TUE}T00:30:00Z`)).toBe(3)
  })

  it('must be planned before the day starts, unless sick in the morning', () => {
    const s = setup()
    expect(validate(s, world, ev('dayoff', `${MON}T08:00:00Z`, { date: MON, off: [5] }))).toMatch(/before it starts/)
    expect(validate(s, world, ev('dayoff', `${MON}T13:00:00Z`, { date: MON, off: [5], sick: true }))).toMatch(/morning/)
    expect(validate(s, world, ev('dayoff', `${MON}T08:00:00Z`, { date: SUN, off: [5] }))).toMatch(/over/)
    apply(s, world, ev('progress', `${MON}T07:00:00Z`, { date: MON, slot: 0, status: 'full' }))
    apply(s, world, ev('dayoff', `${MON}T08:00:00Z`, { date: MON, off: [0, 1, 2, 3, 4, 5], sick: true }))
    const d = s.players.ann.days[MON]
    expect(d.sick).toBe(true)
    // a task already done stays done (and on)
    expect(d.slots.map((x) => !!x.off)).toEqual([false, true, true, true, true, true])
  })

  it('doing a task planned off puts it back on', () => {
    const s = setup()
    apply(s, world, ev('dayoff', `${SUN}T20:00:00Z`, { date: MON, off: [5] }))
    apply(s, world, ev('progress', `${MON}T10:00:00Z`, { date: MON, slot: 5, status: 'half' }))
    expect(s.players.ann.days[MON].slots[5].off).toBeUndefined()
  })

  it('carries across worlds', () => {
    const a = setup(), b = setup()
    apply(a, world, ev('dayoff', `${SUN}T20:00:00Z`, { date: MON, off: [2] }))
    apply(b, world, ev('progress', `${SUN}T20:00:00Z`, { date: SUN, slot: 0, status: 'full' }))
    const l = merge([b.players.ann, a.players.ann])
    expect(l.days[MON].slots[2].off).toBe(true)
  })
})
