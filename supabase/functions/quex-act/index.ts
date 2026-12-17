// Quex game server: the only writer of a world's state.
//
// POST /functions/v1/quex-act, JSON:
//   { op: 'act', world, event }  a player's action (Authorization: the player's session)
//   { op: 'state', world }       the world's state, making its first snapshot if needed
//   { op: 'tick' }               the nightly work for every world (from the schedule,
//                                with the x-quex-cron secret; see the server_state migration)
//   { op: 'deleteAccount' }      the signed-in user's account, for good: each of their villages
//                                is abandoned and their names forgotten, then the account is
//                                deleted (and with it, by cascade, their events, task names,
//                                memberships and links)
//
// The game rules come from src/server/act.ts, bundled to ./game.js by
// `npm run build:functions` (CI does this before deploying). Every write goes
// through the commit_event SQL function, which checks who may act and saves the
// event with the new state in one transaction.
import { RULES, act, changesLedger, dueTicks, joinProblem, ledgerEvent, ledgerOf, merge, onLedger, sameLedger, seed, standing, withoutHalves, worldFor } from './game.js'

const URL_ = Deno.env.get('SUPABASE_URL')!
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

type Json = Record<string, unknown>
// deno-lint-ignore no-explicit-any
type Any = any

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const admin = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }

async function rpc(fn: string, args: Json): Promise<Any> {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: admin, body: JSON.stringify(args) })
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${await r.text()}`)
  return r.json()
}
async function select(path: string): Promise<Any[]> {
  const r = await fetch(`${URL_}/rest/v1/${path}`, { headers: admin })
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
  return r.json()
}

/** The signed-in user behind a request, or null. */
async function userOf(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization')
  if (!auth?.startsWith('Bearer ')) return null
  const r = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: ANON, Authorization: auth } })
  if (!r.ok) return null
  const u = await r.json()
  return u?.id && !u.is_anonymous ? u.id : null
}

/** The world's current state, making the first snapshot from its history if there isn't one yet. */
async function load(world: string): Promise<{ state: Any; n: number } | null> {
  for (let tries = 0; tries < 3; tries++) {
    const [row] = await select(`world_state?world=eq.${encodeURIComponent(world)}&select=state,n`)
    if (row) return { state: row.state, n: Number(row.n) }
    const [w] = await select(`worlds?seed=eq.${encodeURIComponent(world)}&select=season_start`)
    if (!w) return null
    const events: Any[] = []
    for (let from = 0; ; from += 1000) {
      const page = await select(`events?world=eq.${encodeURIComponent(world)}&select=body&order=at.asc,seq.asc&offset=${from}&limit=1000`)
      events.push(...page.map((r) => r.body))
      if (page.length < 1000) break
    }
    const state = seed(worldFor(world), w.season_start, events)
    await rpc('seed_world_state', { p_world: world, p_state: state, p_count: events.length })
  }
  throw new Error('The world kept changing while its snapshot was being made')
}

async function upsert(table: string, rows: Json[]) {
  const r = await fetch(`${URL_}/rest/v1/${table}`, { method: 'POST', headers: { ...admin, Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(rows) })
  if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`)
}

/** Check and save one action, retrying if another action got in first. `cross`: also keep the person's task list,
 *  one for all their worlds, in step (see src/server/ledger.ts). */
async function commit(world: string, user: string | null, proposed: Any, cross = true) {
  // sent again after a dropped connection: it's already done
  const [prior] = await select(`events?world=eq.${encodeURIComponent(world)}&id=eq.${encodeURIComponent(proposed.id)}&select=n,body`)
  if (prior) return { status: 200, body: { n: prior.n, event: prior.body, duplicate: true } }
  // a person with villages in several worlds: their list, made the first time if need be (merging their villages');
  // the village's owner's, also when a parent or world admin acts for them
  const owner = cross && user && (proposed.t === 'join' || changesLedger(proposed)) ? await ownerOf(world, user, proposed) : null
  const crossing = owner ? await personOf(world, owner, proposed).catch((e) => { console.error('task list:', e); return null }) : null
  if (crossing?.problem) return { status: 422, body: { error: crossing.problem } }
  for (let tries = 0; tries < 5; tries++) {
    const cur = await load(world)
    if (!cur) return { status: 404, body: { error: 'No such world' } }
    // an action already spent in another world (its task gone from the person's list) can't be spent here
    if (crossing?.ledger && (proposed.t === 'act' || proposed.t === 'split') && (!onLedger(crossing.ledger, cur.state, proposed.playerId, proposed.tokenId) || (proposed.tokenId2 && !onLedger(crossing.ledger, cur.state, proposed.playerId, proposed.tokenId2))))
      return { status: 422, body: { error: 'That action was spent in another of your worlds' } }
    const out = act(cur.state, worldFor(world), proposed, new Date())
    if (!out.ok) return { status: 422, body: { error: out.error } }
    const r = await rpc('commit_event', { p_world: world, p_user: user, p_n: cur.n, p_event: out.event, p_state: out.state })
    if (r.conflict) continue
    if (r.error) return { status: 403, body: { error: r.error } }
    if (crossing && !r.duplicate) await afterwards(world, owner!, crossing, out.event, out.state).catch((e) => console.error('task list:', e))
    return { status: 200, body: { n: r.n, event: out.event, duplicate: !!r.duplicate } }
  }
  return { status: 503, body: { error: 'The world is busy: try again' } }
}

