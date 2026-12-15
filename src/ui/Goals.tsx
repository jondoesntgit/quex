/** The Today tab's habits (on chosen weekdays, custom ones), the weekly goal, and the peddler's offer. */
import { useState } from 'react'
import { eventId, type Game } from '../app/store'
import { HABIT_PRESETS, GOOD_LABEL, type Good, type HabitEffect } from '../game/data'
import { addDays, weekday } from '../game/calendar'
import { GOALS, GOAL_KINDS, GOAL_MAX, GOAL_PAYDAY, GREETINGS, goalShare, goalWeek, habitDue, weekStart, type GoalKind } from '../game/goals'
import { vacationDay } from '../game/reducer'
import { WEIGHT, weightOf } from '../game/market'
import { shownStock } from '../game/units'
import type { Habit, Player } from '../game/types'
import { Icon } from './Icon'
import { DAY_SHORT } from '../app/repeats'

const at = (game: Game) => game.now().toISOString()
const EFFECTS: HabitEffect[] = ['rain', 'movement', 'library', 'morale', 'trade', 'health']
const effectBlurb = (e: HabitEffect) => HABIT_PRESETS.find((h) => h.effect === e)?.blurb ?? ''
const effectName = (e: HabitEffect) => ({ rain: 'Rain', movement: 'Faster travel', library: 'Library', morale: 'Morale', trade: 'Trade', health: 'Health' })[e]
const WORKDAYS = [0, 1, 2, 3, 4, 5, 6]

/** "every day", "Mon, Wed, Fri" */
export const daysText = (days?: number[]) => (!days || days.length === 7 ? 'every day' : days.map((d) => DAY_SHORT[d]).join(', '))

function DayPicker({ days, onChange, max = 6 }: { days: number[]; onChange: (d: number[]) => void; max?: number }) {
  return (
    <div className="daypick" role="group" aria-label="Days of the week">
      {WORKDAYS.filter((d) => d <= max).map((d) => (
        <button key={d} type="button" className={`btn mini ${days.includes(d) ? 'on' : ''}`} aria-pressed={days.includes(d)}
          onClick={() => onChange(days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort())}>{DAY_SHORT[d]}</button>
      ))}
    </div>
  )
}

/** A habit's form: a name, what it does for the village, and the days it's due. */
function HabitForm({ start, onSave, onCancel, onRemove }: { start: Partial<Habit>; onSave: (h: { name: string; effect: HabitEffect; days?: number[] }) => void; onCancel: () => void; onRemove?: () => void }) {
  const [name, setName] = useState(start.name ?? '')
  const [effect, setEffect] = useState<HabitEffect>(start.effect ?? 'movement')
  const [days, setDays] = useState<number[]>(start.days ?? WORKDAYS)
  const [sure, setSure] = useState(false)
  const preset = !!start.id && HABIT_PRESETS.some((h) => h.id === start.id)
  return (
    <div className="habit-form">
      <label>Name <input type="text" value={name} maxLength={40} placeholder="Leg day, Stretch, Journal…" onChange={(e) => setName(e.target.value)} /></label>
      {!preset && (
        <label>What it does for your village
          <select value={effect} onChange={(e) => setEffect(e.target.value as HabitEffect)} disabled={!!start.id}>
            {EFFECTS.map((e) => <option key={e} value={e}>{effectName(e)}: {effectBlurb(e)}</option>)}
          </select>
        </label>
      )}
      <div className="muted" style={{ margin: '6px 0 2px' }}>Due on</div>
      <DayPicker days={days} onChange={setDays} />
      <p className="muted" style={{ margin: '4px 0' }}>Its help comes on the days you keep it. A day counts toward a new habit slot when you keep every habit due that day.</p>
      <div className="row">
        <button className="btn primary" disabled={!name.trim() || !days.length} onClick={() => onSave({ name: name.trim(), effect, days: days.length === 7 ? undefined : days })}>Save</button>
        <button className="btn" onClick={onCancel}>Cancel</button>
        {onRemove && (sure
          ? <button className="btn danger" onClick={onRemove}>Yes, stop tracking it</button>
          : <button className="btn ghost" onClick={() => setSure(true)}>Remove…</button>)}
      </div>
    </div>
  )
}

