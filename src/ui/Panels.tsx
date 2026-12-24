import { WishMatches, WishesEditor, WishesLine } from './Wishes'
import { Fragment, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmtLb, rationsOf, shown, shownStock, stepFor, unitText } from '../game/units'
import { builderOf, carried, carryCap, HEARTH_CAP, reaches, sharedFor, tentsPitched, TENT_SLEEPS } from '../game/nomad'
import { distance } from '../world/hex'
import { BUILDINGS, FOOD, GOOD_KIND_LABEL, GOOD_LABEL, goodKind, ROAD_TEAM, TOOLS, TOOL_FAMILIES, isBulk, HABIT_PRESETS, MAX_HABIT_SLOTS, ORES, PERFECT_DAYS_PER_SLOT, PLAN_SIZES, SIZE_POINTS, type Good, type Goods, type ToolFamily } from '../game/data'
import { validate, POTTAGE_MORALE, canFillIn, catchUpDays, localHour, offPoints, SICK_BY_HOUR, onVacation, vacationDay, vacationOf, REST_SCORE, GROW_MORALE, MORALE_MAX, WELCOME_DAYS, welcomeOpen, dayScore, defence, fmtGoods, foodStock, logText, palisades, popCap, storageCap, tonight, winterOutlook, type Source } from '../game/reducer'
import { influx } from '../game/immigrants'
import { LastNightButton, dayName } from './NightReport'
import { GRIND_LOAD, QUERNS, grindWanted, grindersFor, hands, jobs, needOf, people, pottageTonight, roomIn, spare, storesFull, toolsAtWork, usableTools } from '../game/workers'
import { away, garrison, nightsOf, troopsAt } from '../game/garrison'
import type { Habit, Player, TaskStatus, Village } from '../game/types'
import { SEASON_ICON, addDays, isSabbath, weekSeason, weekday } from '../game/calendar'
import { eventId, type Game } from '../app/store'
import { cached, oreHint, shareSpot, SIZE_LABEL } from './helpers'
import { Confirm } from './Confirm'
import { supabaseEnabled } from '../app/supabase'
import { FAMILY_WORLD, SANDBOX_WORLD, worldUrl } from '../app/worlds'
import { winterPrep } from '../game/winter'
import { Icon } from './Icon'
import { StoresScreen } from './Stores'
import { Focus, GettingStarted, useStep } from './Advisor'
import { NEED_NAME, shortfalls } from '../game/advisor'
import { NEED_LABEL, aidFrom, callForAid, type NeedKind, type Needs } from '../game/clothes'
import { useBack } from './back'
import { GoalCard, Habits, PeddlerForm } from './Goals'
import { RepeatMenu, RepeatsPage } from './Repeats'
import { TodosPage } from './Todos'
import { tonightText, useTonight } from './Tonight'
import { ticked } from '../app/todos'
import { VacationFor } from './VacationFor'
import { GOBLIN_REACH, RAIN_SPOILS, barnBeasts, cartsAway, goblinsNear, holds, isFinished, stow, wagonsAway } from '../game/cover'
import { Livestock } from './Livestock'
import { Routes } from './Routes'
import { donkeysOf, oxenOf } from '../game/livestock'
import { sheepOf } from '../game/herds'

/** A page's heading inside a tab, with the way back. */
export function PageHead({ title, back, onBack }: { title: string; back: string; onBack: () => void }) {
  return (
    <div className="page-head">
      <button className="btn mini back" onClick={onBack}>‹ {back}</button>
      <h3>{title}</h3>
    </div>
  )
}

/** The days of this week that can still be filled in, today, and the days ahead to plan: a strip to pick which day
 *  you're looking at (k: days from today). */
function DayStrip({ game, p, today, ahead, setAhead }: { game: Game; p: Player; today: string; ahead: number; setAhead: (n: number) => void }) {
  const past = catchUpDays(p, game.now().toISOString()).length
  const later = Math.max(3, 6 - past)
  return (
    <div className="daystrip" role="tablist" aria-label="The week so far, today and the days ahead">
      {Array.from({ length: past + 1 + later }, (_, j) => {
        const k = j - past
        const d = addDays(today, k)
        const planned = PLAN_SIZES.filter((_, i) => game.label(p.id, d, i).trim()).length
        const off = p.days[d]?.slots.filter((x) => x.off).length ?? 0
        const rest = isSabbath(d)
        const name = shortDay(d)
        return (
          <button key={d} role="tab" aria-selected={ahead === k} className={`day ${ahead === k ? 'on' : ''} ${k === 0 ? 'today' : ''} ${k < 0 ? 'past' : ''}`} onClick={() => setAhead(k)}
            title={rest ? `${k === 0 ? 'Today: ' : ''}Sabbath, a day of rest: just your habits` : k < 0 ? `${dayName(d)}: ${dayScore(p.days[d])}/100. Fill it in until Friday` : `${k === 0 ? 'Today: ' : ''}${planned} of 6 tasks named`}>
            <span>{name}</span>
            <span className="planned" aria-hidden>{rest ? 'rest' : k < 0 ? `${dayScore(p.days[d])}` : off >= 6 ? 'off' : `${'•'.repeat(Math.min(planned, 6 - off))}${'·'.repeat(Math.max(0, 6 - off - planned))}${'–'.repeat(off)}`}</span>
          </button>
        )
      })}
    </div>
  )
}

/** A day already worked out, this week: fill in what you did (kept on paper, or forgotten). Ticks only go up; the
 *  nights since are worked out again. */
function PastDay({ game, p, date, editable }: { game: Game; p: Player; date: string; editable: boolean }) {
  const day = p.days[date]
  const slots = day?.slots ?? PLAN_SIZES.map((size) => ({ size, status: 'none' as TaskStatus }))
  const val = (st: TaskStatus) => (st === 'full' ? 1 : st === 'half' ? 0.5 : 0)
  const at = () => game.now().toISOString()
  // on a Saturday only yesterday's tasks are still open (the week's habits closed with Friday)
  const habitsOpen = canFillIn(p, date, at())
  const label = new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
  if (vacationDay(p, date)) return <OnVacation p={p} when={label} />
  const set = (slot: number, status: TaskStatus) =>
    game.dispatch({ t: 'progress', id: eventId(), at: at(), playerId: p.id, date, slot, status })
  const rest = isSabbath(date)
  return (
    <div>
      <h3 style={{ margin: '4px 0' }}>{label} · {rest ? 'Sabbath' : `${dayScore(day)}/100`}</h3>
      <p className="muted" style={{ margin: '0 0 6px' }}>
        {habitsOpen
          ? 'Kept track on paper, or forgot to tick? Fill in this week until Friday: it earns its actions, and the village works its nights out again, with the extra harvest, morale and streaks. Ticks only go up.'
          : 'Did something yesterday but forgot to tick it? Tick it off here: it still earns its action and the extra harvest. Ticks only go up.'}
      </p>
      {rest && <p className="sabbath">A day of rest: no tasks, just your habits.</p>}
      {!rest && editable && <SickDay game={game} p={p} date={date} />}
      {!rest && slots.map((s, i) => (
        <div className={`slot ${'off' in s && s.off ? 'off' : ''}`} key={i}>
          <span className={`size ${s.size}`}>{SIZE_LABEL[s.size as keyof typeof SIZE_LABEL]} {SIZE_POINTS[s.size as keyof typeof SIZE_POINTS]}</span>
          <LabelInput game={game} pid={p.id} date={date} slot={i} readOnly={!editable} placeholder="—" />
          <div className="tri" role="group" aria-label="progress">
            {(['none', 'half', 'full'] as TaskStatus[]).map((st) => (
              <button key={st} className={`${st} ${s.status === st ? 'on' : ''}`} disabled={!editable || val(st) <= val(s.status)}
                onClick={() => set(i, st)} title={st}>
                {st === 'none' ? '·' : st === 'half' ? '½' : '✓'}
              </button>
            ))}
          </div>
        </div>
      ))}
      {habitsOpen && p.habits.length > 0 && <>
        <h3>Habits</h3>
        {p.habits.map((h) => h.id === 'water' && h.goal ? (
          <WaterTracker key={h.id} game={game} p={p} habit={h} date={date} editable={editable} past />
        ) : (
          <label className="habit" key={h.id}>
            <input type="checkbox" disabled={!editable || !!day?.habitsDone.includes(h.id)} checked={!!day?.habitsDone.includes(h.id)}
              onChange={(e) => e.target.checked && game.dispatch({ t: 'habit', id: eventId(), at: at(), playerId: p.id, date, habitId: h.id, done: true })} />
            {h.effect === 'rain' && <Icon name="water" size={16} />}
            <span>{h.name}</span>
            <span className="muted">{HABIT_PRESETS.find((x) => x.id === h.id)?.blurb}</span>
          </label>
        ))}
      </>}
    </div>
  )
}

/** What a village calling for aid lacks, in words. */
const needsText = (n: Needs) => (Object.keys(n) as NeedKind[]).filter((k) => n[k] > 0.005).map((k) => NEED_LABEL[k](n[k])).join(', ')

/** A neighbour calling for aid (their player is ill, and the stores won't last the night): what they lack, and a button
 *  to send what you can spare of it. */
function AidCall({ game, p, o }: { game: Game; p: Player; o: Player }) {
  const [asking, setAsking] = useState(false)
  const at = game.now().toISOString()
  const call = callForAid(game.state, o, at)
  const mine = game.state.villages[p.villageId]
  const theirs = game.state.villages[o.villageId]
  if (!call || !mine || !theirs || o.id === p.id) return null
  const goods = aidFrom(mine, call)
  const can = Object.keys(goods).length > 0
  const send = () => {
    setAsking(false)
    const e = { t: 'aid' as const, id: eventId(), at: game.now().toISOString(), playerId: p.id, to: theirs.id, goods }
    if (!validate(game.state, game.world, e)) game.dispatch(e)
  }
  return (
    <div className="sabbath" style={{ marginTop: 6 }}>
      🤒 <b>{theirs.name} is ill!</b> {o.name} can't see to it today, and it needs {needsText(call)} to get through the night.{' '}
      {can ? <button className="btn primary" onClick={() => setAsking(true)}>🤲 Send aid</button> : <span className="muted">You have none of it to spare.</span>}
      {asking && <Confirm title={`Send aid to ${theirs.name}`} spends={[fmtGoods(goods)]} gets={[`${theirs.name} gets through the night`, `Your village's morale +3`]}
        notes={['Free: your neighbours carry it over at once. Only what they lack is sent.']} yes="Send it" no="Not now" onYes={send} onNo={() => setAsking(false)} />}
    </div>
  )
}

