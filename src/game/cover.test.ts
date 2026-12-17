import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, foundingProblem, newGame } from './reducer'
import { CART_CARRY, HANDCART, HAY_BARN, bigWagons, holds, stow, weatherNight, GOBLIN_TAKE, RAIN_ROT } from './cover'
import type { Building, GameEvent, GameState } from './types'

const world = generateWorld('nomad-test')
const MON = '2026-12-07T10:00:00.000Z'
const start = world.nomad!.start
const setup = () => {
  const s = newGame(world, '2026-12-06')
  let site = start
  outer: for (let r = 0; r <= 10; r++) for (let dc = -r; dc <= r; dc++) {
    const x = { ...start, col: start.col + dc, row: start.row + r - Math.abs(dc) }
    if (!foundingProblem(s, world, x)) { site = x; break outer }
  }
  apply(s, world, { t: 'join', id: 'j', at: MON, playerId: 'ann', name: 'Ann', site, resetHour: 0, tz: 0 } as GameEvent)
  s.villages.v_ann.buildings = [] // just the hearth wagon (500 lb under canvas)
  return { s, v: s.villages.v_ann }
}
const add = (v: GameState['villages'][string], type: Building['type'], k = 0) => v.buildings.push({ id: `${type}${k}`, type, col: v.col, row: v.row, progress: 1 })
const all = () => true

describe('a camp\'s goods under canvas, in the open and on the ground', () => {
  it('puts what spoils in the rain under canvas first, and the cheapest for its weight on the ground', () => {
    const { v } = setup()
    v.goods = { hay: 1, stone: 1, flour: 10 } // 1000 lb of hay, 1000 of stone, 200 of flour; the hearth wagon covers 500
    const st = stow(v, all)
    expect(st.covered.flour).toBe(10)
    expect(st.covered.hay).toBeGreaterThan(0)
    expect(st.covered.stone).toBeUndefined()
    expect(st.ground.stone).toBe(1)
  })

  it('a cart carries 1,000 lb with a beast to pull it, 300 pushed by hand, and needs no yoke of oxen', () => {
    const { v } = setup()
    v.goods = { ox: bigWagons(v) * 2 }
    const before = holds(v).open
    add(v, 'cart')
    expect(holds(v).open - before).toBe(HANDCART)
    v.goods.donkey = 1
    expect(holds(v).open - before).toBe(CART_CARRY)
    expect(bigWagons(v)).toBe(1) // the hearth wagon: carts don't need a yoke
  })

  it('rain spoils what spoils in the open, and goblins nearby carry off what lies on the ground', () => {
    const { s, v } = setup()
    v.goods = { flour: 100, stone: 10 } // 2,000 lb of flour against 500 under canvas
    s.lairs = s.lairs.filter((l) => l.kind !== 'goblins')
    let w = weatherNight(s, v, all, MON)
    expect(w.rotted.flour).toBeCloseTo(75 * RAIN_ROT, 1)
    expect(w.stolen).toEqual({})
    s.lairs.push({ kind: 'goblins', col: v.col + 3, row: v.row, cleared: false } as GameState['lairs'][number])
    w = weatherNight(s, v, all, MON)
    expect(w.stolen.stone).toBeCloseTo(10 * GOBLIN_TAKE, 1)
  })

  it('a hay barn keeps hay dry while the camp is by it', () => {
    const { s, v } = setup()
    v.goods = { hay: 12, cloth: 1 }
    add(v, 'hay_barn')
    s.lairs = s.lairs.filter((l) => l.kind !== 'goblins')
    expect(stow(v, all).barn.hay).toBe(HAY_BARN)
    const w = weatherNight(s, v, all, MON)
    // the 2 loads past the barn: half a load under the hearth wagon's canvas, the rest in the rain
    expect(w.rotted.hay).toBeGreaterThan(0)
    expect(w.rotted.hay).toBeLessThan(0.6)
    // away from the barn, it all goes in the rain
    const away = weatherNight(s, v, () => false, MON)
    expect(away.rotted.hay).toBeGreaterThan(w.rotted.hay!)
  })
})
