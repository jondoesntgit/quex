# Backward compatibility: what to clean up after the playtest season

Everything in the code that exists only so that **old worlds, old events or old saved data** keep working.
When a playtest season ends and its worlds are retired (or reset), work down this list and delete what is no
longer needed. **Add a line here whenever you add a shim**: a `…_FROM` cutoff, a one-time conversion, a
fallback for a field that older saves lack, a renamed id kept for old data, or a display-time fix for old text.

Why the shims exist: the game server (`quex-act`) holds each online world's state and applies the rules as they
are now, so a rule change takes effect from deploy without a cutoff. But the offline build (`LocalStore`)
replays a local log of every event from the start, `seed()` in `src/server/act.ts` can rebuild a world from its
events, and saved state carries whatever shape it had. The cutoffs and conversions keep those replays and old
saves giving players the villages they had.

Cleanup rule of thumb: once no world, offline log or save from before a cutoff can be loaded any more, delete
the cutoff and keep only the "after" branch; delete one-time conversions and their `GameState` flags; make
optional fields required (with a default in `newGame` / `join`); delete the display-time rewrites.

## Rule cutoffs (`…_FROM`): events before them follow the old rule

| Constant | Where | Since | What the old rule was |
| --- | --- | --- | --- |
| `WEEKLY_TOKENS_FROM` | reducer.ts | 2026-11-18 | half-done tokens spendable alone; tokens expired after a day |
| `KEEP_TOKENS_FROM` | reducer.ts | 2026-11-21 | unspent tokens cleared each Saturday night |
| `SABBATH_FROM` | reducer.ts | 2026-11-21 | Saturday had tasks and counted like any day |
| `SETTLE_SATURDAY_FROM` | reducer.ts (`tick`) | 2026-12-08 | newcomers came the night after winter (Sunday), if the Saturday winter night hadn't gone hungry (`hungryWinter`) |
| `LATE_TICKS_FROM` | reducer.ts | 2026-11-19 | yesterday's tasks couldn't be ticked after its night |
| `CATCH_UP_FROM` (`canFillIn`, `amendNights`, `Player.nights`) | reducer.ts | 2026-12-10 | only yesterday's tasks could be ticked late, and they earned 0.85 × the score gained of one night's work (no morale, streak or habits); nights before it kept no `nights` starts, so a streak filled in across them counts from 0 |
| `BRIDGES_FROM` | reducer.ts | 2026-11-19 | a road over a river took a small task |
| `TREES_FROM` | reducer.ts | 2026-11-19 | felling cleared the whole hex; saplings became forest in 3 days |
| `DEPLETION_FROM` (and `PURSE_FROM`) | deposits.ts | 2026-11-22 | deposits and game never ran out; no merchant purse |
| `ROLELESS_FROM` (`onRole`) | reducer.ts | 2026-11-22 | village roles: other roles' buildings cost double, own made +25% |
| `CITY_FROM` | reducer.ts | 2026-11-22 | people counted in households of 5 (`HEADS`), no cities |
| `CHEESE_FROM` | reducer.ts | 2026-11-23 | cheese and salt in old units (`CHEESE_RATIONS`, `SALT_PER_OLD`) |
| `STARTER_FROM` | reducer.ts | 2026-11-23 | the square was three town houses on one hex |
| `FOOD_FROM` | reducer.ts | 2026-11-24 | old food rules; new villages started with less grain and no field |
| `EXACT_SIZE_FROM` | reducer.ts | 2026-11-26 | a bigger action could pay for a smaller task |
| `EAT_FRESH_FROM` (`eatFoodOld`) | reducer.ts | 2026-11-27 | each food in turn gave a third of the meal (fresh first), then they filled up, so preserved food went while fresh food spoiled |
| `SQUARE_FROM` | reducer.ts (`join`, `starterFor(…, corner)`) | 2026-11-27 | a new village's well stood on its own hex, homes one to a hex, hexes on any level |
| `CLOTHES_FROM` | clothes.ts (`tick`, `welcome`, `shortfall`, `giveClothes`) | 2026-12-14 | nobody wore out clothes or shoes; newcomers brought none |
| `RAIDS_FROM` | reducer.ts | 2026-11-27 | one village's `expedition` took on a lair; troops sent home were home at once (no walk, no `homeward` goods) and stayed till their food ran out; lairs raided villages in spring too; a night raid took a fifth of one good (from it, orcs and goblins come in force and every able adult turns out: `nightRaid`); troops carried raw metal and leather (`OLD_GEAR`), from it soldiers' kit (`GEAR` = `KIT`). A detachment that left before it keeps its old gear (it doesn't count in a fight, and goes home with them). From it, camps grow stronger day by day (`grewOn`) and night raids grow more frequent week by week; a workshop built from it waits for an order (`order: ''`), while one built before carries on with its first recipe (outfitters, which had no recipes before, are set to wait in `warnOfOrcs`) |

- Caravans take no action from 2026-12-17: an `act` caravan event may still carry a `tokenId` (older apps send one); `validateAct` and `act` ignore it and never spend it. Caravans already on the road keep their old `arriveAt` / `homeAt` (real minutes); new ones go by nights (`nightAfter`). `Village.oxenBack` is no longer set or checked.
- `IMPROVE_AT_ONCE_FROM` (reducer.ts, 2026-12-17): from then an `improve` act spends all the big actions the level takes at once (`improveTokens`); before, each big task added to `Building.improving` and the level came with the last. A building's `improving` from before still counts toward its next level. Once the old worlds are gone, drop the old branch and `improving`.
- Nomad world generation (2026-12-17): old mines are made at depth 3 or 4 (they were 1 or 2), and old lumber camps, hunting lodges, beehives and docks (`OldMine.kind`/`level`) are added on their own random stream. A replay (`seed()`, an offline `nomad-` log) of a reopen from before reopens it deeper, and a building put up before on a hex that is now an old building's would replay as a reopen. No cutoff: harmless for the live world, whose state is held on the server.
- `PROVISIONS_FROM` (reducer.ts, 2026-12-17): from then a caravan eats only the provisions its trip needs (`eatOnly`), the rest staying in the stores; before, everything packed was taken. Once the old worlds are gone, drop the check.
- `LUMBER_FROM` (reducer.ts, 2026-12-17): from then a settled world's lumber camps fell the trees they cut (a nomad world's always did); before, they cut forever. Once the old worlds are gone, drop the check.
- `LIVESTOCK_FROM` (reducer.ts, 2026-12-16): a sheep pen built from then gets an empty `herd`; an older pen with no `herd` on record still reads as `START_FLOCK` (herds.ts `flock`). Once the old worlds are gone, drop `START_FLOCK` and default to an empty flock.
- `SHARE_FROM` (reducer.ts, 2026-12-15): nomad buildings built from then start `closed` (kept to their camp); older ones have no flag and stay open. Once the old worlds are gone, build every one closed.

