/** Worlds that play by different rules, by seed. A nomad world (wagon trains crossing a long strip of land
 *  from west to east, see src/game/nomad.ts) is a world whose seed is listed here or starts with "nomad-"
 *  (for trying one out offline). */
export interface NomadSpec {
  /** the town in the far east the trains are making for */
  goal: string
  /** the party log: each train's leader can write journal entries every other player in the world reads */
  partyLog?: boolean
}

export const NOMAD_WORLDS: Record<string, NomadSpec> = {
  'quex-nomad-1': { goal: 'Dawnhaven', partyLog: true },
}

export const nomadSpec = (seed: string): NomadSpec | null =>
  NOMAD_WORLDS[seed] ?? (seed.startsWith('nomad-') ? { goal: 'Dawnhaven', partyLog: true } : null)

/** Whether this world keeps a party log (a world setting, see NomadSpec). */
export const hasPartyLog = (seed: string) => !!nomadSpec(seed)?.partyLog

/** A nomad world's map: a long, low strip (480 x 96), so the journey runs east and not much north or south. */
export const NOMAD_SIZE = { regionsX: 15, regionsY: 3, regionSize: 32 }
/** Where the seas cross the strip, as a share of its width: five islands between them, each a stage of the journey. */
export const NOMAD_SEAS = [0.2, 0.4, 0.6, 0.8]

/** What each island is like (west to east), the journey's five stages:
 *  1. home: lush, with a big trading town by the start, plenty of pasture and every resource;
 *  2. settled: good land, a trading village at the landing and another before the next crossing;
 *  3. the marches: drier and thinner; a regent's castle by the shore, whose ship carries the trains on only once
 *     the three orc camps that plague it are broken;
 *  4. the waste: cold, dry and bare, nobody to trade with or shelter by, food hard to find; nobody sails from
 *     it, so the trains have to build a ship together (planks, cloth, pitch, iron) to cross the last sea;
 *  5. the far shore, with Dawnhaven on its west side, a little way in from the landing.
 *  moist/temp shift the climate; food is the share of food deposits (grain, game, fish) that stay; danger sets the
 *  monster camps (0 none, 3 the worst). */
export interface IslandSpec { name: string; moist: number; temp: number; food: number; danger: number; /** monster camps on it (besides the regent's three) */ camps: number }
export const ISLANDS: IslandSpec[] = [
  { name: 'the home island', moist: 0.12, temp: 0.08, food: 1.4, danger: 0, camps: 0 },
  { name: 'the settled island', moist: 0.04, temp: 0.03, food: 1, danger: 1, camps: 4 },
  { name: 'the marches', moist: -0.14, temp: 0, food: 0.6, danger: 2, camps: 4 },
  { name: 'the waste', moist: -0.26, temp: -0.2, food: 0.25, danger: 3, camps: 10 },
  { name: 'the far shore', moist: 0.04, temp: 0.05, food: 1, danger: 1, camps: 3 },
]
/** Which island a column is on (by the seas' middles). */
export const islandOf = (col: number, width: number) => NOMAD_SEAS.filter((f) => col >= f * width).length
