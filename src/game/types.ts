import type { Role } from '../world/types'
import type { DungeonKind } from './deposits'
import type { Detachment } from './garrison'
import type { ActionKind, BuildingId, Good, Goods, HabitEffect, TaskSize } from './data'

export type TaskStatus = 'none' | 'half' | 'full'
export type ISODate = string // YYYY-MM-DD in the player's own day (shifted by resetHour)

export interface Slot {
  size: TaskSize
  status: TaskStatus
  /** planned off (a day off, a lighter day, a sick day): not done, but morale counts it as half done (see offPoints) */
  off?: true
}

export interface DayRecord {
  date: ISODate
  slots: Slot[]
  habitsDone: string[]
  /** running totals for habits with a daily goal (e.g. water: { water: 5 }) */
  amounts?: Record<string, number>
  frozen: boolean
  ticked: boolean
  /** the player called in sick that morning: the tasks not yet done were taken off */
  sick?: true
}

export interface Token {
  id: string
  size: TaskSize
  /** 1 = full, 0.5 = half-credit (weaker / half-built result) */
  strength: number
  date: ISODate
  slot: number
}

export interface Habit {
  id: string
  name: string
  effect: HabitEffect
  /** a daily amount to reach (water: 8 cups); reaching it ticks the habit */
  goal?: { target: number; unit: string }
  /** the weekdays it's due (0 = Sunday); unset: every day */
  days?: number[]
}

/** The weekly goal: what, how many days a week, and the days it was done lately (see goals.ts). A village's own,
 *  in its world only (habits are the person's, in every world). */
export interface WeekGoal {
  kind: import('./goals').GoalKind
  target: number
  done: ISODate[]
}

/** A person's task list: the part of a player that is theirs in every world they play (see src/server/ledger.ts).
 *  Each world keeps its own record of which nights it has worked out (DayRecord.ticked) and what follows from them. */
export interface Ledger {
  days: Record<ISODate, Omit<DayRecord, 'ticked'>>
  habits: Habit[]
  habitSlots: number
  freezes: number
  tokens: Token[]
  resetHour: number
  resetChangedAt: string | null
  tz: number
  /** the person's vacations (see Player.vacations) */
  vacations?: Vacation[]
}

/** A vacation: from the day the player went away to the day they came back (unset while they're still away).
 *  Its nights stand still (see stillNight in reducer.ts). */
export interface Vacation {
  from: ISODate
  until?: ISODate
}

export interface Player {
  id: string
  name: string
  villageId: string
  /** hour (0-23) when this player's day rolls over; changeable ~weekly */
  resetHour: number
  resetChangedAt: string | null
  tz: number // minutes offset from UTC, as reported by the client
  habits: Habit[]
  habitSlots: number
  perfectStreak: number
  /** perfect task days in a row (all of the day's tasks done): each one adds STREAK_STEP to the night's work, up to STREAK_MAX.
   *  Saturdays and frozen days leave it as it is. Unset is 0. */
  taskStreak?: number
  freezes: number
  days: Record<ISODate, DayRecord>
  tokens: Token[]
  lastTick: ISODate | null
  /** the player's first day (missing for players who joined before it was kept) */
  joined?: ISODate
  /** their own colours (#rrggbb) for the border round their land and their villagers' shirts; unset = the default */
  colors?: { border?: string; meeple?: string }
  /** the streaks as each recent night began (this world's own), so a day filled in later can be worked out again
   *  (see amendNights); kept for NIGHTS_KEPT days. Unset for nights before CATCH_UP_FROM. */
  nights?: Record<ISODate, NightStart>
  /** vacations, the newest last (one without `until` is going on now); kept a fortnight after they end, so a day
   *  filled in later knows its night stood still. Part of the person's ledger, so the same in every world. */
  vacations?: Vacation[]
  /** the weekly goal: this world's own (not part of the person's ledger), paid on Friday night */
  goal?: WeekGoal
  /** weeks in a row this world paid a met writing goal (rarer trinkets) */
  goalWeeks?: number
  /** a peddler's offer, from a met family goal: carry a greeting and up to `lb` of goods to any village until `until` */
  peddler?: { lb: number; until: ISODate }
}

