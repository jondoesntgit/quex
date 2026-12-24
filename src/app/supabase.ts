/** Supabase store: the game server (Edge Function quex-act) holds each world's
 *  state; this loads it, sends actions to the server, and passes on the
 *  actions it saves, as they happen.
 *
 *  Switched on by VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY. Without them
 *  the app falls back to LocalStore and nothing leaves the device.
 *
 *  Privacy: events never carry task text (labels live only in local
 *  storage), so neighbours can only ever see done/half/missed pips.
 */
import type { Repeat } from './repeats'
import type { Todo } from './todos'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { GameEvent, GameState } from '../game/types'
import type { EventStore, Sent, Snapshot } from './store'
import { FAMILY_WORLD, SANDBOX_WORLD } from './worlds'
import { forgetAccount, savedSession, saveSession, setAway } from './accounts'
import { isNativeApp, shareBase } from './site'

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const supabaseEnabled = !!(URL_ && KEY)

/** A suffix that makes each realtime channel's topic unique. */
const topicId = () => Math.random().toString(36).slice(2, 10)

let client: Promise<SupabaseClient> | null = null
function getClient(): Promise<SupabaseClient> {
  return (client ??= import('@supabase/supabase-js').then(({ createClient }) => {
    const sb = createClient(URL_!, KEY!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
    // keep this account's newest tokens for switching back to it later (registered once)
    sb.auth.onAuthStateChange((_ev, session) => {
      const email = session?.user.email
      if (session && email && !session.user.is_anonymous) saveSession(email, session)
    })
    return sb
  }))
}

/** The shared world, or 'signin' when nobody is signed in with an email yet
 *  (the whole world sits behind sign-in, so there are no ghost villages). */
export async function createSupabaseStore(worldSeed: string, preview = false): Promise<SupabaseStore | 'signin' | null> {
  if (!supabaseEnabled) return null
  const sb = await getClient()
  // detectSessionInUrl has already turned an emailed sign-in link into a session
  const { data: s } = await sb.auth.getSession()
  if (!s.session || s.session.user.is_anonymous || !s.session.user.email) {
    // offline with an expired token: the session can't refresh, but this device
    // was signed in, so carry on from its copy of the world until we're back
    if (!navigator.onLine && savedSessionEmail()) return new SupabaseStore(sb, worldSeed)
    // looking around without an account (public worlds only)
    if (preview) { try { sessionStorage.setItem(GUEST_KEY, '1') } catch { /* ignore */ } }
    if (preview || account.isGuest()) return new SupabaseStore(sb, worldSeed, true)
    return 'signin'
  }
  if (account.isGuest()) account.leaveGuest(false) // signed in now: no longer a guest
  // a shared link may carry an invite, which lets a new player into a closed world
  const invite = new URLSearchParams(location.search).get('invite')
  const { error } = await sb.rpc('join_world', invite ? { p_world: worldSeed, p_invite: invite } : { p_world: worldSeed })
  // a world that isn't taking new players: look around it instead (it's public)
  if (error && /WORLD_CLOSED/.test(error.message)) return new SupabaseStore(sb, worldSeed, true, true)
  if (error) console.warn('join_world', error.message)
  return new SupabaseStore(sb, worldSeed)
}

/** The email of the session saved on this device, if any (works offline). */
function savedSessionEmail(): string | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!
      if (!/^sb-.*-auth-token$/.test(k)) continue
      const v = JSON.parse(localStorage.getItem(k) ?? 'null')
      const email = v?.user?.email ?? v?.currentSession?.user?.email
      if (email) return email
    }
  } catch { /* ignore */ }
  return null
}

/** A failure that means "can't reach the server" (retry later), not "refused". */
const offlineError = (msg: string) => !navigator.onLine || /fetch|network|load failed|timed? ?out/i.test(msg)

function readJSON<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback } catch { return fallback }
}
function writeJSON(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* full or private mode: offline copy is best-effort */ }
}

