/** What the players can see right now in a nomad world: the land their camps look over (see world/sight.ts). The
 *  rest of what has been seen stays on the map, dimmed (fog of war). Scenery only: never in the game state. */
import { BUILDINGS, type BuildingId } from '../game/data'
import type { GameState } from '../game/types'
import { neighbours } from '../world/hex'
import { SEEN3, visibleByFlood } from '../world/sight'
import type { World } from '../world/types'

/** Buildings nobody stands at (they have no crew to look out from). */
const NOBODY = new Set<string>(['house', 'granary', 'palisade', 'irrigation'])

let last: { key: string; world: World; out: Set<number> } | null = null

/** The hexes in view of any camp in the world (the fog of war is shared by everyone in it). */
export function inView(world: World, state: GameState): Set<number> {
  const W = world.width
  const vs = Object.values(state.villages).filter((v) => v.nomad)
  const key = vs.map((v) => `${v.col},${v.row},${v.buildings.filter((b) => b.progress >= 1).length},${v.roads.length},${v.paved?.length ?? 0}`).join('|')
  if (last && last.world === world && last.key === key) return last.out
  // roads and paved roads: the NPC roads between the towns, and any laid by the players
  const road = new Set<number>(), paved = new Set<number>()
  for (const r of world.nomad?.roads ?? []) for (const i of r.path) (r.paved ? paved : road).add(i)
  for (const p of world.nomad?.places ?? []) for (const h of p.hexes ?? [p.i]) paved.add(h)
  for (const v of vs) { for (const i of v.roads) road.add(i); for (const i of v.paved ?? []) paved.add(i) }
  for (const i of paved) road.delete(i)
  const out = new Set<number>()
  for (const v of vs) {
    const manned = v.buildings.filter((b) => b.progress >= 1 && !NOBODY.has(b.type) && BUILDINGS[b.type as BuildingId]).map((b) => b.row * W + b.col)
    const seen = visibleByFlood(world, v.row * W + v.col, manned, { road, paved })
    for (let i = 0; i < seen.length; i++) if (seen[i] && seen[i] !== SEEN3.haze) out.add(i)
  }
  const smooth = tidy(world, out, new Set(vs.flatMap((v) => [v.row * W + v.col, ...v.buildings.map((b) => b.row * W + b.col)])))
  // a town or village is seen whole or not at all: one of its hexes in view lights it all (walls, streets and folk)
  for (const pl of world.nomad?.places ?? []) {
    const hexes = pl.hexes ?? [pl.i]
    if (hexes.some((h) => smooth.has(h))) for (const h of hexes) smooth.add(h)
  }
  last = { key, world, out: smooth }
  return smooth
}

/** Tidy the edge of what is in view so the dimming doesn't look speckled: a lone hex of view (a cone that reached one
 *  low hex through a gap) goes dim unless a camp stands on it, and a gap with view on most sides is filled. */
function tidy(world: World, view: Set<number>, keep: Set<number>): Set<number> {
  const W = world.width, H = world.height
  const ns = (i: number) => neighbours(i % W, Math.floor(i / W)).filter(([c, r]) => c >= 0 && r >= 0 && c < W && r < H).map(([c, r]) => r * W + c)
  const out = new Set<number>()
  const near = new Set<number>(view)
  for (const i of view) for (const j of ns(i)) near.add(j)
  for (const i of near) {
    const n = ns(i).filter((j) => view.has(j)).length
    if (view.has(i) ? n >= 2 || keep.has(i) : n >= 4) out.add(i)
  }
  return out
}