/** A player's streaks as a night began. */
export interface NightStart {
  taskStreak: number
  perfectStreak: number
  habitSlots: number
}

export interface Building {
  id: string
  type: BuildingId
  col: number
  row: number
  /** 0..1 construction progress; half tokens build half */
  progress: number
  /** mines: how many levels deep the shaft goes (1 if not set) */
  depth?: number
  /** a nomad world's mine: big tasks put toward sinking it to the next level (see NOMAD_MAX_DEPTH) */
  sinking?: number
  /** a stable: the oxen and donkeys it keeps (its crew: a hand to every PER_STABLE_HAND; see settleStables) */
  keeps?: number
  /** a mine's mushroom beds in its worked-out first level (one more worker), and whether its ore is all dug */
  beds?: boolean
  workedOut?: boolean
  /** its level, for buildings that can be improved (unset: 1), and big tasks put toward the next one */
  level?: number
  improving?: number
  /** mines and quarries: the hex whose deposit it works, when that's the mountain next to it (unset: its own hex) */
  dig?: number
  /** workshops with several recipes: what it's been ordered to make */
  order?: string
  /** fields: how much of this year's crop was sown (0..1; unset counts as sown, see shift) */
  sown?: number
  /** fields: how much of this year's sowing went in under the rain habit (0..sown; it comes up RAIN_BONUS more); reset with `sown` each winter */
  sownWet?: number
  /** pens: the flock, head by age (index 0 = this year's lambs); unset is the starting flock (see herds.ts) */
  herd?: number[]
  /** a nomad world's old mine, opened again (it cost REOPEN_COST, so pulling it down gives back half of that) */
  reopened?: true
  /** a workshop wagon's fitting (the trade it works at), if one is installed */
  fitting?: import('./data').Fitting
  /** the day (the builder's) it was finished: a crop gives nothing that night (unset for older buildings) */
  builtOn?: ISODate
  /** what its walls were built of, when not as listed (see costIn) */
  material?: import('./data').Wall
  /** a nomad camp's building kept to the camp itself: other camps can't put their people in it. Built from SHARE_FROM,
   *  a building starts closed until its owner opens it; older ones were open, and stay so (unset: open) */
  closed?: true
}

/** A standing shipment: `goods` (as much of them as there is) to `to` every week on `day` (0 = Sunday), with one
 *  person and provisions packed from the stores, without an action, while a road connects the villages. */
export interface TradeRoute {
  id: string
  to: string
  goods: Goods
  day: number
}

