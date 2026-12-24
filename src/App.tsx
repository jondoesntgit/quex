import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { eventId, Game, LocalStore, loadMeta, newMeta, saveMeta, type EventStore } from './app/store'
import { account, createSupabaseStore, PrivateWorldError, SupabaseStore } from './app/supabase'
import { FAMILY_WORLD, familyPreviewUrl, isEndless, SANDBOX_WORLD, worldUrl } from './app/worlds'
import { Account, ManageWard, SignIn } from './ui/Account'
import { Help } from './ui/Help'
import { Caravans } from './ui/Caravans'
import { PartyLog } from './ui/PartyLog'
import { Season } from './ui/Season'
import { VillageInfo } from './ui/VillageInfo'
import { rememberAccount, setAway } from './app/accounts'
import { loadAtlas, type Atlas } from './render/atlas'
import { loadWorld } from './world/load'
import { loadHouseArt, type HouseArt } from './render/houseart'
import { Confirm } from './ui/Confirm'
import { Loading } from './ui/Loading'
import { Arrivals } from './ui/Arrivals'
import { MorningReport, NightReportCard } from './ui/NightReport'
import { WhatsNewCard } from './ui/WhatsNew'
import { WorldSwitch } from './ui/WorldSwitch'
import { MapView } from './render/MapView'
import { SEASON_ICON, SEASON_WEEKS, seasonWeek, weekSeason } from './game/calendar'
import { dayScore, foundingBlockedCells, landFn } from './game/reducer'
import { GossipLog } from './ui/Camp'
import { penPasture } from './game/graze'
import { Inspector } from './ui/Inspector'
import { Onboarding, type Spot } from './ui/Onboarding'
import { GuestPanel, LogPanel, PartyPanel, StartOver, TodayPanel, VillagePanel } from './ui/Panels'
import { Dangers, Inbox, MorePanel, inboxBadge, inboxItems, type Open } from './ui/Inbox'
import type { Danger } from './game/dangers'
import { dangersOff } from './app/forecasts'
import type { VillagePage } from './ui/Panels'
import { useBack } from './ui/back'
import { linkedSpot, SIZE_LABEL, spendables, useGame } from './ui/helpers'
import { Icon } from './ui/Icon'
import { StaleChip } from './ui/Update'
import { useReports } from './ui/Report'

type Tab = 'today' | 'village' | 'party' | 'more'
/** How far up the sheet is: just its tabs, half the screen, or all of it. */
type Snap = 'peek' | 'half' | 'full'

/** The map's art (tile atlas and house sheet, fetched side by side). Started as the app opens, so it loads while the
 *  game does; the map then finds it ready. The houses are a nicety: without them the map still draws, the older way. */
let artLoad: Promise<[Atlas, HouseArt | null]> | null = null
function loadArt() {
  artLoad ??= Promise.all([loadAtlas(), loadHouseArt().catch((e) => { console.warn('house art unavailable', e); return null })])
  // a failed atlas can be tried again next time
  artLoad.catch(() => { artLoad = null })
  return artLoad
}

