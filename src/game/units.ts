/** How amounts are shown to players. Weights are in pounds; a wagon load is WAGON_LB. Food is counted in
 *  rations (one person's food for a day) however the stores hold it; everything else bulk is in wagon loads. */
import { FOOD, isBulk, type Good } from './data'
import { VALUE, WAGON_LB, WEIGHT } from './market'
import { shown, STEP } from './amount'

const n1 = (x: number) => Math.round(x * 10) / 10
/** "1,200 lb (1.2 wagon loads)". */
export function fmtLb(lb: number): string {
  const l = Math.round(lb)
  return `${l.toLocaleString('en-US')} lb${l >= WAGON_LB / 2 ? ` (${n1(l / WAGON_LB)} wagon load${n1(l / WAGON_LB) === 1 ? '' : 's'})` : ''}`
}
/** How many units a stepper moves at a time: goods counted in rations go by tens (salt, by hundreds). */
export const stepOf = (g: Good) => (g === 'salt' ? 100 : FOOD[g]?.value === 1 ? 10 : 1)
/** Rations in `n` units of a food (or n itself for a good that isn't food). */
export const rationsOf = (g: Good, n: number) => n * (FOOD[g]?.value ?? 1)
export { shown, shownCost, STEP } from './amount'
/** The step a good is shown in: hundredths for everything (rations, loads, pieces), rounded down, so 1.9 cloth
 *  shows as 1.9 and not 1. Costs are shown rounded up (shownCost). */
export const stepFor = (_g: Good) => STEP
/** A stored amount in the units it's shown in (rations for food), rounded down: see shown. */
export const shownStock = (g: Good, n: number) => shown(rationsOf(g, n), stepFor(g))
/** A count of a good as a trade screen shows it: food in rations (however many loads it is), the rest as counted. */
export const qtyOf = (g: Good, n: number) => (FOOD[g] ? shown(rationsOf(g, n), 0.01) : n)
/** "per 10 rations · 2 lb a ration" for food, "each · 50 lb each" for the rest: the price and weight of one step. */
export function perStep(g: Good): { per: string; weight: string } {
  const k = stepOf(g)
  if (FOOD[g]) {
    const lb = WEIGHT[g] / FOOD[g]!.value
    return { per: `per ${shown(rationsOf(g, k), 0.01)} rations`, weight: `${lb >= 1 ? Math.round(lb * 10) / 10 : Math.round(lb * 100) / 100} lb a ration` }
  }
  return { per: k > 1 ? `per ${k}` : 'each', weight: `${WEIGHT[g]} lb each` }
}
/** An amount of one good: food in rations, bulk in loads. */
export function fmtAmount(g: Good, n: number): string {
  if (FOOD[g]) return `${shownStock(g, n)} rations`
  return `${shownStock(g, n)}${isBulk(g) ? ' loads' : ''}`
}

/** What one of a good weighs and is worth, by the unit it's shown in: a ration of food, a wagon load of bulk goods,
 *  a pinch of salt, a piece of anything else. `lb` in pounds, `copper` in copper coins. */
export function unitOf(g: Good): { unit: string; lb: number; copper: number } {
  const per = FOOD[g]?.value ?? 1
  const unit = FOOD[g] ? 'ration' : g === 'salt' ? 'pinch' : isBulk(g) ? 'load' : g === 'ox' || g === 'sheep' || g === 'donkey' || g === 'dog' ? 'head' : 'piece'
  return { unit, lb: WEIGHT[g] / per, copper: VALUE[g] / per / VALUE.copper }
}
/** "2 lb · 0.1 copper a ration" */
export function unitText(g: Good): string {
  const u = unitOf(g)
  const lb = u.lb >= 10 ? Math.round(u.lb).toLocaleString('en') : u.lb >= 1 ? String(Math.round(u.lb * 10) / 10) : String(Math.round(u.lb * 100) / 100)
  const cu = u.copper >= 10 ? Math.round(u.copper) : u.copper >= 1 ? Math.round(u.copper * 10) / 10 : Math.round(u.copper * 100) / 100
  return `${lb} lb · ${cu} copper a ${u.unit}`
}