export interface Village {
  id: string
  playerId: string
  name: string
  /** villages founded before ROLELESS_FROM had a role; it no longer does anything */
  role?: Role
  col: number
  row: number
  population: number
  morale: number
  goods: Goods
  buildings: Building[]
  /** extra territory centres (outposts) */
  outposts: { col: number; row: number }[]
  roads: number[]
  /** people away on neighbours' walls: still the village's, but not at home to work or eat */
  away?: number
  /** people wounded in a fight: at home (they eat) but not fit to work until they're better */
  wounded?: { n: number; until: string }[]
  /** false: the player assigns workers by hand (jobs); otherwise the village manages them */
  autoJobs?: boolean
  /** workers by building id, when assigned by hand */
  jobs?: Record<string, number>
  /** when its ox carts are back from a caravan sent without a task */
  oxenBack?: string
  /** the share of its dogs that ate last night (unset: all of them; see feedDogs) */
  dogsFed?: number
  /** donkeys and ox carts out with caravans, until they're home (see dispatchCaravan) */
  led?: { donkeys: number; carts: number; until: string }[]
  /** a nomad camp's carts (and store wagons) away with caravans, until they're home (see cover.ts) */
  cartsOut?: { n: number; wagons?: number; until: string }[]
  /** standing trade routes: a caravan that sets out by itself each week (see runRoutes) */
  routes?: TradeRoute[]
  /** the last winter saplings came up on their own around it */
  sprouted?: ISODate
  /** road hexes laid with stone (see caravanCarry) */
  paved?: number[]
  /** the road planner: dirt-road hexes in the order the team digs them (first is next) */
  roadPlan?: number[]
  /** people on the road team, and how much of the hex they are on is done (0..1), as of `roadAt` */
  roadCrew?: number
  roadDone?: number
  roadAt?: string
  /** the city: hexes laid with cobblestone, the village's own first (see city.ts) */
  city?: number[]
  /** homes built in the city, where each stands (ground px from the village hex's centre) */
  homes?: Home[]
  /** the square is laid out in the city (a well here, ground px from the village hex's centre, and `start` homes)
   *  instead of the fixed picture of three town houses on the village hex */
  starter?: { x: number; y: number; /** the open square round the well, ground px (nothing is built nearer) */ square?: number }
  /** the newest groups of immigrants (see immigrants.ts), shown to the player as a note */
  arrivals?: Arrival[]
  /** notices the player has had on any device (see the 'seen' event): arrival ids and `night:<date>` */
  seen?: string[]
  /** the winter whose newcomers have already come */
  welcomed?: ISODate
  /** when the village was founded (unset for villages founded before it was kept: see foundedAt) */
  foundedAt?: string
  /** new villages this one has sent a welcoming caravan to (one each) */
  greeted?: string[]
  /** the last winter night the village went hungry (no newcomers that night) */
  hungryWinter?: ISODate
  /** last night's work, step by step, shown to the player in the morning (see tick) */
  lastNight?: NightReport
  /** old save: tools the village had made (now goods in the stores: see stockTools) */
  tools?: string[]

  /** (one time) given linseed for its flax fields when seed began to be kept */
  flaxSeed?: true
  /** what the player would like from other villages, and what they have to spare (their trade wishes, for the party to see) */
  wants?: Good[]
  surplus?: Good[]
  /** a wagon train in a nomad world (see nomad.ts): its centre (col, row) is the hearth wagon */
  nomad?: true
  /** a nomad camp: the hexes it can work, a 6-hour walk from its hearth wagon (see setWork in reducer.ts); unset while it
   *  rolls, and in states saved before work areas were kept (then it works within CAMP_RADIUS) */
  work?: number[]
  /** a nomad camp that has set out at least once: its work area is MOVED_WORK of what its founding camp had */
  moved?: true
  /** a nomad camp: where the player wants goods put each night (cover.ts, stow), each list in the order they get room;
   *  goods not listed are put away by the usual rule */
  stowing?: import('./cover').StowPlan
  /** the train on the road to a new camp */
  trek?: import('./nomad').Trek
  /** a nomad camp: the places it has listened to the gossip at today, and the rumours it has heard (newest last) */
  heard?: { date: ISODate; places: number[] }
  rumours?: { at: string; text: string; col: number; row: number; place: string }[]
  /** a nomad camp: hexes it knows of only from the gossip it heard (its own: other players don't see them), drawn
   *  under a haze on its map until someone sees them */
  rumoured?: number[]
  /** a nomad camp's own seagoing ships moored offshore (where it last landed with each) */
  moored?: { col: number; row: number }[]
  /** when it got into the camp it's in */
  campedAt?: string
  /** the last night its oxen went hungry (they pull slower the next day: see graze.ts) */
  weakOxen?: ISODate

  /** has had its first spare clothes and shoes (see clothes.ts: CLOTHES_FROM) */
  clothed?: true
  /** the villages that sent it aid on its sick day (their ids), and which day that was */
  aided?: { date: ISODate; from: string[] }

  planted: { cell: number; date: ISODate }[]
  /** hexes whose trees were felled */
  cleared: number[]
  winterForecast: 'stocked' | 'tight' | 'hungry'
  /** today's barters with the merchants: what was bought from each (see game/market) */
  trade?: { date: ISODate; took: Partial<Record<import('./market').MerchantKind, Goods>>; got?: Partial<Record<import('./market').MerchantKind, Goods>> }
}

/** One line of a night's breakdown: a building's shift (or the village eating, or food spoiling), what it
 *  changed, and the steps that got there. */
