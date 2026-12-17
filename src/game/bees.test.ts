import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, newGame, pollination, validate } from './reducer'
import type { Building, GameEvent, GameState } from './types'

const world = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const AT = '2026-11-24T10:00:00.000Z' // a Tuesday: summer
let n = 0
function setup(): GameState {
  const s = newGame(world, '2026-11-15')
  apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 } as GameEvent)
  return s
}
const at = (b: Partial<Building> & { type: Building['type'] }, dc: number): Building => ({ id: `${b.type}${dc}`, col: 10 + dc, row: 10, progress: 1, ...b })

describe('beehives', () => {
  it('lift bee-pollinated crops within reach, not wheat, not in winter', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push(at({ type: 'beehive' }, 0))
    const orchard = at({ type: 'orchard' }, 1), far = at({ type: 'orchard' }, 2), wheat = at({ type: 'field' }, 1), flax = at({ type: 'field', order: 'flax' }, 1)
    expect(pollination(s, orchard, 'summer')).toBeCloseTo(1.4)
    expect(pollination(s, far, 'summer')).toBe(1)
    expect(pollination(s, wheat, 'summer')).toBe(1)
    expect(pollination(s, flax, 'summer')).toBeCloseTo(1.1)
    expect(pollination(s, orchard, 'winter')).toBe(1)
    // each level reaches a hex further: 1, 2, 3
    const hive = v.buildings.find((b) => b.type === 'beehive')!
    hive.level = 2
    expect(pollination(s, far, 'summer')).toBeCloseTo(1.4)
    expect(pollination(s, at({ type: 'orchard' }, 3), 'summer')).toBe(1)
    hive.level = 3
    expect(pollination(s, at({ type: 'orchard' }, 3), 'summer')).toBeCloseTo(1.4)
  })

  it('improve to level 2 with two big tasks, and 3 with three more', () => {
    const s = setup()
    const v = s.villages.v_ann
    const hive = at({ type: 'beehive' }, 0)
    v.buildings.push(hive)
    const improve = () => {
      const id = `t${++n}`
      s.players.ann.tokens.push({ id, size: 'big', strength: 1, date: '2026-11-24', slot: 0 })
      const ev = { t: 'act', id: `a${n}`, at: AT, playerId: 'ann', tokenId: id, action: 'improve', col: hive.col, row: hive.row } as GameEvent
      const err = validate(s, world, ev)
      if (!err) apply(s, world, ev)
      return err
    }
    expect(improve()).toBeNull()
    expect(hive.level ?? 1).toBe(1)
    expect(improve()).toBeNull()
    expect(hive.level).toBe(2)
    for (let k = 0; k < 3; k++) expect(improve()).toBeNull()
    expect(hive.level).toBe(3)
    expect(improve()).toMatch(/as good as it gets/)
  })

  it('from IMPROVE_AT_ONCE_FROM, a level needs all its big tasks at once', () => {
    const s = setup()
    const v = s.villages.v_ann
    const hive = at({ type: 'beehive' }, 0)
    v.buildings.push(hive)
    const LATER = '2026-12-18T15:00:00.000Z'
    const give = (k: number, size: 'big' | 'medium' = 'big') => { for (let j = 0; j < k; j++) s.players.ann.tokens.push({ id: `u${++n}`, size, strength: 1, date: '2026-12-18', slot: j }) }
    const improve = () => {
      const tok = s.players.ann.tokens.find((t) => t.size === 'big')!
      const ev = { t: 'act', id: `b${++n}`, at: LATER, playerId: 'ann', tokenId: tok.id, action: 'improve', col: hive.col, row: hive.row } as GameEvent
      const err = validate(s, world, ev)
      if (!err) apply(s, world, ev)
      return err
    }
    s.players.ann.tokens = []
    v.goods = { ...v.goods, timber: 10, planks: 10 }
    give(1); give(1, 'medium')
    expect(improve()).toMatch(/takes 2 big actions at once: you have 1/)
    expect(hive.level ?? 1).toBe(1)
    give(2)
    expect(improve()).toBeNull()
    expect(hive.level).toBe(2)
    // both spent, one big and the medium left
    expect(s.players.ann.tokens.map((t) => t.size).sort()).toEqual(['big', 'medium'])
    give(1)
    expect(improve()).toMatch(/takes 3 big actions at once: you have 2/)
    give(1)
    expect(improve()).toBeNull()
    expect(hive.level).toBe(3)
    expect(s.players.ann.tokens.map((t) => t.size)).toEqual(['medium'])
  })
})
