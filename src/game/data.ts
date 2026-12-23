/** Static game data: goods, buildings, actions, habits.
 *  Mirrors the Bookstacks "Economy, Roles and Resources" build ladders. */
import type { WeekSeason } from './calendar'
import type { Resource, Role, Terrain } from '../world/types'

export const GOODS = [
  // raw (also world resources)
  'grain', 'fish', 'timber', 'stone', 'clay', 'tin', 'wool', 'berries', 'herbs', 'salt', 'game', 'peat', 'rice', 'milk',
  // cut and dried grass: what a nomad camp's oxen and sheep eat in winter, when snow covers the pasture
  'hay',
  // garden produce, one for each growing season
  'worts', 'turnips',
  // ores (copper_ore is malachite, iron_ore hematite, silver_ore galena: the ids predate the minerals)
  'copper_ore', 'chalcopyrite', 'limonite', 'iron_ore', 'magnetite', 'silver_ore',
  // processed
  'bread', 'smoked_fish', 'cheese', 'cured_meat', 'bricks', 'charcoal', 'coal', 'coke', 'planks', 'leather', 'cloth',
  // what immigrants carry on the road (see immigrants.ts)
  'biscuit', 'dried_peas', 'honey',
  // grown on beds in a mine's worked-out first level, and dried: light, and it keeps (see MUSHROOMS)
  'dried_mushrooms',
  // marble from a quarry's deep levels, and the mason's dressed stone and marble slabs (finer walls: see WALL_WORTH)
  'marble', 'ashlar', 'marble_slab',
  // iron is wrought iron (forged: tools, barrels, carts); pig iron is cast iron (poured: pots, stoves, shot), and steel's feed
  'copper', 'iron', 'pig_iron', 'bronze', 'steel', 'silver',
  // kit soldiers carry into a fight (made at the smithy and the outfitter; ladders and rams are carried along)
  'spear', 'sword', 'bow', 'shield', 'helmet', 'jerkin', 'mail', 'ladder',
  // a tool the smithy forges, for a village to fit out its farmers with (see TOOLS); it trades like any good
  'scythe', 'fishing_spear', 'boat', 'hunting_bow', 'mine_cart', 'ploughshare', 'pot', 'stove', 'anvil',
  // a part: the smithy forges barrels, the gunsmith makes them into muskets
  'musket_barrel',
  // lead (from galena, beside the silver) cast into musket shot; pitch (pine tar) that caulks boats and ships
  'lead', 'shot', 'pitch',
  // powder and siege
  'saltpetre', 'sulfur', 'gunpowder', 'cannonballs', 'musket', 'cannon', 'ram', 'siege_tower',
  // loot
  'relic', 'dragon_scale',
  // trophies: only from raiding monster camps (each camp has its own); merchants pay well, none sells them
  'tusk_ivory', 'warg_pelt', 'war_banner', 'black_iron', 'amber', 'chieftain_torc', 'war_horn', 'troll_pearl', 'goblin_gold',
  // trinkets: left by travellers from far off, drawn by a village's fame (the writing goal, see goals.ts)
  'glass_beads', 'silk_scarf', 'spice_box', 'porcelain_cup', 'jade_figure', 'astrolabe',
  // rough gems, from deep mines (a nomad world's): light and dear, for the jeweller one day
  'gem',
  // live sheep, bought from herders: they go straight into a sheep pen's flock
  'sheep',
  // donkeys: pack animals bought from herders, kept in a stable; they carry a caravan's loads (see livestock.ts)
  'donkey',
  // dogs: hounds at the hunting lodges, sheepdogs at the pens, watchdogs against goblins (see livestock.ts)
  'dog',
  // a seagoing ship from a shipyard (a nomad world's): it carries a wagon train over one of the first two seas
  'sea_ship',
  // a nomad world's wagon parts and draught oxen (two to a wagon), and the fittings a workshop wagon takes
  'wheel', 'ox', 'forge_kit', 'loom', 'workbench', 'smoking_rack', 'field_oven',
  // a tent: pitched round a living wagon (or the hearth wagon) when the train makes camp, it sleeps four
  'tent',
  // flax, pulled in autumn and retted: the weaver spins and weaves it into linen (cloth); linseed, its seed, sows the
  // next flax crop
  'flax', 'linen', 'linseed',
  // barley and maize, the grains a nomad world's islands have besides wheat ('grain' is wheat: a kept id), each its
  // own seed: maize from the settled island, barley from the marches
  'barley', 'maize',
  // flour, ground from each grain at home or at a mill (it keeps); bread baked from each (it goes stale); querns, hand
  // mills for grinding at home (see QUERNS). 'flour' is wheat flour and 'bread' wheat bread (kept ids)
  'flour', 'barley_flour', 'cornmeal', 'barley_bread', 'cornbread', 'quern',
  // what people wear out (see clothes.ts): a set of clothes (linen and wool, from cloth) and a pair of shoes (leather),
  // both from the tailor
  'clothes', 'shoes',
] as const
export type Good = (typeof GOODS)[number]
export type Goods = Partial<Record<Good, number>>
/** What soldiers carry into a fight (see battle.ts and the quartermaster in camps.ts). */
export const KIT: Good[] = ['sword', 'spear', 'bow', 'shield', 'helmet', 'mail', 'jerkin', 'ladder', 'ram']
/** A count of a piece of kit, in words: "6 spears", "1 mail shirt". */
export const kitCount = (g: Good, n: number) => `${n} ${n === 1 ? GOOD_LABEL[g].toLowerCase() : KIT_PLURAL[g] ?? `${GOOD_LABEL[g].toLowerCase()}s`}`
const KIT_PLURAL: Partial<Record<Good, string>> = { jerkin: 'leather jerkins', mail: 'mail shirts', ladder: 'scaling ladders', ram: 'battering rams' }

export const GOOD_LABEL: Record<Good, string> = {
  grain: 'Wheat', barley: 'Barley', maize: 'Maize', fish: 'Fish', timber: 'Timber', peat: 'Peat', hay: 'Hay', rice: 'Wild rice', milk: 'Milk', stone: 'Stone', clay: 'Clay', tin: 'Tin',
  wool: 'Wool', berries: 'Berries', herbs: 'Herbs', salt: 'Salt', game: 'Game', worts: 'Worts', turnips: 'Turnips',
  copper_ore: 'Malachite', chalcopyrite: 'Chalcopyrite', limonite: 'Limonite', iron_ore: 'Hematite', magnetite: 'Magnetite', silver_ore: 'Galena', silver: 'Silver', bread: 'Bread', smoked_fish: 'Smoked fish',
  cured_meat: 'Cured meat', biscuit: 'Biscuit', dried_peas: 'Dried peas', honey: 'Honey', dried_mushrooms: 'Dried mushrooms', marble: 'Marble', ashlar: 'Dressed stone', marble_slab: 'Marble slabs',
  cheese: 'Cheese', bricks: 'Bricks', charcoal: 'Charcoal', coal: 'Coal', coke: 'Coke', planks: 'Planks', leather: 'Leather',
  cloth: 'Woollen cloth', flax: 'Flax', linen: 'Linen', linseed: 'Linseed', flour: 'Wheat flour', barley_flour: 'Barley flour', cornmeal: 'Cornmeal', barley_bread: 'Barley bread', cornbread: 'Cornbread', quern: 'Quern', clothes: 'Clothes', shoes: 'Shoes', copper: 'Copper', iron: 'Iron', pig_iron: 'Pig iron', bronze: 'Bronze', steel: 'Steel',
  relic: 'Relic', dragon_scale: 'Dragon scale',
  tusk_ivory: 'Tusk ivory', warg_pelt: 'Warg pelt', war_banner: 'Orc war banner', black_iron: 'Orc black iron', amber: 'Amber',
  chieftain_torc: "Chieftain's torc", war_horn: 'Bronze war horn', troll_pearl: 'Troll pearl', goblin_gold: 'Goblin gold',
  glass_beads: 'String of glass beads', silk_scarf: 'Silk scarf', spice_box: 'Box of spices', porcelain_cup: 'Porcelain cup', jade_figure: 'Jade figurine', astrolabe: 'Brass astrolabe',
  scythe: 'Scythe', fishing_spear: 'Fishing spear', boat: 'Boat', hunting_bow: 'Hunting bow', mine_cart: 'Mine cart', ploughshare: 'Ploughshare', pot: 'Cooking pot', stove: 'Iron stove', anvil: 'Anvil', musket_barrel: 'Musket barrel', lead: 'Lead', shot: 'Musket shot', pitch: 'Pitch', spear: 'Spear', sword: 'Sword', bow: 'Bow', shield: 'Shield', helmet: 'Helmet', jerkin: 'Leather jerkin', mail: 'Mail shirt', ladder: 'Scaling ladder',
  saltpetre: 'Saltpetre', sulfur: 'Sulfur', gunpowder: 'Gunpowder', cannonballs: 'Cannonballs', musket: 'Musket',
  cannon: 'Cannon', ram: 'Battering ram', siege_tower: 'Siege tower', sheep: 'Sheep', donkey: 'Donkey', dog: 'Dog', gem: 'Rough gems', sea_ship: 'Seagoing ship', wheel: 'Wagon wheel', ox: 'Ox', forge_kit: 'Forge fitting', loom: 'Loom', workbench: "Carpenter's bench", smoking_rack: "Butcher's smoking rack", field_oven: 'Field oven', tent: 'Tent',
}

/** Food is counted in rations: one ration feeds one person for a day (EAT = 1). Bulk goods are counted in
 *  wagon loads, so a wagon load of grain is FOOD_SCALE rations, and so on for the rest by `value`. */
