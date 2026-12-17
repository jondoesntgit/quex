import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { BUILDINGS, costIn, wallsFor } from './data'
import { actCost, apply, buildCost, newGame, refundOf, validate } from './reducer'
import type { GameEvent, Token } from './types'

const world = generateWorld('test-seed')
const at = '2026-12-07T15:00:00.000Z'
let n = 0
const ev = <T extends GameEvent['t']>(t: T, rest: Omit<Extract<GameEvent, { t: T }>, 't' | 'id' | 'at' | 'playerId'>) => ({ t, id: `m${n++}`, at, playerId: 'ann', ...rest }) as GameEvent
const setup = () => {
  const s = newGame(world, '2026-12-06')
  apply(s, world, ev('join', { name: 'Ann', site: world.regions[world.startRegion].sites[0], resetHour: 0, tz: 0 }))
  return { s, v: s.villages.v_ann, p: s.players.ann }
}
const token = (p: { tokens: Token[] }, size: Token['size']) => { const id = `t${n++}`; p.tokens.push({ id, size, strength: 1, date: '2026-12-07', slot: 0 }); return id }

describe('building materials', () => {
  it('a wall is worth the same in logs, planks, stone or bricks: 12 logs = 6 planks = 8 stone', () => {
    expect(costIn({ timber: 12 }, 'any', 'stone')).toEqual({ stone: 8 })
    expect(costIn({ stone: 8 }, 'any', 'wood')).toEqual({ timber: 12 })
    expect(costIn({ planks: 6 }, 'any', 'brick')).toEqual({ bricks: 8 })
    // the mason's: dressed stone and marble slabs go further
    expect(costIn({ timber: 12 }, 'any', 'ashlar')).toEqual({ ashlar: 3 })
    expect(costIn({ timber: 12 }, 'any', 'marble')).toEqual({ marble_slab: 2 })
    // other things in the cost stay; a masonry building keeps its wood
    expect(costIn(BUILDINGS.market.cost, 'any', 'brick')).toEqual({ copper: 2, bricks: 10 })
    expect(costIn(BUILDINGS.gunsmith.cost, 'masonry', 'stone')).toEqual({ planks: 4, iron: 2, stone: 4 })
    // a furnace never of wood; a pier only as listed
    expect(wallsFor(BUILDINGS.bloomery.walls)).toEqual(['stone', 'brick', 'ashlar', 'marble'])
    expect(wallsFor(BUILDINGS.docks.walls)).toEqual([])
    expect(costIn(BUILDINGS.bloomery.cost, BUILDINGS.bloomery.walls, 'wood')).toEqual(BUILDINGS.bloomery.cost)
    // roads, cobbles and wells: stone or brick
    expect(actCost('pave', 'brick')).toEqual({ bricks: 2 })
    expect(actCost('well', 'wood')).toEqual({ stone: 3 })
  })

  it('a building goes up in the chosen material, remembers it, and gives that back when pulled down', () => {
    const { s, v, p } = setup()
    const spot = world.regions[world.startRegion].sites[0]
    v.goods = { stone: 20 }
    const e = (m?: 'wood' | 'stone' | 'brick') => ev('act', { tokenId: token(p, 'big'), action: 'build', building: 'chapel', col: spot.col + 2, row: spot.row, material: m })
    expect(validate(s, world, ev('act', { tokenId: token(p, 'medium'), action: 'build', building: 'kiln', col: spot.col + 2, row: spot.row, material: 'wood' }))).toMatch(/stone or brick/)
    const ok = e('stone')
    const err = validate(s, world, ok)
    expect(err).toBeNull()
    apply(s, world, ok)
    const b = v.buildings.find((x) => x.type === 'chapel')!
    expect(b.material).toBe('stone')
    expect(v.goods.stone).toBe(20 - buildCost(v, BUILDINGS.chapel, at, undefined, 'stone').stone!)
    expect(refundOf(v, b, at)).toEqual(buildCost(v, BUILDINGS.chapel, at, undefined, 'stone'))
  })
})

describe('trade wishes', () => {
  it('a player lists what they would like and what they can spare', () => {
    const { s, v } = setup()
    apply(s, world, ev('wishes', { wants: ['iron', 'cloth'], surplus: ['timber'] }))
    expect(v.wants).toEqual(['iron', 'cloth'])
    expect(v.surplus).toEqual(['timber'])
    expect(validate(s, world, ev('wishes', { wants: ['iron'], surplus: ['iron'] }))).toMatch(/both/)
    expect(validate(s, world, ev('wishes', { wants: ['gold' as never], surplus: [] }))).toMatch(/Pick goods/)
    apply(s, world, ev('wishes', { wants: [], surplus: [] }))
    expect(v.wants).toBeUndefined()
  })
})