export class SupabaseStore implements EventStore {
  private sb: SupabaseClient
  private world: string
  /** true while showing the device's copy of the world because the server can't be reached */
  offline = false
  onStatus: () => void = () => {}
  /** back online: the game sends what's waiting */
  onOnline: () => void = () => {}

  /** read-only visitor: no account, or signed in to a world that isn't taking new players */
  readonly guest: boolean
  /** the visitor is signed in, but this world is closed to new players */
  readonly closedToMe: boolean

  constructor(sb: SupabaseClient, world: string, guest = false, closedToMe = false) {
    this.sb = sb
    this.world = world
    this.guest = guest
    this.closedToMe = closedToMe
    window.addEventListener('online', () => this.onOnline())
  }

  /** Can people without an account look at this world? */
  async isPublic(): Promise<boolean> {
    const { data, error } = await this.sb.rpc('world_is_public', { p_world: this.world })
    if (error) { console.warn('world_is_public', error.message); return false }
    return !!data
  }

  // -------------------------------------------------------------- world admin

  async setPublic(on: boolean) {
    const { error } = await this.sb.rpc('set_world_public', { p_world: this.world, p_public: on })
    if (error) throw new Error(error.message)
  }
  /** This player's invite into the world, fetched ahead of time so sharing stays instant. */
  invite: string | null = null
  async loadInvite() {
    if (this.guest) return
    const { data, error } = await this.sb.rpc('world_invite', { p_world: this.world })
    if (error) console.warn('world_invite', error.message)
    else this.invite = data as string
  }

  async setClosed(on: boolean) {
    const { error } = await this.sb.rpc('set_world_closed', { p_world: this.world, p_closed: on })
    if (error) throw new Error(error.message)
  }
  async addAdmin(user: string) {
    const { error } = await this.sb.rpc('add_world_admin', { p_world: this.world, p_user: user })
    if (error) throw new Error(error.message)
  }
  async removeAdmin(user: string) {
    const { error } = await this.sb.rpc('remove_world_admin', { p_world: this.world, p_user: user })
    if (error) throw new Error(error.message)
  }

  private get cacheKey() { return `quex:state:v2:${this.world}` }
  private get queueKey() { return `quex:outbox:v1:${this.world}` }
  /** actions made offline, waiting to be sent */
  outbox(): GameEvent[] { return readJSON<GameEvent[]>(this.queueKey, []) }
  private setOutbox(q: GameEvent[]) { writeJSON(this.queueKey, q) }

  private setOffline(v: boolean) {
    if (this.offline !== v) { this.offline = v; this.onStatus() }
  }

  /** The server holds the world: there's no log to replay (see snapshot). */
  async load(): Promise<GameEvent[]> { return [] }
  async append(ev: GameEvent) { await this.send(ev) }

  /** The world as the server has it now (or this device's last copy, offline). */
  async snapshot(): Promise<Snapshot> {
    if (this.guest && !(await this.isPublic())) throw new PrivateWorldError()
    try {
      const { data, error } = await this.sb.from('world_state').select('state, n').eq('world', this.world).maybeSingle()
      if (error) throw new Error(error.message)
      // a world nobody has played since the server took over: the server makes its first snapshot
      const snap = data ? { state: data.state as GameState, n: Number(data.n) } : await this.call<Snapshot>({ op: 'state', world: this.world })
      this.setOffline(false)
      writeJSON(this.cacheKey, snap)
      return snap
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const cached = readJSON<Snapshot | null>(this.cacheKey, null)
      if (cached && offlineError(msg)) { this.setOffline(true); return cached }
      throw e
    }
  }

  /** Remember the server's latest state on this device, for playing offline. */
  keep(snap: Snapshot) { writeJSON(this.cacheKey, snap) }

