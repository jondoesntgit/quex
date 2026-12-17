import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { spiral } from '../world/hex'
import { apply, cellIndex, LIVESTOCK_FROM, newGame, upgradeState, validate } from './reducer'
import { heads } from './herds'
import { barterProblem, merchants } from './market'
import { breed, HAYLOFT_HOLDS, STABLE_HOLDS } from './livestock'
import type { GameEvent, GameState } from './types'

const world = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const DAY = '2026-12-17'
const AT = `${DAY}T10:00:00.000Z`
let n = 0

function setup(): GameState {
  const s = newGame(world, '2026-11-15')
  apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 })
  return s
}
function build(s: GameState, building: string) {
  const v = s.villages.v_ann
  v.goods = { ...v.goods, timber: 50, stone: 50, planks: 50 }
  const c = spiral(v, 3).map((o) => world.cells[cellIndex(world, o.col, o.row)])
    .find((x) => x && x.tier > 0 && !x.feature && ['grass', 'meadow', 'savannah', 'hills'].includes(x.terrain) && !v.buildings.some((b) => b.col === x.col && b.row === x.row) && (x.col !== v.col || x.row !== v.row))!
  const id = `t${++n}`
  s.players.ann.tokens.push({ id, size: 'medium', strength: 1, date: DAY, slot: 0 })
  const ev = { t: 'act', id: `a${n}`, at: AT, playerId: 'ann', tokenId: id, action: 'build', col: c.col, row: c.row, building } as GameEvent
  const err = validate(s, world, ev)
  if (!err) apply(s, world, ev)
  return err ?? v.buildings[v.buildings.length - 1]
}

describe('livestock', () => {
  it('a sheep pen built now starts empty; an older one keeps the flock it was given', () => {
    const s = setup()
    const pen = build(s, 'pen')
    if (typeof pen === 'string') throw new Error(pen)
    expect(heads(pen)).toBe(0)
    expect(heads({ ...pen, herd: undefined })).toBe(6)
  })

  it('turns each stable\'s mules into donkeys (and a cart shed\'s carts into oxen) once', () => {
    const s = setup()
    delete s.livestock
    const v = s.villages.v_ann
    v.buildings.push({ id: 'st', type: 'stable', col: 0, row: 0, progress: 1 }, { id: 'cs', type: 'cart_shed', col: 0, row: 1, progress: 1 })
    upgradeState(s, world, '2026-12-01T00:00:00Z') // before the change: nothing
    expect(v.goods.donkey).toBeUndefined()
    upgradeState(s, world, LIVESTOCK_FROM)
    upgradeState(s, world, LIVESTOCK_FROM)
    expect(v.goods).toMatchObject({ donkey: 10, ox: 4 })
  })

  it('breeds oxen and donkeys in spring, as far as the stables have room', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods.ox = 8; v.goods.donkey = 10
    expect(breed(v, 100)).toEqual({ ox: 2, donkey: 2 })
    expect(breed(v, 1).ox + breed(v, 0).donkey).toBeLessThanOrEqual(1)
    // one of a kind doesn't breed
    const w = s.villages.v_ann
    w.goods = { ox: 1, donkey: 1 }
    expect(breed(w, 100)).toEqual({ ox: 0, donkey: 0 })
  })

  it('herders sell oxen and donkeys only to a village with a stable that has room', () => {
    const s = setup()
    const v = s.villages.v_ann
    const herders = merchants(world, s, v, DAY).find((m) => m.kind === 'herder')!
    expect(herders).toBeTruthy()
    expect(herders.wares.donkey).toBeGreaterThan(0)
    v.goods.copper = 500
    const buy = { merchant: 'herder' as const, give: { copper: 10 }, take: { donkey: 1 } }
    expect(barterProblem(world, s, v, DAY, buy)).toMatch(/stable first/)
    v.buildings.push({ id: 'st', type: 'stable', col: 0, row: 0, progress: 1 })
    expect(barterProblem(world, s, v, DAY, buy)).toBeNull()
    v.goods.ox = STABLE_HOLDS
    expect(barterProblem(world, s, v, DAY, buy)).toMatch(/room for 0 more/)
    // a hayloft (level 2) makes room for 24
    v.buildings.find((b) => b.id === 'st')!.level = 2
    expect(barterProblem(world, s, v, DAY, buy)).toBeNull()
    v.goods.ox = HAYLOFT_HOLDS
    expect(barterProblem(world, s, v, DAY, buy)).toMatch(/room for 0 more/)
  })
})

describe('dogs', async () => {
  const { feedDogs, dogJobs, whelp, fedDogs, HOUNDS } = await import('./livestock')
  it('eat only what is left once everyone has eaten, and never grain', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { dog: 4, grain: 100, game: 0.1 } // 1 ration of game for 2 rations of dog food
    feedDogs(v, false)
    expect(v.goods.grain).toBe(100)
    expect(v.dogsFed).toBe(0.5)
    expect(fedDogs(v)).toBe(2)
    // the people went short: the dogs go hungry
    v.goods.game = 10
    feedDogs(v, true)
    expect(v.goods.game).toBe(10)
    expect(fedDogs(v)).toBe(0)
  })
  it('work as hounds, then sheepdogs, then on watch; and have pups in spring as far as there are people', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { dog: 5 }
    v.buildings.push({ id: 'h', type: 'hunting_lodge', col: 0, row: 0, progress: 1 }, { id: 'p', type: 'pen', col: 0, row: 1, progress: 1 })
    expect(dogJobs(v)).toEqual({ hounds: { h: HOUNDS }, sheepdogs: { p: 1 }, watch: 5 - HOUNDS - 1 })
    expect(whelp(v, 24)).toBe(1) // 24 people keep 6 dogs
    expect(whelp(v, 8)).toBe(0)
  })
})

describe('dung', async () => {
  const { dungShare, dungOf, dungNeed } = await import('./livestock')
  it('goes as far as the animals give it, and slows the nitre and mushroom beds alike', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push({ id: 'n', type: 'nitre_beds', col: 0, row: 0, progress: 1 }, { id: 'm', type: 'mine', col: 0, row: 1, progress: 1, beds: true })
    v.goods = { ox: 2 }
    expect(dungNeed(v)).toBe(26)
    expect(dungOf(v, 7)).toBe(13)
    expect(dungShare(v, 7)).toBe(0.5)
    expect(dungShare(v, 40)).toBe(1)
  })
})

describe('stable hands', async () => {
  const { settleStables } = await import('./livestock')
  const { needOf } = await import('./workers')
  it('one to every eight oxen and donkeys a stable keeps', () => {
    const s = setup()
    const v = s.villages.v_ann
    const a = { id: 'a', type: 'stable' as const, col: 0, row: 0, progress: 1 }, b = { id: 'b', type: 'stable' as const, col: 0, row: 1, progress: 1 }
    v.buildings.push(a, b)
    v.goods = { ox: 12, donkey: 8 }
    settleStables(v)
    expect([a, b].map((x) => needOf(x))).toEqual([2, 1]) // 16 and 4
    v.goods = {}
    settleStables(v)
    expect(needOf(a)).toBe(0)
  })
})