/** Whose task list an action changes: the one joining, or the village's owner (a parent ticking a child's tasks, or
 *  a world admin putting a player on vacation, changes the child's or the player's list, not their own). */
async function ownerOf(world: string, user: string, ev: Any): Promise<string | null> {
  if (ev.t === 'join') return user
  const own: { user_id: string }[] = await select(`player_owners?world=eq.${encodeURIComponent(world)}&player_id=eq.${encodeURIComponent(ev.playerId)}&select=user_id`)
  return own.some((o) => o.user_id === user) ? user : own[0]?.user_id ?? null
}

/** Who is putting a player on vacation for them: their parent or a world admin (unset: the player themselves, who
 *  can't date it back). The client's say is not taken. */
async function vacationBy(world: string, user: string, ev: Any) {
  delete ev.by
  const q = `world=eq.${encodeURIComponent(world)}&player_id=eq.${encodeURIComponent(ev.playerId)}`
  if ((await select(`player_owners?${q}&user_id=eq.${user}&select=player_id`)).length) { delete ev.from; return }
  if ((await select(`player_guardians?${q}&guardian_id=eq.${user}&select=player_id`)).length) ev.by = 'parent'
  else if ((await select(`world_admins?world=eq.${encodeURIComponent(world)}&user_id=eq.${user}&select=user_id`)).length) ev.by = 'admin'
}

/** A person's villages in every world, and their task list (null: they play in only one world, whose village's
 *  list is theirs). `problem`: why what they're doing can't go ahead (joining with actions unspent). */
async function personOf(world: string, user: string, ev: Any): Promise<{ villages: { world: string; player_id: string }[]; ledger: Any | null; problem?: string } | null> {
  const villages: { world: string; player_id: string }[] = await select(`player_owners?user_id=eq.${user}&select=world,player_id`)
  const elsewhere = villages.filter((o) => o.world !== world)
  if (!elsewhere.length) return null // one world: its village's list is theirs
  const [row] = await select(`task_ledgers?user_id=eq.${user}&select=ledger`)
  let ledger = row?.ledger ?? null
  if (!ledger) {
    // the first time: one list from all their villages (the one they act in first, then the rest), set everywhere
    const players = []
    for (const o of [...villages.filter((x) => x.world === world), ...elsewhere]) {
      const st = await load(o.world)
      const p = st?.state?.players?.[o.player_id]
      if (p) players.push(p)
    }
    if (!players.length) return null
    ledger = merge(players)
    await upsert('task_ledgers', [{ user_id: user, ledger, updated_at: new Date().toISOString() }])
    await spread(villages, user, ledger, 'counted once across your worlds')
  }
  return { villages, ledger, problem: ev.t === 'join' ? joinProblem(ledger) ?? undefined : undefined }
}

/** Set a person's list on each of their villages whose list differs. */
async function spread(villages: { world: string; player_id: string }[], user: string, ledger: Any, why?: string) {
  for (const o of villages) {
    const st = await load(o.world)
    const p = st?.state?.players?.[o.player_id]
    if (!p || sameLedger(ledgerOf(p), ledger)) continue
    await commit(o.world, user, ledgerEvent(ledger, o.player_id, `ledger-${crypto.randomUUID()}`, why), false)
  }
}

/** After a change to the person's list in one world: it's their list now, set in all their other worlds. Joining
 *  a new world: the new village starts with their list, its half-done actions given up everywhere. */
async function afterwards(world: string, user: string, person: { villages: { world: string; player_id: string }[]; ledger: Any }, ev: Any, state: Any) {
  if (ev.t === 'join') {
    const ledger = withoutHalves(person.ledger)
    await upsert('task_ledgers', [{ user_id: user, ledger, updated_at: new Date().toISOString() }])
    await spread([...person.villages, { world, player_id: ev.playerId }], user, ledger, 'given up to join another world')
    return
  }
  const p = state.players[ev.playerId]
  if (!p) return
  const ledger = ledgerOf(p)
  await upsert('task_ledgers', [{ user_id: user, ledger, updated_at: new Date().toISOString() }])
  await spread(person.villages.filter((o) => o.world !== world), user, ledger, ev.t === 'act' ? `spent in ${worldName(world)}` : undefined)
}

