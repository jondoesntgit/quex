import { describe, expect, it } from 'vitest'
import { distance as distanceOf } from '../world/hex'
import { generateWorld } from '../world/generate'
import { BUILDINGS, HEADS } from './data'
import { line } from '../world/hex'
import { FREE, HEX_MINUTES, MORALE_MAX, apply, caravanMinutes, cellIndex, homeNetwork, inTerritory, newGame, roadReach, scoutRadius, scoutsNew, tonight, validate } from './reducer'
import { neighbours } from '../world/hex'
import type { Building, GameEvent, GameState } from './types'
import { landAt, territoryCells } from './reducer'
import { hasTrees } from '../world/land'
import { heads, rehome } from './herds'
import { outcome } from './preview'

const world = generateWorld('test-seed')
const sites = world.regions[world.startRegion].sites
const DAY = '2026-11-23'
const AT = `${DAY}T10:00:00.000Z`
let n = 0

function setup(): GameState {
  const s = newGame(world, '2026-11-15')
  apply(s, world, { t: 'join', id: 'ja', at: '2026-11-16T08:00:00Z', playerId: 'ann', name: 'Ann', site: sites[0], resetHour: 0, tz: 0 })
  apply(s, world, { t: 'join', id: 'jb', at: '2026-11-16T08:00:00Z', playerId: 'bob', name: 'Bob', site: sites.find((x) => distanceOf(x, sites[0]) >= 10) ?? sites[1], resetHour: 0, tz: 0 })
  return s
}
const tok = (s: GameState, size: 'big' | 'medium' | 'small', strength = 1) => {
  const id = `t${++n}`
  s.players.ann.tokens.push({ id, size, strength, date: DAY, slot: 0 })
  return id
}
const run = (s: GameState, ev: GameEvent) => { const err = validate(s, world, ev); if (!err) apply(s, world, ev); return err }

describe('splitting actions', () => {
  it('big into medium and small, medium into two small, never a half or a small', () => {
    const s = setup()
    const big = tok(s, 'big')
    expect(run(s, { t: 'split', id: 's1', at: AT, playerId: 'ann', tokenId: big })).toBeNull()
    expect(s.players.ann.tokens.map((t) => t.size).sort()).toEqual(['medium', 'small'])
    const med = s.players.ann.tokens.find((t) => t.size === 'medium')!.id
    run(s, { t: 'split', id: 's2', at: AT, playerId: 'ann', tokenId: med })
    expect(s.players.ann.tokens.map((t) => t.size)).toEqual(['small', 'small', 'small'])
    expect(run(s, { t: 'split', id: 's3', at: AT, playerId: 'ann', tokenId: s.players.ann.tokens[0].id })).toMatch(/small/)
    const half = tok(s, 'big', 0.5)
    expect(run(s, { t: 'split', id: 's4', at: AT, playerId: 'ann', tokenId: half })).toMatch(/half-done/)
  })
  it('two half-done tasks merged into a whole action split like one', () => {
    const s = setup()
    const a = tok(s, 'big', 0.5), b = tok(s, 'big', 0.5)
    expect(run(s, { t: 'split', id: 's5', at: AT, playerId: 'ann', tokenId: a, tokenId2: b })).toBeNull()
    expect(s.players.ann.tokens.map((t) => [t.size, t.strength]).sort()).toEqual([['medium', 1], ['small', 1]])
    const c = tok(s, 'medium', 0.5), d = tok(s, 'small', 0.5)
    expect(run(s, { t: 'split', id: 's6', at: AT, playerId: 'ann', tokenId: c, tokenId2: d })).toMatch(/same size/)
  })
})

