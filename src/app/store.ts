/** App store: the game state, and where it comes from.
 *
 *  Online (SupabaseStore), the game server holds each world's state: the app
 *  loads it, sends actions to the server, and shows them straight away while
 *  they're on their way (pending). The server's answer, and other players'
 *  actions, arrive over realtime and are applied to the last state the server
 *  confirmed (base). If one goes missing, the app reloads the state.
 *
 *  Offline builds (LocalStore, no backend) keep a log on the device and replay
 *  it, as everything did before the server took over.
 *
 *  Task *labels* are private and never leave the device: they live in
 *  `labels`, not in events.
 */
import { dayPlan, type Repeat } from './repeats'
import { tidyTodos, todoPlan, type Todo } from './todos'
import { PLAN_SIZES } from '../game/data'
import { generateWorld } from '../world/generate'
import { linkCamps } from '../game/nomad'
import type { World } from '../world/types'
import { addDays, playerDate } from '../game/calendar'
import { apply, newGame, pendingTicks, upgradeState } from '../game/reducer'
import { levelWorld } from '../game/city'
import { RULES } from '../game/rules'
import type { GameEvent, GameState, ISODate } from '../game/types'
import type { Access } from './supabase'

/** An action with no answer from the server this long gets the red banner (see Game.lag). */
export const SLOW_MS = 10_000

export interface Snapshot { state: GameState; n: number }
export type Sent = { status: 'ok'; n: number; event: GameEvent } | { status: 'refused'; error: string } | { status: 'queued' }

export interface EventStore {
  load(): Promise<GameEvent[]>
  append(ev: GameEvent): Promise<void>
  /** n: the action's number in the world (server-held worlds) */
  subscribe(cb: (ev: GameEvent, n?: number) => void): () => void
  /** server-held worlds: the state now, sending actions, and those not sent yet */
  snapshot?(): Promise<Snapshot>
  send?(ev: GameEvent): Promise<Sent>
  outbox?(): GameEvent[]
  keep?(snap: Snapshot): void
  onOnline?: () => void
  /** the last send couldn't reach the server */
  offline?: boolean
  /** private task names synced to the owner's account (online only) */
  /** `own`: the person's own villages here (their task names are one list, for all their worlds) */
  loadLabels?(playerIds: string[], own?: string[]): Promise<{ player_id: string; date: string; slot: number; text: string }[]>
  saveLabel?(playerId: string, date: string, slot: number, text: string, own?: boolean): Promise<void>
  /** the person's recurring tasks (online only; null: couldn't load) */
  loadRepeats?(): Promise<{ rules: Repeat[]; todos: Todo[] } | null>
  saveRepeats?(rules: Repeat[]): Promise<void>
  saveTodos?(todos: Todo[]): Promise<void>
}

export type LabelStatus = 'saving' | 'saved' | 'error'

export interface Meta {
  worldSeed: string
  seasonStart: ISODate
  /** players controlled on this device (hot-seat for testing co-op locally) */
  localPlayers: string[]
  activePlayer: string | null
  /** private task labels: labels[playerId][date][slot] */
  labels: Record<string, Record<string, string[]>>
  /** dev: shift "now" by whole days to test ticks and seasons */
  dayOffset: number
  joinedOn: Record<string, ISODate>
  /** players who've hidden the getting-started guide on this device */
  guideDone?: string[]
  /** the person's recurring tasks (see repeats.ts): kept here, and online in task_repeats */
  repeats?: Repeat[]
  /** the person's to-do list (see todos.ts): here, and online beside the recurring tasks */
  todos?: Todo[]
}

const META_KEY = 'quex:meta:v1'
const EVENTS_KEY = 'quex:events:v1'