  private async call<T>(body: object): Promise<T> {
    const { data: s } = await this.sb.auth.getSession()
    // a request that hangs is given up after a while: an action is then kept on this device and sent again (the
    // server knows an action it has already done, see quex-act)
    const r = await fetch(`${URL_}/functions/v1/quex-act`, {
      method: 'POST',
      headers: { apikey: KEY!, Authorization: `Bearer ${s.session?.access_token ?? KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    const out = await r.json().catch(() => ({}))
    if (!r.ok) throw new ServerError(r.status, (out as { error?: string }).error ?? `Server error ${r.status}`)
    return out as T
  }

  /** Ask the server to do something. Anything that can't be sent now waits in the outbox. */
  async send(ev: GameEvent): Promise<Sent> {
    const drop = () => this.setOutbox(this.outbox().filter((x) => x.id !== ev.id))
    const wait = (): Sent => {
      const q = this.outbox()
      if (!q.some((x) => x.id === ev.id)) { q.push(ev); this.setOutbox(q) }
      this.setOffline(true)
      return { status: 'queued' }
    }
    // keep the order: nothing jumps ahead of actions still waiting to be sent
    const q = this.outbox(), at = q.findIndex((x) => x.id === ev.id)
    if (!navigator.onLine || (at < 0 ? q.length > 0 : at > 0)) return wait()
    try {
      const r = await this.call<{ n: number; event: GameEvent }>({ op: 'act', world: this.world, event: ev })
      drop()
      this.setOffline(false)
      return { status: 'ok', n: r.n, event: r.event }
    } catch (e) {
      // refused by the rules, or not allowed: it won't go through later either
      if (e instanceof ServerError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 408 && e.status !== 429) {
        drop()
        return { status: 'refused', error: e.message }
      }
      return wait()
    }
  }

  /** Private task names, last 30 days: the person's own (one list for all their worlds, in task_names), given to each
   *  of `own` (their villages here), and those of the children they look after (by village, in task_labels). */
  async loadLabels(playerIds: string[], own: string[] = []) {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
    const wards = playerIds.filter((id) => !own.includes(id))
    const out: { player_id: string; date: string; slot: number; text: string }[] = []
    if (own.length) {
      const { data, error } = await this.sb.from('task_names').select('date, slot, text').gte('date', since)
      if (error) console.warn('task_names', error.message)
      for (const r of (data ?? []) as { date: string; slot: number; text: string }[]) for (const id of own) out.push({ player_id: id, ...r })
    }
    if (wards.length) {
      const { data, error } = await this.sb.from('task_labels').select('player_id, date, slot, text').in('player_id', wards).gte('date', since)
      if (error) console.warn('task_labels', error.message)
      out.push(...((data ?? []) as typeof out))
    }
    return out
  }

  /** Save a task name: the person's own (theirs in every world), or a child's (by village). */
  async saveLabel(playerId: string, date: string, slot: number, text: string, own = false) {
    const { error } = own
      ? await this.sb.from('task_names').upsert({ date, slot, text, updated_at: new Date().toISOString() }, { onConflict: 'user_id,date,slot' })
      : await this.sb.from('task_labels').upsert({ player_id: playerId, date, slot, text }, { onConflict: 'player_id,date,slot' })
    if (error) throw new Error(error.message)
  }

  /** The person's recurring tasks (null: couldn't load). */
  async loadRepeats(): Promise<{ rules: Repeat[]; todos: Todo[] } | null> {
    const { data, error } = await this.sb.from('task_repeats').select('rules, todos').maybeSingle()
    if (error) { console.warn('task_repeats', error.message); return null }
    return { rules: (data?.rules as Repeat[] | undefined) ?? [], todos: (data?.todos as Todo[] | undefined) ?? [] }
  }
  async saveTodos(todos: Todo[]) {
    const { error } = await this.sb.from('task_repeats').upsert({ todos, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) throw new Error(error.message)
  }
  async saveRepeats(rules: Repeat[]) {
    const { error } = await this.sb.from('task_repeats').upsert({ rules, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) throw new Error(error.message)
  }

  /** Player ids in this world owned by the signed-in user (for a new device). */
  /** null = couldn't check (offline): keep what this device already knows. */
  async ownedPlayers(): Promise<string[] | null> {
    const { data: s } = await this.sb.auth.getSession()
    const uid = s.session?.user.id
    if (!uid) return []
    const { data, error } = await this.sb.from('player_owners').select('player_id').eq('world', this.world).eq('user_id', uid)
    if (error) { console.warn('player_owners', error.message); return offlineError(error.message) ? null : [] }
    return data.map((r) => r.player_id as string)
  }

  /** Each action the server saves, as it happens (with its number, to spot a missed one). */
  subscribe(cb: (ev: GameEvent, n?: number) => void) {
    // a topic of its own: supabase-js hands back an existing channel for a
    // repeated topic, and adding callbacks to one already subscribed throws
    const ch = this.sb.channel(`events:${this.world}:${topicId()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events', filter: `world=eq.${this.world}` },
        (msg) => { const row = msg.new as { body: GameEvent; n: number | null }; cb(row.body, row.n ?? undefined) })
      .subscribe()
    return () => { this.sb.removeChannel(ch) }
  }

  // -------------------------------------------------------------- guardians

  /** Who is signed in, who guards which player, and which user plays which player. */
  async access(): Promise<Access> {
    if (this.guest) return { me: null, guardians: [], owners: [], admins: [], public: true, closed: this.closedToMe }
    const key = `quex:access:v1:${this.world}`
    const { data: s } = await this.sb.auth.getSession()
    const [g, o, ad, w] = await Promise.all([
      this.sb.from('player_guardians').select('player_id, guardian_id').eq('world', this.world),
      this.sb.from('player_owners').select('player_id, user_id').eq('world', this.world),
      this.sb.from('world_admins').select('user_id').eq('world', this.world),
      this.sb.from('worlds').select('public, closed').eq('seed', this.world).maybeSingle(),
    ])
    if (g.error || o.error) {
      // offline: who guards whom hasn't changed, use the last known roles
      console.warn('access', g.error?.message ?? o.error?.message)
      const cached = readJSON<Access | null>(key, null)
      if (cached) return cached
    }
    const a: Access = {
      me: s.session?.user.id ?? null,
      guardians: (g.data ?? []).map((r) => ({ player: r.player_id as string, user: r.guardian_id as string })),
      owners: (o.data ?? []).map((r) => ({ player: r.player_id as string, user: r.user_id as string })),
      admins: (ad.data ?? []).map((r) => r.user_id as string),
      public: !!(w.data as { public?: boolean } | null)?.public,
      closed: !!(w.data as { closed?: boolean } | null)?.closed,
    }
    if (!g.error && !o.error) writeJSON(key, a)
    return a
  }

  /** A one-time link a parent opens (signed in to their own account) to become a guardian. */
  async createParentLink(playerId: string): Promise<string> {
    const bytes = crypto.getRandomValues(new Uint8Array(18))
    const token = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => (c === '+' ? '-' : c === '/' ? '_' : ''))
    const { error } = await this.sb.from('guardian_invites').insert({ token, world: this.world, player_id: playerId })
    if (error) throw new Error(error.message)
    const u = new URL(shareBase())
    u.searchParams.set('seed', this.world)
    u.searchParams.set('guardian', token)
    return u.toString()
  }

  async acceptParentLink(token: string): Promise<string> {
    const { data, error } = await this.sb.rpc('accept_guardian', { p_token: token })
    if (error) throw new Error(error.message)
    return (data as { player_id: string }[])[0]?.player_id ?? ''
  }

  async stopGuarding(playerId: string) {
    const { data: u } = await this.sb.auth.getUser()
    const { error } = await this.sb.from('player_guardians').delete()
      .eq('world', this.world).eq('player_id', playerId).eq('guardian_id', u.user?.id ?? '')
    if (error) throw new Error(error.message)
  }

  // -------------------------------------------------------------- reports

  /** Report another player in this world to its admins (a name, or how they play). */
  async report(playerId: string, name: string, reason: string) {
    const { error } = await this.sb.rpc('report_player', { p_world: this.world, p_player: playerId, p_name: name, p_reason: reason })
    if (error) throw new Error(error.message)
  }

  /** Admins: reports not yet handled, oldest first (empty for everyone else: only admins can read them). */
  async openReports(): Promise<PlayerReport[]> {
    const { data, error } = await this.sb.from('player_reports').select('id, player_id, player_name, reporter, reason, created_at')
      .eq('world', this.world).is('resolved_at', null).order('created_at')
    if (error) { console.warn('player_reports', error.message); return [] }
    return data as PlayerReport[]
  }

  async resolveReport(id: number) {
    const { error } = await this.sb.rpc('resolve_report', { p_id: id })
    if (error) throw new Error(error.message)
  }

  /** Admins: a new report, as it's made. */
  watchReports(cb: () => void) {
    const ch = this.sb.channel(`reports:${this.world}:${topicId()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'player_reports', filter: `world=eq.${this.world}` }, () => cb())
      .subscribe()
    return () => { this.sb.removeChannel(ch) }
  }

  /** Live task-name edits (from a parent or child) and guardian changes. */
  watch(onLabel: (r: { player_id: string; date: string; slot: number; text: string }) => void, onAccess: () => void, onRepeats?: () => void) {
    const ch = this.sb.channel(`private:${this.world}:${topicId()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_labels' },
        (msg) => { if (msg.new && 'player_id' in msg.new) onLabel(msg.new as { player_id: string; date: string; slot: number; text: string }) })
      // the person's own names (from another device, or another world): player_id '' means theirs
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_names' },
        (msg) => { if (msg.new && 'date' in msg.new) onLabel({ ...(msg.new as { date: string; slot: number; text: string }), player_id: '' }) })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'player_guardians', filter: `world=eq.${this.world}` }, () => onAccess())
      // the person's recurring tasks changed on another device
      .on('postgres_changes', { event: '*', schema: 'public', table: 'task_repeats' }, () => onRepeats?.())
      .subscribe()
    return () => { this.sb.removeChannel(ch) }
  }
}

