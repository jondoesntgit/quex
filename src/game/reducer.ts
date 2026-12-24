/** The whole game is: world seed + ordered list of events -> state.
 *  `apply` is deterministic (all randomness is seeded from event ids), so every
 *  client replaying the same log sees the same world. Invalid events are
 *  ignored with a log line rather than throwing, because logs are shared.
 */
import { distance, line, neighbours, spiral } from '../world/hex'
import { rngFor } from '../world/rng'
import { hasTrees, isOpen, isVillageSite, MOUNTAIN_TERRAIN, treeCount, type Land } from '../world/land'
import type { Feature, Resource, Terrain, World } from '../world/types'
import { addDays, CROP_SEASON, daysBetween, isSabbath, playerDate, weekSeason, weekday, type WeekSeason } from './calendar'
import {
  costIn, wallsFor, WALL_NAME, GOODS, FITTINGS, type Wall, type Walls,
  LIVESTOCK, ACTIONS, BUILDINGS, GRAINS, MILLED, isGrain, SEED_PER_FIELD, seedOf, seedPerField, FUEL_PEOPLE, ROAD_TEAM, TOOL_FAMILIES, producesIn, DEEPEN_COST, EAT, FOOD_SCALE, GOOD_LABEL, foodUnit, gatherAmount, SALT_PER_OLD, HEADS, type BuildingId, type ToolFamily, FOOD, GATHER, HABIT_PRESETS, MAX_HABIT_SLOTS, MINE_RATE, DEEP_DIG, DEPTH_YIELD, GEM_ODDS, MUSHROOMS, MANURE_LIFT, DOCK_BOATS, ORES, PERFECT_DAYS_PER_SLOT, RAIN_BONUS, STREAK_MAX, STREAK_STEP, STATION_RATE, stationOres,
  PLAN_SIZES, SIZE_POINTS, SIZE_RANK, type ActionKind, type BuildingDef, type Good, type Goods, type TaskSize,
} from './data'
import { barterProblem, noteTrade, VALUE, VESSELS, WEIGHT, weightOf } from './market'
import { shown, shownCost } from './amount'
import { influx, originFor, travelFood, TRAVEL_DAYS } from './immigrants'
import { CITY_RADIUS, COBBLE_COST, HOMES, claimCity, starterFor, homeFits, homesCap, cottageFor, homesStorage, hexAt, isDwelling, levelling, levelWorld, paveable, relayout, validKey } from './city'
import { THIRST, THIRSTY, WELL_COST, clayLeft, clayRenews, hasWater, waterAt, winterWater } from './water'
import { CARRY_EACH, GRIND_LOAD, QUERNS, idle, people, spare, staffing, needOf, jobs, toolMult, toolsAtWork, wearTools, sownOf, setSowPace } from './workers'
import { leadOut, settleStables, beastsAtWork, breed, CART_LOAD, DONKEY_LOAD, HOUND_LIFT, HOUNDS, SHEEPDOG_LIFT, dogJobs, dungNeed, dungOf, dungShare, feedDogs, stableRoom, whelp } from './livestock'
import { emptyFlock, flock, flockOf, otherPens, rehome, CHEESE_PER_HEAD, WOOL_PER_HEAD, CULL_RATE, FEED_PER_HEAD, LEAN_CULL, LEAN_DAYS, age, dailyYield, heads, lamb, mutton, pastureCap, sheepOf, slaughter } from './herds'
import { strongholdAt, wallsAfter } from './strongholds'
export { clayAt, clayLeft, clayRenews, mountainSpring } from './water'
import { GEAR, OLD_GEAR, PER_PALISADE, RATION, WAIT_DAYS, eat, foodValue, garrison, gearWith, nightsOf, stationed, troopsAt, type Detachment } from './garrison'
import { CAMP_GROWTH, MAX_INTEL, MAX_PRESSURE, QUIET_DAYS, RAID_PRESSURE, RAID_RANGE, campAt, campsOf, defend, fight, tallyText, type Camp, type Fitting, type Group } from './camps'
import { STRATEGIES, type Fate } from './battle'
import { type Odds, maxDepth, stoneFactor, reserveAt, DEPLETION_FROM, DUNGEON, HUNT_SHARE, dig, dungeonUnder, gameLeft, hunt, huntRange, leftAt, levels, mineDig } from './deposits'
import { GOSSIPS, heardToday, rumourAt, rumourHexes } from './gossip'
import { workArea, WORK } from '../world/sight'
import { AID_MORALE, BAREFOOT_MORALE, CLOTHES_FROM, RAGGED_FUEL, RAGGED_MORALE, SICK_EASE, WEAR_NIGHTS, aidProblem, aidedToday, callForAid, todayOf, wear } from './clothes'
import { inWork, WORK_SPEED, MOVED_WORK, carried, carryCap, tentsPitched, TENT_SLEEPS, roadNews, shipsFor, type Trek, herdersNear, shipLeft, linkCamps, sharedFor, ANVIL_WEAR, REOPEN_COST, REOPEN_SIZE, oldMineAt, oldMineKind, CAMP_RAID_REACH, shelterOf, CAMP_RADIUS, CAMP_SCOUT, CAMP_SIGHT, GOAL_REACH, HAY_CUT, HAY_LAND, HEARTH_CAP, arrange, campProblem, fareValue, isMobile, planTrek, placeAt, reaches, trekEnd, trekStep, trekTimes, wagonSpotProblem, type LandFn } from './nomad'
import { START_RADIUS } from '../world/nomad'
import { GOALS, GOAL_KEPT, GOAL_KINDS, GOAL_MAX, GOAL_PAYDAY, weekStart, GREETINGS, FAR_PLACES, PEDDLER_DAYS, goalFood, goalShare, goalWeek, habitDay, peddlerLb, trinketFor } from './goals'
import { ISLANDS, hasPartyLog, islandOf } from '../world/modes'
import { OXEN_PER_WAGON, OX_SHEEP, WEAK_OXEN, appetite, campPasture, grazeNight, grazeOut, weakOxen, type GrazeNight } from './graze'
import { bigWagons, cartCarry, cartsAway, cartsHome, holds, pullers, storeWagonsHome, stowPlanProblem, wagonsAway, weatherNight, type StowPlan } from './cover'
import type { Arrival, Building, Caravan, DayRecord, Home, Factor, GameEvent, GameState, ISODate, JournalEntry, LogEntry, NightStart, Player, Source, Token, TradeRoute, Village } from './types'
export type { Factor, Source } from './types'

export function newGame(world: World, seasonStart: ISODate): GameState {
  return {
    headsScaled: true,
    cheeseRations: true,
    startersPlaced: true,
    wellsMoved: true,
    moralePercent: true,
    livestock: true,
    orcWarning: true,
    foodUpdate: true,
    worldSeed: world.seed,
    seasonStart,
    players: {},
    villages: {},
    caravans: [],
    lairs: world.lairs.map((l) => ({ ...l, cleared: false })),
    revealed: [],
    log: [],
    woods: {},
    version: 0,
  }
}

// ------------------------------------------------------------------ selectors

export function ensureDay(p: Player, date: ISODate): DayRecord {
  return (p.days[date] ??= {
    date, slots: PLAN_SIZES.map((size) => ({ size, status: 'none' })), habitsDone: [], frozen: false, ticked: false,
  })
}

/** How far a scouting party sees: three hexes with a whole action, two with half. */
export function scoutRadius(v: Village, strength: number): number {
  if (v.nomad) return strength >= 1 ? CAMP_SCOUT.full : CAMP_SCOUT.half
  return strength >= 1 ? 3 : 2
}

/** Would scouting from this hex show any land you haven't seen? (A hex of unknown land always would.) */
export function scoutsNew(world: World, s: GameState, col: number, row: number, radius: number): boolean {
  return spiral({ col, row }, radius).some((o) => o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height && !s.revealed.includes(cellIndex(world, o.col, o.row)))
}

export function dayScore(d: DayRecord | undefined): number {
  if (!d) return 0
  return (d.slots ?? []).reduce((a, s) => a + SIZE_POINTS[s.size] * (s.status === 'full' ? 1 : s.status === 'half' ? 0.5 : 0), 0)
}

// ------------------------------------------------------------------ days off

/** What a day's slots planned off (and not done after all) add to its score for morale: half their points, the
 *  neutral middle, so a slot off neither cheers the village nor disappoints it. The work counts them as not done. */
export function offPoints(d: DayRecord | undefined): number {
  return (d?.slots ?? []).reduce((a, s) => a + (s.off && s.status !== 'full' ? SIZE_POINTS[s.size] / 2 : 0), 0)
}
/** A lighter day done: some slots planned off, and every other one done. It holds the perfect-day streak (as a
 *  Saturday does) without adding to it. */
export function lightDayDone(d: DayRecord | undefined): boolean {
  return !!d && d.slots.some((s) => s.off && s.status !== 'full') && d.slots.every((s) => s.off || s.status === 'full')
}
/** Until when (the player's own clock) a sick day can be called. */
export const SICK_BY_HOUR = 12
/** The player's clock hour at a moment. */
export const localHour = (p: Player, at: string) => new Date(Date.parse(at) + p.tz * 60_000).getUTCHours()

// ------------------------------------------------------------------ vacations

/** Is the player away on vacation now? */
export const onVacation = (p: Player) => !!p.vacations?.some((x) => !x.until)
/** The vacation a day is part of, if any (counting the day the player left and the day they came back). */
export const vacationOf = (p: Player, date: ISODate) => p.vacations?.find((x) => date >= x.from && (!x.until || date <= x.until))
/** Is a day one of a vacation's whole days, away from morning to night (not the day the player left or came back)?
 *  There are no tasks or habits to tick on it. */
export function vacationDay(p: Player, date: ISODate): boolean {
  const x = vacationOf(p, date)
  return !!x && date > x.from && (!x.until || date < x.until)
}
/** Does the village stand still tonight: no work, no meals, no morale change, no newcomers, no lambs, no raids? A
 *  vacation's whole days do; the day the player left and the day they came back do too, unless at least
 *  REST_SCORE of the day's tasks were done (then the night goes as usual). */
export function stillNight(p: Player, d: DayRecord | undefined, date: ISODate): boolean {
  if (!vacationOf(p, date)) return false
  return vacationDay(p, date) || dayScore(d) < REST_SCORE
}
/** How long a vacation is kept once it's over: long enough for any day it touched to be filled in. */
const VACATION_KEPT = 14
/** How many days back a parent or world admin can date a vacation they put someone on. */
export const VACATION_BACK = 7
const AWAY = "You're on vacation: tap “I'm back” under Account first"
const WAS_AWAY = 'You were away on vacation that day'
/** A habit's name: something, and short. */
const habitNameProblem = (name: unknown) => (typeof name !== 'string' || !name.trim() ? 'Give the habit a name' : name.trim().length > 40 ? 'Keep the name under 40 letters' : null)
/** A habit's weekdays (0 = Sunday): unset for every day, or at least one. */
const habitDaysProblem = (days: unknown) =>
  days === undefined ? null : !Array.isArray(days) || !days.length || days.some((x) => !Number.isInteger(x) || x < 0 || x > 6) ? 'Pick the days of the week it\'s due' : null
const awayProblem = (p: Player, date: ISODate) => (vacationDay(p, date) ? (onVacation(p) && !vacationOf(p, date)?.until ? AWAY : WAS_AWAY) : null)

export function cellIndex(world: World, col: number, row: number) {
  return row * world.width + col
}

/** An outpost holds one hex more than the radius it was founded with (a camp 1, a full outpost 2). */
export function outpostRadius(o: object): number {
  return ((o as { radius?: number }).radius ?? 1) + 1
}

export function territory(v: Village): { col: number; row: number; radius: number }[] {
  // a nomad camp works the land round its hearth wagon, and nothing while it is on the road
  if (v.nomad) return v.trek ? [] : [{ col: v.col, row: v.row, radius: CAMP_RADIUS }]
  return [{ col: v.col, row: v.row, radius: VILLAGE_RADIUS }, ...v.outposts.map((o) => ({ col: o.col, row: o.row, radius: outpostRadius(o) }))]
}

export function inTerritory(v: Village, col: number, row: number): boolean {
  if (v.nomad) return inWork(v, col, row)
  return territory(v).some((t) => distance(t, { col, row }) <= t.radius)
}

export function territoryCells(world: World, v: Village): number[] {
  if (v.nomad && v.work && !v.trek) return [...v.work]
  const out = new Set<number>()
  for (const t of territory(v)) {
    for (const o of spiral(t, t.radius)) {
      if (o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height) out.add(cellIndex(world, o.col, o.row))
    }
  }
  return [...out]
}

/** Village territory radius, and the empty hexes required between a new
 *  village's territory and anyone else's. */
/** Rules that changed on 2026-11-18 apply only to events from this moment on,
 *  so replaying older events still gives everyone the villages they had:
 *  - half-done (½) action tokens can no longer be spent (alone: see spentToken);
 *  - unspent tokens last until the end of winter (Saturday night) instead of a day
 *    (and from KEEP_TOKENS_FROM, for good). */
export const WEEKLY_TOKENS_FROM = '2026-11-18T22:00:00.000Z'
/** From this moment unspent actions never expire: they keep until the world's
 *  season ends (before it, winter cleared them each Saturday night). */
export const KEEP_TOKENS_FROM = '2026-11-21T12:00:00.000Z'

/** From this moment Saturday is the Sabbath: there are no tasks to tick (only
 *  habits), and the night counts the day like a frozen one, so resting never
 *  costs the village morale or growth. */
export const SABBATH_FROM = '2026-11-21T12:00:00.000Z'
/** A Sabbath's score for the night's tick: the same floor a freeze gives. */
export const REST_SCORE = 60
/** From this moment newcomers settle on the winter night itself (Saturday night), if nobody went hungry on it;
 *  before, they came the night after (Sunday), if Saturday hadn't gone hungry. */
export const SETTLE_SATURDAY_FROM = '2026-12-08T14:00:00.000Z'
/** Morale is a percentage: the buildings make morale/100 of what they would. It settles at MORALE_BASE (100%),
 *  and stays between MORALE_MIN and MORALE_MAX. */
export const MORALE_BASE = 100
export const MORALE_MIN = 50
export const MORALE_MAX = 150
/** Morale (%) a village needs before newcomers settle. */
export const GROW_MORALE = 75
/** What morale does to the work: 100% is ×1. */
export const moraleK = (v: Village) => v.morale / 100
/** Morale kept in its range and to whole percents. */
export const cheer = (m: number) => Math.round(Math.max(MORALE_MIN, Math.min(MORALE_MAX, m)))
/** From this moment, yesterday's tasks can still be ticked off (raised, never
 *  lowered) after its night has passed: the late ticks earn their action and
 *  score, and the village gets the extra share of that night's harvest. */
export const LATE_TICKS_FROM = '2026-11-19T02:15:00.000Z'

/** From this moment a road across a river is a bridge: it needs a medium task. */
export const BRIDGES_FROM = '2026-11-19T03:30:00.000Z'

/** Does this hex carry a river (where a road would need a bridge)? */
export function hasRiver(world: World, col: number, row: number) {
  const c = world.cells[cellIndex(world, col, row)]
  return !!c && c.riverTo !== -1 && c.tier > 0
}

/** The task size an action needs here: a road over a river is a bridge (medium), and so is a paved
 *  road laid over a river where the village has no road (bridge) yet. */
export function actionSize(world: World, action: ActionKind, col: number, row: number, at: string, v?: Village): TaskSize {
  if (action === 'road' && at >= BRIDGES_FROM && hasRiver(world, col, row)) return 'medium'
  if (action === 'pave' && v && hasRiver(world, col, row) && !v.roads.includes(cellIndex(world, col, row))) return 'medium'
  return ACTIONS[action].size
}

/** Is this a late tick: raising a task on a day whose night has already passed, the day before the event's own day? */
function lateTick(p: Player, ev: { at: string; date: ISODate }) {
  return ev.at >= LATE_TICKS_FROM && !!p.days[ev.date]?.ticked && ev.date === addDays(playerDate(ev.at, p.resetHour, p.tz), -1)
}

/** From this moment a player can fill in the whole week so far, not just yesterday: on any day from Sunday to Friday,
 *  every day since Sunday can have its tasks ticked off, its habits kept and its water added (raised, never lowered),
 *  for people who keep track on paper and check in a few times a week. Friday is the last chance: the Saturday night
 *  (newcomers, the week's growth) is worked out with the week as it stands. The nights already passed are worked out
 *  again with the better days (see amendNights). */
export const CATCH_UP_FROM = '2026-12-10T12:00:00.000Z'

/** The days a player can still fill in at a moment, oldest first: the week so far, Sunday to yesterday (none on a
 *  Saturday), plus yesterday's tasks by the older late-tick rule. */
export function catchUpDays(p: Player, at: string): ISODate[] {
  const today = playerDate(at, p.resetHour, p.tz)
  const w = weekday(today)
  if (at < CATCH_UP_FROM || w === 6) return at >= LATE_TICKS_FROM ? [addDays(today, -1)] : []
  return Array.from({ length: w }, (_, k) => addDays(today, k - w)).filter((d) => !p.joined || d >= p.joined)
}

/** Is this day from before the player's village was founded (nothing to tick there)? */
const beforeJoining = (p: Player, date: ISODate, at: string) => at >= CATCH_UP_FROM && !!p.joined && date < p.joined
const BEFORE_JOINING = 'Your village wasn\'t founded yet that day'

/** Can this past (already worked out) day still be filled in: is it in this week so far? */
export function canFillIn(p: Player, date: ISODate, at: string) {
  if (!p.days[date]?.ticked || at < CATCH_UP_FROM) return false
  const today = playerDate(at, p.resetHour, p.tz)
  return weekday(today) !== 6 && date < today && date >= addDays(today, -weekday(today))
}
const FILL_IN_CLOSED = 'That day is closed: the week so far (from Sunday) can be filled in until Friday'

export const VILLAGE_RADIUS = 3
export const FOUNDING_GAP = 3 // empty hexes between territories: new villages stand at least 2 * VILLAGE_RADIUS + FOUNDING_GAP + 1 = 10 hexes apart

/** Why a village can't be founded here (null = fine). */
export function foundingProblem(s: GameState, world: World, site: { col: number; row: number }): string | null {
  const cell = world.cells[cellIndex(world, site.col, site.row)]
  if (!cell || site.col < 0 || site.row < 0 || site.col >= world.width || site.row >= world.height) return 'Off the map'
  if (cell.tier === 0) return 'Villages must be on land'
  if (world.nomad) {
    // every wagon train sets out from the far west, side by side if they like
    if (distance(site, world.nomad.start) > START_RADIUS) return 'Wagon trains set out from the far west: pick a spot near the start'
    if (!mainland(world).has(cellIndex(world, site.col, site.row))) return 'An island: wagons can\'t roll off it. Pick a spot on the mainland'
    return campProblem(world, s, landFn(world, s), null, site.col, site.row)
  }
  const land = landAt(world, s, cellIndex(world, site.col, site.row))
  if (MOUNTAIN_TERRAIN.includes(land.terrain)) return 'Too steep: a village needs flat ground'
  else if (hasTrees(land)) return 'Thick woods: settle on open ground nearby (you can fell trees later)'
  else if (land.terrain === 'swamp') return 'Too boggy for a village square'
  else if (!isVillageSite(land)) return 'Too hilly for a village square: try the flat land below'
  if (s.lairs.some((l) => !l.cleared && l.col === site.col && l.row === site.row)) return 'Monsters live here'
  for (const v of Object.values(s.villages)) {
    if (territory(v).some((t) => distance(t, site) <= t.radius + VILLAGE_RADIUS + FOUNDING_GAP))
      return `Too close to ${v.name}`
  }
  return null
}

/** A nomad world's mainland: the land joined to the start (where the trains set out) without crossing water. Islands
 *  off it are no place to start: a train can't roll off one. */
const mainlands = new WeakMap<World, Set<number>>()
export function mainland(world: World): Set<number> {
  const hit = mainlands.get(world)
  if (hit) return hit
  const out = new Set<number>()
  const st = world.nomad?.start
  // the big trading town by the start stands on the mainland (else, the land nearest the start)
  const town = world.nomad?.places.find((p) => p.kind === 'town')
  const first = town ? town.i : st ? spiral(st, 6).map((o) => cellIndex(world, o.col, o.row)).find((i) => i >= 0 && i < world.cells.length && world.cells[i].tier > 0) : undefined
  if (first !== undefined) {
    out.add(first)
    const q = [first]
    while (q.length) {
      const i = q.pop()!
      const c = world.cells[i]
      for (const [nc, nr] of neighbours(c.col, c.row)) {
        if (nc < 0 || nr < 0 || nc >= world.width || nr >= world.height) continue
        const j = cellIndex(world, nc, nr)
        if (!out.has(j) && world.cells[j].tier > 0) { out.add(j); q.push(j) }
      }
    }
  }
  mainlands.set(world, out)
  return out
}

/** Every hex where founding is blocked by a neighbour (for map tinting). */
export function foundingBlockedCells(world: World, s: GameState): number[] {
  const out = new Set<number>()
  if (world.nomad) {
    // camps share the land, but every train starts in the far west: shade the land just beyond the start
    const st = world.nomad.start
    const main = mainland(world)
    for (const o of spiral(st, st.radius + 8)) {
      if (o.col < 0 || o.row < 0 || o.col >= world.width || o.row >= world.height) continue
      const i = cellIndex(world, o.col, o.row)
      // beyond the start, and the islands off it (no wagon can roll off one)
      if (distance(o, st) > st.radius || (world.cells[i].tier > 0 && !main.has(i))) out.add(i)
    }
    return [...out]
  }
  for (const v of Object.values(s.villages)) {
    for (const t of territory(v)) {
      for (const o of spiral(t, t.radius + VILLAGE_RADIUS + FOUNDING_GAP)) {
        if (o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height) out.add(cellIndex(world, o.col, o.row))
      }
    }
  }
  return [...out]
}

export interface LandNow extends Land {
  resource: Resource | null
  /** stumps among the trees (felled ones that haven't regrown yet) */
  stumps?: number
}

const WOOD_RESOURCES: readonly Resource[] = ['timber', 'game', 'berries']
/** landAt as a function of the hex alone (for nomad.ts). */
export const landFn = (world: World, s: GameState): LandFn => (i) => landAt(world, s, i)

/** A hex after player changes: felled trees leave open grass (and no more
 *  woodland resource); planted saplings grow into forest after 3 days. */
export function landAt(world: World, s: GameState, i: number, today?: ISODate): LandNow {
  const cell = world.cells[i]
  let terrain: Terrain = cell.terrain
  let feature: Feature | null = cell.feature
  let resource = cell.resource
  for (const v of Object.values(s.villages)) {
    if (v.cleared?.includes(i)) {
      feature = null
      if (terrain === 'forest') terrain = 'grass'
      if (resource && WOOD_RESOURCES.includes(resource)) resource = null
    }
    const p = v.planted.find((x) => x.cell === i)
    if (p) {
      const grown = !today || daysBetween(p.date, today) >= 3
      if (grown) terrain = 'forest'
      feature = grown ? 'oak3' : 'oak1'
    }
  }
  const w = s.woods?.[i]
  if (w) {
    const forest = terrain === 'forest'
    const open: Terrain = forest ? 'grass' : terrain
    const wood = resource && WOOD_RESOURCES.includes(resource) ? null : resource
    if (w.n > 0) {
      feature = `${w.kind}${w.max}` as Feature
      // planted trees make a forest once there are two of them
      return { terrain: forest || w.n >= 2 ? 'forest' : terrain, feature, resource, tier: cell.tier, stumps: w.max - w.n }
    }
    return { terrain: open, feature: w.young > 0 ? 'saplings' : null, resource: wood, tier: cell.tier }
  }
  return { terrain, feature, resource, tier: cell.tier }
}

/** Trees standing on a hex now. */
export function standingTrees(world: World, s: GameState, i: number): number {
  const w = s.woods?.[i]
  return w ? w.n : hasTrees(landAt(world, s, i)) ? treeCount(world.cells[i]) : 0
}
/** Fell up to `want` trees on a hex (a nomad world's woods run out): how many came down. */
export function fellTrees(world: World, s: GameState, i: number, want: number, date: ISODate): number {
  const n0 = standingTrees(world, s, i)
  const take = Math.min(want, n0)
  if (take <= 0) return 0
  const old = s.woods?.[i]
  const cell = world.cells[i]
  ;(s.woods ??= {})[i] = { n: n0 - take, young: old?.young ?? 0, max: old?.max ?? Math.max(1, treeCount(cell)), kind: old?.kind ?? (cell.feature?.startsWith('pine') ? 'pine' : 'oak'), since: date }
  return take
}
/** Wood cut by hand from a hex: trees felled (one for a small action, more for a bigger one, as far as there are
 *  any), 3 loads a tree from a forest and 1 from a lone tree, so never more than clearing the hex would give. */
export function cutWood(world: World, s: GameState, i: number, land: Land, k: number, at: string) {
  const wood = land.terrain === 'forest' ? 3 : 1
  const felled = fellTrees(world, s, i, Math.max(1, Math.round(k)), at.slice(0, 10))
  return { n: round2(wood * felled * Math.min(1, k)), felled, left: standingTrees(world, s, i) }
}
/** What cutting wood on a hex would give, without felling anything (for the preview). */
export function woodCut(world: World, s: GameState, i: number, land: Land, k: number) {
  const felled = Math.min(Math.max(1, Math.round(k)), standingTrees(world, s, i))
  return { n: round2((land.terrain === 'forest' ? 3 : 1) * felled * Math.min(1, k)), left: standingTrees(world, s, i) - felled }
}
/** A lumber camp fells what it cuts, on its own hex first, then the nearest round it, as far as its level reaches
 *  (1 hex, 2, 3): when the woods within reach are gone, it cuts nothing (3 loads of timber a tree from a forest).
 *  The woods grow back each winter; cut harder than that and they thin. (A nomad world's from the start; the
 *  rest from LUMBER_FROM.) */
export const LUMBER_FROM = '2026-12-17T03:00:00.000Z'
function cutWoods(world: World, s: GameState, v: Village, b: Building, got: Goods, date: ISODate, at: string) {
  if ((!world.nomad && at < LUMBER_FROM) || b.type !== 'lumber_camp' || !(got.timber ?? 0)) return
  let need = Math.ceil((got.timber ?? 0) / 3 - 1e-9)
  for (const o of spiral(b, b.level ?? 1).sort((x, y) => distance(x, b) - distance(y, b))) {
    if (need <= 0 || o.col < 0 || o.row < 0 || o.col >= world.width || o.row >= world.height) continue
    need -= fellTrees(world, s, cellIndex(world, o.col, o.row), need, date)
  }
  if (need > 0) {
    // short of trees: what it couldn't fell, it didn't cut
    const short = Math.min(got.timber ?? 0, need * 3)
    addGoods(v, { timber: -short })
    got.timber = round2((got.timber ?? 0) - short)
  }
}

/** Each winter: saplings become trees, and standing trees double up to the hex's number (in a nomad world, where
 *  the woods run out, they come back a tree a winter). */
function growWoods(s: GameState, world: World, winterDate: ISODate) {
  for (const [k, w] of Object.entries(s.woods ?? {})) {
    if (w.since > winterDate || (w.grew && w.grew >= winterDate)) continue
    if (w.young > 0) { w.n += w.young; w.young = 0 }
    else w.n = Math.min(w.max, world.nomad ? w.n + (w.n > 0 ? 1 : 0) : w.n * 2)
    w.grew = winterDate
    const cell = world.cells[Number(k)]
    // back to how the world made it (planted woods on open land stay on the books)
    if (w.n >= w.max && w.max === treeCount(cell) && cell.feature?.startsWith(w.kind)) delete s.woods![Number(k)]
  }
}

/** Land where seedlings take: not deserts, beaches, bare mountain or snow. */
const SPROUTS: Terrain[] = ['grass', 'meadow', 'forest', 'hills', 'savannah', 'swamp', 'tundra']

/** Each winter a few saplings come up on their own on bare land in and around a
 *  village (birds and wind carry the seeds), so no place stays treeless for
 *  long. Not on anything built, a road, a field, or ground being worked. */
function sprout(s: GameState, world: World, v: Village, winterDate: ISODate) {
  if (v.sprouted === winterDate) return
  v.sprouted = winterDate
  const rng = rngFor(world.seed, 'sprout', v.id, winterDate)
  const taken = new Set<number>()
  for (const o of Object.values(s.villages)) {
    taken.add(cellIndex(world, o.col, o.row))
    for (const b of o.buildings) taken.add(cellIndex(world, b.col, b.row))
    for (const x of o.outposts) taken.add(cellIndex(world, x.col, x.row))
    for (const r of o.roads) taken.add(r)
  }
  const spots = territory(v).flatMap((t) => spiral(t, t.radius + 1))
    .filter((o) => o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height)
    .map((o) => cellIndex(world, o.col, o.row))
    .filter((i, k, all) => all.indexOf(i) === k && !taken.has(i) && !s.woods?.[i]
      && SPROUTS.includes(landAt(world, s, i).terrain) && !hasTrees(landAt(world, s, i)))
  const woods = (s.woods ??= {})
  for (let k = 0; k < 2 && spots.length; k++) {
    const i = spots.splice(Math.floor(rng() * spots.length), 1)[0]
    const c = world.cells[i]
    const kind = c.terrain === 'tundra' || c.feature?.startsWith('pine') ? 'pine' : 'oak'
    // they grow into trees next winter, like planted ones
    woods[i] = { n: 0, young: 1 + Math.floor(rng() * 2), max: Math.max(2, treeCount(c)), kind, since: winterDate, grew: winterDate }
  }
}

export function effectiveTerrain(world: World, s: GameState, i: number, today?: ISODate): Terrain {
  return landAt(world, s, i, today).terrain
}

export function buildingAt(s: GameState, col: number, row: number) {
  for (const v of Object.values(s.villages)) {
    const b = v.buildings.find((b) => b.col === col && b.row === row)
    if (b) return { village: v, building: b }
  }
  return null
}

export function villageAt(s: GameState, col: number, row: number) {
  return Object.values(s.villages).find((v) => v.col === col && v.row === row) ?? null
}

/** What the village square itself holds (the town houses round the well). */
export const BASE_CAP = 6 * HEADS
export function popCap(v: Village) {
  // a camp: the hearth wagon, its living wagons, and the tents pitched round them
  if (v.nomad) return HEARTH_CAP + done(v).reduce((a, b) => a + (BUILDINGS[b.type].popCap ?? 0), 0) + tentsPitched(v) * TENT_SLEEPS
  return BASE_CAP + done(v).reduce((a, b) => a + (BUILDINGS[b.type].popCap ?? 0), 0) + homesCap(v)
}

export function defence(v: Village) {
  return 2 + done(v).reduce((a, b) => a + (BUILDINGS[b.type].defence ?? 0), 0)
}

/** Finished palisades: each holds PER_PALISADE lent troops. */
export const palisades = (v: Village) => done(v).filter((b) => b.type === 'palisade').length

/** Days a detachment takes to walk from its palisade back home (a day at least). */
export function daysHome(s: GameState, world: World | undefined, host: Village, from: Village): number {
  const p = s.players[from.playerId]
  const minutes = p ? caravanMinutes(p, host, from, new Date(0).toISOString(), world, s) : distance(host, from) * HEX_MINUTES.wild
  return Math.max(1, Math.ceil(minutes / 1440))
}

/** Troops leave the palisade and walk home, eating on the way; at home they disband, with their gear and the
 *  food left. (Before RAIDS_FROM they were home the moment they left.) */
function sendHome(s: GameState, host: Village, d: Detachment, at: string, why: string, world?: World) {
  s.garrisons![host.id] = garrison(s, host).filter((x) => x.id !== d.id)
  const from = s.villages[d.from]
  if (from && at >= RAIDS_FROM) {
    const days = daysHome(s, world, host, from)
    for (let k = 0; k < days; k++) eat(d)
    ;(s.homeward ??= []).push({ village: from.id, crew: d.troops, at: new Date(Date.parse(at) + days * 86_400_000).toISOString(), goods: { ...d.gear, ...d.food } })
    log(s, at, from.playerId, `${d.troops} troops from ${V(from)} at ${V(host)}'s palisade ${why}, and set off home: ${days} day${days === 1 ? '' : 's'} on the road.`, 'info')
    return
  }
  if (from) {
    from.away = Math.max(0, (from.away ?? 0) - d.troops)
    addGoods(from, d.gear)
    addGoods(from, d.food)
  }
  const back = [fmtGoods(d.gear), fmtGoods(d.food)].filter(Boolean).join(', ')
  log(s, at, from?.playerId ?? host.playerId, `${d.troops} troops from ${from ? V(from) : 'afar'} at ${V(host)}'s palisade ${why}.${from && back ? ` They brought home ${back}.` : ''}`, 'info')
}

export function power(v: Village) {
  const g = v.goods
  return people(v) / HEADS + defence(v) * 1.5 + Math.min(g.bronze ?? 0, 5) * 2 + Math.min(g.iron ?? 0, 5) * 2.5 + Math.min(g.steel ?? 0, 5) * 4
}

/** A village's finished buildings (a nomad camp's: those that are part of the camp where it stands, see reaches). */
export function done(v: Village) {
  const own = v.buildings.filter((b) => b.progress >= 1 && reaches(v, b))
  // a nomad camp also works (and shelters behind) other camps' buildings within its reach
  return v.nomad ? [...own, ...sharedFor(v)] : own
}

export function storageCap(v: Village) {
  // a camp's stores are weighed (see carryCap): this is the grain, in rations, its wagons could carry (2 lb each),
  // the chests apart (they keep finished goods)
  if (v.nomad) return Math.floor((carryCap(v) - holds(v).chest) / (WEIGHT.grain / FOOD.grain!.value))
  return FOOD_SCALE * (30 + done(v).reduce((a, b) => a + (BUILDINGS[b.type].storage ?? 0), 0) + homesStorage(v))
}

export function foodStock(v: Village, keepsOnly = false) {
  let t = 0
  for (const [g, f] of Object.entries(FOOD)) if (f && (!keepsOnly || f.keeps)) t += (v.goods[g as Good] ?? 0) * f.value
  return t
}

/** Villages had a role until ROLELESS_FROM: other roles' buildings cost double,
 *  their own made 25% more. Now any village builds anything at the same price;
 *  specialising is a choice players make together, not a rule. */
export const ROLELESS_FROM = '2026-11-22T14:30:00.000Z'
const onRole = (v: Village, def: BuildingDef, at: string) => at < ROLELESS_FROM && def.role === v.role

/** Can this building stand on this hex at all (the ground, the water, the deposit, the shore)? Says why not.
 *  Leaves out what is already built here, what it needs first and what it costs: the build list uses this
 *  to show only what the hex could take. */
/** The hex a mine or quarry built at (col, row) would work: a matching deposit on that hex, else one on the mountain or
 *  hill next to it (mountains themselves aren't built on: mines stand at their foot). A quarry prefers the rock next
 *  door, which holds far more stone. Each deposit is worked by one mine. null: nothing for it to dig. */
export function digTarget(world: World, s: GameState, v: Village, def: BuildingDef, col: number, row: number): number | null {
  if (!def.mine) return null
  const i = cellIndex(world, col, row)
  const worked = new Set(Object.values(s.villages).flatMap((o) => o.buildings.filter((b) => BUILDINGS[b.type].mine).map((b) => b.dig ?? cellIndex(world, b.col, b.row))))
  const next = neighbours(col, row)
    .filter(([c, r]) => c >= 0 && r >= 0 && c < world.width && r < world.height)
    .map(([c, r]) => cellIndex(world, c, r))
    .filter((j) => world.cells[j].tier > 0 && !worked.has(j) && (!!v.nomad || !Object.values(s.villages).some((o) => o.id !== v.id && inTerritory(o, world.cells[j].col, world.cells[j].row))))
  if (def.resource) {
    const fits = (j: number) => { const r = landAt(world, s, j).resource; return !!r && def.resource!.includes(r) }
    if (fits(i) && !worked.has(i)) return i
    // a deposit on open ground or hills is mined where it lies; only a mountain's is reached from next door
    return next.find((j) => fits(j) && MOUNTAIN_TERRAIN.includes(landAt(world, s, j).terrain)) ?? null
  }
  // a quarry: the rock next door, else hills next door, else the stone under it (hills, or a stone deposit)
  return next.find((j) => MOUNTAIN_TERRAIN.includes(landAt(world, s, j).terrain)) ?? next.find((j) => landAt(world, s, j).terrain === 'hills')
    ?? (reserveAt(world, i) ? i : null)
}
/** The hex a mine's deposit is on. */
export const digHex = (world: World, b: Building) => b.dig ?? cellIndex(world, b.col, b.row)

