import { describe, expect, it } from 'vitest'
import { ordered, ticked, todoPlan, type Todo } from './todos'

const t = (x: Partial<Todo>): Todo => ({ id: x.id ?? 't', text: x.id ?? 't', size: 'small', priority: 2, added: '2026-12-01', ...x })
const TODAY = '2026-12-14'
const free = [false, false, false, false, false, false]

describe('to-do list', () => {
  it('fills free slots of each size with the most important first', () => {
    const list = [t({ id: 'low', priority: 3 }), t({ id: 'high', priority: 1 }), t({ id: 'norm' }), t({ id: 'norm2', added: '2026-12-05' }), t({ id: 'big', size: 'big' })]
    const plan = todoPlan(list, TODAY, TODAY, free)
    expect(plan.map((x) => x?.id ?? null)).toEqual(['big', null, null, 'high', 'norm', 'norm2'])
  })
  it('skips slots already taken, and puts what is pinned to the day first', () => {
    const list = [t({ id: 'high', priority: 1 }), t({ id: 'pinned', priority: 3, on: TODAY }), t({ id: 'later', priority: 1, on: '2026-12-20' })]
    const plan = todoPlan(list, TODAY, TODAY, [false, false, false, true, false, true])
    expect(plan.map((x) => x?.id ?? null)).toEqual([null, null, null, null, 'pinned', null])
  })
  it('a pinned day gone by carries on until done; days ahead show only what is pinned to them', () => {
    const list = [t({ id: 'overdue', on: '2026-12-10', priority: 3 }), t({ id: 'any', priority: 1 })]
    expect(todoPlan(list, TODAY, TODAY, free)[3]?.id).toBe('overdue')
    expect(todoPlan(list, '2026-12-15', TODAY, free).every((x) => x === null)).toBe(true)
    expect(todoPlan([t({ id: 'p', on: '2026-12-15' })], '2026-12-15', TODAY, free)[3]?.id).toBe('p')
    expect(todoPlan(list, '2026-12-13', TODAY, free).every((x) => x === null)).toBe(true)
  })
  it('keeps coming back until ticked in full', () => {
    let x = t({ id: 'job' })
    x = ticked(x, TODAY, 'half')
    expect(x.done).toBeUndefined()
    // worked on today: it takes no second slot today, and it's back tomorrow
    expect(todoPlan([x], TODAY, TODAY, free).every((y) => y === null)).toBe(true)
    expect(todoPlan([x], '2026-12-15', '2026-12-15', free)[3]?.id).toBe('job')
    x = ticked(x, '2026-12-15', 'full')
    expect(x.done).toBe('2026-12-15')
    expect(ordered([x])).toHaveLength(0)
    x = ticked(x, '2026-12-15', 'none')
    expect(x.done).toBeUndefined()
  })
})