// ------------------------------------------------------------------ account

/** Online roles in a world (see Game.access). */
export interface Access {
  me: string | null
  guardians: { player: string; user: string }[]
  owners: { player: string; user: string }[]
  /** users who administer this world */
  admins: string[]
  /** can people without an account look at it? */
  public: boolean
  /** only existing players can join */
  closed: boolean
}

/** The game server said no (status 4xx) or failed (5xx). */
export class ServerError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/** A guest tried to look at a world that isn't public. */
export class PrivateWorldError extends Error {
  constructor() { super('This world is private') }
}

/** A player reported to a world's admins. */
export interface PlayerReport { id: number; player_id: string; player_name: string; reporter: string | null; reason: string; created_at: string }

export interface AssistantLink { id: string; label: string; created_at: string; last_used_at: string | null }

export interface AccountInfo { email: string | null; guest: boolean }

/** Where a sign-in email's link comes back to (in the app, the live site: the app also takes the emailed code). */
const here = () => (isNativeApp() ? shareBase() : location.origin + location.pathname + location.search)

/** Sign-in: emailed code/link, password, or Google (when enabled in Supabase
 *  and VITE_AUTH_GOOGLE=1). Emails carry a link and an 8-digit {{ .Token }}. */
const GUEST_KEY = 'quex:guest'

