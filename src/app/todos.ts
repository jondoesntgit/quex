/** The running to-do list: a person's own, private like task names, the same in every world.
 *
 *  A to-do has a size (its category: a big, medium or small task) and a priority. Each day, after the names typed
 *  in and the recurring tasks (repeats.ts), the free slots of each size are filled from the list: first what was
 *  pinned to that day on the calendar (or pinned to a day gone by and not done yet), then the most important of the
 *  rest. A to-do keeps coming back, day after day, until it's ticked fully done; half done, it's back tomorrow.
 *  A to-do pinned to a later day waits for it. Days ahead show only what's pinned to them. */
import { PLAN_SIZES, type TaskSize } from '../game/data'
import type { ISODate } from '../game/types'

export interface Todo {
  id: string
  text: string
  size: TaskSize
  /** 1 high, 2 normal, 3 low */
  priority: 1 | 2 | 3
  /** when it was added (for its place among equals) */
  added: string
  /** pinned to this day on the calendar */
  on?: ISODate
  /** the day it was ticked fully done */
  done?: ISODate
  /** days it was worked on (ticked half or full) in a slot: it takes no other slot those days */
  worked?: ISODate[]
}

export const PRIORITY_LABEL: Record<Todo['priority'], string> = { 1: 'High', 2: 'Normal', 3: 'Low' }

/** The list in the order it's taken from: pinned (earliest first), then by priority, then oldest first. */
export function ordered(todos: Todo[]): Todo[] {
  return todos.filter((t) => !t.done).sort((a, b) =>
    (a.on ? 0 : 1) - (b.on ? 0 : 1) || (a.on && b.on ? a.on.localeCompare(b.on) : 0) || a.priority - b.priority || a.added.localeCompare(b.added))
}

/** Which to-do goes in each slot of a day, given the slots already taken (a typed name or a recurring task). */
export function todoPlan(todos: Todo[], date: ISODate, today: ISODate, taken: boolean[]): (Todo | null)[] {
  const out: (Todo | null)[] = PLAN_SIZES.map(() => null)
  if (date < today) return out
  const used = new Set<string>()
  const pool = ordered(todos).filter((t) => !t.worked?.includes(date) && (date === today ? !t.on || t.on <= date : t.on === date))
  PLAN_SIZES.forEach((size, k) => {
    if (taken[k]) return
    const t = pool.find((x) => x.size === size && !used.has(x.id))
    if (t) { used.add(t.id); out[k] = t }
  })
  return out
}

/** A to-do's slot was ticked: worked on that day, and done when ticked in full (undone if ticked back down). */
export function ticked(t: Todo, date: ISODate, status: 'none' | 'half' | 'full'): Todo {
  const worked = status === 'none' ? (t.worked ?? []).filter((d) => d !== date) : [...new Set([...(t.worked ?? []), date])].slice(-30)
  const done = status === 'full' ? date : t.done === date ? undefined : t.done
  return { ...t, worked, done }
}

/** Forget to-dos done more than a month ago. */
export const tidyTodos = (todos: Todo[], today: ISODate) => {
  const old = new Date(Date.parse(`${today}T00:00:00Z`) - 31 * 86_400_000).toISOString().slice(0, 10)
  return todos.filter((t) => !t.done || t.done >= old)
}