export interface Factor { label: string; value: string }
export interface Source { label: string; delta: Goods; factors: Factor[]; makes?: Good[]; type?: BuildingId; /** the building, for a building's line */ id?: string }
/** What a night did, kept for the morning report. */
export interface NightReport { date: ISODate; at: string; score: number; prod: number; sources: Source[] }

/** A group of newcomers, kept as a note: who came, from where, and what they brought. */
export interface Arrival {
  id: string
  at: string
  /** 'update': the one-time update counting people one by one; 'winter': the spring influx */
  kind: 'update' | 'winter' | 'food' | 'orcs'
  people: number
  /** where they came from ("a farming valley") */
  from: string
  /** what they carried: three days of food */
  goods: Goods
  /** 'orcs': the villages raided lately, and the camp nearest this one */
  raided?: { village: string; at: string; took: string }[]
  camp?: { name: string; col: number; row: number; hexes: number }
}

/** A home in the city: a cottage or a town house, with the sprite it's drawn with and where it stands. */
export interface Home {
  kind: 'cottage' | 'townhouse' | 'barn'
  /** sprite on the house sheet, e.g. 'c_M_thatch_x_1', 't_tile_y_0' or 'b_thatch' */
  key: string
  /** ground position of its centre, in px from the village hex's centre (screen y is y * 0.5774) */
  x: number
  y: number
  /** which wall the door is on: the front faces the viewer */
  side: 'front' | 'back'
  /** one of the square's starting buildings: part of the picture, housing no one beyond the square's own 30 */
  start?: boolean
}

export interface Caravan {
  id: string
  from: string
  to: string
  goods: Goods
  departAt: string
  arriveAt: string
  /** people who went with it, and when they're home again (there and back) */
  crew?: number
  homeAt?: string
  /** on arrival: the two villages' names, kept in case one is later abandoned */
  fromName?: string
  toName?: string
  /** what it can carry (lb), for the goods its hosts send home with it (older caravans: worked out from its crew) */
  cap?: number
  /** goods the village it's going to sends back with its crew, free: delivered home when the crew gets back */
  back?: Goods
  /** a peddler carrying it (no crew): the greeting it brings (an index into GREETINGS) */
  peddler?: { greeting: number }
}

export interface LairState {
  col: number
  row: number
  kind: 'goblins' | 'orcs' | 'trolls' | 'dragon'
  strength: number
  cleared: boolean
}

export interface LogEntry {
  at: string
  playerId: string | null
  text: string
  kind: 'info' | 'good' | 'bad' | 'monster'
}

/** A page of a nomad world's party log (see hasPartyLog): written by one player, read by all. */
export interface JournalEntry {
  id: string
  at: string
  playerId: string
  /** who wrote it, as they were called then (the log shows their name now, if they are still about) */
  name: string
  title?: string
  text: string
  /** where the writer says they were ("the ford below the old mine"); if they left it blank, where the train was:
   *  camped or on the road, and on which island */
  where?: string
}