export const FOOD_SCALE = 10
/** Rations in a wagon load of each food. Preserved foods keep through winter; fresh ones spoil. */
export const FOOD: Partial<Record<Good, { value: number; keeps: boolean }>> = {
  grain: { value: 1 * FOOD_SCALE, keeps: true },
  flour: { value: 1 * FOOD_SCALE, keeps: true }, // ground grain: the same food, ready to bake
  rice: { value: 1 * FOOD_SCALE, keeps: true }, // wild rice from the marshes
  milk: { value: 1, keeps: false }, // rations, like cheese: the milk no salt was left for, gone off in a day or two
  bread: { value: 1.5 * FOOD_SCALE, keeps: false },
  barley_bread: { value: 1.5 * FOOD_SCALE, keeps: false },
  cornbread: { value: 1.5 * FOOD_SCALE, keeps: false },
  barley: { value: 1 * FOOD_SCALE, keeps: true },
  maize: { value: 1 * FOOD_SCALE, keeps: true },
  barley_flour: { value: 1 * FOOD_SCALE, keeps: true },
  cornmeal: { value: 1 * FOOD_SCALE, keeps: true },
  fish: { value: 1 * FOOD_SCALE, keeps: false },
  smoked_fish: { value: 1.2 * FOOD_SCALE, keeps: true },
  cheese: { value: 1, keeps: true }, // counted in rations: one unit is one person's cheese for a day
  cured_meat: { value: 1, keeps: true }, // salted game, in rations too
  biscuit: { value: 1.2 * FOOD_SCALE, keeps: true },
  dried_peas: { value: 1 * FOOD_SCALE, keeps: true },
  honey: { value: 2 * FOOD_SCALE, keeps: true },
  dried_mushrooms: { value: 1, keeps: true }, // counted in rations
  berries: { value: 0.8 * FOOD_SCALE, keeps: false },
  worts: { value: 0.6 * FOOD_SCALE, keeps: false },
  turnips: { value: 1.1 * FOOD_SCALE, keeps: true },
  game: { value: 1 * FOOD_SCALE, keeps: false },
}

/** Trophies from monster camps, loot, and trinkets travellers leave: kept for show, or traded. */
export const TREASURES: readonly Good[] = ['gem', 'relic', 'dragon_scale', 'tusk_ivory', 'warg_pelt', 'war_banner', 'black_iron', 'amber', 'chieftain_torc', 'war_horn', 'troll_pearl', 'goblin_gold', 'glass_beads', 'silk_scarf', 'spice_box', 'porcelain_cup', 'jade_figure', 'astrolabe']
/** What comes out of the ground, the woods and the flocks as it is (food apart). */
const RAW: readonly Good[] = ['timber', 'stone', 'clay', 'tin', 'wool', 'herbs', 'salt', 'peat', 'hay', 'flax', 'linseed', 'copper_ore', 'chalcopyrite', 'limonite', 'iron_ore', 'magnetite', 'silver_ore', 'saltpetre', 'sulfur', 'marble']
/** Live animals: sheep (in their pens), oxen and donkeys. Listed apart from goods, bought from herders. */
export const LIVESTOCK: readonly Good[] = ['sheep', 'ox', 'donkey', 'dog']
/** How the stores sort a good: food, raw materials, things made, or treasures. */
export type GoodKind = 'food' | 'raw' | 'made' | 'treasure' | 'livestock'
export function goodKind(g: Good): GoodKind {
  if (FOOD[g]) return 'food'
  if (LIVESTOCK.includes(g)) return 'livestock'
  if (TREASURES.includes(g)) return 'treasure'
  return RAW.includes(g) ? 'raw' : 'made'
}
export const GOOD_KIND_LABEL: Record<GoodKind, string> = { food: 'Food', raw: 'Raw materials', made: 'Made goods', treasure: 'Treasures', livestock: 'Livestock' }

/** Salt is counted so that one unit salts one ration of food (a pinch, about a twentieth of a pound). Before the
 *  change a unit of salt was this many of them. */
export const SALT_PER_OLD = 112.5
/** What a gather action brings in per point of effort (3 a small task), where a unit isn't the usual size. */
export const GATHER_YIELD: Partial<Record<Good, number>> = { salt: SALT_PER_OLD }
export const gatherAmount = (g: Good, k: number) => Math.round(3 * k * (GATHER_YIELD[g] ?? 1) * 100) / 100

/** How many stored units make what the fighting rules count as one unit of food (cheese is counted in rations). */
export const FOOD_UNIT: Partial<Record<Good, number>> = { cheese: 15 }
export const foodUnit = (g: Good) => FOOD_UNIT[g] ?? 1

/** Goods counted in wagon loads (what one wagon carries), so the numbers mean something. Metals, cloth and
 *  the like are counted in pieces. */
export const BULK: readonly Good[] = ['marble', 'ashlar', 'marble_slab', 'grain', 'hay', 'fish', 'timber', 'peat', 'rice', 'stone', 'clay', 'tin', 'wool', 'berries', 'worts', 'turnips', 'game', 'copper_ore', 'chalcopyrite', 'limonite', 'iron_ore', 'magnetite', 'silver_ore', 'bricks', 'charcoal', 'coal', 'coke', 'planks', 'salt', 'bread', 'cheese', 'milk', 'smoked_fish', 'biscuit', 'dried_peas', 'flax', 'flour', 'linseed', 'barley', 'maize', 'barley_flour', 'cornmeal', 'barley_bread', 'cornbread']
export const isBulk = (g: Good) => BULK.includes(g)
export const BULK_UNIT = 'wagon loads'

/** How each ore is worked into metal: where, with what, and how much comes out.
 *  A station takes up to STATION_RATE ore a night (at a full day's work), the
 *  easiest ores first, and needs `fuel` charcoal for each ore it takes. */
export interface OreInfo {
  metal: Good
  /** metal per ore */
  yield: number
  /** charcoal per ore */
  fuel: number
  station: BuildingId
  /** another building the village needs before the station can take this ore */
  with?: BuildingId
  /** what else comes out, per ore (roasting chalcopyrite drives off sulfur) */
  byproduct?: Goods
  /** what it is, and what it needs, in a line */
  note: string
}
export const ORES: Partial<Record<Good, OreInfo>> = {
  copper_ore: { metal: 'copper', yield: 1, fuel: 0.5, station: 'smelter', note: 'Green copper carbonate from near the surface. It smelts easily.' },
  chalcopyrite: { metal: 'copper', yield: 0.6, fuel: 1, station: 'smelter', with: 'roasting_heap', byproduct: { sulfur: 0.15 }, note: 'Brassy copper-iron sulfide from deep in a copper mine. Roast the sulfur off first (and keep it: gunpowder needs it), then smelt it. Carries a little silver.' },
  limonite: { metal: 'iron', yield: 0.65, fuel: 0.75, station: 'bloomery', note: 'Rusty yellow-brown iron from the surface and the bogs. Poor, but easy to work.' },
  iron_ore: { metal: 'iron', yield: 0.8, fuel: 0.75, station: 'bloomery', note: "Red iron oxide: the smith's mainstay." },
  magnetite: { metal: 'iron', yield: 0.95, fuel: 1.25, station: 'bloomery', note: 'Black, magnetic and the richest iron ore, from deep in an iron mine. It needs a hotter fire: more charcoal.' },
  silver_ore: { metal: 'silver', yield: 0.125, fuel: 1, station: 'silver_refinery', byproduct: { lead: 0.6 }, note: 'Heavy grey lead ore. Refining parts the lead from a bead of silver: keep the lead, for musket shot.' },
}
/** Ore a station can work in a night, at a full day's work. */
export const STATION_RATE = 4
/** The ores a station works, easiest first. */
export const stationOres = (id: BuildingId) => (Object.keys(ORES) as Good[]).filter((g) => ORES[g]!.station === id)

/** Hands each building needs to run at full strength (none: houses, walls, halls...). */
export const WORKERS: Partial<Record<BuildingId, number>> = {
  garden: 1, field: 2, orchard: 1, irrigation: 1, mill: 1, beehive: 0.2, mason: 1,
  shore_fishery: 2, smokehouse: 1, salt_pans: 1, docks: 3, harbour: 3, shipyard: 3,
  quarry: 2, kiln: 1, mine: 3, smelter: 2, bloomery: 2, silver_refinery: 2, bronze_foundry: 2, roasting_heap: 1,
  forager_camp: 1, lumber_camp: 2, hunting_lodge: 2, charcoal_kiln: 1, sawmill: 2,
  pen: 1, dairy: 1, weaver: 1, tailor: 1, stable: 1, cart_shed: 1,
  nitre_beds: 1, powder_mill: 2, gunsmith: 2, siege_workshop: 2, coke_oven: 1, blast_furnace: 3, steelworks: 2,
  smithy: 1, outfitter: 1, workshop_wagon: 0.6,
}

/** Ore a mine brings up in a night, at a full day's work. */
export const MINE_RATE: Partial<Record<BuildingId, number>> = { quarry: 2.5, mine: 4 }
/** A mine digs this much faster for each level its shaft goes down past the first (a bigger crew works a bigger face). */
export const DEEP_DIG = 0.25
/** How deep a mine's shaft can go, in levels. */
export const MAX_DEPTH = 3
/** Shoring timber for sinking a shaft to level 2, 3. */
/** Shoring a shaft a level deeper; the fourth level's winding engine stands in a brick engine house. */
export const DEEPEN_COST: Record<number, Goods> = { 2: { timber: 4, planks: 2 }, 3: { timber: 6, planks: 4 }, 4: { timber: 8, planks: 6, bricks: 6 } }
/** A nomad world's mines go down to level 4, and each level takes as many big tasks as its number (a new mine is
 *  1, level 2 two more, 3 three, 4 four: ten in all). Deeper shafts bring up more for the same crew (DEPTH_YIELD)
 *  and turn up rough gems now and then (GEM_ODDS, a night). */
export const NOMAD_MAX_DEPTH = 4
export const DEPTH_YIELD = [0, 1, 1.6, 2.3, 3.2]
export const GEM_ODDS = [0, 0, 0.05, 0.15, 0.25]
/** Rations of dried mushrooms a mine's mushroom beds grow a night, with their one worker. */
export const MUSHROOMS = 3
/** A manured field (irrigation improved to level 2) yields this much more, with dung enough; bigger boats and nets
 *  (docks level 3) catch this much more. */
