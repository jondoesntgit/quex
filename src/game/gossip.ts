/** Gossip: what the folk of a nomad world's towns, villages, outposts and herders' camps talk about, and what a
 *  camp learns by stopping to listen (free, once a day at each place within its reach).
 *
 *  Each place's folk know their own trade's talk:
 *    - miners: galena in the hills (silver), old mines worth opening again, the dragon;
 *    - herders: orc, goblin and troll camps (where they were seen moving lately), the dragon;
 *    - everyone else: the villages, outposts and crossings further on, the orc camps, legends of silver.
 *  The folk talk only of their own island (the seas between: see islandOf).
 *  A rumour is always true: it names the thing, says which way it lies and roughly how far, and the map shows the
 *  land round it to the camp that heard it. Rumours are each player's own: what one camp hears stays under its own
 *  haze (Village.rumoured), so nobody else's listening spoils the news for you. Land anyone has actually seen is on
 *  everyone's map (the fog of war is shared), so only things nobody has seen and this camp hasn't heard of yet are
 *  worth telling; the folk pick one, the same for any two camps that know the same on the same day.
 *
 *  Pure, like the rest of the rules. */
import { distance, spiral, toCube } from '../world/hex'
import { islandOf } from '../world/modes'
import { rngFor } from '../world/rng'
import type { Place, World } from '../world/types'
import { campsOf } from './camps'
import { CAMP_RADIUS, HERD_ROAM, oldMineAt, oldSiteText } from './nomad'
import type { GameState, ISODate, Village } from './types'

/** Places whose folk will talk. */
export const GOSSIPS: Place['kind'][] = ['town', 'post', 'ferry', 'mine', 'lumber', 'herders', 'castle', 'regent', 'goal']
/** How far afield the talk goes (hexes). */
export const GOSSIP_REACH = 90

export interface Rumour {
  kind: 'silver' | 'dragon' | 'orcs' | 'place' | 'mine'
  text: string
  col: number
  row: number
  /** hexes round it shown on the map */
  radius: number
}

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east']
/** Which way b lies from a, in words. */
export function direction(a: { col: number; row: number }, b: { col: number; row: number }): string {
  const ca = toCube(a.col, a.row), cb = toCube(b.col, b.row)
  // flat-top hexes: x along columns, y down the rows
  const x = (cb.q - ca.q) * 1.5, y = (cb.r - ca.r + (cb.q - ca.q) / 2) * Math.sqrt(3)
  const a8 = Math.round(Math.atan2(y, x) / (Math.PI / 4))
  return COMPASS[(a8 + 8) % 8]
}
const far = (d: number) => (d < 12 ? 'not far' : d < 30 ? `a day or two's roll` : d < 60 ? 'a long way' : 'very far')

/** The places a camp can listen at: NPC places within its reach. */
export function gossipsNear(world: World, v: Village): Place[] {
  if (!world.nomad || v.trek) return []
  return world.nomad.places.filter((p) => GOSSIPS.includes(p.kind) && distance(p, v) <= CAMP_RADIUS)
}

/** Has this camp listened at this place today? */
export const heardToday = (v: Village, place: number, date: ISODate) => !!v.heard && v.heard.date === date && v.heard.places.includes(place)

/** The hexes a camp knows of: what anyone has seen, and what it alone has heard of. */
export const knownTo = (s: GameState, v: Village | undefined) => new Set([...s.revealed, ...(v?.rumoured ?? [])])

/** The hexes a player knows only from their own camp's gossip (under a haze on their map until someone sees them). */
export function hearsayOf(s: GameState, playerId: string | null): number[] {
  if (!playerId) return []
  const v = Object.values(s.villages).find((o) => o.playerId === playerId)
  if (!v?.rumoured?.length) return []
  const seen = new Set(s.revealed)
  return v.rumoured.filter((i) => !seen.has(i))
}