export interface GameState {
  /** people are counted one by one (a world made before CITY_FROM counted households of five, and is converted once) */
  headsScaled?: boolean
  /** cheese is counted in rations (see convertCheese) */
  cheeseRations?: boolean
  /** every village that could has had its square laid out in its city (see placeStarters) */
  startersPlaced?: boolean
  /** every village that could has had its well moved to the corner of its first three cobbled hexes (see moveWells) */
  wellsMoved?: boolean
  /** morale is a percentage (see moralePercent) */
  moralePercent?: boolean
  /** stables' mules and carts became donkeys and oxen (see giveLivestock) */
  livestock?: boolean
  /** the fingerprint of the rules the game server that saved this state ran (scripts/rules.mjs, src/game/rules.ts) */
  rules?: string
  /** hexes raised or lowered so a city's square stands on one level: hex -> level (see levelWorld) */
  levelled?: Record<number, number>
  /** stone deposits turned to coal seams, once (see seamCoal): applied to the world with levelWorld */
  coal?: number[]
  /** deposits set on a hex by hand, by hex (a game master's change to one world's map, written straight into its
   *  state): applied to the world with levelWorld, and their amounts read by reserveAt */
  placed?: Record<number, import('./deposits').Placed>
  /** dirt road dug so far on each hex being dug (0..1), shared by every road team digging it (see digRoads) */
  roadWork?: Record<number, number>
  /** what's known and what's happened at each monster camp, by index into `lairs` (see camps.ts) */
  camps?: Record<number, import('./camps').CampState>
  /** the orc warning has gone out to every village (see warnOfOrcs) */
  orcWarning?: boolean
  /** the food update's gift of grain has been handed out (see FOOD_UPDATE_FROM) */
  foodUpdate?: boolean
  worldSeed: string
  seasonStart: ISODate
  players: Record<string, Player>
  villages: Record<string, Village>
  caravans: Caravan[]
  /** the latest caravans to arrive (newest last), for the world's caravan page */
  arrived?: Caravan[]
  lairs: LairState[]
  /** hexes any player has seen: fog of war is shared by the whole world */
  revealed: number[]
  /** old states only: hexes known from gossip, shared by everyone (before 2026-12-09). Now each camp keeps its own
   *  (Village.rumoured); upgradeState hands these out and deletes them (see shareRumours in reducer.ts) */
  rumoured?: number[]
  log: LogEntry[]
  /** the party log's pages, oldest first (worlds with a party log only) */
  journal?: JournalEntry[]
  /** count of applied events (for sync) */
  version: number
  /** the merchants' purse has been handed out (see PURSE_FROM) */
  purses?: boolean
  /** ore and stone taken from each hex (see game/deposits) */
  dug?: Record<number, number>
  /** game left on each hunted hex, as of a day (it comes back slowly) */
  hunted?: Record<number, { left: number; date: ISODate }>
  /** clay dug by hand from river and marsh hexes (see clayAt) */
  clayDug?: Record<number, number>
  /** wells dug, by hex (see water.ts) */
  wells?: Record<number, true>
  /** dug-out clay pits that rain has filled: ponds, by hex, with the winter they filled */
  ponds?: Record<number, ISODate>
  /** villages short of workers for their buildings have been given the people (and a house) */
  staffGiven?: boolean
  /** the copper, iron and silver mines have been renamed to Mines (see mergeMines) */
  minesMerged?: boolean
  /** the coke ovens standing have become charcoal kilns at level 2, baking coke (see mergeCokeOvens) */
  cokeMerged?: boolean
  /** the old tool flags have been turned into tool goods (see stockTools) */
  toolsStocked?: boolean
  /** the scout camps have been pulled down and refunded (see removeScoutCamps) */
  scoutsGone?: boolean
  /** the free wells for herds that had no water have been handed out */
  wellsGiven?: boolean
  /** the last winter riverbanks, marshes and springs filled with clay again */
  clayRenewed?: ISODate
  /** troops lent to each village's palisade, by host village (see garrison.ts) */
  garrisons?: Record<string, Detachment[]>
  /** strongholds besieged, by hex: what's left of them (see strongholds.ts) */
  sieges?: Record<number, { strength: number; fallen?: string; by?: string }>
  /** caravan crews walking home after delivering: back to work when they arrive */
  homeward?: { village: string; crew: number; at: string; /** what they carry home (soldiers: their gear and the food left) */ goods?: Goods; /** a caravan crew: the village they delivered to (so home can be told) */ from?: string }[]
  /** dungeons broken into by a mine's shaft, by hex (see deposits.ts) */
  dungeons?: Record<number, { kind: DungeonKind; villageId: string; raids: number; strength: number; found: string }>
  /** hexes whose trees have been felled or planted, tree by tree (see TREES_FROM) */
  woods?: Record<number, Stand>
  /** a nomad world: when each player's train reached the goal town, and when the last of them did */
  reached?: Record<string, string>
  won?: string
  /** a nomad world: what the trains have given towards each ship crossing, by ferry index (see SHIP_COST) */
  ships?: Record<number, Goods>
  /** a nomad world: sheep each band of herders has sold, by place index (see HERD_SPARE) */
  herdsSold?: Record<number, number>
  /** a nomad world: how much grass each grazed or mown hex had left, as of a day (see graze.ts) */
  grazed?: Record<number, { left: number; date: ISODate }>
}