export const MANURE_LIFT = 0.3
export const DOCK_BOATS = 0.3

/** What a gather action on a hex yields. */
export const GATHER: Partial<Record<Resource, Good>> = {
  grain: 'grain', fish: 'fish', timber: 'timber', stone: 'stone', clay: 'clay', copper: 'copper_ore',
  iron: 'limonite', silver: 'silver_ore', coal: 'coal', tin: 'tin', berries: 'berries', herbs: 'herbs', salt: 'salt', game: 'game',
}

export type TaskSize = 'big' | 'medium' | 'small'
export const SIZE_POINTS: Record<TaskSize, number> = { big: 30, medium: 20, small: 10 }
export const PLAN_SIZES: TaskSize[] = ['big', 'medium', 'medium', 'small', 'small', 'small']

// ------------------------------------------------------------------ buildings

export type BuildingId =
  | 'house' | 'granary' | 'palisade' | 'chapel' | 'library' | 'market'
  | 'garden' | 'field' | 'mill' | 'orchard' | 'irrigation' | 'beehive' | 'mason'
  | 'shore_fishery' | 'smokehouse' | 'salt_pans' | 'docks' | 'harbour' | 'shipyard'
  | 'quarry' | 'kiln' | 'mine' | 'smelter' | 'bloomery' | 'bronze_foundry'
  | 'silver_refinery' | 'roasting_heap' | 'stable' | 'cart_shed'
  | 'nitre_beds' | 'powder_mill' | 'gunsmith' | 'siege_workshop' | 'coke_oven' | 'blast_furnace' | 'steelworks'
  | 'forager_camp' | 'lumber_camp' | 'hunting_lodge' | 'charcoal_kiln' | 'sawmill'
  | 'pen' | 'dairy' | 'weaver' | 'tailor'
  | 'outfitter' | 'smithy'
  // a nomad camp's wagons (see nomad.ts): they roll with the train
  | 'living_wagon' | 'store_wagon' | 'workshop_wagon' | 'cart'
  // a nomad camp's barn (kept id: it was the hay barn): it stays where it's built (see cover.ts)
  | 'hay_barn'

/** People are counted one by one. Until the conversion at CITY_FROM a "person" was a household of this
 *  many: every per-person number is derived from it, so the economy stays in balance. */
export const HEADS = 5
/** Food (rations) one person eats a day. */
export const EAT = 1

export interface BuildingDef {
  id: BuildingId
  name: string
  /** village role whose ladder this belongs to ('any' = every village) */
  role: Role | 'any'
  /** token size needed to build it */
  size: 'medium' | 'big'
  cost: Goods
  /** hex must have one of these terrains (if set) */
  terrain?: Terrain[]
  /** hex must hold this resource (if set) */
  resource?: Resource[]
  /** or a neighbouring hex must have one of these terrains */
  nearTerrain?: Terrain[]
  /** may be dug into a mountain (mines, quarries); everything else needs open ground */
  mountain?: boolean
  produces?: Goods
  consumes?: Goods
  /** another building the village must have first */
  needs?: BuildingId
  /** things it can make, one at a time: the player puts in an order (the first, if none) */
  recipes?: Recipe[]
  /** works ores into metal (see ORES) */
  smelts?: boolean
  /** digs ore out of its hex, level by level (see MINE_RATE, deposits.ts) */
  mine?: boolean
  /** seasonal crop: affected by weekday seasons + rain habit */
  crop?: boolean
  /** what a crop building makes instead of (or besides) `produces` in a given weekday season */
  seasonal?: Partial<Record<WeekSeason, Goods>>
  /** share of its crew a building needs in each weekday season (1 if not listed): fields are sown in spring,
   *  idle in summer and reaped in autumn */
  labor?: Partial<Record<WeekSeason, number>>
  /** what a field can grow (the first unless the player picks another, in Building.order): picked before the
   *  spring sowing, and kept until winter clears the field */
  crops?: Crop[]
  /** a grain crop: sown in spring, all of its food comes at the autumn harvest (see shift) */
  harvest?: boolean
  /** keeps a flock (see herds.ts) */
  herd?: boolean
  /** may be built beside a river as well as the sea */
  river?: boolean
  /** a wagon: only a nomad camp builds one, and it rolls with the train when the camp moves (see nomad.ts) */
  wagon?: boolean
  /** pounds of goods a wagon carries (see carryCap) */
  carries?: number
  /** a living wagon's chests: pounds of finished goods it keeps (tools, kit, clothes, fittings; see cover.ts) */
  chest?: number
  /** a wagon open to the weather: what spoils in the rain isn't safe in it (see cover.ts) */
  open?: boolean
  /** only a nomad camp builds one (it doesn't roll with the train) */
  camp?: boolean
  /** what its walls may be built of instead of the listed timber, planks, stone and bricks (see costIn):
   *  'any' wood, stone or brick; 'masonry' stone or brick (it holds a fire, or water); unset, just as listed
   *  (logs, beams and boards that nothing else will do for: a palisade, a pier, a mine's shoring, a wagon) */
  walls?: Walls
  /** may stand among trees where a river runs through them (no felling first) */
  riverWoods?: boolean
  /** built out over the shallows, from your own shore (not on land) */
  shallows?: boolean
  /** built over one of your finished buildings of this kind (an upgrade), which it replaces and whose crop state it keeps */
  upgrades?: BuildingId
  /** how many levels it can be raised to with the Improve action (see BUILDING_LEVELS) */
  maxLevel?: number
  /** goods an Improve to a level takes, besides its big tasks, by the level it raises it to */
  levelCost?: Partial<Record<number, Goods>>
  /** the level the building it `needs` must be at (unset: any) */
  needsLevel?: number
  /** what a building with recipes makes when it's new (unset: nothing until it's ordered) */
  startOrder?: string
  popCap?: number
  /** no longer built (replaced); existing ones carry on */
  legacy?: boolean
  /** wagon loads of food it holds (FOOD_SCALE rations each) */
  storage?: number
  defence?: number
  morale?: number
  blurb: string
}

/** A crop a field can grow, and what a full crew reaps of it. `nomad`: grown only in a nomad world (its seed comes
 *  from one of the islands); `climate`: how well it does on each island, west to east (1 as listed). */
export interface Crop { id: string; name: string; produces: Goods; nomad?: boolean; climate?: number[] }
/** How well wheat does on each island of a nomad world (it struggles on the dry, cold waste). */
export const WHEAT_CLIMATE = [1, 1, 0.85, 0.5, 1]
/** Flax reaped for each load of grain the same field would give (about the same worth of crop). */
export const FLAX_PER_GRAIN = 2 / 7
const CROPS = (grain: number): Crop[] => [
  { id: 'wheat', name: 'Wheat', produces: { grain }, climate: WHEAT_CLIMATE },
  // flax gives its seed too: linseed, about three times what sows the field again
  { id: 'flax', name: 'Flax', produces: { flax: Math.round(grain * FLAX_PER_GRAIN * 100) / 100, linseed: Math.round((grain * 3 / 7) * 100) / 100 }, climate: [1, 1, 0.8, 0.5, 1] },
  // maize: from the settled island's traders; a heavy yielder in mild, warm land, killed by the cold of the waste. A
  // handful of it sows a field (a hundredfold back)
  { id: 'maize', name: 'Maize', nomad: true, produces: { maize: Math.round(grain * 1.3 * 100) / 100 }, climate: [1, 1, 0.85, 0.3, 1] },
  // barley: from the marches; a little less than wheat on good land, but it stands the dry and the cold of the waste
  { id: 'barley', name: 'Barley', nomad: true, produces: { barley: Math.round(grain * 0.85 * 100) / 100 }, climate: [1, 1, 1, 1, 1] },
]
/** Seed a field takes to sow it all in spring: the grain itself, held back (about a seventh of a full harvest of wheat
 *  or barley; a handful of maize), or linseed for flax. With none, it isn't sown, and gives only its volunteer quarter. */
export const SEED_PER_FIELD = 2
export const seedOf = (crop: string | undefined): Good =>
  crop === 'flax' ? 'linseed' : crop === 'maize' ? 'maize' : crop === 'barley' ? 'barley' : 'grain'
/** The whole grains (wheat is 'grain'), each with its flour and its bread. Whole grain is ground before it's eaten. */
export const GRAINS = ['grain', 'barley', 'maize'] as const
export type Grain = (typeof GRAINS)[number]
export const MILLED: Record<Grain, { flour: Good; bread: Good }> = {
  grain: { flour: 'flour', bread: 'bread' },
  barley: { flour: 'barley_flour', bread: 'barley_bread' },
  maize: { flour: 'cornmeal', bread: 'cornbread' },
}
export const isGrain = (g: string): g is Grain => (GRAINS as readonly string[]).includes(g)
export const seedPerField = (crop: string | undefined) => (crop === 'maize' ? 0.15 : SEED_PER_FIELD)
/** What a building makes in a season, by the crop it's growing (fields) or as listed. */
export function cropYield(def: BuildingDef, order: string | undefined, season: WeekSeason): Goods | undefined {
  const c = def.crops ? def.crops.find((x) => x.id === order) ?? def.crops[0] : null
  return producesIn(c ? { ...def, produces: c.produces } : def, season)
}

/** One thing a workshop can make: what goes in and what comes out in a night's shift. */
export interface Recipe { id: string; name: string; consumes: Goods; produces: Goods; /** only made in a nomad world */ nomad?: boolean; /** only from this level of the building */ level?: number; /** a workshop wagon's: made only with this fitting installed */ fitting?: Fitting }
/** What a workshop wagon can be fitted with: each a good, installed and taken out with a small action. */
export const FITTINGS = ['forge_kit', 'loom', 'workbench', 'smoking_rack', 'field_oven'] as const
export type Fitting = (typeof FITTINGS)[number]

const B = (d: BuildingDef) => ({ ...d, ...(WALLS[d.id] ? { walls: WALLS[d.id] } : {}) })