/** The habits: those due today to tick, the rest shown with the days they're due; adding and editing them. */
export function Habits({ game, p, date, editable, water }: { game: Game; p: Player; date: string; editable: boolean; water: (h: Habit) => React.ReactNode }) {
  const day = p.days[date]
  const [adding, setAdding] = useState<'pick' | 'custom' | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const free = p.habitSlots - p.habits.length
  const toggle = (habitId: string, done: boolean) => game.dispatch({ t: 'habit', id: eventId(), at: at(game), playerId: p.id, date, habitId, done })
  const add = (h: Habit) => { setAdding(null); void game.dispatch({ t: 'habitAdd', id: eventId(), at: at(game), playerId: p.id, habit: h }) }
  return (
    <>
      {p.habits.map((h) => {
        if (editing === h.id) return (
          <HabitForm key={h.id} start={h} onCancel={() => setEditing(null)}
            onRemove={() => { setEditing(null); void game.dispatch({ t: 'habitRemove', id: eventId(), at: at(game), playerId: p.id, habitId: h.id }) }}
            onSave={(x) => { setEditing(null); void game.dispatch({ t: 'habitEdit', id: eventId(), at: at(game), playerId: p.id, habitId: h.id, name: x.name, days: x.days ?? null }) }} />
        )
        const due = habitDue(h, date)
        if (h.id === 'water' && due) return (
          <div key={h.id}>
            {water(h)}
            {editable && <button className="btn ghost mini" onClick={() => setEditing(h.id)}>✎ {h.name}: {daysText(h.days)}</button>}
          </div>
        )
        return (
          <div className={`habit ${due ? '' : 'notdue'}`} key={h.id}>
            <input type="checkbox" disabled={!editable} checked={!!day?.habitsDone.includes(h.id)} onChange={(e) => toggle(h.id, e.target.checked)} aria-label={h.name} />
            {h.effect === 'rain' && <Icon name="water" size={16} />}
            <span>{h.name}</span>
            <span className="muted">{due ? effectBlurb(h.effect) : `not due today · ${daysText(h.days)}`}</span>
            {editable && <button className="btn ghost mini edit" onClick={() => setEditing(h.id)} aria-label={`Edit ${h.name}`}>✎</button>}
          </div>
        )
      })}
      {editable && free > 0 && !adding && <button className="btn" onClick={() => setAdding('pick')}>+ Add habit</button>}
      {adding === 'pick' && (
        <div className="row">
          {HABIT_PRESETS.filter((h) => !p.habits.some((x) => x.id === h.id)).map((h) => (
            <button key={h.id} className="btn" onClick={() => add({ id: h.id, name: h.name, effect: h.effect })}>{h.name}</button>
          ))}
          <button className="btn primary" onClick={() => setAdding('custom')}>Your own…</button>
          <button className="btn ghost" onClick={() => setAdding(null)}>Cancel</button>
        </div>
      )}
      {adding === 'custom' && (
        <HabitForm start={{}} onCancel={() => setAdding(null)}
          onSave={(x) => add({ id: `c${Date.now().toString(36)}`, name: x.name, effect: x.effect, ...(x.days ? { days: x.days } : {}) })} />
      )}
    </>
  )
}

