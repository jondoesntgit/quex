import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import type { World } from '../world/types'
import { addDays } from './calendar'
import { apply, newGame, onVacation, stillNight, validate } from './reducer'
import { ledgerOf } from '../server/ledger'
import type { GameEvent, GameState } from './types'

const world: World = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const SUN = '2026-11-29' // a Sunday, after every rule cutoff
const MON = addDays(SUN, 1), TUE = addDays(SUN, 2), WED = addDays(SUN, 3), THU = addDays(SUN, 4)

let n = 0
function ev<T extends GameEvent['t']>(t: T, at: string, rest: Omit<Extract<GameEvent, { t: T }>, 't' | 'id' | 'at' | 'playerId'>): GameEvent {
  return { t, id: `v${++n}`, at, playerId: 'ann', ...rest } as unknown as GameEvent
}
const night = (s: GameState, date: string) => apply(s, world, ev('tick', `${addDays(date, 1)}T00:30:00Z`, { date }))
const doAll = (s: GameState, date: string) => { for (let k = 0; k < 6; k++) apply(s, world, ev('progress', `${date}T10:00:00Z`, { date, slot: k, status: 'full' })) }

function setup(): GameState {
  const s = newGame(world, SUN)
  apply(s, world, ev('join', `${SUN}T08:00:00Z`, { name: 'Ann', site: sites[0], resetHour: 0, tz: 0 }))
  night(s, SUN)
  return s
}
const snapshot = (s: GameState) => {
  const v = s.villages[s.players.ann.villageId]
  return JSON.stringify({ goods: v.goods, morale: v.morale, population: v.population, buildings: v.buildings, streak: s.players.ann.taskStreak })
}

describe('vacation', () => {
  it('stands the village still on the days away, and lets it go on once back', () => {
    const s = setup()
    apply(s, world, ev('vacation', `${MON}T09:00:00Z`, { on: true, date: MON }))
    expect(onVacation(s.players.ann)).toBe(true)
    const before = snapshot(s)
    night(s, MON) // the day they left, with nothing done: still
    night(s, TUE)
    expect(snapshot(s)).toBe(before)
    expect(s.players.ann.lastTick).toBe(TUE)
    // nothing to tick on a whole day away
    expect(validate(s, world, ev('progress', `${TUE}T10:00:00Z`, { date: TUE, slot: 0, status: 'full' }))).toMatch(/vacation/)
    apply(s, world, ev('vacation', `${WED}T09:00:00Z`, { on: false, date: WED }))
    expect(onVacation(s.players.ann)).toBe(false)
    expect(s.players.ann.vacations).toEqual([{ from: MON, until: WED }])
    // the day back, with its tasks done, works as usual
    doAll(s, WED)
    expect(stillNight(s.players.ann, s.players.ann.days[WED], WED)).toBe(false)
    night(s, WED)
    expect(snapshot(s)).not.toBe(before)
    // and a whole day that was away can't be filled in later
    expect(validate(s, world, ev('progress', `${THU}T10:00:00Z`, { date: TUE, slot: 0, status: 'full' }))).toMatch(/away on vacation/)
  })

  it('works the day they left as usual when its tasks were done', () => {
    const s = setup()
    doAll(s, MON)
    apply(s, world, ev('vacation', `${MON}T18:00:00Z`, { on: true, date: MON }))
    expect(stillNight(s.players.ann, s.players.ann.days[MON], MON)).toBe(false)
    expect(stillNight(s.players.ann, s.players.ann.days[TUE], TUE)).toBe(true)
  })

  it('back the same day: no vacation at all', () => {
    const s = setup()
    apply(s, world, ev('vacation', `${MON}T09:00:00Z`, { on: true, date: MON }))
    apply(s, world, ev('vacation', `${MON}T12:00:00Z`, { on: false, date: MON }))
    expect(s.players.ann.vacations).toBeUndefined()
    expect(validate(s, world, ev('vacation', `${MON}T12:00:00Z`, { on: false, date: MON }))).toMatch(/not on vacation/)
  })

  it('is part of the person’s ledger, for their other worlds', () => {
    const s = setup()
    apply(s, world, ev('vacation', `${MON}T09:00:00Z`, { on: true, date: MON }))
    expect(ledgerOf(s.players.ann).vacations).toEqual([{ from: MON }])
    const t = setup()
    apply(t, world, ev('ledger', `${MON}T09:01:00Z`, { ledger: ledgerOf(s.players.ann) }))
    expect(onVacation(t.players.ann)).toBe(true)
  })

  it('pauses the road team', () => {
    const s = setup()
    const v = s.villages[s.players.ann.villageId]
    v.roadPlan = [v.row * world.width + v.col + 2]
    v.roadCrew = 5
    v.roadAt = `${MON}T08:00:00Z`
    apply(s, world, ev('vacation', `${MON}T08:00:00Z`, { on: true, date: MON }))
    apply(s, world, ev('vacation', `${THU}T08:00:00Z`, { on: false, date: THU }))
    expect(v.roadAt).toBe(`${THU}T08:00:00Z`)
    expect(v.roadDone ?? 0).toBe(0)
  })

  it('can be dated back by a parent or world admin, not by the player', () => {
    const s = setup()
    night(s, MON); night(s, TUE); night(s, WED)
    const back = (rest: object) => ev('vacation', `${THU}T09:00:00Z`, { on: true, date: THU, from: MON, ...rest } as never)
    expect(validate(s, world, back({}))).toMatch(/parent or a world admin/)
    expect(validate(s, world, back({ by: 'admin', from: addDays(THU, -8) }))).toMatch(/days back/)
    expect(validate(s, world, back({ by: 'admin', from: addDays(THU, 1) }))).toMatch(/up to today/)
    apply(s, world, back({ by: 'admin' }))
    const p = s.players.ann
    expect(p.vacations).toEqual([{ from: MON }])
    expect(s.log.at(-1)!.text).toMatch(/A world admin put .*Ann.* on vacation from/)
    // tonight stands still; the days since are days away
    const before = snapshot(s)
    night(s, THU)
    expect(snapshot(s)).toBe(before)
    expect(validate(s, world, ev('progress', `${THU}T10:00:00Z`, { date: TUE, slot: 0, status: 'full' }))).toMatch(/vacation/)
    // and a parent can bring them back
    apply(s, world, ev('vacation', `${addDays(THU, 1)}T09:00:00Z`, { on: false, date: addDays(THU, 1), by: 'parent' }))
    expect(onVacation(p)).toBe(false)
    expect(s.log.at(-1)!.text).toMatch(/parent brought .*Ann.* back/)
  })
})