/** A day away on vacation: nothing to tick. */
function OnVacation({ p, when }: { p: Player; when: string }) {
  const now = onVacation(p)
  return (
    <div>
      <h3 style={{ margin: '4px 0' }}>{when} · 🏖️ Vacation</h3>
      <p className="sabbath">
        {now ? <>You're on vacation. Your village waits just as you left it: nothing is made or eaten, morale stays put, and no newcomers come.
          Tap <b>I'm back</b> under Account when you're home.</> : 'You were away on vacation: the village waited for you.'}
      </p>
    </div>
  )
}

/** Saturday, past or ahead: nothing to tick or plan. */
function Sabbath({ when }: { when: string }) {
  return (
    <div>
      <h3 style={{ margin: '4px 0' }}>{when} · Sabbath</h3>
      <p className="sabbath">A day of rest: no tasks, just your habits.</p>
    </div>
  )
}

/** A day ahead: just the six task names, to tick off when the day comes. */
function PlanDay({ game, p, date, editable }: { game: Game; p: Player; date: string; editable: boolean }) {
  const label = new Date(date + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' })
  if (isSabbath(date)) return <Sabbath when={label} />
  if (vacationDay(p, date)) return <OnVacation p={p} when={label} />
  const offs = PLAN_SIZES.map((_, i) => !!p.days[date]?.slots[i]?.off)
  const setOff = (off: number[]) => game.dispatch({ t: 'dayoff', id: eventId(), at: game.now().toISOString(), playerId: p.id, date, off })
  const toggle = (i: number) => setOff(offs.flatMap((o, k) => ((k === i ? !o : o) ? [k] : [])))
  const holiday = offs.every(Boolean)
  return (
    <div>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: '4px 0' }}>Plan · {label}</h3>
        {editable && <button className={`btn ${holiday ? 'primary' : ''}`} onClick={() => setOff(holiday ? [] : PLAN_SIZES.map((_, k) => k))}
          title="Take the whole day off (a holiday): nothing to do, and the village's morale doesn't mind">🌴 {holiday ? 'Holiday' : 'Make it a holiday'}</button>}
      </div>
      <p className="muted" style={{ margin: '0 0 6px' }}>
        {editable ? 'Write the tasks for this day now; tick them off when it comes. One big, two medium, three small. Not going to get to one? Tap 🌴 to plan it off: morale won\'t mind, but the village only works for what you do.' : 'Planned for this day.'}
      </p>
      {holiday ? <p className="sabbath">🌴 A day off. No tasks planned: the village's morale holds steady, it does a little work on its own, and your perfect-day streak waits for you.</p>
        : PLAN_SIZES.map((size, i) => (
        <div className={`slot plan ${editable ? 'offable' : ''} ${offs[i] ? 'off' : ''}`} key={i}>
          <span className={`size ${size}`}>{SIZE_LABEL[size]} {SIZE_POINTS[size]}</span>
          {offs[i] ? <span className="muted offnote">Off: not planned this day</span> : <LabelInput game={game} pid={p.id} date={date} slot={i} readOnly={!editable}
            placeholder={!editable ? '—' : size === 'big' ? 'The one big thing…' : size === 'medium' ? 'A medium task…' : 'A small task…'} />}
          {editable && <button className={`btn offbtn ${offs[i] ? 'on' : ''}`} onClick={() => toggle(i)} title={offs[i] ? 'Plan it back on' : 'Plan this one off'} aria-pressed={offs[i]}>🌴</button>}
        </div>
      ))}
    </div>
  )
}

/** Today's sick-day button (in the morning only): take the tasks not done yet off. */
function SickDay({ game, p, date }: { game: Game; p: Player; date: string }) {
  const d = p.days[date]
  const morning = localHour(p, game.now().toISOString()) < SICK_BY_HOUR
  if (!morning && !d?.sick) return null
  const left = PLAN_SIZES.map((_, k) => k).filter((k) => (d?.slots[k]?.status ?? 'none') !== 'full')
  const send = (off: number[]) => game.dispatch({ t: 'dayoff', id: eventId(), at: game.now().toISOString(), playerId: p.id, date, off, sick: off.length > 0 })
  const call = callForAid(game.state, p, game.now().toISOString())
  if (d?.sick) return (
    <p className="sabbath">🤒 Sick day: the tasks you hadn't done are off. Rest up: the village's morale won't mind, and your streak waits.
      {call ? <> The stores won't see the village through tonight, so your neighbours have been asked for {needsText(call)}. If nobody comes, it makes do: nobody leaves, and it takes half the knock.</> : ' The stores will see the village through tonight.'}
      {morning && <> <button className="btn" onClick={() => send([])}>Feeling better</button></>}</p>
  )
  if (!left.length) return null
  return (
    <div className="row" style={{ justifyContent: 'flex-end', margin: '4px 0' }}>
      <button className="btn" onClick={() => send(left)} title={`Before ${SICK_BY_HOUR}:00: take today's tasks off, so morale doesn't mind`}>🤒 I'm sick today</button>
    </div>
  )
}

export function TodayPanel({ game, p }: { game: Game; p: Player }) {
  const today = game.today(p.id)
  const [ahead, setAhead] = useState(0)
  const date = today
  const day = p.days[date]
  const slots = day?.slots ?? ['big', 'medium', 'medium', 'small', 'small', 'small'].map((size) => ({ size, status: 'none' as TaskStatus }))
  const set = (slot: number, status: TaskStatus) => {
    // a to-do filling the slot: its name is written in for the day, and it's worked on (done when ticked in full)
    const todo = game.todoAt(p.id, date, slot) ?? game.todos.find((t) => t.worked?.includes(date) && t.text === game.typedLabel(p.id, date, slot))
    if (todo) {
      if (!game.typedLabel(p.id, date, slot)) game.setLabel(p.id, date, slot, todo.text, true)
      void game.setTodos(game.todos.map((t) => (t.id === todo.id ? ticked(t, date, status) : t)))
    }
    return game.dispatch({ t: 'progress', id: eventId(), at: game.now().toISOString(), playerId: p.id, date, slot, status })
  }
  const [page, setPage] = useState<'repeats' | 'todos' | null>(null)
  const [menu, setMenu] = useState<number | null>(null)
  useBack(page !== null, () => setPage(null))
  // supervised players see their tasks; their parents/guardians set and check them off
  const editable = game.canEditTasks(p.id)
  const guardians = game.guardianNames(p.id)
  const mine = game.meta.localPlayers.includes(p.id)
  const rest = isSabbath(date)

  if (page === 'todos') return (
    <div>
      <PageHead title="To-do list" back="Today" onBack={() => setPage(null)} />
      <TodosPage game={game} today={today} />
    </div>
  )
  if (page === 'repeats') return (
    <div>
      <PageHead title="Recurring tasks" back="Today" onBack={() => setPage(null)} />
      <RepeatsPage game={game} today={today} />
    </div>
  )

  if (ahead !== 0) return (
    <div>
      <DayStrip game={game} p={p} today={today} ahead={ahead} setAhead={setAhead} />
      {ahead < 0
        ? <PastDay game={game} p={p} date={addDays(today, ahead)} editable={editable} />
        : <PlanDay game={game} p={p} date={addDays(today, ahead)} editable={editable} />}
    </div>
  )

  if (vacationDay(p, date)) return (
    <div>
      <DayStrip game={game} p={p} today={today} ahead={ahead} setAhead={setAhead} />
      <OnVacation p={p} when="Today" />
    </div>
  )
  const leaving = vacationOf(p, date)

  return (
    <div>
      <DayStrip game={game} p={p} today={today} ahead={ahead} setAhead={setAhead} />
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3 style={{ margin: 0 }}>Today · {rest ? 'Sabbath' : `${dayScore(day)}/100`}{!rest && offPoints(day) > 0 && <span className="muted" style={{ fontWeight: 'normal' }}> · 🌴 {slots.filter((x) => 'off' in x && x.off).length} off</span>}</h3>
        {!rest && <span className="muted">{mine ? 'Task names are private to you' : `Only ${p.name} and their family see these`}</span>}
      </div>
      {leaving && !rest && <p className="sabbath">🏖️ {leaving.until ? 'Welcome back!' : "You're off on vacation."} If you finish {REST_SCORE} points of today's tasks, tonight goes as usual; otherwise the village waits tonight too.</p>}
      {rest && <p className="sabbath">A day of rest: no tasks today, just your habits. The village rests too, and tonight counts like a frozen day.</p>}
      {mine && <GettingStarted game={game} p={p} />}
      <WinterNudge game={game} p={p} />
      {mine && !editable && (
        <p className="supervised">👪 Your tasks are set and checked off by {guardians.join(' & ') || 'your parent'}. Spend the actions you earn on the map!</p>
      )}
      {!rest && slots.map((s, i) => (<Fragment key={i}>
        <div className="slot">
          <span className={`size ${s.size}`}>{SIZE_LABEL[s.size as keyof typeof SIZE_LABEL]} {SIZE_POINTS[s.size as keyof typeof SIZE_POINTS]}</span>
          <LabelInput game={game} pid={p.id} date={date} slot={i} readOnly={!editable} onRepeat={editable ? () => setMenu(menu === i ? null : i) : undefined}
            placeholder={!editable ? '—' : s.size === 'big' ? 'The one big thing…' : s.size === 'medium' ? 'A medium task…' : 'A small task…'} />
          <div className="tri" role="group" aria-label="progress">
            {(['none', 'half', 'full'] as TaskStatus[]).map((st) => (
              <button key={st} className={`${st} ${s.status === st ? 'on' : ''}`} disabled={!editable} onClick={() => set(i, st)} title={st}>
                {st === 'none' ? '·' : st === 'half' ? '½' : '✓'}
              </button>
            ))}
          </div>
        </div>
        {menu === i && game.repeatAt(p.id, date, i) && <RepeatMenu game={game} r={game.repeatAt(p.id, date, i)!} date={date} onClose={() => setMenu(null)} onEdit={() => { setMenu(null); setPage('repeats') }} />}
      </Fragment>))}
      {mine && editable && !rest && (
        <div className="row" style={{ marginTop: 6 }}>
          <button className="btn mini" onClick={() => setPage('todos')}>📝 To-do list{game.todos.some((t) => !t.done) ? ` (${game.todos.filter((t) => !t.done).length})` : ''}…</button>
          <button className="btn mini" onClick={() => setPage('repeats')}>↻ Recurring{game.repeats.length ? ` (${game.repeats.length})` : ''}…</button>
        </div>
      )}

      <h3>Habits · slot {p.habits.length}/{p.habitSlots}</h3>
      <p className="muted" style={{ margin: '0 0 4px' }}>
        Perfect days: {p.perfectStreak}/{PERFECT_DAYS_PER_SLOT} to unlock slot {Math.min(MAX_HABIT_SLOTS, p.habitSlots + 1)}. Missing a day never loses a slot.
      </p>
      <Habits game={game} p={p} date={date} editable={editable} water={(h) => <WaterTracker game={game} p={p} habit={h} date={date} editable={editable} />} />

      <h3>This week</h3>
      <GoalCard game={game} p={p} date={date} editable={editable} />

      {!rest && !leaving && <>
      <h3><Icon name="freeze" size={16} /> Freezes</h3>
      <div className="row">
        <span className="muted">{p.freezes} left this week. A frozen day is shown to neighbours.</span>
        <button className="btn" disabled={!editable || p.freezes <= 0 || day?.frozen}
          onClick={() => game.dispatch({ t: 'freeze', id: eventId(), at: game.now().toISOString(), playerId: p.id, date })}>
          {day?.frozen ? 'Frozen ❄' : 'Freeze today'}
        </button>
      </div>
      </>}
    </div>
  )
}

const UNITS = ['cups', 'glasses', 'bottles', 'ml', 'L', 'oz']
/** Quick-add amounts that make sense for a unit. */
function quickAmounts(unit: string): number[] {
  const u = unit.toLowerCase()
  if (u === 'ml') return [250, 500]
  if (u === 'l' || u === 'litres' || u === 'liters') return [0.25, 0.5]
  if (u === 'oz' || u === 'fl oz') return [8, 16]
  return [1, 0.5]
}
const fmt = (n: number) => (Math.round(n * 100) / 100).toString()

/** Water habit as a tracker: a glass that fills toward the day's target,
 *  quick-add / custom amounts, and the last two weeks. Hitting the target
 *  ticks the habit (and brings the rain). */
/** `past`: a day already worked out, filled in later (amounts only go up). */
function WaterTracker({ game, p, habit, date, editable, past }: { game: Game; p: Player; habit: Habit; date: string; editable: boolean; past?: boolean }) {
  const goal = habit.goal
  const [setting, setSetting] = useState(!goal)
  const [target, setTarget] = useState(String(goal?.target ?? 8))
  const [unit, setUnit] = useState(goal?.unit ?? 'cups')
  const [custom, setCustom] = useState('')
  const [last, setLast] = useState<number | null>(null)
  const total = p.days[date]?.amounts?.[habit.id] ?? 0
  const pct = goal ? Math.min(100, (total / goal.target) * 100) : 0
  const done = !!goal && total + 1e-9 >= goal.target
  const at = () => game.now().toISOString()

  const add = async (amount: number) => {
    if (!amount) return
    await game.dispatch({ t: 'drink', id: eventId(), at: at(), playerId: p.id, date, habitId: habit.id, amount })
    setLast(amount)
  }
  const saveGoal = async () => {
    const t = Number(target)
    if (!(t > 0) || !unit.trim()) return
    await game.dispatch({ t: 'habitGoal', id: eventId(), at: at(), playerId: p.id, habitId: habit.id, target: t, unit: unit.trim() })
    setSetting(false)
  }
  const days = Array.from({ length: 14 }, (_, k) => addDays(date, k - 13))
  const hist = days.map((d) => ({ d, n: p.days[d]?.amounts?.[habit.id] ?? 0 }))
  const logged = hist.filter((x) => x.n > 0)
  const avg = logged.length ? logged.reduce((s, x) => s + x.n, 0) / logged.length : 0

  return (
    <div className="water">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <b>💧 {habit.name}</b>
        <span className="muted">Rain: +20% crops when you reach it</span>
      </div>
      {(setting || !goal) && editable ? (
        <form className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 6 }} onSubmit={(e) => { e.preventDefault(); saveGoal() }}>
          <span>Daily target</span>
          <input type="number" min="0" step="any" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} style={{ width: 80 }} />
          <input list="water-units" value={unit} maxLength={12} onChange={(e) => setUnit(e.target.value)} style={{ width: 90 }} />
          <datalist id="water-units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
          <button type="submit" className="btn primary" disabled={!(Number(target) > 0) || !unit.trim()}>Save</button>
          {goal && <button type="button" className="btn" onClick={() => setSetting(false)}>Cancel</button>}
        </form>
      ) : !goal ? (
        <p className="muted">No daily target set yet.</p>
      ) : (
        <>
          <div className="water-row">
            <div className={`glass ${done ? 'full' : ''}`} title={`${fmt(total)} of ${fmt(goal.target)} ${goal.unit}`}>
              <i style={{ height: `${pct}%` }} />
            </div>
            <div style={{ flex: 1 }}>
              <div className="water-total"><b>{fmt(total)}</b> / {fmt(goal.target)} {goal.unit} {done && <span className="done">✓ done!</span>}</div>
              {editable && (
                <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                  {quickAmounts(goal.unit).map((q) => <button key={q} className="btn" onClick={() => add(q)}>+{fmt(q)}</button>)}
                  <form className="row" style={{ gap: 4 }} onSubmit={(e) => { e.preventDefault(); const n = Number(custom); if (n) { add(n); setCustom('') } }}>
                    <input type="number" step="any" min={past ? 0 : undefined} inputMode="decimal" placeholder="amount" value={custom} onChange={(e) => setCustom(e.target.value)} style={{ width: 70 }} />
                    <button type="submit" className="btn" disabled={!Number(custom)}>Add</button>
                  </form>
                  {!past && last !== null && total > 0 && <button className="btn ghost" title="Undo the last entry" onClick={() => { add(-Math.min(last, total)); setLast(null) }}>↶ undo</button>}
                  {!past && <button className="btn ghost" onClick={() => setSetting(true)} title="Change your daily target">⚙︎</button>}
                </div>
              )}
            </div>
          </div>
          <div className="water-hist" aria-label="Last 14 days">
            {hist.map(({ d, n }) => (
              <span key={d} title={`${d}: ${fmt(n)} ${goal.unit}`} className={d === date ? 'today' : ''}>
                <i style={{ height: `${Math.min(100, (n / goal.target) * 100)}%` }} className={n + 1e-9 >= goal.target ? 'met' : ''} />
                <small>{'SMTWTFS'[weekday(d)]}</small>
              </span>
            ))}
          </div>
          <p className="muted" style={{ margin: '2px 0 0' }}>
            {(() => {
              const met = hist.filter((x) => x.n + 1e-9 >= goal.target).length
              return `Last 14 days: target met ${met === 1 ? 'once' : `${met} times`}${logged.length ? `, about ${fmt(avg)} ${goal.unit} a day on days you logged` : ''}.`
            })()}
          </p>
        </>
      )}
    </div>
  )
}

