import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { levelWorld } from './city'
import { BUILDINGS } from './data'
import { leftAt, reserveAt } from './deposits'
import { buildSiteError, landAt, newGame } from './reducer'
import { hasTrees } from '../world/land'

describe('deposits placed by hand', () => {
  it('put a stone deposit on open ground, with the amounts given, for a quarry; taking it away puts the land back', () => {
    const world = generateWorld('test-seed')
    const s = newGame(world, '2026-11-15')
    const i = world.cells.findIndex((c) => c.tier > 0 && (c.terrain === 'meadow' || c.terrain === 'grass') && !c.resource && !c.feature)
    expect(reserveAt(world, i)).toBeNull()
    s.placed = { [i]: { ore: 'stone', surface: 12, deep: 150 } }
    levelWorld(world, s.levelled, s.coal, s.placed)
    expect(world.cells[i].resource).toBe('stone')
    expect(landAt(world, s, i).resource).toBe('stone')
    expect(leftAt(world, s, i)).toMatchObject({ ore: 'stone', surface: 12, deep: 150 })
    // a quarry may stand on it (on its own ground: a village that holds the hex)
    const c = world.cells[i]
    const v = { id: 'v', nomad: undefined, col: c.col + 1, row: c.row, outposts: [], buildings: [], city: [] } as never
    const err = buildSiteError(world, s, v, BUILDINGS.quarry, c.col, c.row)
    expect(err === null || /territory/.test(err!)).toBe(true)
    levelWorld(world, s.levelled, s.coal, undefined)
    expect(world.cells[i].resource).toBeNull()
    expect(reserveAt(world, i)).toBeNull()
    expect(hasTrees(landAt(world, s, i))).toBe(false)
  })
})