export default function App() {
  const [game, setGame] = useState<Game | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [needSignIn, setNeedSignIn] = useState(false)
  const [privateWorld, setPrivateWorld] = useState(false)
  useEffect(() => {
    let g: Game | null = null
    // React may run this twice (StrictMode in development): the first run's
    // game is thrown away as soon as it's built, so only one stays subscribed
    let gone = false
    void loadArt().catch(() => {}) // (the map reports a failure)
    ;(async () => {
      try {
        // which world: the link's ?seed=, else this device's world, else the
        // family world for its players and the sandbox for everyone else
        const q = new URLSearchParams(location.search)
        // links from before worlds were named (they all pointed at a hex) are family-world links
        const asked = q.get('seed') ?? (q.get('at') || q.get('invite') ? FAMILY_WORLD : null)
        const preview = q.get('preview') === '1'
        let meta = loadMeta()
        if (asked && meta && meta.worldSeed !== asked) meta = null
        meta ??= newMeta(asked ?? (account.enabled ? await account.homeWorld() : SANDBOX_WORLD))
        // development only: a prepared world played offline (see app/demo.ts)
        if (import.meta.env.DEV && q.get('demo')) {
          const { demoGame } = await import('./app/demo')
          const d = await demoGame(q.get('demo')!)
          g = d.game
          if (gone) { g.dispose(); return }
          // (only the game that stays: in development React runs this twice, and the first is thrown away)
          ;(window as unknown as { quexDemo: typeof d }).quexDemo = d
          setGame(g)
          return
        }
        // the world is made off the page (a worker) while we reach the server
        const made = loadWorld(meta.worldSeed)
        const remote = await createSupabaseStore(meta.worldSeed, preview)
        if (remote === 'signin') return setNeedSignIn(true)
        // just looking: don't make this the device's world
        if (!remote?.guest) saveMeta(meta)
        const store: EventStore = remote ?? new LocalStore()
        g = new Game(meta, store, await made.world)
        try {
          await g.init()
        } catch (e) {
          if (e instanceof PrivateWorldError) return setPrivateWorld(true)
          throw e
        }
        if (gone) { g.dispose(); return }
        // the towns nearest the player are laid out first: theirs (as this device last knew, then as the server
        // says, below), or, looking around, the first village's
        const focusTowns = () => {
          const mine = g!.meta.activePlayer ? g!.state.villages[g!.state.players[g!.meta.activePlayer]?.villageId] : undefined
          const near = mine ?? Object.values(g!.state.villages)[0]
          if (near) made.focus(near.col, near.row)
        }
        focusTowns()
        if (remote?.guest) {
          // looking around: nobody to play as, nothing to save
          g.meta = { ...meta, localPlayers: [], activePlayer: null }
          g.setAccess(await remote.access())
        } else if (remote) {
          // online, you play exactly this account's villages (new device, or a different account)
          // offline we can't check, so keep what this device already knew
          const owned = ((await remote.ownedPlayers()) ?? meta.localPlayers).filter((id) => g!.state.players[id])
          meta.localPlayers = owned
          meta.dayOffset = 0 // the testing day-skip never applies to the shared world
          if (!meta.activePlayer || !owned.includes(meta.activePlayer)) meta.activePlayer = owned[0] ?? null
          saveMeta(meta)
          remote.onStatus = () => g!.poke()
          g.setAccess(await remote.access())
          void remote.loadInvite()
          // opened from a parent link: become this child's guardian
          const params = new URLSearchParams(location.search)
          const token = params.get('guardian')
          if (token) {
            try {
              const pid = await remote.acceptParentLink(token)
              g.setAccess(await remote.access())
              g.flash = `You now look after ${g.state.players[pid]?.name ?? 'your child'}: set and check off their tasks from the Party tab.`
            } catch (e) {
              g.flash = e instanceof Error ? e.message : String(e)
            }
            params.delete('guardian')
            history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : ''))
          }
          await g.syncLabels()
          await g.syncRepeats().catch((e) => console.warn('repeats', e))
          const r = remote
          r.watch((row) => g!.remoteLabel(row), async () => { g!.setAccess(await r.access()); await g!.syncLabels() }, () => void g!.syncRepeats())
          const info = await account.info()
          if (info?.email) { rememberAccount(info.email); setAway(null) }
        }
        if (gone) { g.dispose(); return }
        focusTowns()
        // development only: let review scripts read the game (window.quexGame.state)
        if (import.meta.env.DEV) (window as unknown as { quexGame: Game }).quexGame = g
        setGame(g)
      } catch (e) {
        console.error(e)
        setError(String(e))
      }
    })()
    return () => { gone = true; g?.dispose() }
  }, [])
  if (needSignIn) return <SignIn />
  if (privateWorld) return (
    <div className="modal"><div className="card">
      <h1>QUEX</h1>
      <p>This world is private, so only its players can see it. Sign in to join, or ask one of its admins to make it public.</p>
      <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" onClick={() => account.leaveGuest()}>Sign in</button></div>
    </div></div>
  )
  if (error) return <div className="modal"><div className="card"><h1>Oops</h1><p>{error}</p></div></div>
  if (!game) return <Loading stage="world" />
  return <Main game={game} />
}

