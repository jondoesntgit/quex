/** The 🔔 inbox: what's waiting for the player, in one place instead of a row of chips and popups. And the More tab:
 *  everything else (worlds, account, help, the logs). */
import { useState } from 'react'
import type { Game } from '../app/store'
import { NEWS, newsId } from '../app/news'
import { siteLink } from '../app/site'
import { SANDBOX_WORLD, familyPreviewUrl } from '../app/worlds'
import type { Player } from '../game/types'
import { callForAid } from '../game/clothes'
import { hasPartyLog } from '../world/modes'
import { unreadPages } from './PartyLog'
import { hadNotice, markNotice } from './notices'
import { dayName } from './NightReport'
import { WorldSwitch } from './WorldSwitch'
import { useBack } from './back'
import type { Danger, DangerPage } from '../game/dangers'

export type Open = 'account' | 'help' | 'news' | 'caravans' | 'log' | 'gossip' | 'season' | 'night' | 'village'

/** The things waiting, each with where it leads. */
export function inboxItems(game: Game, p: Player | null, reports: number): { id: string; icon: string; text: string; go: Open | 'party' | 'peddler' }[] {
  const out: ReturnType<typeof inboxItems> = []
  const v = p ? game.state.villages[p.villageId] : null
  if (p && !game.guest) {
    const at = game.now().toISOString()
    const ill = Object.values(game.state.players).filter((o) => o.id !== p.id && callForAid(game.state, o, at))
    for (const o of ill) out.push({ id: `aid:${o.id}`, icon: '🤒', text: `${game.state.villages[o.villageId]?.name ?? o.name} is ill and needs aid`, go: 'party' })
    if (p.peddler && p.peddler.until >= game.today(p.id)) out.push({ id: 'peddler', icon: '📞', text: `A peddler will carry a greeting and ${p.peddler.lb} lb for you, free`, go: 'peddler' })
  }
  if (reports) out.push({ id: 'reports', icon: '⚑', text: `${reports} player report${reports > 1 ? 's' : ''} to look at`, go: 'account' })
  if (v?.lastNight) out.push({ id: 'night', icon: '📜', text: `${dayName(v.lastNight.date)} night: what the village made and used`, go: 'night' })
  const latest = NEWS[0]
  if (v && latest && !hadNotice(v, newsId(latest))) out.push({ id: 'news', icon: '✨', text: `What's new: ${latest.title}`, go: 'news' })
  if (game.state.caravans.length) out.push({ id: 'caravans', icon: '🐫', text: `${game.state.caravans.length} caravan${game.state.caravans.length > 1 ? 's' : ''} on the road`, go: 'caravans' })
  if (hasPartyLog(game.meta.worldSeed) && unreadPages(game) > 0) out.push({ id: 'log', icon: '📖', text: `${unreadPages(game)} new page${unreadPages(game) > 1 ? 's' : ''} in the party log`, go: 'log' })
  if (v?.nomad && (v.rumours?.length ?? 0) > 0) out.push({ id: 'gossip', icon: '💬', text: `${v.rumours!.length} bit${v.rumours!.length > 1 ? 's' : ''} of gossip heard on the road`, go: 'gossip' })
  return out
}

/** How many of them call for the player (the badge): not the standing ones (last night, caravans, gossip). */
export const inboxBadge = (items: ReturnType<typeof inboxItems>) => items.filter((x) => !['night', 'caravans', 'gossip'].includes(x.id)).length

export function Inbox({ game, p, items, onGo, onClose }: { game: Game; p: Player | null; items: ReturnType<typeof inboxItems>; onGo: (go: ReturnType<typeof inboxItems>[number]['go']) => void; onClose: () => void }) {
  useBack(true, onClose)
  return (
    <div className="modal fixed" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card" role="dialog" aria-modal="true" aria-label="Inbox">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>🔔 Inbox</h2>
          <button className="btn ghost" onClick={onClose} aria-label="close">✕</button>
        </div>
        {!items.length && <p className="muted">Nothing waiting.</p>}
        {items.map((x) => (
          <button key={x.id} className="hub-row" onClick={() => {
            if (x.id === 'news' && p) { const v = game.state.villages[p.villageId]; if (v) markNotice(game, p, v, newsId(NEWS[0])) }
            onGo(x.go)
          }}><span>{x.icon} {x.text}</span><span className="chev">›</span></button>
        ))}
      </div>
    </div>
  )
}

/** The ⚠ list: what could go badly soon, and where to deal with it. */
export function Dangers({ list, onGo, onClose }: { list: Danger[]; onGo: (page?: DangerPage) => void; onClose: () => void }) {
  useBack(true, onClose)
  return (
    <div className="modal fixed" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card" role="dialog" aria-modal="true" aria-label="Dangers">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>⚠ Watch out</h2>
          <button className="btn ghost" onClick={onClose} aria-label="close">✕</button>
        </div>
        {!list.length && <p className="muted">Nothing threatening your village just now.</p>}
        {list.map((d) => (
          <button key={d.id} className={`hub-row danger-row ${d.severe ? 'severe' : ''}`} onClick={() => onGo(d.page)}>
            <span><b>{d.icon} {d.title}</b><br /><small className="muted">{d.detail}</small></span><span className="chev">›</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** The More tab. */
export function MorePanel({ game, p, onOpen, startOver }: { game: Game; p: Player | null; onOpen: (o: Open) => void; startOver?: React.ReactNode }) {
  const [over, setOver] = useState(false)
  const v = p ? game.state.villages[p.villageId] : null
  const item = (o: Open, icon: string, text: string, sub?: string) => (
    <button key={o} className="hub-row" onClick={() => onOpen(o)}><span>{icon} {text}</span>{sub && <small className="muted">{sub}</small>}<span className="chev">›</span></button>
  )
  return (
    <div>
      {!game.guest && game.served && <div className="row" style={{ marginBottom: 6 }}><WorldSwitch seed={game.meta.worldSeed} /> <span className="muted">your worlds</span></div>}
      <div className="hub">
        {v && item('village', '🏘', 'Your village', 'work, morale and numbers')}
        {item('season', '🗓', 'The season', 'how long the world has left')}
        {item('caravans', '🐫', 'Caravans', game.state.caravans.length ? `${game.state.caravans.length} on the road` : undefined)}
        {hasPartyLog(game.meta.worldSeed) && item('log', '📖', 'Party log')}
        {v?.nomad && item('gossip', '💬', 'Gossip heard')}
        {item('help', '❓', 'How to play')}
        {item('news', '✨', "What's new")}
        <a className="hub-row" href={siteLink('/almanac/')} target="_blank" rel="noreferrer"><span>📚 The Almanac</span><small className="muted">every building and good</small><span className="chev">↗</span></a>
        {!game.guest && item('account', '👤', 'Account', 'sign-in, vacation, colours, AI assistant')}
      </div>
      {game.meta.worldSeed === SANDBOX_WORLD && (
        <p className="muted">🧪 This is the Quex sandbox: anyone can try the game here. Quex is being playtested by a small group of friends and family on their own world. <a href={familyPreviewUrl()}>Preview it →</a></p>
      )}
      {startOver && <>
        <button className="btn ghost mini" style={{ marginTop: 10 }} onClick={() => setOver(!over)}>{over ? '▾' : '▸'} Start over</button>
        {over && startOver}
      </>}
    </div>
  )
}