/** Task name box with a save indicator: … saving, ✓ saved, ! failed (retries on blur). */
function LabelInput({ game, pid, date, slot, placeholder, readOnly, onRepeat }: { game: Game; pid: string; date: string; slot: number; placeholder: string; readOnly?: boolean; onRepeat?: () => void }) {
  // a recurring task shows as the slot's name until something else is typed for the day
  const typed = game.typedLabel(pid, date, slot)
  const repeat = game.repeatAt(pid, date, slot)
  const todo = !typed && !repeat ? game.todoAt(pid, date, slot) : null
  const text = typed
  const st = game.labelStatus(pid, date, slot)
  const mark = readOnly ? '' : st === 'saving' ? '…' : st === 'error' ? '!' : st === 'saved' && text ? '✓' : ''
  const title = st === 'saving' ? 'Saving…' : st === 'error' ? 'Not saved: tap away to retry' : mark ? 'Saved' : undefined
  return (
    <span className="labelbox">
      <input placeholder={repeat ? `↻ ${repeat.text}` : todo ? `📝 ${todo.text}` : placeholder} className={(repeat || todo) && !typed ? 'from-repeat' : undefined} value={text} maxLength={200} readOnly={readOnly}
        onChange={(e) => game.setLabel(pid, date, slot, e.target.value)}
        onBlur={(e) => game.setLabel(pid, date, slot, e.target.value, true)} />
      {mark && <span className={`labelmark ${st}`} title={title} aria-label={title}>{mark}</span>}
      {repeat && !typed && !mark && onRepeat && <button type="button" className="labelmark repeat-btn" onClick={onRepeat} aria-label="Skip or move this recurring task" title="Skip or move it">↻</button>}
    </span>
  )
}

/** A day's short name (Mon, Tue…). One formatter for all of them: making one per call is slow, and the Party tab
 *  shows a week for every player. */
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' })
const shortDay = (d: string) => WEEKDAY.format(new Date(d + 'T12:00:00Z'))

export type VillagePage = 'advice' | 'goods' | 'livestock' | 'food' | 'workers' | 'defence' | 'tools' | 'roads' | 'trade'
const VILLAGE_PAGES: Record<VillagePage, string> = { advice: 'What to focus on', goods: 'Goods', livestock: 'Livestock', food: 'Food & winter', workers: 'Workers', defence: 'Defence', tools: 'Tools', roads: 'Roads', trade: 'Trade & neighbours' }

