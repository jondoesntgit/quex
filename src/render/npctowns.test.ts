import { describe, expect, it } from 'vitest'
import { townOf } from '../game/city'
import { generateWorld } from '../world/generate'
import { npcTown, primeTowns, townData, wallOf } from './npctowns'

const world = generateWorld('nomad-test')

describe("a nomad world's walled towns", () => {
  for (const kind of ['town', 'goal'] as const) {
    const p = world.nomad!.places.find((x) => x.kind === kind)!
    const t = npcTown(world, p, 100)!
    it(`${p.name}: a gate wherever a road comes in, and its folk reach every gate`, () => {
      expect(t.walled).toBe(true)
      expect(t.gates.length).toBeGreaterThan(0)
      expect(wallOf(world, t, 64, 8, (c, r) => ({ x: c * 48 + 32, y: r * 32 + (c & 1 ? 8 : 0) + 16 })).gates.length).toBe(t.gates.length)
      const town = townOf(world, t, t.wall)
      for (const g of t.wall!.gates) expect(town.stops.some((s) => s[0] === g[0] && s[1] === g[1])).toBe(true)
    })
    it(`${p.name}: nothing is built in the wall, and nobody walks through it`, () => {
      const solid = t.wall!.solid
      for (const h of t.homes!) expect(solid([h.x, h.y])).toBe(false)
      const town = townOf(world, t, t.wall)
      for (let a = 0; a < town.stops.length; a++) {
        const r = town.route(a, (a + 1) % town.stops.length)
        // between the doors at either end, the way runs over walkable cobbles
        for (const q of r?.slice(1, -1) ?? []) expect(solid(q)).toBe(false)
      }
    })
  }
})

describe('towns laid out by the world worker', () => {
  it('come over as data and are the same towns here, walls and all', () => {
    const places = world.nomad!.places.filter((p) => p.centre !== undefined)
    const sent = places.map((p) => ({ i: p.i, town: structuredClone(townData(npcTown(world, p, 100))) }))
    // this side's own copy of the world, as the worker would send it
    const here = structuredClone(world)
    primeTowns(here, sent)
    for (const p of places) {
      const a = npcTown(world, p, 100), b = npcTown(here, here.nomad!.places.find((x) => x.i === p.i)!, 100)
      expect(b?.homes).toEqual(a?.homes)
      expect(b?.gates).toEqual(a?.gates)
      expect(!!b?.wall).toBe(!!a?.wall)
      if (a?.wall && b?.wall) {
        expect(b.wall.gates).toEqual(a.wall.gates)
        for (const h of a.homes ?? []) expect(b.wall.solid([h.x, h.y])).toBe(a.wall.solid([h.x, h.y]))
      }
    }
  })
})
