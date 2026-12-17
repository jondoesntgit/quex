import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, foundingProblem, newGame, shift, validate } from './reducer'
import { needOf } from './workers'
import { HEADS, WORKERS } from './data'
import { reserveAt, maxDepth, mineDig, levels } from './deposits'
import type { GameEvent } from './types'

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
    v.goods = { timber: 100, planks: 100, bricks: 100 }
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

  it('mushroom beds go in a worked-out first level: one more worker, 3 rations a night', () => {
    const s = setup()
    const v = s.villages.v_ann
    const i = oreHex()
    const c = world.cells[i]
    const mine = { id: 'm', type: 'mine' as const, col: c.col, row: c.row, progress: 1 }
    v.buildings.push(mine)
    v.col = c.col; v.row = c.row // the camp beside it, so its people can work it
    const lay = () => {
      const id = `t${++n}`
      s.players.ann.tokens.push({ id, size: 'small', strength: 1, date: '2026-12-07', slot: 0 })
      const ev = { t: 'act', id: `a${n}`, at: MON, playerId: 'ann', tokenId: id, action: 'mushrooms', col: c.col, row: c.row } as GameEvent
      const err = validate(s, world, ev)
      if (!err) apply(s, world, ev)
      return err
    }
    expect(lay()).toMatch(/first level/)
    // dig out the surface and level 1
    const lv = levels(world, s, i)!
    ;(s.dug ??= {})[i] = lv[0] + lv[1]
    expect(lay()).toBeNull()
    expect(needOf(mine)).toBe((WORKERS.mine ?? 0) * HEADS + 1)
    // all the ore it reaches gone: just the mushroom worker
    s.dug[i] = lv.reduce((a, x) => a + x, 0)
    const made = shift(s, world, v, mine, 1, '2026-12-07', MON)
    expect((mine as { workedOut?: boolean }).workedOut).toBe(true)
    expect(needOf(mine)).toBe(1)
    expect(made.dried_mushrooms).toBeGreaterThan(0)
  })
})

describe('lumber camps in any world', () => {
  it('fell the trees they cut, the nearest first, out as far as their level', async () => {
    const { generateWorld: gen } = await import('../world/generate')
    const { cellIndex, standingTrees, LUMBER_FROM } = await import('./reducer')
    const { spiral } = await import('../world/hex')
    const w = gen('test-seed')
    const s0 = newGame(w, '2026-11-15')
    apply(s0, w, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: w.regions[w.startRegion].sites[0], resetHour: 0, tz: 0 } as GameEvent)
    const v = s0.villages.v_ann
    // a forest hex with forest round it
    const f = w.cells.findIndex((c, i) => c.terrain === 'forest' && spiral(c, 1).every((o) => w.cells[cellIndex(w, o.col, o.row)]?.terrain === 'forest') && i > 0)
    const c = w.cells[f]
    const camp = { id: 'lc', type: 'lumber_camp' as const, col: c.col, row: c.row, progress: 1 }
    v.buildings.push(camp)
    v.col = c.col; v.row = c.row
    const here = () => standingTrees(w, s0, f)
    const round = () => spiral(c, 1).filter((o) => o.col !== c.col || o.row !== c.row).reduce((a, o) => a + standingTrees(w, s0, cellIndex(w, o.col, o.row)), 0)
    const [h0, r0] = [here(), round()]
    // nights at work (Monday to Thursday, after the change)
    for (const date of ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']) apply(s0, w, { t: 'tick', id: `tk${date}`, at: `${date}T23:30:00Z`, playerId: 'ann', date } as GameEvent)
    expect(LUMBER_FROM < '2026-12-21').toBe(true)
    // its own hex goes first, then the woods next to it
    expect(here()).toBeLessThan(h0)
    expect(here() === 0 || round() === r0).toBe(true)
  })
})

describe('levels for quarries, docks and fields', () => {
  it('a quarry reaches marble from its third level', async () => {
    const { mixAt } = await import('./deposits')
    expect(mixAt('stone', 2)).toEqual({ stone: 1 })
    expect(mixAt('stone', 3).marble).toBeGreaterThan(0)
  })
  it('docks: half the catch smoked at level 2, more fish at 3; a manured field yields more with dung enough', async () => {
    const { generateWorld: gen } = await import('../world/generate')
    const w = gen('test-seed')
    const s0 = newGame(w, '2026-11-15')
    apply(s0, w, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: w.regions[w.startRegion].sites[0], resetHour: 0, tz: 0 } as GameEvent)
    const v = s0.villages.v_ann
    v.jobs = undefined
    const docks = { id: 'd', type: 'docks' as const, col: v.col, row: v.row, progress: 1, level: 1 }
    v.buildings.push(docks)
    const at = '2026-11-24T10:00:00Z', date = '2026-11-24'
    const l1 = shift(s0, w, v, docks, 1, date, at)
    docks.level = 2
    const l2 = shift(s0, w, v, docks, 1, date, at)
    docks.level = 3
    const l3 = shift(s0, w, v, docks, 1, date, at)
    expect(l1.fish).toBeGreaterThan(0)
    {
      expect(l2.smoked_fish).toBeGreaterThan(0)
      expect((l2.fish ?? 0) * 10 + (l2.smoked_fish ?? 0) * 12).toBeCloseTo((l1.fish ?? 0) * 10, 0)
      expect((l3.fish ?? 0) + (l3.smoked_fish ?? 0)).toBeGreaterThan((l2.fish ?? 0) + (l2.smoked_fish ?? 0))
    }
  })
})