// ------------------------------------------------------------------ building materials
/** What a building's walls are made of, when the player chooses. */
export type Wall = 'wood' | 'stone' | 'brick' | 'ashlar' | 'marble'
export type Walls = 'any' | 'masonry'
export const WALL_GOOD: Record<Wall, Good> = { wood: 'timber', stone: 'stone', brick: 'bricks', ashlar: 'ashlar', marble: 'marble_slab' }
export const WALL_NAME: Record<Wall, string> = { wood: 'Wood', stone: 'Stone', brick: 'Brick', ashlar: 'Dressed stone', marble: 'Marble' }
/** What a load of each is worth in a wall, in loads of logs: a row of cottages is 12 loads of logs, or 6 of planks,
 *  or 8 of stone (or of bricks). */
export const WALL_WORTH: Partial<Record<Good, number>> = { timber: 1, planks: 2, stone: 1.5, bricks: 1.5, ashlar: 4, marble_slab: 6 }
const SWAPS: Record<Walls, Good[]> = { any: ['timber', 'planks', 'stone', 'bricks', 'ashlar', 'marble_slab'], masonry: ['stone', 'bricks', 'ashlar', 'marble_slab'] }
/** The materials a kind of wall may be built of. */
export const wallsFor = (w?: Walls): Wall[] => (w === 'any' ? ['wood', 'stone', 'brick', 'ashlar', 'marble'] : w === 'masonry' ? ['stone', 'brick', 'ashlar', 'marble'] : [])
/** A cost with its walls built of `m` instead: everything that goes into the walls, counted by what it's worth in a
 *  wall, in that material (to the half load, rounded up). Everything else (metal, cloth, clay, and wood that a
 *  masonry building needs as wood) is as listed. Without a material, or one these walls can't take: as listed. */
export function costIn(cost: Goods, w: Walls | undefined, m: Wall | undefined): Goods {
  if (!m || !w || !wallsFor(w).includes(m)) return { ...cost }
  const out: Goods = {}
  let worth = 0
  for (const [g, n] of Object.entries(cost) as [Good, number][]) {
    if (SWAPS[w].includes(g)) worth += n * WALL_WORTH[g]!
    else out[g] = n
  }
  const g = WALL_GOOD[m]
  if (worth > 0) out[g] = (out[g] ?? 0) + Math.ceil((worth / WALL_WORTH[g]!) * 2 - 1e-9) / 2
  return out
}
/** Each building's walls (see BuildingDef.walls). Furnaces, kilns and forges, and what holds water, are masonry. */
const WALLS: Partial<Record<BuildingId, Walls>> = {
  house: 'any', granary: 'any', chapel: 'any', library: 'any', market: 'any', mill: 'any', smokehouse: 'any', stable: 'any',
  cart_shed: 'any', weaver: 'any', tailor: 'any', outfitter: 'any', smithy: 'any', dairy: 'any', hunting_lodge: 'any', lumber_camp: 'any', siege_workshop: 'any',
  kiln: 'masonry', coke_oven: 'masonry', blast_furnace: 'masonry', steelworks: 'masonry', smelter: 'masonry', roasting_heap: 'masonry',
  bloomery: 'masonry', silver_refinery: 'masonry', bronze_foundry: 'masonry', charcoal_kiln: 'masonry', powder_mill: 'masonry',
  gunsmith: 'masonry', irrigation: 'masonry', salt_pans: 'masonry',
}

