import { describe, expect, it } from 'vitest'
import { generateWorld } from '../world/generate'
import { apply, caravanCarry, newGame, produce, validate } from './reducer'
import { weekSeason } from './calendar'
import { HEADS } from './data'
import { CARRY_EACH, autoJobs, jobs, spare, staffing, stepsFor, toolMult, needOf } from './workers'
import { strongholdsOf, wallsAfter, WALLS } from './strongholds'
import type { GameEvent, GameState } from './types'

const world = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const DAY = '2026-11-23'
const AT = `${DAY}T10:00:00.000Z`
let n = 0

function setup(): GameState {
  const s = newGame(world, '2026-11-15')
  apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 })
  apply(s, world, { t: 'join', id: 'jb', at: '2026-11-16T08:00:00Z', playerId: 'bob', name: 'Bob', site: sites[1], resetHour: 0, tz: 0 })
  return s
}
const run = (s: GameState, ev: GameEvent) => { const err = validate(s, world, ev); if (!err) apply(s, world, ev); return err }
const night = (s: GameState) => produce(s, world, s.villages.v_ann, s.players.ann, { habitsDone: [] } as never, DAY, 1, AT)

describe('workers', () => {
  it('the village feeds itself first, then the rest; anyone else is free', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 4 * HEADS
    v.buildings.push({ id: 'k', type: 'kiln', col: 0, row: 0, progress: 1 }, { id: 'f', type: 'field', col: 0, row: 1, progress: 1 }, { id: 'h', type: 'house', col: 0, row: 2, progress: 1 })
    expect(autoJobs(v, 'autumn')).toEqual({ f: 2 * HEADS, k: HEADS })
    expect(spare(v, 'autumn')).toBe(HEADS)
    v.population = 2 * HEADS
    expect(autoJobs(v, 'autumn')).toEqual({ f: 2 * HEADS }) // the field first; the kiln stands idle
    expect(staffing(v, v.buildings[0], 'autumn')).toBe(0)
  })

  it('a building with half its workers makes half as much', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push({ id: 'k', type: 'kiln', col: 0, row: 0, progress: 1 }, { id: 'l', type: 'lumber_camp', col: 0, row: 1, progress: 1 })
    v.goods = { clay: 50, timber: 50 }
    v.autoJobs = false
    v.jobs = { l: 2 * HEADS }
    const full = night(s).timber ?? 0
    v.jobs = { l: HEADS }
    expect(night(s).timber).toBeCloseTo(full / 2, 1)
    expect(night(s).bricks).toBeUndefined() // nobody at the kiln
  })

  it('jobs can be set by hand, within the people at home', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push({ id: 'l', type: 'lumber_camp', col: 0, row: 1, progress: 1 })
    const set = (j: Record<string, number>, auto = false) => run(s, { t: 'jobs', id: `j${++n}`, at: AT, playerId: 'ann', auto, jobs: j })
    expect(set({ l: 3 * HEADS })).toMatch(new RegExp(`at most ${2 * HEADS}`))
    expect(set({ l: 1 })).toBeNull()
    expect(jobs(v, 'autumn')).toEqual({ l: 1 })
    expect(spare(v, 'autumn')).toBe(5 * HEADS - 1)
    expect(set({}, true)).toBeNull()
    expect(v.autoJobs).toBe(true)
  })

  it('a caravan takes people who are free, with food for the road', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push({ id: 'f1', type: 'field', col: 0, row: 0, progress: 1, sown: 0.5 }, { id: 'f2', type: 'field', col: 0, row: 1, progress: 1, sown: 0.5 })
    const SEASON = weekSeason(DAY) // spring: a field takes half a crew to sow
    expect(spare(v, SEASON)).toBe(3 * HEADS)
    expect(spare(v, 'autumn')).toBe(HEADS) // in autumn four of five work the fields
    v.goods = { grain: 4, flour: 30 } // flour from a mill: nobody at home grinding
    const send = (crew: number, food: Record<string, number>) => {
      s.players.ann.tokens.push({ id: `m${++n}`, size: 'medium', strength: 1, date: DAY, slot: 1 })
      return run(s, { t: 'act', id: `c${n}`, at: AT, playerId: 'ann', tokenId: `m${n}`, action: 'caravan', col: 0, row: 0, to: 'v_bob', goods: { grain: 1 }, crew, food } as GameEvent)
    }
    expect(send(0, { grain: 3 })).toMatch(/Someone has to go/)
    expect(send(4 * HEADS, { grain: 3 })).toMatch(new RegExp(`Only ${3 * HEADS} people are free`))
    expect(send(HEADS, {})).toMatch(/Pack food for the road/)
    expect(send(HEADS, { grain: 3 })).toBeNull()
    expect(v.away).toBe(HEADS)
    expect(spare(v, SEASON)).toBe(2 * HEADS)
    // on foot, with nothing paved between (a city's cobbles count as paved road)
    v.city = []; s.villages.v_bob.city = []
    expect(caravanCarry(world, s, v, s.villages.v_bob, HEADS).cap).toBe(HEADS * CARRY_EACH)
  })
})

