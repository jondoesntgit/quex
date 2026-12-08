/** The world switcher: a chip in the top bar naming the world you're in. Tap it for your worlds (your village in
 *  each, and the actions waiting there) to flip between, and the other worlds you could join. A task counts in
 *  every world you play, but its action is spent once (see src/server/ledger.ts): to join a new world, every whole
 *  action has to be spent first, and the list says so before you start, not after. */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { account, type MyWorlds } from '../app/supabase'
import { shortName, worldName, worldUrl } from '../app/worlds'

export function WorldSwitch({ seed }: { seed: string }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<MyWorlds | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    let alive = true
    account.myWorlds().then((l) => { if (alive) setList(l) }).catch((e) => { if (alive) setErr(String(e.message ?? e)) })
    return () => { alive = false }
  }, [open])
  if (!account.enabled) return null
  const mine = list?.mine ?? []
  const here = new Set(mine.map((m) => m.world))
  const unspent = mine.reduce((a, m) => a + m.whole, 0)
  const others = (list?.worlds ?? []).filter((w) => !here.has(w.seed))
  const go = (s: string) => { location.href = worldUrl(s) }
  return (
    <>
      <button className="chip" onClick={() => setOpen(true)} title="Your worlds: switch to another, or join a new one">🌍 {shortName(seed)} ▾</button>
      {/* drawn over the whole page, not inside the top bar it's opened from */}
      {open && createPortal(
        <div className="modal fixed account" onClick={() => setOpen(false)}>
          <div className="card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>Worlds</h2>
              <button className="btn ghost" onClick={() => setOpen(false)} aria-label="close">✕</button>
            </div>
            {err && <p className="deal-no">{err}</p>}
            {!list && !err && <p className="muted">Looking up your worlds…</p>}
            {list && (
              <>
                <h3 className="sub">Your worlds</h3>
                {mine.length === 0 && <p className="muted">None yet.</p>}
                {mine.map((m) => (
                  <button key={m.world} className={`btn action ${m.world === seed ? 'primary' : ''}`} style={{ width: '100%', textAlign: 'left', margin: '3px 0' }}
                    disabled={m.world === seed} onClick={() => go(m.world)}>
                    {m.world === seed ? '● ' : '○ '}{worldName(m.world)[0].toUpperCase() + worldName(m.world).slice(1)}{m.world === seed ? ' (you are here)' : ''}
                    <small>{m.village} · {m.whole ? `${m.whole} action${m.whole === 1 ? '' : 's'} to spend` : 'no actions waiting'}{m.half ? `, ${m.half} half-done` : ''}</small>
                  </button>
                ))}
                {others.length > 0 && (
                  <>
                    <h3 className="sub">Join another world</h3>
                    {others.map((w) => {
                      const shut = w.closed && !w.member
                      const why = shut ? 'invite only: ask a player there for a link' : unspent ? `spend your ${unspent} action${unspent === 1 ? '' : 's'} first (half-done ones are given up when you join)` : 'a new village, starting with no actions'
                      return (
                        <button key={w.seed} className="btn action" style={{ width: '100%', textAlign: 'left', margin: '3px 0' }}
                          disabled={!!unspent && !shut} onClick={() => go(w.seed)}>
                          {shut ? 'Look around ' : 'Join '}{worldName(w.seed)}
                          <small>{why}</small>
                        </button>
                      )
                    })}
                  </>
                )}
                <p className="muted" style={{ marginTop: 8 }}>Your tasks count in every world you play; each action is spent once, wherever you spend it.</p>
              </>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