/** What a building makes in a weekday season: its steady produce plus any seasonal vegetable. */
export function producesIn(def: BuildingDef, season: WeekSeason): Goods | undefined {
  const extra = def.seasonal?.[season]
  return extra ? { ...def.produces, ...extra } : def.produces
}
export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  // any village
  house: B({ id: 'house', name: 'House', role: 'any', size: 'medium', cost: { timber: 4 }, popCap: 4 * HEADS, legacy: true, blurb: `A row of cottages: room for ${4 * HEADS} more villagers. (New homes go up in the city, on cobblestone.)` }),
  granary: B({ id: 'granary', name: 'Granary', role: 'any', size: 'medium', cost: { timber: 6, stone: 2 }, storage: 40, legacy: true, blurb: 'Keeps food safe for the Saturday winter. (Barns go up in the city now, on cobblestone.)' }),
  palisade: B({ id: 'palisade', name: 'Palisade', role: 'any', size: 'medium', cost: { timber: 8 }, defence: 6, blurb: 'Sharpened logs. Goblins hate it.' }),
  chapel: B({ id: 'chapel', name: 'Chapel', role: 'any', size: 'big', cost: { stone: 8, timber: 4 }, morale: 4, blurb: 'Stands in the village on the cobbles, with the homes. Powered by the devotions habit.' }),
  library: B({ id: 'library', name: 'Library', role: 'any', size: 'big', cost: { timber: 8, stone: 4 }, blurb: 'Powered by the reading habit: +5% output when you read.' }),
  market: B({ id: 'market', name: 'Market', role: 'any', size: 'big', cost: { timber: 6, stone: 6, copper: 2 }, morale: 2, blurb: 'Stands in the village on the cobbles. Cheaper caravans and better NPC rates.' }),
  // farming
  garden: B({ id: 'garden', name: 'Garden plots', role: 'farm', size: 'medium', cost: { timber: 1 }, terrain: ['grass', 'meadow', 'savannah'], produces: {}, seasonal: { spring: { worts: 2.53 }, summer: { dried_peas: 1.5 }, autumn: { turnips: 1.38 } }, crop: true, blurb: 'Tended all season, about 3 rations a worker of vegetables: worts (kale and leeks) in spring, peas in summer, turnips in autumn. Peas and turnips keep through winter; grain comes from fields.' }),
  field: B({ id: 'field', name: 'Wheat field', role: 'farm', size: 'medium', cost: { timber: 2 }, terrain: ['grass', 'meadow'], produces: { grain: 7 }, crops: CROPS(7), harvest: true, labor: { spring: 0.5, summer: 0, autumn: 1 }, crop: true, blurb: 'Wheat (or flax, for linen; in a nomad world, maize or barley too, bought from island traders: pick the crop before the spring sowing, and have the seed): sow it in spring (a full crew sows it in a night on a perfect day, more hands on a slower one), leave it in summer, reap it in autumn (a full crew). Reaped well, 7 rations a worker, and half the village on the harvest feeds all of it. Unsown, it still gives a quarter in volunteer grain.' }),
  mill: B({ id: 'mill', name: 'Mill & bakery', role: 'farm', size: 'big', cost: { stone: 6, timber: 6 }, consumes: { grain: 30 }, produces: { flour: 30 }, blurb: 'The millstones grind 30 loads of grain a day into flour (it keeps like the grain): bread for three hundred, where a person at a quern grinds for ten or twenty. Or bake bread (a kind of food more on the table, a quarter lighter, but it goes stale), or dress querns from stone for villages without a mill.',
    recipes: [
      { id: 'flour', name: 'Wheat flour', consumes: { grain: 30 }, produces: { flour: 30 } },
      { id: 'barley_flour', name: 'Barley flour', consumes: { barley: 30 }, produces: { barley_flour: 30 } },
      { id: 'cornmeal', name: 'Cornmeal', consumes: { maize: 30 }, produces: { cornmeal: 30 } },
      { id: 'bread', name: 'Bread', consumes: { grain: 6 }, produces: { bread: 4 } },
      { id: 'barley_bread', name: 'Barley bread', consumes: { barley: 6 }, produces: { barley_bread: 4 } },
      { id: 'cornbread', name: 'Cornbread', consumes: { maize: 6 }, produces: { cornbread: 4 } },
      { id: 'quern', name: 'Querns', consumes: { stone: 1 }, produces: { quern: 3 } },
    ] }),
  beehive: B({ id: 'beehive', name: 'Beehives', role: 'farm', size: 'medium', cost: { timber: 1, planks: 1 }, terrain: ['grass', 'meadow', 'savannah', 'hills'], produces: {}, seasonal: { spring: { honey: 0.1 }, summer: { honey: 0.3 }, autumn: { honey: 0.15 } }, maxLevel: 3, levelCost: { 2: { timber: 1, planks: 1 }, 3: { planks: 2, timber: 1 } }, blurb: 'Straw skeps and a beekeeper. A little honey, but the bees pollinate what grows round about: orchards bear 40% more, berries 20%, garden plots 15%, flax 10% (wheat, barley and maize are wind-pollinated: no help). The bees reach as many hexes as the hives\' level: 1 (the hexes round it), 2, then 3 (improve: 2 big tasks for level 2, 3 for level 3); any village\'s crops, not just yours. Not in winter.' }),
  orchard: B({ id: 'orchard', name: 'Orchard', role: 'farm', size: 'medium', cost: { timber: 3 }, terrain: ['grass', 'meadow', 'hills'], produces: { berries: 1.25 }, labor: { spring: 0.5 }, crop: true, blurb: 'Fruit for a varied diet.' }),
  irrigation: B({ id: 'irrigation', name: 'Irrigation', role: 'farm', size: 'big', cost: { stone: 4, copper: 1 }, terrain: ['grass', 'meadow'], upgrades: 'field', produces: { grain: 5 }, crops: CROPS(5), harvest: true, labor: { spring: 0.5, summer: 0, autumn: 1 }, crop: true, maxLevel: 2, levelCost: { 2: { stone: 2, timber: 1 } }, blurb: 'Ditches dug on a Wheat field from a river, spring or pond within a hex: the same field, a big yield jump (10 rations a worker). The field it replaces is credited back. Improve it to level 2 (2 big tasks) and it is manured: 30% more grain, as far as your animals\' dung goes (it takes 10 a night).' }),
  // port
  shore_fishery: B({ id: 'shore_fishery', name: 'Shore fishery', role: 'port', size: 'medium', cost: { timber: 2 }, nearTerrain: ['shallow', 'ocean'], river: true, produces: { fish: 3 }, blurb: 'Lines and shellfish, about 3 rations a worker; on the shore or a river. Fishing spears make it 5, boats 10.' }),
  mason: B({ id: 'mason', name: "Mason's yard", role: 'mining', size: 'medium', cost: { timber: 3, stone: 2 }, recipes: [
    { id: 'ashlar', name: 'Dressed stone', consumes: { stone: 2 }, produces: { ashlar: 1 } },
    { id: 'slabs', name: 'Marble slabs', consumes: { marble: 1 }, produces: { marble_slab: 1 } },
  ], blurb: 'Masons square rough stone into dressed blocks, and saw quarried marble into slabs. Either goes into walls in place of stone, and goes further: a load of dressed stone does the work of nearly three of rough stone, a load of marble slabs of four. Marble comes from a quarry\'s third level and below.' }),
  smokehouse: B({ id: 'smokehouse', name: 'Smokehouse', role: 'port', size: 'medium', cost: { timber: 4, stone: 2 }, consumes: { fish: 2, timber: 0.5 }, produces: { smoked_fish: 1.6 }, blurb: 'Smoking dries fish out (2 fish make 1.6), but smoked fish keeps through winter. Put in an order to cure game with salt instead: cured meat keeps too, a pinch of salt to each ration.',
    recipes: [
      { id: 'smoke', name: 'Smoked fish', consumes: { fish: 2, timber: 0.5 }, produces: { smoked_fish: 1.6 } },
      { id: 'cure', name: 'Cured meat', consumes: { game: 2, salt: 18, timber: 0.5 }, produces: { cured_meat: 18 } },
    ] }),
  salt_pans: B({ id: 'salt_pans', name: 'Salt pans', role: 'port', size: 'medium', cost: { stone: 3 }, terrain: ['beach', 'desert'], produces: { salt: 1.5 * SALT_PER_OLD }, blurb: 'Salt preserves food (one pinch to a ration) and trades well.' }),
  docks: B({ id: 'docks', name: 'Docks', role: 'port', size: 'big', cost: { planks: 6, stone: 2 }, shallows: true, produces: { fish: 4.5 }, maxLevel: 3, levelCost: { 2: { timber: 4, stone: 2 }, 3: { planks: 6, ashlar: 2, cloth: 2 } }, blurb: 'A pier of planks out into the shallows, a big crew on the water. Improve it: level 2 puts up a smokehouse on the quay (half the catch comes in smoked, and keeps), level 3 bigger boats and nets (30% more fish for the same crew). Spears and boats raise its catch like the shore fishery\'s.' }),
  harbour: B({ id: 'harbour', name: 'Harbour', role: 'port', size: 'big', cost: { planks: 10, iron: 3, cloth: 2, pitch: 2 }, shallows: true, blurb: 'A quay out over the shallows for ocean trade: the big merchant ships tie up here, and NPC trade is at its best rates.' }),
  shipyard: B({ id: 'shipyard', name: 'Shipyard', role: 'port', size: 'big', cost: { planks: 8, timber: 6, iron: 2 }, nearTerrain: ['shallow', 'ocean'], blurb: 'On the shore, with a slipway down into the water. Hulls are built on land and launched: boats for your fishers and your coast.',
    recipes: [
      { id: 'boats', name: 'Boats', consumes: { planks: 8, cloth: 2, pitch: 1 }, produces: { boat: 1 } },
      // (a nomad world's) a ship to carry a wagon train over one of the first two seas, and moor offshore where it
      // lands, to sail again: two nights' work for a full crew
      { id: 'sea_ships', name: 'Seagoing ship', consumes: { planks: 12, cloth: 3, pitch: 3, iron: 2 }, produces: { sea_ship: 1 }, nomad: true },
    ] }),
  // mining
  quarry: B({ id: 'quarry', name: 'Quarry', role: 'mining', size: 'medium', cost: { timber: 2 }, nearTerrain: ['rock', 'hills'], mountain: true, mine: true, blurb: 'Building stone from the hillside. Cut it deeper, level by level, to reach more rock.' }),
  mine: B({ id: 'mine', name: 'Mine', role: 'mining', size: 'big', cost: { timber: 6, planks: 2 }, resource: ['copper', 'iron', 'silver', 'coal'], mountain: true, mine: true, blurb: 'Digs whatever ore lies under it: copper (malachite, then chalcopyrite), iron (limonite, hematite, then black magnetite), silver (galena) or coal (with a little sulfur from the pyrite in deep seams). Sink the shaft deeper, level by level, to reach richer ore (a timbered shaft at level 2, a headframe tower at 3). Mine carts from a smithy speed the miners.' }),
  kiln: B({ id: 'kiln', name: 'Brick kiln', role: 'mining', size: 'medium', cost: { stone: 3 }, consumes: { clay: 2, timber: 0.5 }, produces: { bricks: 2 }, blurb: 'Fired bricks from river clay.' }),
  // coal and steel: the end of the metal ladder
  // (no longer built: a charcoal kiln at level 2 bakes coke; the ones standing became those, see mergeCokeOvens)
  coke_oven: B({ id: 'coke_oven', name: 'Coke oven', role: 'mining', size: 'medium', cost: { bricks: 6, stone: 2 }, consumes: { coal: 2 }, produces: { coke: 1, pitch: 0.25 }, legacy: true, blurb: 'Beehive ovens bake coal without air: the gases burn off (and heat the ovens), leaving coke, a hard clean fuel for the blast furnace, and coal tar, which is pitch.' }),
  blast_furnace: B({ id: 'blast_furnace', name: 'Blast furnace', role: 'mining', size: 'big', cost: { stone: 10, bricks: 8, iron: 2 }, needs: 'charcoal_kiln', needsLevel: 2, blurb: 'A tall stone stack fed from the top with iron ore, coke and stone (the flux, which carries the dirt off as slag), blown hard from below: pig iron runs out at the foot, far more of it than a bloomery fired hot. Put in an order for which ore.',
    recipes: [
      { id: 'hematite', name: 'Hematite', consumes: { iron_ore: 2, coke: 1, stone: 0.5 }, produces: { pig_iron: 1.2 } },
      { id: 'magnetite', name: 'Magnetite', consumes: { magnetite: 2, coke: 1.25, stone: 0.5 }, produces: { pig_iron: 1.5 } },
      { id: 'limonite', name: 'Limonite', consumes: { limonite: 2, coke: 1, stone: 0.5 }, produces: { pig_iron: 1.05 } },
    ] }),
  steelworks: B({ id: 'steelworks', name: 'Steelworks', role: 'mining', size: 'big', cost: { bricks: 10, stone: 6, iron: 4 }, needs: 'blast_furnace', blurb: 'Pig iron melted in clay crucibles, its extra carbon burned off: steel, hard and springy, for cannon. Fired with coke, or with twice the charcoal.',
    recipes: [
      { id: 'coke', name: 'Coke-fired', consumes: { pig_iron: 2, coke: 1 }, produces: { steel: 1 } },
      { id: 'charcoal', name: 'Charcoal-fired', consumes: { pig_iron: 2, charcoal: 2 }, produces: { steel: 1 } },
    ] }),
  smelter: B({ id: 'smelter', name: 'Smelter', role: 'mining', size: 'big', cost: { stone: 6, bricks: 4 }, smelts: true, blurb: 'Smelts malachite into copper, and chalcopyrite too with a roasting heap. Burns charcoal.' }),
  roasting_heap: B({ id: 'roasting_heap', name: 'Roasting heap', role: 'mining', size: 'medium', cost: { stone: 3, timber: 1 }, blurb: "Burns the sulfur out of chalcopyrite so the smelter can take it. Stinks." }),
  bloomery: B({ id: 'bloomery', name: 'Bloomery', role: 'mining', size: 'big', cost: { stone: 6, bricks: 6 }, smelts: true, blurb: 'Works limonite, hematite and magnetite into iron: wrought iron, hammered out of the bloom, for forging. Fired hotter, it runs pig iron instead, cast iron for pouring (pots, stoves, cannonballs), at half again the charcoal and less of it. Put in an order for which.',
    recipes: [
      { id: 'wrought', name: 'Wrought iron', consumes: {}, produces: { iron: 1 } },
      { id: 'pig', name: 'Pig iron', consumes: {}, produces: { pig_iron: 1 } },
    ] }),
  silver_refinery: B({ id: 'silver_refinery', name: 'Silver refinery', role: 'mining', size: 'big', cost: { bricks: 6, stone: 4 }, smelts: true, blurb: 'Burns the lead off galena to leave silver. Slow, and hungry for charcoal.' }),
  bronze_foundry: B({ id: 'bronze_foundry', name: 'Bronze foundry', role: 'mining', size: 'big', cost: { bricks: 6, copper: 2 }, consumes: { copper: 1.8, tin: 0.2, charcoal: 1 }, produces: { bronze: 2 }, blurb: 'Copper plus traded tin, about 9:1.' }),
  // forestry
  forager_camp: B({ id: 'forager_camp', name: 'Foraging camp', role: 'forestry', size: 'medium', cost: { timber: 1 }, terrain: ['forest', 'swamp', 'tundra'], produces: { berries: 1.5, game: 1 }, blurb: 'Berries, deadwood, game.' }),
  lumber_camp: B({ id: 'lumber_camp', name: 'Lumber camp', role: 'forestry', size: 'medium', cost: { stone: 1 }, terrain: ['forest'], produces: { timber: 3 }, maxLevel: 3, levelCost: { 2: { timber: 2, planks: 2 }, 3: { planks: 4, iron: 1 } }, blurb: 'Logs for everyone, felled tree by tree: its own hex first, then the nearest woods round it, out to 1 hex (2 and 3 once improved). The woods grow back each winter; cut them harder than that and they thin out, and with no trees in reach it cuts nothing.' }),
  hunting_lodge: B({ id: 'hunting_lodge', name: 'Hunting lodge', role: 'forestry', size: 'medium', cost: { timber: 4 }, terrain: ['forest', 'tundra', 'savannah'], produces: { game: 4, leather: 1 }, blurb: 'A small crew in a rich forest brings in about 4 rations a worker, taken from the game within two hexes (never the last of it). Bows make it 6, muskets 8.' }),
  charcoal_kiln: B({ id: 'charcoal_kiln', name: 'Charcoal kiln', role: 'forestry', size: 'medium', cost: { stone: 3, clay: 2 }, maxLevel: 2, levelCost: { 2: { bricks: 6, stone: 2 } }, startOrder: 'charcoal', blurb: 'Wood baked under earth without air: charcoal for the miners, and the pine tar that runs off it, pitch, to caulk boats and ships. Improve it to level 2 (2 big tasks, 6 bricks and 2 stone) and it gets brick beehive ovens that take coal too: coke for the blast furnace, and coal tar (pitch). Coal or wood, it is the same work: the gases burn off and leave clean fuel. Put in an order for which.',
    recipes: [
      { id: 'charcoal', name: 'Charcoal', consumes: { timber: 2 }, produces: { charcoal: 2, pitch: 0.25 } },
      { id: 'coke', name: 'Coke', consumes: { coal: 2 }, produces: { coke: 1, pitch: 0.25 }, level: 2 },
    ] }),
  sawmill: B({ id: 'sawmill', name: 'Sawmill', role: 'forestry', size: 'big', cost: { timber: 6, copper: 2 }, riverWoods: true, consumes: { timber: 4 }, produces: { planks: 4 }, blurb: 'Any metal blade works; better metal, more planks. Beside a river, a water wheel drives the saw: it gets through three times the timber in a shift. Planks weigh half what the logs did, so a caravan carries twice as many. On a river through the woods, it goes up among the trees with no felling first.' }),
  // herding
  pen: B({ id: 'pen', name: 'Sheep pen', role: 'herding', size: 'medium', cost: { timber: 3 }, terrain: ['hills', 'meadow', 'savannah', 'grass'], produces: { wool: 2 }, herd: true, blurb: 'Keeps a flock of sheep, bought from the herders (it starts empty): wool and cheese all year, mutton at the autumn cull. 5 rations a worker, net of winter feed. The flock grows by half a year but only as far as the pasture within a hex of a well or pen allows.' }),
  dairy: B({ id: 'dairy', name: 'Dairy', role: 'herding', size: 'medium', cost: { timber: 4, stone: 2 }, produces: { cheese: 22.5 }, consumes: { salt: 22.5 }, legacy: true, blurb: 'Cheese keeps, so it trades well. Each ration takes a pinch of salt. (The sheep pen makes cheese now.)' }),
  stable: B({ id: 'stable', name: 'Stable', role: 'herding', size: 'medium', cost: { timber: 4, stone: 2 }, maxLevel: 2, levelCost: { 2: { planks: 4, timber: 2 } }, blurb: 'Improve it to level 2 for a hayloft (2 big tasks, 4 planks and 2 timber): fodder over their heads, and room for 24. Keeps up to 16 oxen and donkeys (bought from herders, under Livestock), with a stable hand to every 8; they breed each spring as far as there is room. On a caravan each person leads 3 donkeys (200 lb each) or drives an ox cart from a cart shed.' }),
  cart_shed: B({ id: 'cart_shed', name: 'Cart shed', role: 'herding', size: 'medium', cost: { planks: 4, timber: 2 }, needs: 'stable', blurb: 'Carts for your oxen: each pair pulls a cart carrying 1,000 lb on a caravan, where there are roads to roll on.' }),
  // powder and siege: the end of the ladder
  nitre_beds: B({ id: 'nitre_beds', name: 'Nitre beds', role: 'herding', size: 'medium', cost: { timber: 3, clay: 2 }, needs: 'pen', produces: { saltpetre: 0.5 }, blurb: 'Heaps of dung, turned and watered for weeks: saltpetre crystallises out. It runs on your animals\' dung: a full night takes 20 (a sheep gives 1, a donkey 2, an ox 3), and with less it works that much slower.' }),
  powder_mill: B({ id: 'powder_mill', name: 'Powder mill', role: 'mining', size: 'big', cost: { stone: 6, planks: 4, bricks: 2 }, consumes: { saltpetre: 1.5, sulfur: 0.25, charcoal: 0.25 }, produces: { gunpowder: 2 }, blurb: 'Saltpetre, sulfur and charcoal, ground wet so nothing sparks. Gunpowder for muskets and cannon.' }),
  gunsmith: B({ id: 'gunsmith', name: 'Gunsmith', role: 'mining', size: 'big', cost: { bricks: 4, planks: 4, iron: 2 }, blurb: 'Bores out the barrels a smithy forges and fits them to wooden stocks and locks: muskets. Casts lead into musket shot, too: a musket fires one in a fight. Put in an order for which.',
    recipes: [
      { id: 'muskets', name: 'Muskets', consumes: { musket_barrel: 1, planks: 0.5, charcoal: 0.25 }, produces: { musket: 1 } },
      { id: 'shot', name: 'Musket shot', consumes: { lead: 1, charcoal: 0.1 }, produces: { shot: 10 } },
    ] }),
  siege_workshop: B({ id: 'siege_workshop', name: 'Siege workshop', role: 'forestry', size: 'big', cost: { planks: 6, timber: 4, iron: 1 }, blurb: 'Casts cannonballs of pig iron and great steel cannon (steel is the end of the metal ladder). Rams and siege towers are built on site by the siege party itself. Put in an order for which.',
    recipes: [
      { id: 'cannonballs', name: 'Cannonballs', consumes: { pig_iron: 1, charcoal: 1 }, produces: { cannonballs: 3 } },
      { id: 'cannon', name: 'Steel cannon', consumes: { steel: 3, charcoal: 2 }, produces: { cannon: 0.5 } },
    ] }),
  weaver: B({ id: 'weaver', name: 'Weaver', role: 'herding', size: 'big', cost: { timber: 6, planks: 2 }, consumes: { wool: 2 }, produces: { cloth: 1 }, blurb: 'Spins and weaves: woollen cloth from your sheep\'s wool (for tunics and cloaks, and sails), or linen from flax (for shirts and smocks). Put in an order for which.',
    recipes: [
      { id: 'wool', name: 'Woollen cloth', consumes: { wool: 2 }, produces: { cloth: 1 } },
      { id: 'linen', name: 'Linen', consumes: { flax: 2 }, produces: { linen: 1 } },
    ] }),
  tailor: B({ id: 'tailor', name: 'Tailor & cobbler', role: 'herding', size: 'medium', cost: { timber: 3, planks: 2 }, blurb: 'Sews clothes (a linen shirt under a woollen tunic and cloak: 10 sets from half a bolt of each; from one cloth alone, plainer clothes and only 6 sets), and stitches leather into shoes (10 pairs from a hide). Everyone wears out a set and a pair in a month. Put in an order for which.',
    recipes: [
      { id: 'clothes', name: 'Clothes (linen & wool)', consumes: { linen: 0.5, cloth: 0.5 }, produces: { clothes: 10 } },
      { id: 'woollens', name: 'Plain woollens', consumes: { cloth: 1 }, produces: { clothes: 6 } },
      { id: 'linens', name: 'Plain linens', consumes: { linen: 1 }, produces: { clothes: 6 } },
      { id: 'shoes', name: 'Shoes', consumes: { leather: 1 }, produces: { shoes: 10 } },
    ] }),
  // explorer
  outfitter: B({ id: 'outfitter', name: 'Outfitter', role: 'explorer', size: 'big', cost: { timber: 4, leather: 2 }, defence: 2, blurb: 'Packs and gear for expeditions, and kit for soldiers: bows, shields, leather jerkins and scaling ladders. Put in an order for which.',
    recipes: [
      { id: 'hunting_bows', name: 'Hunting bows', consumes: { timber: 1, leather: 0.25 }, produces: { hunting_bow: 2 } },
      { id: 'bows', name: 'War bows', consumes: { timber: 1, leather: 0.25 }, produces: { bow: 2 } },
      { id: 'shields', name: 'Shields', consumes: { planks: 1, leather: 0.5 }, produces: { shield: 2 } },
      { id: 'jerkins', name: 'Leather jerkins', consumes: { leather: 1 }, produces: { jerkin: 1 } },
      { id: 'ladders', name: 'Scaling ladders', consumes: { timber: 2 }, produces: { ladder: 2 } },
    ] }),
  // war: soldiers' kit (see battle.ts: the quartermaster fits everyone out from the stores)
  smithy: B({ id: 'smithy', name: 'Smithy', role: 'any', size: 'medium', cost: { stone: 4, timber: 4, copper: 1 }, blurb: 'The village smith: forges tools (scythes, ploughshares, fishing spears, mine carts, pots, stoves, anvils) and musket barrels for the gunsmith, which keep and trade like any goods, so a village without a smithy can buy them from a neighbour. Also soldiers\' kit: helmets, bronze swords, iron mail. Burns charcoal. Put in an order for which.',
    recipes: [
      { id: 'scythes', name: 'Scythes', consumes: { iron: 1, timber: 1, charcoal: 0.25 }, produces: { scythe: 2 } },
      { id: 'ploughshares', name: 'Ploughshares', consumes: { iron: 1, timber: 0.5, charcoal: 0.25 }, produces: { ploughshare: 1 } },
      { id: 'pots', name: 'Cooking pots', consumes: { pig_iron: 1, charcoal: 0.25 }, produces: { pot: 2 } },
      { id: 'stoves', name: 'Iron stoves', consumes: { pig_iron: 2, charcoal: 0.5 }, produces: { stove: 1 } },
      { id: 'anvils', name: 'Anvils', consumes: { iron: 3, charcoal: 0.5 }, produces: { anvil: 1 } },
      { id: 'mine_carts', name: 'Mine carts', consumes: { iron: 1, planks: 1, charcoal: 0.25 }, produces: { mine_cart: 1 } },
      { id: 'musket_barrels', name: 'Musket barrels', consumes: { iron: 1, charcoal: 0.5 }, produces: { musket_barrel: 2 } },
      { id: 'fishing_spears', name: 'Fishing spears', consumes: { timber: 1, copper: 0.5, charcoal: 0.25 }, produces: { fishing_spear: 2 } },
      { id: 'spears', name: 'Spears', consumes: { timber: 1, copper: 0.5, charcoal: 0.25 }, produces: { spear: 2 } },
      { id: 'helmets', name: 'Helmets', consumes: { copper: 1, charcoal: 0.25 }, produces: { helmet: 2 } },
      { id: 'swords', name: 'Swords', consumes: { bronze: 1, charcoal: 0.5 }, produces: { sword: 1 } },
      { id: 'mail', name: 'Mail shirts', consumes: { iron: 2, charcoal: 1 }, produces: { mail: 1 } },
    ] }),
  // a nomad camp's wagons: they go where the hearth wagon goes (see nomad.ts)
  living_wagon: B({ id: 'living_wagon', name: 'Living wagon', role: 'any', size: 'medium', cost: { wheel: 4, planks: 3, cloth: 2 }, wagon: true, popCap: 6, carries: 200, chest: 800, blurb: 'A covered wagon with bunks under its canvas: it sleeps 6, and up to 3 tents are pitched round it when the train makes camp (4 to a tent). Its chests keep 800 lb of finished goods (tools, kit, clothes and shoes, fittings, wheels and tents): the only place they are safe besides the hearth wagon. It carries 200 lb more besides, and rolls with the train.' }),
  cart: B({ id: 'cart', name: 'Cart', role: 'any', size: 'medium', cost: { wheel: 2, planks: 2 }, wagon: true, open: true, blurb: 'An open two-wheeled cart: pulled by an ox or a donkey (one the big wagons don\'t need) it carries 1,000 lb, pushed by two people 300. Spare carts carry your caravans to other camps. No cover: what spoils in the rain goes under canvas first.' }),
  hay_barn: B({ id: 'hay_barn', name: 'Barn', role: 'any', size: 'medium', cost: { timber: 4, planks: 2 }, camp: true, blurb: 'A roofed barn by the camp: while you camp beside it, it keeps 10 loads dry (hay first, then grain, flour, wool, cloth and the like) and shelters 8 oxen or donkeys from goblins. It stays here when the train moves on, so what\'s in it has to fit in the wagons then (or stay behind).' }),
  store_wagon: B({ id: 'store_wagon', name: 'Store wagon', role: 'any', size: 'medium', cost: { wheel: 4, planks: 4, cloth: 1 }, wagon: true, carries: 2000, blurb: 'A big freight wagon under canvas: it carries 2,000 lb (about 1,000 rations of grain, or 2 loads of hay). It rolls with the train.' }),
  workshop_wagon: B({ id: 'workshop_wagon', name: 'Workshop wagon', role: 'any', size: 'medium', cost: { wheel: 4, planks: 4 }, wagon: true, open: true, carries: 200, blurb: 'A flatbed wagon fitted out as a workshop: install a fitting (a forge, a loom, a carpenter\'s bench, a butcher\'s smoking rack or a field oven) and a crew of three works it at that trade; take it out again (a small action each) to switch. Fittings are goods: made at the carpenter\'s bench or the forge, or bought at a trading post. Put in an order for what it makes.',
    recipes: [
      // the forge (it needs an anvil to work on: see ANVIL_WEAR)
      { id: 'scythes', name: 'Scythes', consumes: { iron: 1, timber: 1, charcoal: 0.25 }, produces: { scythe: 2 }, fitting: 'forge_kit' },
      { id: 'ploughshares', name: 'Ploughshares', consumes: { iron: 1, timber: 0.5, charcoal: 0.25 }, produces: { ploughshare: 1 }, fitting: 'forge_kit' },
      { id: 'pots', name: 'Cooking pots', consumes: { pig_iron: 1, charcoal: 0.25 }, produces: { pot: 2 }, fitting: 'forge_kit' },
      { id: 'mine_carts', name: 'Mine carts', consumes: { iron: 1, planks: 1, charcoal: 0.25 }, produces: { mine_cart: 1 }, fitting: 'forge_kit' },
      { id: 'spears', name: 'Spears', consumes: { timber: 1, copper: 0.5, charcoal: 0.25 }, produces: { spear: 2 }, fitting: 'forge_kit' },
      { id: 'helmets', name: 'Helmets', consumes: { copper: 1, charcoal: 0.25 }, produces: { helmet: 2 }, fitting: 'forge_kit' },
      { id: 'swords', name: 'Swords', consumes: { bronze: 1, charcoal: 0.5 }, produces: { sword: 1 }, fitting: 'forge_kit' },
      { id: 'field_ovens', name: 'Field ovens', consumes: { iron: 2, charcoal: 0.5 }, produces: { field_oven: 0.5 }, fitting: 'forge_kit' },
      // the loom: half a weaver's cloth
      { id: 'cloth', name: 'Cloth', consumes: { wool: 2 }, produces: { cloth: 0.5 }, fitting: 'loom' },
      { id: 'tents', name: 'Tents', consumes: { cloth: 2, timber: 1 }, produces: { tent: 1 }, fitting: 'loom' },
      // the carpenter's bench: planks by hand saw (half a sawmill's), wheels, and the other fittings
      { id: 'planks', name: 'Planks (hand sawn)', consumes: { timber: 2 }, produces: { planks: 1 }, fitting: 'workbench' },
      { id: 'wheels', name: 'Wheels', consumes: { planks: 1, iron: 0.25 }, produces: { wheel: 2 }, fitting: 'workbench' },
      { id: 'looms', name: 'Looms', consumes: { planks: 3, timber: 1 }, produces: { loom: 0.5 }, fitting: 'workbench' },
      { id: 'racks', name: 'Smoking racks', consumes: { timber: 2, planks: 1 }, produces: { smoking_rack: 0.5 }, fitting: 'workbench' },
      { id: 'benches', name: "Carpenter's benches", consumes: { planks: 3, iron: 0.5 }, produces: { workbench: 0.5 }, fitting: 'workbench' },
      // the butcher's smoking rack: cures meat with salt, smokes fish
      { id: 'cure', name: 'Cured meat', consumes: { game: 2, salt: 18, timber: 0.5 }, produces: { cured_meat: 18 }, fitting: 'smoking_rack' },
      { id: 'smoke', name: 'Smoked fish', consumes: { fish: 2, timber: 0.5 }, produces: { smoked_fish: 1.6 }, fitting: 'smoking_rack' },
      // the field oven: bread for now, biscuit for the road (it keeps, and weighs little)
      { id: 'bread', name: 'Bread', consumes: { grain: 3, timber: 0.25 }, produces: { bread: 2 }, fitting: 'field_oven' },
      { id: 'barley_bread', name: 'Barley bread', consumes: { barley: 3, timber: 0.25 }, produces: { barley_bread: 2 }, fitting: 'field_oven' },
      { id: 'cornbread', name: 'Cornbread', consumes: { maize: 3, timber: 0.25 }, produces: { cornbread: 2 }, fitting: 'field_oven' },
      // biscuit is biscuit, whatever grain it's baked from
      { id: 'biscuit', name: 'Biscuit (wheat)', consumes: { grain: 3, timber: 0.25 }, produces: { biscuit: 2.2 }, fitting: 'field_oven' },
      { id: 'biscuit_barley', name: 'Biscuit (barley)', consumes: { barley: 3, timber: 0.25 }, produces: { biscuit: 2.2 }, fitting: 'field_oven' },
      { id: 'biscuit_maize', name: 'Biscuit (maize)', consumes: { maize: 3, timber: 0.25 }, produces: { biscuit: 2.2 }, fitting: 'field_oven' },
    ] }),
}

