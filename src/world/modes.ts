/** Worlds that play by different rules, by seed. A nomad world (wagon trains crossing a long strip of land
 *  from west to east, see src/game/nomad.ts) is a world whose seed is listed here or starts with "nomad-"
 *  (for trying one out offline). */
export interface NomadSpec {
  /** the town in the far east the trains are making for */
  goal: string
}

export const NOMAD_WORLDS: Record<string, NomadSpec> = {
  'quex-nomad-1': { goal: 'Dawnhaven' },
}

export const nomadSpec = (seed: string): NomadSpec | null =>
  NOMAD_WORLDS[seed] ?? (seed.startsWith('nomad-') ? { goal: 'Dawnhaven' } : null)

/** A nomad world's map: three times the usual width (the journey runs west to east), a little taller. */
export const NOMAD_SIZE = { regionsX: 12, regionsY: 5, regionSize: 32 }
/** Where the seas cross the strip, as a share of its width: each one a ferry crossing. */
export const NOMAD_SEAS = [0.3, 0.55, 0.8]