describe('roads and caravans', () => {
  it('a dirt road is three times as fast, paved nine times', () => {
    const s = setup()
    const ann = s.villages.v_ann, bob = s.villages.v_bob
    const p = s.players.ann
    const wild = caravanMinutes(p, ann, bob, AT, world, s)
    const way = line(ann, bob).map((o) => cellIndex(world, o.col, o.row))
    ann.roads = way
    expect(caravanMinutes(p, ann, bob, AT, world, s)).toBeCloseTo(wild / 3, 0)
    ann.paved = way
    expect(caravanMinutes(p, ann, bob, AT, world, s)).toBeCloseTo(wild / 9, 0)
    expect(wild).toBeGreaterThanOrEqual((way.length - 2) * HEX_MINUTES.road) // most of it overland
  })

  it('packs provisions to the ration, and eats only what the trip needs (the rest stays home)', async () => {
    const { packFood, provisionsFor, PROVISIONS_FROM } = await import('./reducer')
    const s = setup()
    const ann = s.villages.v_ann, bob = s.villages.v_bob
    ann.goods = { grain: 40 }
    expect(packFood(ann, 2)).toEqual({ grain: 0.2 }) // 2 rations, not a whole load of 10
    const at = new Date(Date.parse(PROVISIONS_FROM) + 3600_000).toISOString()
    const need = provisionsFor(1, caravanMinutes(s.players.ann, ann, bob, at, world, s))
    // packed a whole load of grain by hand: only the trip's rations are eaten
    expect(run(s, { t: 'act', id: 'cp', at, playerId: 'ann', tokenId: FREE, action: 'caravan', col: bob.col, row: bob.row, to: 'v_bob', goods: { grain: 1 }, crew: 1, food: { grain: 1 } } as GameEvent)).toBeNull()
    expect(ann.goods.grain).toBeCloseTo(40 - 1 - need / 10, 5)
  })

  it('takes no action at any distance, and goes by night: a there-and-back close by, more nights further off', async () => {
    const { NIGHT_REACH, caravanNights } = await import('./reducer')
    const s = setup()
    const ann = s.villages.v_ann, bob = s.villages.v_bob
    ann.goods = { grain: 40 }
    const p = s.players.ann
    const before = p.tokens.length
    expect(run(s, { t: 'act', id: 'c1', at: AT, playerId: 'ann', tokenId: FREE, action: 'caravan', col: bob.col, row: bob.row, to: 'v_bob', goods: { grain: 1 }, crew: HEADS, food: { grain: 3 } } as GameEvent)).toBeNull()
    // an older app may still send an action with it: it isn't spent
    const t = tok(s, 'medium')
    expect(run(s, { t: 'act', id: 'c2', at: AT, playerId: 'ann', tokenId: t, action: 'caravan', col: bob.col, row: bob.row, to: 'v_bob', goods: { grain: 1 }, crew: HEADS, food: { grain: 3 } } as GameEvent)).toBeNull()
    expect(p.tokens.length).toBe(before + 1)
    // it arrives at tonight's turn of the day at the earliest, and the crew is home when the nights are up
    const nights = caravanNights(p, ann, bob, AT, world, s)
    const c = s.caravans.find((x) => x.id === 'c1')!
    expect(Date.parse(c.arriveAt)).toBeGreaterThan(Date.parse(AT))
    expect((Date.parse(c.homeAt!) - Date.parse(c.arriveAt)) / 86_400_000).toBe(nights - Math.ceil(nights / 2))
    expect(NIGHT_REACH).toBe(3840)
  })
})

describe('working a building', () => {
  it('runs an extra shift now, if it has what it needs; not on crops', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.buildings.push({ id: 'k', type: 'kiln', col: v.col, row: v.row + 1, progress: 1 }, { id: 'f', type: 'field', col: v.col + 1, row: v.row, progress: 1 })
    v.goods = { clay: 0, timber: 5 }
    const work = (col: number, row: number) => run(s, { t: 'act', id: `w${++n}`, at: AT, playerId: 'ann', tokenId: tok(s, 'small'), action: 'work', col, row } as GameEvent)
    expect(work(v.col, v.row + 1)).toMatch(/needs/)
    v.goods = { clay: 4, timber: 5 }
    expect(work(v.col, v.row + 1)).toBeNull()
    expect(v.goods.bricks).toBeGreaterThan(0)
    expect(work(v.col + 1, v.row)).toMatch(/Crops grow/)
  })
})

describe('tonight', () => {
  it("shows what each good will gain or lose, without spoiling tonight's roll", () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { grain: 10, fish: 5 }
    const before = JSON.stringify(s)
    const t = tonight(s, world, s.players.ann, new Date(AT))
    expect(JSON.stringify(s)).toBe(before) // nothing changed
    const fish = t.rows.find((r) => r.good === 'fish')!
    expect(fish.net[0]).toBeLessThan(0) // eaten and spoiling
  })
})

