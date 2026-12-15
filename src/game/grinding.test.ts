import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, moraleParts, newGame, POTTAGE_MORALE, produce, shift, validate } from './reducer'
import { HEADS, SEED_PER_FIELD } from './data'
import { QUERNS, autoJobs, grindWanted, grindersFor, jobs, pottageTonight } from './workers'
import type { GameEvent, GameState } from './types'

const world = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const TUE = '2026-12-01' // summer
const SUN = '2026-11-29' // spring: sowing
let n = 0

function setup(): GameState {
  const s = newGame(world, '2026-11-15')
  apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 })
  const v = s.villages.v_ann
  v.buildings = v.buildings.filter((b) => b.type !== 'field')
  v.population = 4 * HEADS // 20 people
  return s
}
const night = (s: GameState, date = TUE) => produce(s, world, s.villages.v_ann, s.players.ann, { habitsDone: [] } as never, date, 1, `${date}T20:00:00Z`)
const run = (s: GameState, ev: Partial<GameEvent>) => { const e = { id: `g${++n}`, at: `${TUE}T10:00:00Z`, playerId: 'ann', ...ev } as GameEvent; const err = validate(s, world, e); if (!err) apply(s, world, e); return err }

describe('grinding grain', () => {
  it('the village puts enough at the querns for tonight: a load each, two with a quern', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { grain: 20 }
    expect(grindWanted(v)).toBe(2) // 20 rations
    expect(autoJobs(v, 'summer')[QUERNS]).toBe(2)
    v.goods.quern = 1
    expect(grindersFor(v, 2)).toBe(1)
    v.goods = { grain: 20, flour: 3 } // flour in store: nothing to grind tonight
    expect(autoJobs(v, 'summer')[QUERNS]).toBeUndefined()
  })
  it('grinds into flour that keeps; what is eaten is bread, not grain', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { grain: 20 }
    night(s)
    expect(v.goods.flour).toBe(2)
    expect(v.goods.grain).toBe(18)
  })
  it('each grain grinds into its own flour, in proportion to what is in store', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { grain: 10, barley: 10 }
    night(s)
    expect(v.goods.flour).toBe(1)
    expect(v.goods.barley_flour).toBe(1)
  })
  it('by hand, as many at the querns as the player likes; the surplus keeps', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { grain: 20 }
    expect(run(s, { t: 'jobs', auto: false, jobs: { [QUERNS]: 6 } })).toBeNull()
    expect(jobs(v, 'summer')[QUERNS]).toBe(6)
    night(s)
    expect(v.goods.flour).toBe(6)
  })
  it('grain nobody ground is boiled whole: it feeds, but morale suffers', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { grain: 20 }
    run(s, { t: 'jobs', auto: false, jobs: { [QUERNS]: 0 } })
    expect(pottageTonight(v, 'summer')).toBe(1)
    const parts = moraleParts(v, s.players.ann, { habitsDone: [], slots: [] } as never, 50, 1, 1)
    expect(parts.find((x) => x.label.startsWith('Grain boiled whole'))?.value).toBe(-POTTAGE_MORALE)
    apply(s, world, { t: 'tick', id: 't1', at: `${TUE}T23:00:00Z`, playerId: 'ann', date: TUE } as GameEvent)
    expect(v.goods.grain).toBeCloseTo(18, 5) // eaten all the same
    expect(v.lastNight!.sources.find((x) => x.label === 'Eaten')!.factors.some((f) => f.label.includes('boiled whole'))).toBe(true)
  })
  it('a mill grinds far more than the querns', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push({ id: 'm', type: 'mill', col: v.col, row: v.row + 1, progress: 1 })
    v.goods = { grain: 40, flour: 10 }
    v.autoJobs = false
    v.jobs = { m: HEADS }
    const got = shift(s, world, v, v.buildings.find((b) => b.id === 'm')!, 1, TUE, `${TUE}T20:00:00Z`)
    expect(got.flour).toBeGreaterThanOrEqual(15)
  })
})

describe('seed', () => {
  it('sowing takes grain from the stores; with none, the field is not sown', () => {
    const s = setup()
    const v = s.villages.v_ann
    const f = { id: 'f', type: 'field' as const, col: v.col, row: v.row + 1, progress: 1, sown: 0 }
    v.buildings.push(f)
    v.goods = { grain: 30, flour: 30 }
    night(s, SUN)
    expect(f.sown).toBeGreaterThan(0)
    expect(30 - (v.goods.grain ?? 0)).toBeCloseTo(f.sown * SEED_PER_FIELD, 5)
    const g = { ...f, id: 'g', sown: 0 }
    v.buildings = v.buildings.filter((b) => b.id !== 'f').concat(g)
    v.goods = { flour: 30 }
    night(s, SUN)
    expect(g.sown).toBe(0)
  })
  it('flax takes linseed (old flax villages get one sowing of it, once), and its harvest gives more', () => {
    const s = setup()
    const v = s.villages.v_ann
    const f = { id: 'x', type: 'field' as const, col: v.col, row: v.row + 1, progress: 1, sown: 0, order: 'flax' }
    v.buildings.push(f)
    v.goods = { flour: 30 }
    night(s, SUN)
    expect(v.flaxSeed).toBe(true)
    expect(f.sown).toBeGreaterThan(0)
    const got = shift(s, world, v, f, 1, '2026-12-03', '2026-12-03T20:00:00Z') // a Thursday: autumn, the reaping
    expect(got.linseed ?? 0).toBeGreaterThan(0)
  })
})