/** What the world switcher shows (see account.myWorlds). */
export interface MyWorlds {
  mine: { world: string; village: string; whole: number; half: number }[]
  worlds: { seed: string; public: boolean; closed: boolean; member: boolean }[]
}

export const account = {
  enabled: supabaseEnabled,

  /** Looking around a public world without an account (this tab only). */
  isGuest(): boolean { try { return sessionStorage.getItem(GUEST_KEY) === '1' } catch { return false } },
  enterGuest() { try { sessionStorage.setItem(GUEST_KEY, '1') } catch { /* ignore */ } location.reload() },
  leaveGuest(reload = true) { try { sessionStorage.removeItem(GUEST_KEY) } catch { /* ignore */ } if (reload) location.reload() },
  google: import.meta.env.VITE_AUTH_GOOGLE === '1',

  async info(): Promise<AccountInfo | null> {
    if (!supabaseEnabled) return null
    const sb = await getClient()
    const { data } = await sb.auth.getUser()
    if (!data.user) return null
    const email = data.user.email || null
    return { email, guest: !!data.user.is_anonymous || !email }
  },

  /** Email a sign-in link + 8-digit code (creates the account if new). */
  async sendCode(email: string): Promise<'email'> {
    const sb = await getClient()
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: here(), shouldCreateUser: true } })
    if (error) throw error
    return 'email'
  },

  async signInPassword(email: string, password: string) {
    const sb = await getClient()
    const { error } = await sb.auth.signInWithPassword({ email, password })
    if (error) throw error
  },

  /** New account with a password. 'confirm' = check your email for a code first. */
  async signUpPassword(email: string, password: string): Promise<'signedIn' | 'confirm'> {
    const sb = await getClient()
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: here() } })
    if (error) throw error
    // an existing address comes back with no identities (Supabase hides whether it exists)
    if (data.user && data.user.identities?.length === 0) throw new Error('That email already has an account: sign in, or use an email code.')
    return data.session ? 'signedIn' : 'confirm'
  },

  /** Set or change the password on the signed-in account. */
  async setPassword(password: string) {
    const sb = await getClient()
    const { error } = await sb.auth.updateUser({ password })
    if (error) throw error
  },

  /** Redirects to Google and back to this page, signed in. */
  async signInGoogle() {
    const sb = await getClient()
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here() } })
    if (error) throw error
  },

  async verify(email: string, code: string, type: 'email' | 'signup' = 'email') {
    const sb = await getClient()
    const { error } = await sb.auth.verifyOtp({ email, token: code.trim(), type })
    if (error) throw error
  },

  /** The world switcher's list: this account's villages and unspent actions in each world, and the worlds it can
   *  see (public ones, and those it's a member of). */
  async myWorlds(): Promise<MyWorlds> {
    const sb = await getClient()
    const { data: s } = await sb.auth.getSession()
    if (!s.session) return { mine: [], worlds: [] }
    const r = await fetch(`${URL_}/functions/v1/quex-act`, {
      method: 'POST',
      headers: { apikey: KEY!, Authorization: `Bearer ${s.session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'mine' }),
    })
    const out = await r.json().catch(() => ({})) as MyWorlds & { error?: string }
    if (!r.ok) throw new Error(out.error ?? `Server error ${r.status}`)
    return { mine: out.mine ?? [], worlds: out.worlds ?? [] }
  },

  /** Delete the signed-in account for good: the game server abandons its villages (forgetting its names) and
   *  deletes the account; then nothing of it is kept on this device either. */
  async deleteAccount() {
    const sb = await getClient()
    const { data: s } = await sb.auth.getSession()
    if (!s.session) throw new Error('Sign in first')
    const r = await fetch(`${URL_}/functions/v1/quex-act`, {
      method: 'POST',
      headers: { apikey: KEY!, Authorization: `Bearer ${s.session.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ op: 'deleteAccount' }),
    })
    const out = await r.json().catch(() => ({})) as { error?: string }
    if (!r.ok) throw new Error(out.error ?? `Server error ${r.status}`)
    if (s.session.user.email) forgetAccount(s.session.user.email)
    setAway(null)
    // its session, and the game's copies on this device (task names, saved worlds); other accounts kept here stay
    try {
      for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token$/.test(k) || /^quex:(meta|state|outbox|access|events|signin-as)\b/.test(k)) localStorage.removeItem(k)
    } catch { /* ignore */ }
  },

  /** Links that let an AI assistant (Claude, ChatGPT…) read and plan tasks through the quex-mcp function. */
  async assistantLinks(): Promise<AssistantLink[]> {
    const sb = await getClient()
    const { data, error } = await sb.from('assistant_links').select('id, label, created_at, last_used_at')
      .is('revoked_at', null).order('created_at')
    if (error) throw new Error(error.message)
    return data as AssistantLink[]
  },
  /** Makes a link; the full address is only ever shown this once. */
  async createAssistantLink(label: string): Promise<string> {
    const sb = await getClient()
    const { data, error } = await sb.rpc('create_assistant_link', { p_label: label })
    if (error) throw new Error(error.message)
    return `${URL_}/functions/v1/quex-mcp/${data as string}`
  },
  async revokeAssistantLink(id: string) {
    const sb = await getClient()
    const { error } = await sb.rpc('revoke_assistant_link', { p_id: id })
    if (error) throw new Error(error.message)
  },

  /** Where a signed-in person plays when this device has no world of its own yet: the world they last played (see
   *  rememberWorld) if they still have a village there or look after one there; else the family world if they have
   *  a village there or look after a child there; else any world they have a village in; else the sandbox. */
  async homeWorld(): Promise<string> {
    if (!supabaseEnabled) return SANDBOX_WORLD
    const sb = await getClient()
    const { data: s } = await sb.auth.getSession()
    const uid = s.session?.user.id
    if (!uid) return SANDBOX_WORLD
    const [last, o, g] = await Promise.all([
      sb.from('last_worlds').select('world').eq('user_id', uid).maybeSingle(),
      sb.from('player_owners').select('world').eq('user_id', uid),
      sb.from('player_guardians').select('world').eq('guardian_id', uid),
    ])
    if (o.error && g.error) return offlineError(o.error.message) ? FAMILY_WORLD : SANDBOX_WORLD
    const owned = new Set((o.data ?? []).map((r) => r.world as string))
    const played = new Set([...owned, ...(g.data ?? []).map((r) => r.world as string)])
    const lastWorld = last.data?.world as string | undefined
    if (lastWorld && played.has(lastWorld)) return lastWorld
    if (played.has(FAMILY_WORLD)) return FAMILY_WORLD
    return [...owned][0] ?? SANDBOX_WORLD
  },

  /** This is the world the person is playing now: the one to open next time on a device that has none yet. */
  async rememberWorld(world: string) {
    if (!supabaseEnabled) return
    const sb = await getClient()
    const { data: s } = await sb.auth.getSession()
    if (!s.session) return
    const { error } = await sb.from('last_worlds').upsert({ user_id: s.session.user.id, world, updated_at: new Date().toISOString() })
    if (error) console.warn('last_worlds', error.message)
  },

  /** Sign out for good: this account's session ends everywhere it was kept on this device. */
  async signOut() {
    const sb = await getClient()
    const { data: s } = await sb.auth.getSession()
    if (s.session?.user.email) saveSession(s.session.user.email, null)
    await sb.auth.signOut({ scope: 'local' })
  },

  /** Step away from this account but keep its session, so it's one tap to come back.
   *  (Any signOut, even scope 'local', revokes the session on the server, so
   *  instead this only drops it from this device's current slot.) */
  async stepAway() {
    const sb = await getClient()
    const { data: s } = await sb.auth.getSession()
    const email = s.session?.user.email
    if (s.session && email) { saveSession(email, s.session); setAway(email) }
    try {
      for (const k of Object.keys(localStorage)) if (/^sb-.*-auth-token$/.test(k)) localStorage.removeItem(k)
    } catch { /* ignore */ }
  },

  /** Is there a kept session for this account? */
  hasSession(email: string): boolean { return !!savedSession(email) },

  /** Switch to another account kept on this device. Throws if its session has
   *  run out (then it needs signing in again). */
  async switchTo(email: string) {
    const sb = await getClient()
    const saved = savedSession(email)
    if (!saved) throw new Error('Sign in to that account again.')
    // keep the current account's newest tokens, then take the other's place (no sign-out, which would revoke it)
    const { data: cur } = await sb.auth.getSession()
    if (cur.session?.user.email) saveSession(cur.session.user.email, cur.session)
    const { data, error } = await sb.auth.setSession(saved)
    if (error || data.session?.user.email !== email) {
      saveSession(email, null)
      // stay who you were
      if (cur.session) await sb.auth.setSession({ access_token: cur.session.access_token, refresh_token: cur.session.refresh_token })
      throw new Error(`The saved sign-in for ${email} has run out: sign in to it again.`)
    }
    setAway(null)
  },
}