/** The weekly goal: pick one, tick the days it's done, see what Friday night brings. */
export function GoalCard({ game, p, date, editable }: { game: Game; p: Player; date: string; editable: boolean }) {
  const [picking, setPicking] = useState(false)
  const [kind, setKind] = useState<GoalKind>(p.goal?.kind ?? 'berries')
  const [target, setTarget] = useState(p.goal?.target ?? 3)
  const g = p.goal
  if (picking || !g) {
    if (!picking) return (
      <div className="goal-card">
        <b>Weekly goal</b> <span className="muted">· something to do a few times a week, for a reward on Friday night</span>
        {editable && <div><button className="btn" onClick={() => setPicking(true)}>Pick a weekly goal</button></div>}
      </div>
    )
    return (
      <div className="goal-card">
        <b>Weekly goal</b>
        {GOAL_KINDS.map((k) => (
          <label key={k} className="goal-pick">
            <input type="radio" name="goal" checked={kind === k} onChange={() => setKind(k)} />
            <span>{GOALS[k].icon} <b>{GOALS[k].name}</b> <span className="muted">· {GOALS[k].reward}</span></span>
          </label>
        ))}
        <label className="row" style={{ margin: '6px 0' }}>Days a week
          <select value={target} onChange={(e) => setTarget(Number(e.target.value))}>
            {Array.from({ length: GOAL_MAX }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <p className="muted" style={{ margin: '2px 0 6px' }}>Sunday to Friday. Met by Friday, it pays in full; half done, half. The reward varies. It's this world's: your habits help in every world, a goal in this one.</p>
        <div className="row">
          <button className="btn primary" onClick={() => { setPicking(false); void game.dispatch({ t: 'goal', id: eventId(), at: at(game), playerId: p.id, kind, target }) }}>Save</button>
          <button className="btn" onClick={() => setPicking(false)}>Cancel</button>
          {g && <button className="btn ghost" onClick={() => { setPicking(false); void game.dispatch({ t: 'goal', id: eventId(), at: at(game), playerId: p.id, kind: null }) }}>No goal</button>}
        </div>
      </div>
    )
  }
  const { done, target: need } = goalWeek(p, date, (x) => vacationDay(p, x))
  const share = goalShare(done, need)
  const start = weekStart(date)
  const today = g.done.includes(date)
  const sabbath = weekday(date) === 6
  return (
    <div className="goal-card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <span>{GOALS[g.kind].icon} <b>{GOALS[g.kind].name}</b> <span className="muted">· {done}/{need} this week</span></span>
        {editable && <button className="btn ghost mini" onClick={() => setPicking(true)}>Change</button>}
      </div>
      <div className="goal-days">
        {Array.from({ length: GOAL_PAYDAY + 1 }, (_, i) => addDays(start, i)).map((d) => (
          <span key={d} className={`goal-day ${g.done.includes(d) ? 'done' : ''} ${d === date ? 'today' : ''}`}>{DAY_SHORT[weekday(d)][0]}</span>
        ))}
      </div>
      {!sabbath && editable && (
        <label className="habit"><input type="checkbox" checked={today} onChange={(e) => game.dispatch({ t: 'goalTick', id: eventId(), at: at(game), playerId: p.id, date, done: e.target.checked })} /> <span>Done today</span></label>
      )}
      <p className="muted" style={{ margin: '2px 0 0' }}>
        {sabbath ? 'A new week starts tomorrow.' : share === 1 ? `Met! Friday night: ${GOALS[g.kind].reward}.` : share ? `Half done: Friday night brings half. ${need - done} more for all of it.` : `Friday night: ${GOALS[g.kind].reward}. ${Math.ceil(need / 2) - done} more day${Math.ceil(need / 2) - done === 1 ? '' : 's'} for half.`}
      </p>
    </div>
  )
}

/** The peddler's offer: a greeting and up to so many pounds of goods to any village, free. */
export function PeddlerForm({ game, p, onDone }: { game: Game; p: Player; onDone?: () => void }) {
  const v = game.state.villages[p.villageId]
  const others = Object.values(game.state.villages).filter((x) => x.id !== v.id)
  const [to, setTo] = useState(others[0]?.id ?? '')
  const [greeting, setGreeting] = useState(0)
  const [good, setGood] = useState<Good | ''>('')
  const [n, setN] = useState(0)
  const offer = p.peddler
  if (!offer || offer.until < game.today(p.id)) return null
  const have = (Object.entries(v.goods) as [Good, number][]).filter(([g, x]) => x > 0 && WEIGHT[g] > 0 && WEIGHT[g] <= offer.lb && !['ox', 'sheep', 'boat', 'sea_ship'].includes(g))
  const most = good ? Math.min(v.goods[good] ?? 0, Math.floor((offer.lb / WEIGHT[good]) * 100) / 100) : 0
  const goods = good && n > 0 ? { [good]: Math.min(n, most) } : {}
  const lb = Math.round(weightOf(goods))
  if (!others.length) return <p className="muted">📞 A peddler is passing through, but there's no other village to send to yet.</p>
  return (
    <div className="goal-card peddler">
      <b>📞 A peddler is passing through</b>
      <p className="muted" style={{ margin: '2px 0 6px' }}>They'll carry a greeting and up to {offer.lb} lb of goods to any village, free, since it's on the way. Until {new Date(`${offer.until}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'long' })}.</p>
      <label>To <select value={to} onChange={(e) => setTo(e.target.value)}>{others.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
      <label>Greeting <select value={greeting} onChange={(e) => setGreeting(Number(e.target.value))}>{GREETINGS.map((t, i) => <option key={i} value={i}>{t}</option>)}</select></label>
      <label>Goods (optional)
        <select value={good} onChange={(e) => { setGood(e.target.value as Good); setN(0) }}>
          <option value="">Just the greeting</option>
          {have.map(([g, x]) => <option key={g} value={g}>{GOOD_LABEL[g]} ({shownStock(g, x)} in store)</option>)}
        </select>
      </label>
      {good && (
        <label className="row">How many <input type="number" min={0} max={most} step="any" value={n || ''} onChange={(e) => setN(Math.max(0, Number(e.target.value)))} style={{ width: 90 }} />
          <span className="muted">at most {most} · {lb} of {offer.lb} lb</span></label>
      )}
      <div className="row" style={{ marginTop: 6 }}>
        <button className="btn primary" disabled={!to} onClick={() => { void game.dispatch({ t: 'peddler', id: eventId(), at: at(game), playerId: p.id, to, goods, greeting }); onDone?.() }}>Send with the peddler</button>
      </div>
    </div>
  )
}