/** The Village tab: a summary and a row for each part of the village, each opening its own page. */
export function VillagePanel({ game, p, notify, start }: { game: Game; p: Player; notify: (s: string) => void; start?: VillagePage }) {
  const v = game.state.villages[p.villageId]
  const [page, setPage] = useState<VillagePage | null>(start ?? null)
  useBack(page !== null, () => setPage(null))
  // what's shown as 0 is used up (see shownStock)
  const goods = Object.entries(v.goods).filter(([g, n]) => shownStock(g as Good, n ?? 0) > 0) as [Good, number][]
  const outlook = cached(game, `outlook:${p.id}`, () => winterOutlook(game.state, game.world, p, game.now()))
  if (page) return (
    <div>
      <PageHead title={VILLAGE_PAGES[page]} back={v.name} onBack={() => setPage(null)} />
      {page === 'advice' && <><Focus game={game} p={p} /><OreHints v={v} /></>}
      {page === 'goods' && <Stores game={game} p={p} goods={goods} />}
      {page === 'livestock' && <Livestock game={game} p={p} />}
      {page === 'food' && <><WinterPrepCard game={game} p={p} o={outlook} /><Growth game={game} p={p} o={outlook} /></>}
      {page === 'workers' && <Workers game={game} p={p} />}
      {page === 'defence' && <Garrison game={game} p={p} />}
      {page === 'tools' && <Tools game={game} p={p} />}
      {page === 'roads' && <RoadPlanner game={game} p={p} />}
      {page === 'trade' && <>
        <Routes game={game} p={p} />
        <PeddlerForm game={game} p={p} />
        <WishesEditor game={game} p={p} />
        <button className="btn" style={{ marginTop: 8 }} onClick={async () => {
          const msg = await shareSpot(game, v, `Come settle near ${v.name} in Quex!`)
          if (msg) notify(msg)
        }}>🔗 Invite someone to settle nearby</button>
      </>}
    </div>
  )
  const kinds = new Map<string, number>()
  for (const [g] of goods) kinds.set(goodKind(g), (kinds.get(goodKind(g)) ?? 0) + 1)
  const short = shortfalls(v)
  const troops = troopsAt(game.state, v)
  const row = (id: VillagePage, status: React.ReactNode, warn = false) => (
    <button key={id} className={`hub-row ${warn ? 'warn' : ''}`} onClick={() => setPage(id)}>
      <span>{VILLAGE_PAGES[id]}</span><small className="muted">{status}</small><span className="chev">›</span>
    </button>
  )
  return (
    <div>
      <h3 style={{ marginTop: 0 }}>{v.name}</h3>
      <div className="row" style={{ gap: 14 }}>
        <span><Icon name="people" title="Villagers" /> {Math.floor(v.population)}/{popCap(v)}{v.away ? ` (${v.away} away)` : ''}</span>
        <span><Icon name="defence" title="Defence" /> {defence(v)}{troops ? ` +${troops}` : ''}</span>
        <span><Icon name="bread" title="Food stored, in rations (one a person a day)" /> {shown(foodStock(v), 0.01)}/{storageCap(v)}</span>
      </div>
      <div style={{ margin: '8px 0' }}>
        <span className="muted">Morale {v.morale}%: the buildings make ×{Math.round(v.morale) / 100}</span>
        <div className="bar"><i style={{ width: `${(v.morale / MORALE_MAX) * 100}%`, background: v.morale < GROW_MORALE ? 'var(--danger)' : undefined }} /></div>
      </div>
      {p.peddler && p.peddler.until >= game.today(p.id) && (
        <button className="hub-row good" onClick={() => setPage('trade')}><span>📞 A peddler is passing through</span><small className="muted">send a greeting, free</small><span className="chev">›</span></button>
      )}
      <div className="hub">
        {row('advice', short.length ? `light on ${short.slice(0, 2).map((f) => NEED_NAME[f.need]).join(', ')}` : 'nothing pressing', short.length > 0)}
        {row('food', `winter: ${outlook.fed ? 'fed' : 'hungry'} (forecast)`, !outlook.fed)}
        {row('goods', goods.length ? (['food', 'raw', 'made', 'treasure'] as const).filter((k) => kinds.get(k)).map((k) => `${kinds.get(k)} ${GOOD_KIND_LABEL[k].toLowerCase()}`).join(' · ') : 'nothing in store')}
        {row('livestock', livestockLine(v))}
        {row('workers', `${people(v)} at home${v.jobs ? ' · by hand' : ''}`)}
        {row('defence', `${defence(v)}${troops ? ` + ${troops} troops` : ''}`)}
        {row('tools', 'what your workers work with')}
        {row('roads', v.roadPlan?.length ? `${v.roadPlan.length} hex${v.roadPlan.length === 1 ? '' : 'es'} planned` : 'no road planned')}
        {row('trade', `${v.routes?.length ? `${v.routes.length} weekly caravan${v.routes.length === 1 ? '' : 's'} · ` : ''}${v.wants?.length ?? 0} wanted · ${v.surplus?.length ?? 0} to spare`)}
      </div>
      <LastNightButton v={v} />
    </div>
  )
}

/** The Livestock row: what the village keeps. */
function livestockLine(v: Village) {
  const n = [[sheepOf(v), 'sheep'], [oxenOf(v), 'oxen'], [donkeysOf(v), 'donkeys']].filter(([k]) => (k as number) > 0).map(([k, w]) => `${k} ${w}`)
  return n.length ? n.join(' · ') : 'none yet: buy from the herders'
}

/** Abandon the village and start over (under More). */
export function StartOver({ game, p, onAbandon }: { game: Game; p: Player; onAbandon: () => void }) {
  const v = game.state.villages[p.villageId]
  const [confirm, setConfirm] = useState(false)
  return (
    <div>
      {!confirm ? (
        <>
          <p className="muted" style={{ marginTop: 0 }}>Wrong spot? You can abandon this village and settle somewhere new. Your habits, buildings, goods and streaks are lost; the map stays explored.</p>
          <button className="btn" onClick={() => setConfirm(true)}>Abandon village…</button>
        </>
      ) : (
        <>
          <p style={{ marginTop: 0 }}><b>Abandon {v.name}?</b> All progress resets. This can't be undone.</p>
          <div className="row">
            <button className="btn" onClick={() => setConfirm(false)}>Keep it</button>
            <button className="btn danger" onClick={onAbandon}>Abandon and start over</button>
          </div>
        </>
      )}
    </div>
  )
}

/** The last seven days (today on the right): a bar per day for the score, ❄ for a frozen day. */
function WeekHistory({ game, o }: { game: Game; o: Player }) {
  const today = game.today(o.id)
  const days = Array.from({ length: 7 }, (_, k) => addDays(today, k - 6))
  const scores = days.map((d) => ({ d, rec: o.days[d], score: dayScore(o.days[d]), rest: isSabbath(d) }))
  const past = scores.slice(0, 6).filter((x) => x.rec && !x.rest)
  const avg = past.length ? Math.round(past.reduce((a, x) => a + (x.rec!.frozen ? Math.max(60, x.score) : x.score), 0) / past.length) : null
  return (
    <span className="week" title={avg === null ? 'No days yet' : `Average over the last ${past.length} day${past.length === 1 ? '' : 's'}: ${avg}/100`}>
      {scores.map(({ d, rec, score, rest }, k) => {
        const name = shortDay(d)
        if (rest) return (
          <span key={d} className={`wday ${k === 6 ? 'today' : ''}`} title={`${name}: Sabbath, a day of rest`}>
            <i className="rest" style={{ height: 22 }} />
            <small>{name.slice(0, 1)}</small>
          </span>
        )
        return (
          <span key={d} className={`wday ${k === 6 ? 'today' : ''}`} title={`${name}: ${rec ? (rec.frozen ? 'frozen' : `${score}/100`) : 'no check-in'}`}>
            <i className={rec?.frozen ? 'frozen' : score >= 100 ? 'perfect' : ''} style={{ height: Math.round(rec?.frozen ? 22 : Math.max((score / 100) * 22, rec ? 2 : 0)) }} />
            <small>{name.slice(0, 1)}</small>
          </span>
        )
      })}
      {avg !== null && <small className="avg">{avg} avg</small>}
    </span>
  )
}

