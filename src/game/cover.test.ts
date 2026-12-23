import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, foundingProblem, newGame, validate } from './reducer'
import { CART_CARRY, HANDCART, HAY_BARN, bigWagons, holds, poisson, stow, weatherNight, GOBLIN_TAKE, RAIN_ROT } from './cover'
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

  it('puts the people\'s food under canvas before hay, even food that keeps in the rain', () => {
    const { v } = setup()
    v.goods = { hay: 1, cured_meat: 100, cheese: 100 } // 1000 lb of hay, 120 of cured meat, 160 of cheese
    const st = stow(v, all)
    expect(st.covered.cured_meat).toBe(100)
    expect(st.covered.cheese).toBe(100)
    expect(st.covered.hay).toBeCloseTo(0.22, 2)
    expect(st.ground.hay).toBeCloseTo(0.78, 2)
  })

  it('follows the player\'s filters: a place keeps out what is switched off there, and it goes on to the next', () => {
    const { s, v } = setup()
    v.goods = { hay: 1, cured_meat: 100, cheese: 100, stone: 1 }
    add(v, 'cart') // 300 lb in the open, pushed by hand
    const stowing = (plan: object, id: string) => ({ t: 'stowing', id, at: MON, playerId: 'ann', plan }) as GameEvent
    // cheese out of the canvas and the carts: on the ground; hay out of the canvas: in the cart, then on the ground
    expect(validate(s, world, stowing({ covered: ['cheese', 'hay'], open: ['cheese'] }, 'x'))).toBeNull()
    apply(s, world, stowing({ covered: ['cheese', 'hay'], open: ['cheese'] }, 'x'))
    let st = stow(v, all)
    expect(st.ground.cheese).toBe(100)
    expect(st.covered.cheese).toBeUndefined()
    expect(st.covered.hay).toBeUndefined()
    expect(st.covered.stone).toBeGreaterThan(0) // the room the hay and cheese left
    expect((st.open.hay ?? 0) + (st.ground.hay ?? 0)).toBe(1)
    // the ground takes anything, and a good is listed once
    expect(validate(s, world, stowing({ ground: ['hay'] }, 'y'))).toMatch(/No such place/)
    expect(validate(s, world, stowing({ open: ['hay', 'hay'] }, 'y'))).toMatch(/twice/)
    // no filters: the usual rule again
    apply(s, world, stowing({}, 'z'))
    expect(v.stowing).toBeUndefined()
    st = stow(v, all)
    expect(st.covered.cheese).toBe(100)
  })

  it('keeps finished goods only in the chests (400 lb in the hearth wagon, 800 in a living wagon): past that they lie out', () => {
    const { v } = setup()
    v.goods = { anvil: 4, scythe: 10, grain: 5 } // 600 lb of anvils, 60 of scythes: more than the hearth wagon's chest
    let st = stow(v, all)
    expect(st.chest.scythe).toBe(10) // the dearest for their weight first
    expect(st.covered.anvil).toBeUndefined() // not in with the freight, though there's room under canvas
    expect(st.covered.grain).toBe(5)
    expect((st.ground.anvil ?? 0) + (st.open.anvil ?? 0)).toBeGreaterThan(0)
    add(v, 'living_wagon')
    st = stow(v, all)
    expect(st.chest.anvil).toBe(4)
    expect(st.ground.anvil).toBeUndefined()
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

describe('goblins and the animals', () => {
  it('a Poisson draw averages its mean', () => {
    let x = 12345
    const u = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648 }
    let sum = 0
    for (let k = 0; k < 20000; k++) sum += poisson(0.1, u)
    expect(sum / 20000).toBeGreaterThan(0.08)
    expect(sum / 20000).toBeLessThan(0.12)
  })

  it('goblins nearby drive off about one animal in ten nights', () => {
    const { s, v } = setup()
    s.lairs = s.lairs.filter((l) => l.kind !== 'goblins')
    s.lairs.push({ kind: 'goblins', col: v.col + 3, row: v.row, cleared: false } as GameState['lairs'][number])
    v.goods = { ox: 500, donkey: 500 }
    let gone = 0
    for (let d = 0; d < 400; d++) {
      const w = weatherNight(s, v, all, new Date(Date.parse(MON) + d * 86_400_000).toISOString())
      gone += (w.stolen.ox ?? 0) + (w.stolen.donkey ?? 0)
    }
    expect(gone).toBeGreaterThan(20)
    expect(gone).toBeLessThan(65)
    expect(v.goods.ox! + v.goods.donkey!).toBe(1000 - gone)
  })
})

describe('the barn', () => {
  it('keeps other rain-spoilers dry after the hay, and shelters oxen and donkeys from goblins', () => {
    const { s, v } = setup()
    add(v, 'hay_barn')
    v.goods = { hay: 4, flour: 100 } // 4 loads of hay and 2,000 lb of flour: all in the barn
    const st = stow(v, all)
    expect(st.barn).toMatchObject({ hay: 4, flour: 100 })
    s.lairs = s.lairs.filter((l) => l.kind !== 'goblins')
    s.lairs.push({ kind: 'goblins', col: v.col + 3, row: v.row, cleared: false } as GameState['lairs'][number])
    v.goods = { ox: 5, donkey: 3 }
    for (let d = 0; d < 300; d++) weatherNight(s, v, all, new Date(Date.parse(MON) + d * 86_400_000).toISOString())
    expect(v.goods).toMatchObject({ ox: 5, donkey: 3 })
  })
})