export function buildSiteError(world: World, s: GameState, v: Village, def: BuildingDef, col: number, row: number): string | null {
  const i = cellIndex(world, col, row)
  const cell = world.cells[i]
  const land = landAt(world, s, i)
  const terr = land.terrain
  if (v.nomad && v.trek) return 'Your wagons are on the road: make camp first'
  if (!inTerritory(v, col, row)) return 'Only inside your territory'
  if (!!def.wagon !== !!v.nomad && def.wagon) return 'Only a wagon train builds wagons'
  if (def.camp && !v.nomad) return `Only a wagon train builds a ${def.name.toLowerCase()}`
  if (v.nomad && placeAt(world, i)) return `${placeAt(world, i)!.name} stands here`
  if (def.wagon && v.nomad) return wagonSpotProblem(world, s, landFn(world, s), v, { id: '', type: def.id, col, row, progress: 0 }, col, row)
  if (def.shallows) {
    // docks and harbours stand out in the shallows, reached from your own shore (a shipyard stands on the shore)
    if (cell.tier > 0) return `${def.name} is built out over the shallows, not on land`
    if (terr !== 'shallow') return `${def.name} needs the shallows: the water is too deep out here`
    const shore = neighbours(col, row).some(([nc, nr]) => nc >= 0 && nr >= 0 && nc < world.width && nr < world.height && world.cells[nr * world.width + nc].tier > 0 && inTerritory(v, nc, nr))
    if (!shore) return `${def.name} has to reach out from your own shore`
  } else if (cell.tier === 0) return 'Not on water'
  // the chapel and the market stand in the village with the homes, on the cobbles
  if (v.city?.includes(i) && def.id !== 'chapel' && def.id !== 'market') return 'This is cobbled city: homes, the chapel and the market go here, workshops need open ground'
  if (col === v.col && row === v.row) return 'That is your village square'
  // a sawmill stands by its stream in the woods, where the logs and the water both are
  const woodland = def.terrain?.includes('forest') || (def.riverWoods && cell.riverTo !== -1)
  if (hasTrees(land) && !woodland) return def.riverWoods ? 'Fell the trees here first, or build it where a river runs through the woods' : 'Fell the trees here first'
  // nothing new is built on a mountain: mines and quarries stand at its foot and dig into it (older ones on the slopes stay)
  if (MOUNTAIN_TERRAIN.includes(terr)) return def.mine ? 'Too steep to build on: put it at the foot of the mountain, on a hex next to it' : 'Too steep: nothing is built on a mountain'
  if (terr === 'swamp' && !def.terrain?.includes('swamp')) return 'Too boggy to build on'
  if (def.terrain && !def.terrain.includes(terr)) return `${def.name} needs ${def.terrain.join('/')}`
  if (def.resource && digTarget(world, s, v, def, col, row) === null) return `${def.name} needs a ${def.resource.join('/')} deposit here or on a hex next to it (one mine a deposit)`
  if (def.upgrades) {
    // an upgrade goes on one of your own finished buildings, here
    const here = buildingAt(s, col, row)
    if (!here || here.village.id !== v.id || here.building.type !== def.upgrades || here.building.progress < 1) return `${def.name} is dug on a finished ${BUILDINGS[def.upgrades].name.toLowerCase()} of yours: build one here first`
    // irrigation wants water: a river, spring or pond within a hex (a well doesn't carry it)
    const w = def.id === 'irrigation' ? hasWater(world, s, i) : null
    if (def.id === 'irrigation' && (!w || w.kind === 'well' || w.dry)) return 'Irrigation needs running water within a hex: a river, a spring or a pond'
  }
  // a quarry stands by rock or hills, or on a stone deposit of its own
  const stoneHere = def.id === 'quarry' && land.resource === 'stone'
  if (def.mine && !def.resource && digTarget(world, s, v, def, col, row) === null) return `${def.name} needs stone to cut: rock or hills next to it, or a stone deposit`
  if (def.nearTerrain && !stoneHere && !spiral({ col, row }, 1).some((o) => {
    if (o.col < 0 || o.row < 0 || o.col >= world.width || o.row >= world.height) return false
    const j = cellIndex(world, o.col, o.row)
    // a river will do as well as the sea, for a fishery
    if (def.river && world.cells[j]?.riverTo !== -1 && world.cells[j]?.tier !== 0) return true
    return def.nearTerrain!.includes(effectiveTerrain(world, s, j))
  })) return `${def.name} must be next to ${def.nearTerrain.join('/')}${def.river ? ' or a river' : ''}`
  return null
}

/** What a building costs; `where` (in a nomad world) for an old mine there, which is cheap to open again. */
export function buildCost(v: Village, def: BuildingDef, at: string, where?: { world: World; s: GameState; col: number; row: number }, material?: Wall): Goods {
  if (where && reopens(where.world, where.s, v, def, where.col, where.row)) return { ...REOPEN_COST }
  const k = at >= ROLELESS_FROM || def.role === 'any' || def.role === v.role ? 1 : 2
  const out: Goods = {}
  for (const [g, n] of Object.entries(costIn(def.cost, def.walls, material))) out[g as Good] = (n ?? 0) * k
  return out
}

/** What an action's walls, paving or lining may be made of (empty: only as listed). Homes are any; paving, cobbles
 *  and wells are stone or brick. */
export function wallsOfAct(action: ActionKind, building?: BuildingId): Walls | undefined {
  if (action === 'build') return building ? BUILDINGS[building]?.walls : undefined
  if (action === 'home' || action === 'upgrade') return 'any'
  if (action === 'pave' || action === 'cobble' || action === 'well') return 'masonry'
  return undefined
}
/** What an action costs built of a material (as listed without one): a home, a town house, paving, cobbles, a well. */
export function actCost(action: 'home' | 'upgrade' | 'pave' | 'cobble' | 'well', m: Wall | undefined, home?: Home): Goods {
  const base = action === 'home' ? HOMES[home!.kind].cost : action === 'upgrade' ? HOMES.townhouse.cost : action === 'pave' ? PAVE_COST : action === 'cobble' ? COBBLE_COST : WELL_COST
  return costIn(base, wallsOfAct(action), m)
}

/** Is building this here reopening an old mine, or an old building left standing (a nomad world's)? */
export function reopens(world: World, s: GameState, v: Village, def: BuildingDef, col: number, row: number): boolean {
  if (!v.nomad) return false
  const m = oldMineAt(world, s, cellIndex(world, col, row))
  return !!m && oldMineKind(world, m) === def.id
}
/** The task a building takes here: an old mine opens again on a medium one. */
export function buildSize(world: World, s: GameState, v: Village, def: BuildingDef, col: number, row: number): TaskSize {
  return reopens(world, s, v, def, col, row) ? REOPEN_SIZE : def.size
}

/** What pulling a building down gives back: all the materials that went into it (a half-built one, half).
 *  A nomad camp gets half of that (TEARDOWN_SHARE): it can't wait for the careful work. */
export const TEARDOWN_SHARE = 0.5
export function refundOf(v: Village, b: Building, at: string): Goods {
  const out: Goods = {}
  const k = v.nomad ? TEARDOWN_SHARE : 1
  for (const [g, n] of Object.entries(b.reopened ? REOPEN_COST : buildCost(v, BUILDINGS[b.type], at, undefined, b.material))) out[g as Good] = round2((n ?? 0) * Math.min(1, b.progress) * k)
  return out
}

/** A sheep pen going (pulled down or built over): its flock is driven into the village's other pens, evened out
 *  among them (see rehome), or, with no other pen to keep them, goes for mutton. Returns the words for the log. */
function flockLeaves(v: Village, b: Building): string {
  const n = flockOf(b)
  if (!n) return ''
  const moved = rehome(v, b)
  if (moved) {
    const k = otherPens(v, b).length
    return `, and its ${moved} sheep were driven into ${k === 1 ? 'the other pen' : `the other ${k} pens`}`
  }
  const m = mutton(n, v.goods.salt ?? 0)
  if (m.salted > 0) addGoods(v, { salt: -m.salted })
  addGoods(v, m.goods)
  return `, and the flock of ${n} went for mutton (${fmtGoods(m.goods)})`
}

function hasGoods(v: Village, g: Goods, k = 1) {
  return Object.entries(g).every(([name, n]) => (v.goods[name as Good] ?? 0) + 1e-9 >= (n ?? 0) * k)
}

function addGoods(v: Village, g: Goods, k = 1) {
  for (const [name, n] of Object.entries(g)) {
    const key = name as Good
    v.goods[key] = round2((v.goods[key] ?? 0) + (n ?? 0) * k)
    if ((v.goods[key] ?? 0) <= 1e-6) delete v.goods[key]
  }
}

const round2 = (x: number) => Math.round(x * 100) / 100
/** The weekday season on a player's calendar at a moment. */
const seasonAt = (p: Player, at: string) => weekSeason(playerDate(at, p.resetHour, p.tz))

// ------------------------------------------------------------------ validation

/** Returns null if the event is legal, otherwise a human-readable reason. */
/** The three ore mines became one Mine (2026-12-01): old events that name them are read as the Mine. */
const OLD_MINES = new Set(['copper_mine', 'iron_mine', 'silver_mine'])
const currentNames = (ev: GameEvent): GameEvent => (ev.t === 'act' && ev.building && OLD_MINES.has(ev.building) ? { ...ev, building: 'mine' as BuildingId } : ev)

export function validate(s: GameState, world: World, ev0: GameEvent): string | null {
  const ev = currentNames(ev0)
  // other camps' buildings (sharedFor) need the whole state: a state just loaded (the server's) isn't linked yet
  linkCamps(s)
  const p = s.players[ev.playerId]
  if (ev.t === 'join') {
    if (p) return 'Already joined'
    return foundingProblem(s, world, ev.site)
  }
  if (!p) return 'Unknown player'
  const v = s.villages[p.villageId]
  switch (ev.t) {
    case 'progress': {
      const d = p.days[ev.date]
      if (ev.slot < 0 || ev.slot >= PLAN_SIZES.length) return 'No such slot'
      if (isSabbath(ev.date) && ev.at >= SABBATH_FROM) return 'Saturday is a day of rest: no tasks, just your habits'
      if (beforeJoining(p, ev.date, ev.at)) return BEFORE_JOINING
      if (awayProblem(p, ev.date)) return awayProblem(p, ev.date)
      if (d?.ticked) {
        if (!lateTick(p, ev) && !canFillIn(p, ev.date, ev.at)) return ev.at >= CATCH_UP_FROM ? FILL_IN_CLOSED : 'That day is already over'
        const val = (st: string) => (st === 'full' ? 1 : st === 'half' ? 0.5 : 0)
        if (val(ev.status) <= val(d.slots[ev.slot]?.status ?? 'none')) return ev.at >= CATCH_UP_FROM ? "A past day's tasks can only be ticked off, not undone" : "Yesterday's tasks can only be ticked off, not undone"
      }
      return null
    }
    case 'habit':
      if (!p.habits.some((h) => h.id === ev.habitId)) return 'Unknown habit'
      if (beforeJoining(p, ev.date, ev.at)) return BEFORE_JOINING
      if (awayProblem(p, ev.date)) return awayProblem(p, ev.date)
      if (p.days[ev.date]?.ticked) {
        if (!canFillIn(p, ev.date, ev.at)) return ev.at >= CATCH_UP_FROM ? FILL_IN_CLOSED : 'That day is already over'
        if (!ev.done) return "A past day's habits can only be ticked, not unticked"
        if (p.days[ev.date].habitsDone.includes(ev.habitId)) return 'Already done that day'
      }
      return null
    case 'habitAdd': {
      if (p.habits.length >= p.habitSlots) return `All ${p.habitSlots} habit slot(s) in use — keep a perfect week to unlock another`
      const h = ev.habit
      if (!h || typeof h.id !== 'string' || !h.id || h.id.length > 40) return 'Pick a habit'
      if (p.habits.some((x) => x.id === h.id)) return 'Already tracking that habit'
      if (!HABIT_PRESETS.some((x) => x.effect === h.effect)) return 'Pick what the habit does for your village'
      return habitNameProblem(h.name) ?? habitDaysProblem(h.days)
    }
    case 'habitRemove':
      return null
    case 'habitEdit':
      if (!p.habits.some((h) => h.id === ev.habitId)) return 'Unknown habit'
      if (ev.name === undefined && ev.days === undefined) return 'Nothing to change'
      return (ev.name !== undefined ? habitNameProblem(ev.name) : null) ?? (ev.days ? habitDaysProblem(ev.days) : null)
    case 'goal':
      if (ev.kind === null) return null
      if (!GOAL_KINDS.includes(ev.kind)) return 'Pick a goal'
      if (!Number.isInteger(ev.target) || ev.target! < 1 || ev.target! > GOAL_MAX) return `Pick 1 to ${GOAL_MAX} days a week`
      return null
    case 'goalTick':
      if (!p.goal) return 'Pick a weekly goal first'
      if (isSabbath(ev.date)) return 'The weekly goal runs Sunday to Friday'
      if (beforeJoining(p, ev.date, ev.at)) return BEFORE_JOINING
      if (awayProblem(p, ev.date)) return awayProblem(p, ev.date)
      // a past day can be filled in until the week's goal is paid (Friday night)
      if (p.days[ev.date]?.ticked) {
        if (weekStart(ev.date) !== weekStart(playerDate(ev.at, p.resetHour, p.tz)) || (p.lastTick && weekday(p.lastTick) === GOAL_PAYDAY && weekStart(p.lastTick) === weekStart(ev.date)))
          return 'That week\'s goal is already worked out'
        if (!ev.done) return 'A past day can only be ticked, not unticked'
      }
      return null
    case 'peddler': {
      const today = playerDate(ev.at, p.resetHour, p.tz)
      if (!p.peddler || p.peddler.until < today) return 'No peddler is passing through just now'
      const to = s.villages[ev.to]
      if (!to || to.id === v.id) return 'Pick a village to send to'
      if (!Number.isInteger(ev.greeting) || ev.greeting < 0 || ev.greeting >= GREETINGS.length) return 'Pick a greeting'
      const g = Object.entries(ev.goods ?? {})
      if (g.some(([k, n]) => !(k in GOOD_LABEL) || !Number.isFinite(n) || (n ?? 0) < 0)) return 'Pick what to send'
      if (g.some(([k]) => VESSELS.includes(k as Good) || k === 'ox' || k === 'sheep')) return 'The peddler carries goods, not boats or beasts'
      if (!hasGoods(v, ev.goods ?? {})) return 'Not enough goods'
      const lb = weightOf(ev.goods ?? {})
      if (lb > p.peddler.lb + 1e-6) return `The peddler carries ${p.peddler.lb} lb at most, and that weighs ${Math.ceil(lb)} lb`
      return null
    }
    case 'habitGoal': {
      if (!p.habits.some((h) => h.id === ev.habitId)) return 'Unknown habit'
      if (!(ev.target > 0) || ev.target > 100_000) return 'Pick a target above zero'
      const unit = ev.unit.trim()
      if (!unit || unit.length > 12) return 'Pick a short unit, like cups or ml'
      return null
    }
    case 'drink': {
      const h = p.habits.find((x) => x.id === ev.habitId)
      if (!h) return 'Unknown habit'
      if (!h.goal) return 'Set a daily target first'
      if (!Number.isFinite(ev.amount) || ev.amount === 0 || Math.abs(ev.amount) > 100_000) return 'Enter an amount'
      if (beforeJoining(p, ev.date, ev.at)) return BEFORE_JOINING
      if (awayProblem(p, ev.date)) return awayProblem(p, ev.date)
      if (p.days[ev.date]?.ticked) {
        if (!canFillIn(p, ev.date, ev.at)) return ev.at >= CATCH_UP_FROM ? FILL_IN_CLOSED : 'That day is already over'
        if (ev.amount < 0) return "A past day's amounts can only be added to"
      }
      return null
    }
    case 'freeze':
      if (isSabbath(ev.date) && ev.at >= SABBATH_FROM) return 'Saturday is already a day of rest'
      if (p.freezes <= 0) return 'No freezes left this week'
      if (p.days[ev.date]?.frozen) return 'Already frozen'
      if (p.days[ev.date]?.ticked) return 'That day is already over'
      if (vacationOf(p, ev.date)) return 'A vacation day needs no freeze: the village waits for you'
      return null
    case 'dayoff': {
      const today = playerDate(ev.at, p.resetHour, p.tz)
      if (!Array.isArray(ev.off) || ev.off.some((k) => !Number.isInteger(k) || k < 0 || k >= PLAN_SIZES.length)) return 'No such slot'
      if (isSabbath(ev.date) && ev.at >= SABBATH_FROM) return 'Saturday is already a day of rest'
      if (vacationDay(p, ev.date)) return 'That day is part of your vacation'
      if (ev.date < today || p.days[ev.date]?.ticked) return 'That day is already over'
      if (ev.date === today) {
        if (!ev.sick) return "Plan a day off before it starts. Today's tasks can only come off if you're sick, in the morning"
        if (localHour(p, ev.at) >= SICK_BY_HOUR) return `Call in sick in the morning (before ${SICK_BY_HOUR}:00)`
      }
      return null
    }
    case 'route': {
      if (!v) return 'Unknown village'
      if (ev.remove !== undefined) return v.routes?.some((r) => r.id === ev.remove) ? null : 'No such trade route'
      const r = ev.route
      if (!r) return 'Bad action'
      const to = s.villages[r.to]
      if (!to || to.id === v.id) return 'Pick a neighbour village'
      if (!Number.isInteger(r.day) || r.day < 0 || r.day > 6) return 'Pick a day of the week'
      if (r.day === 6) return 'Caravans rest on the Sabbath'
      const goods = Object.entries(r.goods ?? {})
      if (!goods.length || goods.some(([g, n]) => !(GOODS as readonly string[]).includes(g) || !(Number(n) > 0))) return 'Load some goods'
      if (goods.some(([g]) => VESSELS.includes(g as Good))) return "Boats and ships don't go by caravan: they change hands only at a harbour"
      if ((v.routes?.length ?? 0) >= MAX_ROUTES) return `At most ${MAX_ROUTES} trade routes`
      if (caravanTier(world, s, v, to) === 'medium') return 'A trade route needs a road to them'
      return null
    }
    case 'aid': {
      const to = s.villages[ev.to]
      if (!v) return 'Unknown village'
      if (!to || to.id === v.id) return 'No such village'
      return aidProblem(v, callForAid(s, s.players[to.playerId], ev.at), ev.goods ?? {})
    }
    case 'vacation': {
      const you = ev.by ? `${p.name} is` : "You're"
      if (ev.by && ev.by !== 'parent' && ev.by !== 'admin') return 'Unknown action'
      if (ev.on) {
        if (onVacation(p)) return `${you} already on vacation`
        if (p.days[ev.date]?.ticked) return 'That day is already over'
        if (p.lastTick && ev.date <= p.lastTick) return 'That day is already over'
        if (ev.from !== undefined) {
          if (!ev.by) return 'Only a parent or a world admin can date a vacation back'
          if (typeof ev.from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ev.from) || ev.from > ev.date) return 'Pick a day up to today'
          if (ev.from < addDays(ev.date, -VACATION_BACK)) return `A vacation can start at most ${VACATION_BACK} days back`
          if (p.joined && ev.from < p.joined) return 'Their village wasn\'t founded yet that day'
        }
      } else if (!onVacation(p)) return `${you} not on vacation`
      return null
    }
    case 'abandon':
      return null
    case 'jobs': {
      if (ev.auto) return null
      const j = ev.jobs ?? {}
      const all = [...v.buildings, ...sharedFor(v)]
      const ids = new Set(all.map((b) => b.id))
      for (const [id, n] of Object.entries(j)) {
        if (id === QUERNS) { if (!Number.isInteger(n) || n < 0) return 'Whole people only'; continue }
        if (!ids.has(id)) return 'No such building'
        if (!Number.isInteger(n) || n < 0) return 'Whole people only'
        const b = all.find((x) => x.id === id)
        if (b && n > needOf(b)) return `${BUILDINGS[b.type].name} takes at most ${needOf(b)}`
      }
      if (Object.values(j).reduce((a, n) => a + n, 0) > people(v)) return `Only ${people(v)} people at home`
      return null
    }
    case 'equip': return 'Tools are goods now: a smithy, outfitter or shipyard makes them, and workers pick them up from the stores' 
    case 'order': {
      const b = v.buildings.find((x) => x.id === ev.building)
      if (!b) return 'No such building'
      const crops = BUILDINGS[b.type].crops
      if (crops) {
        const c = crops.find((x) => x.id === ev.recipe)
        if (!c || (c.nomad && !world.nomad)) return "It can't grow that"
        // the crop is picked before the spring sowing (or the day the field goes in), and kept till winter clears it
        if (sownOf(b) > 0 && b.builtOn !== playerDate(ev.at, p.resetHour, p.tz)) return 'The crop is in: pick another once winter clears the field'
        return null
      }
      const r = BUILDINGS[b.type].recipes?.find((x) => x.id === ev.recipe)
      if (!r || (r.nomad && !v.nomad)) return "It can't make that"
      if (r.level && (b.level ?? 1) < r.level) return `Improve it to level ${r.level} first`
      if (r.fitting && r.fitting !== b.fitting) return `Install a ${GOOD_LABEL[r.fitting].toLowerCase()} first`
      return null
    }
    case 'split': {
      const t = spentToken(p, ev)
      if (typeof t === 'string') return t
      if (t.id === FREE) return 'That action has been used'
      if (t.strength < 1) return "A half-done action can't be split"
      if (t.size === 'small') return 'A small action is as small as they come'
      return null
    }
    case 'sendBack': {
      const c = s.caravans.find((x) => x.id === ev.caravan)
      if (!c || c.to !== v.id) return 'No caravan of theirs is on its way to you'
      if (Date.parse(c.arriveAt) <= Date.parse(ev.at)) return 'It has already arrived and its crew have set off home'
      if (!c.crew || !c.homeAt || !s.villages[c.from]) return 'Nobody walks home with it'
      const g = Object.entries(ev.goods ?? {}).filter(([, n]) => (n ?? 0) > 0)
      if (!g.length) return 'Load some goods'
      if (g.some(([, n]) => !Number.isFinite(n))) return 'Load some goods'
      if (g.some(([x]) => VESSELS.includes(x as Good))) return "Boats and ships don't go by caravan: they change hands only at a harbour"
      if (!hasGoods(v, ev.goods)) return 'Not enough goods'
      const cap = returnCap(world, s, c)
      const all = { ...c.back }
      for (const [x, n] of g) all[x as Good] = (all[x as Good] ?? 0) + (n ?? 0)
      if (weightOf(all) > cap + 1e-9) return `Too heavy: their caravan carries at most ${Math.floor(cap)} lb home (${Math.round(cap / 100) / 10} wagon loads)`
      return null
    }
    case 'garrison': {
      const d = garrison(s, v).find((x) => x.id === ev.detachment)
      if (!d) return 'No such troops at your palisade'
      if (ev.accept && d.status === 'stationed') return 'They are already on your walls'
      if (ev.accept && troopsAt(s, v) + d.troops > palisades(v) * PER_PALISADE) return 'No room on the walls for them'
      return null
    }
    case 'rename': {
      const n = ev.name.trim()
      if (!n) return 'Pick a name'
      if (n.length > 20) return 'Names are at most 20 letters'
      return n === p.name ? 'That is already the name' : null
    }
    case 'roadplan': {
      if (ev.plan === undefined && ev.crew === undefined) return 'Nothing to change'
      if (ev.plan) {
        if (ev.plan.length > 80) return 'Plan at most 80 hexes at a time'
        const seen = new Set<number>()
        const net = homeNetwork(world, s, v)
        for (const h of ev.plan) {
          if (!Number.isInteger(h.col) || !Number.isInteger(h.row) || h.col < 0 || h.row < 0 || h.col >= world.width || h.row >= world.height) return 'That is not a hex'
          const j = cellIndex(world, h.col, h.row)
          if (seen.has(j)) return 'A hex is on the plan twice'
          seen.add(j)
          if (world.cells[j].tier === 0) return 'Roads need land'
          // the plan runs out from your land or your roads, one hex after another
          if (!roadReach(world, s, v, h, seen, net)) return 'A road must join a road that leads back to your square (anyone\'s roads and cities count)'
          if (!s.revealed.includes(j) && !inTerritory(v, h.col, h.row)) return 'Scout there first'
          if (Object.values(s.villages).some((x) => x.roads.includes(j))) return 'Already a road'
        }
      }
      if (ev.crew !== undefined && (!Number.isInteger(ev.crew) || ev.crew < 0 || ev.crew > people(v))) return `The team can be at most ${people(v)} people`
      return null
    }
    case 'share': {
      const b = v.buildings.find((x) => x.id === ev.building)
      if (!v.nomad) return 'Only a nomad camp shares its buildings'
      if (!b || isMobile(v, b)) return 'Only one of your buildings that stays put'
      return !b.closed === ev.open ? (ev.open ? 'It is open already' : 'It is kept to yourselves already') : null
    }
    case 'wishes': {
      const lists = [ev.wants, ev.surplus]
      if (!lists.every((l) => Array.isArray(l) && l.length <= MAX_WISHES)) return `At most ${MAX_WISHES} goods in each list`
      if (!lists.every((l) => l.every((g) => (GOODS as readonly string[]).includes(g)) && new Set(l).size === l.length)) return 'Pick goods from the list'
      if (ev.wants.some((g) => ev.surplus.includes(g))) return "A good can't be both wanted and spare"
      return null
    }
    case 'gossip': {
      const pl = world.nomad?.places[ev.place]
      if (!pl || !GOSSIPS.includes(pl.kind)) return 'Nobody there to talk to'
      if (v.trek || distance(v, pl) > CAMP_RADIUS) return `Make camp within ${CAMP_RADIUS} hexes of ${pl.name} to hear their news`
      const date = playerDate(ev.at, p.resetHour, p.tz)
      if (heardToday(v, ev.place, date)) return 'You have heard their news today: come back tomorrow'
      if (!rumourAt(world, s, v, ev.place, date)) return 'Nothing new to hear here: everything they talk of has been seen'
      return null
    }
    case 'contribute': {
      const f = world.nomad?.ferries[ev.ferry]
      if (!f || f.kind !== 'ship') return 'No ship is being built there'
      const left = shipLeft(s, ev.ferry)
      if (!Object.keys(left).length) return 'The ship is built'
      const slip = world.nomad!.places[f.a]
      if (v.trek || distance(v, slip) > CAMP_RADIUS) return `Make camp within ${CAMP_RADIUS} hexes of ${slip.name} to bring goods to the ship`
      const g = Object.entries(ev.goods ?? {}).filter(([, n]) => (n ?? 0) > 0)
      if (!g.length || g.some(([, n]) => !Number.isFinite(n))) return 'Pick something to give'
      if (g.some(([x, n]) => (left[x as Good] ?? 0) + 1e-9 < (n ?? 0))) return `The ship still wants only ${fmtGoods(left)}`
      if (!hasGoods(v, ev.goods)) return 'Not enough goods'
      return null
    }
    case 'ledger':
      return ev.ledger && typeof ev.ledger.days === 'object' && Array.isArray(ev.ledger.tokens) && Array.isArray(ev.ledger.habits) ? null : 'Not a task list'
    case 'dump': {
      if (!v.nomad) return 'Only a wagon train leaves goods behind'
      const g = Object.entries(ev.goods ?? {}).filter(([, n]) => (n ?? 0) > 0)
      if (!g.length || g.some(([, n]) => !Number.isFinite(n))) return 'Pick something to leave'
      if (!hasGoods(v, ev.goods)) return 'Not enough goods'
      return null
    }
    case 'stowing': {
      if (!v.nomad) return 'Only a wagon train stows its goods'
      return stowPlanProblem(ev.plan)
    }
    case 'halt': {
      if (!v.trek) return 'Your wagons are not on the road'
      const here = world.cells[v.trek.path[trekStep(v.trek, ev.at)]]
      return here && here.tier === 0 ? 'At sea: the train makes camp once it lands' : null
    }
    case 'journal': return journalProblem(s, world, p, ev)
    case 'unjournal':
      return (s.journal ?? []).some((e) => e.id === ev.entry && e.playerId === p.id) ? null : 'Only your own pages can be torn out'
    case 'wagon': {
      const b = v.buildings.find((x) => x.id === ev.building)
      if (!b || !isMobile(v, b)) return 'Only one of your wagons (or flocks)'
      return wagonSpotProblem(world, s, landFn(world, s), v, b, ev.col, ev.row)
    }
    case 'seen':
      return Array.isArray(ev.ids) && ev.ids.length > 0 && ev.ids.length <= 20 && ev.ids.every((x) => typeof x === 'string' && x.length <= 80) ? null : 'Nothing to mark as read'
    case 'colors': {
      for (const c of [ev.border, ev.meeple]) if (c != null && !/^#[0-9a-f]{6}$/i.test(c)) return 'Colours look like #aabbcc'
      return ev.border === undefined && ev.meeple === undefined ? 'Pick a colour' : null
    }
    case 'resetHour':
      if (p.resetChangedAt && daysBetween(p.resetChangedAt.slice(0, 10), ev.at.slice(0, 10)) < 7)
        return 'Bedtime can only change once a week'
      return null
    case 'roads': return null
    case 'tick':
      if (p.days[ev.date]?.ticked) return 'Already ticked'
      if (p.lastTick && ev.date <= p.lastTick) return 'Already ticked'
      return null
    case 'act':
      return validateAct(s, world, p, v, ev)
    case 'barter':
      return barterProblem(world, s, v, playerDate(ev.at, p.resetHour, p.tz), ev)
  }
}

/** Goods a village can list as wanted, and as spare. */
export const MAX_WISHES = 12

/** From this moment a task takes an action of exactly its size (before, a bigger one could pay for it). */
export const EXACT_SIZE_FROM = '2026-11-26T02:00:00.000Z'

/** The action an act spends: one token, or two half-done tokens of the same
 *  size merged into a whole action of that size. A string is why it can't. */
/** The token id of an action that costs no task (a caravan on paved road the whole way). */
export const FREE = 'free'

export function spentToken(p: Player, ev: { tokenId: string; tokenId2?: string }): Token | string {
  if (ev.tokenId === FREE && !ev.tokenId2) return { id: FREE, size: 'small', strength: 1, date: '', slot: -1 }
  const tok = p.tokens.find((t) => t.id === ev.tokenId)
  if (!tok) return 'That action token has been used'
  if (!ev.tokenId2) return tok
  const tok2 = p.tokens.find((t) => t.id === ev.tokenId2)
  if (!tok2 || tok2.id === tok.id) return 'That action token has been used'
  if (tok.strength >= 1 || tok2.strength >= 1) return 'Only half-done actions merge'
  if (tok.size !== tok2.size) return 'Only half-done actions of the same size merge'
  return { ...tok, strength: Math.min(1, tok.strength + tok2.strength) }
}

