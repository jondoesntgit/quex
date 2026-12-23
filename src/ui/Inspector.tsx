import { useState } from 'react'
import { WALL_NAME, wallsFor, type BuildingId, type Wall, ACTIONS, BUILDINGS, DEEPEN_COST, DEPTH_YIELD, MUSHROOMS, FOOD, FOOD_SCALE, GATHER, GEM_ODDS, GOOD_LABEL, HEADS, kitCount, ORES, stationOres, type ActionKind, type BuildingDef, type Good, type Goods, seedOf, seedPerField } from '../game/data'
import { CART_LOAD, DONKEY_LOAD, LEADS } from '../game/livestock'
import { HANDCART, RAIN_SPOILS, goblinsNear, storeWagonsHome, stow } from '../game/cover'
import { fmtLb, perStep, qtyOf, shown, shownStock, STEP, stepOf } from '../game/units'
import { actCost, wallsOfAct, buildSize, reopens, RAIDS_FROM, fieldRain, sownOf, WELCOME_DAYS, WELCOME_MORALE, welcomeOpen, actionSize, buildCost, buildSiteError, buildingAt, palisades, scoutRadius, scoutsNew, caravanCarry, caravanMinutes, caravanNights, nightAfter, caravanTier, clayLeft, digHex, ENGINE, siegeEngines, provisionsFor, packFood, cartsFor, hiveReach, workable, clayRenews, mountainSpring, cellIndex, fmtCost, fmtGoods, inTerritory, landAt, logText, validate, villageAt } from '../game/reducer'
import { hasTrees, isDeposit, MOUNTAIN_TERRAIN, treeCount } from '../world/land'
import { distance, neighbours } from '../world/hex'
import { DUNGEON, GAME_REGROW, about, gameLeft, gameMax, leftAt, levels, maxDepth, mixAt } from '../game/deposits'
import type { Home, Player } from '../game/types'
import { GEAR, RATION, foodValue, garrison, nightsOf, stationed, troopsAt } from '../game/garrison'
import { RAID_RANGE, campAt, campsInReach, fittingText, forecast, quartermaster, type Group } from '../game/camps'
import { STRATEGIES, type Strategy } from '../game/battle'
import { WEIGHT, weightOf } from '../game/market'
import { WALLS, strongholdAt, wallsAfter } from '../game/strongholds'
import { refineTips } from '../game/advisor'
import { CARRY_EACH, jobs, needOf, people, spare, staffing } from '../game/workers'
import { SEASON_ICON, weekSeason, weekday } from '../game/calendar'
import { SHEEP_PER_SHEPHERD, heads, pastureCap, penCrew } from '../game/herds'
import { THIRSTY, WATER_NAME, hasWater, waterAt } from '../game/water'
import { eventId, type Game } from '../app/store'
import { outcome } from '../game/preview'
import { CITY_RADIUS, HOMES, centreOf, findHome, findUpgrade, groundOf, hexAt, paveable, type HomeKind } from '../game/city'
import { Confirm, type ConfirmProps } from './Confirm'
import { useStep } from './Advisor'
import { ActionStrip } from './ActionStrip'
import { canPay, lastCaravan, mixText, oreHint, remember, shareSpot, spendables, tryAction } from './helpers'
import { Icon } from './Icon'
import { clockTime } from './Caravans'
import { ReportPlayer } from './Report'
import { CampCard } from './Camp'
import { WishesLine } from './Wishes'
import { ShareSwitch } from './Tonight'
import { HAY_LAND, reaches } from '../game/nomad'


/** What a deposit is good for (shown on the hex card). */
const DEPOSIT_NOTE: Record<string, string> = {
  iron: 'Iron deposit: rusty limonite at the surface to gather by hand. A Deep iron mine (big task) reaches hematite, and black magnetite deeper down. A Bloomery works them all into iron.',
  copper: 'Copper deposit: green malachite at the surface to gather by hand. A Copper mine (big task) reaches brassy chalcopyrite deeper down, which needs a Roasting heap before the Smelter, and carries a little silver. Copper plus a little tin makes bronze.',
  silver: 'Silver! Galena, heavy grey lead ore rich in silver. A Silver mine (big task) digs it, and a Silver refinery turns it into silver, the coin every merchant takes.',
  tin: 'Tin! Rare: gather it (small task) and trade it. A little tin turns copper into bronze.',
  stone: 'Building stone: a Quarry could go here (medium task), or gather stone by hand (small task).',
  clay: 'River clay: gather it (small task) for a Brick kiln.',
  salt: 'Salt: gather it (small task), or build Salt pans on the shore (medium task). One pinch salts a ration: dairies use it for cheese, and a smokehouse can cure game with it.',
}

const TERRAIN_NAME: Record<string, string> = {
  deep: 'Deep sea', ocean: 'Sea', shallow: 'Shallows', beach: 'Beach', grass: 'Grassland', meadow: 'Meadow',
  forest: 'Forest', swamp: 'Swamp', hills: 'Hills', desert: 'Desert', savannah: 'Savannah', rock: 'Mountain',
  tundra: 'Tundra', snow: 'Snowfield',
}

