/** What an action would cost and give, worked out before it's spent, for the confirmation window.
 *
 *  Two plain lists, so the player can tell what leaves from what arrives:
 *    spends: the action (task) used up, and any goods paid;
 *    gets:   what comes back, and what's built.
 *  `notes` are the small print (what's left of a deposit, what a dug-out pit becomes).
 *
 *  The numbers come from the same rule functions the reducer uses, so what's shown is what happens
 *  (preview.test.ts checks it against the reducer). Nothing here changes the game. */
import { ACTIONS, BUILDINGS, FOOD, FOOD_SCALE, GATHER, gatherAmount, GOOD_LABEL, type ActionKind, type BuildingId, type TaskSize } from './data'
import { DEPLETION_FROM, gameLeft, leftAt } from './deposits'
import { standingTrees, woodCut, actCost, buildCost, buildingAt, fmtCost, fmtGoods, landAt, landFn, cellIndex, refundOf, moraleK, reopens, shift } from './reducer'
import { HAY_CUT, linkCamps, planTrek, trekTimes } from './nomad'
import { WEAK_OXEN, weakOxen } from './graze'
import { HOMES } from './city'
import { campAt, fittingText, forecast } from './camps'
import { STRATEGIES, type Strategy } from './battle'
import { stationed } from './garrison'
import type { GameState, Home, Player } from './types'
import { clayLeft, clayRenews, mountainSpring } from './water'
import { hasTrees, treeCount } from '../world/land'
import type { World } from '../world/types'
import { playerDate } from './calendar'
import { flockOf, mutton, otherPens } from './herds'
import type { Building, Village } from './types'

export interface Outcome { spends: string[]; gets: string[]; notes: string[]; /** shown in bold: something the player should know before saying yes */ warn?: string }

const round2 = (x: number) => Math.round(x * 100) / 100
const good = (g: string) => GOOD_LABEL[g as keyof typeof GOOD_LABEL]?.toLowerCase() ?? g.replace('_', ' ')

/** The action spent: "1 small action", or one made of two half-done tasks. */
export function taskText(tok: { size: TaskSize; strength: number; merged?: boolean }): string {
  return `1 ${tok.size} action${tok.merged ? ' (two half-done tasks)' : ''}${tok.strength < 1 ? ', half strength: it does half as much' : ''}`
}

