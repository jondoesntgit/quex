/** A nomad camp's stores, full screen: where each good goes tonight (the barn, the chests, under canvas, the open
 *  carts, the ground), and the player's filters, like a stockpile's: each place takes every good it can unless it's
 *  switched off there, and what a place won't take goes on to the next (the ground takes anything). See cover.ts, stow.
 *  Nothing is sent until Save; it takes no action. */
import { useMemo, useState } from 'react'
import type { Game } from '../app/store'
import { eventId } from '../app/store'
import { FOOD, GOOD_LABEL, type Good, type Goods } from '../game/data'
import { WEIGHT } from '../game/market'
import { reaches } from '../game/nomad'
import { FILTERED, GOBLIN_REACH, GOBLIN_TAKE, HAY_ROT, RAIN_ROT, RAIN_SPOILS, STOW_PLACES, barnRoom, goblinsNear, holds, isFinished, stow, stowsIn, takes, type Filtered, type StowPlace, type StowPlan } from '../game/cover'
import { fmtAmount, fmtLb } from '../game/units'
import { distance } from '../world/hex'
import type { Player } from '../game/types'
import { Icon } from './Icon'
import { useBack } from './back'

const NAMES: Record<StowPlace, { name: string; short: string; icon: string; blurb: string }> = {
  barn: { name: 'Barn', short: 'Barn', icon: '🛖', blurb: 'Dry, by the camp: it stays here when the train moves on.' },
  chest: { name: 'Chests', short: 'Chests', icon: '🧰', blurb: 'Finished goods only: tools, kit, clothes and shoes, fittings, tents. Safe and dry.' },
  covered: { name: 'Under canvas', short: 'Canvas', icon: '⛺', blurb: 'The hearth wagon and the store wagons: dry, and out of reach of goblins.' },
  open: { name: 'Open carts and wagon beds', short: 'Carts', icon: '🛒', blurb: 'Out in the weather: rain spoils grain, flour, bread, hay, wool and cloth.' },
  ground: { name: 'On the ground', short: 'Ground', icon: '🟫', blurb: 'Takes whatever the other places won\'t. In the rain, and where goblins come to pick things over.' },
}

/** The filter table's groups, like a stockpile's categories. */
const GROUPS: { name: string; has: (g: Good) => boolean }[] = [
  { name: 'Food', has: (g) => !!FOOD[g] },
  { name: 'Hay, wool and cloth', has: (g) => !FOOD[g] && RAIN_SPOILS.includes(g) },
  { name: 'Finished goods', has: (g) => isFinished(g) },
  { name: 'Everything else', has: (g) => !FOOD[g] && !RAIN_SPOILS.includes(g) && !isFinished(g) },
]

const lbOf = (g: Goods) => Object.entries(g).reduce((a, [x, n]) => a + (n ?? 0) * WEIGHT[x as Good], 0)

/** The filters with these goods switched on (`on`) or off in a place. */
function switched(plan: StowPlan, at: Filtered, goods: Good[], on: boolean): StowPlan {
  const out: StowPlan = { ...plan }
  const list = (plan[at] ?? []).filter((g) => !goods.includes(g))
  if (!on) list.push(...goods.filter((g) => stowsIn(g, at)))
  if (list.length) out[at] = list
  else delete out[at]
  return out
}

const same = (a: StowPlan, b: StowPlan) => FILTERED.every((at) => [...(a[at] ?? [])].sort().join() === [...(b[at] ?? [])].sort().join())