function safeGet(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function safeSet(key: string, v: string) {
  try { localStorage.setItem(key, v) } catch { /* private mode etc. */ }
}

export class LocalStore implements EventStore {
  private subs = new Set<(ev: GameEvent) => void>()
  async load() {
    try { return JSON.parse(safeGet(EVENTS_KEY) ?? '[]') as GameEvent[] } catch { return [] }
  }
  async append(ev: GameEvent) {
    const all = await this.load()
    all.push(ev)
    safeSet(EVENTS_KEY, JSON.stringify(all))
  }
  subscribe(cb: (ev: GameEvent) => void) {
    this.subs.add(cb)
    return () => this.subs.delete(cb)
  }
}

export function loadMeta(): Meta | null {
  try { return JSON.parse(safeGet(META_KEY) ?? 'null') } catch { return null }
}
export function saveMeta(m: Meta) {
  safeSet(META_KEY, JSON.stringify(m))
}
export function resetLocal() {
  try { localStorage.removeItem(META_KEY); localStorage.removeItem(EVENTS_KEY) } catch { /* ignore */ }
}

export function newMeta(seed: string): Meta {
  const today = new Date().toISOString().slice(0, 10)
  // seasons start on a Sunday
  const d = new Date(today + 'T00:00:00Z')
  const sunday = addDays(today, -d.getUTCDay())
  return { worldSeed: seed, seasonStart: sunday, localPlayers: [], activePlayer: null, labels: {}, dayOffset: 0, joinedOn: {} }
}

let idCounter = 0
export function eventId() {
  return `${Date.now().toString(36)}-${(idCounter++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export class Game {
  world: World
  state: GameState
  events: GameEvent[] = []
  private listeners = new Set<() => void>()
  private unsub: () => void = () => {}
  meta: Meta
  store: EventStore

  /** `world`: made already (by the world worker, see world/load.ts); else it's generated here */
  constructor(meta: Meta, store: EventStore, world?: World) {
    this.meta = meta
    this.store = store
    this.world = world ?? generateWorld(meta.worldSeed)
    this.state = newGame(this.world, meta.seasonStart)
  }

  /** Rebuild state from the log in time order (stable for equal timestamps). */
  replay() {
    this.events.sort((a, b) => (a.at === b.at ? 0 : a.at < b.at ? -1 : 1))
    this.state = newGame(this.world, this.meta.seasonStart)
    levelWorld(this.world, this.state.levelled, this.state.coal, this.state.placed)
    for (const ev of this.events) apply(this.state, this.world, ev)
  }

  // ---------------------------------------------------------- server-held worlds

  /** the last state the server confirmed, and how many actions it has had */
  private base: GameState | null = null
  private n = 0
  /** our actions on their way to the server, shown on top of base */
  private pending: GameEvent[] = []
  /** a world held on the server (online), not just on this device */
  get served() { return !!this.store.snapshot }

  /** The server runs different rules from this copy of the game (an app a release behind, or a page open across an
   *  update): its states are shown as they come, and nothing is worked out here on top of them, since it could come
   *  out differently. See scripts/rules.mjs. */
  get stale(): boolean { return !!this.serverRules && this.serverRules !== RULES }
  /** the rules the server last said it runs (on its states, and on each action it saves) */
  private serverRules: string | undefined

  private show() {
    if (!this.base) return
    this.state = structuredClone(this.base)
    linkCamps(this.state)
    // a state saved before a rename (until the server's next action brings it up to date)
    upgradeState(this.state, this.world, new Date().toISOString())
    levelWorld(this.world, this.state.levelled, this.state.coal, this.state.placed)
    for (const ev of this.pending) apply(this.state, this.world, ev)
    this.emit()
  }

  /** Reload the world from the server (on start, and whenever we might have missed something). */
  async resync() {
    const snap = await this.store.snapshot!()
    this.base = snap.state
    if (snap.state.rules) this.serverRules = snap.state.rules
    this.n = snap.n
    // keep showing what's still to send (queued here, or offline); one already on
    // its way may be in this state, so it waits for its answer
    const keep = new Set([...(this.store.outbox?.() ?? []).map((e) => e.id), ...this.unsent])
    this.pending = this.pending.filter((e) => keep.has(e.id))
    this.show()
  }

  /** An action the server has saved: ours coming back, or someone else's. */
  private confirmed(ev: GameEvent, n?: number) {
    const next = this.pending[0]?.id === ev.id
    this.pending = this.pending.filter((e) => e.id !== ev.id)
    if (ev.rules) this.serverRules = ev.rules
    if (n == null || !this.base) { void this.resync(); return }
    if (n <= this.n) { this.show(); return } // already have it
    if (n !== this.n + 1) { void this.resync(); return } // missed one
    if (this.stale) { void this.resync(); return } // the server's rules aren't ours: take its state
    apply(this.base, this.world, ev)
    this.n = n
    this.store.keep?.({ state: this.base, n })
    // our own action, the next in line, and nothing from anyone else in between: the page already shows it (the
    // server only stamped its own clock on it), so there's nothing to redraw. The next change from elsewhere, or a
    // reload, shows the server's copy.
    if (next) return
    this.show()
  }

  /** Sends go one at a time, in the order they were made: the server checks each
   *  against the state the ones before it left. */
  private chain: Promise<void> = Promise.resolve()
  private enqueue(job: () => Promise<void>): Promise<void> {
    this.chain = this.chain.then(job).catch((e) => console.warn('send', e))
    return this.chain
  }
  /** Resolves once everything dispatched so far has had the server's answer (or been queued). */
  settled(): Promise<void> { return this.chain }

  private retry: ReturnType<typeof setTimeout> | null = null
  /** dispatched, waiting their turn to send */
  private unsent = new Set<string>()
  /** the action now on its way to the server has waited SLOW_MS for its answer */
  private slowSend = false
  private slowTimer: ReturnType<typeof setTimeout> | null = null
  /** How the server is keeping up: 'slow' when an action has waited SLOW_MS for its answer, 'offline' while actions
   *  wait on this device for the connection; null when everything has gone through (or is just on its way). */
  get lag(): 'slow' | 'offline' | null {
    if (this.store.offline && (this.store.outbox?.().length ?? 0) > 0) return 'offline'
    return this.slowSend ? 'slow' : null
  }
  /** actions kept on this device, waiting to be sent */
  get waiting(): number { return this.store.outbox?.().length ?? 0 }

  private async send(ev: GameEvent) {
    this.unsent.delete(ev.id)
    if (this.slowTimer) clearTimeout(this.slowTimer)
    this.slowTimer = setTimeout(() => { this.slowSend = true; this.emit() }, SLOW_MS)
    let r: Sent
    try {
      r = await this.store.send!(ev)
    } finally {
      const wasSlow = this.slowSend
      this.slowSend = false
      clearTimeout(this.slowTimer)
      this.slowTimer = null
      if (wasSlow) this.emit()
    }
    if (r.status === 'ok') this.confirmed(r.event, r.n)
    else if (r.status === 'refused') {
      this.pending = this.pending.filter((e) => e.id !== ev.id)
      // a join turned down (actions still unspent in another world): this device isn't playing here after all
      if (ev.t === 'join') {
        this.meta.localPlayers = this.meta.localPlayers.filter((id) => id !== ev.playerId)
        if (this.meta.activePlayer === ev.playerId) this.meta.activePlayer = this.meta.localPlayers[0] ?? null
        delete this.meta.joinedOn[ev.playerId]
        this.saveMeta()
      }
      // a nightly tick someone else already did is no news
      if (ev.t === 'join') this.alert = `You can't join yet: ${r.error}`
      else if (ev.t !== 'tick') this.alert = `The server turned it down: ${r.error}. Your goods and actions are as they were.`
      this.show()
    } else {
      // kept on this device: the red banner says so (see lag), and it keeps trying
      this.emit()
      if (!this.retry) this.retry = setTimeout(() => { this.retry = null; void this.sendOutbox() }, 20_000)
    }
  }

  /** Send what was done offline, oldest first. */
  sendOutbox(): Promise<void> {
    return this.enqueue(async () => {
      if (!this.store.outbox) return
      for (const ev of this.store.outbox()) {
        await this.send(ev)
        if (this.store.outbox().some((e) => e.id === ev.id)) break // still offline
      }
    })
  }

  async init() {
    if (this.served) return this.initServed()
    this.events = await this.store.load()
    this.replay()
    this.unsub = this.store.subscribe((ev) => {
      if (this.events.some((e) => e.id === ev.id)) return
      const last = this.events[this.events.length - 1]
      this.events.push(ev)
      if (last && ev.at < last.at) this.replay() // arrived out of order: rebuild in time order
      else apply(this.state, this.world, ev)
      this.emit()
    })
    await this.catchUp()
    this.emit()
  }

  private async initServed() {
    this.pending = [...(this.store.outbox?.() ?? [])]
    await this.resync()
    this.unsub = this.store.subscribe((ev, n) => this.confirmed(ev, n))
    this.store.onOnline = () => { void this.resync().then(() => this.sendOutbox()).catch((e) => console.warn('resync', e)) }
    // coming back to the tab: catch up on anything realtime missed while asleep
    const wake = () => {
      if (document.visibilityState === 'visible') void this.resync().then(() => this.catchUp()).catch((e) => console.warn('resync', e))
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', wake)
      const unsub = this.unsub
      this.unsub = () => { unsub(); document.removeEventListener('visibilitychange', wake) }
    }
    await this.sendOutbox()
    await this.catchUp()
    this.emit()
  }

  dispose() { this.unsub() }

  on(cb: () => void) {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  private emit() { for (const l of this.listeners) l() }
  /** redraw listeners (e.g. when the connection status changes) */
  poke() { this.emit() }

  now(): Date {
    return new Date(Date.now() + this.meta.dayOffset * 86_400_000)
  }

  today(playerId = this.meta.activePlayer): ISODate {
    const p = playerId ? this.state.players[playerId] : null
    return playerDate(this.now(), p?.resetHour ?? 0, p?.tz ?? -new Date().getTimezoneOffset())
  }

  async dispatch(ev: GameEvent) {
    if (this.served) {
      // show it now; the server's answer replaces it
      // show it now, and send it in the background (see settled); the server's answer replaces it
      this.pending.push(ev)
      apply(this.state, this.world, ev)
      this.emit()
      this.unsent.add(ev.id)
      void this.enqueue(() => this.send(ev))
      return
    }
    this.events.push(ev)
    apply(this.state, this.world, ev)
    await this.store.append(ev)
    this.emit()
  }

  /** Emit tick events for every local player's finished days. */
  async catchUp() {
    for (const pid of this.meta.localPlayers) {
      const p = this.state.players[pid]
      if (!p) continue
      const today = this.today(pid)
      const joined = this.meta.joinedOn[pid] ?? today
      for (const date of pendingTicks(p, today, joined)) {
        await this.dispatch({ t: 'tick', id: eventId(), at: this.now().toISOString(), playerId: pid, date })
      }
    }
  }

  saveMeta() { if (!this.guest) saveMeta(this.meta); this.emit() }

  /** A task's name: the one typed for that day, or else the person's recurring task in that slot. */
  label(pid: string, date: string, slot: number) {
    return this.meta.labels[pid]?.[date]?.[slot] || this.repeatAt(pid, date, slot)?.text || this.todoAt(pid, date, slot)?.text || ''
  }

  /** The person's to-do list (their own villages only). */
  get todos(): Todo[] { return this.meta.todos ?? [] }
  /** The to-do in a free slot of a day (today: the most important; days ahead: what's pinned to them). */
  todoAt(pid: string, date: string, slot: number): Todo | null {
    if (!this.todos.length || !this.ownVillages().includes(pid)) return null
    const reps = this.repeats.length ? dayPlan(this.repeats, date).slots : []
    const taken = PLAN_SIZES.map((_, k) => !!this.meta.labels[pid]?.[date]?.[k] || !!reps[k])
    return todoPlan(this.todos, date, this.today(pid), taken)[slot] ?? null
  }
  /** Change the to-do list: here at once, and online. */
  async setTodos(todos: Todo[]) {
    this.meta.todos = tidyTodos(todos, this.today())
    this.saveMeta()
    if (!this.store.saveTodos) return
    try { await this.store.saveTodos(this.meta.todos) } catch (e) { console.warn('to-dos not saved', e); this.repeatStatus = 'error'; this.emit() }
  }
  /** The name typed for that day only (empty: none). */
  typedLabel(pid: string, date: string, slot: number) {
    return this.meta.labels[pid]?.[date]?.[slot] ?? ''
  }

  /** The person's recurring tasks (their own villages only). */
  get repeats(): Repeat[] { return this.meta.repeats ?? [] }
  /** The recurring task in a slot of a day, unless a name was typed for that day. */
  repeatAt(pid: string, date: string, slot: number): Repeat | null {
    if (!this.repeats.length || !this.ownVillages().includes(pid)) return null
    return dayPlan(this.repeats, date).slots[slot] ?? null
  }
  repeatStatus: LabelStatus | undefined
  /** Change the recurring tasks: here at once, and online. */
  async setRepeats(rules: Repeat[]) {
    this.meta.repeats = rules
    this.saveMeta()
    if (!this.store.saveRepeats) return
    this.repeatStatus = 'saving'
    this.emit()
    try {
      await this.store.saveRepeats(rules)
      this.repeatStatus = 'saved'
    } catch (e) {
      console.warn('repeats not saved', e)
      this.repeatStatus = 'error'
    }
    this.emit()
  }
  /** Pull the recurring tasks (online). */
  async syncRepeats() {
    if (!this.store.loadRepeats) return
    const got = await this.store.loadRepeats()
    if (!got) return
    this.meta.repeats = got.rules
    this.meta.todos = got.todos
    this.saveMeta()
  }

  private labelState = new Map<string, LabelStatus>()
  private labelTimers = new Map<string, ReturnType<typeof setTimeout>>()
  labelStatus(pid: string, date: string, slot: number): LabelStatus | undefined {
    const st = this.labelState.get(`${pid}|${date}|${slot}`)
    // offline, anything already stored on this device is saved
    return st ?? (!this.store.saveLabel && this.label(pid, date, slot) ? 'saved' : undefined)
  }

  /** Saved on this device at once; synced to the account after a short pause
   *  in typing (or straight away with `now`, e.g. on blur). */
  setLabel(pid: string, date: string, slot: number, text: string, now = false) {
    const byDate = (this.meta.labels[pid] ??= {})
    const arr = (byDate[date] ??= ['', '', '', '', '', ''])
    const changed = arr[slot] !== text
    arr[slot] = text
    const key = `${pid}|${date}|${slot}`
    if (!this.store.saveLabel) {
      this.labelState.set(key, 'saved')
      this.saveMeta()
      return
    }
    const pending = this.labelTimers.has(key)
    const retry = now && (pending || this.labelState.get(key) === 'error')
    if (!changed && !retry) return
    this.labelState.set(key, 'saving')
    this.saveMeta()
    clearTimeout(this.labelTimers.get(key))
    this.labelTimers.set(key, setTimeout(async () => {
      this.labelTimers.delete(key)
      try {
        await this.store.saveLabel!(pid, date, slot, arr[slot], this.ownVillages().includes(pid))
        if (!this.labelTimers.has(key)) this.labelState.set(key, 'saved')
      } catch (e) {
        console.warn('label not saved', e)
        this.labelState.set(key, 'error')
      }
      this.emit()
    }, now ? 0 : 700))
  }

  // ---------------------------------------------------------- guardians

  /** Online only: who is signed in, and who guards / plays which player. */
  access: Access | null = null
  /** a message to show once the game opens */
  flash: string | null = null
  /** an action that didn't reach the server or was refused: shown as a pop-up */
  alert: string | null = null
  setAccess(a: Access | null) { this.access = a; this.emit() }

  /** Looking around without an account: read-only. */
  get guest() { return !!(this.store as { guest?: boolean }).guest }
  /** Can this account change the world's settings? */
  isAdmin() { return !!this.access?.me && this.access.admins.includes(this.access.me) }
  /** A user's name in this world (the name of a village they play). */
  userName(user: string): string {
    const a = this.access
    const pid = a?.owners.find((o) => o.user === user && this.state.players[o.player])?.player
    return pid ? this.state.players[pid].name : user === a?.me ? 'you' : 'someone'
  }

  /** Player ids this account looks after as a parent/guardian. */
  wards(): string[] {
    const a = this.access
    if (!a?.me) return []
    return a.guardians.filter((g) => g.user === a.me && this.state.players[g.player]).map((g) => g.player)
  }
  isSupervised(pid: string) { return !!this.access?.guardians.some((g) => g.player === pid) }
  isGuardianOf(pid: string) { return !!this.access?.me && this.access.guardians.some((g) => g.player === pid && g.user === this.access!.me) }
  /** Tasks and habits: guardians set them for supervised players; otherwise the player does. */
  canEditTasks(pid: string) {
    if (this.isGuardianOf(pid)) return true
    return this.meta.localPlayers.includes(pid) && !this.isSupervised(pid)
  }
  /** Names of a player's guardians, by the villages those accounts play. */
  guardianNames(pid: string): string[] {
    const a = this.access
    if (!a) return []
    const users = a.guardians.filter((g) => g.player === pid).map((g) => g.user)
    return users.map((u) => {
      const names = a.owners.filter((o) => o.user === u).map((o) => this.state.players[o.player]?.name).filter(Boolean)
      return names[0] ?? (u === a.me ? 'you' : 'a parent')
    })
  }

  /** The person's own villages on this device: their task names are theirs in every world. (Not the children they look
   *  after, and not a village a parent looks after: parent and child share its names, kept by village.) */
  ownVillages(): string[] {
    const wards = new Set(this.wards())
    return this.meta.localPlayers.filter((id) => !wards.has(id) && !this.isSupervised(id))
  }

  /** A task name changed elsewhere (a parent, the child's other device, or the person's own other world: player_id ''). */
  remoteLabel(r: { player_id: string; date: string; slot: number; text: string }) {
    if (!r.player_id) { for (const id of this.ownVillages()) this.remoteLabel({ ...r, player_id: id }); return }
    const key = `${r.player_id}|${r.date}|${r.slot}`
    if (this.labelTimers.has(key)) return // we're mid-edit here: ours wins
    const arr = ((this.meta.labels[r.player_id] ??= {})[r.date] ??= ['', '', '', '', '', ''])
    arr[r.slot] = r.text
    this.labelState.set(key, 'saved')
    this.saveMeta()
  }

  /** Pull task names (online) for this account's players and wards into the local copy. */
  async syncLabels() {
    const ids = [...new Set([...this.meta.localPlayers, ...this.wards()])]
    if (!this.store.loadLabels || !ids.length) return
    const rows = await this.store.loadLabels(ids, this.ownVillages())
    for (const r of rows) {
      const arr = ((this.meta.labels[r.player_id] ??= {})[r.date] ??= ['', '', '', '', '', ''])
      arr[r.slot] = r.text
      this.labelState.set(`${r.player_id}|${r.date}|${r.slot}`, 'saved')
    }
    this.saveMeta()
  }
}
/** Forget which world and villages this device plays (another account is signing in). */
export function clearMeta() {
  try { localStorage.removeItem(META_KEY) } catch { /* ignore */ }
}