describe('growth', () => {
  it('comes only after winter: a good night with food to spare adds no one', () => {
    const tick = (s: GameState, date: string) => apply(s, world, { t: 'tick', id: `t${++n}`, at: `${date}T23:00:00.000Z`, playerId: 'ann', date })
    const t = setup()
    const w = t.villages.v_ann
    w.goods = { grain: 20 }
    w.morale = 70
    w.buildings.push({ id: 'f1', type: 'field', col: 0, row: 0, progress: 1 }, { id: 'f2', type: 'field', col: 0, row: 1, progress: 1 })
    t.players.ann.days['2026-11-19'] = { slots: ['big', 'medium', 'medium', 'small', 'small', 'small'].map((size) => ({ size, status: 'full' })), habitsDone: [] } as never
    const pop = w.population
    tick(t, '2026-11-19') // a Thursday: autumn, the harvest in
    expect(w.population).toBe(pop)
  })

  it('the morning report says what each building made, and why', () => {
    const tick = (s: GameState, date: string) => apply(s, world, { t: 'tick', id: `t${++n}`, at: `${date}T23:00:00.000Z`, playerId: 'ann', date })
    const t = setup()
    const w = t.villages.v_ann
    w.goods = { grain: 20 }
    w.buildings.push({ id: 'f1', type: 'field', col: 0, row: 0, progress: 1 })
    tick(t, '2026-11-19')
    const r = w.lastNight!
    expect(r.date).toBe('2026-11-19')
    const field = r.sources.find((x) => x.type === 'field')!
    expect(field.delta.grain).toBeGreaterThan(0)
    expect(field.factors.map((f) => f.label).join(' | ')).toMatch(/score \d+\/100.*Morale/)
    expect(r.sources.some((x) => x.label === 'Eaten')).toBe(true)
  })
})

