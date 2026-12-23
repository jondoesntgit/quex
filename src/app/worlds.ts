/** The worlds on the live site.
 *  - FAMILY: the friends-and-family playtest. Anyone can look; only its
 *    players (and people its admins let in) can play.
 *  - SANDBOX: open to anyone on the internet who wants to try Quex. */
import { shareBase } from './site'
export const FAMILY_WORLD = 'quex-season-1'
export const SANDBOX_WORLD = 'quex-sandbox'
/** the nomad world (see src/world/modes.ts): a small party's wagon trains crossing from west to east */
export const NOMAD_WORLD = 'quex-nomad-1'
/** Worlds that go on with no last day (the family world, at its players' wish; still closed to newcomers). */
export const ENDLESS_WORLDS: readonly string[] = [FAMILY_WORLD]
export const isEndless = (seed: string) => ENDLESS_WORLDS.includes(seed)

/** A world's short name, for the world switcher's chip. */
export const shortName = (seed: string) =>
  seed === FAMILY_WORLD ? 'Family' : seed === SANDBOX_WORLD ? 'Sandbox' : seed === NOMAD_WORLD ? 'Nomad' : seed

export const worldName = (seed: string) =>
  seed === FAMILY_WORLD ? 'the family playtest world' : seed === SANDBOX_WORLD ? 'the sandbox' : seed === NOMAD_WORLD ? 'the nomad world' : `world "${seed}"`

/** A link to the game in this world (always names the world, so it works whatever the visitor's default is).
 *  `share`: for someone else to open (in the app, the live site's address). */
export function worldUrl(seed: string, params: Record<string, string> = {}, share = false): string {
  const u = new URL(share ? shareBase() : location.origin + location.pathname)
  u.searchParams.set('seed', seed)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  return u.toString()
}

/** Look around the family playtest world without joining it. */
export const familyPreviewUrl = () => worldUrl(FAMILY_WORLD, { preview: '1' })
