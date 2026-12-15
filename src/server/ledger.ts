/** One task list per person. A person plays in one or more worlds, with a village (a player) in each; their 1-2-3
 *  tasks, habits, freezes, vacations and unspent actions are one list (a Ledger), the same in every world:
 *
 *  - whatever the person does to it in one world (ticks a task, keeps a habit, spends or splits an action) changes
 *    the list, and the game server sets it on their villages in their other worlds (a 'ledger' event), so an action
 *    shows up everywhere and, once spent anywhere, is gone everywhere;
 *  - each world still works out its own nights from the shared days (DayRecord.ticked stays the world's own);
 *  - joining a new world needs no whole actions unspent: the new village starts with the person's list, and any
 *    half-done actions are given up.
 *
 *  The server keeps the list (table task_ledgers) for people with villages in more than one world; with only one,
 *  the village's own is the list. The first time a person with several worlds acts, their villages' lists are
 *  merged into one (`merge`): every task ticked counts once, and an action spent in any of them stays spent.
 *
 *  Plain functions of the worlds' states, for the game server (supabase/functions/quex-act). */
import { tokenKey } from '../game/reducer'
import type { DayRecord, GameEvent, GameState, Ledger, Player, TaskStatus, Token } from '../game/types'

/** Events that change a person's task list. */
export const LEDGER_EVENTS = ['progress', 'habit', 'habitAdd', 'habitRemove', 'habitEdit', 'habitGoal', 'drink', 'freeze', 'dayoff', 'vacation', 'resetHour', 'split', 'act'] as const
export const changesLedger = (ev: GameEvent) => (LEDGER_EVENTS as readonly string[]).includes(ev.t)

/** A village's task list (the person's part of its player). */
export function ledgerOf(p: Player): Ledger {
  const days: Ledger['days'] = {}
  for (const [date, d] of Object.entries(p.days)) {
    const { ticked: _t, ...rest } = d
    days[date] = structuredClone(rest)
  }
  return {
    days, habits: structuredClone(p.habits), habitSlots: p.habitSlots, freezes: p.freezes, tokens: structuredClone(p.tokens),
    resetHour: p.resetHour, resetChangedAt: p.resetChangedAt, tz: p.tz,
    ...(p.vacations?.length ? { vacations: structuredClone(p.vacations) } : {}),
  }
}

/** Does a village's list (a) already say what the person's (b) does? Days the village has that the person's list
 *  hasn't don't count if nothing was done on them (each world makes an empty day of its own as it works out a night). */
export function sameLedger(a: Ledger, b: Ledger): boolean {
  const { days: da, ...ra } = a, { days: db, ...rb } = b
  if (JSON.stringify(ra) !== JSON.stringify(rb)) return false
  for (const [date, d] of Object.entries(db)) if (JSON.stringify(da[date]) !== JSON.stringify(d)) return false
  return Object.entries(da).every(([date, d]) => db[date] || blank(d))
}
const blank = (d: Omit<DayRecord, 'ticked'>) => d.slots.every((s) => s.status === 'none' && !s.off) && !d.habitsDone.length && !d.frozen && !Object.values(d.amounts ?? {}).some((n) => n)

const RANK: Record<TaskStatus, number> = { none: 0, half: 1, full: 2 }

/** One list from several villages' (the first is the person's main one): each day's tasks as far as they got in
 *  any of them, every habit, and an action left unspent only if it's unspent in every village that has the task
 *  ticked (spent anywhere, it stays spent). */
export function merge(players: Player[]): Ledger {
  const [first, ...rest] = players
  const out = ledgerOf(first)
  for (const p of rest) {
    const l = ledgerOf(p)
    for (const [date, d] of Object.entries(l.days)) {
      const o = out.days[date]
      if (!o) { out.days[date] = d; continue }
      o.slots = o.slots.map((s, k) => (d.slots[k] && RANK[d.slots[k].status] > RANK[s.status] ? { ...s, status: d.slots[k].status } : s))
        .map((s, k) => (d.slots[k]?.off && s.status !== 'full' ? { ...s, off: true } : s))
      if (d.sick) o.sick = true
      o.habitsDone = [...new Set([...o.habitsDone, ...d.habitsDone])]
      if (d.amounts) o.amounts = { ...d.amounts, ...Object.fromEntries(Object.entries(o.amounts ?? {}).map(([k, n]) => [k, Math.max(n, d.amounts![k] ?? 0)])) }
      o.frozen = o.frozen || d.frozen
    }
    for (const h of l.habits) if (!out.habits.some((x) => x.id === h.id)) out.habits.push(h)
    out.habitSlots = Math.max(out.habitSlots, l.habitSlots)
    out.freezes = Math.min(out.freezes, l.freezes)
    if (!out.vacations && l.vacations) out.vacations = l.vacations
  }
  // an action is unspent only where every village that ticked its task still holds it
  const ticked = (p: Player, key: string) => {
    const [date, slot] = [key.slice(0, key.lastIndexOf(':')), Number(key.slice(key.lastIndexOf(':') + 1))]
    return RANK[p.days[date]?.slots[slot]?.status ?? 'none'] > 0
  }
  const tokens: Token[] = []
  for (const t of players.flatMap((p) => p.tokens)) {
    const key = tokenKey(t)
    if (tokens.some((u) => tokenKey(u) === key)) continue
    const holders = players.filter((p) => ticked(p, key))
    if (holders.every((p) => p.tokens.some((u) => tokenKey(u) === key))) tokens.push(structuredClone(t))
  }
  out.tokens = tokens
  return out
}

/** A list with its half-done actions given up (to join a new world). */
export const withoutHalves = (l: Ledger): Ledger => ({ ...l, tokens: l.tokens.filter((t) => t.strength >= 1) })

/** Why a person can't join a new world yet: whole actions still unspent on their list. */
export function joinProblem(l: Ledger): string | null {
  const n = l.tokens.filter((t) => t.strength >= 1).length
  return n ? `Spend your ${n} unspent action${n === 1 ? '' : 's'} first: a new world starts with none. Half-done ones are given up when you join.` : null
}

/** Set a village's task list to the person's. */
export function ledgerEvent(l: Ledger, playerId: string, id: string, why?: string): GameEvent {
  return { t: 'ledger', id, at: new Date().toISOString(), playerId, ledger: l, ...(why ? { why } : {}) }
}

/** Is an action (by its task) still on the person's list? (An action spent in another world isn't.) */
export const onLedger = (l: Ledger, state: GameState, playerId: string, tokenId: string) => {
  const t = state.players[playerId]?.tokens.find((x) => x.id === tokenId)
  return !t || l.tokens.some((u) => tokenKey(u) === tokenKey(t))
}

/** What a person has in one world, for the world switcher: their village there, and their actions unspent. */
export function standing(state: GameState, playerId: string): { village: string; whole: number; half: number } | null {
  const p = state.players[playerId]
  const v = p && state.villages[p.villageId]
  if (!p || !v) return null
  return { village: v.name, whole: p.tokens.filter((t) => t.strength >= 1).length, half: p.tokens.filter((t) => t.strength < 1).length }
}

export type { DayRecord }
