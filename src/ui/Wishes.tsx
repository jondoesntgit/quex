/** Trade wishes: what a player would like from other villages, and what they have to spare. Each player keeps their
 *  own two lists (Village tab); the Party tab shows everyone's, with the matches picked out: something a neighbour
 *  wants that you can spare, or have plenty of, and something they can spare that you want. */
import { useState } from 'react'
import { GOOD_LABEL, GOODS, type Good } from '../game/data'
import { MAX_WISHES } from '../game/reducer'
import type { Player, Village } from '../game/types'
import { eventId, type Game } from '../app/store'

const label = (g: Good) => GOOD_LABEL[g]
const sorted = [...GOODS].sort((a, b) => label(a).localeCompare(label(b)))

/** Your two lists, to edit: tap a good to take it off, pick one to add. */
export function WishesEditor({ game, p }: { game: Game; p: Player }) {
  const v = game.state.villages[p.villageId]
  if (!v) return null
  const wants = v.wants ?? [], surplus = v.surplus ?? []
  const save = (w: Good[], s: Good[]) => { void game.dispatch({ t: 'wishes', id: eventId(), at: game.now().toISOString(), playerId: p.id, wants: w, surplus: s }) }
  return (
    <div style={{ margin: '8px 0' }}>
      <h3 style={{ marginBottom: 2 }}>Trade wishes</h3>
      <p className="muted" style={{ margin: '0 0 4px' }}>Tell the party what you'd like, and what you can spare. Everyone sees it on the Party tab, with the matches picked out.</p>
      <WishList title="Would like" goods={wants} other={surplus} onChange={(w) => save(w, surplus.filter((g) => !w.includes(g)))} />
      <WishList title="Can spare" goods={surplus} other={wants} onChange={(s) => save(wants.filter((g) => !s.includes(g)), s)} have={v} />
    </div>
  )
}

function WishList({ title, goods, other, onChange, have }: { title: string; goods: Good[]; other: Good[]; onChange: (g: Good[]) => void; have?: Village }) {
  const [adding, setAdding] = useState('')
  const options = (have ? [...sorted].sort((a, b) => Number((have.goods[b] ?? 0) > 0) - Number((have.goods[a] ?? 0) > 0)) : sorted)
    .filter((g) => !goods.includes(g))
  return (
    <div className="row" style={{ gap: 4, flexWrap: 'wrap', alignItems: 'center', margin: '4px 0' }}>
      <b style={{ minWidth: 80 }}>{title}:</b>
      {goods.map((g) => (
        <button key={g} className="btn small" title={`Take ${label(g).toLowerCase()} off`} onClick={() => onChange(goods.filter((x) => x !== g))}>
          {label(g)} ✕
        </button>
      ))}
      {!goods.length && <span className="muted">nothing yet</span>}
      {goods.length < MAX_WISHES && (
        <select value={adding} onChange={(e) => { const g = e.target.value as Good; setAdding(''); if (g) onChange([...goods, g]) }} aria-label={`Add to ${title.toLowerCase()}`}>
          <option value="">+ add…</option>
          {options.map((g) => <option key={g} value={g}>{label(g)}{other.includes(g) ? ' (moves from the other list)' : ''}{have && (have.goods[g] ?? 0) > 0 ? ` · ${Math.floor(have.goods[g]! * 10) / 10} in store` : ''}</option>)}
        </select>
      )}
    </div>
  )
}

/** A village's wishes as a line, with what matches yours marked: ★ you can help them, ✓ they can help you. */
export function WishesLine({ them, you }: { them: Village; you: Village | null }) {
  const wants = them.wants ?? [], surplus = them.surplus ?? []
  if (!wants.length && !surplus.length) return null
  const mine = you && you.id !== them.id
  const canGive = (g: Good) => !!mine && ((you!.surplus ?? []).includes(g) || (you!.goods[g] ?? 0) >= 5)
  const want = (g: Good) => !!mine && (you!.wants ?? []).includes(g)
  return (
    <div style={{ margin: '2px 0', fontSize: '0.92em' }}>
      {wants.length > 0 && <div><span className="muted">Would like:</span> {wants.map((g, k) => <span key={g}>{k ? ', ' : ''}<span className={canGive(g) ? 'deal-yes' : ''} title={canGive(g) ? 'You can spare this' : undefined}>{canGive(g) ? '★ ' : ''}{label(g)}</span></span>)}</div>}
      {surplus.length > 0 && <div><span className="muted">Can spare:</span> {surplus.map((g, k) => <span key={g}>{k ? ', ' : ''}<span className={want(g) ? 'deal-yes' : ''} title={want(g) ? 'You would like this' : undefined}>{want(g) ? '✓ ' : ''}{label(g)}</span></span>)}</div>}
    </div>
  )
}

/** The trades that would suit both sides, across the party, for the Party tab. */
export function WishMatches({ game, p }: { game: Game; p: Player }) {
  const you = game.state.villages[p.villageId]
  if (!you) return null
  const others = Object.values(game.state.villages).filter((o) => o.id !== you.id)
  const lines: string[] = []
  for (const o of others) {
    const name = game.state.players[o.playerId]?.name ?? o.name
    const give = (o.wants ?? []).filter((g) => (you.surplus ?? []).includes(g) || (you.goods[g] ?? 0) >= 5)
    const get = (o.surplus ?? []).filter((g) => (you.wants ?? []).includes(g))
    if (give.length) lines.push(`${name} would like ${give.map((g) => label(g).toLowerCase()).join(', ')}: you can spare ${give.length === 1 ? 'it' : 'them'}.`)
    if (get.length) lines.push(`${name} can spare ${get.map((g) => label(g).toLowerCase()).join(', ')}, which you'd like.`)
  }
  if (!lines.length) return null
  return (
    <div className="card" style={{ margin: '6px 0', padding: 8 }}>
      <b>Trades that suit you both</b>
      <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      <p className="muted" style={{ margin: '4px 0 0' }}>Send a caravan from their village on the map (tap it), and they can load goods onto it to send back.</p>
    </div>
  )
}