describe('scouting', () => {
  it('is refused on explored land with nothing new around it, and allowed from the edge', () => {
    const s = setup()
    const v = s.villages.v_ann
    const scout = (id: string, col: number, row: number) => run(s, { t: 'act', id, at: AT, playerId: 'ann', tokenId: tok(s, 'small'), action: 'scout', col, row } as GameEvent)
    // the village sees 4 hexes round it: scouting from its own square shows nothing new
    expect(scoutsNew(world, s, v.col, v.row, 2)).toBe(false)
    expect(scout('c1', v.col, v.row)).toMatch(/Nothing new/)
    // from the edge of what's known, the party sees beyond it
    const edge = { col: v.col + 4, row: v.row }
    expect(scoutsNew(world, s, edge.col, edge.row, 2)).toBe(true)
    expect(scout('c2', edge.col, edge.row)).toBeNull()
    // and once that's uncovered, the same spot is spent
    expect(scoutsNew(world, s, edge.col, edge.row, 2)).toBe(false)
    expect(scout('c3', edge.col, edge.row)).toMatch(/Nothing new/)
  })

  it('sees one hex further with a whole action than with half', () => {
    const s = setup()
    const v = s.villages.v_ann
    expect(scoutRadius(v, 1)).toBe(3)
    expect(scoutRadius(v, 0.5)).toBe(2)
  })
})

describe('building over a building', () => {
  it('pulls the old one down for no action and returns all its materials', async () => {
    const { territoryCells, buildCost, landAt } = await import('./reducer')
    const { hasTrees } = await import('../world/land')
    const s = setup()
    const v = s.villages.v_ann
    const plain = Object.values(BUILDINGS).filter((d) => !d.terrain && !d.resource && !d.needs && !d.nearTerrain && !d.mountain && !d.legacy)
    const [a, b] = plain.filter((d) => d.id !== 'palisade')
    const i = territoryCells(world, v).find((j) => j !== world.cells.findIndex((c) => c.col === v.col && c.row === v.row) && world.cells[j].tier > 0 && !hasTrees(landAt(world, s, j)) && !v.city?.includes(j))
    const c = world.cells[i!]
    v.buildings.push({ id: 'old', type: a.id, col: c.col, row: c.row, progress: 1 })
    v.goods = {}
    const cost = buildCost(v, b, AT)
    // no materials at all: refused, unless the old building's own materials pay for the new
    const enough = Object.entries(buildCost(v, a, AT)).every(([g, n]) => (n ?? 0) >= (cost[g as keyof typeof cost] ?? 0))
    const t = tok(s, b.size)
    const err = run(s, { t: 'act', id: 'b1', at: AT, playerId: 'ann', tokenId: t, action: 'build', building: b.id, col: c.col, row: c.row } as GameEvent)
    if (enough) expect(err).toBeNull(); else expect(err).toMatch(/Needs/)
    v.goods = { timber: 50, stone: 50, planks: 50, copper: 50, bricks: 50 }
    const before = { ...v.goods }
    expect(run(s, { t: 'act', id: 'b2', at: AT, playerId: 'ann', tokenId: t, action: 'build', building: b.id, col: c.col, row: c.row } as GameEvent)).toBeNull()
    expect(v.buildings.filter((x) => x.col === c.col && x.row === c.row).map((x) => x.type)).toEqual([b.id])
    for (const g of Object.keys({ ...cost, ...buildCost(v, a, AT) }) as (keyof typeof before)[]) {
      expect(v.goods[g] ?? 0).toBeCloseTo((before[g] ?? 0) + (buildCost(v, a, AT)[g] ?? 0) - (cost[g] ?? 0), 5)
    }
    // the same kind again is pointless
    expect(run(s, { t: 'act', id: 'b3', at: AT, playerId: 'ann', tokenId: tok(s, b.size), action: 'build', building: b.id, col: c.col, row: c.row } as GameEvent)).toMatch(/already/)
  })

  describe("a sheep pen's flock", () => {
    /** A village with pens on open hexes of its territory, flocks as given (by age). */
    const pens = (...herds: number[][]) => {
      const s = setup()
      const v = s.villages.v_ann
      const centre = world.cells.findIndex((c) => c.col === v.col && c.row === v.row)
      const open = territoryCells(world, v).filter((j) => j !== centre && world.cells[j].tier > 0 && !hasTrees(landAt(world, s, j)) && !v.city?.includes(j) && !v.buildings.some((b) => b.col === world.cells[j].col && b.row === world.cells[j].row))
      const made = herds.map((herd, k) => ({ id: `pen${k}`, type: 'pen' as const, col: world.cells[open[k]].col, row: world.cells[open[k]].row, progress: 1, herd }))
      v.buildings.push(...made)
      v.goods = { timber: 50, stone: 50, planks: 50, copper: 50, bricks: 50, salt: 0 }
      return { s, v, made }
    }
    const granary = (s: GameState, b: Building, id: string) => ({ t: 'act', id, at: AT, playerId: 'ann', tokenId: tok(s, BUILDINGS.granary.size), action: 'build', building: 'granary', col: b.col, row: b.row } as GameEvent)

    it('is spread over the other pens, evening them out, oldest first', () => {
      const { v, made } = pens([0, 0, 0, 4, 2], [0, 3, 3, 0, 0], [0, 1, 0, 0, 0])
      expect(rehome(v, made[0])).toBe(6)
      expect(heads(made[0])).toBe(0)
      // 6 + 1 + 6 sheep come to 13: the small flock catches up first
      expect([heads(made[1]), heads(made[2])].sort()).toEqual([6, 7])
      expect(made[1].herd![4] + made[2].herd![4]).toBe(2)
      expect(made[1].herd![3] + made[2].herd![3]).toBe(4)
    })
    it('moves to the other pen when a pen is built over, with no mutton', () => {
      const { s, v, made } = pens([0, 2, 7, 0, 0], [0, 3, 3, 0, 0])
      const before = s.log.length
      expect(outcome(world, s, s.players.ann, 'build', made[0].col, made[0].row, { building: 'granary' }, { size: 'medium', strength: 1 }, AT).warn).toBeUndefined()
      expect(run(s, granary(s, made[0], 'g1'))).toBeNull()
      expect(v.buildings.filter((b) => b.type === 'pen')).toEqual([made[1]])
      expect(heads(made[1])).toBe(15)
      expect(v.goods.cured_meat ?? 0).toBe(0)
      expect(v.goods.game ?? 0).toBe(0)
      expect(s.log.slice(before).map((l) => l.text).join(' ')).toMatch(/9 sheep were driven into the other pen/)
    })
    it('goes for mutton from the last pen, with a warning first', () => {
      const { s, v, made } = pens([0, 2, 7, 0, 0])
      const o = outcome(world, s, s.players.ann, 'build', made[0].col, made[0].row, { building: 'granary' }, { size: 'medium', strength: 1 }, AT)
      expect(o.warn).toMatch(/last sheep pen: its 9 sheep/)
      expect(run(s, granary(s, made[0], 'g2'))).toBeNull()
      expect(v.buildings.some((b) => b.type === 'pen')).toBe(false)
      expect(v.goods.game).toBeCloseTo(9 * 12 / 10, 5)
    })
    it('a half-built pen has no flock to move', () => {
      const { s, v, made } = pens([0, 3, 3, 0, 0])
      v.buildings.push({ id: 'half', type: 'pen', col: made[0].col, row: made[0].row, progress: 0.5 })
      v.buildings = v.buildings.filter((b) => b !== made[0])
      expect(outcome(world, s, s.players.ann, 'build', made[0].col, made[0].row, { building: 'granary' }, { size: 'medium', strength: 1 }, AT).warn).toBeUndefined()
      expect(run(s, granary(s, v.buildings.find((b) => b.id === 'half')!, 'g3'))).toBeNull()
      expect(v.goods.game ?? 0).toBe(0)
    })
  })
})