export function outcome(world: World, s: GameState, p: Player, action: ActionKind, col: number, row: number,
  extra: { building?: BuildingId; home?: Home; troops?: number; strategy?: Strategy; goods?: Record<string, number>; material?: import('./data').Wall } = {}, tok: { size: TaskSize; strength: number; merged?: boolean }, at: string): Outcome {
  const v = s.villages[p.villageId]
  const i = cellIndex(world, col, row)
  const land = landAt(world, s, i)
  const k = tok.strength
  const out: Outcome = { spends: [taskText(tok)], gets: [], notes: [] }
  switch (action) {
    case 'work': {
      // the extra shift, worked out on a copy: what it would use and make, and whether the stores run short
      const here = buildingAt(s, col, row)
      if (!here || here.village.id !== v.id) break
      const date = playerDate(at, p.resetHour, p.tz)
      const k2 = k * moraleK(v)
      const trial = (topUp: boolean) => {
        const t = structuredClone(s), tv = t.villages[v.id]
        linkCamps(t)
        if (topUp) for (const g of Object.keys(tv.goods)) tv.goods[g as keyof typeof tv.goods] = (tv.goods[g as keyof typeof tv.goods] ?? 0) + 1000
        const b = tv.buildings.find((x) => x.id === here.building.id)!
        const before = { ...tv.goods }
        const made = shift(t, world, tv, b, k2, date, at, { roll: 'preview' })
        const used: Record<string, number> = {}
        for (const [g, n] of Object.entries(before)) { const d = (n ?? 0) - (tv.goods[g as keyof typeof tv.goods] ?? 0) - (made[g as keyof typeof made] ?? 0); if (d > 1e-6) used[g] = d }
        return { made, used }
      }
      const real = trial(false), full = trial(true)
      if (Object.keys(real.used).length) out.spends.push(fmtCost(real.used))
      if (Object.keys(real.made).length) out.gets.push(...Object.entries(real.made).filter(([, n]) => (n ?? 0) > 0.005).map(([g, n]) => `+${fmtGoods({ [g]: n })}`))
      // short of something: say what, and how much a full shift would have made
      const short = Object.entries(full.made).filter(([g, n]) => (n ?? 0) > 0.005 && (real.made[g as keyof typeof real.made] ?? 0) < (n ?? 0) * 0.98)
      if (short.length) {
        const lacking = Object.keys(full.used).filter((g) => (full.used[g] ?? 0) > (v.goods[g as keyof typeof v.goods] ?? 0) + 1e-6)
        out.warn = (`Short of ${lacking.map(good).join(' and ') || 'what it needs'}: this shift makes only ${short.map(([g]) => fmtGoods({ [g]: real.made[g as keyof typeof real.made] ?? 0 })).join(', ')}, where a full one would make ${short.map(([g, n]) => fmtGoods({ [g]: n })).join(', ')}.`)
      }
      break
    }
    case 'recon': {
      const c = campAt(s, col, row)
      if (!c) break
      out.gets.push(`A closer look at ${c.name}: a truer guess at its strength, the odds and its hoard`)
      out.notes.push('Every palisade near it learns from your scouts, not just yours. A camp can be scouted four times before there is nothing more to learn.')
      break
    }
    case 'raid': {
      const c = campAt(s, col, row)
      if (!c) break
      const own = extra.troops ?? 0
      const plan = extra.strategy ?? 'assault'
      const fc = forecast(s, c, [
        ...(own ? [{ village: v.id, troops: own, gear: v.goods }] : []),
        ...stationed(s, v).map((d) => ({ village: d.from, troops: d.troops, gear: d.gear })),
      ], plan, at)
      const f = fc.fitting
      const pc = (x: number) => `${Math.round(x * 100)}%`
      out.spends.push(`${f.troops} soldiers march (${own} of yours${f.troops > own ? `, ${f.troops - own} from your walls` : ''}), fitted out by the quartermaster: ${fittingText(f).replace(/^[^:]*: ?/, '') || 'pitchforks all round'}`)
      out.spends.push(`About ${Math.round(fc.fall)} may fall (${fc.fallLow}–${fc.fallHigh}): most come home wounded, about ${Math.round(fc.lost)} lost for good, and if we lose, some taken prisoner`)
      out.gets.push(`${STRATEGIES[plan].name}: chance of winning about ${pc(fc.chance)} (${pc(fc.low)}–${pc(fc.high)})`)
      out.gets.push(`If you win, the hoard, shared by soldiers sent: ${fc.booty.map((b) => `${GOOD_LABEL[b.good].toLowerCase()} ~${Math.round(b.guess * 10) / 10}`).join(', ')}`)
      out.notes.push(fc.intel < 2 ? 'Little is known of this camp: these are guesses. Scouting it (a small action) narrows them.' : 'Your scouts know this camp well: the guesses are close.',
        'Kit counts: spears and swords, shields, helmets, leather jerkins and mail (from the smithy and the outfitter). Against a stockade bring ladders or a ram. On a lost field the fallen leave their kit behind.')
      break
    }
    case 'gather': {
      const g = GATHER[land.resource!]
      if (!g) break
      if (g === 'timber') {
        const { n, left } = woodCut(world, s, i, land, k)
        out.gets.push(`+${n} timber`)
        out.notes.push(left > 0 ? `Felling trees: ${left} left on this hex.` : 'The last tree on this hex comes down.')
        break
      }
      let n = gatherAmount(g, k)
      const left = at >= DEPLETION_FROM ? leftAt(world, s, i) : null
      if (left && left.good === g) {
        n = round2(Math.min(n, left.surface))
        const rest = round2(left.surface - n)
        out.notes.push(rest >= 1 ? `About ${Math.round(rest)} more at the surface afterwards.` : `That clears the surface${left.deep >= 1 ? '; a mine could reach what is below' : ''}.`)
      }
      if (g === 'game') {
        const have = gameLeft(world, s, i, playerDate(at, p.resetHour, p.tz))
        n = round2(Math.min(n, have))
        out.notes.push(`${Math.floor(have - n)} animals would be left; they come back slowly.`)
      }
      out.gets.push(FOOD[g] ? `+${Math.round(n * FOOD[g]!.value)} rations of ${good(g)}` : `+${n} ${good(g)}`)
      break
    }
    case 'pick': {
      const left = leftAt(world, s, i)
      const n = round2(Math.min(3 * k, left?.surface ?? 0))
      out.gets.push(`+${n} stone`)
      const rest = round2((left?.surface ?? 0) - n)
      out.notes.push(rest < 1 ? 'The ground is picked clean: crops here grow at full strength.' : `About ${Math.round(rest)} more loose stone afterwards.`)
      break
    }
    case 'rice': {
      out.gets.push(`+${round2(3 * k)} wild rice`)
      out.notes.push('Ripens every season; the marsh reseeds itself, so it never runs out.')
      break
    }
    case 'peat': {
      out.gets.push(`+${round2(3 * k)} peat`)
      out.notes.push('Burns in winter in place of wood. The bog never runs out.')
      break
    }
    case 'chop': {
      const { n, left } = woodCut(world, s, i, land, k)
      out.gets.push(`+${n} timber`)
      out.notes.push(left > 0 ? `${left === standingTrees(world, s, i) - 1 ? 'A tree comes down' : 'Trees come down'}: ${left} left on this hex. ${world.nomad ? 'Woods here grow back only a tree a winter.' : 'The woods spread back in winter.'}` : 'The last tree on this hex comes down: the land is bare.')
      break
    }
    case 'clear': {
      const stand = s.woods?.[i]
      const standing = Math.max(1, stand ? stand.n : treeCount(land) - (land.stumps ?? 0))
      out.gets.push(`+${round2((land.terrain === 'forest' ? 3 : 1) * standing * k)} timber`)
      out.notes.push(`All ${standing} tree${standing === 1 ? '' : 's'} come down and the land opens up for good. Only planting brings trees back.`)
      break
    }
    case 'dig_clay': {
      const left = clayLeft(world, s, i) ?? 0
      const n = round2(Math.min(3 * k, left))
      out.gets.push(`+${n} clay`)
      const rest = round2(left - n)
      if (rest >= 1) out.notes.push(`About ${Math.floor(rest)} clay left in this ground.`)
      else if (clayRenews(world, i)) out.notes.push(`This digs it out until winter, when ${mountainSpring(world, i) ? 'the spring' : 'the water'} brings more.`)
      else out.notes.push('This digs the pit down. Each winter the ground seeps back about one load of clay.')
      break
    }
    case 'plant':
      out.gets.push('Two saplings: they take root in winter, then the trees spread')
      break
    case 'road': {
      const bridge = world.cells[i].riverTo !== -1
      out.gets.push(bridge ? 'A bridge carries the road over the river' : 'A dirt road: caravans through here go 3x faster')
      break
    }
    case 'pave':
      out.spends.push(fmtCost(actCost('pave', extra.material)))
      out.gets.push(world.cells[i].riverTo !== -1 && !s.villages[p.villageId]?.roads.includes(i) ? 'A stone bridge carries a paved road over the river' : 'Stone paving: caravans along it go 9x faster than cross-country, and carry more')
      break
    case 'well':
      out.spends.push(fmtCost(actCost('well', extra.material)))
      out.gets.push('A well: fresh water that never runs dry, for herds within a hex')
      break
    case 'cobble': {
      out.spends.push(fmtCost(actCost('cobble', extra.material)))
      out.gets.push('A hex of cobbled city: homes can stand on it, and it joins the cobbles beside it')
      if (hasTrees(land)) {
        const n = treeCount(land)
        out.gets.push(`+${round2(n * (land.terrain === 'forest' ? 3 : 1) * 0.5)} timber from the ${n} tree${n === 1 ? '' : 's'} that come down for it`)
        out.notes.push('The trees here are felled for good: the ground is open from now on.')
      }
      break
    }
    case 'upgrade': {
      out.spends.push(fmtCost(actCost('upgrade', extra.material)))
      out.gets.push('A town house in place of the cottage', `Room for ${HOMES.townhouse.cap - HOMES.cottage.cap} more villagers (${HOMES.townhouse.cap} instead of ${HOMES.cottage.cap})`)
      out.notes.push('The cottage is pulled down; its materials are not returned.')
      break
    }
    case 'home': {
      const h = extra.home
      if (!h) break
      const def = HOMES[h.kind]
      out.spends.push(fmtCost(actCost('home', extra.material, h)))
      if (def.storage) {
        out.gets.push(`A ${def.name.toLowerCase()} in the city`, `Room to store ${def.storage * FOOD_SCALE} more rations`)
        out.notes.push(def.blurb)
      } else {
        out.gets.push(`A ${def.name.toLowerCase()} in the city`, `Room for ${def.cap} more villagers`)
        out.notes.push(def.blurb, 'Villagers only move in while there is food to feed them and morale is good.')
      }
      break
    }
    case 'move': {
      const plan = planTrek(world, s, landFn(world, s), v, { col, row })
      if (typeof plan === 'string') break
      const slow = weakOxen(v, playerDate(at, p.resetHour, p.tz)) ? WEAK_OXEN : 1
      const times = trekTimes(p, at, plan.minutes.map((m) => m * slow))
      const hours = (Date.parse(times[times.length - 1]) - Date.parse(at)) / 3_600_000
      if (extra.goods && Object.keys(extra.goods).length) out.spends.push(`${fmtCost(extra.goods)} for the ferry`)
      out.gets.push(`A new camp ${plan.path.length - 1} hexes away: there ${hours < 30 ? `in about ${Math.max(1, Math.round(hours))} hours` : `in about ${Math.round(hours / 2.4) / 10} days`}`)
      if (plan.ferries.length) out.notes.push(`Crossing by ${plan.ferries.map((f) => world.nomad!.ferries[f.ferry].name).join(' and ')}.`)
      if (plan.sails) out.spends.push(`${plan.sails} seagoing ship${plan.sails === 1 ? '' : 's'}: the train sails ${plan.sails === 1 ? 'it' : 'them'} over and leaves ${plan.sails === 1 ? 'it' : 'them'} at the far shore`)
      if (slow > 1) out.warn = 'Your oxen went hungry last night: the train will go slowly.'
      out.notes.push('On the road the camp works nothing, and fields and mines it leaves behind stay where they are. The wagons stop for the winter day wherever they are.')
      break
    }
    case 'teardown': {
      const here = buildingAt(s, col, row)
      if (!here) break
      const back = refundOf(v, here.building, at)
      out.gets.push(Object.keys(back).length ? `${fmtGoods(back)} back in the stores` : 'Nothing comes back')
      flockFate(v, here.building, out)
      out.notes.push(`The ${BUILDINGS[here.building.type].name.toLowerCase()} is gone for good. A camp gets back half of what went into it.`)
      break
    }
    case 'hay': {
      out.gets.push(`+${round2(HAY_CUT * k * (v.goods.scythe ? 4 / 3 : 1))} loads of hay`)
      out.notes.push('Winter feed for the oxen and sheep (a load feeds 50 sheep, or a dozen oxen, a day). The hex is grazed bare until it grows back, in about two weeks.')
      break
    }
    case 'build': {
      const def = BUILDINGS[extra.building!]
      if (!def) break
      const cost = buildCost(v, def, at, { world, s, col, row }, extra.material)
      if (reopens(world, s, v, def, col, row)) out.notes.push(def.mine ? 'An old mine, worked out at the top and left long ago: it opens again cheaply, as deep as it went.' : `An old ${def.name.toLowerCase()} left standing: it opens again cheaply, at the level it was left at.`)
      const old = buildingAt(s, col, row)
      if (old && old.village.id === v.id && old.building.type !== def.id) {
        const back = refundOf(v, old.building, at)
        if (Object.keys(back).length) out.gets.push(`${fmtGoods(back)} back from the ${BUILDINGS[old.building.type].name} pulled down`)
        flockFate(v, old.building, out)
      }
      if (Object.keys(cost).length) out.spends.push(`${fmtCost(cost, k)}${k < 1 ? ' (half the cost)' : ''}`)
      out.gets.push(k < 1 ? `A half-built ${def.name}: another task finishes it` : `A ${def.name}`)
      out.notes.push(def.blurb)
      break
    }
    default:
      out.gets.push(ACTIONS[action].blurb)
  }
  return out
}

/** What becomes of a sheep pen's flock when the pen is pulled down or built over: driven into the other pens, or,
 *  from the last pen, slaughtered (a warning, as the flock is gone for good). */
function flockFate(v: Village, b: Building, out: Outcome) {
  const n = flockOf(b)
  if (!n) return
  const pens = otherPens(v, b).length
  if (pens) {
    out.notes.push(`Its ${n} sheep are driven into ${pens === 1 ? 'your other pen' : `your other ${pens} pens`}, evening out the flocks.`)
    return
  }
  const m = mutton(n, v.goods.salt ?? 0)
  out.gets.push(`${fmtGoods(m.goods)} from the flock`)
  out.warn = `This is your last sheep pen: its ${n} sheep have nowhere to go and will be slaughtered for mutton. Build another pen first to keep them.`
}