function validateAct(s: GameState, world: World, p: Player, v: Village, ev0: Extract<GameEvent, { t: 'act' }>): string | null {
  // a caravan takes no action: whatever token an older app sends with it is neither checked nor spent
  const ev = ev0.action === 'caravan' ? { ...ev0, tokenId: FREE, tokenId2: undefined } : ev0
  const tok = spentToken(p, ev)
  if (typeof tok === 'string') return tok
  if (tok.strength < 1 && ev.at >= WEEKLY_TOKENS_FROM) return 'Finish the task to use this action'
  const dest = ev.action === 'caravan' && ev.to ? s.villages[ev.to] : null
  const tier = dest && dest.id !== v.id ? caravanTier(world, s, v, dest) : null
  if (ev.welcome) {
    if (ev.action !== 'caravan' || !dest || !welcomeOpen(s, v, dest, ev.at)) return `A welcoming caravan goes once to each village, in its first ${WELCOME_DAYS} days`
    if (tok.id !== FREE) return 'A welcoming caravan needs no action'
  } else if (tok.id === FREE && ev.action !== 'caravan') return 'That takes an action'
  // a caravan takes no action: the people and animals it takes are the cost
  void tier
  const need = ev.action === 'caravan' ? 'small' : actionSize(world, ev.action, ev.col, ev.row, ev.at, v)
  // from EXACT_SIZE_FROM a task takes an action of its own size: a bigger one is split first, never spent by accident
  const tooBig = (size: TaskSize) => ev.at >= EXACT_SIZE_FROM && tok.id !== FREE && SIZE_RANK[tok.size] > SIZE_RANK[size]
    ? `That is a ${tok.size} action, and this takes a ${size} one: split it first (tap it under Your actions)` : null
  if (ev.action === 'build') {
    const def = ev.building && BUILDINGS[ev.building]
    if (!def) return 'Unknown building'
    const size = buildSize(world, s, v, def, ev.col, ev.row)
    if (SIZE_RANK[tok.size] < SIZE_RANK[size]) return `${def.name} needs a ${size} task`
    const big = tooBig(size)
    if (big) return big
  } else if (ev.action === 'home' || ev.action === 'upgrade') {
    const def = ev.action === 'upgrade' ? HOMES.townhouse : ev.home && HOMES[ev.home.kind]
    if (!def) return 'Pick a home to build'
    if (SIZE_RANK[tok.size] < SIZE_RANK[def.size]) return `A ${def.name} needs a ${def.size} task`
    const big = tooBig(def.size)
    if (big) return big
  } else if (SIZE_RANK[tok.size] < SIZE_RANK[need]) return ev.action === 'road' && need === 'medium' ? 'A bridge needs a medium task' : `${ACTIONS[ev.action].name} needs a ${need} task`
  else if (tooBig(need)) return tooBig(need)
  if (ev.col < 0 || ev.row < 0 || ev.col >= world.width || ev.row >= world.height) return 'Off the map'
  const i = cellIndex(world, ev.col, ev.row)
  const cell = world.cells[i]
  const revealed = s.revealed.includes(i)
  const land = landAt(world, s, i)
  const terr = land.terrain
  if (ev.material !== undefined) {
    const ok = wallsFor(wallsOfAct(ev.action, ev.building))
    if (!ok.includes(ev.material)) return ok.length ? `That is built of ${ok.map((m) => WALL_NAME[m].toLowerCase()).join(' or ')}` : 'That is built just as listed'
  }
  if (v.nomad && (ev.action === 'cobble' || ev.action === 'home' || ev.action === 'upgrade' || ev.action === 'outpost'))
    return ev.action === 'outpost' ? 'A wagon camp reaches as far as its hearth wagon: break camp to go further' : 'A wagon camp lives in its wagons: build a living wagon instead'
  if (!v.nomad && (ev.action === 'move' || ev.action === 'teardown' || ev.action === 'hay' || ev.action === 'refit')) return 'Only a wagon train in a nomad world does that'
  switch (ev.action) {
    case 'move': {
      if (v.trek) return 'The train is already on the road'
      if (isSabbath(playerDate(ev.at, p.resetHour, p.tz))) return 'Nothing rolls in winter: break camp tomorrow'
      if (!revealed && !v.rumoured?.includes(i)) return 'Scout there first'
      const bad = campProblem(world, s, landFn(world, s), v, ev.col, ev.row)
      if (bad) return bad
      // the carts and store wagons out with a caravan have to be home first
      if (cartsAway(v, ev.at) || wagonsAway(v, ev.at)) return `Your ${wagonsAway(v, ev.at) ? 'store wagon' : 'carts'} ${wagonsAway(v, ev.at) && !cartsAway(v, ev.at) ? 'is' : 'are'} away with a caravan: wait for ${wagonsAway(v, ev.at) && !cartsAway(v, ev.at) ? 'it' : 'them'} to come home`
      // everything goes in the wagons
      const load = carried(v), cap = carryCap(v)
      if (load > cap) return `Too heavy: your wagons carry ${cap.toLocaleString('en')} lb and you have ${load.toLocaleString('en')} lb of goods. Build a store wagon, or leave something behind`
      // every wagon needs a yoke of oxen to pull it
      const oxen = Math.floor(v.goods.ox ?? 0), need = bigWagons(v) * OXEN_PER_WAGON
      if (oxen < need) return `Your ${bigWagons(v)} wagons need ${need} oxen to roll, and you have ${oxen}: buy oxen from herders or at the town`
      const plan = planTrek(world, s, landFn(world, s), v, ev)
      if (typeof plan === 'string') return plan
      if (plan.sails > shipsFor(v).length) return `That way puts to sea ${plan.sails} times: a seagoing ship for each`
      const fare = plan.fares.reduce((a, n) => a + n, 0)
      if (plan.sails && ev.goods?.sea_ship) return 'Your ships are not the ferry fare'
      if (fare > 0) {
        const pay = ev.goods ?? {}
        if (Object.values(pay).some((n) => !Number.isFinite(n) || (n ?? 0) < 0)) return 'Pay the ferry in goods'
        if (!hasGoods(v, pay)) return 'Not enough goods for the fare'
        if (fareValue(pay) + 1e-6 < fare) return `The ferry wants ${Math.ceil(fare)} grain's worth (${Math.ceil(fare / VALUE.copper)} copper): offer more`
      }
      return null
    }
    case 'teardown': {
      const here = buildingAt(s, ev.col, ev.row)
      if (!here || here.village.id !== v.id) return 'Only one of your own buildings'
      return null
    }
    case 'refit': {
      const here = buildingAt(s, ev.col, ev.row)
      if (!here || here.village.id !== v.id || here.building.type !== 'workshop_wagon') return 'Only one of your workshop wagons'
      if (here.building.progress < 1) return 'Finish building it first'
      if (ev.fitting) {
        if (!FITTINGS.includes(ev.fitting)) return 'That is not a fitting'
        if (here.building.fitting === ev.fitting) return 'It has that fitting already'
        if ((v.goods[ev.fitting] ?? 0) < 1) return `You have no ${GOOD_LABEL[ev.fitting].toLowerCase()} in the stores`
      } else if (!here.building.fitting) return 'Nothing is fitted in it'
      return null
    }
    case 'hay': {
      if (!inTerritory(v, ev.col, ev.row)) return v.trek ? 'Your wagons are on the road: make camp first' : 'Only within reach of your camp'
      const season = seasonAt(p, ev.at)
      if (season !== 'summer' && season !== 'autumn') return 'Hay is made in summer and autumn, when the grass is tall'
      if (!HAY_LAND.includes(terr) || hasTrees(land)) return 'Hay is cut on open grassland: meadow, grass or savannah'
      if (buildingAt(s, ev.col, ev.row)) return 'Something stands here'
      return null
    }
    case 'scout': {
      // on land you've seen already, scouting is only for what lies beyond it
      if (revealed) return scoutsNew(world, s, ev.col, ev.row, scoutRadius(v, tok.strength)) ? null : 'Nothing new to uncover here: the land around it is explored'
      const near = spiral(ev, 1).some((o) => s.revealed.includes(cellIndex(world, o.col, o.row)))
      return near ? null : 'Scout from the edge of what you know'
    }
    case 'gather': {
      if (!inTerritory(v, ev.col, ev.row)) return 'Only inside your territory'
      if (!land.resource || !GATHER[land.resource]) return 'Nothing to gather here'
      if (GATHER[land.resource] === 'timber' && standingTrees(world, s, i) < 1) return 'No trees left here: they spread back in winter'
      if (ev.at >= DEPLETION_FROM) {
        const left = leftAt(world, s, i)
        if (left && left.good === GATHER[land.resource] && left.surface < 1)
          return left.deep >= 1 ? 'Worked out at the surface: a mine could reach the rest' : 'Worked out: nothing left here'
        if (land.resource === 'game' && gameLeft(world, s, i, playerDate(ev.at, p.resetHour, p.tz)) < 1)
          return 'Hunted out: the animals come back slowly'
      }
      return null
    }
    case 'pick': {
      if (!inTerritory(v, ev.col, ev.row)) return 'Only inside your territory'
      const left = leftAt(world, s, i)
      if (!left || left.ore !== 'stone') return 'No loose stone here'
      if (left.surface < 1) return left.deep >= 1 ? 'Picked clean: a quarry could cut the rock below' : 'Picked clean'
      return null
    }
    case 'rice':
      if (terr !== 'swamp') return 'Wild rice grows in the marshes'
      if (!inTerritory(v, ev.col, ev.row)) return 'Only inside your territory'
      if (buildingAt(s, ev.col, ev.row) || villageAt(s, ev.col, ev.row)) return 'Something is built here'
      return null
    case 'peat':
      if (terr !== 'swamp') return 'Peat is cut from swamp and bog'
      if (!inTerritory(v, ev.col, ev.row)) return 'Only inside your territory'
      if (buildingAt(s, ev.col, ev.row) || villageAt(s, ev.col, ev.row)) return 'Something is built here'
      return null
    case 'chop':
    case 'clear':
      if (!hasTrees(land)) return 'No trees to fell here'
      if (!territory(v).some((t) => distance(t, ev) <= t.radius + 1)) return 'Only in or next to your territory'
      if (buildingAt(s, ev.col, ev.row) || villageAt(s, ev.col, ev.row)) return 'Something is built here'
      return null
    case 'plant':
      if (!inTerritory(v, ev.col, ev.row)) return 'Only inside your territory'
      if (!['grass', 'meadow', 'savannah', 'hills'].includes(terr)) return 'Trees need open grassland'
      if (hasTrees(land)) return 'There are trees here already'
      if (buildingAt(s, ev.col, ev.row) || villageAt(s, ev.col, ev.row) || v.planted.some((x) => x.cell === i)) return 'Something is already here'
      if (s.woods?.[i]?.young) return 'Saplings are already growing here'
      return null
    case 'road':
      if (cell.tier === 0) return 'Roads need land'
      if (Object.values(s.villages).some((x) => x.roads.includes(i))) return 'Already a road'
      if (!roadReach(world, s, v, ev)) return 'A road must join a road that leads back to your square (anyone\'s roads and cities count)'
      if (!revealed && !inTerritory(v, ev.col, ev.row)) return 'Scout there first'
      return null
    case 'cobble': return cobbleError(world, s, v, i, ev.material)
    case 'home': {
      const h = ev.home, def = h && HOMES[h.kind]
      if (!h || !def) return 'Pick a home to build'
      if (!validKey(h.kind, h.key) || !Number.isFinite(h.x) || !Number.isFinite(h.y) || (h.side !== 'front' && h.side !== 'back')) return 'That is not a home'
      if (!v.city?.length) return 'Lay cobblestone first'
      if (hexAt(world, v, [h.x, h.y]) !== i) return 'That home is not on this hex'
      if (!hasGoods(v, actCost('home', ev.material, h))) return `Needs ${fmtCost(actCost('home', ev.material, h))}`
      return homeFits(world, v, h) ? null : 'No room for that there: it would cover a door or block the way'
    }
    case 'upgrade': {
      const h = ev.home, k = ev.replace
      if (!h || h.kind !== 'townhouse' || !validKey('townhouse', h.key) || !Number.isFinite(h.x) || !Number.isFinite(h.y) || (h.side !== 'front' && h.side !== 'back')) return 'That is not a town house'
      const old = k === undefined ? undefined : v.homes?.[k]
      if (!old || old.kind !== 'cottage') return 'Pick a cottage to rebuild'
      // the hex is where the cottage stands (the town house reaches back from its front, and may lean into the next hex)
      if (hexAt(world, v, [old.x, old.y]) !== i) return 'That cottage is not on this hex'
      if (!hasGoods(v, actCost('upgrade', ev.material))) return `Needs ${fmtCost(actCost('upgrade', ev.material))}`
      const without = { ...v, homes: v.homes!.filter((_, n) => n !== k) }
      return homeFits(world, without, h) ? null : 'No room for a town house there: it would cover a door, hide a home or block the way'
    }
    case 'pave':
      // a stone road on one of your roads, or straight onto open land (it is a road too)
      if (cell.tier === 0) return 'Roads need land'
      if (Object.values(s.villages).some((x) => x.paved?.includes(i) || x.city?.includes(i))) return 'Already paved'
      // any road on the network that leads home can be paved, whoever laid it; a new paved road must join that network
      if (!homeNetwork(world, s, v).has(i) && !roadReach(world, s, v, ev)) return 'A road must join a road that leads back to your square (anyone\'s roads and cities count)'
      if (!revealed && !inTerritory(v, ev.col, ev.row)) return 'Scout there first'
      if (!hasGoods(v, actCost('pave', ev.material))) return `Paving takes ${fmtCost(actCost('pave', ev.material))}`
      return null
    case 'well':
      if (!inTerritory(v, ev.col, ev.row)) return 'Only inside your territory'
      if (cell.tier === 0) return 'Not in the water'
      if (waterAt(world, s, i)) return 'There is water here already'
      if (!hasGoods(v, actCost('well', ev.material))) return `A well takes ${fmtCost(actCost('well', ev.material))}`
      return null
    case 'dig_clay': {
      if (!inTerritory(v, ev.col, ev.row)) return 'Only inside your territory'
      const left = clayLeft(world, s, i)
      if (left === null) return 'No clay here: try a riverbank, a marsh, open plains or the hills'
      if (left < 1) return 'Dug out: no more clay here'
      return null
    }
    case 'build': {
      const def = BUILDINGS[ev.building!]
      const existing = buildingAt(s, ev.col, ev.row)
      // building over one of your own pulls it down: no action needed, and its materials come back
      const replaced = existing && existing.village.id === v.id && !(existing.building.type === def.id && existing.building.progress < 1) ? existing.building : null
      if (existing && existing.building.type === def.id && existing.building.progress < 1 && existing.village.id === v.id) return null // finishing
      const site = buildSiteError(world, s, v, def, ev.col, ev.row)
      if (site) return site
      if (existing) {
        if (!replaced) return 'Something is already built here'
        if (existing.building.type === def.id) return `You already have a ${def.name} here`
      }
      if (def.needs && !done(v).some((b) => b.type === def.needs && (b.level ?? 1) >= (def.needsLevel ?? 1))) return `Build a ${BUILDINGS[def.needs].name}${def.needsLevel ? ` (level ${def.needsLevel})` : ''} first`
      const cost = buildCost(v, def, ev.at, { world, s, col: ev.col, row: ev.row }, ev.material)
      // the old building's materials come back first, so they can pay for the new one
      const purse: Village = replaced ? { ...v, goods: { ...v.goods } } : v
      if (replaced) addGoods(purse, refundOf(v, replaced, ev.at))
      if (!hasGoods(purse, cost, tok.strength)) return `Needs ${fmtCost(cost, tok.strength)}`
      return null
    }
    case 'caravan': {
      const to = ev.to && s.villages[ev.to]
      if (!to || to.id === v.id) return 'Pick a neighbour village'
      const total = Object.values(ev.goods ?? {}).reduce((a, n) => a + (n ?? 0), 0)
      if (total <= 0) return 'Load some goods'
      if (Object.keys(ev.goods ?? {}).some((g) => VESSELS.includes(g as Good) && (ev.goods![g as Good] ?? 0) > 0)) return "Boats and ships don't go by caravan: they change hands only at a harbour"
      const crew = ev.crew ?? 0
      if (!Number.isInteger(crew) || crew < 1) return 'Someone has to go with it: pick its people'
      if (crew > spare(v, seasonAt(p, ev.at))) return `Only ${spare(v, seasonAt(p, ev.at))} people are free (the rest are working)`
      const food = ev.food ?? {}
      if (Object.keys(food).some((g) => !FOOD[g as Good])) return 'Provisions are food'
      const need = provisionsFor(crew, caravanMinutes(p, v, to, ev.at, world, s))
      if (foodValue(food) + 1e-9 < need) return `Pack food for the road: ${need} worth for ${crew} ${crew === 1 ? 'person' : 'people'}, there and back`
      const wagons = ev.wagons ?? 0
      if (wagons) {
        if (!v.nomad) return 'Only a wagon train sends its store wagons'
        if (!Number.isInteger(wagons) || wagons < 0) return 'Pick how many store wagons go'
        if (wagons > storeWagonsHome(v, ev.at)) return `You have ${storeWagonsHome(v, ev.at)} store wagon${storeWagonsHome(v, ev.at) === 1 ? '' : 's'} at home`
        if (wagons > crew) return 'Each store wagon needs a driver: send more people'
      }
      const cap = caravanCarry(world, s, v, to, crew, wagons).cap * (tok.strength >= 1 ? 1 : 0.4)
      if (weightOf(ev.goods ?? {}) + weightOf(food) > cap + 1e-9) return `Too heavy: this caravan carries at most ${Math.floor(cap)} lb (${Math.round(cap / 100) / 10} wagon loads), provisions included`
      const all = { ...ev.goods }
      for (const [g, n] of Object.entries(food)) all[g as Good] = (all[g as Good] ?? 0) + (n ?? 0)
      if (!hasGoods(v, all)) return 'Not enough goods'
      return null
    }
    case 'troops': {
      const to = ev.to && s.villages[ev.to]
      if (!to || to.id === v.id) return 'Pick a neighbour village'
      if (!palisades(to)) return 'They need a palisade to hold troops'
      const n = ev.troops ?? 0
      if (!Number.isInteger(n) || n < 1) return 'Send at least one person'
      if (n > people(v) - 2 * HEADS) return `Keep at least ${2 * HEADS} people at home`
      const goods = ev.goods ?? {}
      if (Object.keys(goods).some((g) => !(ev.at >= RAIDS_FROM ? GEAR : OLD_GEAR).includes(g as Good) && !FOOD[g as Good])) return 'Troops carry only weapons, armour and food'
      if (!hasGoods(v, goods)) return 'Not enough goods'
      const food = Object.fromEntries(Object.entries(goods).filter(([g]) => FOOD[g as Good]))
      if (foodValue(food) < n * RATION) return `Send food for at least a night (${n * RATION} worth)`
      if (garrison(s, to).reduce((a, d) => a + d.troops, 0) + n > palisades(to) * PER_PALISADE) return 'Their palisade is full'
      return null
    }
    case 'outpost': {
      if (cell.tier === 0) return 'Outposts need land'
      if (!revealed) return 'Scout there first'
      if (inTerritory(v, ev.col, ev.row)) return 'Already your territory'
      if (hasTrees(land)) return 'Fell the trees there first'
      if (!isOpen(land)) return 'Outposts need open ground'
      if (!territory(v).some((t) => distance(t, ev) <= t.radius + 4)) return 'Too far from your territory'
      if (Object.values(s.villages).some((o) => o.id !== v.id && inTerritory(o, ev.col, ev.row))) return "That is a neighbour's land"
      if (!hasGoods(v, { timber: 6, stone: 2 }, tok.strength)) return `Needs ${fmtCost({ timber: 6, stone: 2 }, tok.strength)}`
      return null
    }
    case 'work': {
      const here = buildingAt(s, ev.col, ev.row)
      if (!here || (here.village.id !== v.id && !sharedFor(v).includes(here.building))) return v.nomad ? 'Only a building within reach of your camp' : 'Only your own buildings'
      if (here.building.progress < 1) return 'Finish building it first'
      const def = BUILDINGS[here.building.type]
      if (!workable(here.building)) return def.crop ? 'Crops grow in their own time' : 'Nothing to work here'
      if (idle(here.building)) return 'Pick what it makes first'
      if (staffing(v, here.building, seasonAt(p, ev.at)) <= 0) return 'Nobody works there: give it workers (Village tab)'
      // a dry run: does it have what it needs?
      const test = structuredClone(s)
      linkCamps(test) // (another camp's building, in a nomad world: the copy has to know the other camps)
      const tv = test.villages[v.id]
      const tb = [...tv.buildings, ...sharedFor(tv)].find((b) => b.id === here.building.id)!
      const got = shift(test, world, tv, tb, 1, playerDate(ev.at, p.resetHour, p.tz), ev.at, { roll: ev.id })
      if (!Object.values(got).some((n) => (n ?? 0) > 0.005)) {
        if (def.mine) return 'Nothing left to dig at this level: sink the shaft deeper'
        if (def.smelts) return `It needs ore and charcoal (${stationOres(here.building.type).map((g) => GOOD_LABEL[g].toLowerCase()).join(', ')})`
        if (def.consumes) return `It needs ${fmtCost(def.consumes)}`
        return 'Nothing to work with right now'
      }
      return null
    }
    case 'mushrooms': {
      const here = buildingAt(s, ev.col, ev.row)
      if (!here || here.village.id !== v.id || here.building.type !== 'mine') return 'Only in one of your own mines'
      if (here.building.progress < 1) return 'Finish building the mine first'
      if (here.building.beds) return 'Its mushroom beds are already laid'
      if ((levels(world, s, digHex(world, here.building))?.[1] ?? 0) >= 0.5) return 'Mushroom beds go in worked-out galleries: dig out its first level first'
      return null
    }
    case 'improve': {
      const here = buildingAt(s, ev.col, ev.row)
      if (!here || here.village.id !== v.id) return 'Only one of your own buildings'
      const def = BUILDINGS[here.building.type]
      if (!def.maxLevel) return `A ${def.name.toLowerCase()} can't be improved`
      if (here.building.progress < 1) return 'Finish building it first'
      if ((here.building.level ?? 1) >= def.maxLevel) return `It's as good as it gets (level ${def.maxLevel})`
      if (ev.at >= IMPROVE_AT_ONCE_FROM) {
        const more = improveTokens(p, here.building, [tok.id, ev.tokenId2 ?? ''])
        if (typeof more === 'string') return more
        const cost = def.levelCost?.[(here.building.level ?? 1) + 1]
        if (cost && !hasGoods(v, cost)) return `Level ${(here.building.level ?? 1) + 1} takes ${fmtCost(cost)} too`
      }
      return null
    }
    case 'deepen': {
      const here = buildingAt(s, ev.col, ev.row)
      if (!here || here.village.id !== v.id || !BUILDINGS[here.building.type].mine) return 'Only one of your mines'
      if (here.building.progress < 1) return 'Finish building the mine first'
      const depth = here.building.depth ?? 1
      if (depth >= maxDepth(world)) return `The shaft is as deep as it can go (level ${maxDepth(world)})`
      // (a nomad world's level takes several big tasks: the shoring is paid with the first)
      if (!here.building.sinking && !hasGoods(v, DEEPEN_COST[depth + 1])) return `Shoring it up takes ${fmtCost(DEEPEN_COST[depth + 1])}`
      return null
    }
    case 'siege': {
      const fort = strongholdAt(world, i)
      if (!fort) return 'No stronghold here'
      if (!revealed) return 'Scout it first'
      if (s.sieges?.[i]?.fallen) return 'It has already fallen'
      if (!territory(v).some((t) => distance(t, ev) <= t.radius + 12)) return 'Too far to march a siege'
      return null
    }
    case 'expedition': {
      const dungeon = s.dungeons?.[i]
      if (dungeon) {
        if (dungeon.villageId !== v.id) return "That dungeon is under someone else's mine"
        if (dungeon.raids <= 0) return 'Picked clean: nothing left down there'
        return null
      }
      const lair = s.lairs.find((l) => l.col === ev.col && l.row === ev.row && !l.cleared)
      if (!lair) return 'No monsters here'
      if (ev.at >= RAIDS_FROM) return 'Camps are raided from a palisade now: see its war council'
      if (!revealed) return 'Scout it first'
      if (!territory(v).some((t) => distance(t, ev) <= t.radius + 8)) return 'Too far to march'
      return null
    }
    case 'recon': {
      const c = campAt(s, ev.col, ev.row)
      if (!c) return 'No camp here'
      if (!revealed) return 'Scout the land there first'
      if (!territory(v).some((t) => distance(t, ev) <= t.radius + RAID_RANGE)) return 'Too far to send scouts'
      if (c.state.intel >= MAX_INTEL) return 'Nothing more to learn: they know it inside out'
      return null
    }
    case 'raid': {
      const c = campAt(s, ev.col, ev.row)
      if (!c) return 'No camp here'
      if (!palisades(v)) return 'Raids march from a palisade'
      if (distance(c.lair, v) > RAID_RANGE) return 'Too far to march from your palisade'
      const own = ev.troops ?? 0
      if (!Number.isInteger(own) || own < 0) return 'How many of your own?'
      if (own > Math.max(0, people(v) - 2 * HEADS)) return `At most ${Math.max(0, people(v) - 2 * HEADS)} of your own: someone has to stay home`
      if (own + troopsAt(s, v) <= 0) return 'Nobody to march'
      if (c.state.quietUntil && ev.at < c.state.quietUntil) return 'Scattered: nobody there to fight until they gather again'
      if (ev.strategy && !STRATEGIES[ev.strategy]) return 'Pick a plan for the raid'
      return null
    }
  }
}


/** Days the wounded are out of action. */
export const WOUNDED_DAYS = 3

/** What a fight did to the soldiers who fought it. The lost come off their village's people; the wounded are
 *  carried home to get better (fit for no work for WOUNDED_DAYS); prisoners are held at the camp, away from home
 *  until a raid frees them; and on a lost field the kit the fallen carried (and the ladders and ram) goes to the
 *  camp's hoard. `dets[k]` is the detachment behind `groups[k]`, or null for the host's own (its stores). */
function afterFight(s: GameState, c: Camp, host: Village, groups: Group[], dets: (Detachment | null)[],
  r: { fitting: Fitting; fates: Fate[]; kitLost: Goods[] }, at: string) {
  const st = ((s.camps ??= {})[c.idx] ??= { intel: 0, raids: 0 })
  const until = new Date(Date.parse(at) + WOUNDED_DAYS * 86_400_000).toISOString()
  r.fitting.soldiers.forEach((x, k) => {
    const f = r.fates[k]
    if (f === 'unhurt' || f === 'ran') return
    const d = dets[x.group], home = s.villages[groups[x.group].village]
    if (!home) return
    if (d) d.troops = Math.max(0, d.troops - 1)
    if (f === 'lost') {
      home.population = Math.max(0, home.population - 1)
      if (d) home.away = Math.max(0, (home.away ?? 0) - 1)
    } else if (f === 'captured') {
      ;(st.prisoners ??= {})[home.id] = (st.prisoners[home.id] ?? 0) + 1
      if (!d) home.away = (home.away ?? 0) + 1 // a detachment's were already away: they still are
    } else {
      // wounded: home to get better
      if (d) home.away = Math.max(0, (home.away ?? 0) - 1)
      const w = (home.wounded ??= []).find((e) => e.until === until)
      if (w) w.n++
      else home.wounded.push({ n: 1, until })
    }
  })
  // the kit left on a lost field
  r.kitLost.forEach((lost, gi) => {
    const d = dets[gi]
    const stores = d ? d.gear : s.villages[groups[gi].village]?.goods
    if (!stores) return
    for (const [g, n] of Object.entries(lost) as [Good, number][]) {
      const k = Math.min(n, stores[g] ?? 0)
      if (k <= 0) continue
      stores[g] = round2((stores[g] ?? 0) - k)
      if (!stores[g]) delete stores[g]
      ;(st.plunder ??= {})[g] = round2((st.plunder[g] ?? 0) + k)
    }
  })
  // a detachment with nobody left: what it still carries goes home
  for (const d of dets) if (d && d.troops <= 0) { const home = s.villages[d.from]; if (home) addGoods(home, { ...d.gear }) }
  if (s.garrisons?.[host.id]) s.garrisons[host.id] = garrison(s, host).filter((d) => d.troops > 0)
}

/** A band from a camp comes at a village in the night. Every able adult turns out (half the village, at least the
 *  ones at home) with any soldiers on its walls, fitted out from the stores; behind a palisade they hold the
 *  fighting step. If we lose, they take prisoners, the armoury if the palisade fell, and what they can carry. */
function nightRaid(s: GameState, c: Camp, v: Village, p: Player, at: string) {
  const dets: (Detachment | null)[] = [null]
  const groups: Group[] = [{ village: v.id, troops: Math.max(1, Math.floor(people(v) / 2)), gear: v.goods }]
  for (const d of stationed(s, v)) { groups.push({ village: d.from, troops: d.troops, gear: d.gear }); dets.push(d) }
  const walls = palisades(v) > 0
  const r = defend(s, c, v, groups, walls, at)
  afterFight(s, c, v, groups, dets, r, at)
  const st = ((s.camps ??= {})[c.idx] ??= { intel: 0, raids: 0 })
  const they = c.lair.kind === 'goblins' ? 'Goblins' : 'Orcs'
  const ours = Object.entries(r.tally).map(([vid, t]) => `${vid === v.id ? 'Of ours' : `Of the soldiers from ${s.villages[vid] ? V(s.villages[vid]) : 'afar'}`}: ${tallyText(t)}.`).join(' ')
  const report = `${they} from ${c.name} came in the night, ${r.orcs} of them. ${r.story.join(' ')} ${ours}`
  if (r.win) {
    v.morale = cheer(v.morale + 2)
    c.lair.strength = round2(c.lair.strength * 0.95)
    log(s, at, p.id, `${report} ${walls ? 'Our palisade held.' : 'We drove them off.'}`, 'good')
  } else {
    // what they carried off goes into the camp's hoard, to be won back
    for (const [g, n] of Object.entries(r.plunder) as [Good, number][]) {
      const k = Math.min(n, v.goods[g] ?? 0)
      if (k <= 0) continue
      addGoods(v, { [g]: -k })
      ;(st.plunder ??= {})[g] = round2((st.plunder[g] ?? 0) + k)
    }
    v.morale = cheer(v.morale - 5)
    c.lair.strength = round2(c.lair.strength * 1.05)
    const took = Object.keys(r.plunder).length ? ` They carried off ${fmtGoods(r.plunder)}.` : ''
    log(s, at, p.id, `${report} ${walls ? 'They took our palisade, and its armoury with it.' : 'They broke into our village.'}${took} A raid on ${c.name} could win it all back.`, 'monster')
  }
  for (const d of dets) if (d && s.villages[d.from] && s.villages[d.from].id !== v.id) {
    const t = r.tally[d.from]
    if (t) log(s, at, s.villages[d.from].playerId, `Your soldiers on ${V(v)}'s walls fought off a night raid${r.win ? '' : ', and lost'}. Yours: ${tallyText(t)}.`, r.win ? 'good' : 'monster')
  }
}

export function fmtGoods(g: Goods, k = 1, cost = false) {
  return Object.entries(g).map(([n, q]) => {
    const f = FOOD[n as Good]
    // goods: rounded down to hundredths, and never "0" for something there is some of (see shown);
    // a cost: rounded up, so what it says you need is always enough
    const x = (q ?? 0) * k * (f ? f.value : 1)
    const a = cost ? shownCost(x) : shown(x, 0.01)
    return f ? `${a} rations of ${n.replace('_', ' ')}` : `${a} ${n.replace('_', ' ')}`
  }).join(', ')
}
/** What something costs (or needs), rounded up to hundredths. */
export const fmtCost = (g: Goods, k = 1) => fmtGoods(g, k, true)

// ------------------------------------------------------------------ apply

/** From this moment trees are felled one at a time (each leaves a stump), the
 *  standing trees double each winter up to the hex's original number, and
 *  planting puts in two saplings that grow at winter. Before it, felling
 *  cleared the whole hex and saplings grew into forest in three days. */
export const TREES_FROM = '2026-11-19T13:00:00.000Z'

export function apply(s: GameState, world: World, ev0: GameEvent): GameState {
  applyEvent(s, world, ev0)
  if (world.nomad) setWork(world, s)
  return s
}

/** A nomad world: each camp's work area, a 6-hour walk from its hearth wagon (world/sight.ts workArea), over the ground
 *  as it is now (cleared forest is open going) and along everyone's roads and the NPC roads. Worked out after every
 *  event, so a road laid or a wood cleared widens it at once; nothing while a camp rolls. */
export function setWork(world: World, s: GameState) {
  const road = new Set<number>(), paved = new Set<number>()
  for (const r of world.nomad?.roads ?? []) for (const i of r.path) (r.paved ? paved : road).add(i)
  for (const p of world.nomad?.places ?? []) for (const h of p.hexes ?? [p.i]) paved.add(h)
  for (const v of Object.values(s.villages)) {
    for (const i of v.roads) road.add(i)
    for (const i of [...(v.paved ?? []), ...(v.city ?? [])]) paved.add(i)
  }
  for (const i of paved) road.delete(i)
  // (each hex is asked about many times, from every side and for every camp: look it up once)
  const seen = new Map<number, { terrain: Terrain; feature: Feature | null }>()
  const ground = (i: number) => {
    let g = seen.get(i)
    if (!g) { const l = landAt(world, s, i); seen.set(i, (g = { terrain: l.terrain, feature: l.feature })) }
    return g
  }
  for (const v of Object.values(s.villages)) {
    if (!v.nomad) continue
    if (v.trek) { delete v.work; continue }
    const k = v.moved ? MOVED_WORK : 1
    v.work = [...workArea(world, v.row * world.width + v.col, { road, paved }, WORK_SPEED * k, ground, Math.max(3, Math.round(WORK.maxRadius * k)))].sort((a, b) => a - b)
  }
}