describe('sawmills', () => {
  it('saw three times the timber in a shift beside a river, for the same planks per log', async () => {
    const { shift, riverBeside } = await import('./reducer')
    const s = setup()
    const v = s.villages.v_ann
    const land = world.cells.filter((c) => c.tier > 0)
    const wet = land.find((c) => riverBeside(world, c.col, c.row))!
    const dry = land.find((c) => !riverBeside(world, c.col, c.row))!
    const saw = (c: { col: number; row: number }, timber: number) => {
      v.goods = { timber }
      const b = { id: `sw${c.col}_${c.row}`, type: 'sawmill' as const, col: c.col, row: c.row, progress: 1 }
      v.buildings = [b]
      v.jobs = { [b.id]: 1000 }
      const planks = shift(s, world, v, b, 1, DAY, AT).planks ?? 0
      return { planks, used: timber - (v.goods.timber ?? 0) }
    }
    const d = saw(dry, 50), w = saw(wet, 50)
    expect(d.planks).toBeGreaterThan(0)
    expect(w.planks).toBeCloseTo(d.planks * 3, 5)
    expect(w.used).toBeCloseTo(d.used * 3, 5)
    expect(w.planks / w.used).toBeCloseTo(d.planks / d.used, 5)
    // short of logs, the wheel can't make planks out of nothing
    expect(saw(wet, d.used).planks).toBeCloseTo(d.planks, 5)
  })
  it('go up among the trees where a river runs through the woods, with no felling first', async () => {
    const { buildSiteError, landAt } = await import('./reducer')
    const { hasTrees } = await import('../world/land')
    const { neighbours } = await import('../world/hex')
    const s = setup()
    const v = s.villages.v_ann
    const woods = (river: boolean) => world.cells.find((c, i) => c.tier > 0 && (c.riverTo !== -1) === river && hasTrees(landAt(world, s, i))
      && !['rock', 'snow', 'swamp'].includes(landAt(world, s, i).terrain))!
    const at = (c: { col: number; row: number }, def = BUILDINGS.sawmill) => {
      // move the village next door, so the hex is in its land
      const [nc, nr] = neighbours(c.col, c.row).find(([a, b]) => a >= 0 && b >= 0 && a < world.width && b < world.height)!
      v.col = nc; v.row = nr; v.city = []
      return buildSiteError(world, s, v, def, c.col, c.row)
    }
    expect(at(woods(true))).toBeNull()
    expect(at(woods(false))).toMatch(/Fell the trees/)
    // nothing else gets to skip the felling
    expect(at(woods(true), BUILDINGS.granary)).toMatch(/Fell the trees/)
  })
})

