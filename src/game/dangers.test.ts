import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, newGame } from './reducer'
import { dangers } from './dangers'
import { HEADS } from './data'
import { QUERNS } from './workers'
import type { GameState } from './types'

const world = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
function setup(): GameState {
  const s = newGame(world, '2026-11-29')
  apply(s, world, { t: 'join', id: 'ja', at: '2026-11-30T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 })
  s.villages.v_ann.population = 4 * HEADS
  return s
}
const ids = (s: GameState, at: string) => dangers(s, world, s.players.ann, new Date(at)).map((d) => d.id)

describe('dangers', () => {
  it('no food tonight, and sheep slaughtered for it', () => {
    const s = setup()
    s.villages.v_ann.goods = {}
    s.villages.v_ann.buildings.push({ id: 'p', type: 'pen', col: 0, row: 0, progress: 1 })
    const d = ids(s, '2026-12-01T12:00:00Z')
    expect(d).toContain('food')
    expect(d).toContain('sheep')
  })
  it('grain nobody grinds', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { grain: 40 }
    v.autoJobs = false
    v.jobs = { [QUERNS]: 0 }
    expect(ids(s, '2026-12-01T12:00:00Z')).toContain('pottage')
    v.jobs = { [QUERNS]: 4 }
    expect(ids(s, '2026-12-01T12:00:00Z')).not.toContain('pottage')
  })
  it('no seed for spring, once the harvest is in', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings = v.buildings.filter((b) => b.type !== 'field').concat({ id: 'f', type: 'field', col: 0, row: 0, progress: 1 })
    v.goods = { flour: 100, grain: 1 }
    expect(ids(s, '2026-12-01T12:00:00Z')).not.toContain('seed:grain') // a Tuesday: not yet
    expect(ids(s, '2026-12-03T12:00:00Z')).toContain('seed:grain') // Thursday
    v.goods.grain = 5
    expect(ids(s, '2026-12-03T12:00:00Z')).not.toContain('seed:grain')
  })
})
