import { useEffect, useState } from 'react'
import { eventId, type Game } from '../app/store'
import { SupabaseStore, type PlayerReport } from '../app/supabase'
import { validate } from '../game/reducer'

const remoteOf = (game: Game) => (game.store instanceof SupabaseStore && !game.guest ? game.store : null)

/** On another player's village: report them to the world's admins (an unkind name, say). */
export function ReportPlayer({ game, playerId, notify }: { game: Game; playerId: string; notify: (s: string) => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const remote = remoteOf(game)
  const who = game.state.players[playerId]
  if (!remote || !who) return null
  if (!open) return <button className="linkbtn" onClick={() => setOpen(true)} title="Tell this world's admins about a problem with this player">⚑ Report {who.name}</button>
  const send = async () => {
    setBusy(true)
    try {
      await remote.report(playerId, who.name, reason)
      notify(`Thanks: the world's admins have been told about ${who.name}.`)
      setOpen(false); setReason('')
    } catch (e) { notify(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  return (
    <form className="report" onSubmit={(e) => { e.preventDefault(); if (reason.trim()) void send() }} style={{ margin: '6px 0' }}>
      <label style={{ margin: '0 0 4px' }}>Report {who.name} to this world's admins</label>
      <textarea value={reason} maxLength={500} rows={3} placeholder="What's wrong? (an unkind or rude name, say)" onChange={(e) => setReason(e.target.value)} style={{ width: '100%' }} />
      <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
        <button type="submit" className="btn primary" disabled={busy || !reason.trim()}>Send report</button>
      </div>
    </form>
  )
}

/** Admins: the world's open reports, kept up to date as new ones come in. */
export function useReports(game: Game): { reports: PlayerReport[]; reload: () => void } {
  const [reports, setReports] = useState<PlayerReport[]>([])
  const remote = remoteOf(game)
  const admin = game.isAdmin()
  const [k, setK] = useState(0)
  useEffect(() => {
    if (!remote || !admin) { setReports([]); return }
    let live = true
    const load = () => void remote.openReports().then((r) => { if (live) setReports(r) })
    load()
    const off = remote.watchReports(load)
    return () => { live = false; off() }
  }, [remote, admin, k])
  return { reports, reload: () => setK((x) => x + 1) }
}

/** Admins, in Account: each open report, with a rename and a "handled" button. */
export function AdminReports({ game, notify }: { game: Game; notify: (s: string) => void }) {
  const { reports, reload } = useReports(game)
  const remote = remoteOf(game)
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!remote || !reports.length) return null
  const run = async (f: () => Promise<void>, ok: string) => {
    setBusy(true)
    try { await f(); notify(ok); reload() } catch (e) { notify(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  const rename = (r: PlayerReport, name: string) => run(async () => {
    const ev = { t: 'rename' as const, id: eventId(), at: game.now().toISOString(), playerId: r.player_id, name: name.trim() }
    const err = validate(game.state, game.world, ev)
    if (err) throw new Error(err)
    await game.dispatch(ev)
    await remote.resolveReport(r.id)
    setRenaming(null)
  }, `Renamed to ${name.trim()}, and the report is marked handled.`)
  const day = (s: string) => new Date(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return (
    <>
      <label>⚑ Reports to look at ({reports.length})</label>
      <ul className="info-list">
        {reports.map((r) => {
          const now = game.state.players[r.player_id]
          return (
            <li key={r.id}>
              <b>{now?.name ?? r.player_name}</b>{now && now.name !== r.player_name ? ` (was ${r.player_name})` : ''}{!now && ' (left the world)'}
              <span className="muted"> · {day(r.created_at)}{r.reporter ? ` · from ${game.userName(r.reporter)}` : ''}</span><br />
              “{r.reason}”
              {renaming?.id === r.id ? (
                <form className="row" style={{ gap: 6, marginTop: 4 }} onSubmit={(e) => { e.preventDefault(); if (renaming.name.trim()) void rename(r, renaming.name) }}>
                  <input type="text" value={renaming.name} maxLength={20} onChange={(e) => setRenaming({ id: r.id, name: e.target.value })} style={{ flex: 1 }} />
                  <button type="submit" className="btn" disabled={busy || !renaming.name.trim()}>Rename</button>
                  <button type="button" className="btn" onClick={() => setRenaming(null)}>Cancel</button>
                </form>
              ) : (
                <div className="row" style={{ gap: 6, marginTop: 4 }}>
                  {now && <button className="btn" disabled={busy} onClick={() => setRenaming({ id: r.id, name: '' })}>Rename them…</button>}
                  <button className="btn" disabled={busy} onClick={() => void run(() => remote.resolveReport(r.id), 'Marked handled.')}>Handled</button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}
