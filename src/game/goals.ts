/** Habits kept on chosen weekdays, and the weekly goal.
 *
 *  A habit can be due every day (no `days`) or on chosen weekdays only ("legs" Sun/Tue/Thu, "arms" Mon/Wed/Fri). Its
 *  effect works on the days it's kept, so a habit kept once a week helps once a week. A day counts toward a new habit
 *  slot when every habit due that day was kept, and only if at least one was due.
 *
 *  The weekly goal (a village's own, in its world only: habits help in every world, a goal in one): one thing a player means to do a number of times a week (Sunday to Friday). On Friday night,
 *  the end of the week's autumn, it pays: in full when met, half when at least half done, with a varying reward:
 *  - berries, fish: fresh food for the stores (about a day's food for the village; eaten first, it spares the food
 *    that keeps for winter);
 *  - writing: word of the village spreads, and a traveller from far off leaves a trinket (rarer the more weeks in a
 *    row the goal is met);
 *  - calling family: a peddler passing through offers to carry a greeting and about 50 lb of goods to any village,
 *    free, until next Friday. */
import { FOOD, type Good } from './data'
import { addDays, weekday } from './calendar'
import type { Habit, ISODate, Player } from './types'

export type GoalKind = 'berries' | 'fish' | 'writing' | 'family'
export const GOAL_KINDS: readonly GoalKind[] = ['berries', 'fish', 'writing', 'family']

export const GOALS: Record<GoalKind, { name: string; icon: string; reward: string }> = {
  berries: { name: 'Eat berries', icon: '🫐', reward: 'the village children go berrying: fresh berries for the stores' },
  fish: { name: 'Eat fish', icon: '🐟', reward: 'your folk spend an evening at the water: fresh fish for the stores' },
  writing: { name: 'Write', icon: '✍️', reward: 'word of your village spreads: a traveller from far off leaves a trinket' },
  family: { name: 'Call your family', icon: '📞', reward: 'a passing peddler carries a greeting and about 50 lb of goods to any village, free' },
}

/** Times a week a goal can ask for (Sunday to Friday: Saturday is the Sabbath). */
export const GOAL_MAX = 6
/** The goal pays on this weekday's night (Friday). */
export const GOAL_PAYDAY = 5
/** Days a goal's done days are kept (a week's, filled in late). */
export const GOAL_KEPT = 10
/** Days a peddler's offer lasts. */
export const PEDDLER_DAYS = 7
/** About what a peddler carries, in pounds (it varies). */
export const PEDDLER_LB = 50

/** Is a habit due on this day? */
export const habitDue = (h: Habit, date: ISODate) => !h.days || h.days.includes(weekday(date))

/** How a day went for a player's habits: every due habit kept, one missed, or none due. */
export function habitDay(habits: Habit[], done: string[], date: ISODate): 'perfect' | 'missed' | 'none' {
  const due = habits.filter((h) => habitDue(h, date))
  if (!due.length) return 'none'
  return due.every((h) => done.includes(h.id)) ? 'perfect' : 'missed'
}

/** The Sunday a week starts on. */
export const weekStart = (date: ISODate) => addDays(date, -weekday(date))

/** How far the player's goal got in the week of `date`: days done, and the target (fewer if they were away). */
export function goalWeek(p: Player, date: ISODate, away: (d: ISODate) => boolean = () => false): { done: number; target: number } {
  const g = p.goal
  if (!g) return { done: 0, target: 0 }
  const start = weekStart(date)
  let done = 0, off = 0
  for (let i = 0; i <= GOAL_PAYDAY; i++) {
    const x = addDays(start, i)
    if (g.done.includes(x)) done++
    else if (away(x)) off++
  }
  const target = off >= GOAL_PAYDAY + 1 ? 0 : Math.max(1, Math.ceil((g.target * (GOAL_PAYDAY + 1 - off)) / (GOAL_PAYDAY + 1)))
  return { done, target }
}

/** What share of the reward a week earns: all when met, half when at least half done. */
export const goalShare = (done: number, target: number): 0 | 0.5 | 1 => (target <= 0 ? 0 : done >= target ? 1 : done * 2 >= target ? 0.5 : 0)

/** Fresh food for a met food goal: about a day's food for everyone, more or less (`roll` 0..1), as the good's units. */
export function goalFood(good: 'berries' | 'fish', people: number, share: number, roll: number): number {
  const rations = Math.max(5, people) * (0.6 + 0.8 * roll) * share
  return Math.round((rations / FOOD[good]!.value) * 100) / 100
}

/** Trinkets by rarity: common, uncommon, rare. */
export const TRINKETS: readonly (readonly Good[])[] = [['glass_beads', 'silk_scarf', 'spice_box'], ['porcelain_cup', 'jade_figure'], ['astrolabe']]
/** Where the travellers come from. */
export const FAR_PLACES = ['the salt cities of the south', 'a monastery high in the mountains', 'the river kingdoms', 'beyond the eastern sea', 'the spice coast', 'the courts of the north', 'the great desert road']

/** The trinket a traveller leaves (`a`, `b` rolls 0..1): rarer the more weeks in a row the writing goal was met; a
 *  half-met week brings a common one. */
export function trinketFor(weeks: number, half: boolean, a: number, b: number): Good {
  const rare = half ? 0 : Math.min(0.3, 0.04 + 0.04 * weeks)
  const uncommon = half ? 0 : Math.min(0.5, 0.2 + 0.06 * weeks)
  const tier = a < rare ? 2 : a < rare + uncommon ? 1 : 0
  const pool = TRINKETS[tier]
  return pool[Math.floor(b * pool.length) % pool.length]
}

/** What a peddler offers to carry (lb), more or less 50 (half for a half-met week). */
export const peddlerLb = (share: number, roll: number) => Math.round(PEDDLER_LB * (0.6 + 0.8 * roll) * share)

/** The greetings a peddler carries (a player picks one: no free text between players). */
export const GREETINGS = [
  'Thinking of you!',
  'We miss you. Come and visit when the roads are dry.',
  'Hope the harvest is kind to you.',
  'Wishing you a warm hearth this winter.',
  'Thank you for everything.',
  'Good luck with the building!',
  'Glad to have you as a neighbour.',
  'A little something from us.',
] as const