/** The trees on one hex. Felling turns one tree into a stump; each winter the
 *  standing trees double, up to the hex's original number, and saplings grow
 *  into trees. A hex whose last tree is felled is open land for good. */
export interface Stand {
  /** standing trees */
  n: number
  /** saplings (planted), which become trees at winter */
  young: number
  /** the most trees this hex holds */
  max: number
  kind: 'oak' | 'pine'
  /** the day of the last felling or planting, and the last winter that grew it */
  since: ISODate
  grew?: ISODate
}

// ------------------------------------------------------------------ events

interface Base {
  id: string; at: string; playerId: string
  /** set by the game server: the fingerprint of the rules it applied this with (see GameState.rules) */
  rules?: string
}

export type GameEvent =
  | (Base & { t: 'join'; name: string; role?: Role; site: { col: number; row: number }; resetHour: number; tz: number })
  | (Base & { t: 'progress'; date: ISODate; slot: number; status: TaskStatus })
  | (Base & { t: 'habit'; date: ISODate; habitId: string; done: boolean })
  | (Base & { t: 'habitAdd'; habit: Habit })
  | (Base & { t: 'habitRemove'; habitId: string })
  /** rename a habit, or pick the weekdays it's due (null: every day) */
  | (Base & { t: 'habitEdit'; habitId: string; name?: string; days?: number[] | null })
  /** pick the weekly goal and how many days a week (kind null: no goal) */
  | (Base & { t: 'goal'; kind: import('./goals').GoalKind | null; target?: number })
  /** the weekly goal done (or not) on a day */
  | (Base & { t: 'goalTick'; date: ISODate; done: boolean })
  /** a peddler's offer taken up: a greeting and goods to a village, free */
  | (Base & { t: 'peddler'; to: string; goods: Goods; greeting: number })
  /** set a habit's daily target and unit */
  | (Base & { t: 'habitGoal'; habitId: string; target: number; unit: string })
  /** log progress toward a habit's daily goal (negative to correct a mistake) */
  | (Base & { t: 'drink'; date: ISODate; habitId: string; amount: number })
  | (Base & { t: 'freeze'; date: ISODate })
  /** a day's slots planned off (exactly these: the rest are on). A day ahead, any time before it starts; today only
   *  as a sick day, in the morning */
  | (Base & { t: 'dayoff'; date: ISODate; off: number[]; sick?: boolean })
  /** send food, fuel, clothes or shoes to a village calling for aid (its player is sick today): free, and there at once */
  | (Base & { t: 'aid'; to: string; goods: Goods })
  /** set up a standing trade route (`route`), or stop one (`remove`, its id) */
  | (Base & { t: 'route'; route?: { to: string; goods: Goods; day: number }; remove?: string })
  /** go on vacation (`on`) or come back from it; `date` is the player's today. A parent or world admin can do it for
   *  them (`by`, stamped by the server), and date a vacation back to `from` (up to VACATION_BACK days ago): the nights
   *  already worked out stay as they went, but the days count as days away. */
  | (Base & { t: 'vacation'; on: boolean; date: ISODate; from?: ISODate; by?: 'parent' | 'admin' })
  | (Base & { t: 'act'; tokenId: string; /** a second half-done token, merged with the first into a whole action */ tokenId2?: string; action: ActionKind; col: number; row: number; building?: BuildingId; to?: string; goods?: Goods; /** troops sent to a neighbour's palisade, or marching on a raid */ troops?: number; /** how a raid goes about it */ strategy?: import('./battle').Strategy; /** a caravan's people, and the food they take for the road */ crew?: number; food?: Goods; /** a nomad camp's store wagons its caravan takes (a driver each, their own yoke of oxen) */ wagons?: number; /** a welcoming caravan to a new village: no action needed (see welcomeOpen) */ welcome?: boolean; /** a home built in the city (for an upgrade, the town house that replaces the cottage at `replace`) */ home?: Home; replace?: number; /** what to build it of (walls of wood, stone or brick), when not as listed */ material?: import('./data').Wall; /** refit: the fitting to install in a workshop wagon (none: take its fitting out) */ fitting?: import('./data').Fitting })
  | (Base & { t: 'tick'; date: ISODate })
  | (Base & { t: 'resetHour'; hour: number })
  /** change the player's display name (themselves, or a guardian for them) */
  | (Base & { t: 'rename'; name: string })
  /** the road planner: the hexes to dig, in order of priority, and/or how many people are on the team */
  /** the server's hourly nudge: road teams dig up to this moment (digRoads runs on every event; this one only carries the time) */
  | (Base & { t: 'roads' })
  | (Base & { t: 'roadplan'; plan?: { col: number; row: number }[]; crew?: number })
  /** pick the colours of the player's borders and villagers (null puts the default back; a missing key is left alone) */
  | (Base & { t: 'colors'; border?: string | null; meeple?: string | null })
  /** the player has had these notices (arrival ids, `night:<date>` for a morning report), on any device */
  | (Base & { t: 'seen'; ids: string[] })
  /** barter with a merchant calling at the village today (game/market) */
  | (Base & { t: 'barter'; merchant: import('./market').MerchantKind; give: Goods; take: Goods })
  /** give up this village entirely; the player can found a new one */
  | (Base & { t: 'abandon'; /** the account was deleted: forget the player's name too (see abandon) */ forget?: boolean })
  /** who works where: the village decides (auto), or the player assigns by building id */
  | (Base & { t: 'jobs'; auto: boolean; jobs?: Record<string, number> })
  /** tell a workshop with several recipes which to make */
  | (Base & { t: 'order'; building: string; recipe: string })
  /** (old logs only: tools were made once with an action; they are goods in the stores now, see TOOLS) */
  | (Base & { t: 'equip'; tool: string })
  /** split a whole action into smaller ones: big → medium + small, medium → two small (never the other way).
   *  With `tokenId2`, the whole action is two half-done tasks of the same size, merged as when spending them. */
  | (Base & { t: 'split'; tokenId: string; tokenId2?: string })
  /** a palisade's host takes in troops waiting at the gate, or sends them home */
  | (Base & { t: 'garrison'; detachment: string; accept: boolean })
  /** load goods onto a neighbour's caravan on its way to you, for its crew to carry home to them (free: no action) */
  | (Base & { t: 'sendBack'; caravan: string; goods: Goods })
  /** what the player would like from other villages, and what they can spare (free; replaces both lists) */
  | (Base & { t: 'wishes'; wants: Good[]; surplus: Good[] })
  /** the person's task list (one for all their worlds, see src/server/ledger.ts), set on their village here by the
   *  game server: their days' tasks and habits, their habits, freezes and unspent actions */
  | (Base & { t: 'ledger'; ledger: Ledger; why?: string })
  /** a nomad camp: leave goods behind (free), when the wagons can't carry them all */
  | (Base & { t: 'dump'; goods: Goods })
  /** a nomad camp: where its goods go each night (cover.ts); an empty plan puts everything back to the usual rule */
  | (Base & { t: 'stowing'; plan: import('./cover').StowPlan })
  /** a nomad camp: listen to the gossip at an NPC place within reach (free, once a day at each) */
  | (Base & { t: 'gossip'; place: number })
  /** a nomad camp: give goods towards the ship at a slipway (free) */
  | (Base & { t: 'contribute'; ferry: number; goods: Goods })
  /** a nomad camp: stop the train where it is and make camp there (free) */
  | (Base & { t: 'halt' })
  /** a nomad camp: move one of its wagons (or flocks) to another hex of the camp (free) */
  | (Base & { t: 'wagon'; building: string; col: number; row: number })
  /** a nomad camp opens one of its buildings to other camps' workers, or keeps it to itself (free) */
  | (Base & { t: 'share'; building: string; open: boolean })
  /** write a page in the party log (free; worlds with one only) */
  | (Base & { t: 'journal'; title?: string; where?: string; text: string })
  /** tear one of your own pages out of the party log */
  | (Base & { t: 'unjournal'; entry: string })