## One-time conversions and grants (run on the first event after their cutoff; flag on `GameState`)

| Function | Flag | What it does |
| --- | --- | --- |
| `givePurses` | `purses` | every village gets a merchant purse |
| `convertToCities` | `headsScaled` | ×`HEADS` people, crews, troops, jobs; gives each village a city |
| `convertCheese` | `cheeseRations` | cheese and salt into rations and pinches |
| `placeStarters` | `startersPlaced` | lays the square out across the city's cobbles |
| `foodUpdate` | `foodUpdate` | up to 100 loads of grain and a field; Arrivals note (kind `food`) |
| `giveWells` | `wellsGiven` | a well for every pen, dairy and stable without water |
| `giveStaff` | `staffGiven` | people (and a House) for villages short of workers |
| `warnOfOrcs` | `orcWarning` | the orc warning note (Arrivals kind `orcs`) to every village, and each one's nearest orc camp revealed |
| `seamCoal` | `coal` (the list itself) | coal came in (2026-12-02): a tenth of the stone deposits nobody had built on or was digging become coal seams, chosen once and kept in `GameState.coal`; `levelWorld` lays them on the world every load. Runs in `upgradeState` |
| `mergeCokeOvens` | `cokeMerged` | the coke oven became the charcoal kiln's level 2 (2026-12-17): every standing coke oven becomes a `charcoal_kiln` at level 2 ordered to `coke`. Runs in `upgradeState` |
| `mergeMines` | `minesMerged` | the copper, iron and silver mines became one `mine` (2026-12-01): every standing one is renamed. Old events that build `copper_mine` / `iron_mine` / `silver_mine` are read as `mine` (`OLD_MINES`, `currentNames` in reducer.ts) |
| `stockTools` | `toolsStocked` | tools stopped being `Village.tools` flags and became goods (2026-12-01): each village that had tools is given the goods for its crews, the flags are cleared. Old `equip` events are refused |
| `removeScoutCamps` | `scoutsGone` | the Scout camp was taken out of the game (2026-12-01): every one standing is pulled down, its timber refunded and a medium token given back (slot 99). `scout_camp` is no longer a `BuildingId`, so the conversion reads it as a string |
| `moveWells` | `wellsMoved` | moves each 3+ hex square's well to the corner (levelling the odd hex, `levelled`), lays its homes out again, turns finished granaries into barns and neighbouring Houses into cobbles and cottages |
| `shareRumours` | none (`GameState.rumoured` itself, deleted once done) | rumours became each player's own (2026-12-09): the old shared `GameState.rumoured` is handed out to the camps whose own `Village.rumours` lie within 3 hexes of each hex, then deleted. Runs in `upgradeState`. Old log lines still read "At X, Ann heard: …" |
| `giveClothes` | `Village.clothed` (per village, so new ones get theirs too) | a spare set of clothes and a pair of shoes for everyone, once, when wear began (`CLOTHES_FROM`) |
| `moralePercent` | `moralePercent` | morale became a percentage of output (2026-12-08; it was 0-100 for ×0.75 to ×1.25, growth needed 45): each village's morale m becomes 75 + m/2. Runs in `upgradeState` |
| `giveLivestock` | `livestock` | animals became counted (2026-12-16): each village with a stable gets 10 donkeys (its mules, 2,000 lb) and, with a cart shed, 4 oxen (its carts). New worlds start with the flag set. Runs in `upgradeState` |
| (in `shift`, at the spring sowing) | `Village.flaxSeed` | linseed for each flax field, once, when seed began to be kept (2026-12-14): villages growing flax had none to sow |