function applyEvent(s: GameState, world: World, ev0: GameEvent): GameState {
  const ev = currentNames(ev0)
  linkCamps(s)
  levelWorld(world, s.levelled, s.coal, s.placed)
  upgradeState(s, world, ev.at)
  // each stable's count of the beasts it keeps, for its crew (they change with trades, births and losses)
  for (const o of Object.values(s.villages)) settleStables(o)
  const err = validate(s, world, ev)
  s.version++
  deliverCaravans(s, ev.at)
  moveCamps(s, world, ev.at)
  if (world.nomad) roadNews(world, s)
  digRoads(s, world, ev.at)
  crewsHome(s, ev.at)
  givePurses(s, ev.at)
  convertToCities(s, world, ev.at)
  convertCheese(s, ev.at)
  placeStarters(s, world, ev.at)
  moveWells(s, world, ev.at)
  warnOfOrcs(s, world, ev.at)
  foodUpdate(s, world, ev.at)
  giveClothes(s, ev.at)
  giveWells(s, world, ev.at)
  giveStaff(s, world, ev.at)
  if (err) {
    log(s, ev.at, ev.playerId, `(ignored: ${err})`, 'info')
    return s
  }
  const p = s.players[ev.playerId]
  switch (ev.t) {
    case 'join': return join(s, world, ev)
    case 'progress': return progress(s, world, p, ev)
    case 'habit': {
      const d = ensureDay(p, ev.date)
      const before = d.ticked ? structuredClone(d) : null
      d.habitsDone = d.habitsDone.filter((h) => h !== ev.habitId)
      if (ev.done) d.habitsDone.push(ev.habitId)
      if (before) amendNights(s, world, p, before, ev.at)
      return s
    }
    case 'habitAdd':
      p.habits.push(ev.habit)
      return s
    case 'habitRemove':
      p.habits = p.habits.filter((h) => h.id !== ev.habitId)
      return s
    case 'habitEdit': {
      const h = p.habits.find((x) => x.id === ev.habitId)!
      if (ev.name !== undefined) h.name = ev.name.trim()
      if (ev.days === null || (ev.days && ev.days.length === 7)) delete h.days
      else if (ev.days) h.days = [...new Set(ev.days)].sort()
      return s
    }
    case 'goal':
      if (ev.kind === null) delete p.goal
      // the days done this week still count toward a new goal
      else p.goal = { kind: ev.kind, target: ev.target!, done: p.goal?.done ?? [] }
      return s
    case 'goalTick': {
      const g = p.goal!
      g.done = g.done.filter((x) => x !== ev.date && x > addDays(ev.date, -GOAL_KEPT))
      if (ev.done) g.done = [...g.done, ev.date].sort()
      return s
    }
    case 'peddler': {
      const v = s.villages[p.villageId], to = s.villages[ev.to]
      const goods = Object.fromEntries(Object.entries(ev.goods ?? {}).filter(([, n]) => (n ?? 0) > 0)) as Goods
      addGoods(v, goods, -1)
      const mins = caravanMinutes(p, v, to, ev.at, world, s)
      s.caravans.push({ id: ev.id, from: v.id, to: to.id, goods, departAt: ev.at, arriveAt: new Date(Date.parse(ev.at) + mins * 60_000).toISOString(), peddler: { greeting: ev.greeting } })
      delete p.peddler
      log(s, ev.at, p.id, `A peddler set off for ${V(to)} with ${P(p)}'s greeting${Object.keys(goods).length ? ` and ${fmtGoods(goods)}` : ''}.`, 'info')
      return s
    }
    case 'habitGoal': {
      const h = p.habits.find((x) => x.id === ev.habitId)!
      h.goal = { target: round2(ev.target), unit: ev.unit.trim() }
      // a new target re-judges today
      const d = p.days[playerDate(new Date(ev.at), p.resetHour, p.tz)]
      if (d && !d.ticked) syncGoal(d, h)
      return s
    }
    case 'drink': {
      const h = p.habits.find((x) => x.id === ev.habitId)!
      const d = ensureDay(p, ev.date)
      const before = d.ticked ? structuredClone(d) : null
      const amounts = (d.amounts ??= {})
      amounts[h.id] = Math.max(0, round2((amounts[h.id] ?? 0) + ev.amount))
      syncGoal(d, h)
      if (before) amendNights(s, world, p, before, ev.at)
      return s
    }
    case 'freeze': {
      ensureDay(p, ev.date).frozen = true
      p.freezes--
      log(s, ev.at, p.id, `${P(p)} used a freeze for ${ev.date}.`, 'info')
      return s
    }
    case 'dayoff': {
      const d = ensureDay(p, ev.date)
      d.slots.forEach((x, k) => { if (ev.off.includes(k) && x.status !== 'full') x.off = true; else delete x.off })
      const was = !!d.sick
      if (ev.sick && d.slots.some((x) => x.off)) d.sick = true
      else delete d.sick
      if (d.sick && !was) log(s, ev.at, p.id, `🤒 ${P(p)} is ill today.`, 'info')
      return s
    }
    case 'route': {
      const v = s.villages[p.villageId]
      if (!v) return s
      if (ev.remove !== undefined) {
        v.routes = (v.routes ?? []).filter((r) => r.id !== ev.remove)
        if (!v.routes.length) delete v.routes
        log(s, ev.at, p.id, `${P(p)} stopped a trade route.`, 'info')
        return s
      }
      const r = ev.route!
      ;(v.routes ??= []).push({ id: ev.id, to: r.to, goods: { ...r.goods }, day: r.day })
      log(s, ev.at, p.id, `${P(p)} set up a weekly caravan to ${V(s.villages[r.to])}: ${fmtGoods(r.goods)} every ${DAY_NAMES[r.day]}.`, 'info')
      return s
    }
    case 'aid': {
      const v = s.villages[p.villageId], to = s.villages[ev.to]
      addGoods(v, ev.goods, -1)
      addGoods(to, ev.goods)
      // the giver's village is cheered, once a day for each village it helps
      const date = todayOf(s.players[to.playerId], ev.at)
      const helped = aidedToday(to, date)
      if (!helped.includes(v.id)) {
        to.aided = { date, from: [...helped, v.id] }
        v.morale = cheer(v.morale + AID_MORALE)
      }
      log(s, ev.at, p.id, `🤲 ${P(p)} sent aid to ${V(to)}: ${fmtGoods(ev.goods)}.`, 'good')
      return s
    }
    case 'vacation': {
      const list = (p.vacations ??= [])
      const now = list.find((x) => !x.until)
      if (ev.on) {
        // back since then (or today) and off again: the same vacation goes on
        const from = ev.from ?? ev.date
        const last = list[list.length - 1]
        if (last?.until && last.until >= from) { delete last.until; if (from < last.from) last.from = from }
        else list.push({ from })
        p.vacations = list.filter((x) => !x.until || x.until >= addDays(ev.date, -VACATION_KEPT))
        const who = ev.by === 'parent' ? `${P(p)}'s parent put them on vacation` : ev.by === 'admin' ? `A world admin put ${P(p)} on vacation` : `${P(p)} went on vacation`
        log(s, ev.at, p.id, `🏖️ ${who}${from < ev.date ? ` from ${from}` : ''}: the village waits for them just as it is.`, 'info')
      } else if (now) {
        now.until = ev.date
        // back the same day: there was no vacation
        if (now.from === ev.date) p.vacations = list.filter((x) => x !== now)
        if (!p.vacations.length) delete p.vacations
        log(s, ev.at, p.id, ev.by ? `${ev.by === 'parent' ? `${P(p)}'s parent` : 'A world admin'} brought ${P(p)} back from vacation.` : `${P(p)} is back from vacation.`, 'info')
      }
      return s
    }
    case 'seen': {
      const v = s.villages[p.villageId]
      if (v) v.seen = [...new Set([...(v.seen ?? []), ...ev.ids])].slice(-40)
      return s
    }
    case 'colors': {
      const c = { ...p.colors }
      if (ev.border !== undefined) { if (ev.border) c.border = ev.border.toLowerCase(); else delete c.border }
      if (ev.meeple !== undefined) { if (ev.meeple) c.meeple = ev.meeple.toLowerCase(); else delete c.meeple }
      p.colors = c
      return s
    }
    case 'roadplan': {
      const v = s.villages[p.villageId]
      // the team has been digging up to this moment (apply did that first); now it takes the new orders
      // (digging done on a hex stays with the hex: see digRoads)
      if (ev.plan) { v.roadPlan = ev.plan.map((h) => cellIndex(world, h.col, h.row)); v.roadDone = v.roadPlan.length ? s.roadWork?.[v.roadPlan[0]] ?? 0 : 0 }
      if (ev.crew !== undefined) v.roadCrew = ev.crew
      v.roadAt = ev.at
      return s
    }
    case 'resetHour':
      p.resetHour = ev.hour
      p.resetChangedAt = ev.at
      return s
    case 'act': return act(s, world, p, ev)
    case 'share': {
      const b = s.villages[p.villageId].buildings.find((x) => x.id === ev.building)!
      if (ev.open) delete b.closed
      else b.closed = true
      log(s, ev.at, p.id, ev.open ? `${P(p)} opened the ${BUILDINGS[b.type].name.toLowerCase()} to other camps' workers.` : `${P(p)} kept the ${BUILDINGS[b.type].name.toLowerCase()} to their own camp.`, 'info')
      return s
    }
    case 'wishes': {
      const v = s.villages[p.villageId]
      if (ev.wants.length) v.wants = [...ev.wants]; else delete v.wants
      if (ev.surplus.length) v.surplus = [...ev.surplus]; else delete v.surplus
      return s
    }
    case 'gossip': {
      const v = s.villages[p.villageId]
      const date = playerDate(ev.at, p.resetHour, p.tz)
      const r = rumourAt(world, s, v, ev.place, date)!
      const pl = world.nomad!.places[ev.place]
      // heard of, not seen: under a haze on this player's map only, until someone gets there (land seen since drops out)
      const seen = new Set(s.revealed)
      const heard = new Set((v.rumoured ?? []).filter((i) => !seen.has(i)))
      for (const i of rumourHexes(world, r)) if (!seen.has(i)) heard.add(i)
      v.rumoured = [...heard]
      v.heard = v.heard?.date === date ? { date, places: [...v.heard.places, ev.place] } : { date, places: [ev.place] }
      v.rumours = [...(v.rumours ?? []), { at: ev.at, text: r.text, col: r.col, row: r.row, place: pl.name }].slice(-60)
      // the world log says only that they listened: what they heard is theirs to find (or to tell in the party log)
      log(s, ev.at, p.id, `At ${pl.name}, ${P(p)} stopped to hear the gossip.`, 'info')
      return s
    }
    case 'contribute': {
      const v = s.villages[p.villageId]
      addGoods(v, ev.goods, -1)
      const got = ((s.ships ??= {})[ev.ferry] ??= {})
      for (const [g, n] of Object.entries(ev.goods)) if ((n ?? 0) > 0) got[g as Good] = round2((got[g as Good] ?? 0) + (n ?? 0))
      log(s, ev.at, p.id, `${P(p)} brought ${fmtGoods(ev.goods)} to the ship at the slipway.`, 'good')
      if (!Object.keys(shipLeft(s, ev.ferry)).length) log(s, ev.at, null, 'The ship is built! It will carry every train across the last sea.', 'good')
      return s
    }
    case 'ledger': {
      // the person's task list, as it stands in all their worlds: this world keeps its own record of the nights it
      // has worked out
      const l = ev.ledger
      const gone = p.tokens.filter((t) => !l.tokens.some((u) => u.id === t.id || tokenKey(u) === tokenKey(t))).length
      // days filled in from another world: this world works its nights out again too (see amendNights)
      const amended: DayRecord[] = []
      for (const [date, d] of Object.entries(l.days)) {
        const mine = ensureDay(p, date)
        if (mine.ticked && canFillIn(p, date, ev.at) && JSON.stringify({ ...mine, ticked: undefined, date: undefined }) !== JSON.stringify({ ...d, ticked: undefined, date: undefined })) amended.push(structuredClone(mine))
        p.days[date] = { ...structuredClone(d), date, ticked: mine.ticked }
      }
      p.habits = structuredClone(l.habits)
      p.habitSlots = Math.max(p.habitSlots, l.habitSlots)
      p.freezes = l.freezes
      p.tokens = structuredClone(l.tokens)
      p.resetHour = l.resetHour
      p.resetChangedAt = l.resetChangedAt
      p.tz = l.tz
      if (l.vacations?.length) p.vacations = structuredClone(l.vacations)
      else delete p.vacations
      for (const before of amended.sort((a, b) => (a.date < b.date ? -1 : 1))) amendNights(s, world, p, before, ev.at)
      if (gone && ev.why) log(s, ev.at, p.id, `${gone} action${gone === 1 ? '' : 's'} ${ev.why}.`, 'info')
      return s
    }
    case 'dump': {
      const v = s.villages[p.villageId]
      addGoods(v, ev.goods, -1)
      log(s, ev.at, p.id, `${P(p)} left ${fmtGoods(ev.goods)} behind: the wagons couldn't carry it all.`, 'info')
      return s
    }
    case 'stowing': {
      const v = s.villages[p.villageId]
      const plan = Object.fromEntries(Object.entries(ev.plan).filter(([, list]) => list?.length)) as StowPlan
      if (Object.keys(plan).length) v.stowing = plan
      else delete v.stowing
      return s
    }
    case 'halt': {
      const v = s.villages[p.villageId]
      const t = v.trek!
      const k = trekStep(t, ev.at)
      // fares for ferries not yet crossed come back
      ;(t.ferries ?? []).forEach((f, n) => { if (f.at >= k && t.fares?.[n]) addGoods(v, t.fares[n]) })
      makeCamp(s, world, v, t.path[k], ev.at, true)
      return s
    }
    case 'journal': {
      const e: JournalEntry = { id: ev.id, at: ev.at, playerId: p.id, name: p.name, text: ev.text.trim() }
      const title = ev.title?.trim()
      if (title) e.title = title
      const where = ev.where?.trim() || whereNow(world, s.villages[p.villageId], ev.at)
      if (where) e.where = where
      s.journal = [...(s.journal ?? []), e].slice(-JOURNAL_KEEP)
      log(s, ev.at, p.id, `${P(p)} wrote in the party log${title ? `: "${title}"` : ''}.`, 'info')
      return s
    }
    case 'unjournal':
      s.journal = (s.journal ?? []).filter((e) => e.id !== ev.entry)
      return s
    case 'wagon': {
      const v = s.villages[p.villageId]
      const b = v.buildings.find((x) => x.id === ev.building)!
      b.col = ev.col
      b.row = ev.row
      return s
    }
    case 'roads': return s // digRoads has already run, up to this moment
    case 'tick': tick(s, world, p, ev); runRoutes(s, world, p, ev); return s
    case 'abandon': return abandon(s, p, ev.at, !!ev.forget)
    case 'jobs': {
      const v = s.villages[p.villageId]
      v.autoJobs = ev.auto
      if (!ev.auto) v.jobs = Object.fromEntries(Object.entries(ev.jobs ?? {}).filter(([, n]) => n > 0))
      return s
    }
    case 'order': {
      const b = s.villages[p.villageId].buildings.find((x) => x.id === ev.building)!
      b.order = ev.recipe
      return s
    }
    case 'equip': return s // refused in validate: tools are goods now
    case 'split': {
      const k = p.tokens.findIndex((x) => x.id === ev.tokenId)
      const t = p.tokens[k]
      const into: TaskSize[] = t.size === 'big' ? ['medium', 'small'] : ['small', 'small']
      // two half-done tasks merged into a whole action split like one: both go, whole pieces come
      const id = ev.tokenId2 ? `${t.id}+${ev.tokenId2}` : t.id
      p.tokens.splice(k, 1, ...into.map((size, j) => ({ ...t, id: `${id}.${j}`, size, strength: 1 })))
      if (ev.tokenId2) p.tokens.splice(p.tokens.findIndex((x) => x.id === ev.tokenId2), 1)
      return s
    }
    case 'sendBack': {
      const v = s.villages[p.villageId]
      const c = s.caravans.find((x) => x.id === ev.caravan)!
      addGoods(v, ev.goods, -1)
      const back: Goods = { ...c.back }
      for (const [x, n] of Object.entries(ev.goods)) if ((n ?? 0) > 0) back[x as Good] = round2((back[x as Good] ?? 0) + (n ?? 0))
      c.back = back
      const from = s.villages[c.from]
      log(s, ev.at, p.id, `${V(v)} loaded ${fmtGoods(ev.goods)} onto ${from ? `${V(from)}'s` : 'the'} caravan, for its crew to carry home.`, 'good')
      return s
    }
    case 'garrison': {
      const v = s.villages[p.villageId]
      const d = garrison(s, v).find((x) => x.id === ev.detachment)!
      const from = s.villages[d.from]
      if (ev.accept) {
        d.status = 'stationed'
        d.since = ev.at
        log(s, ev.at, p.id, `${V(v)} took ${d.troops} troops from ${from ? V(from) : 'afar'} onto its walls (food for ${nightsOf(d)} nights).`, 'good')
      } else {
        sendHome(s, v, d, ev.at, d.status === 'waiting' ? 'were turned back at the gate' : 'were thanked and sent home', world)
      }
      return s
    }
    case 'barter': {
      const v = s.villages[p.villageId]
      addGoods(v, ev.give, -1)
      addGoods(v, ev.take)
      noteTrade(v, playerDate(ev.at, p.resetHour, p.tz), ev.merchant, ev.take, ev.give)
      // sheep bought from herders join a pen's flock (as yearlings), and the herders have that many fewer to spare
      const sheep = v.goods.sheep ?? 0
      if (sheep > 0) {
        const pen = v.buildings.find((b) => b.type === 'pen' && b.progress >= 1)!
        const f = flock(pen); f[1] += sheep; pen.herd = f
        delete v.goods.sheep
        const band = world.nomad ? herdersNear(world, v, playerDate(ev.at, p.resetHour, p.tz)) : null
        if (band) { const k = world.nomad!.places.indexOf(band); (s.herdsSold ??= {})[k] = (s.herdsSold[k] ?? 0) + sheep }
      }
      const gave = Object.keys(ev.give).length ? fmtGoods(ev.give) : 'nothing'
      log(s, ev.at, p.id, `${V(v)} traded ${gave} for ${fmtGoods(ev.take)} with a ${KIND_NAME[ev.merchant]}.`, 'good')
      return s
    }
    case 'rename': {
      const v = s.villages[p.villageId]
      const name = ev.name.trim()
      // a village still called after its founder follows the new name
      const town = townName(v)
      if (v.name === `${p.name}'s ${town}`) v.name = `${name}'s ${town}`
      log(s, ev.at, p.id, `${p.name} is now known as {p:${p.id}|${name}}.`, 'good')
      p.name = name
      return s
    }
  }
}

const KIND_NAME = { ship: 'trading ship', barge: 'river barge', caravan: 'overland caravan', pedlar: 'pedlar', herder: 'band of herders', miner: 'party of miners', woodsman: 'party of woodsmen' } as const

/** The village and all progress go; the map it revealed stays known to everyone. */
function abandon(s: GameState, p: Player, at: string, forget = false) {
  const v = s.villages[p.villageId]
  if (forget) forgetPlayer(s, p, v)
  s.caravans = s.caravans.filter((c) => c.from !== v.id && c.to !== v.id)
  // troops on its walls go home; its own troops abroad have no home to go to
  for (const d of [...garrison(s, v)]) sendHome(s, v, d, at, 'went home: the village they guarded is gone')
  if (s.garrisons) {
    delete s.garrisons[v.id]
    for (const host of Object.keys(s.garrisons)) s.garrisons[host] = s.garrisons[host].filter((d) => d.from !== v.id)
  }
  delete s.villages[v.id]
  delete s.players[p.id]
  log(s, at, null, forget ? 'A player left the world, and their village with them. The land is free again.' : `${P(p)} abandoned ${V(v)}. The land is free again.`, 'info')
  return s
}

/** A deleted account: the player's own log lines go, and everywhere else their names (and their village's, past
 *  and present) give way to "a former player" and "a village since abandoned". */
export function forgetPlayer(s: GameState, p: Player, v: Village) {
  const PLAYER = 'a former player', VILLAGE = 'a village since abandoned'
  const names = new Set([p.name])
  const places = new Set([v.name])
  for (const l of s.log) {
    for (const m of l.text.matchAll(/\{p:([^|}]*)\|([^}]*)\}/g)) if (m[1] === p.id) names.add(m[2])
    for (const m of l.text.matchAll(/\{v:([^|}]*)\|([^}]*)\}/g)) if (m[1] === v.id) places.add(m[2])
  }
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const word = (xs: Set<string>) => [...xs].filter((x) => x.trim().length > 1).sort((a, b) => b.length - a.length).map(esc)
  const placeRe = word(places).length ? new RegExp(`(?<![\\w'])(${word(places).join('|')})(?![\\w'])`, 'g') : null
  const nameRe = word(names).length ? new RegExp(`(?<![\\w'])(${word(names).join('|')})(?![\\w])`, 'g') : null
  s.log = s.log.filter((l) => l.playerId !== p.id)
  if (s.journal) s.journal = s.journal.filter((e) => e.playerId !== p.id)
  for (const l of s.log) {
    let t = l.text
      .replace(/\{p:([^|}]*)\|[^}]*\}/g, (all, id) => (id === p.id ? PLAYER : all))
      .replace(/\{v:([^|}]*)\|[^}]*\}/g, (all, id) => (id === v.id ? VILLAGE : all))
    // names written out in full (an old rename line, say): villages first, since they hold the player's name
    if (placeRe) t = t.replace(placeRe, VILLAGE)
    if (nameRe) t = t.replace(nameRe, PLAYER)
    l.text = t
  }
  for (const c of s.arrived ?? []) {
    if (c.from === v.id) c.fromName = VILLAGE
    if (c.to === v.id) c.toName = VILLAGE
  }
}

// ------------------------------------------------------------------ the party log (nomad worlds with one)

/** How long a page, its title and its location may be; how many pages a player may write a day; how many the log keeps. */
export const JOURNAL = { text: 2000, title: 60, where: 60, perDay: 10 }
const JOURNAL_KEEP = 500

function journalProblem(s: GameState, world: World, p: Player, ev: Extract<GameEvent, { t: 'journal' }>): string | null {
  if (!hasPartyLog(world.seed)) return 'This world keeps no party log'
  if (typeof ev.text !== 'string' || !ev.text.trim()) return 'Write something first'
  if (ev.text.trim().length > JOURNAL.text) return `A page holds at most ${JOURNAL.text} letters`
  if (ev.title != null && (typeof ev.title !== 'string' || ev.title.trim().length > JOURNAL.title)) return `A title is at most ${JOURNAL.title} letters`
  if (ev.where != null && (typeof ev.where !== 'string' || ev.where.trim().length > JOURNAL.where)) return `A location is at most ${JOURNAL.where} letters`
  const date = playerDate(ev.at, p.resetHour, p.tz)
  const today = (s.journal ?? []).filter((e) => e.playerId === p.id && playerDate(e.at, p.resetHour, p.tz) === date).length
  return today >= JOURNAL.perDay ? `That's ${JOURNAL.perDay} pages today: the ink can wait till tomorrow` : null
}

/** Where a train is, for the heading of a page: "camped on the marches", "on the road across the waste". */
export function whereNow(world: World, v: Village | undefined, at: string): string | null {
  if (!v || !world.nomad) return null
  const i = v.trek ? v.trek.path[trekStep(v.trek, at)] : v.row * world.width + v.col
  const cell = world.cells[i]
  if (i == null || !cell) return null
  const island = ISLANDS[islandOf(i % world.width, world.width)]?.name
  if (!island) return null
  if (cell.tier === 0) return 'at sea'
  return v.trek ? `on the road across ${island}` : `camped on ${island}`
}

/** A habit with a goal is done exactly when the day's total reaches it. */
function syncGoal(d: DayRecord, h: { id: string; goal?: { target: number } }) {
  if (!h.goal) return
  const done = (d.amounts?.[h.id] ?? 0) + 1e-9 >= h.goal.target
  d.habitsDone = d.habitsDone.filter((x) => x !== h.id)
  if (done) d.habitsDone.push(h.id)
}

/** Log lines name players and villages by reference, so a rename shows
 *  everywhere, even in old lines: {p:id|name-then} / {v:id|name-then}. */
const P = (p: { id: string; name: string }) => `{p:${p.id}|${p.name}}`
const V = (v: { id: string; name: string }) => `{v:${v.id}|${v.name}}`
/** The player a village belongs to, for the log (its name if they've gone). */
const who = (s: GameState, v: Village) => (s.players[v.playerId] ? P(s.players[v.playerId]) : v.name)
/** "a lumber camp", "an orchard" */
const an = (x: string) => `${/^[aeiou]/i.test(x) ? 'an' : 'a'} ${x}`

/** A log line with today's names filled in (the name at the time if it's gone). */
export function logText(s: GameState, text: string): string {
  return text.replace(/\{([pv]):([^|}]+)\|([^}]*)\}/g, (_, kind: string, id: string, then: string) =>
    (kind === 'p' ? s.players[id]?.name : s.villages[id]?.name) ?? then)
}

function log(s: GameState, at: string, playerId: string | null, text: string, kind: LogEntry['kind']) {
  s.log.push({ at, playerId, text, kind })
  if (s.log.length > 300) s.log.splice(0, s.log.length - 300)
}

/** Why a hex can't be laid with cobblestone (null if it can). */
export function cobbleError(world: World, s: GameState, v: Village, i: number, m?: Wall): string | null {
  const c = world.cells[i]
  if (!v.city?.length) return 'Your village has no city yet'
  if (v.city.includes(i)) return 'Cobbled already'
  if (!paveable(c)) return c.tier === 0 ? 'Not on water' : c.riverTo !== -1 ? 'Not over a river' : 'Cobblestone cannot be laid on this ground'
  if (distance(c, v) > CITY_RADIUS) return 'Too far from the village square'
  if (!neighbours(c.col, c.row).some(([nc, nr]) => nc >= 0 && nr >= 0 && nc < world.width && nr < world.height && v.city!.includes(nr * world.width + nc))) return 'Cobbles must join the city'
  if (buildingAt(s, c.col, c.row) || villageAt(s, c.col, c.row)) return 'Something is built here already'
  if (!hasGoods(v, actCost('cobble', m))) return `Needs ${fmtCost(actCost('cobble', m))}`
  return null
}

/** A hex taken into a city is cleared of trees for good (the open land stays open). Returns how many stood. */
function clearForCity(world: World, s: GameState, i: number, at: string): number {
  const land = landAt(world, s, i)
  if (!hasTrees(land)) return 0
  const standing = treeCount(land)
  const old = s.woods?.[i]
  ;(s.woods ??= {})[i] = { n: 0, young: 0, max: old?.max ?? Math.max(1, standing), kind: old?.kind ?? (land.feature?.startsWith('pine') ? 'pine' : 'oak'), since: at.slice(0, 10) }
  return standing
}

/** Immigrants arrive, with their travel food: the people and the food go in, and the arrival is kept as
 *  a note for the player (and a line in the log). */
function welcome(s: GameState, v: Village, at: string, kind: 'update' | 'winter', people: number) {
  if (people < 1) return
  const origin = originFor(`${v.id}|${at.slice(0, 10)}|${kind}`)
  const goods: Goods = { ...travelFood(people, origin), ...(at >= CLOTHES_FROM ? { clothes: round2(people / 2), shoes: round2(people / 2) } : {}) }
  if (kind === 'winter') v.population = round2(v.population + people)
  addGoods(v, goods)
  const a: Arrival = { id: `${kind}-${at.slice(0, 10)}`, at, kind, people, from: origin.name, goods }
  v.arrivals = [...(v.arrivals ?? []), a].slice(-6)
  log(s, at, v.playerId, `${people} newcomers from ${origin.name} settled in ${V(v)}, with ${TRAVEL_DAYS} days of food: ${fmtGoods(goods)}.`, 'good')
}

/** Hexes a village's city can't take: any village's square, and anything built. */
function takenHexes(world: World, s: GameState, except: Village): Set<number> {
  const taken = new Set<number>()
  for (const o of Object.values(s.villages)) {
    taken.add(cellIndex(world, o.col, o.row))
    for (const b of o.buildings) taken.add(cellIndex(world, b.col, b.row))
    for (const x of o.outposts) taken.add(cellIndex(world, x.col, x.row))
    if (o !== except) for (const i of o.city ?? []) taken.add(i)
  }
  return taken
}

/** From this moment people are counted one by one: until then a village counted households of five. Every
 *  village (and every caravan crew, band of troops and worker assignment) is converted once, and each gets
 *  a city: its square and two cobbled hexes beside it, where the player lays more and builds homes. */
export const CITY_FROM = '2026-11-22T20:30:00.000Z'
function convertToCities(s: GameState, world: World, at: string) {
  if (s.headsScaled || at < CITY_FROM) return
  // A surprise in an old world's data must never stop the game (every event passes through here): the
  // conversion is done in place, but on any failure the world is put back as it was and tried again later.
  const snap = structuredClone({ villages: s.villages, caravans: s.caravans, homeward: s.homeward, garrisons: s.garrisons, woods: s.woods, log: s.log })
  try {
    for (const v of Object.values(s.villages)) {
      const before = v.population
      v.population = Math.round(v.population * HEADS)
      welcome(s, v, at, 'update', v.population - Math.round(before))
      if (v.away) v.away *= HEADS
      if (v.jobs) for (const k of Object.keys(v.jobs)) v.jobs[k] *= HEADS
      v.city = claimCity(world, v, takenHexes(world, s, v))
      for (const i of v.city) clearForCity(world, s, i, at)
    }
    for (const c of s.caravans ?? []) if (c.crew) c.crew *= HEADS
    for (const h of s.homeward ?? []) h.crew *= HEADS
    for (const ds of Object.values(s.garrisons ?? {})) for (const d of ds) d.troops *= HEADS
    if (Object.keys(s.villages).length) log(s, at, null, `A one-time update: villagers are counted one by one now, so every village is ${HEADS} times bigger on paper (the same food, work and fighting strength). Each has a cobbled city: lay more cobblestone and build cottages and town houses there for room to grow.`, 'good')
    s.headsScaled = true
  } catch (e) {
    console.error('the one-time update could not run yet:', e)
    for (const [id, saved] of Object.entries(snap.villages)) {
      const v = s.villages[id] as unknown as Record<string, unknown>
      for (const k of Object.keys(v)) delete v[k]
      Object.assign(v, saved)
    }
    s.caravans = snap.caravans; s.homeward = snap.homeward; s.garrisons = snap.garrisons; s.woods = snap.woods; s.log = snap.log
    delete s.headsScaled
  }
}

/** From this moment cheese is counted in rations (one person's cheese for a day), 15 to the old unit, and salt
 *  in pinches, one to a ration (SALT_PER_OLD to the old unit). Every store, caravan and band of troops is
 *  converted once. */
export const CHEESE_FROM = '2026-11-23T02:00:00.000Z'
const CHEESE_RATIONS = 15
function convertCheese(s: GameState, at: string) {
  if (s.cheeseRations || at < CHEESE_FROM) return
  const x = (g: Goods | undefined) => {
    if (g?.cheese) g.cheese = round2(g.cheese * CHEESE_RATIONS)
    if (g?.salt) g.salt = round2(g.salt * SALT_PER_OLD)
  }
  for (const v of Object.values(s.villages)) {
    x(v.goods)
    for (const a of v.arrivals ?? []) x(a.goods)
    for (const t of Object.values(v.trade?.took ?? {})) x(t)
    for (const t of Object.values(v.trade?.got ?? {})) x(t)
  }
  for (const c of s.caravans ?? []) x(c.goods)
  for (const ds of Object.values(s.garrisons ?? {})) for (const d of ds) x(d.food)
  s.cheeseRations = true
}

/** From CLOTHES_FROM people wear out their clothes and shoes: every village (and every new one) is handed a spare set
 *  of each for everyone, once, so nobody starts in rags. */
function giveClothes(s: GameState, at: string) {
  if (at < CLOTHES_FROM) return
  for (const v of Object.values(s.villages)) {
    if (v.clothed) continue
    const n = Math.ceil(v.population)
    addGoods(v, { clothes: n, shoes: n })
    v.clothed = true
  }
}

/** From this moment a village's square is laid out in its city: a well and a few homes spread over the
 *  cobbles, instead of three town houses on one hex. New villages start that way; every village already
 *  standing with a city of three hexes or more is rearranged once. Nothing else about it changes: not its
 *  food, goods or people, and the places its people live in stay the same. */
export const STARTER_FROM = '2026-11-23T04:00:00.000Z'
function placeStarters(s: GameState, world: World, at: string) {
  if (s.startersPlaced || at < STARTER_FROM) return
  try {
    for (const v of Object.values(s.villages)) {
      if (v.starter || (v.city?.length ?? 0) < 3) continue
      const st = starterFor(world, v)
      if (!st) continue
      v.starter = st.starter
      v.homes = [...(v.homes ?? []), ...st.homes]
      log(s, at, v.playerId, `${v.name}'s square has been laid out across its cobbles: a well, and ${st.homes.length} homes with room between them. Nothing else changed.`, 'good')
    }
    s.startersPlaced = true
  } catch (e) {
    console.error('laying out the squares could not run yet:', e)
  }
}

/** From this moment monster camps are raided from a palisade (see camps.ts) instead of by one village's
 *  expedition; troops leaving a palisade walk home (eating on the way) instead of being home at once, and
 *  leave while their food still covers the road; and the camps don't raid villages on spring nights. */
export const RAIDS_FROM = '2026-11-27T04:30:00.000Z'
/** From SHARE_FROM a nomad camp's new buildings start kept to the camp (Building.closed) until its owner opens them to
 *  other camps; those built before were open to every camp in reach, and stay open. */
export const SHARE_FROM = '2026-12-15T03:55:00.000Z'
const ORC_RAID = 'Orc raiders stomped through and carried off '
/** Once, from RAIDS_FROM: every village hears who the orcs have raided lately, and where the nearest camp is
 *  (a note, see Arrivals), so neighbours think about sending soldiers to a palisade in the spring. */
function warnOfOrcs(s: GameState, world: World, at: string) {
  if (s.orcWarning || at < RAIDS_FROM) return
  s.orcWarning = true
  // the outfitter makes kit now: one already standing waits to be told what
  for (const v of Object.values(s.villages)) for (const b of v.buildings) if (b.type === 'outfitter' && b.order === undefined) b.order = ''
  const since = new Date(Date.parse(at) - 10 * 86_400_000).toISOString()
  const raids = s.log.filter((e) => e.at >= since && e.text.startsWith(ORC_RAID) && e.playerId)
  const orcs = campsOf(s).filter((c) => c.lair.kind === 'orcs')
  for (const v of Object.values(s.villages)) {
    const raided = raids.map((e) => ({ village: Object.values(s.villages).find((x) => x.playerId === e.playerId)?.id ?? '', at: e.at, took: e.text.slice(ORC_RAID.length).replace(/\.$/, '') }))
      .filter((r) => r.village)
    const near = [...orcs].sort((a, b) => distance(a.lair, v) - distance(b.lair, v))[0]
    // the riders say where it is: the camp and the ground round it are known from now on
    if (near) reveal(world, s, near.lair, 1)
    ;(v.arrivals ??= []).push({
      id: `orcs-${at}`, at, kind: 'orcs', people: 0, from: '', goods: {}, raided,
      ...(near ? { camp: { name: near.name, col: near.lair.col, row: near.lair.row, hexes: distance(near.lair, v) } } : {}),
    })
    v.arrivals = v.arrivals.slice(-6)
  }
}

/** From this moment a village's well stands where three of its cobbled hexes meet, with an open square
 *  round it and the homes packed round that (as in the village builder demo), and the Granary is a Barn
 *  built on the cobbles. New villages start that way. Every village already standing with a city of three
 *  hexes or more has its well moved to that corner once, its homes laid out again round the square, and each
 *  granary it finished rebuilt as a barn in the city (if they all fit; otherwise it stays as it was).
 *  Nothing else changes: not its food, goods or people, nor the room its homes have. */
export const SQUARE_FROM = '2026-11-27T00:45:00.000Z'
/** Raise or lower the odd one of the three hexes meeting at a village's square to the others' level. */
function levelCity(s: GameState, world: World, v: Village) {
  const change = levelling(world, v)
  if (!Object.keys(change).length) return
  s.levelled = { ...(s.levelled ?? {}), ...change }
  levelWorld(world, s.levelled, s.coal, s.placed)
}
function moveWells(s: GameState, world: World, at: string) {
  if (s.wellsMoved || at < SQUARE_FROM) return
  const before = s.levelled
  try {
    for (const v of Object.values(s.villages)) {
      if (!v.starter || (v.city?.length ?? 0) < 3) continue
      const city = v.city!
      const granaries = v.buildings.filter((b) => b.type === 'granary' && b.progress >= 1)
      // the old House buildings beside the city: their hex is cobbled and the House becomes two cottages
      const houses = v.buildings.filter((b) => {
        if (b.type !== 'house' || b.progress < 1) return false
        const i = cellIndex(world, b.col, b.row)
        return !city.includes(i) && paveable(world.cells[i]) && city.some((c) => distance(world.cells[c], b) === 1)
      })
      const houseHexes = houses.map((b) => cellIndex(world, b.col, b.row))
      const cottages = houses.flatMap((_, k) => [cottageFor(v, 2 * k + 1), cottageFor(v, 2 * k + 2)])
      // everything if it fits; else without the barns, without the Houses, or just the square
      const tries: [boolean, boolean][] = [[true, true], [true, false], [false, true], [false, false]]
      let done: { r: NonNullable<ReturnType<typeof relayout>>; withHouses: boolean; withBarns: boolean } | null = null
      const was = s.levelled
      const tried = new Set<string>()
      for (const [h, g] of tries) {
        const withHouses = h && houses.length > 0, withBarns = g && granaries.length > 0
        if (tried.has(`${withHouses}${withBarns}`)) continue
        tried.add(`${withHouses}${withBarns}`)
        const w: Village = { ...v, city: withHouses ? [...city, ...houseHexes] : city }
        levelCity(s, world, w)
        const r = relayout(world, w, withBarns ? granaries.length : 0, withHouses ? cottages : [])
        if (r) { done = { r, withHouses, withBarns }; break }
        // no room: the ground goes back as it was too
        s.levelled = was
        levelWorld(world, s.levelled, s.coal, s.placed)
      }
      if (!done) continue
      const { r, withHouses, withBarns } = done
      v.starter = r.starter
      v.homes = r.homes
      if (withHouses) {
        v.city = [...city, ...houseHexes]
        for (const i of houseHexes) clearForCity(world, s, i, at)
      }
      v.buildings = v.buildings.filter((b) => !(withBarns && granaries.includes(b)) && !(withHouses && houses.includes(b)))
      const also = [
        withHouses ? `${houses.length === 1 ? 'its House is now two cottages, on new cobbles' : `its ${houses.length} Houses are now cottages, on new cobbles`}` : '',
        withBarns ? 'its granary is now a barn in the city (it stores just as much)' : '',
      ].filter(Boolean)
      log(s, at, v.playerId, `${V(v)}'s well now stands where its cobbled hexes meet, on level ground with a square round it, and its homes have been moved round the square${also.length ? `; ${also.join('; ')}` : ''}. Nothing else changed.`, 'good')
    }
    s.wellsMoved = true
  } catch (e) {
    s.levelled = before
    levelWorld(world, s.levelled, s.coal, s.placed)
    console.error('moving the wells could not run yet:', e)
  }
}

function join(s: GameState, world: World, ev: Extract<GameEvent, { t: 'join' }>) {
  const vid = 'v_' + ev.playerId
  const p: Player = {
    id: ev.playerId, name: ev.name, villageId: vid, resetHour: ev.resetHour, resetChangedAt: null, tz: ev.tz,
    habits: [], habitSlots: 1, perfectStreak: 0, freezes: 1, days: {}, tokens: [], lastTick: null,
    joined: playerDate(ev.at, ev.resetHour, ev.tz),
  }
  const v: Village = {
    id: vid, playerId: p.id, foundedAt: ev.at, name: `${ev.name}'s ${ev.role ? ROLE_TOWN[ev.role] : 'Village'}`, ...(ev.role ? { role: ev.role } : {}),
    col: ev.site.col, row: ev.site.row, population: 5 * HEADS, morale: MORALE_BASE,
    goods: { grain: ev.at >= FOOD_FROM ? 18 : 12, timber: 8, stone: 3, berries: 4, ...(ev.at >= PURSE_FROM ? PURSE : {}) }, buildings: [], outposts: [], roads: [], planted: [], cleared: [],
    winterForecast: 'tight',
  }
  s.players[p.id] = p
  s.villages[vid] = v
  if (world.nomad) return joinCamp(s, world, p, v, ev)
  v.city = claimCity(world, v, takenHexes(world, s, v))
  for (const i of v.city) clearForCity(world, s, i, ev.at)
  if (ev.at >= STARTER_FROM) {
    if (ev.at >= SQUARE_FROM) levelCity(s, world, v)
    const st = starterFor(world, v, ev.at >= SQUARE_FROM)
    if (st) { v.starter = st.starter; v.homes = st.homes }
  }
  const field = ev.at >= FOOD_FROM ? starterField(world, s, v) : null
  if (field) v.buildings.push(field)
  reveal(world, s, ev.site, 4)
  log(s, ev.at, p.id, `{p:${ev.playerId}|${ev.name}} founded a ${ev.role ? `${ev.role} ` : ''}village.`, 'good')
  return s
}

/** A nomad world: the player's village is a wagon train (see nomad.ts), with a living wagon and a store wagon
 *  besides the hearth wagon, and some hay for the oxen. */
/** What a train sets out with: it all fits in its wagons (2,700 lb), with the oxen walking alongside. */
export const CAMP_START_GOODS: Goods = { grain: 18, berries: 4, hay: 0.5, ox: 6, wheel: 4, workbench: 1, tent: 5 }
function joinCamp(s: GameState, world: World, p: Player, v: Village, ev: Extract<GameEvent, { t: 'join' }>) {
  v.nomad = true
  v.name = `${p.name}'s ${townName(v)}`
  v.campedAt = ev.at
  // no timber or stone to haul: a train carries food, its purse, and what it needs to grow
  v.goods = { ...(ev.at >= PURSE_FROM ? PURSE : {}) }
  addGoods(v, CAMP_START_GOODS)
  v.buildings.push(
    { id: `${ev.id}-living`, type: 'living_wagon', col: v.col, row: v.row, progress: 1 },
    { id: `${ev.id}-stores`, type: 'store_wagon', col: v.col, row: v.row, progress: 1 },
  )
  arrange(world, s, landFn(world, s), v)
  reveal(world, s, ev.site, CAMP_SIGHT)
  log(s, ev.at, p.id, `{p:${p.id}|${p.name}} drew up a wagon train in the far west, bound for ${world.nomad!.goal.name}.`, 'good')
  return s
}

/** Nomad trains roll on (run before every event): each one on the road is put on the hex it has reached by
 *  now, its wagons with it; one that has got in makes camp. */
function moveCamps(s: GameState, world: World, at: string) {
  for (const v of Object.values(s.villages)) {
    const t = v.trek
    if (!t) continue
    const k = trekStep(t, at)
    if (k >= t.path.length - 1) { makeCamp(s, world, v, t.path[t.path.length - 1], trekEnd(t), false); continue }
    const c = world.cells[t.path[k]]
    v.col = c.col
    v.row = c.row
    for (const b of v.buildings) if (isMobile(v, b)) { b.col = c.col; b.row = c.row }
  }
}

/** A train makes camp on hex i: the wagons spread out round the hearth, the land round it shows, and a train in
 *  reach of the goal town has arrived (and when the last one has, the world is won). */
function makeCamp(s: GameState, world: World, v: Village, i: number, at: string, halted: boolean) {
  const c = world.cells[i]
  // its ships: those it sailed moor offshore where it landed; any it didn't get to stay where they were
  const t = v.trek
  if (t?.sails) {
    const k = t.path.indexOf(i)
    for (const sl of t.sails) {
      if (sl.launch < k) {
        const m = world.cells[t.path[sl.moor]]
        ;(v.moored ??= []).push({ col: m.col, row: m.row })
      } else if (sl.from) (v.moored ??= []).push(sl.from)
      else addGoods(v, { sea_ship: 1 })
    }
  }
  v.col = c.col
  v.row = c.row
  delete v.trek
  v.campedAt = at
  arrange(world, s, landFn(world, s), v)
  reveal(world, s, c, CAMP_SIGHT)
  log(s, at, v.playerId, halted ? `${V(v)} pulled up and made camp.` : `${V(v)} rolled into camp.`, 'good')
  const goal = world.nomad?.goal
  const p = s.players[v.playerId]
  if (goal && p && !s.reached?.[p.id] && distance(c, goal) <= GOAL_REACH) {
    ;(s.reached ??= {})[p.id] = at
    log(s, at, p.id, `${P(p)}'s wagon train reached ${goal.name}!`, 'good')
    if (!s.won && Object.values(s.villages).every((o) => s.reached![o.playerId])) {
      s.won = at
      log(s, at, null, `Every wagon train has reached ${goal.name}. The journey is done!`, 'good')
    }
  }
}

const townName = (v: Village) => (v.nomad ? 'Wagon Train' : v.role ? ROLE_TOWN[v.role] : 'Village')
const ROLE_TOWN: Record<string, string> = {
  farm: 'Farmstead', port: 'Trading Post', mining: 'Mine', forestry: 'Woodhall', herding: 'Steading', explorer: 'Camp',
}

/** Map knowledge is shared by every human player in the world. */
function reveal(world: World, s: GameState, at: { col: number; row: number }, radius: number) {
  const set = new Set(s.revealed)
  for (const o of spiral(at, radius)) {
    if (o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height) set.add(cellIndex(world, o.col, o.row))
  }
  s.revealed = [...set]
  // a nomad world: seeing a place on a paved road brings news of the places down it
  if (world.nomad) roadNews(world, s)
}

function progress(s: GameState, world: World, p: Player, ev: Extract<GameEvent, { t: 'progress' }>) {
  if (ev.at >= CATCH_UP_FROM) {
    const before = p.days[ev.date]?.ticked ? structuredClone(p.days[ev.date]) : null
    progressInner(s, p, ev)
    if (before) amendNights(s, world, p, before, ev.at)
    return s
  }
  const late = lateTick(p, ev)
  const before = late ? dayScore(p.days[ev.date]) : 0
  const res = progressInner(s, p, ev)
  if (late) {
    // the night already passed: harvest the extra the better score would have made
    const v = s.villages[p.villageId]
    const d = p.days[ev.date]
    const gain = dayScore(d) - before
    if (v && gain > 0 && weekSeason(ev.date) !== 'winter' && !v.trek) {
      const made = produce(s, world, v, p, d, ev.date, 0.85 * (gain / 100), ev.at)
      log(s, ev.at, p.id, `${P(p)} finished a task from ${ev.date}${Object.keys(made).length ? `: the village made ${fmtGoods(made)} more` : ''}.`, 'good')
    }
  }
  return res
}

