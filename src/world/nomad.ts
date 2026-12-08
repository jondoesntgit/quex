/** A nomad world's fixed places, chosen when the world is made (a pure function of the seed):
 *  - the start, on the far west coast, where every wagon train sets out,
 *  - the goal, a town on the far east coast that every train is making for,
 *  - ferries across each sea, a landing on either shore,
 *  - trading posts along the way, and a castle in each land between the seas,
 *  - old mines, worked out near the top and left long ago, that a train can open again cheaply.
 *  The land between two seas is one landmass (its biggest piece of land); everything is put on it, so a
 *  train can always roll from the start to the first ferry, from each landing to the next ferry, and on
 *  to the goal. */
import { distance } from './hex'
import { cellLand, isOpen, isVillageSite } from './land'
import { NOMAD_SEAS, type NomadSpec } from './modes'
import { rngFor } from './rng'
import type { Cell, Ferry, NomadWorld, OldMine, Place } from './types'

/** How far from the start point a player may begin. */
export const START_RADIUS = 10

const POST_NAMES = ['Hobb\'s Crossing', 'Saltwell', 'Greyford', 'the Copper Kettle', 'Tinker\'s Rest', 'Fallowmere', 'Wending', 'Oxbow', 'Ninefields', 'Highmarket', 'Brindle', 'Cartwheel', 'Lantern Hill', 'Mossbridge']
const FERRY_NAMES = ['Gull', 'Heron', 'Cormorant', 'Tern', 'Petrel', 'Osprey']
const CASTLE_NAMES = ['Castle Ardent', 'Wardenhold', 'Castle Brae', 'Stonewatch', 'Kingsgate']