All of them are called at the top of `apply()`. Arrivals.tsx has the matching one-off notes (`update`, `food`).

## Fields older saves may lack (read with a fallback)

- `Player.joined` (missing for early players): `dueTicks` in `src/server/act.ts` leaves a never-ticked player without it to their own app.
- `Player.taskStreak` (2026-11-25): unset is 0.
- `Village.foundedAt` (2026-11-25): `foundedAt()` reads the founding line from the log instead.
- `Village.greeted`, `Village.city`, `Village.paved`, `Village.homes`, `Village.tools` and similar: `?? []`.
- `Village.starter.square` (2026-11-27): unset means the old square (well on the village hex, no open ground kept round it).
- `GameState.levelled` (2026-11-27): unset means no hex was levelled.
- `GameState.roadWork` (2026-11-27): unset in older worlds; `digRoads` fills it once from each team's `Village.roadDone`
  (the part-dug hex it was on). `roadDone` is now just a copy of the shared work on the team's next hex.
- `Building.sown`: unset counts as fully sown (fields built before sowing existed), but unsown for fields finished from `FIELD_SOW_FROM` (`sownOf` in `workers.ts`); `SOWN_ALLOWED` lists two fields (Cassie's, nomad world) let off as a one-time allowance.
- `Building.dig` (2026-12-01): unset means the mine or quarry works its own hex. From then on nothing new is built on a mountain (mines and quarries go at its foot and dig the hex next door); mines and quarries already on mountains stay and keep working.
- `Caravan.cap` (2026-12-02): what a caravan can carry home for its hosts; caravans sent before it have none, so `returnCap` works it out from their crew.
- `DayRecord.slots`: `dayScore` treats it as empty if missing (some test fixtures, very old days).
- `Village.work` (2026-12-08, nomad camps): unset in states saved before work areas; `inWork` in `src/game/nomad.ts`
  falls back to the old circle (within `CAMP_RADIUS` of the hearth wagon) until the next event sets it.
- `Village.moved` (nomad camps): unset means the camp has never rolled, so it keeps the full work area (`MOVED_WORK` in `game/nomad.ts`, used by `setWork`); set on setting out.

## Kept ids and buildings

- Ore ids `copper_ore`, `iron_ore`, `silver_ore` stand for malachite, hematite and galena (the ids predate the minerals).
- Grain ids (2026-12-14): `grain` is wheat, `flour` wheat flour, `bread` wheat bread, and `biscuit` is biscuit baked from any grain; barley and maize came later with their own flour and bread. The world's `'grain'` deposit (`Resource`) is wild wheat.
- `BuildingDef.legacy` (the House): not offered any more except to a village with no room for a city; old ones still stand.
- `ram` and `siege_tower` stay goods (2026-12-02): a siege party now builds its engines on site (`siegeEngines`), but stored ones from before still count, and rams still go along on camp raids. The Siege workshop's old `ram` / `siege_tower` orders fall back to its first recipe.
- The Granary is `legacy` too since 2026-11-27 (the Barn, on the cobbles, replaced it): old ones that didn't fit as barns still stand and store food.
- `coke_oven` is `legacy` since 2026-12-17 (a level-2 charcoal kiln bakes coke): kept so old events and any oven built after the merge still work.
- `hay_barn` is the nomad camp's Barn (renamed 2026-12-17 when it began to keep other goods and shelter animals).
- `Village.role` and `ROLE_TOWN` names ("Mine", "Trading Post"...) from when villages had roles.

- Wool deposits were taken out of every world on 2026-11-27 (stripped at the end of `generateWorld`, so nothing else moves).
  An old offline log's hand-gathering of wool from one is now ignored; `Resource` still lists `'wool'`.

## Display-time fixes for old saved text

- `OLD_LINES` in `src/ui/Panels.tsx` (`logLine`): log lines saved before 2026-11-26 said "A dirt road was laid."
  and didn't name who; they're reworded on show ("Abigail laid a dirt road."). Anything else old gets "Name: " in front.

## Links and installs from before the game moved to /game/ (2026-12-02)

- The landing page (`index.html`, inline script) forwards any address with a game query (`seed`, `at`, `invite`,
  `guardian`, `preview`, sign-in `code`/`token_hash`, an auth `#access_token`…) to `/game/` with the rest kept, so
  shared links, invites and sign-in emails sent before the move still work. It also forwards home-screen apps
  installed before the move (their start address is `/`). Keep the iOS app (`capacitor:`) branch: that one stays.
- `public/sw.js` serves the cached game for `/` when offline, for those same old home-screen apps.
- quex.jamwheeler.com (the Pages project `quex`, `moved/`) 302s (later 301s) every path, query and #hash to playquex.com
  (2026-12-08), so links, invites, sign-in emails and home-screen apps from the old address land on the new one.
  Keep it while anyone might still have such a link; retiring it means deleting the Pages project and the Route 53
  record.

## Client storage keys

- `quex:state:v2:<world>` (the cached server state) and `quex:outbox:v1:<world>` (unsent actions) in
  `src/app/supabase.ts`; the offline build's `META_KEY` / `EVENTS_KEY` in `src/app/store.ts`. Bumping a
  version strands the old key: clear it or migrate it when you do.
