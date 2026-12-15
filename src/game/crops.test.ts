import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { islandOf } from '../world/modes'
import { tradesAt } from './nomad'
import { apply, newGame, shift, validate } from './reducer'
import { merchants } from './market'
import { BUILDINGS, seedOf, seedPerField } from './data'
import type { Building, GameEvent, GameState } from './types'

const nomad = generateWorld('nomad-test')
const plain = generateWorld('test-seed')
const THU = '2026-12-10' // autumn: the reaping

function camp(world = nomad): { s: GameState; field: (order: string, col?: number) => Building } {
  const s = newGame(world, '2026-12-06')
  const site = world.nomad ? world.nomad.start : world.regions[world.startRegion].sites[0]
  for (let r = 0; r <= 10; r++) for (let dc = -r; dc <= r; dc++) {
    if (s.villages.v_ann) break
    const ev = { t: 'join', id: `j${r}${dc}`, at: '2026-12-07T10:00:00Z', playerId: 'ann', name: 'Ann', site: { col: site.col + dc, row: site.row + r - Math.abs(dc) }, resetHour: 0, tz: 0 } as GameEvent
    if (!validate(s, world, ev)) apply(s, world, ev)
  }
  const v = s.villages.v_ann
  const field = (order: string, col = v.col) => { const b: Building = { id: `f${order}${col}`, type: 'field', col, row: v.row, progress: 1, order, sown: 1 }; v.buildings.push(b); return b }
  return { s, field }
}

describe('island crops', () => {
  it('maize and barley grow only in a nomad world', () => {
    const { s, field } = camp(plain)
    const b = field('wheat')
    b.sown = 0
    const order = (recipe: string) => ({ t: 'order', id: 'o', at: '2026-12-07T10:00:00Z', playerId: 'ann', building: b.id, recipe }) as GameEvent
    expect(validate(s, plain, order('maize'))).toMatch(/can't grow/)
    expect(validate(s, plain, order('flax'))).toBeNull()
    const n = camp()
    const c = n.field('wheat')
    c.sown = 0
    expect(validate(n.s, nomad, { ...order('maize'), building: c.id } as GameEvent)).toBeNull()
  })
  it('each crop is sown with its own grain: a handful of maize, two loads of barley', () => {
    expect(seedOf('maize')).toBe('maize')
    expect(seedOf('barley')).toBe('barley')
    expect(seedOf('wheat')).toBe('grain')
    expect(seedPerField('maize')).toBeLessThan(seedPerField('barley'))
  })
  it('the waste: wheat gives half, barley holds up, maize fails', () => {
    const { s, field } = camp()
    const v = s.villages.v_ann
    const waste = nomad.cells.find((c) => islandOf(c.col, nomad.width) === 3)!.col
    const home = v.col
    const reap = (order: string, col: number) => {
      // the whole camp (its wagons too) stands there, so the field is in reach
      const dc = col - v.col
      v.col = col
      delete v.work // (reach by distance, not the work area worked out where it stood)
      for (const x of v.buildings) x.col += dc
      const b = field(order, col)
      v.autoJobs = false
      v.jobs = { [b.id]: 100 }
      v.population = 200
      const got = shift(s, nomad, v, b, 1, THU, `${THU}T20:00:00Z`)
      return (got.grain ?? 0) + (got.barley ?? 0) + (got.maize ?? 0)
    }
    const wheatHome = reap('wheat', home), wheatWaste = reap('wheat', waste), barleyWaste = reap('barley', waste), maizeWaste = reap('maize', waste)
    expect(wheatWaste).toBeCloseTo(wheatHome * 0.5, 1)
    expect(barleyWaste).toBeGreaterThan(wheatWaste)
    expect(maizeWaste).toBeLessThan(wheatWaste)
  })
  it('the settled island\'s traders sell maize, the marches\' barley; the home island neither', () => {
    const posts = nomad.nomad!.places.filter((p) => tradesAt(p))
    const sells = (k: number) => posts.filter((p) => islandOf(p.col, nomad.width) === k).flatMap((post) => {
      const s = newGame(nomad, '2026-12-06')
      const v = { id: 'v', col: post.col, row: post.row, nomad: true, goods: {}, buildings: [] } as never
      s.villages.v = v
      return merchants(nomad, s, v, '2026-12-08').flatMap((m) => Object.keys(m.wares))
    })
    expect(sells(0)).not.toContain('maize')
    if (posts.some((p) => islandOf(p.col, nomad.width) === 1)) expect(sells(1)).toContain('maize')
    if (posts.some((p) => islandOf(p.col, nomad.width) === 2)) expect(sells(2)).toContain('barley')
    expect(BUILDINGS.field.crops!.map((c) => c.id)).toEqual(['wheat', 'flax', 'maize', 'barley'])
  })
})