function progressInner(s: GameState, p: Player, ev: Extract<GameEvent, { t: 'progress' }>) {
  const d = ensureDay(p, ev.date)
  const slot = d.slots[ev.slot]
  const val = (st: string) => (st === 'full' ? 1 : st === 'half' ? 0.5 : 0)
  const delta = val(ev.status) - val(slot.status)
  slot.status = ev.status
  // done after all: it's on again
  if (ev.status !== 'none') delete slot.off
  const mine = p.tokens.filter((t) => t.date === ev.date && t.slot === ev.slot)
  if (delta > 0) {
    const half = mine.find((t) => t.strength < 1)
    if (half) half.strength = Math.min(1, half.strength + delta)
    else p.tokens.push({ id: `${p.id}:${ev.date}:${ev.slot}:${ev.id}`, size: slot.size, strength: delta, date: ev.date, slot: ev.slot })
  } else if (delta < 0) {
    let remove = -delta
    for (const t of mine) {
      if (remove <= 0) break
      const take = Math.min(t.strength, remove)
      t.strength -= take
      remove -= take
    }
    p.tokens = p.tokens.filter((t) => t.strength > 1e-9)
  }
  return s
}

/** Which real-life task an action came from ("date:slot"), the same in every world the player plays: an action is
 *  spent once, wherever it's spent (one task list per person across their worlds: see src/server/ledger.ts). */
export const tokenKey = (t: { date: ISODate; slot: number }) => `${t.date}:${t.slot}`

/** From this moment a building is raised a level in one go: all the big tasks the level takes (as many as its
 *  number, less any put toward it before) are spent together, so a level is never left half done. */
export const IMPROVE_AT_ONCE_FROM = '2026-12-17T12:45:00.000Z'
/** The other big actions an Improve spends besides the one it's made with (oldest first), or why it can't yet. */
export function improveTokens(p: Player, b: Building, spent: string[]): string[] | string {
  const level = (b.level ?? 1) + 1
  const need = Math.max(1, Math.ceil(level - (b.improving ?? 0) - 1e-9))
  const more = p.tokens.filter((t) => t.size === 'big' && t.strength >= 1 && !spent.includes(t.id))
    .sort((a, b) => a.date.localeCompare(b.date) || a.slot - b.slot)
  if (more.length < need - 1) return `Level ${level} takes ${need} big actions at once: you have ${more.length + 1}`
  return more.slice(0, need - 1).map((t) => t.id)
}

function consumeToken(p: Player, id: string) {
  p.tokens = p.tokens.filter((t) => t.id !== id)
}

function act(s: GameState, world: World, p: Player, ev: Extract<GameEvent, { t: 'act' }>) {
  const v = s.villages[p.villageId]
  const free = ev.action === 'caravan'
  const tok = (free ? { id: FREE, size: 'small', strength: 1 } : spentToken(p, ev)) as Token
  const k = tok.strength
  const i = cellIndex(world, ev.col, ev.row)
  const rng = rngFor(s.worldSeed, ev.id)
  const land0 = landAt(world, s, i)
  if (!free) {
    consumeToken(p, ev.tokenId)
    if (ev.tokenId2) consumeToken(p, ev.tokenId2)
  }
  switch (ev.action) {
    case 'move': {
      const plan = planTrek(world, s, landFn(world, s), v, ev)
      if (typeof plan === 'string') break // checked in validate
      const total = plan.fares.reduce((a, n) => a + n, 0)
      const pay = total > 0 ? ev.goods ?? {} : {}
      addGoods(v, pay, -1)
      // its own ships: the nearest moored ones first, then from the stores; each moors offshore where it lands
      const sails: NonNullable<Trek['sails']> = []
      if (plan.sails) {
        const ships = shipsFor(v)
        for (let k = 1; k < plan.path.length; k++) {
          if (world.cells[plan.path[k]].tier !== 0 || world.cells[plan.path[k - 1]].tier === 0) continue
          let land = k
          while (land < plan.path.length && world.cells[plan.path[land]].tier === 0) land++
          const from = ships[sails.length] ?? null
          if (from) v.moored = (v.moored ?? []).filter((m) => m !== from)
          else addGoods(v, { sea_ship: -1 })
          sails.push({ launch: k - 1, moor: land - 1, from })
        }
      }
      // each ferry's share of what was paid, refunded if the train stops short of it
      const fares = plan.fares.map((f) => Object.fromEntries(Object.entries(pay).map(([g, n]) => [g, round2((n ?? 0) * f / total)])) as Goods)
      // oxen that went hungry last night pull slower
      const slow = weakOxen(v, playerDate(ev.at, p.resetHour, p.tz)) ? WEAK_OXEN : 1
      v.moved = true
      v.trek = { path: plan.path, times: trekTimes(p, ev.at, plan.minutes.map((m) => m * slow)), departAt: ev.at, ...(plan.ferries.length ? { ferries: plan.ferries, fares } : {}), ...(sails.length ? { sails } : {}) }
      for (const b of v.buildings) if (isMobile(v, b)) { b.col = v.col; b.row = v.row }
      const hours = (Date.parse(trekEnd(v.trek)) - Date.parse(ev.at)) / 3_600_000
      const days = Math.round(hours / 2.4) / 10
      const ferried = plan.ferries.map((f) => world.nomad!.ferries[f.ferry].name)
      log(s, ev.at, p.id, `${P(p)} broke camp: ${V(v)} is on the road, ${plan.path.length - 1} hexes${ferried.length ? `, by ${ferried.join(' and ')} (paid ${fmtGoods(pay)})` : ''}${plan.sails ? `, sailing ${plan.sails === 1 ? 'its own ship' : `${plan.sails} of its own ships`} (moored offshore where it lands)` : ''}, ${hours < 30 ? `about ${Math.max(1, Math.round(hours))} hour${Math.round(hours) <= 1 ? '' : 's'}` : `about ${days} days`}.`, 'info')
      break
    }
    case 'refit': {
      const b = buildingAt(s, ev.col, ev.row)!.building
      const old = b.fitting
      if (old) addGoods(v, { [old]: 1 })
      if (ev.fitting) {
        addGoods(v, { [ev.fitting]: -1 })
        b.fitting = ev.fitting
        b.order = BUILDINGS.workshop_wagon.recipes!.find((r) => r.fitting === ev.fitting)!.id
      } else { delete b.fitting; b.order = '' }
      log(s, ev.at, p.id, ev.fitting ? `${P(p)} fitted a workshop wagon with a ${GOOD_LABEL[ev.fitting].toLowerCase()}${old ? `, and put the ${GOOD_LABEL[old].toLowerCase()} back in the stores` : ''}.` : `${P(p)} took the ${GOOD_LABEL[old!].toLowerCase()} out of a workshop wagon: it's back in the stores.`, 'info')
      break
    }
    case 'teardown': {
      const b = buildingAt(s, ev.col, ev.row)!.building
      const back = refundOf(v, b, ev.at)
      if (b.fitting) addGoods(v, { [b.fitting]: 1 })
      addGoods(v, back)
      const sheep = flockLeaves(v, b)
      v.buildings = v.buildings.filter((x) => x !== b)
      if (v.jobs) delete v.jobs[b.id]
      log(s, ev.at, p.id, `${P(p)} pulled down the ${BUILDINGS[b.type].name.toLowerCase()}: ${fmtGoods(back) || 'nothing'} back in the stores${sheep}.`, 'info')
      break
    }
    case 'hay': {
      const n = round2(HAY_CUT * k * (v.goods.scythe ? 4 / 3 : 1))
      addGoods(v, { hay: n })
      grazeOut(s, i, ev.at)
      log(s, ev.at, p.id, `${P(p)} made ${n} loads of hay.`, 'good')
      break
    }
    case 'scout': {
      const radius = scoutRadius(v, k)
      reveal(world, s, ev, radius)
      const found = spiral(ev, radius).map((o) => s.lairs.find((l) => !l.cleared && l.col === o.col && l.row === o.row)).find(Boolean)
      log(s, ev.at, p.id, found ? `${P(p)} sent scouts out, and they spotted ${found.kind} nearby!` : `${P(p)} scouted new land.`, found ? 'monster' : 'info')
      break
    }
    case 'gather': {
      const g = GATHER[land0.resource!]!
      if (g === 'timber') {
        // wood by hand is trees felled, as with cutting wood
        const { n, felled, left } = cutWood(world, s, i, land0, k, ev.at)
        addGoods(v, { timber: n })
        log(s, ev.at, p.id, `${P(p)} gathered ${n} timber, felling ${felled === 1 ? 'a tree' : `${felled} trees`}. ${left ? `${left} tree${left === 1 ? '' : 's'} left on that hex.` : 'The hex is bare now.'}`, 'good')
        break
      }
      let n = gatherAmount(g, k)
      if (ev.at >= DEPLETION_FROM) {
        const left = leftAt(world, s, i)
        if (left && left.good === g) { n = round2(Math.min(n, left.surface)); dig(s, i, n) }
        if (g === 'game') n = hunt(world, s, i, playerDate(ev.at, p.resetHour, p.tz), n)
      }
      addGoods(v, { [g]: n })
      log(s, ev.at, p.id, `${P(p)} gathered ${n} ${g.replace('_', ' ')}.`, 'good')
      break
    }
    case 'pick': {
      const n = round2(Math.min(3 * k, leftAt(world, s, i)!.surface))
      dig(s, i, n)
      addGoods(v, { stone: n })
      const rest = leftAt(world, s, i)!.surface
      const field = buildingAt(s, ev.col, ev.row)?.building
      log(s, ev.at, p.id, `${P(p)} cleared ${n} stone.${rest < 1 ? ' The ground is picked clean' + (field && BUILDINGS[field.type].crop ? ': nothing holds the crops back now.' : '.') : ''}`, 'good')
      break
    }
    case 'rice': {
      const n = round2(3 * k)
      addGoods(v, { rice: n })
      log(s, ev.at, p.id, `${P(p)} gathered ${n} wild rice. The marsh reseeds itself.`, 'good')
      break
    }
    case 'peat': {
      const n = round2(3 * k)
      addGoods(v, { peat: n })
      log(s, ev.at, p.id, `${P(p)} cut ${n} peat. The bog fills in behind.`, 'good')
      break
    }
    case 'chop': {
      // woods run out: every load of wood is trees felled (a tree for a small action), so cutting a hex never gives
      // more than clearing it would; the trees spread back in winter
      const { n, felled, left } = cutWood(world, s, i, land0, k, ev.at)
      addGoods(v, { timber: n })
      log(s, ev.at, p.id, `${P(p)} felled ${felled === 1 ? 'a tree' : `${felled} trees`} for ${n} timber. ${left ? `${left} tree${left === 1 ? '' : 's'} left on that hex.` : 'The last of them: the hex is bare.'}`, 'good')
      break
    }
    case 'clear': {
      const wood = land0.terrain === 'forest' ? 3 : 1
      if (ev.at >= TREES_FROM) {
        // every tree comes down, and the land is open for good (until someone plants it again)
        const standing = Math.max(1, treeCount(land0) - (land0.stumps ?? 0))
        const n = round2(wood * standing * k)
        const woods = (s.woods ??= {})
        const old = woods[i]
        woods[i] = { n: 0, young: 0, max: old?.max ?? Math.max(1, treeCount(land0)), kind: old?.kind ?? (land0.feature?.startsWith('pine') ? 'pine' : 'oak'), since: ev.at.slice(0, 10) }
        addGoods(v, { timber: n })
        log(s, ev.at, p.id, `${P(p)} cleared the trees for ${n} timber. The land is open for good.`, 'good')
        break
      }
      const n = round2(wood * k)
      v.planted = v.planted.filter((x) => x.cell !== i)
      if (!v.cleared.includes(i)) v.cleared.push(i)
      addGoods(v, { timber: n })
      log(s, ev.at, p.id, `${P(p)} felled the trees for ${n} timber. The land is open.`, 'good')
      break
    }
    case 'plant':
      if (ev.at >= TREES_FROM) {
        const woods = (s.woods ??= {})
        const was = treeCount(world.cells[i])
        woods[i] = { n: 0, young: 2, max: Math.max(2, was), kind: world.cells[i].feature?.startsWith('pine') ? 'pine' : 'oak', since: ev.at.slice(0, 10) }
        log(s, ev.at, p.id, `${P(p)} planted two saplings. They take root in winter, and the trees spread from there.`, 'good')
        break
      }
      v.cleared = v.cleared.filter((x) => x !== i)
      v.planted.push({ cell: i, date: ev.at.slice(0, 10) })
      log(s, ev.at, p.id, `${P(p)} planted saplings. A forest in three days.`, 'good')
      break
    case 'cobble': {
      addGoods(v, actCost('cobble', ev.material), -1)
      ;(v.city ??= []).push(i)
      const felled = clearForCity(world, s, i, ev.at)
      const timber = round2(felled * (world.cells[i].terrain === 'forest' ? 3 : 1) * 0.5)
      if (timber > 0) addGoods(v, { timber })
      log(s, ev.at, p.id, felled ? `${P(p)} laid cobblestone: another hex of the city. ${felled} tree${felled === 1 ? '' : 's'} came down for it (+${timber} timber).` : `${P(p)} laid cobblestone: another hex of the city.`, 'good')
      break
    }
    case 'home': {
      const h = ev.home!, def = HOMES[h.kind]
      addGoods(v, actCost('home', ev.material, h), -1)
      ;(v.homes ??= []).push({ kind: h.kind, key: h.key, x: h.x, y: h.y, side: h.side })
      log(s, ev.at, p.id, isDwelling(h.kind) ? `${P(p)} built ${an(def.name.toLowerCase())} in the city: room for ${def.cap} more villagers.` : `${P(p)} built ${an(def.name.toLowerCase())} in the city: room to store ${(def.storage ?? 0) * FOOD_SCALE} more rations.`, 'good')
      break
    }
    case 'upgrade': {
      const h = ev.home!
      addGoods(v, actCost('upgrade', ev.material), -1)
      v.homes![ev.replace!] = { kind: 'townhouse', key: h.key, x: h.x, y: h.y, side: h.side }
      log(s, ev.at, p.id, `${P(p)} pulled down a cottage and raised a town house in its place: room for ${HOMES.townhouse.cap - HOMES.cottage.cap} more villagers.`, 'good')
      break
    }
    case 'pave':
      addGoods(v, actCost('pave', ev.material), -1)
      const fresh = !Object.values(s.villages).some((x) => x.roads.includes(i))
      if (!v.roads.includes(i)) v.roads.push(i)
      ;(v.paved ??= []).push(i)
      // the road team has nothing left to dig here
      if (v.roadPlan?.includes(i)) v.roadPlan = v.roadPlan.filter((j) => j !== i)
      log(s, ev.at, p.id, fresh ? (world.cells[i].riverTo !== -1 ? `${P(p)} built a ${ev.material === 'brick' ? 'brick' : 'stone'} bridge over the river.` : `${P(p)} laid a paved road.`) : `${P(p)} paved a stretch of road with ${ev.material === 'brick' ? 'brick' : 'stone'}.`, 'good')
      break
    case 'well':
      addGoods(v, actCost('well', ev.material), -1)
      ;(s.wells ??= {})[i] = true
      log(s, ev.at, p.id, `${P(p)} dug a well: fresh water for the herds nearby.`, 'good')
      break
    case 'dig_clay': {
      const n = round2(Math.min(3 * k, clayLeft(world, s, i)!))
      const dug = (s.clayDug ??= {})
      dug[i] = round2((dug[i] ?? 0) + n)
      addGoods(v, { clay: n })
      log(s, ev.at, p.id, `${P(p)} dug ${n} clay.${(clayLeft(world, s, i) ?? 0) < 1 ? (clayRenews(world, i) ? ' Dug out until winter brings more.' : ' That pit is dug out for good.') : ''}`, 'good')
      break
    }
    case 'road':
      v.roads.push(i)
      log(s, ev.at, p.id, world.cells[i].riverTo !== -1 ? `${P(p)} built a bridge over the river.` : `${P(p)} laid a dirt road.`, 'good')
      break
    case 'build': {
      const def = BUILDINGS[ev.building!]
      let existing = buildingAt(s, ev.col, ev.row)
      const target = def.mine ? digTarget(world, s, v, def, ev.col, ev.row) : null
      const digOf = (_d: typeof def) => (target !== null && target !== i ? { dig: target } : {})
      let carried: Pick<Building, 'sown' | 'sownWet' | 'order'> = {}
      if (existing && !(existing.building.type === def.id && existing.building.progress < 1)) {
        // pulled down to make room: the materials come back
        const old = existing.building
        if (def.upgrades) carried = { sown: old.sown, sownWet: old.sownWet, ...(old.order ? { order: old.order } : {}) } // an upgraded field keeps its crop
        addGoods(v, refundOf(v, old, ev.at))
        const sheep = flockLeaves(v, old)
        v.buildings = v.buildings.filter((b) => b !== old)
        log(s, ev.at, p.id, `${P(p)} pulled down the ${BUILDINGS[old.type].name.toLowerCase()}: ${fmtGoods(refundOf(v, old, ev.at)) || 'nothing'} back in the stores${sheep}.`, 'info')
        existing = null
      }
      const old = !existing && reopens(world, s, v, def, ev.col, ev.row) ? world.nomad!.mines.find((m) => m.i === i)! : null
      // finishing a half-built one goes on in what it was begun in
      const begun = existing && existing.building.type === def.id && existing.building.progress < 1 ? existing.building : null
      addGoods(v, buildCost(v, def, ev.at, { world, s, col: ev.col, row: ev.row }, begun ? begun.material : ev.material), -k)
      if (old) {
        // an old mine, shored up again: it digs where it always did, as deep as it went; any other old building
        // opens again at the level it was left at
        const kept = old.kind ? ((old.level ?? 1) > 1 ? { level: old.level } : {}) : { depth: old.depth }
        v.buildings.push({ id: ev.id, type: def.id, col: ev.col, row: ev.row, progress: Math.min(1, k), ...kept, reopened: true, ...(ev.at >= SHARE_FROM ? { closed: true as const } : {}), ...(old.dig !== i ? { dig: old.dig } : {}) })
        const what = old.kind ? ((old.level ?? 1) > 1 ? `at level ${old.level}` : 'patched up') : old.depth > 1 ? `its shaft still ${old.depth} levels deep` : 'cleared of its rubble'
        log(s, ev.at, p.id, `${P(p)} opened up an old ${def.name.toLowerCase()} again, ${what}.`, 'good')
        break
      }
      if (existing) existing.building.progress = Math.min(1, existing.building.progress + k)
      // a workshop does nothing until someone picks what it makes (from RAIDS_FROM; '' is nothing picked yet)
      else v.buildings.push({ id: ev.id, type: def.id, col: ev.col, row: ev.row, progress: Math.min(1, k), ...(v.nomad && ev.at >= SHARE_FROM ? { closed: true as const } : {}), ...(def.herd && ev.at >= LIVESTOCK_FROM ? { herd: emptyFlock() } : {}), ...(ev.material && def.walls ? { material: ev.material } : {}), ...digOf(def), ...(def.recipes && !def.smelts && ev.at >= RAIDS_FROM ? { order: def.startOrder ?? '' } : {}), ...(carried.sown !== undefined ? carried : {}) })
      const b = buildingAt(s, ev.col, ev.row)!.building
      // a crop finished today gives its first crop tomorrow (see shift)
      if (b.progress >= 1 && def.crop) b.builtOn = playerDate(ev.at, p.resetHour, p.tz)
      log(s, ev.at, p.id, b.progress >= 1 ? `${P(p)} built ${an(def.name.toLowerCase())}!` : `${P(p)} half-built ${an(def.name.toLowerCase())}.`, 'good')
      break
    }
    case 'caravan': {
      const to = s.villages[ev.to!]
      dispatchCaravan(world, s, p, v, to, ev.id, ev.goods!, ev.food ?? {}, ev.crew!, ev.at, k >= 1 ? 1 : 0.4, ev.wagons ?? 0)
      if (ev.welcome) {
        // a welcome for new neighbours lifts the village's own spirits
        ;(v.greeted ??= []).push(to.id)
        v.morale = cheer(v.morale + WELCOME_MORALE)
        log(s, ev.at, p.id, `${V(v)} sent a welcoming caravan of ${ev.crew} to ${V(to)} with ${fmtGoods(ev.goods!)}. Morale +${WELCOME_MORALE}%.`, 'good')
      } else log(s, ev.at, p.id, `${P(p)} sent a caravan of ${ev.crew} to ${V(to)}.`, 'info')
      break
    }
    case 'troops': {
      const to = s.villages[ev.to!]
      const goods = ev.goods ?? {}
      addGoods(v, goods, -1)
      // they're still the village's people, just away (see workers.people)
      v.away = (v.away ?? 0) + ev.troops!
      const pick = (f: (g: Good) => boolean) => Object.fromEntries(Object.entries(goods).filter(([g, n]) => f(g as Good) && n)) as Goods
      const d: Detachment = { id: ev.id, from: v.id, troops: ev.troops!, gear: pick((g) => (ev.at >= RAIDS_FROM ? GEAR : OLD_GEAR).includes(g)), food: pick((g) => !!FOOD[g]), status: 'waiting', since: ev.at }
      ;((s.garrisons ??= {})[to.id] ??= []).push(d)
      log(s, ev.at, p.id, `${d.troops} troops from ${V(v)} marched to ${V(to)}'s palisade${Object.keys(d.gear).length ? ` with ${fmtGoods(d.gear)}` : ''} and food for ${nightsOf(d)} nights. They wait at the gate.`, 'info')
      break
    }
    case 'outpost':
      addGoods(v, { timber: 6, stone: 2 }, -k)
      v.outposts.push({ col: ev.col, row: ev.row, radius: k >= 1 ? 1 : 0 } as Village['outposts'][number])
      reveal(world, s, ev, 2)
      log(s, ev.at, p.id, k >= 1 ? `${P(p)} founded an outpost.` : `${P(p)} pitched a small camp.`, 'good')
      break
    case 'work': {
      const b = buildingAt(s, ev.col, ev.row)!.building
      const got = shift(s, world, v, b, k * moraleK(v), playerDate(ev.at, p.resetHour, p.tz), ev.at, { roll: ev.id })
      wearAnvil(v, b, got, k)
      cutWoods(world, s, v, b, got, playerDate(ev.at, p.resetHour, p.tz), ev.at)
      log(s, ev.at, p.id, `${P(p)} worked an extra shift at the ${BUILDINGS[b.type].name.toLowerCase()}: ${fmtGoods(got) || 'nothing'}.`, 'good')
      break
    }
    case 'mushrooms': {
      const b = buildingAt(s, ev.col, ev.row)!.building
      b.beds = true
      log(s, ev.at, p.id, `${P(p)} laid mushroom beds in the old galleries of the ${BUILDINGS[b.type].name.toLowerCase()}: one more worker, and dried mushrooms every night.`, 'good')
      break
    }
    case 'improve': {
      // a level takes as many big tasks as its number: from IMPROVE_AT_ONCE_FROM, all of them at once
      const b = buildingAt(s, ev.col, ev.row)!.building
      const level = (b.level ?? 1) + 1
      const name = BUILDINGS[b.type].name.toLowerCase()
      if (ev.at >= IMPROVE_AT_ONCE_FROM) {
        const more = improveTokens(p, b, [])
        if (typeof more !== 'string') for (const id of more) consumeToken(p, id)
        addGoods(v, BUILDINGS[b.type].levelCost?.[level] ?? {}, -1)
        delete b.improving
        b.level = level
        log(s, ev.at, p.id, `${P(p)} raised the ${name} to level ${level}.`, 'good')
        break
      }
      b.improving = round2((b.improving ?? 0) + k)
      if (b.improving + 1e-9 < level) {
        log(s, ev.at, p.id, `${P(p)} worked on the ${name}: ${b.improving} of ${level} big tasks toward level ${level}.`, 'info')
        break
      }
      delete b.improving
      b.level = level
      log(s, ev.at, p.id, `${P(p)} raised the ${name} to level ${level}.`, 'good')
      break
    }
    case 'deepen': {
      const b = buildingAt(s, ev.col, ev.row)!.building
      const depth = (b.depth ?? 1) + 1
      if (!b.sinking) addGoods(v, DEEPEN_COST[depth], -1)
      if (world.nomad) {
        // a level takes as many big tasks as its number
        b.sinking = round2((b.sinking ?? 0) + k)
        if (b.sinking + 1e-9 < depth) {
          log(s, ev.at, p.id, `${P(p)}'s miners dug on toward level ${depth}: ${b.sinking} of ${depth} big tasks done.`, 'info')
          break
        }
        delete b.sinking
      }
      b.depth = depth
      const di = digHex(world, b)
      const lv = levels(world, s, di)
      log(s, ev.at, p.id, `${V(v)} sank its ${BUILDINGS[b.type].name.toLowerCase()} to level ${depth}${lv && lv[depth] > 0.5 ? '' : ': no ore down there'}.`, 'good')
      // deep under a mountain, the miners may break into something
      const d = dungeonUnder(world, di)
      if (d && depth >= d.level && !s.dungeons?.[di]) {
        ;(s.dungeons ??= {})[di] = { kind: d.kind, villageId: v.id, raids: d.raids, strength: d.strength, found: ev.at }
        log(s, ev.at, p.id, `${P(p)}'s miners broke through into ${DUNGEON[d.kind].name}! An expedition could raid it.`, 'monster')
      }
      break
    }
    case 'siege': {
      const fort = strongholdAt(world, i)!
      const state = ((s.sieges ??= {})[i] ??= { strength: fort.strength })
      const g = gearWith(s, v)
      // the guns: each cannon needs 2 cannonballs and 2 powder, each musket a charge of powder and a lead shot
      let powder = v.goods.gunpowder ?? 0
      const cannon = Math.min(Math.floor(g.cannon ?? 0), Math.floor((v.goods.cannonballs ?? 0) / 2), Math.floor(powder / 2))
      powder -= cannon * 2
      const muskets = Math.min(Math.floor(g.musket ?? 0), Math.floor(powder), Math.floor(g.shot ?? 0))
      // the party builds its rams and towers before the walls (local timber if there's wood near), adding to any it brought
      const built = siegeEngines(world, s, v, i)
      addGoods(v, built.cost, -1)
      const engines = { ram: Math.floor(v.goods.ram ?? 0) + built.ram, siege_tower: Math.floor(v.goods.siege_tower ?? 0) + built.siege_tower }
      const walls = wallsAfter(engines, cannon)
      const food = Math.min(6, (v.goods.bread ?? 0) / foodUnit('bread') + (v.goods.cheese ?? 0) / foodUnit('cheese') + (v.goods.smoked_fish ?? 0))
      const pw = (4 + (people(v) + troopsAt(s, v)) * 0.5 / HEADS + Math.min(g.bronze ?? 0, 5) * 2 + Math.min(g.iron ?? 0, 5) * 2.5 +
        Math.min(g.steel ?? 0, 5) * 4 + Math.min(g.leather ?? 0, 5) * 0.5 + food * 0.5 + muskets * 4 + cannon * 6) * (k >= 1 ? 1 : 0.6)
      const defend = state.strength * walls
      const win = rng() < pw / (pw + defend)
      // what the assault uses up, win or lose: powder, shot, and the engines thrown at the walls
      const spent: Goods = {}
      if (cannon) { spent.cannonballs = cannon * 2; spent.gunpowder = cannon * 2 }
      if (muskets) { spent.gunpowder = (spent.gunpowder ?? 0) + muskets; spent.shot = muskets }
      if (v.goods.ram) spent.ram = Math.min(Math.floor(v.goods.ram), 3)
      if (v.goods.siege_tower) spent.siege_tower = Math.floor(v.goods.siege_tower)
      for (const f of ['bread', 'cheese', 'smoked_fish'] as const) if ((v.goods[f] ?? 0) >= foodUnit(f)) spent[f] = (spent[f] ?? 0) + foodUnit(f)
      addGoods(v, spent, -1)
      const rams = (spent.ram ?? 0) + built.ram, towers = (spent.siege_tower ?? 0) + built.siege_tower
      const kit = [cannon && `${cannon} cannon`, muskets && `${muskets} muskets`, rams && `${rams} rams`, towers && `${towers} siege towers`].filter(Boolean).join(', ')
      if (built.ram || built.siege_tower) log(s, ev.at, p.id, `${P(p)}'s party built ${[built.siege_tower && `${built.siege_tower} siege tower${built.siege_tower > 1 ? 's' : ''}`, built.ram && `${built.ram} ram${built.ram > 1 ? 's' : ''}`].filter(Boolean).join(' and ')} before ${fort.name}${built.wood ? ', from timber cut nearby' : ''}: ${fmtGoods(built.cost) || 'nothing from the stores'}.`, 'info')
      if (win) {
        state.fallen = ev.at
        state.by = v.id
        addGoods(v, fort.loot)
        v.morale = cheer(v.morale + 10)
        log(s, ev.at, p.id, `${V(v)} stormed ${fort.name}${kit ? ` with ${kit}` : ''}: the walls (x${walls}) gave way and the keep fell! Its hoard: ${fmtGoods(fort.loot)}.`, 'good')
      } else {
        v.morale = cheer(v.morale - 10)
        state.strength = round2(state.strength * 0.9) // the defenders are worn down a little all the same
        log(s, ev.at, p.id, `${P(p)} laid siege to ${fort.name}, but its walls held (x${walls}). ${kit ? `Spent: ${kit}. ` : ''}Bring timber, iron and hides for rams and siege towers, or cannon, to break them.`, 'monster')
      }
      break
    }
    case 'recon': {
      const c = campAt(s, ev.col, ev.row)!
      const st = ((s.camps ??= {})[c.idx] ??= { intel: 0, raids: 0 })
      st.intel = Math.min(MAX_INTEL, st.intel + 1)
      log(s, ev.at, p.id, `${P(p)}'s scouts lay in the bracken and watched ${c.name}: every war council near it now knows it ${['', 'a little', 'fairly well', 'well', 'inside out'][st.intel]}.`, 'info')
      break
    }
    case 'raid': {
      const c = campAt(s, ev.col, ev.row)!
      // the host's own, with the kit in its stores; each detachment on the walls with what it brought
      const dets: (Detachment | null)[] = []
      const groups: Group[] = []
      if (ev.troops) { groups.push({ village: v.id, troops: ev.troops, gear: v.goods }); dets.push(null) }
      for (const d of stationed(s, v)) { groups.push({ village: d.from, troops: d.troops, gear: d.gear }); dets.push(d) }
      const r = fight(s, c, groups, ev.strategy ?? 'assault', ev.at)
      const st = ((s.camps ??= {})[c.idx] ??= { intel: 0, raids: 0 })
      afterFight(s, c, v, groups, dets, r, ev.at)
      if (c.lair.kind === 'dragon' && r.dragonLeft !== undefined) st.dragonHp = r.dragonLeft
      const who_ = [...new Set(groups.map((g) => g.village))].filter((x) => x !== v.id).map((x) => s.villages[x]).filter(Boolean)
      const allies = who_.length ? ` with soldiers from ${who_.map((x) => V(x!)).join(' and ')}` : ''
      const ours = Object.entries(r.tally).map(([vid, t]) => `${vid === v.id ? 'Of ours' : `From ${s.villages[vid] ? V(s.villages[vid]) : 'afar'}`}: ${tallyText(t)}.`).join(' ')
      const report = `${r.story.join(' ')} ${ours}`
      if (r.win) {
        for (const [vid, goods] of Object.entries(r.shares)) {
          const home = s.villages[vid]
          if (!home) continue
          addGoods(home, goods)
          home.morale = cheer(home.morale + 4)
          if (vid !== v.id) log(s, ev.at, home.playerId, `Your soldiers marched with ${V(v)} on ${c.name}, and won. Yours: ${tallyText(r.tally[vid] ?? { lost: 0, wounded: 0, captured: 0, ran: 0, unhurt: 0 })}. Your share of the plunder came home: ${fmtGoods(goods)}.`, 'good')
        }
        // our people they held come home, and what they'd carried off from us goes out with the shares
        for (const [vid, n] of Object.entries(st.prisoners ?? {})) {
          const home = s.villages[vid]
          if (!home || !n) continue
          home.away = Math.max(0, (home.away ?? 0) - n)
          log(s, ev.at, home.playerId, `${n} of your people, held at ${c.name}, were freed in ${V(v)}'s raid and came home.`, 'good')
        }
        st.prisoners = {}
        st.plunder = {}
        st.raids++
        st.intel = Math.floor(st.intel / 2)
        st.raidedAt = ev.at
        st.quietUntil = new Date(Date.parse(ev.at) + QUIET_DAYS * 86_400_000).toISOString()
        c.lair.strength = round2(c.lair.strength * 0.6)
        if (r.broken) c.lair.cleared = true
        const gone = c.lair.kind === 'dragon' ? (r.broken ? ' The dragon is gone for good.' : ` The dragon will be back, with ${r.dragonLeft} of its strength.`) : r.broken ? ' The camp broke up and scattered for good.' : ` The ${c.lair.kind} scattered; they'll be back.`
        log(s, ev.at, p.id, `${V(v)} raided ${c.name}${allies} and won! ${report} The hoard: ${fmtGoods(r.hoard)}, shared by soldiers sent.${gone}`, 'good')
      } else {
        for (const vid of new Set(groups.map((g) => g.village))) {
          const home = s.villages[vid]
          if (!home) continue
          home.morale = cheer(home.morale - 5)
          if (vid !== v.id) log(s, ev.at, home.playerId, `Your soldiers marched with ${V(v)} on ${c.name}, and were beaten back. Yours: ${tallyText(r.tally[vid] ?? { lost: 0, wounded: 0, captured: 0, ran: 0, unhurt: 0 })}.`, 'monster')
        }
        c.lair.strength = round2(c.lair.strength * 1.1)
        st.intel = Math.min(MAX_INTEL, st.intel + 1) // they learned something, the hard way
        log(s, ev.at, p.id, `${V(v)}'s raid on ${c.name}${allies} was beaten back. ${report} The ${c.lair.kind === 'dragon' ? 'dragon is' : `${c.lair.kind} are`} bolder for it.`, 'monster')
      }
      break
    }
    case 'expedition': {
      const g = gearWith(s, v)
      const dungeon = s.dungeons?.[i]
      const lair = dungeon ? null : s.lairs.find((l) => l.col === ev.col && l.row === ev.row && !l.cleared)!
      const food = Math.min(6, (g.bread ?? 0) / foodUnit('bread') + (g.cheese ?? 0) / foodUnit('cheese') + (g.smoked_fish ?? 0))
      const outfitter = done(v).some((b) => b.type === 'outfitter') ? 5 : 0
      let pw = 4 + (people(v) + troopsAt(s, v)) * 0.5 / HEADS + Math.min(g.bronze ?? 0, 5) * 2 + Math.min(g.iron ?? 0, 5) * 2.5 +
        Math.min(g.steel ?? 0, 5) * 4 + Math.min(g.leather ?? 0, 5) * 0.5 + outfitter + food * 0.5
      pw *= k >= 1 ? 1 : 0.6
      const win = rng() < pw / (pw + (dungeon ?? lair!).strength)
      for (const f of ['bread', 'cheese', 'smoked_fish'] as const) {
        const take = Math.min(v.goods[f] ?? 0, foodUnit(f))
        if (take) addGoods(v, { [f]: -take })
      }
      if (dungeon) {
        const D = DUNGEON[dungeon.kind]
        if (win) {
          addGoods(v, D.loot)
          dungeon.raids -= 1
          log(s, ev.at, p.id, `${D.win} Loot: ${fmtGoods(D.loot)}.${dungeon.raids <= 0 ? ' ' + D.empty : ''}`, 'good')
        } else {
          v.morale = cheer(v.morale - 4)
          dungeon.strength += 1
          log(s, ev.at, p.id, D.lose, 'monster')
        }
        break
      }
      if (win) {
        const lair_ = lair!
        lair_.cleared = true
        const loot = LOOT[lair_.kind]
        addGoods(v, loot)
        log(s, ev.at, p.id, `${CHEEK.win[lair_.kind]} Loot: ${fmtGoods(loot)}.`, 'good')
      } else {
        v.morale = cheer(v.morale - 6)
        lair!.strength += 1
        log(s, ev.at, p.id, CHEEK.lose[lair!.kind], 'monster')
      }
      break
    }
  }
  return s
}

const LOOT: Record<string, Goods> = {
  goblins: { copper: 2, berries: 3 },
  orcs: { iron: 2, leather: 2 },
  trolls: { tin: 2, relic: 1 },
  dragon: { dragon_scale: 2, relic: 2, tin: 3 },
}

const CHEEK = {
  win: {
    goblins: 'The goblins fled, dropping their stolen spoons.',
    orcs: 'The orcs surrendered and asked for the bread recipe.',
    trolls: 'The troll lost a riddle contest and moved out.',
    dragon: 'The dragon sulked off to find a less organised kingdom.',
  },
  lose: {
    goblins: 'The goblins pelted your party with turnips. Retreat!',
    orcs: 'The orcs were having a party. Your party was not invited.',
    trolls: 'The troll sat on the bridge and would not budge.',
    dragon: 'The dragon yawned. Your eyebrows may grow back.',
  },
  raid: {
    goblins: 'Goblins snuck in overnight and pinched',
    orcs: 'Orc raiders stomped through and carried off',
    trolls: 'A troll wandered by and ate',
    dragon: 'A dragon swooped low and scorched',
  },
} as const

/** How long a caravan from `from` to `to` sent at `at` takes on the road:
 *  20 minutes a hex, less on a day its sender ticked a walking habit. */