const worldName = (seed: string) =>
  seed === 'quex-season-1' ? 'the family playtest world' : seed === 'quex-sandbox' ? 'the sandbox' : seed === 'quex-nomad-1' ? 'the nomad world' : 'another world'

/** Delete an account: abandon each of its villages (forgetting the names), then the user itself. */
async function deleteAccount(user: string) {
  const owned: { world: string; player_id: string }[] = await select(`player_owners?user_id=eq.${user}&select=world,player_id`)
  for (const { world, player_id } of owned) {
    const cur = await load(world)
    if (!cur?.state?.players?.[player_id]) continue
    const ev = { t: 'abandon', id: `forget-${crypto.randomUUID()}`, at: new Date().toISOString(), playerId: player_id, forget: true }
    const r = await commit(world, user, ev)
    if (r.status !== 200) throw new Error(`abandon ${world}/${player_id}: ${JSON.stringify(r.body)}`)
  }
  const r = await fetch(`${URL_}/auth/v1/admin/users/${user}`, { method: 'DELETE', headers: admin })
  if (!r.ok) throw new Error(`delete user: ${r.status} ${await r.text()}`)
}

/** Work out every finished day, for every player in every world. */
async function tickAll() {
  const rows = await select('world_state?select=world')
  const done: Json = {}
  for (const { world } of rows) {
    const cur = await load(world)
    if (!cur) continue
    // a deploy changes the rules' fingerprint, but a state only carries the one it was last saved under, so every
    // player would see "Reload for the update" until the next action: put the current one on it (no event, same n)
    if (cur.state.rules !== RULES) await rpc('restamp_rules', { p_world: world, p_rules: RULES })
    let k = 0
    for (const ev of dueTicks(cur.state, new Date(), () => `tick-${crypto.randomUUID()}`)) {
      const r = await commit(world, null, ev)
      if (r.status === 200) k++
    }
    done[world] = k
  }
  return done
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405)
  let body: Any
  try { body = await req.json() } catch { return reply({ error: 'Bad JSON' }, 400) }
  try {
    if (body.op === 'tick') {
      const secret = req.headers.get('x-quex-cron') ?? ''
      if (!secret || !(await rpc('cron_secret_ok', { p_secret: secret }))) return reply({ error: 'Not allowed' }, 403)
      return reply({ ticked: await tickAll() })
    }
    if (body.op === 'mine') {
      // the world switcher: the person's villages and unspent actions in each world, and the worlds they can see
      const user = await userOf(req)
      if (!user) return reply({ error: 'Sign in first' }, 401)
      const owned: { world: string; player_id: string }[] = await select(`player_owners?user_id=eq.${user}&select=world,player_id`)
      const mine = []
      for (const o of owned) {
        const cur = await load(o.world)
        const st = cur && standing(cur.state, o.player_id)
        if (st) mine.push({ world: o.world, ...st })
      }
      const members: { world: string }[] = await select(`world_members?user_id=eq.${user}&select=world`)
      const worlds: { seed: string; public: boolean; closed: boolean }[] = await select('worlds?select=seed,public,closed')
      const seen = new Set(members.map((m) => m.world))
      return reply({ mine, worlds: worlds.filter((w) => w.public || seen.has(w.seed)).map((w) => ({ ...w, member: seen.has(w.seed) })) })
    }
    if (body.op === 'deleteAccount') {
      const user = await userOf(req)
      if (!user) return reply({ error: 'Sign in first' }, 401)
      await deleteAccount(user)
      return reply({ deleted: true })
    }
    const world = String(body.world ?? '')
    if (!world) return reply({ error: 'Which world?' }, 400)
    const user = await userOf(req)
    if (body.op === 'state') {
      if (!(await rpc('may_read', { p_world: world, p_user: user }))) return reply({ error: 'This world is private' }, 403)
      const cur = await load(world)
      return cur ? reply(cur) : reply({ error: 'No such world' }, 404)
    }
    if (body.op === 'act') {
      if (!user) return reply({ error: 'Sign in to play' }, 401)
      const ev = body.event
      if (!ev || typeof ev !== 'object' || typeof ev.id !== 'string' || typeof ev.t !== 'string' || typeof ev.playerId !== 'string') {
        return reply({ error: 'Bad action' }, 400)
      }
      // task names never reach the server
      if ('label' in ev || 'labels' in ev) return reply({ error: 'Task names stay on your device' }, 400)
      if (ev.t === 'vacation') await vacationBy(world, user, ev)
      const r = await commit(world, user, ev)
      return reply(r.body, r.status)
    }
    return reply({ error: 'Unknown op' }, 400)
  } catch (e) {
    console.error(e)
    return reply({ error: 'Server error' }, 500)
  }
})