describe('colours', () => {
  it('lets a player pick border and villager colours, and put the defaults back', () => {
    const s = setup()
    const c = (rest: object) => ({ t: 'colors', id: `c${++n}`, at: AT, playerId: 'ann', ...rest }) as GameEvent
    expect(run(s, c({ border: 'red' }))).toMatch(/#aabbcc/)
    expect(run(s, c({}))).toMatch(/Pick/)
    expect(run(s, c({ border: '#FF8800', meeple: '#00AA55' }))).toBeNull()
    expect(s.players.ann.colors).toEqual({ border: '#ff8800', meeple: '#00aa55' })
    expect(run(s, c({ border: null }))).toBeNull()
    expect(s.players.ann.colors).toEqual({ meeple: '#00aa55' })
  })
})

describe('docks, harbours and shipyards', () => {
  it('docks and harbours go out into the shallows from your own shore, never on land', async () => {
    const { territoryCells, inTerritory } = await import('./reducer')
    const { neighbours } = await import('../world/hex')
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { planks: 100, stone: 100, iron: 100, cloth: 100 }
    const cells = territoryCells(world, v)
    const shallow = cells.find((i) => world.cells[i].terrain === 'shallow' && world.cells[i].tier === 0 && neighbours(world.cells[i].col, world.cells[i].row)
      .some(([c, r]) => c >= 0 && r >= 0 && c < world.width && r < world.height && world.cells[r * world.width + c].tier > 0 && inTerritory(v, c, r)))
    expect(shallow).toBeDefined()
    const sh = world.cells[shallow!]
    const build = (id: string, b: 'docks' | 'harbour' | 'shipyard', c: { col: number; row: number }) =>
      run(s, { t: 'act', id, at: AT, playerId: 'ann', tokenId: tok(s, 'big'), action: 'build', building: b, col: c.col, row: c.row } as GameEvent)
    const land = world.cells[cells.find((i) => world.cells[i].tier > 0 && !(world.cells[i].col === v.col && world.cells[i].row === v.row))!]
    expect(build('d0', 'docks', land)).toMatch(/not on land/)
    expect(build('d1', 'docks', sh)).toBeNull()
    expect(v.buildings.some((b) => b.type === 'docks' && b.col === sh.col && b.row === sh.row)).toBe(true)
    // a harbour is the same kind of building; a shipyard is the other way about: on the shore, never in the water
    expect(build('h0', 'harbour', land)).toMatch(/not on land/)
    expect(build('s0', 'shipyard', sh)).toMatch(/Not on water/)
    // other buildings still stay off the water
    expect(run(s, { t: 'act', id: 'g1', at: AT, playerId: 'ann', tokenId: tok(s, 'medium'), action: 'build', building: 'granary', col: sh.col, row: sh.row } as GameEvent)).toMatch(/Not on water/)
  })
})

describe('what a hex could take', () => {
  it('rules out mines without their ore and docks inland, and keeps what only lacks materials', async () => {
    const { buildSiteError, territoryCells, landAt } = await import('./reducer')
    const s = setup()
    const v = s.villages.v_ann
    const mines = Object.values(BUILDINGS).filter((d) => d.resource?.length)
    expect(mines.length).toBeGreaterThan(0)
    const cells = territoryCells(world, v).filter((i) => world.cells[i].tier > 0 && !(world.cells[i].col === v.col && world.cells[i].row === v.row))
    for (const d of mines) {
      for (const i of cells) {
        const c = world.cells[i]
        const has = d.resource!.includes(landAt(world, s, i).resource as never)
        if (!has) expect(buildSiteError(world, s, v, d, c.col, c.row)).not.toBeNull()
      }
    }
    const docks = BUILDINGS.docks
    const inland = world.cells[cells.find((i) => world.cells[i].tier > 0)!]
    expect(buildSiteError(world, s, v, docks, inland.col, inland.row)).toMatch(/shallows/)
    // short of planks is not a reason to hide a building
    v.goods = {}
    const open = cells.map((i) => world.cells[i]).find((c) => !landAt(world, s, world.cells.indexOf(c)).resource && buildSiteError(world, s, v, BUILDINGS.granary, c.col, c.row) === null)
    expect(open).toBeDefined()
  })
})

describe('winter fuel and peat', () => {
  const SAT = '2026-11-28'
  const winterNight = (s: GameState) => run(s, { t: 'tick', id: `w${++n}`, at: `2026-11-29T00:05:00Z`, playerId: 'ann', date: SAT } as GameEvent)
  it('burns a unit of peat, then wood, for every 100 people, and a cold night costs morale', async () => {
    const { people } = await import('./workers')
    const s = setup()
    const v = s.villages.v_ann
    v.population = 200
    const need = people(v) / 100
    expect(need).toBeGreaterThan(0)
    v.goods = { grain: 50, peat: need / 2, timber: 10 }
    winterNight(s)
    expect(v.goods.peat ?? 0).toBe(0)
    expect(v.goods.timber).toBeCloseTo(10 - need / 2, 1)
    expect(s.log.some((l) => /cold night/.test(l.text))).toBe(false)
    // nothing to burn
    const s2 = setup()
    const w = s2.villages.v_ann
    w.population = 200
    w.goods = { grain: 50 }
    w.morale = 80
    winterNight(s2)
    expect(w.morale).toBeLessThan(80)
    expect(s2.log.some((l) => /cold night/.test(l.text))).toBe(true)
  })
  it('lets you cut peat from swamp in your territory', async () => {
    const { territoryCells, landAt } = await import('./reducer')
    const s = setup()
    const v = s.villages.v_ann
    const i = territoryCells(world, v).find((j) => world.cells[j].tier > 0 && landAt(world, s, j).terrain === 'swamp')
    if (i === undefined) return // no swamp near this village in the test world
    const c = world.cells[i]
    expect(run(s, { t: 'act', id: 'p1', at: AT, playerId: 'ann', tokenId: tok(s, 'small'), action: 'peat', col: c.col, row: c.row } as GameEvent)).toBeNull()
    expect(v.goods.peat).toBe(3)
  })
})

describe('the road planner and wild rice', () => {
  const plan = (s: GameState, at: string, rest: object) => run(s, { t: 'roadplan', id: `rp${++n}`, at, playerId: 'ann', ...rest } as GameEvent)
  it('digs planned hexes in order: a team of 10 lays a hex a day, pro rata by the hour', async () => {
    const { territoryCells } = await import('./reducer')
    const s = setup()
    const v = s.villages.v_ann
    void territoryCells
    // three hexes in a row, out from the village's square (a road has to lead home)
    const net = homeNetwork(world, s, v)
    const hexes: (typeof world.cells)[number][] = []
    const ok = (c: (typeof world.cells)[number] | undefined) => !!c && c.tier > 0 && inTerritory(v, c.col, c.row) && !net.has(world.cells.indexOf(c)) && !hexes.includes(c)
    // the first joins the network (the square or its cobbles); each after joins the one before
    let at = world.cells.find((c) => ok(c) && roadReach(world, s, v, c))!
    hexes.push(at)
    for (let k = 1; k < 3; k++) {
      const next = neighbours(at.col, at.row).map(([c, r]) => world.cells[cellIndex(world, c, r)]).find(ok)!
      hexes.push(next); at = next
    }
    const t0 = `${DAY}T00:00:00Z`
    expect(plan(s, t0, { plan: hexes.map((c) => ({ col: c.col, row: c.row })), crew: 10 })).toBeNull()
    // twelve hours: half a hex, nothing laid yet
    run(s, { t: 'tick', id: `x${++n}`, at: `${DAY}T12:00:00Z`, playerId: 'ann', date: '2026-11-22' } as GameEvent)
    expect(v.roads.length).toBe(0)
    expect(v.roadDone).toBeCloseTo(0.5, 2)
    // a day and a half in: the first is down
    run(s, { t: 'tick', id: `x${++n}`, at: `2026-11-24T12:00:00Z`, playerId: 'ann', date: '2026-11-23' } as GameEvent)
    expect(v.roads).toContain(world.cells.indexOf(hexes[0]))
    expect(v.roadPlan!.length).toBe(2)
    // bigger team, faster; nothing costs goods or actions
    expect(plan(s, `2026-11-24T12:00:00Z`, { crew: 20 })).toBeNull()
    expect(v.roadCrew).toBe(20)
  })
  it('refuses plans on water, outside the territory and teams bigger than the village', () => {
    const s = setup()
    const v = s.villages.v_ann
    const water = world.cells.find((c) => c.tier === 0)!
    expect(plan(s, AT, { plan: [{ col: water.col, row: water.row }] })).toMatch(/land/)
    expect(plan(s, AT, { crew: 100000 })).toMatch(/at most/)
    expect(plan(s, AT, {})).toMatch(/Nothing/)
    expect(v.roadPlan).toBeUndefined()
  })
  it('gathers wild rice from marshes in territory, any season', async () => {
    const { territoryCells, landAt } = await import('./reducer')
    const s = setup()
    const v = s.villages.v_ann
    const i = territoryCells(world, v).find((j) => world.cells[j].tier > 0 && landAt(world, s, j).terrain === 'swamp')
    if (i === undefined) return
    const c = world.cells[i]
    expect(run(s, { t: 'act', id: 'r1', at: AT, playerId: 'ann', tokenId: tok(s, 'small'), action: 'rice', col: c.col, row: c.row } as GameEvent)).toBeNull()
    expect(v.goods.rice).toBe(3)
  })
})

describe('perfect-day streak', () => {
  const sizes = ['big', 'medium', 'medium', 'small', 'small', 'small'] as const
  const full = (date: string) => ({ date, slots: sizes.map((size) => ({ size, status: 'full' as const })), habitsDone: [], frozen: false, ticked: false })
  const part = (date: string) => ({ ...full(date), slots: sizes.map((size, k) => ({ size, status: k ? 'full' as const : 'none' as const })) })
  it('adds 10% a perfect day, up to +100%; a day left undone starts it again; Saturday leaves it', async () => {
    const { streakBonus, streakAfter } = await import('./reducer')
    const s = setup()
    const p = s.players.ann
    const MON = '2026-11-23', SAT = '2026-11-28', AT2 = '2026-11-23T12:00:00Z'
    expect(streakBonus(p, full(MON), MON, AT2)).toBeCloseTo(0.1)
    p.taskStreak = 2
    expect(streakBonus(p, full(MON), MON, AT2)).toBeCloseTo(0.3)
    p.taskStreak = 15
    expect(streakBonus(p, full(MON), MON, AT2)).toBeCloseTo(1)
    expect(streakBonus(p, part(MON), MON, AT2)).toBe(0)
    expect(streakAfter(p, part(MON), MON, AT2)).toBe(0)
    expect(streakAfter(p, { ...part(SAT), slots: [] }, SAT, '2026-11-28T12:00:00Z')).toBe(15)
    expect(streakAfter(p, { ...part(MON), frozen: true }, MON, AT2)).toBe(15)
  })
  it('counts up night by night, and makes more on a streak', async () => {
    const { produce } = await import('./reducer')
    const s = setup()
    const p = s.players.ann, v = s.villages.v_ann
    v.buildings.push({ id: 'lc', type: 'lumber_camp', col: v.col, row: v.row, progress: 1 })
    v.jobs = { lc: 1000 }
    const made = (streak: number) => {
      const t = structuredClone(s)
      t.players.ann.taskStreak = streak
      return produce(t, world, t.villages.v_ann, t.players.ann, full(DAY), DAY, 1, AT).timber ?? 0
    }
    expect(made(4)).toBeCloseTo(made(0) * 1.5 / 1.1, 1)
    p.days['2026-11-23'] = full('2026-11-23')
    run(s, { t: 'tick', id: `st${++n}`, at: '2026-11-24T04:00:00Z', playerId: 'ann', date: '2026-11-23' } as GameEvent)
    expect(p.taskStreak).toBe(1)
  })
})

describe('rain on the fields', () => {
  it('sown in spring rain comes up 20% more, reaped in autumn rain 20% more, and summer rain does nothing', async () => {
    const { shift } = await import('./reducer')
    const s = setup()
    const v = s.villages.v_ann
    v.jobs = { f1: 1000 }
    const year = (rain: { spring?: boolean; summer?: boolean; autumn?: boolean }) => {
      const t = structuredClone(s)
      const tv = t.villages.v_ann
      const b: Building = { id: 'f1', type: 'field', col: v.col, row: v.row, progress: 1, sown: 0 }
      tv.buildings = [b]
      // Sunday and Monday sowing, Tuesday and Wednesday summer, Thursday reaping
      for (const d of ['2026-11-22', '2026-11-23']) shift(t, world, tv, b, 1, d, `${d}T12:00:00Z`, { rain: rain.spring })
      for (const d of ['2026-11-24', '2026-11-25']) shift(t, world, tv, b, 1, d, `${d}T12:00:00Z`, { rain: rain.summer })
      return shift(t, world, tv, b, 1, '2026-11-26', '2026-11-26T12:00:00Z', { rain: rain.autumn }).grain ?? 0
    }
    const dry = year({})
    expect(dry).toBeGreaterThan(0)
    expect(year({ summer: true })).toBeCloseTo(dry, 1)
    expect(year({ spring: true })).toBeCloseTo(dry * 1.2, 1)
    expect(year({ autumn: true })).toBeCloseTo(dry * 1.2, 1)
    expect(year({ spring: true, summer: true, autumn: true })).toBeCloseTo(dry * 1.44, 1)
  })
})

describe('welcoming caravans', () => {
  it('go to a village in its first three days with no action, once, and cheer the sender', () => {
    const s = setup()
    const v = s.villages.v_ann
    v.goods = { cheese: 100, salt: 100 }
    v.city = []; s.villages.v_bob.city = []
    const send = (at: string, id = `wc${++n}`) => run(s, { t: 'act', id, at, playerId: 'ann', tokenId: FREE, action: 'caravan', col: 0, row: 0, to: 'v_bob', goods: { salt: 20 }, crew: 1, food: { cheese: 20 }, welcome: true } as GameEvent)
    // Bob joined on the 16th: four days on is too late
    expect(send('2026-11-20T09:00:00Z')).toMatch(/first 3 days/)
    const before = v.morale
    expect(send('2026-11-18T09:00:00Z')).toBeNull()
    expect(v.morale).toBe(Math.min(MORALE_MAX, before + 5))
    expect(v.greeted).toEqual(['v_bob'])
    expect(send('2026-11-18T10:00:00Z')).toMatch(/once to each village/)
    // an ordinary caravan needs no action either
    expect(run(s, { t: 'act', id: `wc${++n}`, at: '2026-11-18T11:00:00Z', playerId: 'ann', tokenId: FREE, action: 'caravan', col: 0, row: 0, to: 'v_bob', goods: { salt: 20 }, crew: 1, food: { cheese: 20 } } as GameEvent)).toBeNull()
  })
})

describe('action sizes', () => {
  it('from EXACT_SIZE_FROM a task takes an action of its own size: a bigger one is refused', async () => {
    const { territoryCells, EXACT_SIZE_FROM } = await import('./reducer')
    const s = setup()
    const v = s.villages.v_ann
    const i = territoryCells(world, v).find((j) => world.cells[j].tier > 0 && world.cells[j].riverTo === -1 && !v.city?.includes(j) && !v.roads.includes(j) && roadReach(world, s, v, world.cells[j]))!
    const c = world.cells[i]
    const road = (size: 'big' | 'medium' | 'small', at: string) => run(s, { t: 'act', id: `r${++n}`, at, playerId: 'ann', tokenId: tok(s, size), action: 'road', col: c.col, row: c.row } as GameEvent)
    const after = new Date(Date.parse(EXACT_SIZE_FROM) + 3_600_000).toISOString()
    expect(road('medium', after)).toMatch(/medium action, and this takes a small one: split it first/)
    expect(road('big', after)).toMatch(/split it first/)
    expect(road('small', after)).toBeNull()
  })
})

describe('irrigation is an upgrade', () => {
  it('is dug on a finished field of yours, where running water is within a hex', async () => {
    const { buildSiteError } = await import('./reducer')
    const s = setup()
    const v = s.villages.v_ann
    const i = world.cells.findIndex((c) => c.tier > 0 && c.terrain === 'grass' && v.col !== c.col)
    const c = world.cells[i]
    expect(buildSiteError(world, s, v, BUILDINGS.irrigation, c.col, c.row) ?? '').toMatch(/finished wheat field|territory/i)
    v.buildings.push({ id: 'f', type: 'field', col: c.col, row: c.row, progress: 1 })
    const err = buildSiteError(world, s, v, BUILDINGS.irrigation, c.col, c.row) ?? ''
    expect(err).not.toMatch(/finished wheat field/i)
  })
})
