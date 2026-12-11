import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import type { World } from '../world/types'
import { addDays } from './calendar'
import { apply, catchUpDays, dayScore, newGame, validate } from './reducer'
import { ledgerEvent, ledgerOf } from '../server/ledger'
import type { GameEvent, GameState } from './types'
import { PLAN_SIZES } from './data'

const world: World = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const SUN = '2026-12-13' // a Sunday after CATCH_UP_FROM
const MON = addDays(SUN, 1), TUE = addDays(SUN, 2), WED = addDays(SUN, 3), THU = addDays(SUN, 4), FRI = addDays(SUN, 5), SAT = addDays(SUN, 6)

let n = 0
function ev<T extends GameEvent['t']>(t: T, playerId: string, at: string, rest: Omit<Extract<GameEvent, { t: T }>, 't' | 'id' | 'at' | 'playerId'>): GameEvent {
  return { t, id: `c${++n}`, at, playerId, ...rest } as unknown as GameEvent
}
const morning = (d: string) => `${d}T09:00:00Z`
const night = (d: string) => `${addDays(d, 1)}T00:05:00Z`

function setup(): GameState {
  const s = newGame(world, SUN)
  apply(s, world, ev('join', 'ann', `${SUN}T08:00:00Z`, { name: 'Ann', site: sites[0], resetHour: 0, tz: 0 }))
  apply(s, world, ev('habitAdd', 'ann', `${SUN}T08:01:00Z`, { habit: { id: 'devotions', name: 'Devotions', effect: 'morale' } }))
  return s
}
const perfect = (s: GameState, d: string, at = morning(d)) => PLAN_SIZES.forEach((_, slot) => apply(s, world, ev('progress', 'ann', at, { date: d, slot, status: 'full' })))
const tick = (s: GameState, d: string) => apply(s, world, ev('tick', 'ann', night(d), { date: d }))
const stock = (s: GameState) => Object.values(s.villages[s.players.ann.villageId].goods).reduce((a, x) => a + (x ?? 0), 0)