/** Minutes to cross a hex: overland, on a dirt road (three times as fast), paved (three times faster again). */
export const HEX_MINUTES = { wild: 240, road: 80, paved: 80 / 3 } as const

export function caravanMinutes(p: Player, from: Village, to: Village, at: string, world?: World, s?: GameState): number {
  const walked = p.days[at.slice(0, 10)]?.habitsDone.some((h) => p.habits.find((x) => x.id === h)?.effect === 'movement')
  const k = walked ? 0.6 : 1
  if (!world || !s) return distance(from, to) * HEX_MINUTES.wild * k
  const { roads, paved } = roadSets(world, s)
  // each hex between the villages at the speed its road allows; the last step into town goes like the one before it
  const way = wayBetween(world, s, from, to)
  const pace = way.slice(1, -1).map((i) => (paved.has(i) ? HEX_MINUTES.paved : roads.has(i) ? HEX_MINUTES.road : HEX_MINUTES.wild))
  const steps = [...pace, pace.length ? pace[pace.length - 1] : HEX_MINUTES.wild]
  return Math.round(steps.reduce((a, m) => a + m, 0) * k)
}

/** The shortest way along road hexes from one village to another (through any village on the way), or null.
 *  A dirt road also runs on through a hex with a building or an outpost on it, from one road to another
 *  (the map draws it to the building and on), but not from one such hex to the next. */
export function roadPath(world: World, s: GameState, from: Village, to: Village, pavedOnly = false): number[] | null {
  const { roads, paved, towns, stops } = roadSets(world, s)
  const onRoad = (i: number) => towns.has(i) || (pavedOnly ? paved.has(i) : roads.has(i))
  const start = cellIndex(world, from.col, from.row), goal = cellIndex(world, to.col, to.row)
  const prev = new Map<number, number>([[start, -1]])
  const queue = [start]
  while (queue.length) {
    const i = queue.shift()!
    if (i === goal) break
    const c = world.cells[i]
    for (const [nc, nr] of neighbours(c.col, c.row)) {
      if (nc < 0 || nr < 0 || nc >= world.width || nr >= world.height) continue
      const j = nr * world.width + nc
      if (prev.has(j)) continue
      // into a building's hex only off a road, and out of one only onto a road
      const through = !pavedOnly && stops.has(j) && onRoad(i)
      if (!onRoad(j) && !through) continue
      prev.set(j, i)
      queue.push(j)
    }
  }
  if (!prev.has(goal)) return null
  const out: number[] = []
  for (let i = goal; i !== -1; i = prev.get(i)!) out.push(i)
  return out.reverse()
}

/** The way a caravan goes: along the roads if they connect, otherwise straight across country. */
function wayBetween(world: World, s: GameState, from: Village, to: Village): number[] {
  return roadPath(world, s, from, to) ?? line(from, to).map((o) => cellIndex(world, o.col, o.row))
}

/** What sending a caravan costs: a medium task cross-country, a small one when a road connects
 *  the villages, and nothing at all on paved road the whole way (ox carts, which must come home first). */
export function caravanTier(world: World, s: GameState, from: Village, to: Village): 'medium' | 'small' | 'free' {
  if (roadPath(world, s, from, to, true)) return 'free'
  if (roadPath(world, s, from, to)) return 'small'
  return 'medium'
}

/** From this moment a caravan eats only the provisions its trip needs, packed to the ration; before, everything
 *  packed went (and grain was packed by the ten rations). */
export const PROVISIONS_FROM = '2026-12-17T15:00:00.000Z'
/** The provisions a trip needing `need` rations eats, in the order they were packed: the rest isn't touched. */
export function eatOnly(food: Goods, need: number): Goods {
  const out: Goods = {}
  let left = need
  for (const [g, n] of Object.entries(food) as [Good, number][]) {
    const per = FOOD[g]?.value ?? 0
    if (left <= 1e-9 || per <= 0 || n <= 0) continue
    const k = Math.min(n, left / per)
    out[g] = round2(k)
    left -= k * per
  }
  return out
}

/** A caravan sets out: its goods and provisions leave the stores, its people are away until they're home again.
 *  Returns when they're home. */
function dispatchCaravan(world: World, s: GameState, p: Player, v: Village, to: Village, id: string, goods: Goods, food: Goods, crew: number, at: string, share = 1, wagons = 0): string {
  addGoods(v, goods, -1)
  // provisions are eaten on the road: from PROVISIONS_FROM only what the trip needs (the rest stays in the stores)
  addGoods(v, at >= PROVISIONS_FROM ? eatOnly(food, provisionsFor(crew, caravanMinutes(p, v, to, at, world, s))) : food, -1)
  // it goes overnight: a there-and-back in a night when they're close, there and home again over more nights further off
  const nights = caravanNights(p, v, to, at, world, s)
  const arriveAt = nightAfter(p, at, Math.ceil(nights / 2)), homeAt = nightAfter(p, at, nights)
  v.away = (v.away ?? 0) + crew
  const carry = caravanCarry(world, s, v, to, crew, wagons)
  const n = v.nomad ? cartsFor(world, s, v, to, crew, goods, food, wagons) : 0
  if (n > 0 || carry.wagons > 0) (v.cartsOut ??= []).push({ n, ...(carry.wagons ? { wagons: carry.wagons } : {}), until: homeAt })
  // the animals it leads are away too, until they're home (so they can't go out twice)
  if (carry.donkeys || (!v.nomad && carry.carts)) (v.led ??= []).push({ donkeys: carry.donkeys, carts: v.nomad ? 0 : carry.carts, until: homeAt })
  s.caravans.push({ id, from: v.id, to: to.id, goods, departAt: at, arriveAt, crew, homeAt, cap: round2(carry.cap * share) })
  return homeAt
}

/** The carts a nomad camp's caravan takes: as many as the load needs past what its people and pack donkeys carry. */
export function cartsFor(world: World, s: GameState, v: Village, to: Village, crew: number, goods: Goods, food: Goods, wagons = 0): number {
  const c = caravanCarry(world, s, v, to, crew, wagons)
  return Math.min(c.carts, Math.max(0, Math.ceil((weightOf(goods) + weightOf(food) - (c.cap - cartCarry(v, c.carts))) / CART_LOAD - 1e-9)))
}

/** Provisions for the road from the stores (beside `keep`, what's being sent): the lightest food for its worth
 *  first, to the ration, until there's `need` rations' worth. Null if the stores haven't enough. */
export function packFood(v: Village, need: number, keep: Goods = {}): Goods | null {
  const out: Goods = {}
  let left = need
  const foods = (Object.keys(v.goods) as Good[]).filter((g) => FOOD[g] && FOOD[g]!.value > 0)
    .sort((a, b) => WEIGHT[a] / FOOD[a]!.value - WEIGHT[b] / FOOD[b]!.value || (FOOD[b]!.keeps ? 1 : 0) - (FOOD[a]!.keeps ? 1 : 0))
  for (const g of foods) {
    if (left <= 1e-9) break
    // to the ration, near enough: in hundredths of what the stores count (rounded up, so it's always enough)
    const have = Math.floor(((v.goods[g] ?? 0) - (keep[g] ?? 0)) * 100 + 1e-6) / 100
    if (have <= 0) continue
    const n = Math.min(have, Math.ceil((left / FOOD[g]!.value) * 100 - 1e-6) / 100)
    out[g] = n
    left -= n * FOOD[g]!.value
  }
  return left <= 1e-9 ? out : null
}

/** Most trade routes a village keeps. */
export const MAX_ROUTES = 5
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** After a player's night: the trade routes due on the new day set out, as far as there's road, someone free, food
 *  for the road and goods to send (as much of each as there is, up to what the caravan carries). One that can't
 *  go waits for next week, with a line in the log. */
function runRoutes(s: GameState, world: World, p: Player, ev: Extract<GameEvent, { t: 'tick' }>) {
  const v = s.villages[p.villageId]
  if (!v?.routes?.length || v.trek || onVacation(p)) return
  const day = addDays(ev.date, 1)
  for (const r of v.routes) {
    if (r.day !== weekday(day) || isSabbath(day)) continue
    const to = s.villages[r.to]
    const why = routeProblem(world, s, p, v, r, ev.at)
    if (typeof why === 'string') {
      log(s, ev.at, p.id, `The weekly caravan to ${to ? V(to) : 'a village since abandoned'} didn't go: ${why}.`, 'bad')
      continue
    }
    dispatchCaravan(world, s, p, v, to!, `${r.id}:${day}`, why.goods, why.food, why.crew, ev.at)
    log(s, ev.at, p.id, `${P(p)}'s weekly caravan set out for ${V(to!)} with ${fmtGoods(why.goods)}.`, 'info')
  }
}

/** What a trade route would send now (its goods, trimmed to what there is and what it carries, and its
 *  provisions), or why it can't go. */
export function routeProblem(world: World, s: GameState, p: Player, v: Village, r: TradeRoute, at: string): string | { goods: Goods; food: Goods; crew: number } {
  const to = s.villages[r.to]
  if (!to) return 'that village is gone'
  if (caravanTier(world, s, v, to) === 'medium') return 'no road connects you any more'
  const free = spare(v, seasonAt(p, at))
  if (free < 1) return 'nobody was free to go'
  const mins = caravanMinutes(p, v, to, at, world, s)
  const goods: Goods = {}
  for (const [g, n] of Object.entries(r.goods) as [Good, number][]) {
    const have = Math.floor((v.goods[g] ?? 0) + 1e-9)
    if (Math.min(n, have) > 0) goods[g] = round2(Math.min(n, have))
  }
  if (!Object.keys(goods).length) return 'none of the goods were in store'
  // as few people as carry it (leading the village's donkeys and driving its carts), as many as are free
  let crew = 1, food: Goods | null = null, cap = 0
  for (; crew <= free; crew++) {
    food = packFood(v, provisionsFor(crew, mins), goods)
    if (!food) break
    cap = caravanCarry(world, s, v, to, crew).cap - weightOf(food)
    if (weightOf(goods) <= cap + 1e-9 || crew === free) break
  }
  crew = Math.min(crew, free)
  if (!food) return 'not enough food for the road'
  for (const g of Object.keys(goods).sort((a, b) => WEIGHT[b as Good] - WEIGHT[a as Good]) as Good[]) {
    while ((goods[g] ?? 0) > 0 && weightOf(goods) > cap + 1e-9) goods[g] = round2((goods[g] ?? 0) - 1)
    if ((goods[g] ?? 0) <= 0) delete goods[g]
  }
  if (!Object.keys(goods).length) return 'it couldn\'t carry even one of them (donkeys or more people free would)'
  return { goods, food, crew }
}

/** A new village can be sent a welcoming caravan, with no action spent, for this many days after it is founded... */
export const WELCOME_DAYS = 3
/** ...and sending one lifts the sender's morale this much. */
export const WELCOME_MORALE = 5

/** When a village was founded: kept since welcomes began, and before that, read off its founding in the log. */
export function foundedAt(s: GameState, v: Village): string | null {
  if (v.foundedAt) return v.foundedAt
  for (let k = s.log.length - 1; k >= 0; k--) {
    const e = s.log[k]
    if (e.playerId === v.playerId && e.text.includes('} founded a ')) return e.at
  }
  return null
}

/** Can `from` still send `to` a welcoming caravan at `at` (founded in the last WELCOME_DAYS days, not welcomed by it yet)? */
export function welcomeOpen(s: GameState, from: Village, to: Village, at: string): boolean {
  if (from.id === to.id || from.greeted?.includes(to.id)) return false
  const f = foundedAt(s, to)
  if (!f || at < f) return false
  return Date.parse(at) - Date.parse(f) <= WELCOME_DAYS * 86_400_000
}

/** The road network that leads home to v's square: every hex of anyone's road, paved road, city cobbles, village square
 *  or outpost that can be walked to from v's square along them, through other villages' roads and cities too. */
export function homeNetwork(world: World, s: GameState, v: Village): Set<number> {
  const net = new Set<number>()
  for (const x of Object.values(s.villages)) {
    for (const r of [...x.roads, ...(x.paved ?? []), ...(x.city ?? [])]) net.add(r)
    net.add(cellIndex(world, x.col, x.row))
    for (const o of x.outposts) net.add(cellIndex(world, o.col, o.row))
  }
  const home = cellIndex(world, v.col, v.row)
  const out = new Set([home])
  const todo = [home]
  while (todo.length) {
    const i = todo.pop()!, c = world.cells[i]
    for (const [nc, nr] of neighbours(c.col, c.row)) {
      if (nc < 0 || nr < 0 || nc >= world.width || nr >= world.height) continue
      const j = cellIndex(world, nc, nr)
      if (net.has(j) && !out.has(j)) { out.add(j); todo.push(j) }
    }
  }
  return out
}

/** Can a road go here: next to the road network that leads home to your square (anyone's roads and cities count),
 *  or to `more` (hexes planned before it, each joined in turn)? Roads run out from home a hex at a time; a road that
 *  joins nothing of yours can't be planned. */
export function roadReach(world: World, s: GameState, v: Village, at: { col: number; row: number }, more?: Set<number>, net = homeNetwork(world, s, v)): boolean {
  const i = cellIndex(world, at.col, at.row)
  return neighbours(at.col, at.row).some(([c, r]) => {
    if (c < 0 || r < 0 || c >= world.width || r >= world.height) return false
    const j = cellIndex(world, c, r)
    return j !== i && (net.has(j) || !!more?.has(j))
  })
}

function roadSets(world: World, s: GameState) {
  const roads = new Set<number>(), paved = new Set<number>(), towns = new Set<number>()
  for (const v of Object.values(s.villages)) {
    for (const r of v.roads) roads.add(r)
    for (const r of v.paved ?? []) paved.add(r)
    // a city's cobblestone is paved road
    for (const r of v.city ?? []) { roads.add(r); paved.add(r) }
    // a village is its own crossroads
    towns.add(cellIndex(world, v.col, v.row))
  }
  for (const t of towns) roads.add(t)
  // hexes a road leads to and on from: buildings and outposts (not roads themselves)
  const stops = new Set<number>()
  for (const v of Object.values(s.villages)) {
    for (const b of v.buildings) stops.add(cellIndex(world, b.col, b.row))
    for (const o of v.outposts) stops.add(cellIndex(world, o.col, o.row))
  }
  for (const r of roads) stops.delete(r)
  return { roads, paved, towns, stops }
}

/** Food (value) a caravan's people need for the road, there and back: what each eats a day, a day at least. */
export function provisionsFor(crew: number, minutesOneWay: number): number {
  return crew * EAT * nightsFor(minutesOneWay)
}

/** How far a caravan goes in a night, there and back (in its minutes one way: as long as the walk from Cassie's camp
 *  to Jonathan's took in the nomad world on 2026-12-17, 16 wild hexes; a road hex counts a third, paved a ninth). */
export const NIGHT_REACH = 3840
/** The nights a caravan is out: one for a there-and-back, more further off. */
export const nightsFor = (minutesOneWay: number) => Math.max(1, Math.ceil(minutesOneWay / NIGHT_REACH - 1e-9))
export const caravanNights = (p: Player, from: Village, to: Village, at: string, world?: World, s?: GameState) => nightsFor(caravanMinutes(p, from, to, at, world, s))
/** The moment the player's `k`th night from `at` falls (1: the end of today, when their day rolls over). */
export function nightAfter(p: Player, at: string, k: number): string {
  const [y, m, d] = playerDate(at, p.resetHour, p.tz).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + k, p.resetHour) - p.tz * 60_000).toISOString()
}

/** Stone to pave a hex of road. */
export const PAVE_COST: Goods = { stone: 2 }

/** How much of the way between two villages runs on roads, and on paved ones (0..1). */
export function route(world: World, s: GameState, from: Village, to: Village) {
  const { roads, paved, towns } = roadSets(world, s)
  const pavedWay = roadPath(world, s, from, to, true)
  if (pavedWay) return { road: 1, paved: 1 }
  const roadWay = roadPath(world, s, from, to)
  if (roadWay) {
    const between = roadWay.filter((i) => !towns.has(i))
    return { road: 1, paved: between.length ? between.filter((i) => paved.has(i)).length / between.length : 0 }
  }
  const way = line(from, to).map((o) => cellIndex(world, o.col, o.row))
  return { road: way.filter((i) => roads.has(i)).length / way.length, paved: way.filter((i) => paved.has(i)).length / way.length }
}

/** What a caravan carries, by weight: what its people carry on their backs (CARRY_EACH each), plus the village's
 *  donkeys (DONKEY_LOAD each) and ox carts (CART_LOAD a pair of oxen, only where there's road to roll on); paved
 *  roads let it carry up to half again. The beasts need a stable hand to keep them (see livestock.ts). */
/** What a caravan can carry home for its hosts (lb): as much as it carried there (older caravans: from its crew). */
export function returnCap(world: World, s: GameState, c: Caravan): number {
  const from = s.villages[c.from], to = s.villages[c.to]
  if (c.cap !== undefined) return c.cap
  return from && to ? caravanCarry(world, s, from, to, c.crew ?? 1).cap : 0
}

export function caravanCarry(world: World, s: GameState, from: Village, to: Village, crew = 1, wagonsAsked = 0) {
  const r = route(world, s, from, to)
  if (from.nomad) {
    // a camp sends the store wagons it picks (a driver each, with their own yoke of oxen), its carts at home (an ox
    // or a donkey to each, or pushed by hand), and pack donkeys besides; each other person leads LEADS donkeys or
    // drives a cart
    const wagons = Math.max(0, Math.min(wagonsAsked, storeWagonsHome(from), crew))
    const home = cartsHome(from)
    const out = (from.led ?? []).reduce((a, c) => a + c.donkeys, 0)
    const spareDonkeys = Math.max(0, Math.min(Math.floor(from.goods.donkey ?? 0), Math.max(0, pullers(from) - home)) - out)
    const { carts, donkeys } = leadOut(crew - wagons, home, spareDonkeys, home ? cartCarry(from, home) / home : 0, DONKEY_LOAD)
    const beasts = wagons * (BUILDINGS.store_wagon.carries ?? 0) + cartCarry(from, carts) + donkeys * DONKEY_LOAD
    const animals: 'carts' | 'mules' | 'foot' = carts > 0 || wagons > 0 ? 'carts' : donkeys > 0 ? 'mules' : 'foot'
    return { cap: Math.floor((crew * CARRY_EACH + beasts) * (1 + 0.5 * r.paved)), animals, thirsty: false, donkeys, carts, wagons, people: crew * CARRY_EACH, beasts, ...r }
  }
  const kept = beastsAtWork(from, (b) => staffing(from, b, 'summer') > 0)
  // less any already out with another caravan
  for (const c of from.led ?? []) { kept.donkeys = Math.max(0, kept.donkeys - c.donkeys); kept.carts = Math.max(0, kept.carts - c.carts) }
  // each person leads LEADS donkeys or drives an ox cart (off the road a cart carries nothing)
  const { donkeys, carts } = leadOut(crew, kept.carts, kept.donkeys, CART_LOAD * r.road, DONKEY_LOAD)
  const backs = donkeys * DONKEY_LOAD
  // off the road, carts bog down: only the donkeys carry
  const wheels = carts * CART_LOAD * r.road
  const animals: 'carts' | 'mules' | 'foot' = carts > 0 ? 'carts' : donkeys > 0 ? 'mules' : 'foot'
  // thirsty animals carry less
  const stable = done(from).find((b) => b.type === 'stable')
  const thirsty = animals !== 'foot' && !!stable && !hasWater(world, s, cellIndex(world, stable.col, stable.row))
  const beasts = (backs + wheels) * (thirsty ? 0.75 : 1)
  const base = crew * CARRY_EACH + beasts
  return { cap: Math.floor(base * (1 + 0.5 * r.paved)), animals, thirsty, donkeys, carts, wagons: 0, people: crew * CARRY_EACH, beasts: Math.floor(beasts), ...r }
}

/** From this moment every village has a purse to barter with: the ones
 *  already standing get it with the first event after it, and new ones start
 *  with it. Copper and silver are the coin every merchant takes. */
export const PURSE_FROM = DEPLETION_FROM
const PURSE: Goods = { copper: 10, silver: 1 }

function givePurses(s: GameState, at: string) {
  if (s.purses || at < PURSE_FROM) return
  s.purses = true
  for (const v of Object.values(s.villages)) addGoods(v, PURSE)
  if (Object.keys(s.villages).length) log(s, PURSE_FROM, null, `The merchants have come: every village gets a purse of ${fmtGoods(PURSE)} to trade with.`, 'good')
}

/** When herds started needing water, every pen, dairy and stable without any got a well of its own. */
function giveWells(s: GameState, world: World, at: string) {
  if (s.wellsGiven) return
  s.wellsGiven = true
  let n = 0
  for (const v of Object.values(s.villages)) for (const b of v.buildings) {
    if (!THIRSTY.has(b.type)) continue
    const i = cellIndex(world, b.col, b.row)
    if (hasWater(world, s, i)) continue
    ;(s.wells ??= {})[i] = true
    n++
  }
  if (n) log(s, at, null, `Herds need fresh water now. ${n === 1 ? 'A pen with none nearby was' : `${n} pens, dairies and stables with none nearby were`} given a well of ${n === 1 ? 'its' : 'their'} own.`, 'good')
}

/** What a battering ram and a siege tower take to build on site, before a stronghold. Timber is cut on the spot
 *  where there are trees within two hexes of it; iron fittings and hides come from the stores. */
export const ENGINE: Record<'ram' | 'siege_tower', Goods> = { ram: { timber: 6, iron: 1, leather: 2 }, siege_tower: { timber: 12, iron: 2, leather: 4 } }
/** Rams and towers that do anything against one stronghold's walls (see wallsAfter). */
export const ENGINE_MAX = { ram: 3, siege_tower: 2 }
/** The engines a siege party builds before stronghold i, out of what the village has (towers first, then rams), on
 *  top of any it already has in its stores: how many, what they cost, and whether the timber was cut on the spot. */
export function siegeEngines(world: World, s: GameState, v: Village, i: number): { ram: number; siege_tower: number; cost: Goods; wood: boolean } {
  const c = world.cells[i]
  const wood = spiral(c, 2).some((o) => o.col >= 0 && o.row >= 0 && o.col < world.width && o.row < world.height && hasTrees(landAt(world, s, cellIndex(world, o.col, o.row))))
  const have: Goods = { ...v.goods }
  const cost: Goods = {}
  const take = (need: Goods) => {
    const real = Object.fromEntries(Object.entries(need).filter(([g]) => !(wood && g === 'timber'))) as Goods
    if (!Object.entries(real).every(([g, n]) => (have[g as Good] ?? 0) + 1e-9 >= (n ?? 0))) return false
    for (const [g, n] of Object.entries(real)) { have[g as Good] = (have[g as Good] ?? 0) - (n ?? 0); cost[g as Good] = round2((cost[g as Good] ?? 0) + (n ?? 0)) }
    return true
  }
  const out = { ram: 0, siege_tower: 0, cost, wood }
  for (const kind of ['siege_tower', 'ram'] as const)
    while (Math.floor(v.goods[kind] ?? 0) + out[kind] < ENGINE_MAX[kind] && take(ENGINE[kind])) out[kind]++
  return out
}

/** One-time conversions that rename or remove buildings and goods the code no longer knows (scout camps, the three
 *  ore mines, tool flags). They run before anything reads the state: on every event (before it is checked), and when a
 *  client or the server loads a saved state, so nothing meets an id that isn't in BUILDINGS. Each runs once (flags). */
export function upgradeState(s: GameState, world: World, at: string) {
  giveLivestock(s, at)
  removeScoutCamps(s, at)
  stockTools(s, at)
  mergeMines(s, at)
  mergeCokeOvens(s, at)
  seamCoal(s, world)
  moralePercent(s, at)
  shareRumours(s, world)
}

/** From this moment animals are counted and bought (see livestock.ts): a new sheep pen starts empty (older pens
 *  keep the flock they were given), and the Mule stable's mules and the Cart shed's carts are donkeys and oxen. */
export const LIVESTOCK_FROM = '2026-12-16T12:00:00.000Z'
/** Donkeys and oxen that carry what a stable's mules (2,000 lb) and a cart shed's carts (2,000 lb more on roads) did. */
const MULES_AS_DONKEYS = 10, CARTS_AS_OXEN = 4
/** The one time: every village with a stable gets the donkeys (and with a cart shed, the oxen) its mules and
 *  carts were. */
function giveLivestock(s: GameState, at: string) {
  if (s.livestock || at < LIVESTOCK_FROM) return
  s.livestock = true
  let n = 0
  for (const v of Object.values(s.villages)) {
    const has = (t: string) => v.buildings.some((b) => b.type === t && b.progress >= 1)
    if (!has('stable')) continue
    addGoods(v, { donkey: MULES_AS_DONKEYS, ...(has('cart_shed') ? { ox: CARTS_AS_OXEN } : {}) })
    n++
  }
  if (n) log(s, LIVESTOCK_FROM, null, `Animals are counted now: each stable's pack mules became ${MULES_AS_DONKEYS} donkeys, and each cart shed's carts ${CARTS_AS_OXEN} oxen. Buy more from the herders (Village → Livestock), and they breed in spring.`, 'good')
}

/** Rumours became each player's own (2026-12-09): before, every hex anyone had heard of was on everyone's map
 *  (GameState.rumoured). Each camp gets back the hexes round the rumours it heard itself (Village.rumours, within
 *  the widest rumour's radius), and the shared list goes. */
function shareRumours(s: GameState, world: World) {
  if (!s.rumoured) return
  const old = new Set(s.rumoured)
  delete s.rumoured
  const seen = new Set(s.revealed)
  for (const v of Object.values(s.villages)) {
    if (!v.rumours?.length) continue
    const mine = new Set(v.rumoured ?? [])
    for (const r of v.rumours) for (const o of spiral(r, 3)) {
      if (o.col < 0 || o.row < 0 || o.col >= world.width || o.row >= world.height) continue
      const i = o.row * world.width + o.col
      if (old.has(i) && !seen.has(i)) mine.add(i)
    }
    if (mine.size) v.rumoured = [...mine]
  }
}

/** Morale became a percentage of a full day's work (2026-12-08): the old 0-100 scale made ×0.75 to ×1.25, so each
 *  village's morale m becomes 75 + m/2 percent, the same output it had. */
function moralePercent(s: GameState, at: string) {
  if (s.moralePercent) return
  s.moralePercent = true
  const vs = Object.values(s.villages)
  for (const v of vs) v.morale = cheer(75 + v.morale / 2)
  if (vs.length) log(s, at, null, `Morale is a percentage now: at 100% your buildings make a full day's work, above it more, below it less. Every village's morale was converted so it makes just what it did. Newcomers settle only while morale is at least ${GROW_MORALE}%.`, 'info')
}

/** The share of stone deposits that turn out to be coal seams. */
export const COAL_SHARE = 0.1
/** Coal came into the game (2026-12-02): a tenth of the stone deposits, those nobody has built on or is digging,
 *  are coal seams instead. Chosen once from the world's seed and kept in the state (s.coal); levelWorld lays them
 *  on the world each time it loads. */
function seamCoal(s: GameState, world: World) {
  if (s.coal) return
  const used = new Set<number>()
  for (const v of Object.values(s.villages)) for (const b of v.buildings) { used.add(cellIndex(world, b.col, b.row)); if (b.dig !== undefined) used.add(b.dig) }
  s.coal = world.cells.flatMap((c, i) => (c.resource === 'stone' && c.tier > 0 && !used.has(i) && rngFor(world.seed, 'coal', i)() < COAL_SHARE ? [i] : []))
  levelWorld(world, s.levelled, s.coal, s.placed)
}

/** The copper, iron and silver mines became one Mine: every one standing is renamed (its depth is kept). */
function mergeMines(s: GameState, at: string) {
  if (s.minesMerged) return
  s.minesMerged = true
  let n = 0
  for (const v of Object.values(s.villages)) for (const b of v.buildings) if (OLD_MINES.has(b.type as string)) { b.type = 'mine'; n++ }
  if (n) log(s, at, null, `The copper, iron and silver mines are all just Mines now: each digs whatever ore lies under it, and grows carts and a headframe tower as the shaft goes deeper. ${n === 1 ? 'The one' : `All ${n}`} standing ${n === 1 ? 'was' : 'were'} renamed; nothing else changed.`, 'info')
}

/** The coke oven and the charcoal kiln do the same work (fuel baked without air), so they became one building
 *  (2026-12-17): a charcoal kiln improved to level 2 bakes coke. Every coke oven standing becomes one of those, set
 *  to coke. */
function mergeCokeOvens(s: GameState, at: string) {
  if (s.cokeMerged) return
  s.cokeMerged = true
  let n = 0
  for (const v of Object.values(s.villages)) for (const b of v.buildings) if (b.type === 'coke_oven') { b.type = 'charcoal_kiln'; b.level = 2; b.order = 'coke'; n++ }
  if (n) log(s, at, null, `Coke ovens and charcoal kilns are one building now: a charcoal kiln at level 2 bakes coal into coke, or wood into charcoal. ${n === 1 ? 'The coke oven standing is' : `The ${n} coke ovens standing are`} level-2 kilns now, still making coke.`, 'info')
}

/** Tools used to be flags a village made once (`Village.tools`). They are goods now, one a worker, wearing out in use:
 *  each village that had tools is given the goods for the crews that use them, and the flags are cleared. */
function stockTools(s: GameState, at: string) {
  if (s.toolsStocked) return
  s.toolsStocked = true
  const OLD: Record<string, { good: Good; family: ToolFamily }> = {
    scythes: { good: 'scythe', family: 'harvest' }, fishing_spears: { good: 'fishing_spear', family: 'fishing' }, boats: { good: 'boat', family: 'fishing' },
    bows: { good: 'hunting_bow', family: 'hunting' }, muskets: { good: 'hunting_bow', family: 'hunting' },
    // (no mine carts were ever a tool flag)
  }
  for (const v of Object.values(s.villages)) {
    if (!v.tools?.length) continue
    const given: Goods = {}
    for (const id of v.tools) {
      const o = OLD[id]
      if (!o || (id === 'muskets' && v.tools.includes('bows'))) continue
      const crew = v.buildings.filter((b) => b.progress >= 1 && TOOL_FAMILIES[o.family].users.includes(b.type)).reduce((a, b) => a + needOf(b), 0)
      if (crew > 0 && !given[o.good]) given[o.good] = crew
    }
    v.tools = []
    if (!Object.keys(given).length) continue
    addGoods(v, given)
    log(s, at, v.playerId, `Tools are goods in the stores now, a tool for each worker, wearing out in use. ${V(v)} was given ${fmtGoods(given)} for the tools it had made.`, 'good')
  }
}

/** The Scout camp (it let scouts see one hex further) was taken out of the game: every one standing is pulled
 *  down, its timber goes back to the stores, and the action it took to build comes back as a token. */
const SCOUT_CAMP = { cost: { timber: 2 } as Goods, size: 'medium' as const }
function removeScoutCamps(s: GameState, at: string) {
  if (s.scoutsGone) return
  s.scoutsGone = true
  for (const v of Object.values(s.villages)) {
    const camps = v.buildings.filter((b) => (b.type as string) === 'scout_camp')
    if (!camps.length) continue
    v.buildings = v.buildings.filter((b) => (b.type as string) !== 'scout_camp')
    const p = s.players[v.playerId]
    let tokens = 0
    for (const b of camps) {
      const share = Math.min(1, b.progress)
      addGoods(v, Object.fromEntries(Object.entries(SCOUT_CAMP.cost).map(([g, n]) => [g, round2((n ?? 0) * share)])) as Goods)
      if (p) { p.tokens.push({ id: `scout-camp-refund:${b.id}`, size: SCOUT_CAMP.size, strength: share, date: playerDate(at, p.resetHour, p.tz), slot: 99 }); tokens++ }
    }
    log(s, at, v.playerId, `The Scout camp has been taken out of the game. ${camps.length === 1 ? 'Yours was' : `Your ${camps.length} were`} pulled down: ${fmtGoods(SCOUT_CAMP.cost)}${camps.length > 1 ? ' each' : ''} back in the stores${tokens ? `, and ${tokens === 1 ? 'a medium action' : `${tokens} medium actions`} given back to spend` : ''}.`, 'good')
  }
}

/** When buildings started needing workers, every village short of hands for the buildings it
 *  already had was given the people it lacked, and a House (room for 4) to put them up. */
function giveStaff(s: GameState, world: World, at: string) {
  if (s.staffGiven) return
  s.staffGiven = true
  for (const v of Object.values(s.villages)) {
    const need = done(v).reduce((a, b) => a + needOf(b), 0)
    const short = need - people(v)
    if (short <= 0) continue
    v.population = round2(v.population + short)
    // a house on open, flat ground in its land, if there's any
    const taken = new Set<number>([cellIndex(world, v.col, v.row)])
    for (const o of Object.values(s.villages)) for (const b of o.buildings) taken.add(cellIndex(world, b.col, b.row))
    const spot = territoryCells(world, v).find((i) => {
      const land = landAt(world, s, i)
      return world.cells[i].tier > 0 && !taken.has(i) && !hasTrees(land) && !MOUNTAIN_TERRAIN.includes(land.terrain) && land.terrain !== 'swamp'
    })
    if (spot !== undefined) v.buildings.push({ id: `gift-house-${v.id}`, type: 'house', col: world.cells[spot].col, row: world.cells[spot].row, progress: 1 })
    log(s, at, v.playerId, `Buildings need workers now. ${short} newcomer${short === 1 ? '' : 's'} settled in ${V(v)} to staff its buildings${spot !== undefined ? ', and a House was raised for them' : ''}.`, 'good')
  }
}

/** Caravan crews back home: back to work. */
function crewsHome(s: GameState, at: string) {
  // carts home from a caravan
  for (const v of Object.values(s.villages)) {
    if (v.cartsOut) { v.cartsOut = v.cartsOut.filter((c) => c.until > at); if (!v.cartsOut.length) delete v.cartsOut }
    if (v.led) { v.led = v.led.filter((c) => c.until > at); if (!v.led.length) delete v.led }
  }
  if (!s.homeward?.length) return
  const now = Date.parse(at)
  for (const h of s.homeward.filter((x) => Date.parse(x.at) <= now)) {
    const v = s.villages[h.village]
    if (v) {
      v.away = Math.max(0, (v.away ?? 0) - h.crew)
      if (h.goods) addGoods(v, h.goods)
      if (h.from) log(s, h.at, v.playerId, `Your caravan crew of ${h.crew} is home from ${h.from}, back at work${h.goods ? `, carrying ${fmtGoods(h.goods)} that ${h.from} sent back with them` : ''}.`, h.goods ? 'good' : 'info')
    }
  }
  s.homeward = s.homeward.filter((x) => Date.parse(x.at) > now)
}

/** How many arrived caravans the world remembers for its caravan page. */
const ARRIVED_KEPT = 40

/** Each village's road team digs the planned hexes in order: ROAD_TEAM people lay a hex a day, pro rata
 *  by the hour (so 5 people take two days, 20 lay two a day). Dirt roads cost nothing but the people's time.
 *  The digging on a hex is shared (s.roadWork): where two villages' plans line up, both teams' work goes into
 *  the same hex, and when it's done it is a road for every village that planned it. */