// ------------------------------------------------------------------ tools

/** Tools are goods, kept in the stores like any other (a smithy, outfitter or shipyard makes them; they trade). Each
 *  family of work wants a tool a worker: the village hands its best tools out among the people doing that work, and
 *  a worker with none works at the plain rate. They wear out in use, faster in softer materials. */
export type ToolFamily = 'harvest' | 'tillage' | 'fishing' | 'hunting' | 'mining' | 'kitchen' | 'forge' | 'homes' | 'grinding'
export interface ToolDef {
  id: Good
  name: string
  family: ToolFamily
  /** what a worker holding it makes, against 1 for a worker with no tool */
  boost: number
  /** workers one of them serves (1 unless said: a mine cart serves a crew) */
  per?: number
  /** the share of the tools in use that wear out each night */
  wear: number
  material: string
  blurb: string
}
export const TOOLS: ToolDef[] = [
  { id: 'scythe', name: 'Scythes', family: 'harvest', boost: 1.3, wear: 0.012, material: 'iron', blurb: 'Long blades for the harvest: a third more grain from every worker who has one.' },
  { id: 'fishing_spear', name: 'Fishing spears', family: 'fishing', boost: 5 / 3, wear: 0.03, material: 'wood and copper', blurb: 'Barbed spears: a fisher brings in about 5 rations, up from 3.' },
  { id: 'boat', name: 'Boats', family: 'fishing', boost: 10 / 3, wear: 0.008, material: 'oak planks', blurb: 'Sailing boats and nets: about 10 rations a fisher, enough to feed other villages.' },
  { id: 'ploughshare', name: 'Ploughshares', family: 'tillage', boost: 1.25, per: 5, wear: 0.008, material: 'iron', blurb: 'An iron share on the plough: a team of five turns the land faster and deeper, a quarter more from the field.' },
  { id: 'pot', name: 'Cooking pots', family: 'kitchen', boost: 1.2, per: 5, wear: 0.005, material: 'cast iron', blurb: 'Big iron pots for the smokehouse and the bakehouse: a pot serves five, who make a fifth more.' },
  { id: 'anvil', name: 'Anvils', family: 'forge', boost: 1.25, per: 5, wear: 0.002, material: 'iron', blurb: 'A proper anvil in a workshop: five workers to one, a quarter more from smiths, gunsmiths, outfitters and shipwrights. They hardly wear.' },
  { id: 'quern', name: 'Querns', family: 'grinding', boost: 2, wear: 0.004, material: 'stone', blurb: 'A rotary hand mill: someone grinding grain at home grinds twice as much with one as on a saddle stone. A mill grinds far more.' },
  { id: 'stove', name: 'Iron stoves', family: 'homes', boost: 1.5, per: 20, wear: 0.01, material: 'cast iron', blurb: 'An iron stove warms a household of twenty on half the wood or peat an open hearth burns. Worn only in winter.' },
  { id: 'mine_cart', name: 'Mine carts', family: 'mining', boost: 1.3, per: 5, wear: 0.01, material: 'iron and oak', blurb: 'Carts on rails bring the ore up and out: a cart serves five miners, who dig a third more. They show at the mine once you have them.' },
  { id: 'hunting_bow', name: 'Hunting bows', family: 'hunting', boost: 1.5, wear: 0.03, material: 'wood', blurb: 'Hunters bring in about 6 rations, up from 4, so fewer are needed (the game runs down faster).' },
]
export const TOOL_FAMILIES: Record<ToolFamily, { name: string; users: BuildingId[]; makers: string }> = {
  harvest: { name: 'Harvest', users: ['field', 'irrigation'], makers: 'a Smithy' },
  fishing: { name: 'Fishing', users: ['shore_fishery', 'docks'], makers: 'a Smithy (spears) or a Shipyard (boats)' },
  hunting: { name: 'Hunting', users: ['hunting_lodge'], makers: 'an Outfitter' },
  mining: { name: 'Mining', users: ['mine'], makers: 'a Smithy' },
  tillage: { name: 'Ploughing', users: ['field', 'irrigation', 'garden'], makers: 'a Smithy' },
  kitchen: { name: 'Kitchens', users: ['smokehouse', 'mill'], makers: 'a Smithy' },
  forge: { name: 'Workshops', users: ['smithy', 'gunsmith', 'outfitter', 'shipyard', 'siege_workshop'], makers: 'a Smithy' },
  // stoves warm homes: everyone in the village counts, not a building's crew (see toolsAtWork)
  homes: { name: 'Homes', users: [], makers: 'a Smithy' },
  // querns grind for everyone eating unmilled grain, not a building's crew (see grinders in workers.ts)
  grinding: { name: 'Grinding', users: [], makers: 'a Mill & bakery, or merchants' },
}
export const toolFamiliesOf = (type: BuildingId): ToolFamily[] =>
  (Object.keys(TOOL_FAMILIES) as ToolFamily[]).filter((f) => TOOL_FAMILIES[f].users.includes(type))

