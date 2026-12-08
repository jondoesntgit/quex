import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, newGame, tokenKey } from '../game/reducer'
import { changesLedger, joinProblem, ledgerEvent, ledgerOf, merge, onLedger, sameLedger, standing, withoutHalves } from './ledger'
import type { GameEvent, GameState } from '../game/types'

const world = generateWorld('test-seed')
const at = '2026-12-07T10:00:00.000Z'
let n = 0
const ev = (playerId: string, rest: object) => ({ id: `e${n++}`, at, playerId, ...rest }) as GameEvent
const join = (pid: string): GameState => {
  const s = newGame(world, '2026-12-06')
  apply(s, world, ev(pid, { t: 'join', name: 'Abi', site: world.regions[world.startRegion].sites[0], resetHour: 0, tz: 0 }))
  return s
}
const tick = (s: GameState, pid: string, slot: number, status: 'full' | 'half' | 'none', date = '2026-12-07') => apply(s, world, ev(pid, { t: 'progress', date, slot, status }))
/** spend a small action on scouting just past what the village has seen */
const spend = (s: GameState, pid: string, slot: number) => {
  const v = s.villages[s.players[pid].villageId]
  return ev(pid, { t: 'act', tokenId: s.players[pid].tokens.find((t) => t.slot === slot)!.id, action: 'scout', col: v.col + 4, row: v.row })
}

describe('one task list per person', () => {
  it("changes to the list in one world are set on the person's village in the other, keeping its own nights", () => {
    const a = join('pa'), b = join('pb')
    tick(a, 'pa', 0, 'full')
    tick(b, 'pb', 1, 'none')
    b.players.pb.days['2026-12-07'].ticked = true // b has worked out its night already
    apply(b, world, ledgerEvent(ledgerOf(a.players.pa), 'pb', 'l1'))
    expect(b.players.pb.days['2026-12-07'].slots[0].status).toBe('full')
    expect(b.players.pb.tokens.map(tokenKey)).toEqual(['2026-12-07:0'])
    expect(b.players.pb.days['2026-12-07'].ticked).toBe(true) // its own night, still worked out
    expect(sameLedger(ledgerOf(a.players.pa), ledgerOf(b.players.pb))).toBe(true)
  })

  it('an action spent in one world is gone from the list, and so from the other', () => {
    const a = join('pa'), b = join('pb')
    tick(a, 'pa', 3, 'full')
    apply(b, world, ledgerEvent(ledgerOf(a.players.pa), 'pb', 'l1'))
    const e = spend(a, 'pa', 3)
    expect(changesLedger(e)).toBe(true)
    apply(a, world, e)
    expect(a.players.pa.tokens).toEqual([])
    const list = ledgerOf(a.players.pa)
    expect(onLedger(list, b, 'pb', b.players.pb.tokens[0].id)).toBe(false) // spending it in b is refused
    apply(b, world, ledgerEvent(list, 'pb', 'l2', 'spent in the family playtest world'))
    expect(b.players.pb.tokens).toEqual([])
  })

  it("two worlds' lists become one: every task counted once, an action spent in either stays spent", () => {
    const a = join('pa'), b = join('pb')
    tick(a, 'pa', 0, 'full'); tick(a, 'pa', 3, 'full')
    tick(b, 'pb', 0, 'full'); tick(b, 'pb', 3, 'full'); tick(b, 'pb', 4, 'half')
    // the small task's action spent in b (so spent); the big one unspent in both; the half-done one only in b
    apply(b, world, spend(b, 'pb', 3))
    expect(b.players.pb.tokens.map(tokenKey)).not.toContain('2026-12-07:3')
    a.players.pa.habits = [{ id: 'water', name: 'Drink water', effect: 'rain' }]
    b.players.pb.habits = [{ id: 'read', name: 'Read', effect: 'library' }]
    const one = merge([a.players.pa, b.players.pb])
    expect(one.days['2026-12-07'].slots.map((x) => x.status).slice(0, 5)).toEqual(['full', 'none', 'none', 'full', 'half'])
    expect(one.tokens.map(tokenKey).sort()).toEqual(['2026-12-07:0', '2026-12-07:4'])
    expect(one.habits.map((h) => h.id)).toEqual(['water', 'read'])
  })

  it('joining a new world needs no whole actions unspent; half-done ones are given up', () => {
    const a = join('pa')
    tick(a, 'pa', 0, 'full'); tick(a, 'pa', 3, 'half')
    const l = ledgerOf(a.players.pa)
    expect(joinProblem(l)).toMatch(/Spend your 1 unspent action/)
    a.players.pa.tokens = a.players.pa.tokens.filter((t) => t.strength < 1)
    expect(joinProblem(ledgerOf(a.players.pa))).toBeNull()
    expect(withoutHalves(ledgerOf(a.players.pa)).tokens).toEqual([])
    expect(standing(a, 'pa')).toEqual({ village: a.villages.v_pa.name, whole: 0, half: 1 })
  })

  it("a village's own empty days (nights it worked out with nothing done) don't make its list differ", () => {
    const a = join('pa'), b = join('pb')
    tick(a, 'pa', 0, 'full')
    apply(b, world, ledgerEvent(ledgerOf(a.players.pa), 'pb', 'l1'))
    b.players.pb.days['2026-12-05'] = { date: '2026-12-05', slots: [{ size: 'big', status: 'none' }], habitsDone: [], frozen: false, ticked: true }
    expect(sameLedger(ledgerOf(b.players.pb), ledgerOf(a.players.pa))).toBe(true)
    b.players.pb.days['2026-12-05'].slots[0].status = 'full'
    expect(sameLedger(ledgerOf(b.players.pb), ledgerOf(a.players.pa))).toBe(false)
  })
})