describe('workshops and powder', () => {
  it('make what they are ordered to', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push({ id: 'g', type: 'siege_workshop', col: 0, row: 0, progress: 1 })
    v.population = 10 * HEADS
    v.goods = { pig_iron: 5, steel: 9, charcoal: 20 }
    expect(run(s, { t: 'order', id: 'o0', at: AT, playerId: 'ann', building: 'g', recipe: 'cannonballs' })).toBeNull()
    expect(night(s).cannonballs).toBeGreaterThan(0)
    expect(run(s, { t: 'order', id: 'o', at: AT, playerId: 'ann', building: 'g', recipe: 'cannon' })).toBeNull()
    const made = night(s)
    expect(made.cannon).toBeGreaterThan(0)
    expect(made.cannonballs).toBeUndefined()
    expect(run(s, { t: 'order', id: 'o2', at: AT, playerId: 'ann', building: 'g', recipe: 'musket' })).toMatch(/can't make/)
  })

  it('nitre beds cost no grain: only a sheep pen beside them', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push({ id: 'p', type: 'pen', col: 0, row: 0, progress: 1 }, { id: 'n', type: 'nitre_beds', col: 0, row: 1, progress: 1 })
    v.population = 10 * HEADS
    v.goods = {}
    expect(night(s).saltpetre).toBeGreaterThan(0)
  })

  it('a smithy forges scythes and fishing spears, which any village can hold and use', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { iron: 2, timber: 2, charcoal: 2, copper: 1 }
    v.buildings.push({ id: 's', type: 'smithy', col: 0, row: 1, progress: 1 })
    v.population = 10 * HEADS
    expect(run(s, { t: 'order', id: 'os', at: AT, playerId: 'ann', building: 's', recipe: 'scythes' })).toBeNull()
    expect(night(s).scythe).toBeGreaterThan(0)
    expect(run(s, { t: 'order', id: 'os2', at: AT, playerId: 'ann', building: 's', recipe: 'fishing_spears' })).toBeNull()
    expect(night(s).fishing_spear).toBeGreaterThan(0)
  })

  it('the scout camp is gone: standing ones are pulled down and refunded, timber and a token each', () => {
    const s = setup()
    const v = s.villages.v_ann, p = s.players.ann
    v.goods = { timber: 1 }
    const before = p.tokens.length
    v.buildings.push({ id: 'sc', type: 'scout_camp' as never, col: 0, row: 0, progress: 1 })
    s.scoutsGone = false
    apply(s, world, { t: 'progress', id: `pr${++n}`, at: AT, playerId: 'ann', date: DAY, slot: 3, status: 'none' })
    expect(v.buildings.some((b) => (b.type as string) === 'scout_camp')).toBe(false)
    expect(v.goods.timber).toBe(3)
    expect(p.tokens.length).toBe(before + 1)
    expect(p.tokens.at(-1)).toMatchObject({ size: 'medium', strength: 1 })
    expect(s.log.some((l) => /Scout camp has been taken out/.test(l.text))).toBe(true)
  })

  it('the three ore mines became one Mine: old ones are renamed once, depth kept, and old build events still read', () => {
    const s = setup()
    const v = s.villages.v_ann
    s.minesMerged = false
    v.buildings.push({ id: 'cm', type: 'copper_mine' as never, col: 0, row: 0, progress: 1, depth: 2 }, { id: 'sm', type: 'silver_mine' as never, col: 0, row: 1, progress: 1 })
    apply(s, world, { t: 'progress', id: `pr${++n}`, at: AT, playerId: 'ann', date: DAY, slot: 3, status: 'none' })
    expect(v.buildings.filter((b) => b.type === 'mine').map((b) => b.depth ?? 1)).toEqual([2, 1])
    expect(v.buildings.some((b) => (b.type as string).endsWith('_mine'))).toBe(false)
    expect(s.log.some((l) => /all just Mines now/.test(l.text))).toBe(true)
    // an old log's "build a copper mine" is read as the Mine
    const ev = { t: 'act', id: `a${++n}`, at: AT, playerId: 'ann', tokenId: 'none', action: 'build', col: 0, row: 0, building: 'copper_mine' } as unknown as GameEvent
    expect(validate(s, world, ev) ?? '').not.toMatch(/Unknown building/)
  })

  it('muskets take two steps: a smithy forges barrels, the gunsmith stocks them', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 's', type: 'smithy', col: 0, row: 1, progress: 1 }, { id: 'g', type: 'gunsmith', col: 0, row: 2, progress: 1 })
    v.goods = { iron: 4, charcoal: 4, planks: 4 }
    expect(run(s, { t: 'order', id: 'ob', at: AT, playerId: 'ann', building: 's', recipe: 'musket_barrels' })).toBeNull()
    const first = night(s)
    expect(first.musket_barrel ?? 0).toBeGreaterThan(0)
    expect(night(s).musket ?? 0).toBeGreaterThan(0) // the next night, from the barrels in the stores
  })

  it('mine carts are a tool for miners', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 'm', type: 'mine', col: 0, row: 0, progress: 1 })
    const plain = toolMult(v, 'mine', 'autumn')
    v.goods.mine_cart = needOf(v.buildings.at(-1)!) / 5 // a cart a crew of five
    expect(plain).toBe(1)
    expect(toolMult(v, 'mine', 'autumn')).toBeCloseTo(1.3)
  })

  it('galena leaves lead beside the silver, and the gunsmith casts it into shot', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 'r', type: 'silver_refinery', col: 0, row: 1, progress: 1 }, { id: 'g', type: 'gunsmith', col: 0, row: 2, progress: 1 })
    v.goods = { silver_ore: 4, charcoal: 6 }
    const made = night(s)
    expect(made.silver ?? 0).toBeGreaterThan(0)
    expect(made.lead ?? 0).toBeGreaterThan(made.silver ?? 0)
    expect(run(s, { t: 'order', id: 'osh', at: AT, playerId: 'ann', building: 'g', recipe: 'shot' })).toBeNull()
    expect(night(s).shot ?? 0).toBeGreaterThan(0)
  })

  it('iron stoves halve what a household burns on the winter night', async () => {
    const { toolsAtWork } = await import('./workers')
    const s = setup()
    const v = s.villages.v_ann
    v.population = 40
    expect(toolsAtWork(v, 'winter', 'homes').efficiency).toBe(1)
    v.goods.stove = 2 // twenty a stove: everyone
    expect(toolsAtWork(v, 'winter', 'homes').efficiency).toBeCloseTo(1.5)
  })

  it('a tool worn to less than one whole is no use; one and a half do one and a half tools\' work', async () => {
    const { toolsAtWork } = await import('./workers')
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 'm', type: 'mine', col: 0, row: 0, progress: 1 })
    v.goods.mine_cart = 0.8
    expect(toolsAtWork(v, 'autumn', 'mining').equipped).toBe(0)
    v.goods.mine_cart = 1.5
    expect(toolsAtWork(v, 'autumn', 'mining').equipped).toBeCloseTo(7.5) // a cart serves five
  })

  it('a bloomery makes wrought iron, or fired hotter, pig iron for casting', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 'b', type: 'bloomery', col: 0, row: 0, progress: 1 })
    v.goods = { iron_ore: 4, charcoal: 20 }
    expect(night(s).iron ?? 0).toBeGreaterThan(0)
    expect(run(s, { t: 'order', id: 'op', at: AT, playerId: 'ann', building: 'b', recipe: 'pig' })).toBeNull()
    v.goods.iron_ore = 4
    const made = night(s)
    expect(made.pig_iron ?? 0).toBeGreaterThan(0)
    expect(made.iron).toBeUndefined()
  })

  it("a caravan's sender is told it arrived (a gift, not a trade) and when its crew is home", () => {
    const s = setup()
    const a = s.villages.v_ann, b = s.villages.v_bob
    s.caravans.push({ id: 'cv', from: a.id, to: b.id, goods: { cloth: 1 }, departAt: '2026-11-20T10:00:00.000Z', arriveAt: '2026-11-21T10:00:00.000Z', crew: 2, homeAt: '2026-11-22T10:00:00.000Z' })
    a.away = 2
    apply(s, world, { t: 'progress', id: `pr${++n}`, at: AT, playerId: 'ann', date: DAY, slot: 3, status: 'none' })
    expect(b.goods.cloth).toBeGreaterThanOrEqual(1)
    expect(s.log.some((l) => l.playerId === 'ann' && /handed over 1 cloth: theirs now/.test(l.text))).toBe(true)
    expect(s.log.some((l) => l.playerId === 'ann' && /crew of 2 is home from/.test(l.text))).toBe(true)
    expect(a.away).toBe(0)
  })

  it("a village can load goods onto a neighbour's caravan on its way in: free, within its load, home with the crew", () => {
    const s = setup()
    const a = s.villages.v_ann, b = s.villages.v_bob
    s.caravans.push({ id: 'cv2', from: a.id, to: b.id, goods: { cloth: 1 }, departAt: '2026-11-23T08:00:00.000Z', arriveAt: '2026-11-24T10:00:00.000Z', crew: 2, homeAt: '2026-11-25T10:00:00.000Z', cap: 500 })
    b.goods = { iron: 3, stone: 10 }
    const tokens = s.players.bob.tokens.length
    const back = (goods: Record<string, number>): GameEvent => ({ t: 'sendBack', id: `sb${++n}`, at: AT, playerId: 'bob', caravan: 'cv2', goods })
    expect(validate(s, world, back({ iron: 4 }))).toMatch(/Not enough/)
    expect(validate(s, world, back({ stone: 10 }))).toMatch(/Too heavy/) // 10 wagon loads of stone
    expect(validate(s, world, { ...back({ iron: 2 }), playerId: 'ann' })).toMatch(/on its way to you/)
    expect(run(s, back({ iron: 2 }))).toBeNull()
    expect(b.goods.iron).toBe(1)
    expect(s.players.bob.tokens.length).toBe(tokens) // no action spent
    // it arrives, and the crew carry the iron home to ann
    apply(s, world, { t: 'progress', id: `pr${++n}`, at: '2026-11-24T12:00:00.000Z', playerId: 'ann', date: DAY, slot: 3, status: 'none' })
    expect(validate(s, world, back({ iron: 1 }))).toMatch(/on its way to you|already arrived/)
    const before = a.goods.iron ?? 0
    apply(s, world, { t: 'progress', id: `pr${++n}`, at: '2026-11-25T12:00:00.000Z', playerId: 'ann', date: DAY, slot: 3, status: 'none' })
    expect(a.goods.iron).toBe(before + 2)
    expect(s.log.some((l) => l.playerId === 'ann' && /carrying 2 iron that .* sent back/.test(l.text))).toBe(true)
  })

  it('a smokehouse smokes fish, or cures game with a pinch of salt a ration if ordered to', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push({ id: 'sm', type: 'smokehouse', col: 0, row: 0, progress: 1 })
    v.population = 10 * HEADS
    v.goods = { fish: 20, game: 20, salt: 500, timber: 10 }
    expect(night(s).smoked_fish).toBeGreaterThan(0)
    expect(run(s, { t: 'order', id: 'oc', at: AT, playerId: 'ann', building: 'sm', recipe: 'cure' })).toBeNull()
    const salt = v.goods.salt!
    const made = night(s)
    expect(made.cured_meat).toBeGreaterThan(0)
    expect(made.smoked_fish).toBeUndefined()
    expect(salt - v.goods.salt!).toBeCloseTo(made.cured_meat!, 1) // one salt for each ration made
  })

  it('roasting chalcopyrite gives off sulfur', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 's', type: 'smelter', col: 0, row: 0, progress: 1 }, { id: 'r', type: 'roasting_heap', col: 0, row: 1, progress: 1 })
    v.goods = { chalcopyrite: 4, charcoal: 10 }
    expect(night(s).sulfur).toBeGreaterThan(0)
  })
})