function Main({ game }: { game: Game }) {
  useGame(game)
  const host = useRef<HTMLDivElement>(null)
  const viewRef = useRef<MapView | null>(null)
  const [ready, setReady] = useState(false)
  const [tab, setTab] = useState<Tab>('today')
  const [snap, setSnap] = useState<Snap>('half')
  const collapsed = snap === 'peek'
  const [partyView, setPartyView] = useState<'people' | 'feed'>('people')
  const [showInbox, setShowInbox] = useState(false)
  const [showDanger, setShowDanger] = useState(false)
  // a page of the Village tab to open on (from the ⚠ list), and a count to open it again
  const [villageStart, setVillageStart] = useState<{ page?: VillagePage; n: number }>({ n: 0 })
  const [showNight, setShowNight] = useState(false)
  // phones: a tapped hex opens in the sheet (wider screens: its own card beside it)
  const phone = useNarrow()
  // a shared link (?at=col,row) centres on that hex, marks it, and opens it for existing players
  const [linked] = useState(() => linkedSpot(game.world))
  const [sel, setSel] = useState<{ col: number; row: number; x?: number; y?: number; welcome?: boolean } | null>(() => (game.meta.activePlayer ? linked : null))
  // prospecting: dim everything but deposits (ore, building stone, clay, salt)
  const [prospect, setProspect] = useState(false)
  const [preview, setPreview] = useState<Spot | null>(null)
  const [placing, setPlacing] = useState(false)
  const placingRef = useRef(false)
  useEffect(() => { placingRef.current = placing }, [placing])
  // a parent with no village of their own goes straight to looking after their children
  const [onboard, setOnboard] = useState<'first' | 'friend' | null>(game.meta.activePlayer || game.wards().length || game.guest ? null : 'first')
  const [managing, setManaging] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [showAccount, setShowAccount] = useState(false)
  // admins: players reported to them in this world (a chip in the top bar)
  const { reports } = useReports(game)
  const [showHelp, setShowHelp] = useState(false)
  const [showNews, setShowNews] = useState(false)
  const [showCaravans, setShowCaravans] = useState(false)
  const [showLog, setShowLog] = useState(false)
  const [showGossip, setShowGossip] = useState(false)
  const [showSeason, setShowSeason] = useState(false)
  const [showVillage, setShowVillage] = useState(false)
  const [splitting, setSplitting] = useState<string | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  // one-off messages: from startup (e.g. accepting a parent link), or an action the server refused
  useEffect(() => {
    if (!game.flash) return
    const m = game.flash
    game.flash = null
    setToast(m)
    setTimeout(() => setToast((x) => (x === m ? null : x)), 6000)
  })

  const pid = game.meta.activePlayer
  const p = pid ? game.state.players[pid] : null

  // playing here (a village of your own, or a child's you look after): the world a new device opens next time
  const playsHere = !game.guest && game.served && (!!p || game.wards().length > 0)
  useEffect(() => {
    if (playsHere) void account.rememberWorld(game.meta.worldSeed).catch((e) => console.warn('rememberWorld', e))
  }, [playsHere, game])

  // switching player (hot-seat) clears the other player's selection
  const lastPid = useRef(pid)
  useEffect(() => {
    if (lastPid.current !== pid) setSel(null)
    lastPid.current = pid
  }, [pid])

  // mount Pixi once
  useEffect(() => {
    let view: MapView | null = null
    let alive = true
    ;(async () => {
      let atlas, houses
      try {
        [atlas, houses] = await loadArt()
      } catch (e) {
        setMapError(e instanceof Error ? e.message : String(e))
        return
      }
      if (!alive || !host.current) return
      view = new MapView(atlas, houses)
      await view.mount(host.current)
      // while choosing a village site, taps pick the site instead of opening the inspector
      view.onSelect = (col, row, x, y) => (placingRef.current ? setPreview({ col, row }) : setSel({ col, row, x, y }))
      viewRef.current = view
      // development only: let review scripts point the camera (window.quexView.centreOn(col, row))
      if (import.meta.env.DEV) (window as unknown as { quexView: MapView }).quexView = view
      setReady(true)
    })()
    return () => { alive = false; view?.destroy(); viewRef.current = null }
  }, [])

  // keep "now" moving: ticks for finished days, caravans on the road
  useEffect(() => {
    const t = setInterval(() => { game.catchUp() }, 30_000)
    return () => clearInterval(t)
  }, [game])

  const today = game.today()
  const focus = linked ? linked.row * game.world.width + linked.col : undefined
  const highlight = useMemo(() => (preview ? [preview.row * game.world.width + preview.col] : []), [preview, game.world.width])
  // a tapped sheep pen of your own camp shows where its flock grazes
  const pasture = useMemo(() => {
    const v = p ? game.state.villages[p.villageId] : null
    if (!v?.nomad || !sel || placing) return undefined
    const pen = v.buildings.find((b) => b.type === 'pen' && b.progress >= 1 && b.col === sel.col && b.row === sel.row)
    if (!pen) return undefined
    const g = penPasture(game.world, game.state, landFn(game.world, game.state), v, pen, today)
    return g.hexes.map((i, n) => ({ i, left: g.left[n] }))
  }, [sel, placing, p, game, game.state.version, today]) // eslint-disable-line react-hooks/exhaustive-deps
  const blocked = useMemo(() => (placing ? foundingBlockedCells(game.world, game.state) : []), [placing, game, game.state.version]) // eslint-disable-line react-hooks/exhaustive-deps
  const onStep = useCallback((step: 'about' | 'place') => { setPlacing(step === 'place'); if (step === 'about') setPreview(null) }, [])

  // redraw on any state change
  useEffect(() => {
    const view = viewRef.current
    if (!view || !ready) return
    view.render({ world: game.world, state: game.state, viewer: p?.id ?? null, selected: placing ? null : sel, highlight, pasture, blocked, focus, showAll: placing, guest: game.guest, today, prospect })
  })

  // the map is covered until its first picture is drawn and centred (never a bare, dark map)
  const [drawn, setDrawn] = useState(false)
  useEffect(() => {
    if (!ready || drawn) return
    const f = requestAnimationFrame(() => setDrawn(true))
    return () => cancelAnimationFrame(f)
  }, [ready, drawn])

  // centre the camera on the village (or the starter region) once
  const centred = useRef<string | null>(null)
  useEffect(() => {
    const view = viewRef.current
    if (!view || !ready) return
    const key = p?.id ?? 'region'
    if (centred.current === key) return
    const first = centred.current === null
    centred.current = key
    if (p) {
      // a signed-in player always lands on their own village, even when they followed a link to a hex
      const v = game.state.villages[p.villageId]
      view.centreOn(v.col, v.row, game.world.cells[v.row * game.world.width + v.col].tier)
    } else if (first && linked) {
      view.centreOn(linked.col, linked.row, game.world.cells[linked.row * game.world.width + linked.col].tier)
    } else {
      // visitors and newcomers: where the villages are, or the starter region in an empty world
      const vs = Object.values(game.state.villages)
      const rg = game.world.regions[game.world.startRegion]
      const st = game.world.nomad?.start
      const col = vs.length ? Math.round(vs.reduce((t, x) => t + x.col, 0) / vs.length) : st ? st.col : (rg.col0 + rg.col1) >> 1
      const row = vs.length ? Math.round(vs.reduce((t, x) => t + x.row, 0) / vs.length) : st ? st.row : (rg.row0 + rg.row1) >> 1
      view.centreOn(col, row, 2)
    }
  }, [ready, p, game, linked])

  const abandon = async () => {
    if (!p) return
    await game.dispatch({ t: 'abandon', id: eventId(), at: game.now().toISOString(), playerId: p.id })
    const m = game.meta
    m.localPlayers = m.localPlayers.filter((id) => id !== p.id)
    delete m.labels[p.id]
    delete m.joinedOn[p.id]
    m.activePlayer = m.localPlayers.find((id) => game.state.players[id]) ?? null
    game.saveMeta()
    setTab('today')
    centred.current = null
    if (!m.activePlayer) setOnboard('first')
  }

  const notify = (s: string) => {
    setToast(s)
    setTimeout(() => setToast((t) => (t === s ? null : t)), 3500)
  }

  const open = (o: Open) => {
    if (o === 'account') setShowAccount(true)
    else if (o === 'help') setShowHelp(true)
    else if (o === 'news') setShowNews(true)
    else if (o === 'caravans') setShowCaravans(true)
    else if (o === 'log') setShowLog(true)
    else if (o === 'gossip') setShowGossip(true)
    else if (o === 'season') setShowSeason(true)
    else if (o === 'night') setShowNight(true)
    else if (o === 'village') setShowVillage(true)
  }
  const goTab = (t: Tab) => { setSel(null); setTab(t); if (snap === 'peek') setSnap('half') }
  const inbox = inboxItems(game, p, reports.length)
  // (working out the winter runs a week of nights on a copy of the world: off the page, in a worker, when something
  // changed; the ⚠ chip catches up a moment later)
  const danger = useDangers(game, p?.id ?? null, today)
  // a selected hex: Back closes it
  useBack(!!sel && !placing, () => setSel(null))
  // phones: a tapped hex opens the sheet to half height (its actions are in it), with the hex kept in sight above it
  useEffect(() => {
    if (!phone || !sel || placing) return
    if (snap !== 'half') setSnap('half')
    viewRef.current?.keepAbove(sel.col, sel.row, game.world.cells[sel.row * game.world.width + sel.col]?.tier ?? 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.col, sel?.row, phone])

  const season = weekSeason(today)
  const week = seasonWeek(game.state.seasonStart, today)
  const score = p ? dayScore(p.days[today]) : 0
  const v = p ? game.state.villages[p.villageId] : null

  return (
    <div className="app">
      <div className="map" ref={host} />
      {!drawn && !mapError && <Loading stage={ready ? 'map' : 'art'} fixed />}

      <div className={`topbar ${p && !game.guest ? "player" : ""}`}>
        {(game.guest || !p) && <span className="chip title">QUEX</span>}
        {(game.guest || !p) && !game.guest && game.served && <WorldSwitch seed={game.meta.worldSeed} />}
        <button className="chip" onClick={() => setShowSeason(true)} title={isEndless(game.meta.worldSeed) ? "The world's calendar" : "How long the world has left"}>{SEASON_ICON[season]} {isEndless(game.meta.worldSeed) ? `Week ${week}` : `${Math.min(week, SEASON_WEEKS)}/${SEASON_WEEKS}`}</button>
        {p && <span className="chip score"><Icon name="star" size={16} /> <b>{score}</b></span>}
        {v && <button className="chip" onClick={() => setShowVillage(true)} title="What lifts your village's work, morale and numbers"><Icon name="people" size={16} /> {Math.floor(v.population)} · {v.morale}%</button>}
        <span className="spacer" />
        {p && game.meta.localPlayers.length > 1 && <span className="chip">{p.name}</span>}
        {game.store instanceof SupabaseStore && game.store.offline && (
          <span className="chip" title="No connection: you're playing from this device's copy of the world. Your changes will send when you're back online.">📴</span>
        )}
        {game.stale && <StaleChip />}
        {danger.length > 0 && (
          <button className={`chip danger-chip ${danger.some((d) => d.severe) ? 'severe' : ''}`} onClick={() => setShowDanger(true)} aria-label="Dangers" title="What could go badly for your village soon">⚠ {danger.length}</button>
        )}
        {p && !game.guest && (
          <button className={`chip ${inboxBadge(inbox) ? 'aid-chip' : ''}`} onClick={() => setShowInbox(true)} aria-label="Inbox" title="What's waiting for you">
            🔔{inboxBadge(inbox) > 0 && ` ${inboxBadge(inbox)}`}
          </button>
        )}
        {(game.guest || !p) && <button className="chip" onClick={() => setShowHelp(true)} title="How to play" aria-label="How to play">?</button>}
        {game.guest && <span className="chip" title="You're looking around: you can't change anything here">👀 Visiting</span>}
        {game.guest && game.meta.worldSeed !== SANDBOX_WORLD && (
          <button className="chip" onClick={() => { account.leaveGuest(false); location.href = worldUrl(SANDBOX_WORLD) }}>Play in the sandbox</button>
        )}
        {game.guest && game.meta.worldSeed === SANDBOX_WORLD && <button className="chip" onClick={() => account.leaveGuest()}>Sign in to play</button>}
        {!p && account.enabled && !game.guest && <button className="chip" onClick={() => setShowAccount(true)}>Account</button>}
        {(game.guest || !p) && game.meta.worldSeed === SANDBOX_WORLD && <SandboxNote />}
      </div>

      <div className="zoom">
        <button className="btn icon" onClick={() => viewRef.current?.zoomStep(1)}>＋</button>
        <button className="btn icon" onClick={() => viewRef.current?.zoomStep(-1)}>－</button>
        {v && (
          <button className="btn icon" title="Back to your village" aria-label="Back to your village"
            onClick={() => viewRef.current?.centreOn(v.col, v.row, game.world.cells[v.row * game.world.width + v.col].tier)}>⌂</button>
        )}
        <button className={`btn icon ${prospect ? 'on' : ''}`} aria-pressed={prospect}
          title={prospect ? 'Stop prospecting' : 'Prospect: show what is in the ground'} aria-label="Prospect"
          onClick={() => setProspect(!prospect)}>⛏</button>
      </div>

      {p && p.tokens.length > 0 && !sel && (
        <div className="tray" style={{ bottom: collapsed ? 72 : 'calc(52% + 8px)', display: snap === 'full' || (phone && sel) ? 'none' : undefined }}>
          {spendables(p).map((t) => {
            // a whole big or medium action can be split into smaller ones (never put back together)
            const splittable = t.strength >= 1 && t.size !== 'small' && !game.guest
            return (
              <span key={t.id} className={`token ${t.size} ${t.strength < 1 ? 'half' : ''} ${splitting === t.id ? 'armed' : ''}`}
                role={splittable ? 'button' : undefined} tabIndex={splittable ? 0 : undefined}
                onClick={() => splittable && setSplitting(splitting === t.id ? null : t.id)}
                title={t.strength < 1 ? `Half-done ${t.size} task: finish it, or half-do another task, to use this action`
                  : t.tok2 ? `${SIZE_LABEL[t.size]} action (two half-done tasks)${splittable ? ', tap to split' : ''}` : `${SIZE_LABEL[t.size]} action${splittable ? ' (tap to split)' : ''}`}>
                {t.size === 'big' ? 'B' : t.size === 'medium' ? 'M' : 'S'}
              </span>
            )
          })}
          <span className="tray-hint">{spendables(p).some((t) => t.strength >= 1) ? 'tap a hex to spend' : 'finish a task to spend'}</span>
        </div>
      )}

      {p && !placing && <Arrivals game={game} p={p} />}
      {import.meta.env.DEV && <DemoBar game={game} />}
      {p && !placing && <MorningReport game={game} p={p} />}

      {p && splitting && (() => {
        const t = spendables(p).find((x) => x.id === splitting)
        if (!t) return null
        return (
          <Confirm
            title={`Split this ${t.size} action?`}
            spends={[`1 ${t.size} action`]}
            gets={t.size === 'big' ? ['1 medium action', '1 small action'] : ['2 small actions']}
            warn="This can't be undone. Actions can be split, but never put back together: you can't turn the pieces into a bigger action again."
            yes="Yes, split it" no="No, keep it whole"
            onNo={() => setSplitting(null)}
            onYes={() => {
              void game.dispatch({ t: 'split', id: eventId(), at: game.now().toISOString(), playerId: p.id, tokenId: t.tok.id, ...(t.tok2 ? { tokenId2: t.tok2.id } : {}) })
              setSplitting(null)
            }}
          />
        )
      })()}

      {p && sel && !placing && !phone && <Inspector key={`${sel.col},${sel.row}${sel.welcome ? ":w" : ""}`} game={game} p={p} col={sel.col} row={sel.row} tap={sel.x !== undefined && sel.y !== undefined ? { x: sel.x, y: sel.y } : undefined} onClose={() => setSel(null)} notify={notify} welcome={sel.welcome} />}

      {p && !placing && (
        <div className={`sheet ${snap}`}>
          <SheetHandle snap={snap} setSnap={setSnap} />
          <div className="tabs">
            {(['today', 'village', 'party', 'more'] as Tab[]).map((t) => (
              <button key={t} className={`tab ${tab === t && !collapsed && !(phone && sel) ? 'on' : ''}`}
                onClick={() => { if (tab === t && !(phone && sel)) setSnap(collapsed ? 'half' : 'peek'); else goTab(t) }}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
          <div className="sheet-body" key={phone && sel ? `hex:${sel.col},${sel.row}` : tab}>
            {phone && sel ? (
              <Inspector key={`${sel.col},${sel.row}${sel.welcome ? ":w" : ""}`} game={game} p={p} col={sel.col} row={sel.row} tap={sel.x !== undefined && sel.y !== undefined ? { x: sel.x, y: sel.y } : undefined} onClose={() => setSel(null)} notify={notify} welcome={sel.welcome} />
            ) : <>
            {tab === 'today' && <TodayPanel game={game} p={p} />}
            {tab === 'village' && <VillagePanel key={villageStart.n} game={game} p={p} notify={notify} start={villageStart.page} />}
            {tab === 'party' && <>
              <div className="segments" role="tablist">
                <button className={partyView === 'people' ? 'on' : ''} onClick={() => setPartyView('people')}>People</button>
                <button className={partyView === 'feed' ? 'on' : ''} onClick={() => setPartyView('feed')}>What's happened</button>
              </div>
              {partyView === 'people' && <PartyPanel game={game} p={p} onAddFriend={() => setOnboard('friend')} onManage={setManaging} />}
              {partyView === 'feed' && <LogPanel game={game} p={p} onWelcome={(vid) => {
                const to = game.state.villages[vid]
                if (!to) return
                viewRef.current?.centreOn(to.col, to.row, game.world.cells[to.row * game.world.width + to.col].tier)
                setSel({ col: to.col, row: to.row, welcome: true })
              }} />}
            </>}
            {tab === 'more' && <MorePanel game={game} p={p} onOpen={open} startOver={<StartOver game={game} p={p} onAbandon={abandon} />} />}
            </>}
          </div>
        </div>
      )}
      {showInbox && <Inbox game={game} p={p} items={inbox} onClose={() => setShowInbox(false)} onGo={(go) => {
        setShowInbox(false)
        if (go === 'party') { goTab('party'); setPartyView('people') }
        else if (go === 'peddler') goTab('village')
        else open(go)
      }} />}
      {showNight && v?.lastNight && <NightReportCard r={v.lastNight} onClose={() => setShowNight(false)} />}
      {showDanger && <Dangers list={danger} onClose={() => setShowDanger(false)} onGo={(page) => {
        setShowDanger(false)
        setVillageStart({ page, n: villageStart.n + 1 })
        goTab('village')
      }} />}

      {onboard && (
        <Onboarding game={game} first={onboard === 'first'} site={preview} linked={!!linked} onStep={onStep}
          onCancel={onboard === 'friend' ? () => { setOnboard(null); setPlacing(false); setPreview(null) } : undefined}
          onDone={() => { setOnboard(null); setPlacing(false); setPreview(null); centred.current = null }} />
      )}
      {showAccount && <Account game={game} onClose={() => setShowAccount(false)} notify={notify} />}
      {showHelp && <Help onClose={() => setShowHelp(false)} onNews={() => { setShowHelp(false); setShowNews(true) }} />}
      {showNews && <WhatsNewCard onClose={() => setShowNews(false)} />}
      {showCaravans && <Caravans game={game} onClose={() => setShowCaravans(false)} />}
      {showLog && <PartyLog game={game} onClose={() => setShowLog(false)} />}
      {showGossip && p && <GossipLog game={game} p={p} onClose={() => setShowGossip(false)} />}
      {showSeason && <Season game={game} onClose={() => setShowSeason(false)} />}
      {showVillage && p && <VillageInfo game={game} p={p} onClose={() => setShowVillage(false)} />}
      {mapError && (
        <div className="modal"><div className="card">
          <h2 style={{ marginTop: 0 }}>The map didn't load</h2>
          <p>{mapError}</p>
          <p className="muted">{navigator.userAgent}</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" onClick={() => location.reload()}>Reload</button></div>
        </div></div>
      )}
      {managing && game.state.players[managing] && <ManageWard game={game} pid={managing} onClose={() => setManaging(null)} />}
      {game.guest && <GuestPanel game={game} />}
      {!p && !onboard && !game.guest && (
        // a parent/guardian without a village of their own
        <div className="sheet">
          <div className="sheet-body">
            <h3 style={{ marginTop: 0 }}>Your children</h3>
            {game.wards().map((id) => (
              <div key={id} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
                <b>{game.state.players[id].name}</b>
                <button className="btn primary" onClick={() => setManaging(id)}>Set & check tasks</button>
              </div>
            ))}
            <p className="muted">You can also <button className="btn" onClick={() => setOnboard('first')}>found your own village</button></p>
          </div>
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
      {game.lag && (
        <div className="lag-banner" role="status">
          {game.lag === 'slow'
            ? "Still waiting for the server: your last change shows here, but it isn't saved yet."
            : `Offline: ${game.waiting === 1 ? 'one change is' : `${game.waiting} changes are`} kept on this device, and will be sent when you're back online.`}
        </div>
      )}
      {game.alert && (
        <div className="confirm-scrim" role="alertdialog" aria-modal="true" aria-label="Your last action didn't take">
          <div className="card confirm">
            <h2>Your last action didn't take</h2>
            <p>{game.alert}</p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn primary" onClick={() => { game.alert = null; game.poke() }}>OK</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

const NOTE_KEY = 'quex:sandbox-note:v1'

/** In the sandbox: say that the real playtest happens on a smaller family world, with a way to look at it. */
function SandboxNote() {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(NOTE_KEY) !== 'seen' } catch { return true } })
  const close = () => { setOpen(false); try { localStorage.setItem(NOTE_KEY, 'seen') } catch { /* ignore */ } }
  if (!open) return <button className="chip sandbox-chip" onClick={() => setOpen(true)} title="About this world">🧪 Sandbox</button>
  return (
    <div className="sandbox-note">
      <b>🧪 This is the Quex sandbox.</b> Anyone can try the game here. Quex is being playtested by a small group of
      friends and family on their own, smaller world.{' '}
      <a href={familyPreviewUrl()}>Preview their world →</a>
      <button className="btn ghost" onClick={close} aria-label="close" style={{ float: 'right' }}>✕</button>
    </div>
  )
}

/** Development only: the demo's title and a button to move on to the next morning (see app/demo.ts). */
function DemoBar({ game }: { game: Game }) {
  const d = (window as unknown as { quexDemo?: { demo: { title: string }; nextDay: () => Promise<void> } }).quexDemo
  const [busy, setBusy] = useState(false)
  if (!d) return null
  const day = game.now().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
  return (
    <div style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', top: 'calc(env(safe-area-inset-top) + 58px)', zIndex: 30, background: '#3a1e3e', color: '#fff4d8', border: '2px solid #141424', borderRadius: 6, padding: '4px 8px', display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
      <span>DEMO · {d.demo.title} · {day} ({weekSeason(game.today())})</span>
      <button className="btn small" disabled={busy} onClick={async () => { setBusy(true); await d.nextDay(); setBusy(false) }}>Next morning ⏩</button>
    </div>
  )
}

/** The ⚠ list for the player's village: worked out in a worker after each change (the last one shows meanwhile). */
function useDangers(game: Game, pid: string | null, today: string): Danger[] {
  const key = pid && !game.guest ? `${game.state.version}|${pid}|${today}` : ''
  const [got, setGot] = useState<{ pid: string | null; list: Danger[] }>({ pid: null, list: [] })
  useEffect(() => {
    if (!key || !pid) return
    let live = true
    void dangersOff(game, pid).then((list) => { if (live) setGot({ pid, list }) })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return key && got.pid === pid ? got.list : []
}

/** Is the screen narrow (a phone)? */
function useNarrow() {
  const q = '(max-width: 899px)'
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches)
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return
    const m = matchMedia(q)
    const f = () => setNarrow(m.matches)
    m.addEventListener('change', f)
    return () => m.removeEventListener('change', f)
  }, [])
  return narrow
}

/** The sheet's grip: tap to go between half and full height; drag it up or down. */
function SheetHandle({ snap, setSnap }: { snap: Snap; setSnap: (s: Snap) => void }) {
  const start = useRef<number | null>(null)
  return (
    <div className="sheet-handle" role="button" aria-label={snap === 'full' ? 'Make the panel smaller' : 'Make the panel bigger'}
      onPointerDown={(e) => { start.current = e.clientY; (e.target as HTMLElement).setPointerCapture(e.pointerId) }}
      onPointerUp={(e) => {
        const y0 = start.current
        start.current = null
        if (y0 === null) return
        const dy = e.clientY - y0
        if (Math.abs(dy) < 10) setSnap(snap === 'full' ? 'half' : 'full')
        else if (dy < 0) setSnap(snap === 'peek' ? 'half' : 'full')
        else setSnap(snap === 'full' ? 'half' : 'peek')
      }}>
      <span />
    </div>
  )
}