describe('filling in the week so far', () => {
  it('lists Sunday to yesterday from Sunday to Friday; on Saturday only yesterday', () => {
    const p = setup().players.ann
    expect(catchUpDays(p, morning(SUN))).toEqual([])
    expect(catchUpDays(p, morning(THU))).toEqual([SUN, MON, TUE, WED])
    expect(catchUpDays(p, morning(FRI))).toEqual([SUN, MON, TUE, WED, THU])
    expect(catchUpDays(p, morning(SAT))).toEqual([FRI])
  })

  it('days before the village was founded are not offered, nor taken', () => {
    const s = newGame(world, SUN)
    apply(s, world, ev('join', 'ann', `${TUE}T08:00:00Z`, { name: 'Ann', site: sites[0], resetHour: 0, tz: 0 }))
    expect(catchUpDays(s.players.ann, morning(THU))).toEqual([TUE, WED])
    expect(validate(s, world, ev('progress', 'ann', morning(THU), { date: MON, slot: 0, status: 'full' }))).toMatch(/founded/)
  })

  it('a past day takes tasks, habits and water until Friday, raised only, and earns its actions', () => {
    const s = setup()
    for (const d of [SUN, MON, TUE, WED]) tick(s, d)
    const at = morning(THU)
    const raise = ev('progress', 'ann', at, { date: MON, slot: 0, status: 'full' })
    expect(validate(s, world, raise)).toBeNull()
    apply(s, world, raise)
    expect(s.players.ann.tokens.some((t) => t.date === MON && t.slot === 0 && t.strength === 1)).toBe(true)
    expect(validate(s, world, ev('progress', 'ann', at, { date: MON, slot: 0, status: 'half' }))).toMatch(/not undone/)
    const habit = ev('habit', 'ann', at, { date: MON, habitId: 'devotions', done: true })
    expect(validate(s, world, habit)).toBeNull()
    apply(s, world, habit)
    expect(s.players.ann.days[MON].habitsDone).toContain('devotions')
    expect(validate(s, world, ev('habit', 'ann', at, { date: MON, habitId: 'devotions', done: false }))).toMatch(/not unticked/)
    // Saturday closes the week (Friday's tasks still count, by the yesterday rule); next week it's gone
    tick(s, THU); tick(s, FRI)
    expect(validate(s, world, ev('progress', 'ann', morning(SAT), { date: MON, slot: 1, status: 'full' }))).toMatch(/until Friday/)
    expect(validate(s, world, ev('habit', 'ann', morning(SAT), { date: FRI, habitId: 'devotions', done: true }))).toMatch(/until Friday/)
    expect(validate(s, world, ev('progress', 'ann', morning(SAT), { date: FRI, slot: 1, status: 'full' }))).toBeNull()
    tick(s, SAT)
    expect(validate(s, world, ev('progress', 'ann', morning(addDays(SUN, 8)), { date: FRI, slot: 1, status: 'full' }))).toMatch(/until Friday/)
  })

  it('works the nights out again: more made, morale up, the streak restored', () => {
    const s = setup()
    tick(s, SUN); tick(s, MON)
    perfect(s, TUE); tick(s, TUE)
    tick(s, WED) // Wednesday's done on paper, not yet in the game
    perfect(s, THU); tick(s, THU) // the harvest: the wheat is reaped
    expect(s.players.ann.taskStreak).toBe(1)
    const v = s.villages[s.players.ann.villageId]
    const morale0 = v.morale, goods0 = stock(s)
    perfect(s, WED, morning(FRI))
    apply(s, world, ev('habit', 'ann', morning(FRI), { date: WED, habitId: 'devotions', done: true }))
    expect(dayScore(s.players.ann.days[WED])).toBe(100)
    expect(s.players.ann.taskStreak).toBe(3)
    expect(v.morale).toBeGreaterThan(morale0)
    // Thursday's harvest, with three perfect days in a row behind it, not one
    expect(stock(s)).toBeGreaterThan(goods0)
    expect(s.log.some((l) => /filled in 2026-12-16: the village made/.test(l.text))).toBe(true)
  })

  it('ends close to where doing it on the day would have', () => {
    const onTime = setup(), late = setup()
    perfect(onTime, SUN); perfect(late, SUN)
    tick(onTime, SUN); tick(late, SUN)
    perfect(onTime, MON); apply(onTime, world, ev('habit', 'ann', morning(MON), { date: MON, habitId: 'devotions', done: true }))
    tick(onTime, MON); tick(late, MON)
    tick(onTime, TUE); tick(late, TUE)
    perfect(late, MON, morning(WED)); apply(late, world, ev('habit', 'ann', morning(WED), { date: MON, habitId: 'devotions', done: true }))
    const a = onTime.villages[onTime.players.ann.villageId], b = late.villages[late.players.ann.villageId]
    expect(Math.abs(a.morale - b.morale)).toBeLessThanOrEqual(2)
    expect(late.players.ann.taskStreak).toBe(onTime.players.ann.taskStreak)
    expect(late.players.ann.tokens.length).toBe(onTime.players.ann.tokens.length)
  })

  it('a day filled in from another world is worked out again here too', () => {
    const s = setup(), other = setup()
    for (const x of [s, other]) for (const d of [SUN, MON, TUE, WED, THU]) tick(x, d)
    perfect(other, THU, morning(FRI))
    const goods0 = stock(s)
    apply(s, world, { ...ledgerEvent(ledgerOf(other.players.ann), 'ann', 'led1'), at: morning(FRI) })
    expect(dayScore(s.players.ann.days[THU])).toBe(100)
    expect(s.players.ann.days[THU].ticked).toBe(true)
    expect(stock(s)).toBeGreaterThan(goods0)
  })
})