export function StoresScreen({ game, p, onClose }: { game: Game; p: Player; onClose: () => void }) {
  useBack(true, onClose)
  const v = game.state.villages[p.villageId]
  const saved = v?.stowing ?? {}
  const [plan, setPlan] = useState<StowPlan>(saved)
  const [picked, setPicked] = useState<Good | null>(null)
  const [view, setView] = useState<'where' | 'filters'>('where')
  const now = game.now().toISOString()
  const near = useMemo(() => (b: Parameters<typeof reaches>[1]) => v ? reaches(v, b) : false, [v])
  const st = useMemo(() => v ? stow({ ...v, stowing: plan }, near, now) : null, [v, plan, near, now])
  if (!v || !st) return null
  const room = holds(v, now)
  const barn = barnRoom(v, near)
  const gob = goblinsNear(game.state, v)
  const places = STOW_PLACES.filter((at) => at !== 'barn' || barn > 0)
  const filtered = FILTERED.filter((at) => at !== 'barn' || barn > 0 || plan.barn?.length)
  // the table's columns: the chests only when there are finished goods to keep out of them
  const cap: Record<StowPlace, number | null> = { barn, chest: room.chest, covered: room.covered, open: room.open, ground: null }
  const dirty = !same(plan, saved)
  // the goods to set filters for: what the camp has to stow, and anything already switched off somewhere
  const goods = [...new Set([
    ...STOW_PLACES.flatMap((at) => Object.keys(st[at]) as Good[]),
    ...FILTERED.flatMap((at) => plan[at] ?? []),
  ])].sort((a, b) => GOOD_LABEL[a].localeCompare(GOOD_LABEL[b]))

  const columns = filtered.filter((at) => at !== 'chest' || goods.some(isFinished))
  const flip = (gs: Good[], at: Filtered, on: boolean) => setPlan((x) => switched(x, at, gs, on))
  const save = () => { void game.dispatch({ t: 'stowing', id: eventId(), at: game.now().toISOString(), playerId: p.id, plan }); onClose() }
  const offCount = FILTERED.reduce((a, at) => a + (plan[at]?.length ?? 0), 0)

  const risk = (at: StowPlace) => {
    const here = st[at]
    const out: string[] = []
    if (at === 'open' || at === 'ground') {
      const wet = (Object.keys(here) as Good[]).filter((g) => RAIN_SPOILS.includes(g))
      if (wet.length) out.push(`Tonight's rain spoils ${wet.map((g) => `${GOOD_LABEL[g].toLowerCase()} (${g === 'hay' ? HAY_ROT * 100 : RAIN_ROT * 100}%)`).join(', ')}.`)
    }
    if (at === 'ground' && Object.keys(here).length) out.push(gob ? `Goblins camp ${distance(gob, v)} hexes away: they take a tenth (${GOBLIN_TAKE * 100}%) of what's here each night.` : `No goblins within ${GOBLIN_REACH} hexes: what's here is safe from thieves for now.`)
    return out
  }

  return (
    <div className="modal fixed stores-screen">
      <div className="card stores-card" role="dialog" aria-modal="true" aria-label="Stores">
        <div className="row stores-head">
          <h2 style={{ margin: 0 }}>📦 The stores</h2>
          <button className="btn ghost" onClick={onClose} aria-label="close">✕</button>
        </div>
        <p className="muted stores-intro">Each place takes every good it can, unless you switch a good off there. What a place won't take, or has no room for, goes on to the next, and the ground takes the rest. Food goes under canvas first, then wool and cloth, then hay. Takes no action.</p>
        <div className="row stores-tabs" role="tablist">
          <button role="tab" aria-selected={view === 'where'} className={`btn small ${view === 'where' ? '' : 'ghost'}`} onClick={() => setView('where')}>Where it goes tonight</button>
          <button role="tab" aria-selected={view === 'filters'} className={`btn small ${view === 'filters' ? '' : 'ghost'}`} onClick={() => setView('filters')}>What each place takes{offCount ? ` (${offCount} off)` : ''}</button>
        </div>

        {view === 'where' && (
          <div className="stores-grid">
            {places.map((at) => {
              const here = st[at]
              const list = (Object.keys(here) as Good[]).sort((a, b) => (here[b] ?? 0) * WEIGHT[b] - (here[a] ?? 0) * WEIGHT[a])
              const used = lbOf(here)
              const c = cap[at]
              const off = at !== 'ground' ? plan[at]?.length ?? 0 : 0
              return (
                <section key={at} className="stores-zone">
                  <header>
                    <b>{NAMES[at].icon} {NAMES[at].name}</b>
                    <small className="muted">{c != null ? `${fmtLb(Math.round(used))} of ${fmtLb(c)}` : used ? fmtLb(Math.round(used)) : ''}</small>
                  </header>
                  {c != null && <div className="bar"><i style={{ width: `${Math.min(100, (used / Math.max(1, c)) * 100)}%` }} /></div>}
                  <small className="muted">{NAMES[at].blurb}{off ? ` Keeps out ${off} good${off === 1 ? '' : 's'}.` : ''}</small>
                  <div className="stores-chips">
                    {list.map((g) => (
                      <button key={g} type="button" className={`stores-chip ${picked === g ? 'picked' : ''}`} onClick={() => setPicked((x) => x === g ? null : g)}
                        aria-label={`${GOOD_LABEL[g]}: ${fmtAmount(g, here[g] ?? 0)}. Choose where it may go`}>
                        <Icon name={g} title={GOOD_LABEL[g]} />
                        <span>{GOOD_LABEL[g]}<br /><small>{fmtAmount(g, here[g] ?? 0)}</small></span>
                      </button>
                    ))}
                    {!list.length && <small className="muted stores-empty">Nothing here.</small>}
                  </div>
                  {risk(at).map((t) => <p key={t} className="deal-no" style={{ margin: '4px 0 0', fontSize: '0.9em' }}>{t}</p>)}
                </section>
              )
            })}
          </div>
        )}

        {view === 'filters' && (
          <div className="stores-grid stores-table-wrap">
            <table className="stores-table">
              <thead>
                <tr><th />{columns.map((at) => <th key={at} title={NAMES[at].name}>{NAMES[at].icon}<br /><small>{NAMES[at].short}</small></th>)}</tr>
              </thead>
              {GROUPS.map((grp) => {
                const rows = goods.filter(grp.has)
                if (!rows.length) return null
                return (
                  <tbody key={grp.name}>
                    <tr className="stores-group">
                      <th>{grp.name}</th>
                      {columns.map((at) => {
                        const can = rows.filter((g) => stowsIn(g, at))
                        if (!can.length) return <td key={at} />
                        const allOn = can.every((g) => takes(plan, g, at))
                        return <td key={at}><button type="button" className="btn small ghost" onClick={() => flip(can, at, !allOn)} title={`${allOn ? 'Keep all of these out of' : 'Let all of these into'} ${NAMES[at].name.toLowerCase()}`}>{allOn ? 'none' : 'all'}</button></td>
                      })}
                    </tr>
                    {rows.map((g) => (
                      <tr key={g}>
                        <th><Icon name={g} size={16} title={GOOD_LABEL[g]} /> {GOOD_LABEL[g]}</th>
                        {columns.map((at) => stowsIn(g, at)
                          ? <td key={at}><input type="checkbox" checked={takes(plan, g, at)} onChange={(e) => flip([g], at, e.target.checked)} aria-label={`${GOOD_LABEL[g]} in ${NAMES[at].name.toLowerCase()}`} /></td>
                          : <td key={at} className="muted">·</td>)}
                      </tr>
                    ))}
                  </tbody>
                )
              })}
            </table>
            <p className="muted" style={{ fontSize: '0.9em' }}>The ground takes anything. A good new to the camp goes everywhere it can until you switch it off.</p>
          </div>
        )}

        {picked && view === 'where' && (
          <div className="stores-pick">
            <span><Icon name={picked} /> <b>{GOOD_LABEL[picked]}</b> may go in:</span>
            <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
              {filtered.filter((at) => stowsIn(picked, at)).map((at) => {
                const on = takes(plan, picked, at)
                return <button key={at} type="button" aria-pressed={on} className={`btn small ${on ? '' : 'ghost'}`} onClick={() => flip([picked], at, !on)}>{on ? '✓' : '✗'} {NAMES[at].icon} {NAMES[at].name}</button>
              })}
              <span className="muted" style={{ alignSelf: 'center' }}>and the ground</span>
            </div>
          </div>
        )}
        <div className="row stores-foot">
          <button className="btn ghost small" disabled={!offCount} onClick={() => setPlan({})}>All back on</button>
          <span style={{ flex: 1 }} />
          <button className="btn ghost" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={!dirty} onClick={save}>Save</button>
        </div>
      </div>
    </div>
  )
}