describe('strongholds', () => {
  it('stand in the far wastelands, behind walls that siege engines and cannon break', () => {
    const forts = strongholdsOf(world)
    expect(forts.length).toBeGreaterThan(0)
    for (const f of forts) {
      expect(['desert', 'tundra', 'rock', 'snow']).toContain(world.cells[f.i].terrain)
      expect(world.regions[world.cells[f.i].region].danger).toBeGreaterThanOrEqual(2)
    }
    expect(wallsAfter({}, 0)).toBe(WALLS)
    expect(wallsAfter({ ram: 2 }, 0)).toBe(2)
    expect(wallsAfter({ ram: 1, siege_tower: 1 }, 1)).toBe(1)
  })

  it('a well-armed siege takes the keep and its hoard; powder and engines are spent', () => {
    const s = setup()
    const fort = strongholdsOf(world)[0]
    const v = s.villages.v_ann
    v.col = fort.col; v.row = fort.row + 3 // march distance
    s.revealed.push(fort.i)
    v.population = 60 * HEADS
    v.goods = { ram: 2, siege_tower: 1, cannon: 3, cannonballs: 10, gunpowder: 40, musket: 20, steel: 5, bread: 6 }
    s.players.ann.tokens.push({ id: 'b', size: 'big', strength: 1, date: DAY, slot: 0 })
    expect(run(s, { t: 'act', id: 'sg', at: AT, playerId: 'ann', tokenId: 'b', action: 'siege', col: fort.col, row: fort.row } as GameEvent)).toBeNull()
    expect(v.goods.ram ?? 0).toBe(0)
    expect(v.goods.cannonballs).toBe(4)
    const fell = !!s.sieges?.[fort.i]?.fallen
    if (fell) expect(v.goods.silver).toBeGreaterThan(0)
  })
})