export function Inspector({ game, p, col, row, tap, onClose, notify, welcome: welcomeFirst }: {
  game: Game; p: Player; col: number; row: number; /** where on the map it was tapped (px, unlifted), so a home goes there */ tap?: { x: number; y: number }; onClose: () => void; notify: (s: string) => void
  /** open straight on a welcoming caravan to the village here (from the log) */
  welcome?: boolean
}) {
  const { world, state } = game
  const i = cellIndex(world, col, row)
  const cell = world.cells[i]
  const known = state.revealed.includes(i)
  const [mode, setMode] = useState<'main' | 'build' | 'gather' | 'caravan' | 'troops' | 'welcome' | 'war'>(welcomeFirst ? 'welcome' : 'main')
  /** the war council opened from a camp's hex puts that camp first */
  const [warFocus, setWarFocus] = useState<number | undefined>(undefined)
  // the yes/no window shown before anything is spent
  const [confirm, setConfirm] = useState<Omit<ConfirmProps, 'onNo'> | null>(null)
  /** what to build walls of, in the Build menu (unset: as listed) */
  const [wall, setWall] = useState<Wall | undefined>(undefined)
  /** the chosen material, where this can be built of it */
  const mat = (action: ActionKind, building?: BuildingId) => (wall && wallsFor(wallsOfAct(action, building)).includes(wall) ? wall : undefined)
  const v = state.villages[p.villageId]
  const season = weekSeason(game.today(p.id))
  const here = buildingAt(state, col, row)
  // any hex of a village's city is that village: tapping its cobbles names it and offers caravans and troops
  const village = villageAt(state, col, row) ?? Object.values(state.villages).find((x) => x.city?.includes(row * world.width + col)) ?? null
  const lair = state.lairs.find((l) => l.col === col && l.row === row && !l.cleared)
  const fort = known ? strongholdAt(world, i) : null
  const siege = fort ? state.sieges?.[i] : undefined
  const land = landAt(world, state, i, game.today(p.id))
  const terr = land.terrain
  const trees = hasTrees(land)
  const stand = state.woods?.[i]
  const count = trees ? treeCount(land) - (land.stumps ?? 0) : 0
  const treeNote = stand?.young ? `${stand.young} saplings (trees by winter)`
    : trees ? `${count} tree${count === 1 ? '' : 's'}${land.stumps ? `, ${land.stumps} stump${land.stumps === 1 ? '' : 's'}` : ''}` : null
  const mine = inTerritory(v, col, row)
  const inCity = !!v.city?.includes(i)
  /** can cobblestone go on this hex at all (land, near the square, not yet cobbled)? the card says why not when it can't yet */
  const cobbleOk = !inCity && !!v.city?.length && cell.tier > 0 && distance(cell, v) <= CITY_RADIUS && paveable(cell)
  const left = known ? leftAt(world, state, i) : null
  const wild = known ? gameMax(world, i) : 0

  const share = async () => {
    const text = village ? `Come settle near ${village.name} in Quex!` : 'Check out this spot in Quex:'
    const msg = await shareSpot(game, { col, row }, text)
    if (msg) notify(msg)
  }

  /** greyed out when there's no action to pay for it: still opens, to look at what it would take */
  const cant = (size: 'big' | 'medium' | 'small') => (canPay(p, size) ? '' : ' cant')
  /** the build menu holds every size: grey it only with no whole action at all */
  const cantAny = spendables(p).some((t) => t.strength >= 1) ? '' : ' cant'

  /** `at`: a different hex to act on (the war council scouts and raids the camp's hex, not the palisade's) */
  const run = async (action: ActionKind, extra: Parameters<typeof tryAction>[5] = {}, need?: 'big' | 'medium' | 'small', at?: { col: number; row: number }, stay = false) => {
    const r = tryAction(game, p, action, at?.col ?? col, at?.row ?? row, extra, need)
    // the window closes whatever happens: a "yes" that can't go through says why instead of hanging there
    setConfirm(null)
    if (!r.ev) return notify(r.error ?? 'Not possible')
    try {
      await game.dispatch(r.ev)
    } catch (e) {
      console.error(e)
      return notify("That didn't go through: try again")
    }
    const last = game.state.log[game.state.log.length - 1]
    if (last) notify(logText(game.state, last.text))
    if (!stay) setMode('main')
  }

  /** Show what an action would spend and give, and only spend it on a yes. */
  const ask = (action: ActionKind, extra: Parameters<typeof tryAction>[5] = {}, need?: 'big' | 'medium' | 'small', title?: string, at?: { col: number; row: number }, stay = false) => {
    const r = tryAction(game, p, action, at?.col ?? col, at?.row ?? row, extra, need)
    if (!r.ev || !r.tok) return notify(r.error ?? 'Not possible')
    const o = outcome(world, state, p, action, at?.col ?? col, at?.row ?? row, extra, { size: r.tok.size, strength: r.tok.strength, merged: !!r.tok.tok2 }, game.now().toISOString())
    const res = land.resource
    const what = extra.building ? `Build a ${BUILDINGS[extra.building].name}?`
      : extra.home ? `Build a ${HOMES[extra.home.kind].name.toLowerCase()}?`
      : action === 'gather' && res && GATHER[res] ? `Gather ${GOOD_LABEL[GATHER[res]!].toLowerCase()}?`
      : action === 'road' && r.tok.size === 'medium' ? 'Build a bridge?'
      : ASK_TITLE[action] ?? `${ACTIONS[action].name}?`
    setConfirm({ title: title ?? what, ...o, onYes: () => void run(action, extra, need, at, stay) })
  }
  const dialog = confirm && <Confirm {...confirm} onNo={() => setConfirm(null)} extra={<ActionStrip game={game} p={p} readOnly />} />

  if (!known) {
    return (
      <Shell strip={<ActionStrip game={game} p={p} />} onClose={onClose} title="Unexplored" onShare={share}>
        <p className="muted">Mist hides this hex.</p>
        <ActionButton game={game} p={p} action="scout" col={col} row={row} onRun={() => run('scout')} />
      </Shell>
    )
  }

  const owner = village ? state.players[village.playerId] : null
  // who has a hand in this hex, and what is on it
  const who = (vv: NonNullable<typeof village>) => (vv.id === v.id ? 'you' : state.players[vv.playerId]?.name ?? vv.name.replace(/'s .*$/, ''))
  const possessive = (vv: NonNullable<typeof village>) => (vv.id === v.id ? 'your' : `${who(vv)}'s`)
  const outpostHere = Object.values(state.villages).find((vv) => vv.outposts.some((o) => o.col === col && o.row === row)) ?? null
  const roadOf = Object.values(state.villages).find((vv) => vv.roads.includes(i)) ?? null
  const paved = Object.values(state.villages).some((vv) => vv.paved?.includes(i))
  // territory: the nearest village whose land reaches here (yours first when it's a tie)
  const claim = Object.values(state.villages).filter((vv) => inTerritory(vv, col, row))
    .sort((x, y) => distance(x, cell) - distance(y, cell) || Number(y.id === v.id) - Number(x.id === v.id))[0] ?? null
  const title = village ? (village.col === col && village.row === row ? village.name : `${owner ? owner.name : village.name.replace(/'s .*$/, '')}'s city`)
    : known && strongholdAt(world, i) ? strongholdAt(world, i)!.name
    : lair ? `${lair.kind[0].toUpperCase()}${lair.kind.slice(1)} lair`
    : here ? BUILDINGS[here.building.type].name
    : outpostHere ? 'Outpost'
    : roadOf ? `${TERRAIN_NAME[terr]} with a ${paved ? 'paved ' : ''}road`
    : TERRAIN_NAME[terr]
  const ownerLine = village ? `🏠 ${village.id === v.id ? 'Your village' : `${who(village)}'s village`}${village.col === col && village.row === row ? '' : ' (its city)'}`
    : fort || lair ? null
    : here ? `🏗 ${here.village.id === v.id ? 'Yours' : `${who(here.village)}'s`}${claim && claim.id !== here.village.id ? `, in ${possessive(claim)} territory` : ''}`
    : outpostHere ? `⛺ ${outpostHere.id === v.id ? 'Your' : `${who(outpostHere)}'s`} outpost`
    : roadOf ? `🛤 ${possessive(roadOf)[0].toUpperCase()}${possessive(roadOf).slice(1)} road${claim && claim.id !== roadOf.id ? `, in ${possessive(claim)} territory` : ''}`
    : claim && !(world.nomad && claim.id !== v.id) ? `🚩 ${claim.id === v.id ? 'Your territory' : `${who(claim)}'s territory`} (${claim.name})`
    : world.nomad ? null
    : '🏳 Unclaimed land: no village reaches here'
  const sub = [title !== TERRAIN_NAME[terr] && TERRAIN_NAME[terr], `height ${cell.tier}`, land.resource && `${land.resource} deposit`, treeNote, cell.riverTo !== -1 && cell.tier > 0 && 'river'].filter(Boolean).join(' · ')

  const acts: ActionKind[] = []
  /** things you collect (their own sub-menu) and things you make or lay (inside Build) */
  const gatherActs: ActionKind[] = [], workActs: ActionKind[] = []
  // scouting is only offered where it would uncover something
  const canScout = scoutsNew(world, state, col, row, scoutRadius(v, 1))
  const ownMine = here && here.village.id === v.id && BUILDINGS[here.building.type].mine && here.building.progress >= 1 ? here.building : null
  const dungeon = state.dungeons?.[i]
  if (fort && !siege?.fallen) acts.push('siege', ...(canScout ? ['scout' as const] : []))
  else if (lair) acts.push(game.now().toISOString() >= RAIDS_FROM ? 'recon' : 'expedition', ...(canScout ? ['scout' as const] : []))
  else if (village && village.id !== v.id) acts.push('caravan', 'troops')
  else {
    if (canScout) acts.push('scout')
    if (trees && !here && !village) gatherActs.push('chop', 'clear')
    if (mine && terr === 'swamp' && !here && !village) gatherActs.push('rice', 'peat')
    if (mine && land.resource && land.resource !== 'stone' && GATHER[land.resource]) gatherActs.push('gather')
    if (mine && left?.ore === 'stone' && left.surface >= 1) gatherActs.push('pick')
    if (mine && clayLeft(world, state, i) !== null) gatherActs.push('dig_clay')
    if (mine && !here && !village && !trees) workActs.push('plant')
    if (cell.tier > 0 && !mine && !v.nomad) acts.push('outpost')
    // a nomad camp makes hay on the grass round it
    if (mine && v.nomad && HAY_LAND.includes(terr) && !trees && !here && !village) gatherActs.push('hay')
    // dirt roads are dug by the road team (the plan above); by hand, only stone
    // on a building's hex, paving is offered on the card itself (a road through a field joins two cities)
    if (cell.tier > 0 && !v.paved?.includes(i) && !inCity && !here) workActs.push('pave')
    if (mine && cell.tier > 0 && !waterAt(world, state, i) && (!hasWater(world, state, i) || (here && THIRSTY.has(here.building.type)))) workActs.push('well')
    if (ownMine && (ownMine.depth ?? 1) < maxDepth(game.world)) acts.unshift('deepen')
    if (ownMine && ownMine.type === 'mine' && !ownMine.beds && (levels(world, state, digHex(world, ownMine))?.[1] ?? 1) < 0.5) acts.push('mushrooms')
    if (here && here.village.id === v.id && here.building.progress >= 1 && (here.building.level ?? 1) < (BUILDINGS[here.building.type].maxLevel ?? 1)) acts.unshift('improve')
    if (here && here.village.id === v.id && here.building.progress >= 1 && workable(here.building)) acts.unshift('work')
    if (dungeon && dungeon.villageId === v.id && dungeon.raids > 0) acts.unshift('expedition')
  }


  if (mode === 'build') {
    // homes go in the city now; the old House only for a village with no open land beside it for a city
    const stuck = (v.city?.length ?? 0) < 2 && !neighbours(world.cells[cellIndex(world, v.col, v.row)].col, world.cells[cellIndex(world, v.col, v.row)].row).some(([c, r]) => c >= 0 && r >= 0 && c < world.width && r < world.height && paveable(world.cells[cellIndex(world, c, r)]))
    // wagons are a nomad camp's; a camp has no use for the old House and Granary
    const defs = Object.values(BUILDINGS).filter((d) => (!d.legacy || (stuck && !v.nomad)) && (!d.wagon || !!v.nomad) && (!d.camp || !!v.nomad))
    // only what this hex could take: no silver mine without silver, no dock inland. What it's short of
    // (materials, a building it needs first) still shows, greyed, with the reason on the button
    const fits = defs.filter((d) => !buildSiteError(game.world, game.state, v, d, col, row) && !(here && here.building.type === d.id && here.building.progress >= 1))
    const ok = (d: (typeof defs)[number]) => !!tryAction(game, p, 'build', col, row, { building: d.id, material: mat('build', d.id) }, buildSize(game.world, game.state, v, d, col, row)).ev
    const sorted = [...fits.filter(ok), ...fits.filter((d) => !ok(d))]
    const hidden = defs.length - fits.length
    const ownHere = !!here && here.village.id === v.id
    const bldgs = mine && !village && (!here || ownHere) && !inCity
    return (
      <Shell strip={<ActionStrip game={game} p={p} />} onClose={onClose} title={`Build on ${TERRAIN_NAME[terr]}`}>
        <button className="btn ghost" onClick={() => setMode('main')}>← back</button>
        <p className="muted" style={{ margin: '4px 0' }}>Pick something to see what it costs and what you get. Nothing is spent until you say yes.</p>
        <div className="row" style={{ gap: 4, flexWrap: 'wrap', alignItems: 'center', margin: '4px 0' }}>
          <span className="muted">Build of:</span>
          {([undefined, 'wood', 'stone', 'brick'] as const).map((m) => (
            <button key={m ?? 'listed'} className={`btn small ${wall === m ? 'primary' : ''}`} onClick={() => setWall(m)}
              title={m ? `Walls of ${m} where it can be (furnaces, kilns and forges take stone or brick; piers, mines, fences and wagons only wood)` : 'Each as listed'}>
              {m ? WALL_NAME[m] : 'As listed'}
            </button>
          ))}
        </div>
        {(inCity || (cobbleOk && !village)) && (
          <>
            <h3 className="sub">City</h3>
            <div className="actions">
              {!inCity && <WorkButton game={game} p={p} action="cobble" col={col} row={row} material={mat('cobble')} onPick={() => ask('cobble', { material: mat('cobble') })} />}
              {inCity && <UpgradeButton game={game} p={p} hex={i} col={col} row={row} material={mat('upgrade')} onPick={(h, index) => ask('upgrade', { home: h, replace: index, material: mat('upgrade') }, HOMES.townhouse.size)} />}
              {inCity && (['cottage', 'townhouse', 'barn'] as HomeKind[]).map((k) => <HomeButton key={k} game={game} p={p} kind={k} hex={i} col={col} row={row} tap={tap} material={mat('home')} onPick={(h) => ask('home', { home: h, material: mat('home') }, HOMES[k].size)} />)}
            </div>
          </>
        )}
        {cell.tier > 0 && (() => {
          const inPlan = (v.roadPlan ?? []).includes(i)
          const next = inPlan ? (v.roadPlan ?? []).filter((j) => j !== i) : [...(v.roadPlan ?? []), i]
          const w = game.world.width
          const ev = { t: 'roadplan' as const, id: eventId(), at: game.now().toISOString(), playerId: p.id, plan: next.map((j) => ({ col: j % w, row: Math.floor(j / w) })) }
          const err = inPlan ? null : validate(game.state, game.world, ev)
          return (
            <div className="actions">
              <button className="btn small action" disabled={!!err} title={err ?? undefined}
                onClick={() => { void game.dispatch(ev) }}>
                {inPlan ? 'Take off the road plan' : 'Add to the road plan'}
                <small>{err ?? (inPlan ? 'the team will skip this hex' : `a team of villagers digs it as no. ${next.length}; no action needed`)}</small>
              </button>
            </div>
          )
        })()}
        {workActs.length > 0 && (
          <>
            <h3 className="sub">Roads, wells and trees</h3>
            <div className="actions">
              {workActs.map((a) => <WorkButton key={a} game={game} p={p} action={a} col={col} row={row} material={mat(a)} onPick={() => ask(a, { material: mat(a) })} />)}
            </div>
          </>
        )}
        {bldgs ? (
          <>
            <h3 className="sub">{ownHere ? `Replace the ${BUILDINGS[here!.building.type].name}` : 'Buildings'}</h3>
            {ownHere && <p className="muted" style={{ margin: '0 0 4px' }}>Building over it pulls it down at no cost in actions, and every material that went into it comes back.</p>}
            <div className="actions">
              {sorted.map((d) => <BuildButton key={d.id} game={game} p={p} def={d} col={col} row={row} material={mat('build', d.id)} onRun={() => ask('build', { building: d.id, material: mat('build', d.id) }, buildSize(game.world, game.state, v, d, col, row))} />)}
            </div>
            {sorted.length === 0 && <p className="muted">Nothing can be built on this hex.</p>}
            <p className="muted">{hidden > 0 ? `${hidden} other buildings need different ground (a deposit, the shore, a river, open land). ` : ''}Any village can build anything it has the ground for. Neighbours who each specialise and trade get further than going it alone.</p>
          </>
        ) : <p className="muted">{village ? 'The village square: homes go on the cobblestone around it.' : inCity ? 'Workshops need open ground; homes go here.' : here ? 'There is a building here already.' : 'Buildings can only go up inside your territory.'}</p>}
        {dialog}
      </Shell>
    )
  }

  if (mode === 'war' && palisades(v)) {
    return <WarCouncil game={game} p={p} focus={warFocus} onBack={() => setMode('main')} onClose={onClose} dialog={dialog}
      ask={(a, extra, need, title, at, stay) => ask(a, extra, need, title, at, stay)} />
  }

  if (mode === 'gather') {
    return (
      <Shell strip={<ActionStrip game={game} p={p} />} onClose={onClose} title={`Gather on ${TERRAIN_NAME[terr]}`}>
        <button className="btn ghost" onClick={() => setMode('main')}>← back</button>
        <p className="muted" style={{ margin: '4px 0' }}>What do you want to gather here? You'll see what you'd get, and what it uses up, before anything is spent.</p>
        <div className="actions">
          {gatherActs.map((a) => <GatherButton key={a} game={game} p={p} action={a} col={col} row={row} onPick={() => ask(a)} />)}
        </div>
        {dialog}
      </Shell>
    )
  }

  if (mode === 'troops' && village) {
    return <TroopsForm game={game} p={p} to={village.id} onBack={() => setMode('main')} onSend={(troops, goods) => run('troops', { to: village.id, troops, goods })} />
  }

  if (mode === 'caravan' && village) {
    return <CaravanForm game={game} p={p} to={village.id} onBack={() => setMode('main')} onSend={(goods, crew, food, wagons) => run('caravan', { to: village.id, goods, crew, food, ...(wagons ? { wagons } : {}) })} />
  }
  if (mode === 'welcome' && village && welcomeOpen(state, v, village, game.now().toISOString())) {
    return <CaravanForm game={game} p={p} to={village.id} welcome onBack={() => setMode('main')} onSend={(goods, crew, food, wagons) => run('caravan', { to: village.id, goods, crew, food, ...(wagons ? { wagons } : {}), welcome: true })} />
  }

  return (
    <Shell strip={<ActionStrip game={game} p={p} />} onClose={onClose} title={title} onShare={share}>
      {ownerLine && <p style={{ margin: '2px 0' }}>{ownerLine}</p>}
      <p className="muted" style={{ margin: 0 }}>{sub}</p>
      {!here && !village && land.resource && DEPOSIT_NOTE[land.resource] && isDeposit(land.resource, land.feature) && (
        <p className="deposit" style={{ margin: '4px 0' }}>⛏ {DEPOSIT_NOTE[land.resource]}</p>
      )}
      {!village && <Reserves left={left} wild={wild} game={wildNow(game, p, i)} building={here?.building.type}
        reach={left && DIGGER[left.ore] ? digReach(left.ore, buildSiteError(world, state, v, BUILDINGS[left.ore === 'stone' ? 'quarry' : 'mine'], col, row), MOUNTAIN_TERRAIN.includes(land.terrain)) : ''} />}
      {known && clayLeft(world, state, i) !== null && (
        <p className="muted" style={{ margin: '4px 0' }}>
          {mountainSpring(world, i) ? '💧 A small spring trickles down the rock here, with white kaolin clay along it' : clayRenews(world, i) ? '🏺 Clay along the water here' : '🏺 Clay under the soil here (a dug pit seeps back one load each winter)'}: {Math.floor(clayLeft(world, state, i)!) || 'dug out'}{clayLeft(world, state, i)! >= 1 ? ' left' : ''}{clayRenews(world, i) ? ', and more every winter' : ''}.
        </p>
      )}
      {known && (() => {
        const today = game.today(p.id)
        const w = waterAt(world, state, i, today)
        const near = hasWater(world, state, i, today)
        const herd = here && THIRSTY.has(here.building.type)
        if (!w && !herd) return null
        return (
          <p className={herd && (!near || near.dry) ? 'deal-no' : 'muted'} style={{ margin: '4px 0' }}>
            {w ? `💧 ${w.kind === 'pond' ? 'A pond (an old clay pit, filled with rain)' : w.kind === 'well' ? 'A well' : `Fresh water: ${WATER_NAME[w.kind]}`}${w.dry ? ', dried up in the summer heat' : w.kind === 'pond' ? ': it dries up on summer days' : ''}.` : ''}
            {herd && (near && !near.dry ? ` The herd drinks from ${WATER_NAME[near.kind]}.` : near ? ` ${WATER_NAME[near.kind][0].toUpperCase() + WATER_NAME[near.kind].slice(1)} has dried up: the herd gives half until it fills.` : ' No fresh water within a hex: the herd gives half. Dig a well (medium task, 3 stone).')}
          </p>
        )
      })()}
      {inCity && <p className="muted" style={{ margin: '4px 0' }}>🧱 Cobbled city: homes can stand here{(v.homes ?? []).length ? ` (${v.homes!.length} in the city so far)` : ''}.</p>}
      {v.paved?.includes(i) && <p className="muted" style={{ margin: '4px 0' }}>A paved road: caravans along it carry more and go faster.</p>}
      {(() => {
        // other players' road plans through this hex: put it on yours too, and the teams dig it together
        const others = Object.values(state.villages).filter((x) => x.id !== v.id && x.roadPlan?.includes(i))
        if (!others.length) return null
        const names = others.map((x) => `${state.players[x.playerId]?.name ?? x.name}'s (no. ${x.roadPlan!.indexOf(i) + 1})`).join(' and ')
        const mineToo = v.roadPlan?.includes(i)
        return <p className="muted" style={{ margin: '4px 0' }}>🛠 On {names} road plan.{mineToo ? ' On yours too: your teams dig it together.' : ' Add it to your plan and your teams dig it together.'}</p>
      })()}
      {village && <p style={{ margin: '4px 0' }}>👥 {Math.floor(village.population)}{village.away ? ` (${village.away} away)` : ''} · morale {village.morale}%</p>}
      {village && <WishesLine them={village} you={v} />}
      {village && village.playerId !== p.id && <ReportPlayer game={game} playerId={village.playerId} notify={notify} />}
      {here && here.building.progress < 1 && <p style={{ margin: '4px 0' }}>Half built — spend another medium/big task to finish.</p>}
      {here && <p className="muted" style={{ margin: '4px 0' }}>{BUILDINGS[here.building.type].blurb}</p>}
      {here && here.village.id === v.id && here.building.progress >= 1 && needOf(here.building) > 0 && (
        needOf(here.building, season) === 0
          ? <p className="muted" style={{ margin: '4px 0' }}>{SEASON_ICON[season]} Nothing to do here in {season}: its {needOf(here.building)} people are free for other work.</p>
          : (
            <p className={staffing(v, here.building, season) < 1 ? 'deal-no' : 'muted'} style={{ margin: '4px 0' }}>
              👥 {jobs(v, season)[here.building.id] ?? 0} of {needOf(here.building, season)} workers {SEASON_ICON[season]}{staffing(v, here.building, season) < 1 ? `: it makes ${Math.round(staffing(v, here.building, season) * 100)}% (Village tab: Workers)` : ''}.
            </p>
          )
      )}
      {here && here.village.id === v.id && here.building.progress >= 1 && BUILDINGS[here.building.type].harvest && (
        <p className="muted" style={{ margin: '4px 0' }}>
          🌾 {season === 'spring' ? `Sowing now: ${Math.round(sownOf(here.building) * 100)}% sown so far (a full crew sows it all in one night on a perfect day; on a slower day more hands go out to the fields, as many as you have; seed sown on a day of the rain habit comes up 20% more).`
            : season === 'summer' ? `${Math.round(sownOf(here.building) * 100)}% sown${fieldRain(here.building) > 1 ? `, ${Math.round((fieldRain(here.building) - 1) * 100)}% more for the spring rain` : ''}. Nothing to do until the harvest.`
            : season === 'autumn' ? `Harvest: a full crew reaps it Thursday and Friday; the rain habit on a reaping day reaps 20% more. It was ${Math.round(sownOf(here.building) * 100)}% sown (unsown ground still gives a quarter)${fieldRain(here.building) > 1 ? `, ${Math.round((fieldRain(here.building) - 1) * 100)}% more for the spring rain` : ''}.`
            : 'Resting for the winter. It is sown again in spring.'}
        </p>
      )}
      {here && here.village.id === v.id && here.building.progress >= 1 && BUILDINGS[here.building.type].herd && (
        <p className="muted" style={{ margin: '4px 0' }}>
          {heads(here.building) === 0 && <b>No sheep yet: buy some from the herders (Village → Livestock). </b>}
          🐑 {heads(here.building)} sheep, a shepherd to every {SHEEP_PER_SHEPHERD}: {penCrew(here.building)} to tend them.{!v.nomad && ` Your pasture feeds ${pastureCap(world, state, v, (c, r) => inTerritory(v, c, r))} in all (the hexes within a hex of a well or pen that have nothing built on them).`} The flock grows by half each spring, and the oldest tenth is culled each autumn.
        </p>
      )}
      {here && here.village.id === v.id && BUILDINGS[here.building.type].recipes && (
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', margin: '4px 0' }}>
          <span className="muted">{here.building.order === '' ? 'Making nothing yet: pick what it makes' : 'Making:'}</span>
          {BUILDINGS[here.building.type].recipes!.filter((r) => (!r.nomad || v.nomad) && (!r.fitting || r.fitting === here.building.fitting)).map((r) => {
            const on = here.building.order !== '' && (here.building.order ?? BUILDINGS[here.building.type].recipes![0].id) === r.id
            const locked = !!r.level && (here.building.level ?? 1) < r.level
            return <button key={r.id} className={`btn ${on ? 'primary' : ''}`} disabled={locked} title={locked ? `Improve it to level ${r.level} first` : `${fmtCost(r.consumes)} → ${fmtGoods(r.produces)} a night`}
              onClick={() => !on && void game.dispatch({ t: 'order', id: eventId(), at: game.now().toISOString(), playerId: p.id, building: here.building.id, recipe: r.id })}>{r.name}</button>
          })}
        </div>
      )}
      {here && here.village.id === v.id && <ShareSwitch game={game} p={p} b={here.building} />}
      {here && here.village.id === v.id && BUILDINGS[here.building.type].crops && (() => {
        // maize and barley only in a nomad world, from the islands' traders
        const b = here.building, crops = BUILDINGS[b.type].crops!.filter((c) => !c.nomad || world.nomad)
        const now = crops.find((c) => c.id === b.order) ?? crops[0]
        const pick = (id: string) => ({ t: 'order' as const, id: eventId(), at: game.now().toISOString(), playerId: p.id, building: b.id, recipe: id })
        const open = !validate(game.state, game.world, pick(crops.find((c) => c.id !== now.id)!.id))
        return (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', margin: '4px 0' }}>
            <span className="muted">Growing:</span>
            {crops.map((c) => <button key={c.id} className={`btn ${c.id === now.id ? 'primary' : ''}`} disabled={c.id !== now.id && !open}
              title={`A full crew reaps ${fmtGoods(c.produces)} a night at harvest; sown with ${seedPerField(c.id)} ${GOOD_LABEL[seedOf(c.id)].toLowerCase()}`}
              onClick={() => c.id !== now.id && void game.dispatch(pick(c.id))}>{c.name}</button>)}
            {!open && <span className="muted">The crop is in: pick again once winter clears the field.</span>}
          </div>
        )
      })()}
      {here && here.building.type === 'beehive' && here.building.progress >= 1 && (
        <p className="muted" style={{ margin: '4px 0' }}>
          🐝 Level {here.building.level ?? 1}: the bees work everything within {hiveReach(here.building)} hex{hiveReach(here.building) === 1 ? '' : 'es'} (anyone's orchards +40%, berries +20%, garden plots +15%, flax +10%; not in winter).
          {(here.building.level ?? 1) < 3 && ` At level ${(here.building.level ?? 1) + 1} it has more skeps, and the bees reach ${(here.building.level ?? 1) + 1} hexes.`}
        </p>
      )}
      {here && here.building.progress >= 1 && BUILDINGS[here.building.type].maxLevel && (() => {
        // the next level: all its big tasks at once, and what it costs
        const def = BUILDINGS[here.building.type], lv = here.building.level ?? 1
        if (lv >= def.maxLevel!) return <p className="muted" style={{ margin: '4px 0' }}>Level {lv}, as high as it goes.</p>
        const need = Math.max(1, Math.ceil(lv + 1 - (here.building.improving ?? 0) - 1e-9)), cost = def.levelCost?.[lv + 1]
        return <p className="muted" style={{ margin: '4px 0' }}>Level {lv} of {def.maxLevel}. Improve it to level {lv + 1} with {need} big action{need === 1 ? '' : 's'} at once{cost ? ` and ${fmtCost(cost)}` : ''}.</p>
      })()}
      {here && BUILDINGS[here.building.type].mine && <Shaft game={game} i={digHex(world, here.building)} depth={here.building.depth ?? 1} sinking={here.building.sinking ?? 0} beds={!!here.building.beds} />}
      {here && BUILDINGS[here.building.type].smelts && here.village.id === v.id && <Works game={game} p={p} station={here.building.type} />}
      {dungeon && (
        <p style={{ margin: '4px 0' }}>
          🕳 Below: {DUNGEON[dungeon.kind].name}. {dungeon.raids > 0
            ? <>Strength {Math.round(dungeon.strength)}, loot for about {dungeon.raids} more raid{dungeon.raids === 1 ? '' : 's'} ({fmtGoods(DUNGEON[dungeon.kind].loot)} each). An expedition (big task) goes down the shaft.</>
            : <>Picked clean.</>}
        </p>
      )}
      {fort && <Siege game={game} p={p} fort={fort} siege={siege} />}
      {lair && (() => {
        const c = campAt(state, col, row)
        if (!c) return null
        const fc = forecast(state, c, [], 'assault', game.now().toISOString())
        const quiet = c.state.quietUntil && game.now().toISOString() < c.state.quietUntil
        return (
          <>
            <p style={{ margin: '4px 0' }}><b>{c.name[0].toUpperCase() + c.name.slice(1)}</b>: strength about {approx(fc.strength)} (known {KNOWN[fc.intel]}).{quiet ? ' Scattered after a raid, for now.' : ''}</p>
            <p className="muted" style={{ margin: '4px 0' }}><Icon name={c.trophy} size={16} /> Its hoard holds {GOOD_LABEL[c.trophy].toLowerCase()}, found at no other camp: merchants pay well for it. Raids march from a palisade within {RAID_RANGE} hexes, with soldiers neighbours send to its walls.</p>
          </>
        )
      })()}
      <CampCard game={game} p={p} col={col} row={row} notify={notify} ask={(a, extra, need, title) => ask(a, extra ?? {}, need, title)} />
      <div className="actions">
        {mine && !village && here && here.building.progress < 1
          ? <button className={`btn medium action${cant(BUILDINGS[here.building.type].size)}`} onClick={() => ask('build', { building: here.building.type }, BUILDINGS[here.building.type].size, `Finish the ${BUILDINGS[here.building.type].name}?`)}>Finish building<small>would cost {fmtGoods(buildCost(v, BUILDINGS[here.building.type], game.now().toISOString()), 0.5)}</small></button>
          : (cell.tier > 0 || terr === 'shallow') && !(village && village.id !== v.id) && (!lair && !(fort && !siege?.fallen)) && (workActs.length > 0 || inCity || (cobbleOk && !village) || (mine && !village && (!here || here.village.id === v.id)))
            && <button className={`btn medium action${cantAny}`} onClick={() => setMode('build')}>Build…<small>{here ? 'build over it: its materials come back' : 'buildings, roads, wells, trees'}</small></button>}
        {here && here.village.id === v.id && here.building.type === 'palisade' && here.building.progress >= 1 && (
          <button className="btn medium action" onClick={() => { setWarFocus(undefined); setMode('war') }}>War council…<small>raid the monster camps nearby, with the soldiers on your walls</small></button>
        )}
        {lair && palisades(v) > 0 && (() => { const c = campAt(state, col, row); return c && distance(c.lair, v) <= RAID_RANGE })() && (
          <button className="btn medium action" onClick={() => { setWarFocus(campAt(state, col, row)!.idx); setMode('war') }}>Plan a raid…<small>from your palisade: the war council</small></button>
        )}
        {gatherActs.length > 0 && <button className="btn small action" onClick={() => setMode('gather')}>Gather…<small>{gatherActs.length === 1 ? 'one thing to gather here' : `${gatherActs.length} things to gather here`}</small></button>}
        {village && village.id !== v.id && welcomeOpen(state, v, village, game.now().toISOString()) && (
          <button className="btn small action" onClick={() => setMode('welcome')}>Send a welcoming caravan…<small>they're new here: no action needed, and it lifts your village's morale (+{WELCOME_MORALE}%)</small></button>
        )}
        {here && cell.tier > 0 && !v.paved?.includes(i) && !inCity && (
          <WorkButton game={game} p={p} action="pave" col={col} row={row} label={`Pave a road through the ${BUILDINGS[here.building.type].name.toLowerCase()}`}
            note={`2 stone: the ${BUILDINGS[here.building.type].name.toLowerCase()} stays and keeps working, and a paved road runs on through it (to join two cities, say)`}
            onPick={() => ask('pave', {}, undefined, `Pave a road through the ${BUILDINGS[here.building.type].name.toLowerCase()}?`)} />
        )}
        {acts.map((a) => a === 'caravan'
          ? <button key={a} className="btn small action" onClick={() => setMode('caravan')}>Send caravan…<small>{(() => { const n = caravanNights(p, v, village!, game.now().toISOString(), world, state); return n === 1 ? 'no action: there and back tonight' : `no action: ${n} nights on the road` })()}</small></button>
          : a === 'troops'
            ? <button key={a} className={`btn medium action${cant('medium')}`} disabled={!palisades(village!)} onClick={() => setMode('troops')}>Send troops…<small>{palisades(village!) ? `medium task · ${troopsAt(state, village!)} on their walls` : 'They have no palisade to hold them'}</small></button>
            : <ActionButton key={a} game={game} p={p} action={a} col={col} row={row} onRun={() => a === 'work' && here ? ask('work', {}, undefined, `Work an extra shift at the ${BUILDINGS[here.building.type].name.toLowerCase()}?`) : run(a)} />)}
      </div>
      {dialog}
    </Shell>
  )
}

const wildNow = (game: Game, p: Player, i: number) => gameLeft(game.world, game.state, i, game.today(p.id))

/** A stronghold: its strength, its walls, and what the village could bring against them. */
function Siege({ game, p, fort, siege }: { game: Game; p: Player; fort: NonNullable<ReturnType<typeof strongholdAt>>; siege?: { strength: number; fallen?: string; by?: string } }) {
  if (siege?.fallen) return <p className="muted" style={{ margin: '4px 0' }}>🏳 Fallen: taken by {game.state.villages[siege.by ?? '']?.name ?? 'someone'}. Only ruins and ravens now.</p>
  const v = game.state.villages[p.villageId]
  const g = v.goods
  const strength = siege?.strength ?? fort.strength
  const cannon = Math.min(Math.floor(g.cannon ?? 0), Math.floor((g.cannonballs ?? 0) / 2), Math.floor((g.gunpowder ?? 0) / 2))
  const built = siegeEngines(game.world, game.state, v, fort.i)
  const walls = wallsAfter({ ram: Math.floor(g.ram ?? 0) + built.ram, siege_tower: Math.floor(g.siege_tower ?? 0) + built.siege_tower }, cannon)
  return (
    <div className="shaft">
      <p style={{ margin: '2px 0' }}>🏰 A warlord's stronghold. Strength {Math.round(strength)}, and its walls triple it (x{WALLS}).</p>
      <p className="muted" style={{ margin: '2px 0' }}>
        Your party would build {built.siege_tower} siege towers and {built.ram} rams before the walls ({built.wood ? 'timber cut nearby, ' : ''}{fmtCost(built.cost) || 'nothing'} from your stores; each tower {fmtGoods(ENGINE.siege_tower)}, each ram {fmtGoods(ENGINE.ram)}),
        {' '}and bring {Math.floor(g.ram ?? 0) + Math.floor(g.siege_tower ?? 0) ? `${Math.floor(g.ram ?? 0)} rams and ${Math.floor(g.siege_tower ?? 0)} towers already built, ` : ''}{cannon} cannon ready to fire (each needs 2 cannonballs and 2 powder),
        {' '}{Math.min(Math.floor(g.musket ?? 0), Math.floor(g.gunpowder ?? 0), Math.floor(g.shot ?? 0))} muskets with powder and shot. The walls would stand at x{walls}.
      </p>
      <p className="muted" style={{ margin: '2px 0' }}>Its hoard: {fmtGoods(fort.loot)}. Powder, shot and engines are spent in the assault, win or lose.</p>
    </div>
  )
}

/** A mine's shaft, level by level: what's left, what it's made of, and how deep it reaches. */
function Shaft({ game, i, depth, sinking, beds }: { game: Game; i: number; depth: number; sinking: number; beds: boolean }) {
  const lv = levels(game.world, game.state, i)
  const left = leftAt(game.world, game.state, i)
  if (!lv || !left) return null
  const working = lv.findIndex((n) => n > 0.5)
  const next = depth < maxDepth(game.world) ? DEEPEN_COST[depth + 1] : null
  const nomad = !!game.world.nomad
  return (
    <div className="shaft">
      {lv.map((n, k) => (
        <div key={k} className={`shaft-level ${k > depth ? 'unreached' : ''} ${k === working ? 'working' : ''}`}>
          <b>{k === 0 ? 'Surface' : `Level ${k}`}</b>
          <span className="muted">
            {n < 0.5 ? 'worked out' : `about ${Math.round(n)} · ${mixText(mixAt(left.ore, k))}`}
            {k > depth && n >= 0.5 ? ' · sink the shaft to reach' : k === working && k <= depth ? ' · digging now' : ''}
          </span>
        </div>
      ))}
      {beds && <p className="muted" style={{ margin: '4px 0 0' }}>🍄 Mushroom beds in the old galleries: one worker grows {MUSHROOMS} rations of dried mushrooms a night.</p>}
      {nomad && <p className="muted" style={{ margin: '4px 0 0' }}>Level {depth}: it brings up ×{DEPTH_YIELD[depth]} what a new mine does with the same crew{GEM_ODDS[depth] ? `, and turns up rough gems ${Math.round(GEM_ODDS[depth] * 100)}% of nights` : ''}.</p>}
      {next && (nomad
        ? <p className="muted" style={{ margin: '4px 0 0' }}>Sinking it to level {depth + 1} takes {depth + 1} big tasks{sinking ? ` (${sinking} done)` : ''}{sinking ? '' : `, and ${fmtCost(next)} to shore it up with the first`}: then ×{DEPTH_YIELD[depth + 1]} the ore, and gems {Math.round(GEM_ODDS[depth + 1] * 100)}% of nights.{game.world.cells[i].feature?.startsWith('mountain') ? ' Deep under a mountain, who knows what the miners might break into.' : ''}</p>
        : <p className="muted" style={{ margin: '4px 0 0' }}>Sinking it to level {depth + 1} takes a big task and {fmtCost(next)} to shore it up.{game.world.cells[i].feature?.startsWith('mountain') ? ' Deep under a mountain, who knows what the miners might break into.' : ''}</p>)}
    </div>
  )
}

/** What a smelting station works, and whether the village has what each ore needs. */
function Works({ game, p, station }: { game: Game; p: Player; station: Parameters<typeof stationOres>[0] }) {
  const v = game.state.villages[p.villageId]
  return (
    <div className="shaft">
      {stationOres(station).map((g) => {
        const h = oreHint(v, g)!
        const have = shown(v.goods[g] ?? 0, STEP)
        return (
          <div key={g} className="shaft-level">
            <b><Icon name={g} /> {GOOD_LABEL[g]}{have ? ` ×${have}` : ''}</b>
            <span className="muted">{ORES[g]!.yield} {GOOD_LABEL[ORES[g]!.metal].toLowerCase()} each, {ORES[g]!.fuel} charcoal{h.missing.length ? ` · needs a ${h.missing.map((id) => BUILDINGS[id].name).join(' and a ')}` : ''}</span>
          </div>
        )
      })}
    </div>
  )
}

const ORE_NAME: Record<string, string> = { copper: 'malachite', iron: 'limonite', tin: 'tin', silver: 'galena', stone: 'stone', coal: 'coal' }
const DIGGER: Record<string, string> = { copper: 'a mine', iron: 'a mine', silver: 'a mine', coal: 'a mine', stone: 'a quarry', tin: '' }

/** How much the land here still holds, roughly. */
/** How the deep part of a hex's deposit can be reached, for the hex card: '' if a quarry or mine could go right here. */
function digReach(ore: string, siteError: string | null, mountain: boolean): string {
  if (!siteError) return ''
  if (ore === 'stone') return mountain ? 'a quarry at the foot of the rock, next to it, cuts into it'
    : /next to/.test(siteError) ? 'only a quarry can reach it, and quarries stand by rock or hills: there are none next to this hex' : `only a quarry can reach it, but not here: ${siteError.toLowerCase()}`
  return mountain ? 'a mine at the foot of the mountain, on a hex next to it, digs into it' : `a mine could reach it, but not here: ${siteError.toLowerCase()}`
}

function Reserves({ left, wild, game: animals, building, reach = '' }: {
  left: ReturnType<typeof leftAt>; wild: number; game: number; building?: string
  /** why the deep part can't be dug from this hex ('' if a quarry or mine could go here) */
  reach?: string
}) {
  const lines: string[] = []
  if (left && (left.ore !== 'stone' || left.surface + left.deep > 0)) {
    const name = ORE_NAME[left.ore]
    const loose = left.ore === 'stone' ? 'loose stone' : `${name} at the surface`
    if (left.surface >= 1) lines.push(`${about(left.surface)} ${loose}`)
    else if (left.start > 0) lines.push(left.ore === 'stone' ? 'picked clean of stone' : `${name}: worked out at the surface`)
    if (left.deep >= 1 && DIGGER[left.ore]) lines.push(`${about(left.deep)} more below${building && ['quarry', 'mine'].includes(building) ? '' : reach ? ` (${reach})` : ` (needs ${DIGGER[left.ore]}: Build it here)`}`)
    else if (left.deep < 1 && left.surface < 1 && left.ore !== 'stone') lines.push('nothing left')
  }
  if (wild > 0) lines.push(animals >= wild ? `game: ${wild} animals` : `game: ${Math.floor(animals)} of ${wild}, about ${GAME_REGROW} back a day`)
  if (!lines.length) return null
  return <p className="muted" style={{ margin: '4px 0' }}>⛰ {lines.join(' · ')}</p>
}

function Shell({ title, children, onClose, onShare, strip }: { title: string; children: React.ReactNode; onClose: () => void; onShare?: () => void; strip?: React.ReactNode }) {
  return (
    <div className="inspector" style={{ bottom: 'calc(64px + env(safe-area-inset-bottom))' }}>
      <button className="btn ghost close" onClick={onClose} aria-label="close">✕</button>
      {onShare && <button className="btn ghost share" onClick={onShare} title="Send someone a link to this hex">🔗 Share</button>}
      <h2>{title}</h2>
      {strip}
      {children}
    </div>
  )
}

function ActionButton({ game, p, action, col, row, onRun }: { game: Game; p: Player; action: ActionKind; col: number; row: number; onRun: () => void }) {
  const r = tryAction(game, p, action, col, row)
  const a = ACTIONS[action]
  // a road across a river is a bridge: a medium task
  const bridge = (action === 'road' || action === 'pave') && actionSize(game.world, action, col, row, game.now().toISOString(), game.state.villages[p.villageId]) === 'medium'
  const name = bridge ? 'Bridge' : a.name
  const blurb = bridge ? 'A wood and stone bridge carries the road over the river.' : a.blurb
  return (
    <button className={`btn ${bridge ? 'medium' : a.size} action`} disabled={!r.ev} onClick={onRun} title={r.error ?? blurb}>
      {name}
      <small>{r.error ?? blurb}</small>
    </button>
  )
}

const homeCache = new Map<string, Home | null>()
/** Where a home of this kind would go on this hex (the same answer until the game changes). */
function homeSpot(game: Game, v: NonNullable<ReturnType<typeof villageAt>>, kind: HomeKind, hex: number, tap?: { x: number; y: number }): Home | null {
  // where you tapped, if you did; else the middle of the hex
  const near = tap ? groundOf(v, tap.x, tap.y) : centreOf(game.world, v, hex)
  const key = `${game.meta.worldSeed}:${game.state.version}:${v.id}:${hex}:${kind}:${Math.round(near[0] / 3)},${Math.round(near[1] / 3)}`
  if (!homeCache.has(key)) {
    if (homeCache.size > 200) homeCache.clear()
    homeCache.set(key, findHome(game.world, v, kind, hex, near))
  }
  return homeCache.get(key) ?? null
}

/** A cottage or town house for this hex: where it would stand is worked out first, so the card can say if there's no room. */
function HomeButton({ game, p, kind, hex, col, row, tap, onPick, material }: { game: Game; p: Player; kind: HomeKind; hex: number; col: number; row: number; tap?: { x: number; y: number }; onPick: (h: Home) => void; material?: Wall }) {
  const v = game.state.villages[p.villageId]
  const def = HOMES[kind]
  const h = homeSpot(game, v, kind, hex, tap)
  const r = h ? tryAction(game, p, 'home', col, row, { home: h, material }, def.size) : null
  return (
    <button className={`btn ${r?.ev ? def.size : ''} action`} disabled={!r?.ev} onClick={() => h && onPick(h)} title={def.blurb}>
      {def.name}
      <small>{r?.ev ? `${def.storage ? `stores ${def.storage * FOOD_SCALE} rations` : `room for ${def.cap}`} · would cost ${fmtCost(h ? actCost('home', material, h) : def.cost)}` : h ? r?.error : 'No room on this hex'}</small>
    </button>
  )
}

const upgradeCache = new Map<string, { index: number; home: Home } | null>()
/** Rebuild a cottage on this hex as a town house, if there is one and there's room (shown only when there's a cottage). */
function UpgradeButton({ game, p, hex, col, row, onPick, material }: { game: Game; p: Player; hex: number; col: number; row: number; onPick: (h: Home, index: number) => void; material?: Wall }) {
  const v = game.state.villages[p.villageId]
  // only on a hex that has a cottage of its own
  if (!(v.homes ?? []).some((h) => h.kind === 'cottage' && hexAt(game.world, v, [h.x, h.y]) === hex)) return null
  const key = `${game.meta.worldSeed}:${game.state.version}:${v.id}:${hex}`
  if (!upgradeCache.has(key)) {
    if (upgradeCache.size > 100) upgradeCache.clear()
    upgradeCache.set(key, findUpgrade(game.world, v, hex))
  }
  const u = upgradeCache.get(key) ?? null
  const r = u ? tryAction(game, p, 'upgrade', col, row, { home: u.home, replace: u.index, material }, HOMES.townhouse.size) : null
  return (
    <button className={`btn ${r?.ev ? 'big' : ''} action`} disabled={!r?.ev} onClick={() => u && onPick(u.home, u.index)} title={ACTIONS.upgrade.blurb}>
      Rebuild a cottage as a town house
      <small>{r?.ev ? `+${HOMES.townhouse.cap - HOMES.cottage.cap} room · would cost ${fmtCost(actCost('upgrade', material))}` : u ? r?.error : 'No room for a town house in place of a cottage here'}</small>
    </button>
  )
}

/** A thing you can lay or dig (road, paving, well, trees): what it does, until you pick it. */
function WorkButton({ game, p, action, col, row, onPick, label, note, material }: { game: Game; p: Player; action: ActionKind; col: number; row: number; onPick: () => void; label?: string; note?: string; material?: Wall }) {
  const r = tryAction(game, p, action, col, row, { material })
  const bridge = (action === 'road' || action === 'pave') && actionSize(game.world, action, col, row, game.now().toISOString(), game.state.villages[p.villageId]) === 'medium'
  const a = ACTIONS[action]
  return (
    <button className={`btn ${r.ev ? (bridge ? 'medium' : a.size) : ''} action`} disabled={!r.ev} onClick={onPick} title={r.error ?? a.blurb}>
      {(!bridge && label) || (bridge ? (action === 'pave' ? 'Stone bridge' : 'Bridge') : action === 'pave' && game.state.villages[p.villageId]?.roads.includes(cellIndex(game.world, col, row)) ? 'Pave the road' : a.name)}
      <small>{r.error ?? (!bridge && note) ?? (bridge ? `A ${action === 'pave' ? 'stone' : 'wood and stone'} bridge carries the road over the river${action === 'pave' ? ' (2 stone, a medium task)' : ''}.` : a.blurb)}</small>
    </button>
  )
}

const GATHER_NAME: Partial<Record<ActionKind, string>> = { pick: 'Pick up loose stone', chop: 'Gather wood', rice: 'Gather wild rice', peat: 'Cut peat', clear: 'Clear the forest', dig_clay: 'Dig clay' }
/** The question each confirmation asks. */
const ASK_TITLE: Partial<Record<ActionKind, string>> = {
  pick: 'Pick up the loose stone?', chop: 'Cut wood here?', rice: 'Gather wild rice here?', peat: 'Cut peat here?', clear: 'Clear every tree here?', dig_clay: 'Dig clay?', road: 'Lay a dirt road?', pave: 'Lay a paved road?', cobble: 'Lay cobblestone here?', upgrade: 'Rebuild the cottage as a town house?',
  well: 'Dig a well?', plant: 'Plant trees?',
}

/** One thing you could gather here, with what you'd get from it (nothing is spent by looking). */
function GatherButton({ game, p, action, col, row, onPick }: { game: Game; p: Player; action: ActionKind; col: number; row: number; onPick: () => void }) {
  const r = tryAction(game, p, action, col, row)
  const i = cellIndex(game.world, col, row)
  const res = landAt(game.world, game.state, i).resource
  const name = action === 'gather' && res && GATHER[res] ? `Gather ${GOOD_LABEL[GATHER[res]!].toLowerCase()}` : GATHER_NAME[action] ?? ACTIONS[action].name
  const o = r.ev && r.tok ? outcome(game.world, game.state, p, action, col, row, {}, { size: r.tok.size, strength: r.tok.strength, merged: !!r.tok.tok2 }, game.now().toISOString()) : null
  return (
    <button className={`btn ${r.ev ? 'small' : ''} action`} disabled={!r.ev} onClick={onPick} title={r.error ?? ACTIONS[action].blurb}>
      {name}
      <small>{o ? `you'd get ${o.gets[0]}` : r.error}</small>
    </button>
  )
}

function BuildButton({ game, p, def, col, row, onRun, material }: { game: Game; p: Player; def: BuildingDef; col: number; row: number; onRun: () => void; material?: Wall }) {
  const v = game.state.villages[p.villageId]
  const size = buildSize(game.world, game.state, v, def, col, row)
  const r = tryAction(game, p, 'build', col, row, { building: def.id, material }, size)
  return (
    <button className={`btn ${r.ev ? size : ''} action`} disabled={!r.ev} onClick={onRun} title={def.blurb}>
      {reopens(game.world, game.state, v, def, col, row) ? `Open the old ${def.name.toLowerCase()}` : def.name}
      <small>{r.ev ? `would cost ${fmtCost(buildCost(v, def, game.now().toISOString(), { world: game.world, s: game.state, col, row }, material), r.tok?.strength ?? 1)}` : r.error}</small>
    </button>
  )
}

/** Lend people, weapons and armour to a neighbour's palisade, with food for them to live on. */
function TroopsForm({ game, p, to, onBack, onSend }: { game: Game; p: Player; to: string; onBack: () => void; onSend: (troops: number, g: Record<string, number>) => void }) {
  const v = game.state.villages[p.villageId]
  const host = game.state.villages[to]
  const [troops, setTroops] = useState(1)
  const [by, stepChips] = useStep(Math.floor(v.population))
  const [load, setLoad] = useState<Record<string, number>>({})
  const most = Math.max(0, people(v) - 2)
  const gear = GEAR.filter((g) => (v.goods[g] ?? 0) >= 1)
  const food = (Object.keys(v.goods) as Good[]).filter((g) => FOOD[g] && (v.goods[g] ?? 0) >= 1)
  const nights = nightsOf({ troops, food: Object.fromEntries(Object.entries(load).filter(([g]) => FOOD[g as Good])) })
  const step = (g: Good, d: number) => setLoad({ ...load, [g]: Math.max(0, Math.min(Math.floor(v.goods[g] ?? 0), (load[g] ?? 0) + d)) })
  const row = (g: Good) => (
    <div key={g} className="row" style={{ justifyContent: 'space-between' }}>
      <span><Icon name={g} /> {GOOD_LABEL[g]} <span className="muted">({shown(v.goods[g] ?? 0, STEP)})</span></span>
      <span className="row">
        <button className="btn icon" onClick={() => step(g, -1)}>−</button>
        <b style={{ width: 24, textAlign: 'center' }}>{load[g] ?? 0}</b>
        <button className="btn icon" disabled={(load[g] ?? 0) >= Math.floor(v.goods[g] ?? 0)} onClick={() => step(g, 1)}>+</button>
      </span>
    </div>
  )
  return (
    <Shell strip={<ActionStrip game={game} p={p} />} onClose={onBack} title={`Troops to ${host.name}`}>
      <button className="btn ghost" onClick={onBack}>← back</button>
      <p className="muted">They stay your people (counted at home as away, with houses kept for them), but they can't work while they're gone. They wait at {host.name}'s gate until it takes them in (or turns them back). Once on the walls they're its to command, on guard and on expeditions, and they eat only the food you send. When it runs out they walk home, with their weapons and armour.</p>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span><Icon name="people" /> Troops <span className="muted">(up to {most} of your people at home: two stay)</span></span>
        <span className="row">
          <button className="btn icon" disabled={troops <= 1} onClick={() => setTroops(Math.max(1, troops - by))}>−</button>
          <b style={{ minWidth: 24, textAlign: 'center' }}>{troops}</b>
          <button className="btn icon" disabled={troops >= most} onClick={() => setTroops(Math.min(most, troops + by))}>+</button>
        </span>
      </div>
      <div className="row" style={{ gap: 6, margin: '4px 0' }}><span className="muted">Move by</span> {stepChips}</div>
      <h4 style={{ margin: '8px 0 2px' }}>Weapons and armour</h4>
      {gear.length ? gear.map(row) : <p className="muted" style={{ margin: 0 }}>None in store. Spears, helmets, swords and mail come from a smithy; bows, shields, leather jerkins and ladders from an outfitter.</p>}
      <h4 style={{ margin: '8px 0 2px' }}>Food</h4>
      {food.length ? food.map(row) : <p className="muted" style={{ margin: 0 }}>No food in store.</p>}
      <p className={nights >= 1 ? 'deal-yes' : 'deal-no'} style={{ margin: '6px 0' }}>
        {nights >= 1 ? `Food for ${nights} night${nights === 1 ? '' : 's'} on the walls (${RATION} a night each).` : `Send at least a night's food: ${troops * RATION} worth.`}
      </p>
      <button className="btn primary" disabled={troops < 1 || troops > most || nights < 1}
        onClick={() => onSend(troops, Object.fromEntries(Object.entries(load).filter(([, n]) => n > 0)))}>Send {troops} troops</button>
    </Shell>
  )
}

function CaravanForm({ game, p, to, welcome, onBack, onSend }: { game: Game; p: Player; to: string; welcome?: boolean; onBack: () => void; onSend: (g: Record<string, number>, crew: number, food: Record<string, number>, wagons: number) => void }) {
  const v = game.state.villages[p.villageId]
  const dest = game.state.villages[to]
  const free = spare(v, weekSeason(game.today(p.id)))
  // a camp's store wagons can go too: a driver each, 2,000 lb under canvas, but their cover goes with them
  const wagonsHome = v.nomad ? storeWagonsHome(v, game.now().toISOString()) : 0
  const [wagons, setWagons] = useState(0)
  const [crew, setCrew] = useState(Math.min(1, free))
  const [by, stepChips] = useStep(Math.floor(v.population))
  const [load, setLoad] = useState<Record<string, number>>({})
  // provisions are packed for you (the lightest food first) until you change them by hand
  const [hand, setHand] = useState<Record<string, number> | null>(null)
  const [weekly, setWeekly] = useState<number | null>(null)
  const carry = caravanCarry(game.world, game.state, v, dest, Math.max(1, crew), wagons)
  const tier = caravanTier(game.world, game.state, v, dest)
  const now = game.now()
  const mins = caravanMinutes(p, v, dest, now.toISOString(), game.world, game.state)
  const nights = caravanNights(p, v, dest, now.toISOString(), game.world, game.state)
  const arrive = new Date(nightAfter(p, now.toISOString(), Math.ceil(nights / 2))), home = new Date(nightAfter(p, now.toISOString(), nights))
  const need = provisionsFor(Math.max(1, crew), mins)
  const food: Record<string, number> = hand ?? (packFood(v, need, load) ?? {})
  const setFood = (f: Record<string, number>) => setHand(f)
  const weight = weightOf(load) + weightOf(food)
  const packed = foodValue(food)
  // what holds the load back, in a line
  const room = carry.cap - weight
  const most = (g: Good) => Math.max(0, Math.min(left(g), Math.floor(room / Math.max(1e-9, WEIGHT[g]))))
  const limit = room > 1 ? `Room for ${fmtLb(room)} more.`
    : `Full.${!carry.donkeys && !carry.carts ? ' Donkeys (Village → Livestock) would carry far more.' : ''}${crew < free ? ` More people (${CARRY_EACH} lb each) would carry more.` : ''}${carry.carts && carry.road < 1 ? ' A road the whole way lets the carts carry their all.' : ''}`
  // the people it takes to carry what's loaded (each leads donkeys or drives a cart), as far as people are free
  let crewFor = Math.max(1, crew)
  while (crewFor < free && caravanCarry(game.world, game.state, v, dest, crewFor, wagons).cap < weight) crewFor++
  const last = lastCaravan(game, to)
  // what's left in store to load, once provisions are set aside
  const left = (g: Good) => Math.floor((v.goods[g] ?? 0) - (food[g] ?? 0) - (load[g] ?? 0))
  // provisions go by the ration (a tenth of a load of grain), what's eaten on the road
  const ration = (g: Good) => 1 / (FOOD[g]?.value ?? 1)
  const rationsLeft = (g: Good) => (v.goods[g] ?? 0) - (food[g] ?? 0) - (load[g] ?? 0)
  const bump = (state: Record<string, number>, g: Good, d: number) => Math.max(0, Math.round(((state[g] ?? 0) + d) * 100) / 100)
  const have = (Object.keys(v.goods) as Good[]).filter((g) => (v.goods[g] ?? 0) >= 1)
  const foods = have.filter((g) => FOOD[g])
  const pct = (x: number) => `${Math.round(x * 100)}%`
  const stepper = (state: Record<string, number>, set: (x: Record<string, number>) => void, g: Good, all = false, byRation = false) => {
    const k = byRation ? ration(g) : stepOf(g)
    const room = byRation ? rationsLeft(g) + 1e-9 : left(g)
    return (
    <span className="row">
      <button className="btn icon" onClick={() => set({ ...state, [g]: bump(state, g, -k) })}>−</button>
      <b style={{ minWidth: 24, textAlign: 'center' }}>{qtyOf(g, state[g] ?? 0)}</b>
      <button className="btn icon" disabled={room < k || weight + WEIGHT[g] * k > carry.cap} onClick={() => set({ ...state, [g]: bump(state, g, k) })}>+</button>
      {all && <button className="btn small" disabled={most(g) < 1} title="As many as there are and it carries" onClick={() => set({ ...state, [g]: (state[g] ?? 0) + most(g) })}>All</button>}
    </span>
    )
  }
  const send = () => {
    const goods = Object.fromEntries(Object.entries(load).filter(([, n]) => n > 0))
    remember(game, to, goods)
    if (weekly !== null) {
      const ev = { t: 'route' as const, id: eventId(), at: game.now().toISOString(), playerId: p.id, route: { to, goods, day: weekly } }
      if (!validate(game.state, game.world, ev)) void game.dispatch(ev)
    }
    onSend(goods, crew, Object.fromEntries(Object.entries(food).filter(([, n]) => n > 0)), carry.wagons)
  }
  return (
    <Shell strip={<ActionStrip game={game} p={p} />} onClose={onBack} title={welcome ? `Welcome ${dest.name}` : `Caravan to ${dest.name}`}>
      <button className="btn ghost" onClick={onBack}>← back</button>
      {!welcome && <p className="muted" style={{ margin: '4px 0' }}>Everything you load is handed over to {dest.name} when the caravan arrives: a gift, not a trade (to barter, use the merchants). The provisions feed the crew on the road there and back.</p>}
      {welcome && <p className="deal-yes" style={{ margin: '4px 0' }}>A welcoming caravan for new neighbours: it needs no action, and sending it lifts your village's morale by {WELCOME_MORALE}%. One to each new village, in its first {WELCOME_DAYS} days.</p>}
      <p className="muted" style={{ margin: '4px 0' }}>
        {welcome ? '' : 'A caravan takes no action: the people and animals that go are away until they\'re home. Once sent, it can\'t be called back, so they can load goods for the way home. '}
        {pct(carry.road)} of the way is on roads{carry.paved > 0 ? `, ${pct(carry.paved)} paved` : ''}{tier === 'medium' ? ': a road would make it a shorter trip' : ''}.
      </p>
      <p style={{ margin: '4px 0 8px' }}>
        {nights === 1 ? <>It goes <b>tonight</b>, there and back: it arrives as the day turns, and its people are home by morning.</> : <>It goes tonight and arrives <b>{clockTime(arrive, now)}</b>; its people are home again <b>{clockTime(home, now)}</b> <span className="muted">({nights} nights on the road)</span>.</>}
      </p>

      <h4 style={{ margin: '6px 0 2px' }}>People</h4>
      <div className="row" style={{ gap: 6, margin: '2px 0' }}><span className="muted">Move by</span> {stepChips}</div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span><Icon name="people" /> Going <span className="muted">({free} free; the rest are working)</span></span>
        <span className="row">
          <button className="btn icon" disabled={crew <= 1} onClick={() => setCrew(Math.max(1, crew - by))}>−</button>
          <b style={{ minWidth: 24, textAlign: 'center' }}>{crew}</b>
          <button className="btn icon" disabled={crew >= free} onClick={() => setCrew(Math.min(free, crew + by))}>+</button>
        </span>
      </div>
      {crewFor > crew && <button className="btn small" onClick={() => setCrew(crewFor)}>Take {crewFor} to carry it all</button>}
      <p className="muted" style={{ margin: '2px 0' }}>
        {free < 1 ? <span className="deal-no">Nobody is free to go: take someone off a building in the Village tab (Workers). </span> : null}
        Each carries {CARRY_EACH} lb, and leads {LEADS} donkeys or drives a cart{carry.donkeys ? `; ${carry.donkeys} donkey${carry.donkeys === 1 ? '' : 's'} go along, ${DONKEY_LOAD} lb each` : ''}{carry.carts ? (v.nomad ? `; ${carry.carts} cart${carry.carts === 1 ? '' : 's'} go along, carrying ${CART_LOAD} lb each with an ox or donkey to pull, ${HANDCART} pushed by hand` : `; ${carry.carts} ox cart${carry.carts === 1 ? '' : 's'} go along, up to ${CART_LOAD} lb each on roads (${pct(carry.road)} of this way)`) : ''}{carry.paved > 0 ? '; paved road half again' : ''}: up to <b>{fmtLb(carry.cap)}</b> in all. Loaded: {fmtLb(weight)}.
        {!carry.donkeys && !carry.carts ? ' Donkeys (from herders, kept in a stable) carry far more than people: see Livestock in the Village tab.' : ''}
        {carry.thirsty ? ' (Your animals are thirsty: a well by the stable lets them carry more.)' : ''}
      </p>
      {wagonsHome > 0 && !welcome && (
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span><Icon name="wheel" /> Store wagons <span className="muted">({wagonsHome} at home · {fmtLb(BUILDINGS.store_wagon.carries ?? 0)} each, under canvas, a driver each)</span></span>
          <span className="row">
            <button className="btn icon" disabled={wagons <= 0} onClick={() => setWagons(wagons - 1)}>−</button>
            <b style={{ minWidth: 24, textAlign: 'center' }}>{carry.wagons}</b>
            <button className="btn icon" disabled={wagons >= wagonsHome || wagons >= crew} onClick={() => setWagons(wagons + 1)}>+</button>
          </span>
        </div>
      )}

      <h4 style={{ margin: '6px 0 2px' }}>Provisions for the road {hand ? <button className="btn small" onClick={() => setHand(null)}>Pack for me</button> : <small className="muted">(packed for you: the lightest food first)</small>}</h4>
      <p className={packed + 1e-9 >= need ? 'deal-yes' : 'deal-no'} style={{ margin: '2px 0' }}>
        {packed + 1e-9 >= need ? `Packed: food for the trip there and back (${Math.round(packed * 10) / 10} of ${need} needed${packed > need + 0.05 ? '; only what they need is eaten, the rest stays home' : ''}).` : `Pack ${need} rations of food: ${crew} ${crew === 1 ? 'person' : 'people'}, one ration each a day, there and back. Packed: ${Math.round(packed * 10) / 10}.`}
      </p>
      {foods.length ? foods.map((g) => (
        <div key={`f-${g}`} className="row" style={{ justifyContent: 'space-between' }}>
          <span><Icon name={g} /> {GOOD_LABEL[g]} <span className="muted">({shownStock(g, v.goods[g] ?? 0)} rations)</span></span>
          {stepper(food, setFood, g, false, true)}
        </div>
      )) : <p className="muted" style={{ margin: 0 }}>No food in store to pack.</p>}

      <h4 style={{ margin: '6px 0 2px' }}>Goods for {dest.name}</h4>
      {!welcome && last && Object.keys(load).length === 0 && <button className="btn small" style={{ marginBottom: 4 }} onClick={() => setLoad(Object.fromEntries(Object.entries(last).map(([g, n]) => [g, Math.min(n, Math.floor(v.goods[g as Good] ?? 0))]).filter(([, n]) => (n as number) > 0)))}>Same as last time: {fmtGoods(last)}</button>}
      {have.map((g) => (
        <div key={g} className="row" style={{ justifyContent: 'space-between' }}>
          <span><Icon name={g} /> {GOOD_LABEL[g]} <span className="muted">({FOOD[g] ? `${shownStock(g, v.goods[g] ?? 0)} rations` : shown(v.goods[g] ?? 0, STEP)} · {perStep(g).weight})</span></span>
          {stepper(load, setLoad, g, true)}
        </div>
      ))}
      <div className="deal-bar" style={{ marginTop: 8 }}><i style={{ width: `${Math.min(100, (weight / Math.max(1, carry.cap)) * 100)}%` }} /></div>
      <p className="muted" style={{ margin: '2px 0' }}>Load: {fmtLb(weight)} of {fmtLb(carry.cap)}, provisions included. {limit} Gifts of food or rare goods cheer them up.</p>
      {!welcome && tier !== 'medium' && (
        <label className="row" style={{ gap: 6, margin: '6px 0' }}>
          <input type="checkbox" checked={weekly !== null} onChange={(e) => setWeekly(e.target.checked ? (weekday(game.today(p.id)) === 6 ? 0 : weekday(game.today(p.id))) : null)} />
          <span>Send this every week, by itself (no action), on</span>
          <select value={weekly ?? weekday(game.today(p.id))} disabled={weekly === null} onChange={(e) => setWeekly(Number(e.target.value))}>
            {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map((d, i) => <option key={d} value={i}>{d}</option>)}
          </select>
        </label>
      )}
      {v.nomad && !welcome && <CampLeftBehind game={game} p={p} to={to} load={load} food={food} crew={crew} wagons={carry.wagons} />}
      {refineTips(load).map((t) => <p key={t} className="muted" style={{ margin: '2px 0' }}>💡 {t}</p>)}
      <button className="btn primary" disabled={!weightOf(load) || crew < 1 || crew > free || packed + 1e-9 < need} style={{ marginTop: 4 }}
        onClick={send}>{welcome ? 'Send the welcome' : 'Send caravan'}</button>
    </Shell>
  )
}

/** A nomad camp's caravan takes its carts: what that leaves in the rain (or on the ground) while they're away. */
function CampLeftBehind({ game, p, to, load, food, crew, wagons }: { game: Game; p: Player; to: string; load: Record<string, number>; food: Record<string, number>; crew: number; wagons: number }) {
  const v = game.state.villages[p.villageId], dest = game.state.villages[to]
  const n = cartsFor(game.world, game.state, v, dest, Math.max(1, crew), load as Goods, food as Goods, wagons)
  if (!n && !wagons) return null
  const after = structuredClone(v)
  for (const [g, k] of [...Object.entries(load), ...Object.entries(food)]) after.goods[g as Good] = (after.goods[g as Good] ?? 0) - k
  ;(after.cartsOut ??= []).push({ n, wagons, until: '9999' })
  const now = game.now().toISOString()
  const st = stow(after, (b) => reaches(after, b), now)
  const wet = Object.fromEntries(Object.entries({ ...st.open, ...st.ground }).filter(([g]) => RAIN_SPOILS.includes(g as Good))) as Goods
  const ground = Object.keys(st.ground).length > 0
  return (
    <p className={Object.keys(wet).length || ground ? 'deal-no' : 'muted'} style={{ margin: '2px 0' }}>
      It takes {[wagons ? `${wagons} store wagon${wagons === 1 ? '' : 's'}` : '', n ? `${n} of your carts` : ''].filter(Boolean).join(' and ')}, and the camp can't move till {wagons + n === 1 ? 'it is' : 'they are'} home. {Object.keys(wet).length ? `While they're away, ${fmtGoods(wet)} will be out in the rain. ` : ''}
      {ground ? `${fmtGoods(st.ground)} will lie on the ground${goblinsNear(game.state, v) ? ', with goblins about' : ''}. ` : ''}
      {!Object.keys(wet).length && !ground ? 'Everything else still fits under cover.' : ''}
    </p>
  )
}

const KNOWN = ['nothing yet', 'a little', 'fairly well', 'well', 'inside out']
const pct = (x: number) => `${Math.round(x * 100)}%`
const approx = (x: number) => (x >= 10 ? Math.round(x) : Math.round(x * 10) / 10)

/** The war council: a palisade's raids on the monster camps within reach. What each would take, and what it
 *  might bring, as best the council can tell; scouting a camp (small action) sharpens the guesses. */
function WarCouncil({ game, p, focus, onBack, onClose, ask, dialog }: {
  game: Game; p: Player; focus?: number; onBack: () => void; onClose: () => void
  ask: (action: ActionKind, extra: Parameters<typeof tryAction>[5], need: 'big' | 'medium' | 'small' | undefined, title: string, at: { col: number; row: number }, stay: boolean) => void
  dialog: React.ReactNode
}) {
  const { state } = game
  const v = state.villages[p.villageId]
  const most = Math.max(0, people(v) - 2 * HEADS)
  const [own, setOwn] = useState(Math.min(most, 10))
  const [by, stepChips] = useStep(Math.floor(v.population))
  const at = game.now().toISOString()
  const [plan, setPlan] = useState<Strategy>('assault')
  const ownGear = v.goods
  const groups: Group[] = [...(own ? [{ village: v.id, troops: own, gear: ownGear }] : []), ...stationed(state, v).map((d) => ({ village: d.from, troops: d.troops, gear: d.gear }))]
  const fitting = quartermaster(groups)
  const camps = campsInReach(state, v, game.world.width).sort((a, b) => (a.idx === focus ? -1 : b.idx === focus ? 1 : distance(a.lair, v) - distance(b.lair, v)))
  const kit = (g: Goods) => GEAR.filter((x) => (g[x] ?? 0) >= 1).map((x) => kitCount(x, Math.floor(g[x]!))).join(', ') || 'no kit: pitchforks'
  const waiting = garrison(state, v).filter((d) => d.status === 'waiting')
  return (
    <Shell strip={<ActionStrip game={game} p={p} />} onClose={onClose} title="War council">
      <button className="btn ghost" onClick={onBack}>← back</button>
      <p className="muted" style={{ margin: '4px 0' }}>
        March on a monster camp with your own fighters and every soldier on your walls. The quartermaster fits everyone out from the kit you all have between you: spears and swords to the line, bows behind, armour and helmets to the front, shields to anyone with a hand free. Win, and the hoard is shared by how many soldiers each village sent, and any of our people they hold come home.
      </p>
      <h3 className="sub">Who marches</h3>
      <div className="row worker-row">
        <span>Your own fighters <span className="muted">({kit(ownGear)})</span></span>
        <span className="row stepper">
          <button className="btn icon" disabled={own <= 0} onClick={() => setOwn(Math.max(0, own - by))}>−</button>
          <b className="qty">{own}</b>
          <button className="btn icon" disabled={own >= most} onClick={() => setOwn(Math.min(most, own + by))}>+</button>
        </span>
      </div>
      <div className="row" style={{ gap: 6, margin: '4px 0' }}><span className="muted">Move by</span> {stepChips}</div>
      {stationed(state, v).map((d) => (
        <p key={d.id} className="muted" style={{ margin: '2px 0' }}>🛡 {d.troops} from {state.villages[d.from]?.name ?? 'afar'} ({kit(d.gear)}), food for {nightsOf(d)} nights</p>
      ))}
      {waiting.length > 0 && <p className="muted" style={{ margin: '2px 0' }}>{waiting.reduce((a, d) => a + d.troops, 0)} more wait at your gate: take them in (tap your village) and they march too.</p>}
      {!stationed(state, v).length && <p className="muted" style={{ margin: '2px 0' }}>No neighbours' soldiers on your walls yet. Ask them to send troops (and weapons): every hand improves the odds.</p>}
      <p style={{ margin: '4px 0' }}>Fitted out: <b>{fittingText(fitting)}</b>.</p>
      <h3 className="sub">The plan</h3>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        {(Object.keys(STRATEGIES) as Strategy[]).map((k) => (
          <button key={k} className={`btn${plan === k ? ' primary' : ''}`} onClick={() => setPlan(k)}>{STRATEGIES[k].name}</button>
        ))}
      </div>
      <p className="muted" style={{ margin: '4px 0' }}>{STRATEGIES[plan].blurb}{plan === 'lure' && (fitting.count.bow ?? 0) < 3 ? ' You have fewer than 3 bows: they won\'t take the bait.' : ''}</p>
      <h3 className="sub">Camps within {RAID_RANGE} hexes</h3>
      {!camps.length && <p className="muted">No monster camps known within reach of your palisade. Scout the land round about to find them.</p>}
      {camps.map((c) => {
        const f = forecast(state, c, groups, plan, at)
        const quiet = c.state.quietUntil && at < c.state.quietUntil
        const where = { col: c.lair.col, row: c.lair.row }
        return (
          <div key={c.idx} className="card" style={{ padding: 10, margin: '6px 0', boxShadow: 'none' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b>{c.name[0].toUpperCase() + c.name.slice(1)}</b>
              <span className="muted">{c.lair.kind}, {distance(c.lair, v)} hexes</span>
            </div>
            <p className="muted" style={{ margin: '2px 0' }}>Known: {KNOWN[f.intel]} · strength about {approx(f.strength)}</p>
            {quiet
              ? <p className="muted" style={{ margin: '2px 0' }}>Scattered after a raid: back in strength after {new Date(c.state.quietUntil!).toISOString().slice(0, 10)}.</p>
              : (
                <>
                  <div style={{ position: 'relative', height: 12, border: '2px solid var(--ink)', borderRadius: 3, background: 'white', margin: '4px 0' }} title="chance of winning: the council's guess and how sure it is">
                    <div style={{ position: 'absolute', left: `${f.low * 100}%`, width: `${Math.max(1, (f.high - f.low) * 100)}%`, top: 0, bottom: 0, background: '#e8c040', opacity: 0.55 }} />
                    <div style={{ position: 'absolute', left: `calc(${f.chance * 100}% - 1px)`, width: 3, top: -2, bottom: -2, background: 'var(--ink)' }} />
                  </div>
                  <p style={{ margin: '2px 0' }}>Chance of winning about <b>{pct(f.chance)}</b> <span className="muted">({pct(f.low)}–{pct(f.high)})</span> · may fall about <b>{Math.round(f.fall)}</b> <span className="muted">({f.fallLow}–{f.fallHigh}; most come home wounded, about {Math.round(f.lost)} lost)</span></p>
                  {c.lair.kind === 'orcs' && <p className="muted" style={{ margin: '2px 0' }}>Behind a stockade: {fitting.rams ? 'our ram will break the gate' : fitting.ladders ? `${fitting.ladders} ladders to get over` : 'no ladders or ram to get in with'}.</p>}
                  {!!Object.values(c.state.prisoners ?? {}).reduce((a, n) => a + n, 0) && <p style={{ margin: '2px 0' }}>They hold {Object.values(c.state.prisoners ?? {}).reduce((a, n) => a + n, 0)} of our people: take the camp and they come home.</p>}
                </>
              )}
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, margin: '4px 0' }}>
              {f.booty.map((b) => (
                <span key={b.good} title={b.good === c.trophy ? `${GOOD_LABEL[b.good]}: found only here, and merchants pay well for it` : GOOD_LABEL[b.good]}>
                  <Icon name={b.good} size={16} /> {GOOD_LABEL[b.good]}{b.good === c.trophy ? ' ★' : ''} ~{approx(FOOD[b.good] ? b.guess * FOOD[b.good]!.value : b.guess)} <span className="muted">({approx(FOOD[b.good] ? b.low * FOOD[b.good]!.value : b.low)}–{approx(FOOD[b.good] ? b.high * FOOD[b.good]!.value : b.high)})</span>
                </span>
              ))}
            </div>
            <div className="actions">
              <WorkButton game={game} p={p} action="recon" col={c.lair.col} row={c.lair.row} onPick={() => ask('recon', {}, undefined, `Scout ${c.name}?`, where, true)} />
              {!quiet && <RaidButton game={game} p={p} col={c.lair.col} row={c.lair.row} troops={own} strategy={plan} onPick={() => ask('raid', { troops: own, strategy: plan }, undefined, `${STRATEGIES[plan].name}: raid ${c.name}?`, where, true)} />}
            </div>
          </div>
        )
      })}
      <p className="muted">★ a trophy found at no other camp: no workshop makes it and no merchant sells it, but they pay well for it.</p>
      {dialog}
    </Shell>
  )
}

function RaidButton({ game, p, col, row, troops, strategy, onPick }: { game: Game; p: Player; col: number; row: number; troops: number; strategy: Strategy; onPick: () => void }) {
  const r = tryAction(game, p, 'raid', col, row, { troops, strategy })
  return (
    <button className={`btn ${r.ev ? 'medium' : ''} action`} disabled={!r.ev} onClick={onPick} title={r.error ?? ACTIONS.raid.blurb}>
      Raid the camp<small>{r.error ?? 'medium task: march now'}</small>
    </button>
  )
}
