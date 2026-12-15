import { describe, expect, it } from 'vitest'
import { clashes, dayPlan, describe as say, dueOn, falls, nextDates, nthOfMonth, type Repeat } from './repeats'

const r = (x: Partial<Repeat>): Repeat => ({ id: x.id ?? 'r', text: 'Task', size: 'small', every: 'day', ...x })

describe('recurring tasks', () => {
  it('works out the nth weekday of the month', () => {
    expect(nthOfMonth('2026-12-01')).toEqual({ nth: 1, last: false })
    expect(nthOfMonth('2026-12-08')).toEqual({ nth: 2, last: false })
    expect(nthOfMonth('2026-12-29')).toEqual({ nth: 5, last: true })
    expect(nthOfMonth('2026-12-25')).toEqual({ nth: 4, last: true })
  })
  it('falls on its days, never on the Sabbath', () => {
    expect(falls(r({}), '2026-12-19')).toBe(false) // a Saturday
    expect(falls(r({}), '2026-12-14')).toBe(true)
    const trash = r({ every: 'week', days: [1] })
    expect(falls(trash, '2026-12-14')).toBe(true)
    expect(falls(trash, '2026-12-15')).toBe(false)
    const budget = r({ every: 'month', nth: 2, weekday: 0 }) // the 2nd Sunday
    expect(falls(budget, '2026-12-13')).toBe(true)
    expect(falls(budget, '2026-12-06')).toBe(false)
    const last = r({ every: 'month', nth: -1, weekday: 5 }) // the last Friday
    expect(falls(last, '2026-12-25')).toBe(true)
    expect(falls(last, '2026-12-18')).toBe(false)
  })
  it('a skipped or moved day changes only that day', () => {
    const trash = r({ every: 'week', days: [1], skip: ['2026-12-14'], moves: [{ from: '2026-12-21', to: '2026-12-22' }] })
    expect(dueOn(trash, '2026-12-14')).toBe(false)
    expect(dueOn(trash, '2026-12-21')).toBe(false)
    expect(dueOn(trash, '2026-12-22')).toBe(true)
    expect(dueOn(trash, '2026-12-28')).toBe(true)
    expect(nextDates(trash, '2026-12-14', 3)).toEqual(['2026-12-22', '2026-12-28', '2027-01-04'])
  })
  it('fills the slots of its size in order, and finds the days that overflow', () => {
    const rules = [r({ id: 'a' }), r({ id: 'b' }), r({ id: 'c', every: 'week', days: [0] }), r({ id: 'd', every: 'month', nth: 1, weekday: 0 })]
    const sun = dayPlan(rules, '2026-12-06') // 1st Sunday: a, b, c, d all small
    expect(sun.slots.slice(3).map((x) => x?.id)).toEqual(['a', 'b', 'c'])
    expect(sun.over.map((x) => x.id)).toEqual(['d'])
    const c = clashes(rules, '2026-12-01', 40)
    expect(c.map((x) => x.date)).toEqual(['2026-12-06', '2027-01-03'])
    const big = dayPlan([r({ id: 'm', size: 'medium' })], '2026-12-07')
    expect(big.slots[1]?.id).toBe('m')
  })
  it('says the pattern in words', () => {
    expect(say(r({ every: 'month', nth: 2, weekday: 2 }))).toBe('The 2nd Tuesday of the month')
    expect(say(r({ every: 'week', days: [4, 1] }))).toBe('Mondays and Thursdays')
  })
})
