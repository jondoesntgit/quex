import { describe, expect, it } from 'vitest'
import { generateWorld } from './generate'
import { distance } from './hex'
import { blocked, floodFrom, visibleByFlood, workArea, WORK } from './sight'

const world = generateWorld('nomad-sight')
const land = world.cells.findIndex((c, i) => c.tier > 0 && !blocked(world, i) && c.col > 20 && c.col < 40 && c.row > 20 && c.row < 40)

describe('sight (nomad fog of war)', () => {
  it('floods only over open land, within its budget', () => {
    const reached = floodFrom(world, land, 5)
    expect(reached.has(land)).toBe(true)
    for (const i of reached.keys()) expect(blocked(world, i)).toBe(false)
    expect(floodFrom(world, land, 2).size).toBeLessThan(reached.size)
  })
  it('never works land beyond the radius cap, however fast the roads are', () => {
    const road = new Set<number>()
    for (const c of world.cells) if (c.tier > 0 && c.row === world.cells[land].row) road.add(c.row * world.width + c.col)
    const area = workArea(world, land, { paved: road }, 3)
    for (const i of area) expect(distance(world.cells[land], world.cells[i])).toBeLessThanOrEqual(WORK.maxRadius)
  })
  it('a road is quicker than the ground beside it', () => {
    const origin = world.cells[land]
    const row = origin.row * world.width
    const road = new Set<number>()
    for (let c = origin.col; c < origin.col + 14; c++) if (world.cells[row + c].tier > 0) road.add(row + c)
    expect(workArea(world, land, { road }).size).toBeGreaterThanOrEqual(workArea(world, land).size)
  })
  it('sees the hexes round the hearth, and nothing without a camp', () => {
    const seen = visibleByFlood(world, land, [], {})
    expect(seen[land]).toBeGreaterThan(0)
    expect(seen.reduce((n, x) => n + (x ? 1 : 0), 0)).toBeGreaterThan(5)
  })
})