/** What the folk at a place tell this camp today (null: nothing new to tell it). */
export function rumourAt(world: World, s: GameState, v: Village, place: number, date: ISODate): Rumour | null {
  const p = world.nomad?.places[place]
  if (!p) return null
  const seen = knownTo(s, v)
  const unseen = (col: number, row: number) => !seen.has(row * world.width + col)
  // the folk talk of their own island: what lies over the sea is for its own folk to tell
  const isle = islandOf(p.col, world.width)
  const near = (c: { col: number; row: number }) => distance(c, p) <= GOSSIP_REACH && islandOf(c.col, world.width) === isle
  const where = (c: { col: number; row: number }) => `${far(distance(p, c))} to the ${direction(p, c)}`
  const out: Rumour[] = []
  const silver = () => {
    for (const c of world.cells) if (c.resource === 'silver' && unseen(c.col, c.row) && near(c))
      out.push({ kind: 'silver', col: c.col, row: c.row, radius: 2, text: `There's galena in a mountain ${where(c)}: silver, they swear, for anyone with a mine.` })
  }
  const dragon = () => {
    for (const c of campsOf(s)) if (c.lair.kind === 'dragon' && unseen(c.lair.col, c.lair.row) && near(c.lair))
      out.push({ kind: 'dragon', col: c.lair.col, row: c.lair.row, radius: 2, text: `A dragon dens ${where(c.lair)}. Nobody who went looking came back.` })
  }
  const orcs = () => {
    for (const c of campsOf(s)) if (c.lair.kind !== 'dragon' && unseen(c.lair.col, c.lair.row) && near(c.lair)) {
      const raided = (s.camps?.[c.idx]?.raids ?? 0) > 0
      const who = c.lair.kind === 'orcs' ? 'Orcs' : c.lair.kind === 'goblins' ? 'Goblins' : 'A troll'
      out.push({ kind: 'orcs', col: c.lair.col, row: c.lair.row, radius: 2,
        text: `${who} of ${c.name} ${c.lair.kind === 'trolls' ? 'was' : 'were'} seen ${raided ? 'licking their wounds' : 'on the move'} ${where(c.lair)}. Keep your wagons near a village or a castle.` })
    }
  }
  const places = () => {
    for (const [k, q] of world.nomad!.places.entries()) if (k !== place && unseen(q.col, q.row) && near(q))
      out.push({ kind: 'place', col: q.col, row: q.row, radius: q.kind === 'herders' ? HERD_ROAM : 3, text: q.kind === 'herders' ? `${q.name[0].toUpperCase() + q.name.slice(1)} pitch their tents ${where(q)}, and graze their flocks within ${HERD_ROAM} hexes of them, a different pasture each day.` : q.kind === 'goal' ? `Dawnhaven lies ${where(q)}, they say, past the last sea.` : `${q.name[0].toUpperCase() + q.name.slice(1)} is ${where(q)}${q.kind === 'ferry' || q.kind === 'regent' || q.kind === 'slipway' ? ', where the boats go over' : ''}.` })
  }
  const mines = () => {
    for (const m of world.nomad!.mines) {
      const c = world.cells[m.i]
      if (oldMineAt(world, s, m.i) && unseen(c.col, c.row) && near(c))
        out.push({ kind: 'mine', col: c.col, row: c.row, radius: 2, text: m.kind ? `There's ${oldSiteText(world, m)}, ${where(c)}, standing empty: it would open again for a little timber.` : `There's an old ${world.cells[m.dig].resource === 'stone' ? 'quarry' : 'mine'} ${where(c)}, worked out at the top and left${m.depth > 1 ? `, its shaft still ${m.depth} levels deep` : ''}: it would open again for a little timber.` })
    }
  }
  if (p.kind === 'mine') { silver(); mines(); dragon() }
  else if (p.kind === 'herders') { orcs(); dragon() }
  else { places(); orcs(); silver() }
  if (!out.length) { places(); orcs(); silver(); mines() }
  if (!out.length) return null
  // nearer news first: the folk talk most of what's close
  out.sort((a, b) => distance(a, p) - distance(b, p))
  const rng = rngFor(world.seed, 'gossip', place, date)
  const pick = Math.floor(Math.pow(rng(), 2) * Math.min(out.length, 8))
  return out[pick]
}

/** The hexes a rumour shows. */
export const rumourHexes = (world: World, r: Rumour) =>
  spiral(r, r.radius).filter((o) => o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height).map((o) => o.row * world.width + o.col)
