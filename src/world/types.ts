export const TERRAINS = [
  'deep', 'ocean', 'shallow', 'beach', 'grass', 'meadow', 'forest', 'swamp',
  'hills', 'desert', 'savannah', 'rock', 'tundra', 'snow',
] as const
export type Terrain = (typeof TERRAINS)[number]

export const FEATURES = [
  'pine1', 'pine3', 'pine5', 'oak1', 'oak3', 'oak5',
  // grown from planting (two saplings)
  'pine2', 'oak2', 'saplings',
  'mountain', 'mountain_snow',
  'hills', 'reeds', 'cactus',
  // built / placed things (drawn by the game layer, not the generator)
  'hut', 'village', 'lair', 'mine', 'farm', 'dock',
] as const
export type Feature = (typeof FEATURES)[number]

/** Natural deposits a hex can hold. Tin is deliberately rare and never in
 *  starter regions: it arrives through ports and caravans. No gold. */
export const RESOURCES = [
  'grain', 'fish', 'timber', 'stone', 'clay', 'copper', 'iron', 'tin',
  'wool', 'berries', 'herbs', 'salt', 'game',
  // galena: lead ore rich in silver, in a few far mountains
  'silver',
  // coal seams: some stone deposits, turned once by the game (state.coal; see levelWorld)
  'coal',
] as const
export type Resource = (typeof RESOURCES)[number]

export const ROLES = ['farm', 'port', 'mining', 'forestry', 'herding', 'explorer'] as const
export type Role = (typeof ROLES)[number]

export interface Cell {
  col: number
  row: number
  /** continuous height, 0..1 (sea level = World.seaLevel) */
  elev: number
  /** discrete visual tier: 0 = water, 1..6 land */
  tier: number
  moist: number
  temp: number
  terrain: Terrain
  feature: Feature | null
  resource: Resource | null
  /** index of the downstream cell if a river flows out of this hex, else -1 */
  riverTo: number
  /** number of upstream river cells (rough river width) */
  riverFlow: number
  region: number
}

export interface VillageSite {
  role: Role
  col: number
  row: number
  score: number
}

export interface Lair {
  col: number
  row: number
  kind: 'goblins' | 'orcs' | 'trolls' | 'dragon'
  /** base strength before adapting to nearby players */
  strength: number
}

export interface Region {
  id: number
  rx: number
  ry: number
  name: string
  /** inclusive-exclusive cell bounds */
  col0: number
  row0: number
  col1: number
  row1: number
  land: number
  /** 0 = starter-friendly, rises toward the frontier */
  danger: number
  sites: VillageSite[]
}

export interface World {
  seed: string
  width: number
  height: number
  regionSize: number
  seaLevel: number
  cells: Cell[]
  regions: Region[]
  startRegion: number
  lairs: Lair[]
  /** a nomad world (see nomad.ts): the journey's start and goal, and the places along the way */
  nomad?: NomadWorld
}

/** A place in a nomad world that no player owns: a trading post, a ferry landing, a castle or the goal town. */
export interface Place {
  /** hex index */
  i: number
  col: number
  row: number
  name: string
  /** town: a big trading town (by the start); post: a trading village; ferry: a ferry landing (it trades too);
   *  landing: a bare landing place, nobody living there; castle: keeps raiders off; regent: a castle whose ship crosses once its orc camps are broken; slipway: where
   *  the trains build a ship together; herders: herdsmen's tents (cheese, wool, meat and a few sheep); mine: a
   *  miners' outpost (ore, stone and metal); lumber: a woodsmen's village with a sawmill (timber, planks, charcoal); goal */
  kind: 'town' | 'post' | 'ferry' | 'landing' | 'castle' | 'regent' | 'slipway' | 'herders' | 'mine' | 'lumber' | 'goal'
  /** every hex it covers, `i` first: a town's or village's cobbled streets (the `centre` its square), an outpost's
   *  cottages round its mine or mill. Nobody camps or builds on them. (Absent: just `i`.) */
  hexes?: number[]
  /** a town's or village's square: the hex its streets grow from (a ferry village's is beside its landing) */
  centre?: number
}

/** A ferry across one of the seas: from landing `a` to landing `b` (indices into `places`), both ways. */
export interface Ferry {
  a: number
  b: number
  /** hexes of open water between the landings */
  hexes: number
  name: string
  /** ferry: anyone pays the fare; regent: free once the orc camps `camps` (indices into the world's lairs) are all
   *  broken; ship: free once the trains have built the ship (SHIP_COST, given at the slipway `a`) */
  kind?: 'ferry' | 'regent' | 'ship'
  camps?: number[]
}

/** A mine worked out and left long ago, or another building left standing: a player can open it again cheaply,
 *  at its old depth (a mine or quarry) or level (the rest). */
export interface OldMine {
  /** where its head stands (open ground) and the deposit it digs (that hex, or the mountain next to it) */
  i: number
  dig: number
  depth: number
  /** a building other than a mine or quarry (dig is then its own hex), and the level it was left at */
  kind?: OldBuilding
  level?: number
}
export type OldBuilding = 'lumber_camp' | 'hunting_lodge' | 'beehive' | 'docks'

export interface NomadWorld {
  /** where the trains set out from (the far west), and how far around it a player may start */
  start: { col: number; row: number; radius: number }
  /** the town in the far east every train is making for */
  goal: Place
  places: Place[]
  ferries: Ferry[]
  mines: OldMine[]
  /** the NPC roads linking each island's places (by index into places): paved between the towns and trading
   *  villages, dirt out to outposts; the hexes each runs over, in order */
  roads: NpcRoad[]
}

export interface NpcRoad { a: number; b: number; paved: boolean; path: number[] }