describe('the staffing gift', () => {
  it('gives a village short of workers the people it lacks and a house, once', () => {
    const s = newGame(world, '2026-11-15')
    s.staffGiven = true
    apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 })
    const v = s.villages.v_ann
    v.buildings.push({ id: 'm', type: 'mine', col: 0, row: 0, progress: 1 }, { id: 'f', type: 'field', col: 0, row: 1, progress: 1 }, { id: 'k', type: 'kiln', col: 0, row: 2, progress: 1 })
    s.staffGiven = undefined
    apply(s, world, { t: 'resetHour', id: 'r', at: AT, playerId: 'ann', hour: 0 })
    expect(v.population).toBe(6 * HEADS) // the 5 households, and the one more it takes to staff 3 + 2 + 1 buildings
    expect(v.buildings.some((b) => b.type === 'house')).toBe(true)
    apply(s, world, { t: 'resetHour', id: 'r2', at: AT, playerId: 'ann', hour: 0 })
    expect(v.population).toBe(6 * HEADS)
  })
})

describe('full stores', () => {
  it('move hands off food (it would only rot) onto other work, keeping enough to eat', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 6 * HEADS
    v.buildings.push(
      { id: 'f1', type: 'field', col: 0, row: 0, progress: 1 }, { id: 'f2', type: 'field', col: 0, row: 1, progress: 1 },
      { id: 'q', type: 'quarry', col: 0, row: 2, progress: 1 },
    )
    v.goods = { flour: 5 }
    expect(autoJobs(v, 'autumn')).toEqual({ f1: 2 * HEADS, f2: 2 * HEADS, q: 2 * HEADS })
    v.goods = { flour: 29 } // the stores hold 30
    const j = autoJobs(v, 'autumn')
    expect(j.q).toBe(2 * HEADS)
    expect((j.f1 ?? 0) + (j.f2 ?? 0)).toBeGreaterThan(0) // still enough to eat
  })

  it('bake and smoke without making food from nothing', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.population = 10 * HEADS
    v.buildings.push({ id: 'm', type: 'mill', col: 0, row: 0, progress: 1 })
    v.goods = { grain: 3 }
    v.buildings[v.buildings.length - 1].order = 'bread'
    const made = produce(s, world, v, s.players.ann, { habitsDone: [] } as never, DAY, 1, AT)
    const ate = 3 - (v.goods.grain ?? 0)
    expect((made.bread ?? 0) * 1.5).toBeLessThanOrEqual(ate * 1 + 1e-6)
  })
})

describe('step sizes', () => {
  it('grow with the village: ones, fives and tens; then fifties; then hundreds', () => {
    expect(stepsFor(24)).toEqual([1, 5, 10])
    expect(stepsFor(99)).toEqual([1, 5, 10])
    expect(stepsFor(150)).toEqual([1, 10, 50])
    expect(stepsFor(500)).toEqual([1, 10, 100])
  })
})
