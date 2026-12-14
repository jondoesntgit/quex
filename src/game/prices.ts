/** What goods are worth, worked out from the rules: the work that goes into each.
 *
 *  A worker's day at raw work (cutting timber, digging ore, fishing, quarrying) is worth DAY grain (a load of grain is
 *  the unit of worth). A day at a craft (a mill, a smithy, a kiln, a smelter) is worth CRAFT times that. So:
 *    - a raw good from a crew is worth the crew's days over what it brings in (timber: a lumber camp's 2 workers
 *      bring in 3 loads, so a load is worth 2);
 *    - a made good is worth its inputs and its crew's days, over what comes out, from the cheapest way to make it;
 *    - a smelted metal is worth its ore, its charcoal and the smelters' days, over the metal that comes out;
 *    - silver is money: always COPPER_PER_SILVER copper.
 *  What nobody makes (crops, flocks, game, gathered goods, loot, trophies, livestock) keeps the worth it's given in
 *  market.ts. With these rules a copper bar is worth about two days of a worker's labour, so a worker's day comes to
 *  about half a copper (see the Help and the Almanac).
 *
 *  Pure: it reads only the static rules in data.ts, so it can run as the game loads. */
import { BUILDINGS, MINE_RATE, ORES, STATION_RATE, WORKERS, type BuildingId, type Good, type Goods } from './data'

/** A raw worker's day, in grain. */
export const DAY = 3
/** A craftsman's day is worth this much more. */
export const CRAFT = 1.5
/** Silver is money: this many copper. */
export const COPPER_PER_SILVER = 10
/** Raw goods priced by the crew that brings them in. */
const CREWS: [Good, BuildingId, number][] = [
  ['timber', 'lumber_camp', BUILDINGS.lumber_camp.produces!.timber!],
  ['stone', 'quarry', MINE_RATE.quarry!],
  ['fish', 'shore_fishery', BUILDINGS.shore_fishery.produces!.fish!],
  ...(['copper_ore', 'chalcopyrite', 'limonite', 'iron_ore', 'magnetite', 'silver_ore', 'coal'] as Good[]).map((g): [Good, BuildingId, number] => [g, 'mine', MINE_RATE.mine!]),
]
/** Metals come from smelting (below), whatever else makes them. */
const SMELTED = new Set<Good>(['copper', 'iron', 'silver'])
/** A bloomery fired hotter runs pig iron instead: half again the charcoal, and less metal (see produce in reducer.ts). */
export const PIG_FUEL = 1.5
export const PIG_YIELD = 0.85

const crew = (id: BuildingId) => WORKERS[id] ?? 1
const worth = (v: Record<string, number>, g: Goods) => Object.entries(g).reduce((a, [x, n]) => a + v[x] * (n ?? 0), 0)

/** Every good's worth in grain, from `base` (the hand-set worth, for what nobody makes, and to share a workshop's
 *  worth between the things it makes at once, like charcoal and its pitch). */
export function priced<T extends Record<Good, number>>(base: T): T {
  const v: Record<string, number> = { ...base }
  for (const [g, id, n] of CREWS) v[g] = (crew(id) * DAY) / n
  const routes: { consumes: Goods; produces: Goods; days: number }[] = []
  for (const d of Object.values(BUILDINGS)) {
    // the old dairy, and a nomad's workshop wagon (half a workshop's output, on the road), don't set prices
    if (d.legacy || d.id === 'workshop_wagon' || d.smelts) continue
    const rs = d.recipes?.length ? d.recipes : d.consumes && d.produces ? [{ consumes: d.consumes, produces: d.produces }] : []
    for (const r of rs) if (Object.keys(r.consumes).length) routes.push({ consumes: r.consumes, produces: r.produces, days: crew(d.id) * DAY * CRAFT })
  }
  // made goods feed each other (charcoal into metal into tools...): settle them together
  for (let it = 0; it < 60; it++) {
    const metal: Partial<Record<Good, number>> = {}
    const smelt = (g: Good, x: number) => { if (!(metal[g]! <= x)) metal[g] = x }
    for (const [ore, o] of Object.entries(ORES) as [Good, NonNullable<(typeof ORES)[Good]>][]) {
      const work = (crew(o.station) * DAY * CRAFT) / STATION_RATE + (o.with ? (crew(o.with) * DAY * CRAFT) / STATION_RATE : 0)
      smelt(o.metal, (v[ore] + o.fuel * v.charcoal + work - worth(v, o.byproduct ?? {})) / o.yield)
      if (o.metal === 'iron') smelt('pig_iron', (v[ore] + o.fuel * PIG_FUEL * v.charcoal + work) / (o.yield * PIG_YIELD))
    }
    v.copper = metal.copper!
    v.iron = metal.iron!
    v.silver = v.copper * COPPER_PER_SILVER
    const best: Record<string, number> = {}
    for (const r of routes) {
      const cost = worth(v, r.consumes) + r.days
      const share = worth(base, r.produces)
      for (const [g, n] of Object.entries(r.produces)) {
        if (SMELTED.has(g as Good) || !n) continue
        const x = (cost * ((base[g as Good] * n) / share)) / n
        if (!(best[g] <= x)) best[g] = x
      }
    }
    // pig iron: from a hot bloomery, or a blast furnace if that's cheaper
    best.pig_iron = Math.min(best.pig_iron ?? Infinity, metal.pig_iron!)
    Object.assign(v, best)
  }
  for (const k of Object.keys(v)) v[k] = Math.round(v[k] * 1000) / 1000
  return v as T
}