export function placeNomad(seed: string, spec: NomadSpec, cells: Cell[], W: number, H: number, nbrs: (i: number) => number[]): NomadWorld {
  const rng = rngFor(seed, 'nomad')
  const land = (i: number) => cells[i].tier > 0
  // landmasses
  const comp = new Int32Array(cells.length).fill(-1)
  let n = 0
  for (let i = 0; i < cells.length; i++) {
    if (!land(i) || comp[i] >= 0) continue
    const q = [i]
    comp[i] = n
    for (let h = 0; h < q.length; h++) for (const j of nbrs(q[h])) if (land(j) && comp[j] < 0) { comp[j] = n; q.push(j) }
    n++
  }
  const seas = NOMAD_SEAS.map((f) => Math.round(f * W))
  const bounds = [0, ...seas, W]
  // the main landmass between each pair of seas
  const mains = bounds.slice(0, -1).map((x0, k) => {
    const x1 = bounds[k + 1]
    const count = new Map<number, number>()
    for (let r = 0; r < H; r++) for (let c = x0; c < x1; c++) {
      const i = r * W + c
      if (comp[i] >= 0) count.set(comp[i], (count.get(comp[i]) ?? 0) + 1)
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1
  })
  const on = (k: number, i: number) => comp[i] === mains[k]
  const site = (i: number) => isVillageSite(cellLand(cells[i])) && cells[i].terrain !== 'beach'
  const coastal = (i: number) => nbrs(i).some((j) => !land(j))
  const mid = (i: number) => cells[i].row > H * 0.22 && cells[i].row < H * 0.78
  const all = cells.map((_, i) => i)

  const places: Place[] = []
  const place = (i: number, name: string, kind: Place['kind']): number => {
    places.push({ i, col: cells[i].col, row: cells[i].row, name, kind })
    return places.length - 1
  }
  const pick = <T,>(xs: T[]) => xs[Math.floor(rng() * xs.length)]
  const names = (xs: string[]) => { const left = [...xs]; return () => left.length ? left.splice(Math.floor(rng() * left.length), 1)[0] : `${pick(xs)} ${places.length}` }

  // the start: the westernmost open ground of the first land
  const startAt = all.filter((i) => on(0, i) && site(i) && mid(i) && !coastal(i)).sort((a, b) => cells[a].col - cells[b].col)[0]
    ?? all.filter((i) => on(0, i)).sort((a, b) => cells[a].col - cells[b].col)[0]
  const start = { col: cells[startAt].col, row: cells[startAt].row, radius: START_RADIUS }
  // the goal: the easternmost open ground of the last land
  const last = mains.length - 1
  const goalAt = all.filter((i) => on(last, i) && site(i) && mid(i)).sort((a, b) => cells[b].col - cells[a].col)[0]
    ?? all.filter((i) => on(last, i)).sort((a, b) => cells[b].col - cells[a].col)[0]
  place(goalAt, spec.goal, 'goal')

  // ferries: on each sea, the shortest crossing in the north half and in the south half
  const ferries: Ferry[] = []
  const ferryName = names(FERRY_NAMES)
  seas.forEach((x, k) => {
    const west = all.filter((i) => on(k, i) && coastal(i) && cells[i].col > x - 30 && cells[i].col < x + 6)
    const east = all.filter((i) => on(k + 1, i) && coastal(i) && cells[i].col > x - 6 && cells[i].col < x + 30)
    const chosen: [number, number][] = []
    for (const half of [(i: number) => cells[i].row < H / 2, (i: number) => cells[i].row >= H / 2]) {
      let best: [number, number] | null = null, bestD = Infinity
      for (const a of west) {
        if (!half(a)) continue
        for (const b of east) {
          if (!half(b)) continue
          // open ground for the landings where there is any: a little extra for rough ground
          const d = distance(cells[a], cells[b]) + (site(a) ? 0 : 2) + (site(b) ? 0 : 2)
          if (d < bestD) { bestD = d; best = [a, b] }
        }
      }
      if (best && !chosen.some(([a]) => distance(cells[a], cells[best![0]]) < 25)) chosen.push(best)
    }
    for (const [a, b] of chosen) {
      const name = ferryName()
      const pa = place(a, `${name} Landing (west)`, 'ferry')
      const pb = place(b, `${name} Landing (east)`, 'ferry')
      ferries.push({ a: pa, b: pb, hexes: Math.max(1, distance(cells[a], cells[b]) - 1), name: `the ${name} ferry` })
    }
  })

  const clear = (i: number, gap: number) => distance(cells[i], start) > START_RADIUS + 4 && places.every((p) => distance(cells[i], p) >= gap)
  const landOf = (col: number) => bounds.findIndex((x, k) => col >= x && col < bounds[k + 1])
  // trading posts every 40 hexes or so along the way, away from the seas (the ferry landings trade too)
  const postName = names(POST_NAMES)
  for (let x = 28; x < W - 20; x += 40) {
    const k = landOf(x)
    if (seas.some((s) => Math.abs(s - x) < 12)) continue
    const row = Math.round(H * (0.3 + 0.4 * rng()))
    const best = all.filter((i) => on(k, i) && site(i) && Math.abs(cells[i].col - x) <= 8 && clear(i, 18))
      .sort((a, b) => Math.abs(cells[a].row - row) - Math.abs(cells[b].row - row))[0]
    if (best !== undefined) place(best, postName(), 'post')
  }
  // a castle in each land, about halfway across it, on open ground or hills
  const castleName = names(CASTLE_NAMES)
  for (let k = 0; k < mains.length; k++) {
    const x = (bounds[k] + bounds[k + 1]) / 2
    const row = Math.round(H * (0.3 + 0.4 * rng()))
    const best = all.filter((i) => on(k, i) && (site(i) || cells[i].terrain === 'hills') && Math.abs(cells[i].col - x) <= 14 && clear(i, 14))
      .sort((a, b) => Math.abs(cells[a].row - row) - Math.abs(cells[b].row - row))[0]
    if (best !== undefined) place(best, castleName(), 'castle')
  }

  // old mines: a few in each land, on a deposit (or at the foot of a mountain with one)
  const ORE = new Set(['copper', 'iron', 'silver', 'stone', 'coal'])
  const mines: OldMine[] = []
  for (let k = 0; k < mains.length; k++) {
    const spots: OldMine[] = []
    for (const i of all) {
      if (!on(k, i) || !cells[i].resource || !ORE.has(cells[i].resource!)) continue
      const t = cells[i].terrain
      if (t === 'hills') spots.push({ i, dig: i, depth: 1 })
      else if (t === 'rock') {
        const foot = nbrs(i).find((j) => on(k, j) && isOpen(cellLand(cells[j])))
        if (foot !== undefined) spots.push({ i: foot, dig: i, depth: 1 })
      }
    }
    for (let m = 0; m < 4 && spots.length; m++) {
      const s = spots.splice(Math.floor(rng() * spots.length), 1)[0]
      if (mines.some((o) => distance(cells[o.i], cells[s.i]) < 16 || o.i === s.i) || !clear(s.i, 5)) { m--; continue }
      s.depth = rng() < 0.4 ? 2 : 1
      mines.push(s)
    }
  }

  return { start, goal: places[0], places, ferries, mines }
}
