/** Recurring tasks: a person's own, private like task names, the same in every world.
 *
 *  A repeat is a task's name and size, and when it comes round: every day, on chosen weekdays every week, or on the
 *  nth weekday of the month (1st to 4th, or the last), so a month's tasks always fall on a day of the same kind
 *  ("2nd Tuesday") and a week can be planned around them. Saturday is the Sabbath: nothing repeats on it.
 *  A single day can be skipped, or moved to another day, without changing the pattern; and a name typed into a slot
 *  for one day wins over the repeat's (the slot is the player's for that day).
 *
 *  On a day, the repeats due fill the slots of their size in the order they were made (the big task, then the two
 *  medium ones, then the three small ones); any that don't fit are a clash, shown when the repeat is made. */
import { addDays, weekday } from '../game/calendar'
import { PLAN_SIZES, type TaskSize } from '../game/data'
import type { ISODate } from '../game/types'

export interface Repeat {
  id: string
  text: string
  size: TaskSize
  every: 'day' | 'week' | 'month'
  /** 'week': the weekdays (0 = Sunday) */
  days?: number[]
  /** 'month': which one (1-4, or -1 for the last) and of which weekday */
  nth?: number
  weekday?: number
  /** days this one was skipped */
  skip?: ISODate[]
  /** single days moved to another day */
  moves?: { from: ISODate; to: ISODate }[]
}

export const NTH_LABEL: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', [-1]: 'last' }
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Which of its weekday in the month a day is: 1 for the first ... 5; and whether it's the last. */
export function nthOfMonth(date: ISODate): { nth: number; last: boolean } {
  const day = Number(date.slice(8, 10))
  const nth = Math.ceil(day / 7)
  const last = addDays(date, 7).slice(0, 7) !== date.slice(0, 7)
  return { nth, last }
}

/** Does the pattern fall on this day (before skips and moves)? */
export function falls(r: Repeat, date: ISODate): boolean {
  const w = weekday(date)
  if (w === 6) return false
  if (r.every === 'day') return true
  if (r.every === 'week') return !!r.days?.includes(w)
  if (r.weekday !== w || r.nth === undefined) return false
  const { nth, last } = nthOfMonth(date)
  return r.nth === -1 ? last : r.nth === nth
}

/** Is the repeat due on this day: by its pattern (unless skipped or moved away), or moved onto it? */
export function dueOn(r: Repeat, date: ISODate): boolean {
  if (r.moves?.some((m) => m.to === date)) return true
  if (!falls(r, date)) return false
  return !r.skip?.includes(date) && !r.moves?.some((m) => m.from === date)
}

/** The repeats on a day, by slot (index into PLAN_SIZES), and those that found no slot of their size free. */
export function dayPlan(rules: Repeat[], date: ISODate): { slots: (Repeat | null)[]; over: Repeat[] } {
  const slots: (Repeat | null)[] = PLAN_SIZES.map(() => null)
  const over: Repeat[] = []
  if (weekday(date) === 6) return { slots, over }
  for (const r of rules) {
    if (!dueOn(r, date)) continue
    const i = PLAN_SIZES.findIndex((sz, k) => sz === r.size && !slots[k])
    if (i < 0) over.push(r)
    else slots[i] = r
  }
  return { slots, over }
}

/** Days in the next `days` (from `from`) where the repeats don't all fit, first ones first. */
export function clashes(rules: Repeat[], from: ISODate, days = 366): { date: ISODate; over: Repeat[] }[] {
  const out: { date: ISODate; over: Repeat[] }[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i)
    const { over } = dayPlan(rules, date)
    if (over.length) out.push({ date, over })
  }
  return out
}

/** The pattern in words: "Every day", "Mondays and Thursdays", "The 2nd Tuesday of the month". */
export function describe(r: Repeat): string {
  if (r.every === 'day') return 'Every day (not Saturday)'
  if (r.every === 'week') {
    const d = (r.days ?? []).slice().sort().map((x) => `${DAY_NAMES[x]}s`)
    return d.length <= 1 ? `Every ${DAY_NAMES[r.days?.[0] ?? 0]}` : `${d.slice(0, -1).join(', ')} and ${d[d.length - 1]}`
  }
  return `The ${NTH_LABEL[r.nth ?? 1]} ${DAY_NAMES[r.weekday ?? 0]} of the month`
}

/** The next days it comes round (after skips and moves), from `from`. */
export function nextDates(r: Repeat, from: ISODate, count = 3, horizon = 120): ISODate[] {
  const out: ISODate[] = []
  for (let i = 0; i < horizon && out.length < count; i++) {
    const d = addDays(from, i)
    if (dueOn(r, d)) out.push(d)
  }
  return out
}

/** Forget skips and moves long past. */
export function tidy(r: Repeat, today: ISODate): Repeat {
  const old = addDays(today, -40)
  return { ...r, skip: r.skip?.filter((d) => d >= old), moves: r.moves?.filter((m) => m.from >= old || m.to >= old) }
}

/** A problem with a repeat as made, or null. */
export function repeatProblem(r: Repeat): string | null {
  if (!r.text.trim()) return 'Give the task a name'
  if (r.text.length > 200) return 'Keep the name under 200 letters'
  if (r.every === 'week' && (!r.days?.length || r.days.some((d) => d < 0 || d > 5))) return 'Pick at least one day, Sunday to Friday'
  if (r.every === 'month' && (r.weekday === undefined || r.weekday < 0 || r.weekday > 5 || ![1, 2, 3, 4, -1].includes(r.nth ?? 0))) return 'Pick which weekday of the month (not Saturday)'
  return null
}