export function PartyPanel({ game, p, onAddFriend, onManage }: { game: Game; p: Player; onAddFriend: () => void; onManage: (pid: string) => void }) {
  const players = Object.values(game.state.players)
  return (
    <div>
      <h3 style={{ marginTop: 0 }}>Your party</h3>
      <p className="muted" style={{ marginTop: 0 }}>Neighbours see <i>whether</i> you finished tasks and habits, never <i>what</i> they were.</p>
      <WishMatches game={game} p={p} />
      {players.map((o) => {
        const d = o.days[game.today(o.id)]
        const v = game.state.villages[o.villageId]
        const local = game.meta.localPlayers.includes(o.id)
        return (
          <div key={o.id} style={{ padding: '6px 0', borderBottom: '1px dashed var(--paper-2)' }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b>{o.name}{o.id === p.id ? ' (you)' : ''}{onVacation(o) && <span title="On vacation: their village waits for them"> 🏖️</span>}{game.isSupervised(o.id) && <span className="muted" title={`Looked after by ${game.guardianNames(o.id).join(' & ')}`}> 👪</span>}</b>
              <span className="muted">{v?.name} · habits {o.habits.length}/{o.habitSlots}</span>
            </div>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="pips">
                {(d?.slots ?? []).map((s, i) => <span key={i} className={`pip ${s.status} ${d?.frozen ? 'frozen' : ''} ${s.off ? 'off' : ''}`} title={s.off ? `${s.size}: planned off` : s.size} />)}
                {!d && <span className="muted">no check-in yet today</span>}
              </span>
              <WeekHistory game={game} o={o} />
              {local && o.id !== p.id && (
                <button className="btn" onClick={() => { game.meta.activePlayer = o.id; game.saveMeta() }}>Play as</button>
              )}
              {game.isGuardianOf(o.id) && (
                <button className="btn primary" onClick={() => onManage(o.id)}>Set & check tasks</button>
              )}
            </div>
            {!local && (game.isGuardianOf(o.id) || game.isAdmin()) && <VacationFor game={game} o={o} />}
            <AidCall game={game} p={p} o={o} />
            {v && <WishesLine them={v} you={game.state.villages[p.villageId] ?? null} />}
          </div>
        )
      })}
      {!supabaseEnabled && (
        // offline builds only (local dev and e2e tests): never on the live, shared world
        <>
          <h3>Testing</h3>
          <div className="row">
            <button className="btn" onClick={onAddFriend}>+ Local friend (hot-seat)</button>
            <button className="btn" onClick={async () => { game.meta.dayOffset++; game.saveMeta(); await game.catchUp() }}>Skip to tomorrow ⏭</button>
          </div>
          <p className="muted">Day offset: {game.meta.dayOffset}. Hot-seat players share this device so you can try co-op offline.</p>
        </>
      )}
    </div>
  )
}

/** When a log line happened, on this device's clock: "Nov 24, 3:40 PM". */
export const logWhen = (at: string) =>
  new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Who a log line is about, unless the line already says (it names them or their village). */
export function logWho(s: Game['state'], playerId: string | null, text: string): string | null {
  const o = playerId ? s.players[playerId] : null
  if (!o) return null
  const v = s.villages[o.villageId]
  if (text.includes(o.name) || (v && text.includes(v.name))) return null
  return o.name
}

const an = (x: string) => `${/^[aeiou]/i.test(x) ? 'an' : 'a'} ${x}`
/** Log lines saved before they named who did what (2026-11-26), turned round to say so: "Abigail laid a dirt road." */
const OLD_LINES: [RegExp, (n: string, m: RegExpMatchArray) => string][] = [
  [/^A dirt road was laid\.$/, (n) => `${n} laid a dirt road.`],
  [/^A paved road was laid\.$/, (n) => `${n} laid a paved road.`],
  [/^A stretch of road was paved with stone\.$/, (n) => `${n} paved a stretch of road with stone.`],
  [/^A (stone )?bridge was built over the river\.$/, (n, m) => `${n} built a ${m[1] ?? ''}bridge over the river.`],
  [/^Cobblestone was laid: (.*)$/, (n, m) => `${n} laid cobblestone: ${m[1]}`],
  [/^A (.+) went up in the city: (.*)$/, (n, m) => `${n} built ${an(m[1])} in the city: ${m[2]}`],
  [/^A cottage was pulled down and a town house raised in its place: (.*)$/, (n, m) => `${n} pulled down a cottage and raised a town house in its place: ${m[1]}`],
  [/^(.+) completed!$/, (n, m) => `${n} built ${an(m[1].toLowerCase())}!`],
  [/^(.+) half-built\.$/, (n, m) => `${n} half-built ${an(m[1].toLowerCase())}.`],
  [/^(.+) pulled down: (.*)$/, (n, m) => `${n} pulled down the ${m[1].toLowerCase()}: ${m[2]}`],
  [/^A caravan of (\d+) set off for (.+)$/, (n, m) => `${n} sent a caravan of ${m[1]} to ${m[2]}`],
  [/^Gathered (.*)$/, (n, m) => `${n} gathered ${m[1]}`],
  [/^Cleared the trees: \+([\d.]+) timber\. (.*)$/, (n, m) => `${n} cleared the trees for ${m[1]} timber. ${m[2]}`],
  [/^Trees felled: \+([\d.]+) timber\. (.*)$/, (n, m) => `${n} felled the trees for ${m[1]} timber. ${m[2]}`],
  [/^Cut wood: \+([\d.]+) timber\. (.*)$/, (n, m) => `${n} cut ${m[1]} timber. ${m[2]}`],
  [/^Cut peat: \+([\d.]+)\. (.*)$/, (n, m) => `${n} cut ${m[1]} peat. ${m[2].replace(' behind you', ' behind')}`],
  [/^Cleared (\d.*)$/, (n, m) => `${n} cleared ${m[1]}`],
  [/^Dug (.*)$/, (n, m) => `${n} dug ${m[1]}`],
  [/^(Two s|S)aplings planted\. (.*)$/, (n, m) => `${n} planted ${m[1] === 'S' ? '' : 'two '}saplings. ${m[2]}`],
  [/^A well was dug: (.*)$/, (n, m) => `${n} dug a well: ${m[1]}`],
  [/^An outpost was founded\.$/, (n) => `${n} founded an outpost.`],
  [/^A small camp was pitched\.$/, (n) => `${n} pitched a small camp.`],
  [/^An extra shift at the (.+?): (.*)$/, (n, m) => `${n} worked an extra shift at the ${m[1]}: ${m[2]}`],
  [/^Scouts mapped new land\.$/, (n) => `${n} scouted new land.`],
  [/^Scouts spotted (.+) nearby!$/, (n, m) => `${n} sent scouts out, and they spotted ${m[1]} nearby!`],
  [/^The road team (.*)$/, (n, m) => `${n}'s road team ${m[1]}`],
]

/** A log line as shown: names filled in, and an old line that didn't say who turned round to say it. */
export function logLine(s: Game['state'], playerId: string | null, raw: string): string {
  const text = logText(s, raw)
  const name = logWho(s, playerId, text)
  if (!name) return text
  for (const [re, f] of OLD_LINES) { const m = text.match(re); if (m) return f(name, m) }
  return `${name}: ${text}`
}

/** A line saying a player founded their village (the log keeps who, so this works for villages founded before welcomes). */
const isFounding = (text: string) => text.includes('} founded a ')

/** The world's story: what each player did and when, with a welcome to send to anyone new. */
export function LogPanel({ game, p, onWelcome }: { game: Game; p: Player; onWelcome?: (villageId: string) => void }) {
  const s = game.state
  const entries = s.log.filter((e) => !e.text.startsWith('(ignored') && (e.playerId === p.id || e.kind !== 'info')).slice(-60).reverse()
  const mine = s.villages[p.villageId]
  const now = game.now().toISOString()
  return (
    <div className="log">
      {entries.length ? entries.map((e, i) => {
        const text = logLine(s, e.playerId, e.text)
        const founder = isFounding(e.text) && e.playerId ? s.players[e.playerId] : null
        const theirs = founder ? s.villages[founder.villageId] : null
        const greet = !!(theirs && mine && founder!.id !== p.id && welcomeOpen(s, mine, theirs, now))
        return (
          <p key={i} className={e.kind}>
            <span className="muted">{logWhen(e.at)} · </span>{text}
            {founder && founder.id !== p.id && <span className="new-player"> New player!</span>}
            {greet && onWelcome && (
              <>
                {' '}<button className="btn small" onClick={() => onWelcome(theirs!.id)}
                  title={`No action needed, for their first ${WELCOME_DAYS} days`}>Send a welcoming caravan</button>
              </>
            )}
            {founder && founder.id !== p.id && !greet && mine?.greeted?.includes(theirs?.id ?? '') && <span className="muted"> (you welcomed them)</span>}
          </p>
        )
      }) : <p className="muted">Nothing has happened yet.</p>}
    </div>
  )
}

const DAY_STATUS = /^\(ignored|^Night falls|^❄️ Winter rest|perfect week|used a freeze/

/** What a visitor sees: who plays here and what's been happening (read-only), but not how anyone's day went. */
export function GuestPanel({ game }: { game: Game }) {
  const [tab, setTab] = useState<'party' | 'log'>('party')
  const [collapsed, setCollapsed] = useState(false)
  const players = Object.values(game.state.players)
  // players' days (scores, freezes, streaks) stay between players: visitors see the village story only
  const entries = game.state.log.filter((e) => e.kind !== 'info' && !DAY_STATUS.test(e.text)).slice(-60).reverse()
  return (
    <div className={`sheet ${collapsed ? 'collapsed' : ''}`}>
      <div className="tabs">
        {(['party', 'log'] as const).map((t) => (
          <button key={t} className={`tab ${tab === t && !collapsed ? 'on' : ''}`}
            onClick={() => { if (tab === t) setCollapsed(!collapsed); else { setTab(t); setCollapsed(false) } }}>
            {t === 'party' ? 'Players' : 'Log'}
          </button>
        ))}
      </div>
      <div className="sheet-body">
        {tab === 'party' ? (
          <div>
            {game.meta.worldSeed === FAMILY_WORLD
              ? <p style={{ marginTop: 0 }}>You're looking around the world where friends and family are playtesting Quex. <a href={worldUrl(SANDBOX_WORLD)}>Try it yourself in the sandbox →</a></p>
              : <p className="muted" style={{ marginTop: 0 }}>You're looking around a public world.</p>}
            {players.map((o) => {
              const v = game.state.villages[o.villageId]
              return (
                <div key={o.id} style={{ padding: '6px 0', borderBottom: '1px dashed var(--paper-2)' }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <b>{o.name}</b>
                    <span className="muted">{v.name}</span>
                  </div>
                  <span className="muted">{Math.floor(v.population)} villagers · {v.buildings.length} {v.buildings.length === 1 ? 'building' : 'buildings'}</span>
                </div>
              )
            })}
            {!players.length && <p className="muted">Nobody has settled here yet.</p>}
          </div>
        ) : (
          <div className="log">
            {entries.length ? entries.map((e, i) => (
              <p key={i} className={e.kind}>
                <span className="muted">{logWhen(e.at)} · </span>{logLine(game.state, e.playerId, e.text)}
              </p>
            )) : <p className="muted">Nothing has happened yet.</p>}
          </div>
        )}
      </div>
    </div>
  )
}

const whenWinter = (days: number) =>
  days === 0 ? "It's winter today: nothing grows, and the village lives off its stores tonight."
    : days === 1 ? 'Winter is tomorrow (Saturday).'
    : `Winter is on Saturday, in ${days} days.`

/** A line on the Today tab from Wednesday on: how winter prep stands, and that today's tasks help. */
function WinterNudge({ game, p }: { game: Game; p: Player }) {
  const v = game.state.villages[p.villageId]
  if (!v) return null
  const date = game.today(p.id)
  const w = winterPrep(v, date, dayScore(p.days[date]))
  if (w.days > 3) return null
  const left = w.items.filter((x) => !x.ok).length
  return (
    <p className="winter-nudge">
      ❄️ {whenWinter(w.days)} {left ? `${left} thing${left === 1 ? '' : 's'} left to prepare: see the winter checklist in the Village tab.` : 'Your village is ready for it.'}
      {w.days > 0 && w.tonight.full > 0.05 && ` A full day makes about ${Math.round(w.tonight.full * 10) / 10} food that keeps tonight.`}
    </p>
  )
}

/** The winter prep checklist: what's ready, what isn't, and which tasks fix it. */
type Outlook = ReturnType<typeof winterOutlook>

/** The winter outlook in a line: what the stores should hold going into Saturday, with the harvest still to reap. */
function outlookLine(o: Outlook) {
  if (o.days.length < 2) return null
  const into = o.days[o.days.length - 2]
  return <> If you keep on as you are, about <b>{Math.round(into.store)} rations</b> ({Math.round(into.keeps)} that keep) going into Saturday{o.harvest > 0 ? `, ${Math.round(o.harvest)} of them still to reap from the fields` : ''}: {o.fed ? <span className="deal-yes">enough for the winter night ({o.need})</span> : <span className="deal-no">short of the {o.need} the winter night needs</span>}.</>
}

function WinterPrepCard({ game, p, o }: { game: Game; p: Player; o: Outlook }) {
  const v = game.state.villages[p.villageId]
  const date = game.today(p.id)
  const w = winterPrep(v, date, dayScore(p.days[date]))
  const ready = w.items.every((x) => x.ok)
  const [open, setOpen] = useState(w.days <= 3 && !ready)
  return (
    <details className="winter" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>❄️ Winter prep {ready ? '· ready' : `· ${w.items.filter((x) => !x.ok).length} to do`}</summary>
      <p className="muted" style={{ marginTop: 4 }}>{whenWinter(w.days)}{outlookLine(o)}</p>
      <ul className="checklist">
        {w.items.map((it) => (
          <li key={it.id} className={it.ok ? 'ok' : ''}>
            <span className="tick" aria-hidden>{it.ok ? '✓' : '○'}</span>
            <div>
              <b>{it.title}</b>
              <div>{it.status}</div>
              {!it.ok && <div className="muted">{it.impact}</div>}
              {it.todo.map((t, k) => (
                <div key={k} className="todo"><span className={`size ${t.size}`}>{SIZE_LABEL[t.size]}</span> {t.text}</div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </details>
  )
}

/** Ore in store, and what it takes to work it into metal. */
function OreHints({ v }: { v: Village }) {
  const ores = (Object.keys(ORES) as Good[]).filter((g) => (v.goods[g] ?? 0) >= 0.5)
  if (!ores.length) return null
  return (
    <div className="ore-hints">
      <h4 style={{ margin: '8px 0 2px' }}>Working your ore</h4>
      {ores.map((g) => {
        const h = oreHint(v, g)!
        return (
          <p key={g} className="muted" style={{ margin: '2px 0' }}>
            <Icon name={g} /> <b>{GOOD_LABEL[g]}</b>: {h.text}.{' '}
            {h.missing.length ? <span className="deal-no">Build a {h.missing.map((id) => BUILDINGS[id].name).join(' and a ')}.</span> : (v.goods.charcoal ?? 0) < (ORES[g]!.fuel) ? <span className="deal-no">Needs charcoal.</span> : <span className="deal-yes">Being worked each night.</span>}
            <br /><small>{ORES[g]!.note}</small>
          </p>
        )
      })}
    </div>
  )
}

/** Troops at this village's palisade (to take in, or send home), and its own troops away at others'. */
function Garrison({ game, p }: { game: Game; p: Player }) {
  const s = game.state
  const v = s.villages[p.villageId]
  const here = garrison(s, v)
  const mine = away(s, v)
  // sending troops away can't be undone (only their own village can send them again): it always asks first,
  // so a stray tap while scrolling does nothing
  const [asking, setAsking] = useState<string | null>(null)
  if (!here.length && !mine.length && !palisades(v)) return null
  const name = (id: string) => s.villages[id]?.name ?? 'afar'
  const decide = (detachment: string, accept: boolean) =>
    game.dispatch({ t: 'garrison', id: eventId(), at: game.now().toISOString(), playerId: p.id, detachment, accept })
  const ask = here.find((d) => d.id === asking)
  return (
    <div className="garrison">
      {ask && (
        <Confirm
          title={ask.status === 'waiting' ? `Turn back the ${ask.troops} troops from ${name(ask.from)}?` : `Send the ${ask.troops} troops from ${name(ask.from)} home?`}
          spends={[ask.status === 'waiting' ? `${ask.troops} troops waiting at your gate` : `${ask.troops} troops off your walls`]}
          gets={[`They walk home to ${name(ask.from)} with their gear and what's left of their food`]}
          warn={`This can't be undone: only ${name(ask.from)} can send them again.`}
          yes={ask.status === 'waiting' ? 'Turn them back' : 'Send them home'}
          no="Keep them"
          onYes={() => { decide(ask.id, false); setAsking(null) }}
          onNo={() => setAsking(null)}
        />
      )}
      <h4 style={{ margin: '8px 0 2px' }}>The palisade</h4>
      {palisades(v) > 0 && !here.length && <p className="muted" style={{ margin: '2px 0' }}>No neighbours' troops on your walls. Friends can send some (with food), to guard you and march on your expeditions.</p>}
      {here.map((d) => (
        <div key={d.id} className="garrison-row">
          <span>
            <b>{d.troops} from {name(d.from)}</b>{' '}
            <span className="muted">
              {Object.keys(d.gear).length ? `with ${fmtGoods(d.gear)} · ` : ''}food for {nightsOf(d)} night{nightsOf(d) === 1 ? '' : 's'}
              {d.status === 'waiting' ? ' · waiting at the gate' : ' · on your walls'}
            </span>
          </span>
          <span className="row" style={{ gap: 4 }}>
            {d.status === 'waiting' && <button className="btn primary" onClick={() => decide(d.id, true)}>Take them in</button>}
            <button className="btn" onClick={() => setAsking(d.id)}>{d.status === 'waiting' ? 'Turn back…' : 'Send home…'}</button>
          </span>
        </div>
      ))}
      {mine.map(({ host, d }) => (
        <p key={d.id} className="muted" style={{ margin: '2px 0' }}>
          {d.troops} of your people are {d.status === 'waiting' ? 'waiting at the gate of' : 'on the walls of'} {name(host)}, with food for {nightsOf(d)} night{nightsOf(d) === 1 ? '' : 's'}.
        </p>
      ))}
    </div>
  )
}

/** The village's goods, each with what tonight will add or take (made, used, eaten, spoiled). */
function Stores({ game, p, goods }: { game: Game; p: Player; goods: [Good, number][] }) {
  const t = cached(game, `tonight:${p.id}`, () => tonight(game.state, game.world, p, game.now()))
  const net = new Map(t.rows.map((r) => [r.good, r]))
  // goods tonight will make that aren't in store yet
  const coming = t.rows.filter((r) => r.have <= 0.05 && r.net[1] > 0).map((r) => [r.good, 0] as [Good, number])
  const fmt = (x: number, _g: Good) => { const y = shown(x, 0.01); return `${y > 0 ? '+' : y < 0 ? '−' : ''}${Math.abs(y)}` }
  const change = (g: Good) => {
    const r = net.get(g)
    if (!r) return null
    const [lo, hi] = r.net
    if (Math.abs(lo) < 0.05 && Math.abs(hi) < 0.05) return null
    const k = rationsOf(g, 1)
    const text = lo === hi ? fmt(lo * k, g) : `${fmt(lo * k, g)} to ${fmt(hi * k, g)}`
    return <small className={hi > 0 ? 'up' : 'down'}>{text}</small>
  }
  const all = [...goods, ...coming]
  const [open, setOpen] = useState<Good | null>(null)
  return (
    <>
      <Load game={game} p={p} />
      <p className="muted" style={{ margin: '0 0 6px' }}>
        Bulk goods are counted in wagon loads (1,000 lb). Food is counted in rations, one person's food for a day (2 lb of grain; other foods weigh what they weigh). Prices are in copper (10 copper to a silver). Tonight, at today's score ({t.score}/100): what your buildings make and use, what the village eats, and what spoils.
        {t.hungry && <span className="deal-no"> Not enough food for tonight!</span>}
      </p>
      {all.length ? (['food', 'raw', 'made', 'treasure'] as const).map((k) => {
        const here = all.filter(([g]) => goodKind(g) === k).sort((a, b) => GOOD_LABEL[a[0]].localeCompare(GOOD_LABEL[b[0]]))
        if (!here.length) return null
        return (
          <div key={k}>
            <h4 className="goods-kind">{GOOD_KIND_LABEL[k]}{k === 'treasure' && <small className="muted"> · trophies and trinkets: keep them, or trade them to merchants</small>}</h4>
            <div className="goods">{here.map(([g, n]) => (
              <button key={g} className="good" title="How tonight's number comes about" onClick={() => setOpen(g)}><Icon name={g} title={GOOD_LABEL[g]} /> <span>{GOOD_LABEL[g]}<br /><b>{shownStock(g, n)}</b>{FOOD[g] ? <small className="muted"> rations</small> : isBulk(g) && <small className="muted"> loads</small>} {change(g)}<br /><small className="muted">{unitText(g)}</small></span></button>
            ))}</div>
          </div>
        )
      }) : <p className="muted">Nothing in store.</p>}
      {open && <Breakdown good={open} sources={t.sources} net={net.get(open)?.net ?? [0, 0]} score={t.score} onClose={() => setOpen(null)} />}
    </>
  )
}

/** Tap a good: where tonight's change comes from, building by building, with every step that scales it
 *  (the day's score, morale, workers, water, salt...), then what the village eats and what spoils. */
function Breakdown({ good, sources, net, score, onClose }: { good: Good; sources: Source[]; net: [number, number]; score: number; onClose: () => void }) {
  useBack(true, onClose)
  const k = rationsOf(good, 1)
  const unit = FOOD[good] ? 'rations' : isBulk(good) ? 'loads' : ''
  // tonight's changes, in hundredths like the stores
  const fmt = (x: number) => { const y = shown(x * k, stepFor(good)); return `${y > 0 ? '+' : y < 0 ? '−' : ''}${Math.abs(y)}` }
  const lines = sources.filter((s) => s.delta[good] || s.makes?.includes(good))
  return createPortal(
    <div className="modal fixed" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="card breakdown">
        <h2><Icon name={good} title={GOOD_LABEL[good]} /> {GOOD_LABEL[good]} tonight</h2>
        <p className="muted">If the day ended now, at today's score ({score}/100).{unit && ` In ${unit}.`}</p>
        {lines.length ? lines.map((s, n) => (
          <div key={n} className="src">
            <div className="row src-head"><b>{s.label}</b><b className={(s.delta[good] ?? 0) > 0 ? 'up' : (s.delta[good] ?? 0) < 0 ? 'down' : 'muted'}>{s.delta[good] ? fmt(s.delta[good]!) : 'none'}</b></div>
            {s.factors.map((f, j) => <div key={j} className="row factor"><span>{f.label}</span><span>{f.value}</span></div>)}
          </div>
        )) : <p className="muted">Nothing makes or uses any tonight.</p>}
        <div className="row src-head total"><b>Tonight</b><b>{net[0] === net[1] ? fmt(net[0]) : `${fmt(net[0])} to ${fmt(net[1])}`}</b></div>
        <button className="btn" onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body,
  )
}

/** Who works where: the village can decide, or the player assigns people by hand. */
function Workers({ game, p }: { game: Game; p: Player }) {
  const v = game.state.villages[p.villageId]
  const season = weekSeason(game.today(p.id))
  const j = jobs(v, season)
  const auto = v.autoJobs !== false
  // taking the work over by hand: a reminder of what the year asks of the fields first
  const [asking, setAsking] = useState(false)
  const home = hands(v)
  const busy = Object.values(j).reduce((a, n) => a + n, 0)
  const [step, stepChips] = useStep(Math.floor(v.population))
  const set = (id: string, d: number) => {
    const next = { ...j, [id]: Math.max(0, (j[id] ?? 0) + d) }
    void game.dispatch({ t: 'jobs', id: eventId(), at: game.now().toISOString(), playerId: p.id, auto: false, jobs: next })
  }
  const switchTo = (manual: boolean) => void game.dispatch({ t: 'jobs', id: eventId(), at: game.now().toISOString(), playerId: p.id, auto: !manual, ...(manual ? { jobs: j } : {}) })
  const toggle = () => { if (auto) setAsking(true); else switchTo(false) }
  const staffed = v.buildings.filter((b) => b.progress >= 1 && needOf(b, season) > 0)
  const idle = v.buildings.filter((b) => b.progress >= 1 && needOf(b) > 0 && needOf(b, season) === 0)
  const other = v.buildings.filter((b) => b.progress < 1 || needOf(b) === 0)
  // a nomad camp can work other camps' buildings within reach, as far as their crews have room
  const shared = sharedFor(v).filter((b) => needOf(b, season) > 0)
  const whose = (b: (typeof shared)[number]) => { const o = builderOf(v, b); return o ? game.state.players[o.playerId]?.name ?? o.name : '' }
  const lines = useTonight(game, p)
  const row = (id: string, name: string, n: number, max: number, note?: string) => (
    <div key={id} className="row worker-row">
      <span>{name} {note && <span className="muted">· {note}</span>}{tonightText(lines.get(id)?.delta) && <><br /><small className="muted">🌙 {tonightText(lines.get(id)?.delta)}</small></>}</span>
      <span className="row stepper">
        <button className="btn icon" disabled={auto || n <= 0} onClick={() => set(id, -Math.min(step, n))}>−</button>
        <b className={`qty ${n < max ? 'short' : ''}`}>{n}/{max}</b>
        <button className="btn icon" disabled={auto || n >= max || busy >= home} onClick={() => set(id, Math.min(step, max - n, home - busy))}>+</button>
      </span>
    </div>
  )
  return (
    <>
      <h3 style={{ marginBottom: 2 }}>Workers</h3>
      <p className="muted" style={{ margin: '0 0 4px' }}>
        {home} people at home{v.away ? ` (and ${v.away} away, with a caravan or on a neighbour's walls)` : ''}: {busy} working, {spare(v, season)} free. A building with half its workers makes half as much. {SEASON_ICON[season]} It is {season}.
      </p>
      <label className="row" style={{ gap: 6, margin: '4px 0' }}>
        <input type="checkbox" checked={auto} onChange={toggle} /> Let the village manage its workers <span className="muted">(food buildings first, then the rest; with the stores full, only enough on food to feed everyone)</span>
      </label>
      {!auto && <div className="row" style={{ gap: 6, margin: '4px 0' }}><span className="muted">Move by</span> {stepChips}</div>}
      {auto && storesFull(v) && <p className="muted" style={{ margin: '2px 0' }}>🌾 The stores are full, so the village has moved hands off food (more would only rot) onto other work.</p>}
      {((v.goods.grain ?? 0) > 0 || (j[QUERNS] ?? 0) > 0) && (() => {
        // grinding at home: as many as you like; a load of grain each (two with a quern), the rest keeps as flour
        const want = grindWanted(v)
        const need = grindersFor(v, want)
        const pot = pottageTonight(v, season)
        return <>
          {row(QUERNS, 'At the querns', j[QUERNS] ?? 0, Math.max(need, (j[QUERNS] ?? 0) + home - busy), `grinding grain at home, ${GRIND_LOAD} load each${usableTools(v.goods.quern) ? `, 2 with a quern (${Math.floor(v.goods.quern ?? 0)})` : ''}`)}
          {pot > 0.01 && <p className="deal-no" style={{ margin: '2px 0' }}>Not enough ground for tonight: {Math.round(pot * 100)}% of the meal will be grain boiled whole (morale −{Math.round(POTTAGE_MORALE * pot)}). {need > 0 ? `${need} at the querns would grind it all.` : ''}</p>}
        </>
      })()}
      {staffed.map((b) => row(b.id, BUILDINGS[b.type].name, j[b.id] ?? 0, needOf(b, season), BUILDINGS[b.type].harvest ? (season === 'spring' ? 'sowing' : 'harvest') : undefined))}
      {shared.map((b) => row(b.id, BUILDINGS[b.type].name, j[b.id] ?? 0, Math.max(j[b.id] ?? 0, roomIn(v, b, season)), `🤝 ${whose(b)}'s, shared`))}
      {idle.length > 0 && (
        <p className="muted" style={{ margin: '4px 0 0' }}>
          Nothing to do this {season}: {idle.map((b) => BUILDINGS[b.type].name).join(', ')}.
        </p>
      )}
      {asking && (
        <div className="confirm-scrim" role="dialog" aria-modal="true" aria-label="Assigning workers by hand">
          <div className="card confirm">
            <h2>Assigning workers by hand</h2>
            <p style={{ margin: '4px 0' }}>With the village managing its workers, the fields are sown and reaped for you. By hand, it is on you:</p>
            <ul>
              <li>🌱 <b>Spring (Sunday, Monday):</b> put people on the fields to <b>sow</b>. Half a crew does it: about a quarter of the village if grain is your main food.</li>
              <li>🍂 <b>Autumn (Thursday, Friday):</b> put a full crew on the fields to <b>reap</b>: about half the village if grain is your only food. A field that wasn't sown still gives a quarter.</li>
              <li>☀️ <b>Summer:</b> the fields need no one, so move people to other work.</li>
            </ul>
            <p className="muted" style={{ margin: '4px 0' }}>The Workers list shows what each building needs this season. Anyone away with a caravan or on a neighbour's walls can't sow or reap.</p>
            <div className="confirm-buttons">
              <button className="btn" onClick={() => setAsking(false)} autoFocus>Keep it automatic</button>
              <button className="btn primary" onClick={() => { setAsking(false); switchTo(true) }}>Assign by hand</button>
            </div>
          </div>
        </div>
      )}
      {other.length > 0 && (
        <p className="muted" style={{ margin: '4px 0 0' }}>
          Also: {other.map((b) => `${BUILDINGS[b.type].name}${b.progress < 1 ? ` (${Math.round(b.progress * 100)}% built)` : ''}`).join(', ')}.
        </p>
      )}
      {!v.buildings.length && <p className="muted">Tap a hex in your territory (yellow border) and finish a medium task to build.</p>}
    </>
  )
}

/** The road planner: dirt roads are dug by a team of villagers, hex by hex in the order planned. Costs no
 *  actions or goods, only the team's time (ROAD_TEAM people lay a hex a day). Stone roads still take a small
 *  action and stone each (tap a road hex). */
function RoadPlanner({ game, p }: { game: Game; p: Player }) {
  const v = game.state.villages[p.villageId]
  const w = game.world.width
  const plan = v.roadPlan ?? []
  const crew = v.roadCrew ?? 0
  const [step, stepChips] = useStep(Math.floor(v.population))
  const send = (ev: { plan?: { col: number; row: number }[]; crew?: number }) =>
    void game.dispatch({ t: 'roadplan', id: eventId(), at: game.now().toISOString(), playerId: p.id, ...ev })
  const cells = plan.map((i) => ({ col: i % w, row: Math.floor(i / w) }))
  const move = (k: number, d: number) => {
    const next = [...cells]
    const [h] = next.splice(k, 1)
    next.splice(Math.max(0, Math.min(next.length, k + d)), 0, h)
    send({ plan: next })
  }
  const perDay = crew / ROAD_TEAM
  const days = perDay > 0 ? Math.max(0, plan.length - (v.roadDone ?? 0)) / perDay : 0
  const free = people(v)
  return (
    <>
      <h3 style={{ marginBottom: 2 }}>Road planner</h3>
      <p className="muted" style={{ margin: '0 0 4px' }}>
        A team of {ROAD_TEAM} lays a hex of dirt road a day (by the hour); no actions or goods, just the team's time, taken off the buildings' workers. Plan hexes from the map (Build… on a hex next to your land). Other players' plans show on the map in their colour: where your plans line up, your teams dig those hexes together. Stone roads still take a small action and 2 stone each.
      </p>
      <div className="row worker-row">
        <span>Road team {crew > 0 && plan.length > 0 && <span className="muted">· {perDay.toFixed(perDay < 1 ? 1 : 0)} hex a day</span>}</span>
        <span className="row stepper">
          <button className="btn icon" disabled={crew <= 0} onClick={() => send({ crew: Math.max(0, crew - step) })}>−</button>
          <b className="qty">{crew}</b>
          <button className="btn icon" disabled={crew >= free} onClick={() => send({ crew: Math.min(free, crew + step) })}>+</button>
        </span>
      </div>
      <div className="row" style={{ gap: 6, margin: '4px 0' }}><span className="muted">Move by</span> {stepChips}</div>
      {plan.length === 0
        ? <p className="muted" style={{ margin: '2px 0' }}>Nothing planned.</p>
        : (
          <>
            <p className="muted" style={{ margin: '2px 0' }}>{plan.length} hex{plan.length === 1 ? '' : 'es'} planned, in this order{crew > 0 ? `: about ${days < 1 ? 'a day' : `${Math.ceil(days)} days`} to finish` : ' (put people on the team to start)'}.</p>
            {cells.map((c, k) => (
              <div key={`${c.col},${c.row}`} className="row worker-row">
                <span><b>{k + 1}.</b> hex {c.col},{c.row}{(() => {
                  // dug so far (by anyone: the work on a hex is shared), and who else plans it
                  const i = plan[k], dug = game.state.roadWork?.[i] ?? 0
                  const with_ = Object.values(game.state.villages).filter((x) => x.id !== v.id && x.roadPlan?.includes(i)).map((x) => game.state.players[x.playerId]?.name ?? x.name)
                  const bits = [dug > 0 ? `${Math.round(dug * 100)}% dug` : '', with_.length ? `with ${with_.join(' and ')}` : ''].filter(Boolean)
                  return bits.length ? <span className="muted"> · {bits.join(' · ')}</span> : null
                })()}</span>
                <span className="row stepper">
                  <button className="btn icon" disabled={k === 0} onClick={() => move(k, -1)} aria-label="higher priority">↑</button>
                  <button className="btn icon" disabled={k === cells.length - 1} onClick={() => move(k, 1)} aria-label="lower priority">↓</button>
                  <button className="btn icon" onClick={() => send({ plan: cells.filter((_, j) => j !== k) })} aria-label="remove">✕</button>
                </span>
              </div>
            ))}
          </>
        )}
    </>
  )
}

/** Kit that makes the work go further: made once, from the stores. */
function Tools({ game, p }: { game: Game; p: Player }) {
  const v = game.state.villages[p.villageId]
  const season = weekSeason(game.today(p.id))
  return (
    <>
      <h3 style={{ margin: '10px 0 2px' }}>Tools</h3>
      <p className="muted" style={{ margin: '0 0 4px' }}>Tools are kept in the stores: give every worker one for full output. The best go round first; a worker with none works at the plain rate, and tools in use slowly wear out.</p>
      {(Object.keys(TOOL_FAMILIES) as ToolFamily[]).map((f) => {
        const fam = TOOL_FAMILIES[f], at = toolsAtWork(v, season, f)
        const has = TOOLS.filter((t) => t.family === f)
        if (!v.buildings.some((b) => b.progress >= 1 && fam.users.includes(b.type)) && !has.some((t) => (v.goods[t.id] ?? 0) >= 1)) return null
        return (
          <div key={f} className="row worker-row" style={{ alignItems: 'flex-start' }}>
            <span>
              <b>{fam.name}</b> <span className="muted">· {at.workers ? `${Math.floor(at.equipped)} of ${at.workers} workers have a tool` : 'no one working at it now'}{at.workers ? `, output ×${Math.round(at.efficiency * 100) / 100}` : ''}</span>
              {has.map((t) => (
                <div key={t.id} className="muted" style={{ marginLeft: 8 }}><Icon name={t.id} size={16} /> {t.name}: {shown(v.goods[t.id] ?? 0, 0.01)}{(v.goods[t.id] ?? 0) > 0 && (v.goods[t.id] ?? 0) < 1 ? ' (worn out: no use until another is added to it)' : ''} · ×{Math.round(t.boost * 100) / 100}{t.per ? ` · one serves ${t.per}` : ''} · {t.material}, wears {Math.round(t.wear * 100)}% a night in use</div>
              ))}
              <div className="muted" style={{ marginLeft: 8 }}>Made at {fam.makers}, or bought from a neighbour.</div>
            </span>
          </div>
        )
      })}
    </>
  )
}

/** How a village gains people: on the Saturday winter night, if three things hold. The food check is the
 *  winter outlook: the days to Saturday as the nights will run them, and whether the stores see the village through. */
function Growth({ game, p, o }: { game: Game; p: Player; o: Outlook }) {
  const v = game.state.villages[p.villageId]
  const today = game.today(p.id)
  const room = popCap(v) - v.population
  // the winter night is when they come, if the stores see the village through it
  const saturday = weekday(today) === 6
  const welcomedToday = v.welcomed === today
  const winterDay = o.days[o.days.length - 1]
  const into = o.days.length > 1 ? o.days[o.days.length - 2] : null
  const store = Math.round(into ? into.store : foodStock(v))
  const fedText = o.fed
      ? `Food for winter: about ${store} rations in store going into Saturday, and the winter night needs ${o.need}`
      : `Food for winter: about ${store} rations in store going into Saturday, short of the ${o.need} the winter night needs${winterDay.short ? ` (${Math.round(winterDay.short)} short)` : ''}: more fields, fishing, herds, or food that keeps`
  const checks = [
    { ok: room >= 1, text: room >= 1 ? `Room in the homes: ${Math.floor(v.population)} of ${popCap(v)} places` : `The homes are full (${popCap(v)} places): lay cobblestone, then build a cottage (12 more) or town house (24 more) in the city` },
    { ok: v.morale >= GROW_MORALE, text: `Morale at least ${GROW_MORALE}%: it's ${v.morale}%${v.morale < GROW_MORALE ? ' (a varied larder, a good day, a chapel or devotions lift it)' : ''}` },
    { ok: o.fed, text: fedText },
  ]
  const all = checks.every((c) => c.ok)
  const come = influx(v.population, room, v.morale, GROW_MORALE)
  const when = saturday ? 'tonight' : 'Saturday night'
  const rows = o.days
  return (
    <div className="growth">
      <h4 style={{ margin: '8px 0 2px' }}>
        More people <span className="muted">· once a week, on the winter night</span>
        {welcomedToday ? null : all ? <span className="deal-yes"> · about {come} will settle {when}</span> : <span className="muted"> · none {when} as things stand</span>}
      </h4>
      {checks.map((c, k) => <p key={k} className={c.ok ? 'muted' : 'deal-no'} style={{ margin: '1px 0' }}>{c.ok ? '✓' : '✗'} {c.text}</p>)}
      <p className="muted" style={{ margin: '2px 0 0' }}>
        On Saturday night, the winter night, newcomers arrive with three days of food: a fifth of the village again, as many as the homes have room for.
        They come only if nobody goes hungry that night. More people means more hands for buildings, caravans and troops.
      </p>
      {rows.length > 0 && (
        <details className="outlook" style={{ marginTop: 4 }}>
          <summary>Food to winter, day by day{o.harvest > 0 ? ` (about ${Math.round(o.harvest)} rations still to reap)` : ''}</summary>
          <p className="muted" style={{ margin: '2px 0 4px' }}>
            If you keep on as you are: your usual score ({o.usual}/100, the average of the last week; today counts at its own score if that's higher),{' '}
            {o.manual ? 'your workers as you have set them, with everyone not on food sent to the fields when they need sowing or reaping' : 'the village choosing its own workers (food first)'}.
            {o.harvest > 0 && ' The fields are reaped on Thursday and Friday.'} In rations.
          </p>
          <table>
            <thead><tr><th>Night</th><th>Made</th><th>Eaten</th><th>Spoiled</th><th>In store</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.date} className={d.season === 'winter' ? 'winter' : undefined}>
                  <td>{SEASON_ICON[d.season]} {dayName(d.date)}{d.date === today ? ' (tonight)' : ''}</td>
                  <td>{d.made ? `${d.made > 0 ? '+' : '−'}${Math.abs(Math.round(d.made))}` : '0'}{d.harvest > 0 && <small className="muted"> ({Math.round(d.harvest)} reaped)</small>}</td>
                  <td>−{Math.round(d.eaten)}</td>
                  <td>{d.lost ? `−${Math.round(d.lost)}` : '0'}</td>
                  <td className={d.short > 0 ? 'deal-no' : undefined}>{d.short > 0 ? `${Math.round(d.short)} short` : Math.round(d.store)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </div>
  )
}

/** Where a camp's goods are tonight: under canvas, in the open carts, in the hay barn, on the ground; what the rain
 *  will spoil, and whether goblins are near enough to steal what's left out (cover.ts). */
function Stowage({ game, v }: { game: Game; v: Village }) {
  const st = stow(v, (b) => reaches(v, b), game.now().toISOString())
  const h = holds(v, game.now().toISOString())
  const gob = goblinsNear(game.state, v)
  const wet = (g: Goods) => Object.fromEntries(Object.entries(g).filter(([x]) => RAIN_SPOILS.includes(x as Good))) as Goods
  const line = (label: string, g: Goods, extra = '') => Object.keys(g).length ? <p className="muted" style={{ margin: '2px 0' }}><b>{label}</b>{extra}: {fmtGoods(g)}</p> : null
  const away = cartsAway(v, game.now().toISOString())
  return (
    <div style={{ margin: '4px 0' }}>
      {line('In the chests (finished goods)', st.chest, ` (${h.chest.toLocaleString('en')} lb: the hearth wagon and each living wagon)`)}
      {line('Under canvas', st.covered, ` (${h.covered.toLocaleString('en')} lb)`)}
      {Object.keys(st.open).concat(Object.keys(st.ground)).some((g) => isFinished(g as Good)) && <p className="deal-no" style={{ margin: '2px 0' }}>The chests are full: some finished goods are out in the carts or on the ground. Another living wagon has room for {BUILDINGS.living_wagon.chest} lb more.</p>}
      {line('In the barn', st.barn)}
      {line('In open carts and wagon beds', st.open, ` (${h.open.toLocaleString('en')} lb)`)}
      {line('On the ground', st.ground)}
      {away > 0 && <p className="muted" style={{ margin: '2px 0' }}>{away} cart{away === 1 ? '' : 's'} away with a caravan.</p>}
      {wagonsAway(v, game.now().toISOString()) > 0 && <p className="muted" style={{ margin: '2px 0' }}>{wagonsAway(v, game.now().toISOString())} store wagon{wagonsAway(v, game.now().toISOString()) === 1 ? '' : 's'} away with a caravan: {fmtLb(BUILDINGS.store_wagon.carries ?? 0)} less under canvas till {wagonsAway(v, game.now().toISOString()) === 1 ? 'it is' : 'they are'} home.</p>}
      {Object.keys(wet({ ...st.open, ...st.ground })).length > 0 && <p className="deal-no" style={{ margin: '2px 0' }}>In the rain tonight: {fmtGoods(wet({ ...st.open, ...st.ground }))} (a tenth spoils a night, hay a quarter). A store wagon or a barn keeps it dry.</p>}
      {gob
        ? <p className="deal-no" style={{ margin: '2px 0' }}>Goblins camp {distance(gob, v)} hexes away: they steal a tenth of what's on the ground each night, and drive off an ox or a donkey about one night in ten (sheep are safe in their pens){barnBeasts(v, (b) => reaches(v, b)) ? ` (your barn shelters ${barnBeasts(v, (b) => reaches(v, b))} oxen and donkeys)` : ': a barn shelters 8 oxen and donkeys'}.</p>
        : Object.keys(st.ground).length > 0 && <p className="muted" style={{ margin: '2px 0' }}>No goblins within {GOBLIN_REACH} hexes to steal what's on the ground.</p>}
    </div>
  )
}

/** A wagon train's load: what its goods weigh against what its wagons carry, who sleeps where, and goods to leave
 *  behind when it's too heavy to roll. */
function Load({ game, p }: { game: Game; p: Player }) {
  const v = game.state.villages[p.villageId]
  const [g, setG] = useState<Good | ''>('')
  const [n, setN] = useState(0)
  const [arrange, setArrange] = useState(false)
  if (!v?.nomad) return null
  const load = carried(v), cap = carryCap(v)
  const living = v.buildings.filter((b) => b.type === 'living_wagon' && b.progress >= 1).length
  const tents = tentsPitched(v)
  const heavy = (Object.keys(v.goods) as Good[]).filter((x) => (v.goods[x] ?? 0) > 0 && x !== 'ox' && x !== 'sheep' && x !== 'sea_ship')
  const most = g ? Math.floor((v.goods[g] ?? 0) * 100) / 100 : 0
  return (
    <div style={{ margin: '4px 0 8px' }}>
      <p style={{ margin: '2px 0' }}><b>Load: {load.toLocaleString('en')} of {cap.toLocaleString('en')} lb</b>{load > cap ? <span className="deal-no"> Too heavy to roll: build a store wagon or a cart, or leave something behind.</span> : <span className="muted"> (under canvas: the hearth wagon 500 lb, a store wagon 2,000, a living wagon 200; open: a workshop wagon 200, a cart 1,000 with an ox or donkey to pull it, 300 pushed by hand; animals walk)</span>}</p>
      <div className="bar"><i style={{ width: `${Math.min(100, (load / Math.max(1, cap)) * 100)}%`, background: load > cap ? 'var(--danger)' : undefined }} /></div>
      <Stowage game={game} v={v} />
      <button className="btn small" onClick={() => setArrange(true)}>📦 Arrange the stores{v.stowing ? ' (your own arrangement)' : ''}</button>
      {arrange && <StoresScreen game={game} p={p} onClose={() => setArrange(false)} />}
      <p className="muted" style={{ margin: '4px 0' }}>Beds for {popCap(v)}: {HEARTH_CAP} in the hearth wagon, {living * 6} in {living} living wagon{living === 1 ? '' : 's'}, {tents * TENT_SLEEPS} in {tents} tent{tents === 1 ? '' : 's'} pitched round them{(v.goods.tent ?? 0) > tents ? ` (${Math.floor((v.goods.tent ?? 0) - tents)} more tents packed: no room to pitch them)` : ''}.</p>
      <div className="row" style={{ gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="muted">Leave behind:</span>
        <select value={g} onChange={(e) => { setG(e.target.value as Good); setN(0) }} aria-label="Good to leave behind">
          <option value="">pick a good…</option>
          {heavy.map((x) => <option key={x} value={x}>{GOOD_LABEL[x]} ({unitText(x)})</option>)}
        </select>
        {g && <input type="number" min={0} max={most} step="any" value={n} style={{ width: 70 }} onChange={(e) => setN(Math.max(0, Math.min(most, Number(e.target.value) || 0)))} />}
        {g && <button className="btn small" disabled={n <= 0} onClick={() => { void game.dispatch({ t: 'dump', id: eventId(), at: game.now().toISOString(), playerId: p.id, goods: { [g]: n } }); setN(0) }}>Leave it</button>}
      </div>
    </div>
  )
}