// ------------------------------------------------------------------ actions

export type ActionKind = 'mushrooms' | 'improve' | 'scout' | 'gather' | 'pick' | 'chop' | 'peat' | 'rice' | 'clear' | 'plant' | 'road' | 'build' | 'work' | 'siege' | 'deepen' | 'pave' | 'dig_clay' | 'well' | 'caravan' | 'troops' | 'outpost' | 'expedition' | 'cobble' | 'home' | 'upgrade' | 'recon' | 'raid'
  // a nomad camp's (see nomad.ts): break camp and roll on, pull a building down, cut hay, fit out a workshop wagon
  | 'move' | 'teardown' | 'hay' | 'refit'

export const ACTIONS: Record<ActionKind, { size: TaskSize; name: string; blurb: string }> = {
  scout: { size: 'small', name: 'Scout', blurb: 'Reveal the land around a hex.' },
  gather: { size: 'small', name: 'Gather', blurb: "Collect a hex's resource by hand." },
  pick: { size: 'small', name: 'Clear stone', blurb: 'Pick the loose stone off hills and rocky ground for building (plains hold none). Each stone left on a field, garden or orchard costs it a tenth of its crop, down to half.' },
  chop: { size: 'small', name: 'Gather wood', blurb: 'Fell a tree for timber (3 loads from a forest, 1 from a lone tree; a bigger task fells more). Felled woods spread back each winter, so a hex never gives more than clearing it would.' },
  peat: { size: 'small', name: 'Cut peat', blurb: 'Cut and stack peat from the bog. It burns through the winter like wood, and the bog never runs out.' },
  rice: { size: 'small', name: 'Gather wild rice', blurb: 'Wade the marsh with a basket and a flail. Wild rice ripens every season and the marsh reseeds itself, so it never runs out.' },
  clear: { size: 'small', name: 'Clear the forest', blurb: 'Fell every tree here for timber. The land is open for good: no trees grow back unless you plant them.' },
  plant: { size: 'small', name: 'Plant trees', blurb: 'Two saplings that take root in winter, then spread.' },
  road: { size: 'small', name: 'Dirt road', blurb: 'Faster caravans through this hex. (Dirt roads are now dug by the road team.)' },
  pave: { size: 'small', name: 'Paved road', blurb: 'A stone road (2 stone): caravans along it carry more, and go nine times as fast as cross-country. Dirt roads are dug by the road team for free.' },
  well: { size: 'medium', name: 'Dig a well', blurb: 'Fresh water that never runs dry (3 stone): herds within a hex of it need water.' },
  dig_clay: { size: 'small', name: 'Dig clay', blurb: 'Dig clay from a riverbank, marsh, hill valley or mountain spring, for bricks and kilns.' },
  build: { size: 'medium', name: 'Build', blurb: 'Raise a building in your territory.' },
  cobble: { size: 'medium', name: 'Lay cobblestone', blurb: 'Pave this hex as part of your city: homes can stand on it, and it joins the cobbles next to it.' },
  upgrade: { size: 'big', name: 'Rebuild as a town house', blurb: 'Pull down a cottage and raise a two-storey town house in its place: room for 24 instead of 12.' },
  home: { size: 'medium', name: 'Build a home', blurb: 'A cottage or town house in your city.' },
  work: { size: 'small', name: 'Work it', blurb: "Put in an extra shift: it makes a night's worth now, if it has what it needs." },
  mushrooms: { size: 'small', name: 'Lay mushroom beds', blurb: 'Once a mine\'s first level is worked out, lay mushroom beds in the old galleries: one worker grows 3 rations of dried mushrooms a night, light to carry and they keep.' },
  improve: { size: 'big', name: 'Improve', blurb: 'Raise a building a level: each level takes as many big tasks as its number (level 2: two), all spent at once, so save them up.' },
  deepen: { size: 'big', name: 'Sink the shaft', blurb: 'Dig your mine a level deeper, shored up with timber, to reach more ore.' },
  caravan: { size: 'medium', name: 'Caravan', blurb: 'Send goods to a neighbour as a gift: they keep them. (To barter, trade with the merchants who call.)' },
  troops: { size: 'medium', name: 'Send troops', blurb: "Lend people, weapons and armour to a neighbour's palisade, with food to live on." },
  outpost: { size: 'big', name: 'Found outpost', blurb: 'Extend your territory.' },
  expedition: { size: 'big', name: 'Expedition', blurb: 'Take on a monster lair for loot.' },
  recon: { size: 'small', name: 'Scout the camp', blurb: 'Watch a monster camp from cover: how many there are, how they guard, what they hoard. Every war council near it learns from it.' },
  raid: { size: 'medium', name: 'Raid the camp', blurb: "March on a monster camp from your palisade with your own fighters and the troops on your walls. The hoard is shared by how many soldiers each village sent." },
  siege: { size: 'big', name: 'Lay siege', blurb: 'Storm a stronghold. Its walls triple its strength: bring rams, siege towers or cannon to break them, and muskets for the assault.' },
  move: { size: 'medium', name: 'Break camp', blurb: 'Hitch the oxen and roll the wagon train to a new camp: the wagons fall in behind the hearth wagon and spread out round it when they get there. Not in winter.' },
  teardown: { size: 'small', name: 'Pull down', blurb: 'Take a building apart for half of what went into it.' },
  refit: { size: 'small', name: 'Refit the workshop', blurb: 'Install a fitting in a workshop wagon (a forge, a loom, a carpenter\'s bench, a smoking rack or a field oven), or take it out: it goes back in the stores.' },
  hay: { size: 'small', name: 'Make hay', blurb: 'Scythe a meadow and dry the grass: winter feed for the oxen and sheep. Only in summer and autumn, and the hex grazes bare for a while after.' },
}

