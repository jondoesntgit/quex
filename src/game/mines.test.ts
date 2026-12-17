import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, foundingProblem, newGame, validate } from './reducer'
import { reserveAt, maxDepth, mineDig, levels } from './deposits'
import type { GameEvent, GameState } from './types'

const world = generateWorld('nomad-test')
const MON = '2026-12-07T10:00:00.000Z'
let n = 0

function setup() {
  const s = newGame(world, '2026-12-06')
  const start = world.nomad!.start
  let site = start
  outer: for (let r = 0; r <= 10; r++) for (let dc = -r; dc <= r; dc++) {
    const x = { ...start, col: start.col + dc, row: start.row + r - Math.abs(dc) }
    if (!foundingProblem(s, world, x)) { site = x; break outer }
  }
  apply(s, world, { t: 'join', id: 'j', at: MON, playerId: 'ann', name: 'Ann', site, resetHour: 0, tz: 0 } as GameEvent)
  return s
}
const oreHex = () => world.cells.findIndex((_, i) => reserveAt(world, i)?.ore === 'copper')

describe('a nomad world\'s mines, level by level', () => {
  it('go down to level 4, a level taking as many big tasks as its number', () => {
    expect(maxDepth(world)).toBe(4)
    const s = setup()
    const v = s.villages.v_ann
    const i = oreHex()
    const c = world.cells[i]
    v.buildings.push({ id: 'm', type: 'mine', col: c.col, row: c.row, progress: 1 })
    v.goods = { timber: 100, planks: 100 }
    const deepen = () => {
      const id = `t${++n}`
      s.players.ann.tokens.push({ id, size: 'big', strength: 1, date: '2026-12-07', slot: 0 })
      const ev = { t: 'act', id: `a${n}`, at: MON, playerId: 'ann', tokenId: id, action: 'deepen', col: c.col, row: c.row } as GameEvent
      const err = validate(s, world, ev)
      if (!err) apply(s, world, ev)
      return err
    }
    const mine = v.buildings.find((b) => b.id === 'm')!
    const tasks: number[] = []
    for (const want of [2, 3, 4]) {
      let k = 0
      const was = mine.depth ?? 1
      while ((mine.depth ?? 1) === was) { expect(deepen()).toBeNull(); k++ }
      tasks.push(k)
      expect(mine.depth).toBe(want)
    }
    expect(tasks).toEqual([2, 3, 4])
    expect(deepen()).toMatch(/as deep as it can go/)
  })

  it('a deeper shaft brings up more for the same work', () => {
    const s = setup()
    const i = oreHex()
    const a = mineDig(world, structuredClone(s), i, 1, 4)
    expect(levels(world, s, i)!.length).toBe(5) // the surface and four levels
    expect(Object.values(a).reduce((x, y) => x + (y ?? 0), 0)).toBeCloseTo(4, 1)
  })
})