export function digRoads(s: GameState, world: World, at: string) {
  const now = Date.parse(at)
  // (worlds from before the work was shared: each team's part-dug hex keeps what it had)
  if (!s.roadWork) {
    s.roadWork = {}
    for (const v of Object.values(s.villages)) {
      const i = v.roadPlan?.[0]
      if (i !== undefined && (v.roadDone ?? 0) > 0) s.roadWork[i] = Math.max(s.roadWork[i] ?? 0, v.roadDone!)
    }
  }
  const work = s.roadWork
  const isRoad = (i: number) => Object.values(s.villages).some((x) => x.roads.includes(i))
  for (const v of Object.values(s.villages)) {
    const plan = v.roadPlan
    if (!plan?.length || !(v.roadCrew && v.roadCrew > 0)) continue
    // a road team waits while its player is on vacation (and doesn't make up the time after)
    const owner = s.players[v.playerId]
    if (owner && onVacation(owner)) { v.roadAt = at; continue }
    const was = v.roadAt ? Date.parse(v.roadAt) : now
    if (now <= was) continue
    v.roadAt = at
    let left = (v.roadCrew / ROAD_TEAM) * ((now - was) / 86_400_000)
    while (left > 1e-9 && plan.length) {
      const i = plan[0]
      if (world.cells[i].tier === 0 || isRoad(i)) { plan.shift(); delete work[i]; continue }
      const need = 1 - (work[i] ?? 0)
      if (left < need) { work[i] = Math.round(((work[i] ?? 0) + left) * 1000) / 1000; left = 0; break }
      left -= need
      delete work[i]
      // a road for every village that had it on its plan (dug together, it's theirs together)
      const with_ = Object.values(s.villages).filter((x) => x.roadPlan?.includes(i))
      for (const x of with_) {
        x.roads.push(i)
        x.roadPlan = x.roadPlan!.filter((j) => j !== i)
      }
      const others = with_.filter((x) => x.id !== v.id)
      const what = world.cells[i].riverTo !== -1 ? 'built a bridge over the river' : 'finished a stretch of dirt road'
      log(s, at, v.playerId, others.length ? `${who(s, v)}'s road team and ${others.map((x) => `${who(s, x)}'s`).join(' and ')} ${what} together.` : `${who(s, v)}'s road team ${what}.`, 'good')
    }
  }
  // what each team's next hex has had (the planner and the digger show it)
  for (const v of Object.values(s.villages)) {
    if (v.roadPlan?.length) v.roadDone = work[v.roadPlan[0]] ?? 0
    else if (v.roadDone) v.roadDone = 0
  }
}

function deliverCaravans(s: GameState, at: string) {
  const now = Date.parse(at)
  const arrived = s.caravans.filter((c) => Date.parse(c.arriveAt) <= now)
  if (!arrived.length) return
  s.caravans = s.caravans.filter((c) => Date.parse(c.arriveAt) > now)
  for (const c of arrived) {
    // its people walk home
    if (c.crew && c.homeAt) (s.homeward ??= []).push({ village: c.from, crew: c.crew, at: c.homeAt, from: s.villages[c.to]?.name, ...(c.back && Object.keys(c.back).length ? { goods: c.back } : {}) })
    const to = s.villages[c.to]
    if (!to) continue
    s.arrived = [...(s.arrived ?? []), { ...c, fromName: s.villages[c.from]?.name, toName: to.name }].slice(-ARRIVED_KEPT)
    addGoods(to, c.goods)
    const gift = Object.keys(c.goods).some((g) => ['berries', 'cheese', 'relic', 'cloth', 'bread', 'tin'].includes(g))
    if (gift) to.morale = cheer(to.morale + 2)
    if (c.peddler) {
      // a greeting by a peddler passing that way
      const by = s.villages[c.from] ? who(s, s.villages[c.from]) : 'an old friend'
      const goods = Object.keys(c.goods).length ? `, and ${fmtGoods(c.goods)}` : ''
      log(s, c.arriveAt, to.playerId, `A peddler came by ${V(to)} with word from ${by}: “${GREETINGS[c.peddler.greeting] ?? GREETINGS[0]}”${goods}.`, 'good')
      to.morale = cheer(to.morale + 1)
      continue
    }
    log(s, c.arriveAt, to.playerId, `${s.villages[c.from] ? `${who(s, s.villages[c.from])}'s caravan` : 'A caravan from afar'} reached ${V(to)} with ${fmtGoods(c.goods)}.`, 'good')
    // and the sender hears it too: what was handed over, and when the crew will be home
    const from = s.villages[c.from]
    if (from) log(s, c.arriveAt, from.playerId, `Your caravan reached ${V(to)} and handed over ${fmtGoods(c.goods)}: theirs now (a caravan delivers goods; it doesn't trade them).${c.crew && c.homeAt ? ` Its crew of ${c.crew} is walking home${c.back && Object.keys(c.back).length ? ` with ${fmtGoods(c.back)} from them` : ''}.` : ''}`, 'info')
  }
}

// ------------------------------------------------------------------ nightly tick

/** A night's work by the village's buildings at production level `prod` (0..1 of a perfect day). */
/** Buildings whose game comes from the wild animals on their hex. */
const HUNTS = new Set(['hunting_lodge', 'forager_camp'])

/** Until EAT_FRESH_FROM the villagers took a third of the meal from each food in turn (fresh first) and then
 *  filled up, so they ate preserved food while fresh food spoiled. Now they taste every food and fill up on
 *  fresh food first. */
export const EAT_FRESH_FROM = '2026-11-27T17:00:00.000Z'
/** A taste of each food in store, as a share of the night's need, and the most all the tastes may come to. */
const TASTE = 0.05
const TASTE_ALL = 0.25

/** The villagers eat a ration each: a taste of every food in store (variety lifts morale), then fresh food
 *  before what keeps, since fresh food would partly spoil tonight anyway. Within each, they eat in proportion
 *  to what's in store, so the larder stays varied. Returns the food still needed (if they ran short). */
function eatFood(v: Village, at: string): { need: number; eaten: Set<Good>; pottage: number } {
  if (at < EAT_FRESH_FROM) return { ...eatFoodOld(v), pottage: 0 }
  // those away on a neighbour's walls eat their own provisions
  let need = people(v) * EAT
  const eaten = new Set<Good>()
  // grain is ground before it's eaten (see QUERNS): only what's left over after everything else is boiled whole
  const foods = (Object.entries(FOOD) as [Good, { value: number; keeps: boolean }][]).filter(([g]) => !isGrain(g) && (v.goods[g] ?? 0) > 0)
  const take = (g: Good, value: number, rations: number) => {
    const n = Math.min(v.goods[g] ?? 0, rations / value)
    if (n <= 0) return
    addGoods(v, { [g]: -n })
    need -= n * value
    eaten.add(g)
  }
  // a taste of each
  const taste = need * Math.min(TASTE, TASTE_ALL / Math.max(1, foods.length))
  for (const [g, f] of foods) take(g, f.value, Math.min(taste, need))
  // then fill up: fresh food first, then what keeps, each in proportion to what's in store
  for (const keeps of [false, true]) {
    if (need <= 1e-9) break
    const group = foods.filter(([, f]) => f.keeps === keeps).map(([g, f]) => [g, f.value, (v.goods[g] ?? 0) * f.value] as const)
    const total = group.reduce((a, x) => a + x[2], 0)
    if (total <= 0) continue
    const k = Math.min(1, need / total)
    for (const [g, value, rations] of group) take(g, value, rations * k)
  }
  // nothing else left: the grain nobody ground, boiled whole as pottage (it feeds, but it's poor fare: see moraleParts)
  const before = need
  const whole = GRAINS.reduce((a, g) => a + (v.goods[g] ?? 0), 0)
  if (need > 1e-9 && whole > 0) {
    const k = need / FOOD.grain!.value / whole
    for (const g of GRAINS) if (v.goods[g]) take(g, FOOD[g]!.value, Math.min(1, k) * v.goods[g]! * FOOD[g]!.value)
  }
  return { need: Math.max(0, need), eaten, pottage: round2(before - Math.max(0, need)) }
}

/** The eating rule before EAT_FRESH_FROM. */
function eatFoodOld(v: Village): { need: number; eaten: Set<Good> } {
  let need = people(v) * EAT
  const eaten = new Set<Good>()
  const order = (Object.entries(FOOD) as [Good, { value: number; keeps: boolean }][]).sort((a, b) => Number(a[1].keeps) - Number(b[1].keeps))
  // spread across foods for variety: one pass taking a little of each, then fill
  for (const pass of [0.34, 1]) {
    for (const [g, f] of order) {
      if (need <= 1e-9) break
      const have = v.goods[g] ?? 0
      if (have <= 0) continue
      const want = Math.min(have, (need * pass) / f.value)
      if (want <= 0) continue
      addGoods(v, { [g]: -want })
      need -= want * f.value
      eaten.add(g)
    }
  }
  return { need, eaten }
}

/** Fresh food loses 30% overnight, and food past what the stores hold rots. True if any rotted. */
function spoil(v: Village): boolean {
  for (const [g, f] of Object.entries(FOOD) as [Good, { keeps: boolean }][]) {
    if (!f.keeps && v.goods[g]) addGoods(v, { [g]: -(v.goods[g]! * 0.3) })
  }
  // a camp's food isn't short of room: what its wagons can't carry is stacked on the ground (it can't roll on with it)
  if (v.nomad) return false
  const cap = storageCap(v)
  const stock = foodStock(v)
  if (stock <= cap) return false
  const k = cap / stock
  for (const g of Object.keys(FOOD) as Good[]) if (v.goods[g]) v.goods[g] = round2(v.goods[g]! * k)
  return true
}

/** Tonight, if the day ended now: what each good gains or loses (made, used, eaten, spoiled).
 *  Rare finds are shown as a range (0-1), never the roll itself. */
export function tonight(s: GameState, world: World, p: Player, now: Date) {
  const date = playerDate(now, p.resetHour, p.tz)
  const at = now.toISOString()
  const test = structuredClone(s)
  // a nomad camp's people in other camps' buildings: the copy has to know the other camps (see sharedFor)
  linkCamps(test)
  const tp = test.players[p.id]
  const tv = test.villages[p.villageId]
  const d = ensureDay(tp, date)
  const rest = isSabbath(date) && at >= SABBATH_FROM
  const score = rest ? REST_SCORE : d.frozen ? Math.max(dayScore(d), 60) : dayScore(d)
  const prod = weekSeason(date) === 'winter' ? 0 : 0.15 + 0.85 * (score / 100)
  const before: Goods = { ...tv.goods }
  const foodBefore = foodStock(tv)
  const odds: Odds = { expected: {}, rolled: {} }
  const sources: Source[] = []
  const made = produce(test, world, tv, tp, d, date, prod, at, odds, sources, score)
  const beforeEat = { ...tv.goods }
  const { need } = eatFood(tv, at)
  sources.push({ label: 'Eaten', delta: goodsDiff(beforeEat, tv.goods), factors: [{ label: `${people(tv)} people at home`, value: `${EAT} ration each` }, { label: 'A taste of every food, then fresh food before what keeps', value: '' }] })
  const beforeSpoil = { ...tv.goods }
  const rotted = spoil(tv)
  sources.push({ label: 'Spoiled', delta: goodsDiff(beforeSpoil, tv.goods), factors: [{ label: 'Fresh food', value: 'loses 30% overnight' }, ...(rotted ? [{ label: 'Past what the stores hold', value: 'rots' }] : [])] })
  const rows: { good: Good; have: number; made: number; net: [number, number] }[] = []
  for (const g of new Set([...Object.keys(before), ...Object.keys(tv.goods)]) as Set<Good>) {
    const net = round2((tv.goods[g] ?? 0) - (before[g] ?? 0))
    const e = odds.expected[g]
    // a rare find: the roll is hidden, so show what it could come to
    const lo = e ? round2(net - (odds.rolled[g] ?? 0) + Math.floor(e)) : net
    const hi = e ? round2(net - (odds.rolled[g] ?? 0) + Math.ceil(e)) : net
    if (!(before[g] ?? 0) && !hi) continue
    rows.push({ good: g, have: round2(before[g] ?? 0), made: round2(made[g] ?? 0), net: [lo, hi] })
  }
  return { score, rows, hungry: need > 1e-6, food: round2(foodStock(tv) - foodBefore), sources: sources.filter((x) => Object.keys(x.delta).length || x.makes?.length) }
}

/** One day of the winter outlook: the food the village makes (net of the flock's winter feed), the share of it
 *  from the harvest, what it eats and loses to spoiling, and what's in store after (all of it, and what keeps). */
export interface OutlookDay { date: ISODate; season: WeekSeason; score: number; made: number; harvest: number; eaten: number; lost: number; store: number; keeps: number; short: number }

/** The score a player usually makes: the average of their last week's working days (not today, not the
 *  Sabbath), or 50 with nothing to go on. */
export function usualScore(p: Player, today: ISODate): number {
  const past = [1, 2, 3, 4, 5, 6, 7].map((k) => addDays(today, -k)).filter((d) => !isSabbath(d) && p.days[d]?.ticked)
  if (!past.length) return 50
  return Math.round(past.reduce((a, d) => a + dayScore(p.days[d]), 0) / past.length)
}

/** Manual workers for a projected day: whoever is set to work, and then, while the fields want hands (sowing in
 *  spring, reaping in autumn), the spare people and those on work that isn't food go to the fields. */
function harvestCrew(v: Village, season: WeekSeason): Record<string, number> {
  const out = { ...jobs(v, season) }
  const fields = done(v).filter((b) => BUILDINGS[b.type].harvest && needOf(b, season) > 0)
  if (!fields.length) return out
  const food = (b: Building) => { const def = BUILDINGS[b.type]; return !!def.herd || Object.keys(producesIn(def, season) ?? {}).some((g) => FOOD[g as Good]) }
  let free = spare(v, season)
  const others = done(v).filter((b) => !food(b) && (out[b.id] ?? 0) > 0)
  for (const f of fields) {
    let want = needOf(f, season) - (out[f.id] ?? 0)
    const n = Math.max(0, Math.min(want, free))
    out[f.id] = (out[f.id] ?? 0) + n; free -= n; want -= n
    for (const b of others) {
      if (want <= 0) break
      const m = Math.min(want, out[b.id] ?? 0)
      out[b.id] -= m; out[f.id] += m; want -= m
    }
  }
  return out
}

/** Food from today to the winter night (Saturday), if the village keeps on as it is: the buildings at the player's
 *  usual score (today's, if it's better), the flock, eating and spoiling, night by night as the tick runs them.
 *  Workers: the village's own choice, or the player's, with everyone not on food sent to the fields when they want
 *  hands. The last day is the winter night: `fed` says whether the stores see the village through it. */
export function winterOutlook(s: GameState, world: World, p: Player, now: Date) {
  const today = playerDate(now, p.resetHour, p.tz)
  const test = structuredClone(s)
  linkCamps(test) // (other camps' buildings this camp works: see sharedFor)
  const tp = test.players[p.id]
  const tv = test.villages[p.villageId]
  const usual = usualScore(p, today)
  const manual = tv.autoJobs === false && !!tv.jobs
  const days: OutlookDay[] = []
  let date = today
  for (let k = 0; k < 7; k++) {
    const season = weekSeason(date)
    const d = ensureDay(tp, date)
    const score = season === 'winter' ? 0 : date === today ? Math.max(dayScore(d), usual) : usual
    const prod = season === 'winter' ? 0 : 0.15 + 0.85 * (score / 100)
    const at = new Date(now.getTime() + k * 86_400_000).toISOString()
    if (manual) tv.jobs = harvestCrew(tv, season)
    const trace: Source[] = []
    const f0 = foodStock(tv)
    produce(test, world, tv, tp, d, date, prod, at, { expected: {}, rolled: {} }, trace, score)
    const harvest = trace.filter((x) => x.type && BUILDINGS[x.type].harvest).reduce((a, x) => a + foodOf(x.delta), 0)
    herdsNight(test, world, tv, date, [])
    const f1 = foodStock(tv)
    const { need } = eatFood(tv, at)
    const f2 = foodStock(tv)
    spoil(tv)
    const f3 = foodStock(tv)
    days.push({ date, season, score, made: round2(f1 - f0), harvest: round2(harvest), eaten: round2(f1 - f2), lost: round2(f2 - f3), store: round2(f3), keeps: round2(foodStock(tv, true)), short: round2(need) })
    if (season === 'winter') break
    date = addDays(date, 1)
  }
  const winter = days[days.length - 1]
  return {
    usual, manual, days,
    /** grain still to come from the fields before winter */
    harvest: round2(days.reduce((a, x) => a + x.harvest, 0)),
    /** what the winter night needs: a ration for everyone at home */
    need: people(tv) * EAT,
    fed: winter.season === 'winter' && winter.short <= 1e-6,
  }
}

/** Rations in some goods (food only). */
const foodOf = (g: Goods) => Object.entries(g).reduce((a, [x, n]) => a + Math.max(0, n ?? 0) * (FOOD[x as Good]?.value ?? 0), 0)

/** What a building can be worked by hand for (a Work action): anything that makes goods, but not crops. */
export const workable = (b: { type: BuildingId }) => {
  const def = BUILDINGS[b.type]
  return !def.crop && !!(def.produces || def.mine || def.smelts || def.recipes)
}

export { FIELD_SOW_FROM, sownOf } from './workers'
/** What spring rain did for a field's crop: RAIN_BONUS more on the share of its sowing that went in under the rain habit. */
export function fieldRain(b: { sown?: number; sownWet?: number; builtOn?: string }): number {
  const sown = sownOf(b)
  return sown > 0 ? 1 + RAIN_BONUS * Math.min(1, (b.sownWet ?? 0) / sown) : 1
}

/** A sawmill beside a river saws this many times the timber in a shift (same planks per log). */
export const RIVER_SAW = 3

/** Is there a river on this hex or one next to it? */
export function riverBeside(world: World, col: number, row: number): boolean {
  return spiral({ col, row }, 1).some((o) => {
    if (o.col < 0 || o.row < 0 || o.col >= world.width || o.row >= world.height) return false
    const c = world.cells[cellIndex(world, o.col, o.row)]
    return c.riverTo !== -1 && c.tier !== 0
  })
}

/** How much bees lift a crop: POLLINATED by the building (flax by its crop), when a working beehive (anybody's) is
 *  within reach: as many hexes as its level (1 to 3). Several hives don't add up. `hives`: only these (the map). */
export const POLLINATED: Partial<Record<BuildingId, number>> = { orchard: 0.4, forager_camp: 0.2, garden: 0.15 }
export const FLAX_BEES = 0.1
export const hiveReach = (b: Building) => b.level ?? 1
export function pollination(s: GameState, b: Building, season: WeekSeason, hives?: Building[]): number {
  if (season === 'winter') return 1
  const lift = POLLINATED[b.type] ?? (b.type === 'field' && b.order === 'flax' ? FLAX_BEES : 0)
  if (!lift) return 1
  if (hives) return hives.some((h) => distance(h, b) <= hiveReach(h)) ? 1 + lift : 1
  for (const o of Object.values(s.villages)) for (const h of o.buildings) {
    if (h.type !== 'beehive' || h.progress < 1 || distance(h, b) > hiveReach(h)) continue
    if (staffing(o, h, season) > 0) return 1 + lift
  }
  return 1
}

/** One building's shift at strength k (1 = a full night at a full day's work, before morale).
 *  Rare finds (a mine's byproducts) come whole or not at all: `odds` collects what was expected. */
export function shift(s: GameState, world: World, v: Village, b: Building, k: number, date: ISODate, at: string, opts: { rain?: boolean; odds?: Odds; roll?: string; why?: Factor[] } = {}): Goods {
  // the working, for the stores' breakdown (see tonight): what each step multiplies the shift by
  const why = (label: string, value: string) => { opts.why?.push({ label, value }) }
  const mul = (label: string, x: number) => { if (Math.abs(x - 1) > 1e-6) why(label, times(x)) }
  const def0 = BUILDINGS[b.type]
  // a workshop makes whatever it's been ordered to (the first thing, if nothing)
  if (idle(b)) return {}
  // a crop just planted gives nothing the night it goes in
  // (a field is sown the night it goes in, though: that's the planting)
  if (def0.crop && b.builtOn && b.builtOn === date && !(def0.harvest && weekSeason(date) === 'spring')) { why('Just planted: its first crop comes tomorrow', '×0'); return {} }
  // a workshop wagon works at the trade it's fitted for; a forge needs an anvil to work on
  if (b.type === 'workshop_wagon' && !b.fitting) { why('No fitting installed: install a forge, loom, bench, rack or oven', '×0'); return {} }
  if (b.type === 'workshop_wagon' && b.fitting === 'forge_kit' && (v.goods.anvil ?? 0) <= 0) { why('No anvil to work on: buy one from a caravan at a trading post', '×0'); return {} }
  const options = def0.recipes?.filter((r) => (!r.fitting || r.fitting === b.fitting) && (b.level ?? 1) >= (r.level ?? 1))
  const recipe = options?.length ? options.find((r) => r.id === b.order) ?? options[0] : null
  const crop = def0.crops ? def0.crops.find((c) => c.id === b.order) ?? def0.crops[0] : null
  const def = recipe ? { ...def0, consumes: recipe.consumes, produces: recipe.produces } : crop ? { ...def0, produces: crop.produces } : def0
  // a mine with nothing left to dig at its depth needs only its mushroom beds' worker (see needOf)
  if (b.type === 'mine' && b.beds) {
    const lv = levels(world, s, digHex(world, b))
    if (!lv || lv.slice(0, (b.depth ?? 1) + 1).every((n) => n < 0.005)) b.workedOut = true
    else delete b.workedOut
  }
  // it makes as much as it has hands for
  const season = weekSeason(date)
  const st = staffing(v, b, season)
  if (def.harvest) {
    // a field is sown in spring (the share of the crew it has makes the share of the crop that goes in), is
    // left in summer, and is all reaped in autumn: the rest of the year it makes nothing
    if (season === 'spring') {
      const before = sownOf(b)
      // the seed goes in from the stores: as far as it lasts (see SEED_PER_FIELD)
      const seed = seedOf(crop?.id)
      // (one time: villages that grew flax before linseed was kept get the seed for one sowing; see BACKCOMPAT.md)
      if (seed === 'linseed' && v.goods.linseed === undefined && !v.flaxSeed) {
        v.flaxSeed = true
        addGoods(v, { linseed: SEED_PER_FIELD * v.buildings.filter((x) => x.order === 'flax').length })
      }
      const per = seedPerField(crop?.id)
      // a full crew sows the whole field in a night at full pace; on a slow day (a low score, low morale) each sows
      // that much less, on a streak that much more (the crew grows or shrinks to match: see needOf)
      const pace = ((jobs(v, season)[b.id] ?? 0) / Math.max(1, needOf(b))) * k
      if (Math.abs(k - 1) > 1e-6) why('Sowing pace today', times(k))
      const add = Math.max(0, Math.min(1 - before, pace, (v.goods[seed] ?? 0) / per))
      if (add > 0) addGoods(v, { [seed]: -add * per })
      if (add < Math.min(1 - before, pace) - 1e-9) why(`Short of ${GOOD_LABEL[seed].toLowerCase()} to sow`, `${round2(add * 100)}% sown today`)
      b.sown = before + add
      // seed sown in the rain comes up better
      if (opts.rain) b.sownWet = round2(Math.min(b.sown, (b.sownWet ?? 0) + b.sown - before))
    }
    if (season !== 'autumn') { why(`It's ${season}`, 'reaped in autumn'); return {} }
  }
  if (opts.why) {
    const need = needOf(b, season)
    if (need) why(`Workers: ${jobs(v, season)[b.id] ?? 0} of ${need}`, times(st))
    mul('Tools', toolMult(v, b.type, season))
  }
  k *= st * toolMult(v, b.type, season)
  if (k <= 0) return {}
  const made: Goods = {}
  const note = (g: Goods, m = 1) => { for (const [x, n] of Object.entries(g)) if (n) made[x as Good] = round2((made[x as Good] ?? 0) + n * m) }
  const i = cellIndex(world, b.col, b.row)
  // herds with no fresh water within a hex give half
  if (THIRSTY.has(b.type)) {
    const w = hasWater(world, s, i, date)
    if (!w || w.dry) { k *= THIRST; why(w?.dry ? 'Its water has dried up' : 'No fresh water within a hex', times(THIRST)) }
  }
  if (def.mine) {
    // the shaft brings up whatever lies at the level it's working
    // silver lies thin: three-quarters the rate of copper or iron
    const di = digHex(world, b)
    const thin = landAt(world, s, di).resource === 'silver' ? 0.75 : 1
    const depth = b.depth ?? 1
    const deep = b.type !== 'mine' ? 1 : world.nomad ? DEPTH_YIELD[depth] ?? 1 : 1 + DEEP_DIG * (depth - 1)
    const got = mineDig(world, s, di, depth, (MINE_RATE[b.type] ?? 0) * deep * thin * k, opts.roll ?? date, opts.odds)
    // deep in a nomad world's mine, a pocket of gems now and then (more likely the deeper it goes)
    if (b.beds) {
      // mushroom beds are made up with dung from the village's animals
      const dung = dungShare(v, sheepOf(v))
      const m = { dried_mushrooms: round2(MUSHROOMS * k * dung) }
      addGoods(v, m); note(m); why('Mushroom beds', `${MUSHROOMS} rations a full night`)
      if (dung < 1) why('Dung from your animals', `${Math.round(dung * 100)}% of what the beds need`)
    }
    const gem = b.type === 'mine' && world.nomad ? (GEM_ODDS[depth] ?? 0) * Math.min(1, k) : 0
    if (gem > 0 && Object.keys(got).length) {
      if (opts.odds) opts.odds.expected.gem = round2((opts.odds.expected.gem ?? 0) + gem)
      if (rngFor(s.worldSeed, 'gem', b.id, opts.roll ?? date)() < gem) {
        got.gem = (got.gem ?? 0) + 1
        if (opts.odds) opts.odds.rolled.gem = (opts.odds.rolled.gem ?? 0) + 1
      }
    }
    addGoods(v, got)
    note(got)
    return made
  }
  if (def.smelts) {
    // the easiest ores first, as far as the shift, the charcoal and the ore on hand go
    let room = STATION_RATE * k
    for (const ore of stationOres(b.type)) {
      const o = ORES[ore]!
      if (room <= 0.005) break
      if (o.with && !done(v).some((x) => x.type === o.with)) continue
      // a bloomery fired hotter runs pig iron: half again the charcoal, and a little less metal
      const pig = o.metal === 'iron' && recipe?.id === 'pig'
      const fuel = o.fuel * (pig ? 1.5 : 1)
      // coal will do for copper and silver; its sulfur would spoil iron, which takes charcoal (or coke, in a blast furnace)
      const coalOk = o.metal !== 'iron'
      const have = (v.goods.charcoal ?? 0) + (coalOk ? v.goods.coal ?? 0 : 0)
      const n = round2(Math.min(room, v.goods[ore] ?? 0, have / fuel))
      if (n <= 0.005) continue
      const charcoal = Math.min(v.goods.charcoal ?? 0, n * fuel)
      addGoods(v, { [ore]: -n, charcoal: -charcoal, ...(n * fuel - charcoal > 1e-9 ? { coal: -(n * fuel - charcoal) } : {}) })
      const metal: Goods = { [pig ? 'pig_iron' : o.metal]: round2(n * o.yield * (pig ? 0.85 : 1)) }
      for (const [x, q] of Object.entries(o.byproduct ?? {})) metal[x as Good] = round2((metal[x as Good] ?? 0) + (q ?? 0) * n)
      addGoods(v, metal)
      note(metal)
      room -= n
    }
    return made
  }
  if (def.herd) {
    // a flock: cheese (a pinch of salt a ration) and wool, from every sheep, all year
    const y = dailyYield(heads(b), season)
    why(`${heads(b)} sheep × ${CHEESE_PER_HEAD} milk, ${WOOL_PER_HEAD} wool`, `${round2(y.cheese)} milk, ${round2(y.wool)} wool`)
    // a sheepdog keeps the flock together: more grazing, more milk and wool
    if (dogJobs(v).sheepdogs[b.id]) { mul('A sheepdog', 1 + SHEEPDOG_LIFT); k *= 1 + SHEEPDOG_LIFT }
    why('All together', times(k))
    const milked = y.cheese * k
    const cheese = Math.min(milked, v.goods.salt ?? 0)
    if (cheese < milked - 0.005) why('Salt for cheese', `only ${round2(v.goods.salt ?? 0)}: the rest is fresh milk`)
    const out: Goods = { wool: round2(y.wool * k) }
    if (cheese > 0.005) { out.cheese = round2(cheese); addGoods(v, { salt: -round2(cheese) }) }
    // the milk with no salt left for it is sold or drunk fresh, and goes off overnight
    if (milked - cheese > 0.005) out.milk = round2(milked - cheese)
    addGoods(v, out)
    note(out)
    return made
  }
  const yields = producesIn(def, season)
  if (!yields) { why(`It's ${season}`, 'nothing to make'); return made }
  why('A full shift makes', fmtGoods(yields))
  if (def.consumes) why('…from', fmtCost(def.consumes))
  if (def.harvest) {
    // unsown ground still gives volunteer grain; seed sown in spring rain comes up RAIN_BONUS more, and a rainy reaping day reaps RAIN_BONUS more
    const sown = 0.25 + 0.75 * sownOf(b), wet = fieldRain(b), reapRain = opts.rain ? 1 + RAIN_BONUS : 1
    mul(`Sown: ${Math.round(sownOf(b) * 100)}%`, sown); mul('Sown in spring rain', wet); mul('Rain at the reaping', reapRain)
    k *= sown * wet * reapRain
    // a nomad world's islands: each crop does better or worse in the climate (wheat struggles on the waste)
    if (world.nomad && crop?.climate) {
      const isl = islandOf(b.col, world.width)
      const c = crop.climate[isl] ?? 1
      if (c !== 1) { mul(`${crop.name} on ${ISLANDS[isl].name}`, c); k *= c }
    }
  }
  if (def.crop && !def.harvest) { mul(`Season: ${weekSeason(date)}`, CROP_SEASON[weekSeason(date)]); if (opts.rain) mul('Rain habit', 1.2) }
  if (def.crop && !def.harvest) k *= CROP_SEASON[weekSeason(date)] * (opts.rain ? 1.2 : 1)
  // ground picked clean of stone grows more
  // loose stone on the ground holds crops back: 10% a stone, down to half (clear ground: full)
  if (def.crop && at >= DEPLETION_FROM) { const c = stoneFactor(world, s, i); if (c < 1) mul('Loose stone on the ground', c); k *= c }
  // bees from hives nearby pollinate what they can (not in winter; wheat, barley and maize are wind-pollinated)
  const bees = pollination(s, b, season)
  if (bees > 1) { mul('Bees from hives nearby', bees); k *= bees }
  if (k <= 0) return made
  // a mill by running water has a wheel to turn its saw: the same crew saws three times the timber
  // in a shift (each log still makes the same planks)
  if (b.type === 'sawmill' && riverBeside(world, b.col, b.row)) { mul('Water wheel: saws faster', RIVER_SAW); k *= RIVER_SAW }
  if (def.consumes) {
    // limited by inputs on hand
    let avail = 1
    for (const [g, n] of Object.entries(def.consumes)) avail = Math.min(avail, (v.goods[g as Good] ?? 0) / ((n ?? 0) * k))
    mul('Short of what it uses', Math.max(0, Math.min(1, avail)))
    k *= Math.max(0, Math.min(1, avail))
    if (k <= 0) return made
    addGoods(v, def.consumes, -k)
  }
  let out: Goods = yields
  // bigger boats and nets: more fish for the same crew
  if (b.type === 'docks' && (b.level ?? 1) >= 3) { mul('Bigger boats and nets', 1 + DOCK_BOATS); k *= 1 + DOCK_BOATS }
  // an irrigated field improved to level 2 is manured: it yields more, as far as the animals' dung goes
  if (b.type === 'irrigation' && (b.level ?? 1) >= 2) { const x = 1 + MANURE_LIFT * dungShare(v, sheepOf(v)); mul('Manured', x); k *= x }
  // nitre beds are heaps of dung: as far as the animals give it
  if (b.type === 'nitre_beds') { const dung = dungShare(v, sheepOf(v)); if (dung < 1) { mul('Dung from your animals', dung); k *= dung } }
  // hounds at a hunting lodge run the game down: more for the same hunters
  if (b.type === 'hunting_lodge') { const h = dogJobs(v).hounds[b.id] ?? 0; if (h) { const x = 1 + HOUND_LIFT * h / HOUNDS; mul(`${h} hound${h === 1 ? '' : 's'}`, x); k *= x } }
  if (HUNTS.has(b.type) && yields.game) {
    // the game within two hexes limits what the crew brings back (and the hides with it), but is never all taken
    const want = yields.game * k
    const got = huntRange(world, s, b, date, want, HUNT_SHARE * toolMult(v, b.type, season) * st)
    const r = want > 0 ? got / want : 0
    mul('Game within two hexes', r)
    out = { ...yields, game: yields.game * r, ...(yields.leather ? { leather: yields.leather * r } : {}) }
  }
  // the smokehouse on the quay smokes half the catch: it keeps (as many rations as it was fresh)
  if (b.type === 'docks' && (b.level ?? 1) >= 2 && out.fish) {
    const half = out.fish / 2
    out = { ...out, fish: half, smoked_fish: round2((half * FOOD.fish!.value) / FOOD.smoked_fish!.value * 100) / 100 }
    why('Smokehouse on the quay', 'half the catch smoked')
  }
  why('All together', times(k))
  addGoods(v, out, k)
  note(out, k)
  return made
}

/** Perfect task days in a row once tonight is counted: a perfect day adds one, Saturday (no tasks) and a frozen
 *  day leave it as it was, any other day starts it again. */
export function streakAfter(p: Player, d: DayRecord, date: ISODate, at: string): number {
  const n = p.taskStreak ?? 0
  if ((isSabbath(date) && at >= SABBATH_FROM) || weekSeason(date) === 'winter' || d.frozen || lightDayDone(d)) return n
  return dayScore(d) >= 100 ? n + 1 : 0
}

/** What a perfect-day streak adds to tonight's work: STREAK_STEP a day (10%, 20%, 30%...), up to STREAK_MAX; only on a perfect day. */
export function streakBonus(p: Player, d: DayRecord, date: ISODate, at: string): number {
  if (dayScore(d) < 100 || d.frozen) return 0
  return Math.min(STREAK_MAX, STREAK_STEP * streakAfter(p, d, date, at))
}

/** The order a village's buildings work in at night: those that bring in a good before those that use it up (a
 *  hunting lodge before the smokehouse curing its game, a lumber camp before a kiln), whatever order they were
 *  built in. Smelters come after the mines. Ties (and loops) keep the order they were built in. */
export function workOrder(v: Village): Building[] {
  const list = done(v)
  const io = list.map((b) => {
    const def = BUILDINGS[b.type]
    const options = def.recipes?.filter((r) => (!r.fitting || r.fitting === b.fitting) && (b.level ?? 1) >= (r.level ?? 1))
    const recipe = options?.length ? options.find((r) => r.id === b.order) ?? options[0] : null
    const crop = def.crops ? def.crops.find((c) => c.id === b.order) ?? def.crops[0] : null
    const uses = Object.keys(recipe?.consumes ?? def.consumes ?? {})
    const makes = Object.keys(recipe?.produces ?? crop?.produces ?? def.produces ?? {})
    return { uses, makes, base: def.smelts ? 1 : 0 }
  })
  const rank = io.map((x) => x.base)
  for (let pass = 0; pass < 6; pass++) {
    const madeAt: Record<string, number> = {}
    io.forEach((x, i) => { for (const g of x.makes) madeAt[g] = Math.max(madeAt[g] ?? -1, rank[i]) })
    let changed = false
    io.forEach((x, i) => {
      const r = Math.min(6, Math.max(x.base, ...x.uses.map((g) => (madeAt[g] ?? -1) + 1)))
      if (r > rank[i]) { rank[i] = r; changed = true }
    })
    if (!changed) break
  }
  return list.map((b, i) => [b, i] as const).sort((a, z) => rank[a[1]] - rank[z[1]] || a[1] - z[1]).map(([b]) => b)
}

/** `flat`: `prod` already counts the library habit and the streak (a night worked out again: see amendNights). */
export function produce(s: GameState, world: World, v: Village, p: Player, d: DayRecord, date: ISODate, prod: number, at: string, odds?: Odds, trace?: Source[], score?: number, flat = false): Goods {
  const habitOn = (effect: string) => d.habitsDone.some((h) => p.habits.find((x) => x.id === h)?.effect === effect)
  const moraleX = moraleK(v)
  const libraryK = !flat && habitOn('library') && done(v).some((b) => b.type === 'library') ? 1.05 : 1
  const streakK = flat ? 1 : 1 + streakBonus(p, d, date, at)
  const made: Goods = {}
  // the fields being sown tonight get as many hands as the day's pace needs (see needOf): set before anyone is put to work
  for (const b of done(v)) if (BUILDINGS[b.type].harvest) setSowPace(b, prod * moraleX * libraryK * streakK * (onRole(v, BUILDINGS[b.type], at) ? 1.25 : 1))
  for (const b of workOrder(v)) {
    const def = BUILDINGS[b.type]
    if (!def.produces && !def.mine && !def.smelts && !def.recipes) continue
    const role = onRole(v, def, at) ? 1.25 : 1
    const k = prod * moraleX * libraryK * streakK * role
    const why: Factor[] | undefined = trace ? [] : undefined
    if (why) {
      why.push({ label: weekSeason(date) === 'winter' ? 'Winter: the buildings rest' : `Today's tasks: score ${score ?? '?'}/100`, value: times(prod) })
      why.push({ label: `Morale ${Math.round(v.morale)}%`, value: times(moraleX) })
      if (libraryK !== 1) why.push({ label: 'Library habit', value: times(libraryK) })
      if (streakK !== 1) why.push({ label: `Perfect days in a row: ${streakAfter(p, d, date, at)}`, value: times(streakK) })
      if (role !== 1) why.push({ label: "The village's calling", value: times(role) })
    }
    const before = trace ? { ...v.goods } : null
    const got = shift(s, world, v, b, k, date, at, { rain: habitOn('rain'), odds, why })
    wearAnvil(v, b, got, k)
    cutWoods(world, s, v, b, got, date, at)
    for (const [g, n] of Object.entries(got)) made[g as Good] = round2((made[g as Good] ?? 0) + (n ?? 0))
    if (trace && before) {
      // what it makes when it works, so a building making nothing tonight still says why
      const makes = Object.keys({ ...def.produces, ...Object.assign({}, ...(def.recipes ?? []).map((r) => r.produces)), ...(def.herd ? { cheese: 1, milk: 1 } : {}) }) as Good[]
      trace.push({ label: def.name, delta: goodsDiff(before, v.goods), factors: why!, makes, type: b.type, id: b.id })
    }
  }
  // grain ground at home, at the querns, for tonight's bread (what's ground past it keeps as flour)
  if (!flat) {
    const season = weekSeason(date)
    const n = jobs(v, season)[QUERNS] ?? 0
    const q = toolsAtWork(v, season, 'grinding')
    // each grain in proportion to what's in store, into its own flour
    const whole = GRAINS.reduce((a, g) => a + (v.goods[g] ?? 0), 0)
    const loads = round2(Math.min(whole, n * GRIND_LOAD * q.efficiency))
    if (loads > 0) {
      const delta: Goods = {}
      for (const g of GRAINS) {
        const x = round2(loads * (v.goods[g] ?? 0) / whole)
        if (x <= 0) continue
        delta[g] = -x
        delta[MILLED[g].flour] = x
        made[MILLED[g].flour] = round2((made[MILLED[g].flour] ?? 0) + x)
      }
      addGoods(v, delta)
      if (trace) trace.push({ label: 'At the querns', delta, makes: GRAINS.map((g) => MILLED[g].flour), factors: [
        { label: `${n} grinding grain at home`, value: `${GRIND_LOAD} load each` },
        ...(q.equipped ? [{ label: `Querns for ${Math.floor(q.equipped)}`, value: times(q.efficiency) }] : []),
      ] })
    }
  }
  if (!flat) wearTools(v, weekSeason(date))
  return made
}

/** A workshop wagon's forge wears its anvil down with the hammering, by how hard it worked (an anvil worn through is gone). */
function wearAnvil(v: Village, b: Building, got: Goods, k: number) {
  if (b.type !== 'workshop_wagon' || b.fitting !== 'forge_kit' || !Object.values(got).some((n) => (n ?? 0) > 0)) return
  addGoods(v, { anvil: -Math.min(v.goods.anvil ?? 0, round2(ANVIL_WEAR * Math.min(1, k) * 1000) / 1000) })
}

/** A multiplier, written short: ×0.15, ×1.25. */
export const times = (x: number) => `×${Math.round(x * 100) / 100}`
function goodsDiff(a: Goods, b: Goods): Goods {
  const out: Goods = {}
  for (const g of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<Good>) {
    const n = (b[g] ?? 0) - (a[g] ?? 0)
    if (Math.abs(n) > 1e-6) out[g] = Math.round(n * 1000) / 1000
  }
  return out
}

/** A field for a village's first harvest, on the nearest open grass or meadow in its land (already sown). */
function starterField(world: World, s: GameState, v: Village): Building | null {
  const taken = new Set<number>([cellIndex(world, v.col, v.row)])
  for (const o of Object.values(s.villages)) for (const b of o.buildings) taken.add(cellIndex(world, b.col, b.row))
  const spot = territoryCells(world, v)
    .filter((i) => {
      const land = landAt(world, s, i)
      return world.cells[i].tier > 0 && !taken.has(i) && !v.city?.includes(i) && !hasTrees(land) && !!BUILDINGS.field.terrain?.includes(land.terrain)
    })
    .sort((a, b) => distance(world.cells[a], v) - distance(world.cells[b], v) || a - b)[0]
  if (spot === undefined) return null
  return { id: `starter-field-${v.id}`, type: 'field', col: world.cells[spot].col, row: world.cells[spot].row, progress: 1 }
}

/** The food update: fields are sown and reaped, gardens, fisheries and hunting crews make about what a worker needs,
 *  and every village already standing is handed up to FOOD_UPDATE_GRAIN loads of grain (as far as its stores hold,
 *  so none of it rots) and, if it has no field, one ready to reap. Said once, in a note. */
export const FOOD_UPDATE_GRAIN = 100
/** Villages founded from this moment start with a field and a week's grain. */
export const FOOD_FROM = '2026-11-24T00:00:00.000Z'
function foodUpdate(s: GameState, world: World, at: string) {
  if (s.foodUpdate || at < FOOD_FROM) return
  s.foodUpdate = true
  try {
    for (const v of Object.values(s.villages)) {
      const room = Math.max(0, (storageCap(v) - foodStock(v)) / FOOD.grain!.value)
      const grain = Math.floor(Math.min(FOOD_UPDATE_GRAIN, room) * 10) / 10
      if (grain > 0) addGoods(v, { grain })
      let field: Building | null = null
      if (!v.buildings.some((b) => BUILDINGS[b.type].harvest)) {
        field = starterField(world, s, v)
        if (field) v.buildings.push(field)
      }
      const a: Arrival = { id: `food-${at.slice(0, 10)}`, at, kind: 'food', people: 0, from: '', goods: grain > 0 ? { grain } : {} }
      v.arrivals = [...(v.arrivals ?? []), a].slice(-6)
      log(s, at, v.playerId, `The food rules have changed: fields are sown in spring and reaped in autumn, gardens, fisheries, hunters and flocks make about what a worker needs, and no more than about 40% of a village's people should have to work on food. ${V(v)} was given ${grain} loads of grain${field ? ' and a field' : ''} to ease the change.`, 'good')
    }
  } catch (e) {
    console.error('the food update could not run yet:', e)
  }
}

/** The flock's year, one night at a time: lambs on the first night of spring, the autumn cull on the last night of
 *  autumn, winter feed on the winter night, and a slaughter (oldest first) whenever the stores run low. */
function herdsNight(s: GameState, world: World, v: Village, date: ISODate, notes: string[], grazing: GrazeNight | null = null) {
  const pens = done(v).filter((b) => b.type === 'pen')
  // fields start the new year unsown
  if (weekSeason(date) === 'winter') for (const b of v.buildings) if (BUILDINGS[b.type].harvest) { b.sown = 0; delete b.sownWet }
  const season = weekSeason(date)
  const day = weekday(date)
  if (day === 0 && season === 'spring') {
    const pups = whelp(v, people(v))
    if (pups) notes.push(`${pups} pup${pups === 1 ? '' : 's'} born`)
  }
  if (day === 0 && season === 'spring' && (v.goods.ox ?? 0) + (v.goods.donkey ?? 0) >= 2) {
    // calves and foals, as far as the stables (a camp: its pasture, in oxen) have room
    const room = v.nomad
      ? (campPasture(world, s, landFn(world, s), v, date) - sheepOf(v) - appetite(v).oxen) / OX_SHEEP
      : stableRoom(v) - (v.goods.ox ?? 0) - (v.goods.donkey ?? 0)
    const born = breed(v, room)
    const said = [born.ox && `${born.ox} calf${born.ox === 1 ? '' : 'ves'}`, born.donkey && `${born.donkey} foal${born.donkey === 1 ? '' : 's'}`].filter(Boolean)
    if (said.length) notes.push(`${said.join(' and ')} born`)
  }
  if (!pens.length) return
  const cap = v.nomad ? campPasture(world, s, landFn(world, s), v, date) : pastureCap(world, s, v, (c, r) => inTerritory(v, c, r))
  const kill = (b: Building, n: number, why: string) => {
    n = Math.min(Math.floor(n), Math.max(0, heads(b) - 2))
    const took = n > 0 ? slaughter(b, n) : 0
    if (!took) return 0
    const m = mutton(took, v.goods.salt ?? 0)
    if (m.salted > 0) addGoods(v, { salt: -m.salted })
    addGoods(v, m.goods)
    notes.push(`${took} sheep ${why}: ${fmtGoods(m.goods)}`)
    return took
  }
  if (day === 0 && season === 'spring') {
    let room = cap - sheepOf(v)
    let born = 0
    for (const b of pens) { const n = lamb(b, room); room -= n; born += n }
    if (born) notes.push(`${born} lambs born`)
  }
  if (day === 5 && season === 'autumn') {
    // the oldest tenth, and whatever the pasture can't carry through the winter
    let extra = Math.max(0, sheepOf(v) - cap)
    for (const b of pens) {
      const h = heads(b)
      const over = Math.min(h, Math.round(extra * h / Math.max(1, sheepOf(v))))
      extra -= over
      kill(b, Math.round(h * CULL_RATE) + over, 'culled for the winter')
    }
  } else if (season !== 'winter' && foodStock(v) < LEAN_DAYS * people(v) * EAT) {
    // the stores are low: slaughter, oldest first
    for (const b of pens) kill(b, Math.ceil(heads(b) * LEAN_CULL), 'slaughtered, the stores were low')
  }
  if (v.nomad) {
    // a camp's flock was fed with its oxen (graze.ts): sheep there was nothing for are slaughtered
    const short = grazing?.sheepShort ?? 0
    const all = Math.max(1, sheepOf(v))
    for (const b of pens) {
      if (short > 1e-6) kill(b, Math.ceil(short * heads(b) / all), 'slaughtered, there was no pasture, hay or grain for them')
      if (season === 'winter') age(b)
    }
    return
  }
  if (season === 'winter') {
    // the flock eats grain; sheep there is no grain for are slaughtered
    for (const b of pens) {
      const need = heads(b) * FEED_PER_HEAD
      const have = (v.goods.grain ?? 0) * FOOD.grain!.value
      const fed = Math.min(need, have)
      if (fed > 0) addGoods(v, { grain: -fed / FOOD.grain!.value })
      if (need - fed > 1e-6) kill(b, Math.ceil((need - fed) / FEED_PER_HEAD), 'slaughtered, there was no grain to feed them')
      age(b)
    }
  }
}

/** One thing that sets where a village's morale is heading tonight (it moves a quarter of the way there each night). */
export interface MoralePart { label: string; value: number; how: string }
export const MORALE_PULL = 0.25
/** What a meal all of pottage (grain boiled whole, nobody to grind it) takes off where morale heads. */
export const POTTAGE_MORALE = 10

/** Where morale heads tonight, piece by piece: the day's tasks, how varied the food was (`variety` kinds eaten),
 *  buildings that cheer, and the devotions and sleep habits. The sum is the target. */
export function moraleParts(v: Village, p: Player, d: DayRecord, score: number, variety: number, pottage = 0): MoralePart[] {
  const habitOn = (effect: string) => d.habitsDone.some((h) => p.habits.find((x) => x.id === h)?.effect === effect)
  const cheery = done(v).filter((b) => BUILDINGS[b.type].morale)
  // slots planned off count as half done here (and only here)
  const off = offPoints(d)
  const tasks = Math.max(score, dayScore(d) + off)
  return [
    { label: 'Where it settles', value: MORALE_BASE, how: 'the starting point, before the rest' },
    { label: `Today's tasks: ${tasks}/100${off && tasks > score ? ` (${off} for tasks off)` : ''}`, value: (tasks - 50) / 5, how: 'finish your tasks: a perfect day adds 10, half a day nothing, none takes 10 away; a task planned off counts as half done' },
    { label: `Kinds of food eaten: ${variety}`, value: Math.max(-4, (variety - 2) * 3), how: 'a varied table: 3 for each kind past two (fields, gardens, fish, game, cheese, bread...)' },
    { label: cheery.length ? cheery.map((b) => BUILDINGS[b.type].name).join(', ') : 'Buildings that cheer', value: cheery.reduce((a, b) => a + (BUILDINGS[b.type].morale ?? 0), 0), how: `build a ${BUILDINGS.chapel.name} (+${BUILDINGS.chapel.morale}) or a ${BUILDINGS.market.name} (+${BUILDINGS.market.morale})` },
    { label: 'Devotions habit', value: habitOn('morale') ? 6 : 0, how: 'keep the devotions habit today (+6)' },
    { label: 'Bed on time habit', value: habitOn('health') ? 2 : 0, how: 'keep the sleep habit today (+2)' },
    { label: pottage > 0.005 ? `Grain boiled whole: ${Math.round(pottage * 100)}% of the meal` : 'Bread, not pottage', value: -Math.round(POTTAGE_MORALE * Math.min(1, pottage)), how: `grind the grain: put people at the querns (Workers), or build a mill. Pottage takes up to ${POTTAGE_MORALE} off` },
  ]
}

/** The chance a monster camp raids a village tonight: bolder against a village facing a hungry winter, and the
 *  longer the season goes on (RAID_PRESSURE more a week, from RAIDS_FROM); less the better it's defended. */
export function raidChance(s: GameState, v: Village, lair: { strength: number }, at: string, winter: boolean): number {
  const bold = winter && v.winterForecast === 'hungry' ? 1.5 : 1
  const pressure = at >= RAIDS_FROM ? Math.min(MAX_PRESSURE, 1 + RAID_PRESSURE * (Date.parse(at) - Date.parse(RAIDS_FROM)) / (7 * 86_400_000)) : 1
  return 0.12 * bold * pressure * (lair.strength / (lair.strength + (defence(v) + troopsAt(s, v)) * 2))
}

/** Friday night: the week's goal pays, in full when met, half when at least half done (see goals.ts). */
function weeklyGoal(s: GameState, p: Player, v: Village, ev: Extract<GameEvent, { t: 'tick' }>, rng: () => number) {
  const g = p.goal!
  const { done, target } = goalWeek(p, ev.date, (x) => vacationDay(p, x))
  const share = goalShare(done, target)
  const name = GOALS[g.kind].name.toLowerCase()
  if (g.kind === 'writing') p.goalWeeks = share === 1 ? (p.goalWeeks ?? 0) + 1 : 0
  if (!share) {
    if (target) log(s, ev.at, p.id, `${GOALS[g.kind].icon} The week's goal (${name}, ${target} day${target === 1 ? '' : 's'}) got ${done} day${done === 1 ? '' : 's'}: under half, so nothing came of it this week.`, 'info')
    return
  }
  const part = share < 1 ? ' (half done, so half as much)' : ''
  if (g.kind === 'berries' || g.kind === 'fish') {
    const n = goalFood(g.kind, people(v), share, rng())
    addGoods(v, { [g.kind]: n })
    log(s, ev.at, p.id, g.kind === 'berries'
      ? `🫐 The village children went berrying in the woods and came home with ${n} ${GOOD_LABEL.berries.toLowerCase()}${part}.`
      : `🐟 ${V(v)}'s folk spent the evening at the water and landed ${n} fish${part}.`, 'good')
  } else if (g.kind === 'writing') {
    const t = trinketFor(p.goalWeeks ?? 0, share < 1, rng(), rng())
    addGoods(v, { [t]: 1 })
    const from = FAR_PLACES[Math.floor(rng() * FAR_PLACES.length)]
    log(s, ev.at, p.id, `✍️ Word of ${P(p)}'s writing travelled far: a visitor from ${from} came to see ${V(v)} and left ${an(GOOD_LABEL[t].toLowerCase())}${part}.`, 'good')
  } else {
    const lb = Math.max(10, peddlerLb(share, rng()))
    p.peddler = { lb, until: addDays(ev.date, PEDDLER_DAYS) }
    log(s, ev.at, p.id, `📞 A peddler passing through ${V(v)} offers to carry a greeting and up to ${lb} lb of goods to any village, free, since it's on the way (until next Friday)${part}.`, 'good')
  }
}

function tick(s: GameState, world: World, p: Player, ev: Extract<GameEvent, { t: 'tick' }>) {
  const v = s.villages[p.villageId]
  const d = ensureDay(p, ev.date)
  if (stillNight(p, d, ev.date)) return vacationNight(s, world, p, v, d, ev)
  const season = weekSeason(ev.date)
  const winter = season === 'winter'
  const rng = rngFor(s.worldSeed, 'tick', p.id, ev.date)
  const rest = isSabbath(ev.date) && ev.at >= SABBATH_FROM
  const score = rest ? REST_SCORE : d.frozen ? Math.max(dayScore(d), 60) : dayScore(d)
  const notes: string[] = []

  // 1. production, kept step by step for the morning report (v.lastNight)
  const prod = winter ? 0 : 0.15 + 0.85 * (score / 100)
  const trace: Source[] = []
  /** a line of the report: what `step` did to the stores, and why */
  const traced = <T>(label: string, step: () => T, factors: (r: T) => Factor[] = () => []) => {
    const before = { ...v.goods }
    const r = step()
    const delta = goodsDiff(before, v.goods)
    if (Object.keys(delta).length) trace.push({ label, delta, factors: factors(r) })
    return r
  }
  // a wagon train on the road works nothing: everyone is walking beside the wagons
  const made = v.trek ? {} : produce(s, world, v, p, d, ev.date, prod, ev.at, undefined, trace, score)
  if (v.trek) notes.push('on the road all day')
  if (Object.keys(made).length) notes.push(`made ${fmtGoods(made)}`)
  const herdNotes = notes.length
  // a nomad camp's oxen and sheep graze (or eat hay), before the flock's night
  const grazing = v.nomad ? traced('Oxen and sheep', () => grazeNight(world, s, landFn(world, s), v, ev.date), (g) => [
    ...(g.grazed > 0 ? [{ label: 'Grazed the pasture round camp', value: `${Math.round(g.grazed)} sheep-days` }] : []),
    ...(g.hay > 0 ? [{ label: 'Hay from the wagons', value: `${g.hay} loads` }] : []),
    ...(g.grain > 0 ? [{ label: 'Grain, for want of hay', value: `${g.grain} loads` }] : []),
  ]) : null
  if (grazing && grazing.oxenShort > 0) {
    v.weakOxen = ev.date
    notes.push('the oxen went hungry: they will pull slowly tomorrow')
  }
  if (v.nomad) {
    // the rain on what's in the open, the goblins on what's on the ground (cover.ts)
    const w = weatherNight(s, v, (b) => reaches(v, b), ev.at)
    if (Object.keys(w.rotted).length) notes.push(`${fmtGoods(w.rotted)} spoiled in the rain: no room under canvas`)
    const beasts = Object.fromEntries(Object.entries(w.stolen).filter(([g]) => LIVESTOCK.includes(g as Good))) as Goods
    const things = Object.fromEntries(Object.entries(w.stolen).filter(([g]) => !LIVESTOCK.includes(g as Good))) as Goods
    if (Object.keys(things).length) notes.push(`goblins crept in and carried off ${fmtGoods(things)} left lying on the ground`)
    if (Object.keys(beasts).length) notes.push(`goblins drove off ${fmtGoods(beasts)} in the night`)
  }
  traced('The flock', () => herdsNight(s, world, v, ev.date, notes, grazing), () => notes.slice(herdNotes).map((t) => ({ label: t, value: '' })))

  // 2. eating (a taste of everything, then fresh food first: it spoils anyway)
  const pop = people(v)
  const { need, eaten, pottage } = traced('Eaten', () => eatFood(v, ev.at), (r) => [
    { label: `${pop} people at home`, value: `${EAT} ration each` },
    ...(r.pottage > 0.005 ? [{ label: 'Grain nobody ground, boiled whole', value: `${r.pottage} rations` }] : []),
    ...(r.need > 1e-6 ? [{ label: 'Ran short by', value: `${round2(r.need)} rations` }] : []),
  ])
  const short = need > 1e-6
  // dung: when the animals give less than the nitre and mushroom beds need, say so
  const dungLack = dungNeed(v) > 0 ? dungOf(v, sheepOf(v)) / dungNeed(v) : 1
  if (dungLack < 1) notes.push(`your animals dung only ${Math.round(dungLack * 100)}% of what the nitre beds and mushroom beds need: they worked that much slower`)
  // the dogs eat what's left, if the people had enough (otherwise they go hungry, and don't work tomorrow)
  const hadDogs = Math.floor(v.goods.dog ?? 0)
  feedDogs(v, short)
  if (hadDogs && (v.dogsFed ?? 1) < 1) notes.push(`the dogs went ${short || !v.dogsFed ? 'hungry' : 'half fed'}: no meat, fish or bread to spare for them`)
  if (short && winter) v.hungryWinter = ev.date
  const variety = eaten.size
  const moraleTarget = moraleParts(v, p, d, score, variety, pop ? pottage / (pop * EAT) : 0).reduce((a, x) => a + x.value, 0)
  // a sick day: the village makes do as best it can, and is spared the worst of it
  const ease = d.sick ? SICK_EASE : 1
  if (short) {
    const harsh = (winter ? 12 : 6) * ease
    v.morale -= harsh
    notes.push(winter ? 'a hard winter — the stores ran out' : 'not enough food')
    if (d.sick) notes.push('nobody left, though: they made do while you were ill')
    else if (need > pop * EAT * 0.5 && v.population > 3 * HEADS) {
      v.population -= HEADS
      notes.push('a family left to find food')
    }
  }
  v.morale = cheer(v.morale + (moraleTarget - v.morale) * MORALE_PULL)

  // 2a. clothes and shoes wear out, a little every night; with no spares, people go ragged and barefoot
  let ragged = 0
  if (ev.at >= CLOTHES_FROM) {
    const w = traced('Worn out', () => wear(v, pop), () => [{ label: `${pop} people`, value: `a set of clothes and a pair of shoes each lasts ${WEAR_NIGHTS} nights` }])
    ragged = w.ragged
    const hit = (RAGGED_MORALE * w.ragged + BAREFOOT_MORALE * w.barefoot) * ease
    if (hit > 0.005) {
      v.morale = cheer(v.morale - hit)
      notes.push(w.ragged > 0.005 && w.barefoot > 0.005 ? 'no spare clothes or shoes: people went ragged and barefoot' : w.ragged > 0.005 ? 'no spare clothes: people went ragged' : 'no spare shoes: people went barefoot')
    }
  }

  // 2b. the winter night: wood or peat on the fire, a unit for every FUEL_PEOPLE people (peat first)
  if (winter) {
    // households with an iron stove burn less (see TOOLS: stove)
    const stoves = toolsAtWork(v, 'winter', 'homes')
    // people in rags feel the cold more
    const want = round2((pop / FUEL_PEOPLE / stoves.efficiency) * (1 + RAGGED_FUEL * ragged))
    let burn = want
    const burned: Goods = {}
    traced('Kept warm', () => {
      // peat first (the bog never runs out), then coal (a load burns as long as two of wood), then wood
      for (const [g, lasts] of [['peat', 1], ['coal', 2], ['timber', 1]] as const) {
        const n = round2(Math.min(burn / lasts, v.goods[g] ?? 0))
        if (n > 0) { addGoods(v, { [g]: -n }); burned[g] = n; burn = round2(burn - n * lasts) }
      }
    }, () => [{ label: `${pop} people`, value: `1 for each ${FUEL_PEOPLE}: peat, then coal (it lasts twice as long), then wood` }, ...(stoves.equipped ? [{ label: `Iron stoves for ${Math.floor(stoves.equipped)}`, value: `÷${Math.round(stoves.efficiency * 100) / 100}` }] : [])])
    if (burn > 0.005) {
      v.morale = cheer(v.morale - 6 * ease)
      notes.push('no wood, peat or coal to burn: a cold night')
    } else if (want > 0) notes.push(`burned ${fmtGoods(burned)} to keep warm`)
  }

  // 3. spoilage + storage cap
  if (traced('Spoiled', () => spoil(v), (rotted) => [{ label: 'Fresh food', value: 'loses 30% overnight' }, ...(rotted ? [{ label: 'Past what the stores hold', value: 'rots' }] : [])])) notes.push('food rotted for want of a barn')

  // 4. newcomers come once a week, on the winter night (Saturday): as many as the village has room and morale for,
  // with food for three days, if nobody went hungry that night (before SETTLE_SATURDAY_FROM: the night after)
  const onSaturday = ev.at >= SETTLE_SATURDAY_FROM
  const settleNight = onSaturday ? winter : !winter && weekSeason(addDays(ev.date, -1)) === 'winter'
  if (settleNight && v.welcomed !== ev.date) {
    v.welcomed = ev.date
    const hungry = onSaturday ? short : v.hungryWinter === addDays(ev.date, -1)
    const n = hungry ? 0 : influx(v.population, popCap(v) - v.population, v.morale, GROW_MORALE)
    if (n > 0) {
      traced('Newcomers', () => welcome(s, v, ev.at, 'winter', n), () => [{ label: `${n} people`, value: `${TRAVEL_DAYS} days of food each` }])
      notes.push(`${n} newcomers settled`)
    } else {
      notes.push(hungry ? 'no newcomers: the village went hungry in winter' : popCap(v) - v.population < 1 ? 'no newcomers: the homes are full' : `no newcomers: morale is under ${GROW_MORALE}%`)
    }
  }

  // 4a. the wounded who are better go back to work
  if (v.wounded) { v.wounded = v.wounded.filter((w) => w.until > ev.at); if (!v.wounded.length) delete v.wounded }

  // 4b. troops at the palisade eat their own provisions; those left waiting too long give up
  for (const d of [...garrison(s, v)]) {
    if (d.status === 'waiting') {
      if (daysBetween(d.since.slice(0, 10), ev.date) >= WAIT_DAYS) sendHome(s, v, d, ev.at, 'gave up waiting at the gate', world)
    } else if (ev.at >= RAIDS_FROM) {
      // they head home while the food left still covers the road
      const from = s.villages[d.from]
      const road = from ? daysHome(s, world, v, from) : 1
      if (!eat(d) || nightsOf(d) <= road) sendHome(s, v, d, ev.at, nightsOf(d) > 0 ? 'had just enough food left for the road' : 'ate the last of their provisions', world)
    } else if (!eat(d) || nightsOf(d) < 1) sendHome(s, v, d, ev.at, 'ate the last of their provisions')
  }

  // 5. monsters adapt to nearby players and sometimes raid
  const villages = Object.values(s.villages)
  const scattered = new Set(campsOf(s).filter((c) => c.state.quietUntil && ev.at < c.state.quietUntil).map((c) => c.lair))
  // a nomad camp by a trading post, a ferry landing, a castle or the goal town is safe from raiders
  const shelter = v.nomad ? shelterOf(world, v) : null
  for (const lair of s.lairs) {
    if (lair.cleared || distance(lair, v) > (v.nomad ? CAMP_RAID_REACH : 7)) continue
    // from RAIDS_FROM a camp grows a little stronger every day it's left alone (CAMP_GROWTH a week), once a day
    if (ev.at >= RAIDS_FROM && !scattered.has(lair) && lair.kind !== 'dragon') {
      const st = ((s.camps ??= {})[s.lairs.indexOf(lair)] ??= { intel: 0, raids: 0 })
      if (st.grewOn !== ev.date) { st.grewOn = ev.date; lair.strength = round2(lair.strength * (1 + CAMP_GROWTH / 7)) }
    }
    // the camps keep to themselves in spring (from RAIDS_FROM), and a scattered camp is in no state to raid
    if (ev.at >= RAIDS_FROM && (weekSeason(ev.date) === 'spring' || scattered.has(lair))) continue
    if (shelter) continue
    const near = villages.filter((o) => distance(o, lair) <= 8)
    const target = 0.8 * (near.reduce((a, o) => a + power(o), 0) / Math.max(1, near.length))
    lair.strength = round2(Math.max(lair.strength, lair.strength + (target - lair.strength) * 0.1))
    const chance = raidChance(s, v, lair, ev.at, winter)
    if (rng() < chance) {
      // from RAIDS_FROM, orcs and goblins come in force: every able adult turns out to meet them (see defend)
      const camp = ev.at >= RAIDS_FROM && (lair.kind === 'orcs' || lair.kind === 'goblins') ? campsOf(s).find((c) => c.lair === lair) : undefined
      if (camp) {
        nightRaid(s, camp, v, p, ev.at)
        continue
      }
      const goods = Object.entries(v.goods).filter(([, n]) => (n ?? 0) >= 2)
      if (goods.length) {
        const [g, n] = goods[Math.floor(rng() * goods.length)]
        const lost = round2((n ?? 0) * 0.2)
        traced('Raided', () => addGoods(v, { [g]: -lost }), () => [{ label: `A ${lair.kind} band from a lair nearby`, value: 'took a fifth' }])
        log(s, ev.at, p.id, `${CHEEK.raid[lair.kind]} ${lost} ${g.replace('_', ' ')}.`, 'monster')
      }
    }
  }

  // 5b. the perfect-day streak (its bonus went into tonight's work above)
  if (ev.at >= CATCH_UP_FROM) keepNight(p, ev.date)
  p.taskStreak = streakAfter(p, d, ev.date, ev.at)

  // 6. habits -> slots (missing never removes a slot; Saturday misses are neutral; freezes pause)
  // (a day with no habit due leaves the streak as it is)
  const habitsWent = habitDay(p.habits, d.habitsDone, ev.date)
  if (!d.frozen && habitsWent !== 'none') {
    if (habitsWent === 'perfect') p.perfectStreak++
    else if (!winter) p.perfectStreak = 0
    if (p.perfectStreak >= PERFECT_DAYS_PER_SLOT && p.habitSlots < MAX_HABIT_SLOTS) {
      p.habitSlots++
      p.perfectStreak = 0
      log(s, ev.at, p.id, `A perfect week! ${P(p)} unlocked habit slot ${p.habitSlots}.`, 'good')
    }
  }

  // 6b. the weekly goal pays on Friday night; a peddler's offer runs out
  if (p.peddler && p.peddler.until < ev.date) delete p.peddler
  if (p.goal && weekday(ev.date) === GOAL_PAYDAY) traced('Weekly goal', () => weeklyGoal(s, p, v, ev, rngFor(s.worldSeed, 'goal', p.id, ev.date)))

  // 7. weekly bookkeeping
  if (weekday(ev.date) === 6) p.freezes = Math.max(p.freezes, 1) // fresh freeze for the new week
  if (weekday(ev.date) === 4 || weekday(ev.date) === 5) {
    const keeps = foodStock(v, true)
    const needWinter = people(v) * EAT
    v.winterForecast = keeps >= needWinter * 1.5 ? 'stocked' : keeps >= needWinter ? 'tight' : 'hungry'
  }

  // trees spread back each winter (felled ones were stumps until now)
  if (winter && ev.at >= TREES_FROM) { growWoods(s, world, ev.date); sprout(s, world, v, ev.date); winterWater(s, world, ev.date) }

  // 8. unspent tokens keep (before KEEP_TOKENS_FROM they expired at the end of
  // winter, and before the weekly rule a day after they were earned)
  if (ev.at < WEEKLY_TOKENS_FROM) p.tokens = p.tokens.filter((t) => t.date >= ev.date)
  else if (winter && ev.at < KEEP_TOKENS_FROM) p.tokens = []
  d.ticked = true
  p.lastTick = ev.date
  v.lastNight = { date: ev.date, at: ev.at, score, prod: round2(prod), sources: trace }

  const head = winter ? `❄️ Winter rest (${ev.date})` : `Night falls on ${ev.date}: score ${score}`
  log(s, ev.at, p.id, `${head}${notes.length ? ' — ' + notes.join('; ') : ''}.`, short ? 'bad' : 'info')
  return s
}

/** A night on vacation: the village stands still. Nothing is made, eaten or spoiled, morale stays where it was, no
 *  newcomers settle and no lambs are born, the camps leave it alone, and the streaks wait. The world goes on round
 *  it (trees grow back in winter), and the night's report stays the last one before the player left. */
function vacationNight(s: GameState, world: World, p: Player, v: Village, d: DayRecord, ev: Extract<GameEvent, { t: 'tick' }>) {
  const winter = weekSeason(ev.date) === 'winter'
  if (ev.at >= CATCH_UP_FROM) keepNight(p, ev.date)
  if (winter) {
    // no newcomers this winter (and none owed later)
    v.welcomed = ev.date
    if (ev.at >= TREES_FROM) { growWoods(s, world, ev.date); winterWater(s, world, ev.date) }
  }
  if (weekday(ev.date) === 6) p.freezes = Math.max(p.freezes, 1)
  d.ticked = true
  p.lastTick = ev.date
  log(s, ev.at, p.id, `🏖️ ${ev.date}: ${P(p)} is on vacation, and the village waits.`, 'info')
  return s
}

/** How many days of night starts a player keeps: enough for a week filled in late. */
const NIGHTS_KEPT = 8
function keepNight(p: Player, date: ISODate) {
  const n = (p.nights ??= {})
  n[date] = { taskStreak: p.taskStreak ?? 0, perfectStreak: p.perfectStreak, habitSlots: p.habitSlots }
  for (const k of Object.keys(n)) if (k <= addDays(date, -NIGHTS_KEPT)) delete n[k]
}

/** A night's score, as tick counts it: a Sabbath and a frozen day count as at least REST_SCORE. */
function nightScore(d: DayRecord, date: ISODate, at: string) {
  return isSabbath(date) && at >= SABBATH_FROM ? REST_SCORE : d.frozen ? Math.max(dayScore(d), REST_SCORE) : dayScore(d)
}

/** A past day was filled in (`before` is how it stood): work out again the nights from it to the last one, as they
 *  would have gone with the better day, and give the village the difference now:
 *  - the work: that night's (by its new score and habits) and, when it starts or keeps a perfect-day streak going,
 *    the bigger streak bonus of the perfect nights after it;
 *  - morale: the night pulls morale MORALE_PULL of the way to its target, and each night since pulls the difference
 *    back by as much again, so what's left of it today is added;
 *  - the perfect-day streak and the perfect habit days toward a new habit slot.
 *  The days after it are as they were; nothing is ever taken away. */
function amendNights(s: GameState, world: World, p: Player, before: DayRecord, at: string) {
  const v = s.villages[p.villageId]
  const date = before.date
  const after = p.days[date]
  const last = p.lastTick
  if (!v || !after || !last || last < date) return
  // a night that stood still stays as it was
  if (stillNight(p, before, date)) return
  const library = done(v).some((b) => b.type === 'library')
  const start = p.nights?.[date]
  // the nights from `date` to `last`, with day `date` as `first`: each one's work (as a multiple of a full day's)
  const run = (first: DayRecord) => {
    let ts = start?.taskStreak ?? 0, ps = start?.perfectStreak ?? 0, slots = start?.habitSlots ?? p.habitSlots
    const work: Record<ISODate, number> = {}
    const starts: Record<ISODate, NightStart> = {}
    for (let x = date; x <= last; x = addDays(x, 1)) {
      const d = x === date ? first : p.days[x]
      if (!d) continue
      starts[x] = { taskStreak: ts, perfectStreak: ps, habitSlots: slots }
      if (stillNight(p, d, x)) { work[x] = 0; continue }
      const winter = weekSeason(x) === 'winter'
      const score = nightScore(d, x, at)
      const rest = (isSabbath(x) && at >= SABBATH_FROM) || winter || d.frozen || lightDayDone(d)
      const streak = rest ? ts : dayScore(d) >= 100 ? ts + 1 : 0
      const bonus = dayScore(d) >= 100 && !d.frozen ? Math.min(STREAK_MAX, STREAK_STEP * streak) : 0
      const lib = library && d.habitsDone.some((h) => p.habits.find((y) => y.id === h)?.effect === 'library') ? 1.05 : 1
      work[x] = winter ? 0 : (0.15 + 0.85 * (score / 100)) * lib * (1 + bonus)
      ts = streak
      const went = habitDay(p.habits, d.habitsDone, x)
      if (!d.frozen && went !== 'none') {
        if (went === 'perfect') ps++
        else if (!winter) ps = 0
        if (ps >= PERFECT_DAYS_PER_SLOT && slots < MAX_HABIT_SLOTS) { slots++; ps = 0 }
      }
    }
    return { work, starts, ts, ps, slots }
  }
  const was = run(before), now = run(after)

  // the work
  const made: Goods = {}
  if (!v.trek) {
    for (const [x, k] of Object.entries(now.work)) {
      const more = k - (was.work[x] ?? 0)
      if (more <= 1e-9) continue
      for (const [g, n] of Object.entries(produce(s, world, v, p, p.days[x], x, more, at, undefined, undefined, undefined, true))) made[g as Good] = round2((made[g as Good] ?? 0) + (n ?? 0))
    }
  }
  // morale (whatever the day's food and buildings were, they're the same both ways)
  const target = (d: DayRecord) => moraleParts(v, p, d, nightScore(d, date, at), 0).reduce((a, x) => a + x.value, 0)
  const lift = (target(after) - target(before)) * MORALE_PULL * (1 - MORALE_PULL) ** daysBetween(date, last)
  const m0 = v.morale
  if (lift > 0) v.morale = cheer(v.morale + lift)
  // the streaks (by how much they change: the nights before CATCH_UP_FROM have no starts kept)
  if (now.ts !== was.ts) p.taskStreak = Math.max(0, (p.taskStreak ?? 0) + now.ts - was.ts)
  const slots = now.slots - was.slots
  if (slots > 0) {
    p.habitSlots = Math.min(MAX_HABIT_SLOTS, p.habitSlots + slots)
    p.perfectStreak = now.ps
    log(s, at, p.id, `A perfect week! ${P(p)} unlocked habit slot ${p.habitSlots}.`, 'good')
  } else if (now.ps !== was.ps) p.perfectStreak = Math.max(0, p.perfectStreak + now.ps - was.ps)
  if (start) for (const [x, n] of Object.entries(now.starts)) if (x > date && p.nights?.[x]) p.nights[x] = n

  const got = [
    Object.keys(made).length ? `the village made ${fmtGoods(made)} more` : '',
    v.morale > m0 ? `morale rose to ${Math.round(v.morale)}%` : '',
    now.ts > was.ts ? `${p.taskStreak} perfect days in a row` : '',
  ].filter(Boolean)
  if (got.length || dayScore(after) > dayScore(before)) log(s, at, p.id, `${P(p)} filled in ${date}${got.length ? `: ${got.join(', ')}` : ''}.`, 'good')
}

/** Dates that need a tick event, oldest first (never today). */
export function pendingTicks(p: Player, today: ISODate, joined: ISODate): ISODate[] {
  const out: ISODate[] = []
  let d = p.lastTick ? addDays(p.lastTick, 1) : joined
  let guard = 0
  while (d < today && guard++ < 60) {
    out.push(d)
    d = addDays(d, 1)
  }
  return out
}

export function habitPreset(id: string) {
  return HABIT_PRESETS.find((h) => h.id === id)
}