/** A team of this many people lays one hex of dirt road a day (more or fewer, pro rata by the hour). */
export const ROAD_TEAM = 10

/** Winter fuel: wood or peat, this many people to the unit burned on the winter night. */
export const FUEL_PEOPLE = 100

export const SIZE_RANK: Record<TaskSize, number> = { small: 1, medium: 2, big: 3 }

// ------------------------------------------------------------------ habits

export type HabitEffect = 'rain' | 'movement' | 'library' | 'morale' | 'trade' | 'health'
export const HABIT_PRESETS: { id: string; name: string; effect: HabitEffect; blurb: string }[] = [
  { id: 'water', name: 'Drink water', effect: 'rain', blurb: 'Rain: +20% garden crops; on a field, +20% to what is sown in spring rain and to what is reaped in autumn rain' },
  { id: 'walk', name: 'Walk / exercise', effect: 'movement', blurb: 'Units and caravans move faster' },
  { id: 'read', name: 'Read', effect: 'library', blurb: 'Library: +5% output' },
  { id: 'devotions', name: 'Devotions', effect: 'morale', blurb: 'Chapel: +morale' },
  { id: 'friends', name: 'Contact a friend', effect: 'trade', blurb: 'Trade routes: cheaper caravans' },
  { id: 'sleep', name: 'Bed on time', effect: 'health', blurb: 'Villagers recover from raids' },
]
export const MAX_HABIT_SLOTS = 13
export const PERFECT_DAYS_PER_SLOT = 7
/** Perfect task days in a row: each adds this much to the night's work... */
export const STREAK_STEP = 0.1
/** ...up to this much (+100%). */
export const STREAK_MAX = 1
/** The rain habit on a field: what's sown in spring rain comes up this much more, and a rainy reaping day in autumn
 *  reaps this much more (so 44% more with both). Summer rain does nothing for a field. */
export const RAIN_BONUS = 0.2
