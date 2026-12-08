/** The people of a nomad world's NPC places, for the map: each town, village, outpost, castle and herders' camp is
 *  given to the walkers (People, Traders, Flock) as a stand-in village, so its folk wander the land round it,
 *  merchant carts call there, and herders' flocks graze with a shepherd. Scenery only: never in the game state. */
import type { World } from '../world/types'
import type { Building, GameState, Village } from '../game/types'
import { npcTown, type NpcTown } from './npctowns'

/** How many people each kind of place shows (a villager for every ten, see folkFor). */
const FOLK: Record<string, number> = { town: 260, goal: 300, post: 120, ferry: 90, mine: 50, lumber: 50, castle: 40, regent: 50, herders: 30 }

const cache = new WeakMap<World, Village[]>()
function npcs(world: World): Village[] {
  const hit = cache.get(world)
  if (hit) return hit
  // (the towns and villages with streets are laid out apart, when first seen: see npcTowns)
  const out: Village[] = (world.nomad?.places ?? []).filter((p) => FOLK[p.kind] && p.centre === undefined).map((p, k) => {
    // herders keep a flock on the grass beside their tents
    const pen: Building[] = p.kind === 'herders' ? [{ id: `npc-pen-${k}`, type: 'pen', col: p.col + 1, row: p.row, progress: 1, herd: [6, 8, 8, 5, 3] }] : []
    return {
      id: `npc:${p.i}`, playerId: `npc:${p.i}`, name: p.name, col: p.col, row: p.row, population: FOLK[p.kind], morale: 100,
      goods: { grain: 100 }, buildings: pen, outposts: [], roads: [], planted: [], cleared: [], winterForecast: 'stocked',
    }
  })
  cache.set(world, out)
  return out
}

/** The towns and villages with streets that the players have seen (any of their hexes), laid out. */
export function npcTowns(world: World, revealed: Set<number>): NpcTown[] {
  const out: NpcTown[] = []
  for (const p of world.nomad?.places ?? []) {
    if (p.centre === undefined || !(p.hexes ?? [p.i]).some((i) => revealed.has(i))) continue
    const t = npcTown(world, p, FOLK[p.kind] ?? 100)
    if (t) out.push(t)
  }
  return out
}

/** The state with the NPC places' folk added, for the walkers: only those the players have seen. */
export function withNpcs(world: World, state: GameState, revealed: Set<number>): GameState {
  if (!world.nomad) return state
  const extra = [...npcs(world).filter((v) => revealed.has(v.row * world.width + v.col)), ...npcTowns(world, revealed)]
  if (!extra.length) return state
  return { ...state, villages: { ...state.villages, ...Object.fromEntries(extra.map((v) => [v.id, v])) } }
}
