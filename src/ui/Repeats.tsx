/** Recurring tasks: the list and its form, the days coming up, and a slot's menu to skip or move one day. */
import { useState } from 'react'
import type { Game } from '../app/store'
import { addDays, weekday } from '../game/calendar'
import { PLAN_SIZES, type TaskSize } from '../game/data'
import { DAY_NAMES, DAY_SHORT, NTH_LABEL, clashes, dayPlan, describe, nextDates, repeatProblem, tidy, type Repeat } from '../app/repeats'
import { SIZE_LABEL } from './helpers'

const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

function RepeatForm({ start, onSave, onCancel }: { start?: Repeat; onSave: (r: Repeat) => void; onCancel: () => void }) {
  const [r, setR] = useState<Repeat>(start ?? { id: `r${Date.now().toString(36)}`, text: '', size: 'small', every: 'week', days: [1] })
  const set = (x: Partial<Repeat>) => setR({ ...r, ...x })
  const problem = repeatProblem(r)
  return (
    <div className="habit-form">
      <label>Task <input type="text" value={r.text} maxLength={200} placeholder="Make supper, Take the trash out, Family budget…" onChange={(e) => set({ text: e.target.value })} /></label>
      <label>Size <select value={r.size} onChange={(e) => set({ size: e.target.value as TaskSize })}>
        {(['big', 'medium', 'small'] as TaskSize[]).map((s) => <option key={s} value={s}>{SIZE_LABEL[s]}</option>)}
      </select></label>
      <label>Comes round <select value={r.every} onChange={(e) => {
        const every = e.target.value as Repeat['every']
        set(every === 'week' ? { every, days: r.days?.length ? r.days : [1] } : every === 'month' ? { every, nth: r.nth ?? 1, weekday: r.weekday ?? 0 } : { every })
      }}>
        <option value="day">Every day</option>
        <option value="week">On chosen days each week</option>
        <option value="month">Once a month, on the nth weekday</option>
      </select></label>
      {r.every === 'week' && (
        <div className="daypick">{[0, 1, 2, 3, 4, 5].map((d) => (
          <button key={d} type="button" className={`btn mini ${r.days?.includes(d) ? 'on' : ''}`} aria-pressed={!!r.days?.includes(d)}
            onClick={() => set({ days: r.days?.includes(d) ? r.days.filter((x) => x !== d) : [...(r.days ?? []), d].sort() })}>{DAY_SHORT[d]}</button>
        ))}</div>
      )}
      {r.every === 'month' && (
        <div className="row">
          The <select value={r.nth} onChange={(e) => set({ nth: Number(e.target.value) })}>{[1, 2, 3, 4, -1].map((n) => <option key={n} value={n}>{NTH_LABEL[n]}</option>)}</select>
          <select value={r.weekday} onChange={(e) => set({ weekday: Number(e.target.value) })}>{[0, 1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{DAY_NAMES[d]}</option>)}</select>
          of the month
        </div>
      )}
      <p className="muted" style={{ margin: '4px 0' }}>Saturday is the Sabbath: nothing repeats on it. On its days the task fills one of your {r.size} slots; you can still type over it, skip a day or move one.</p>
      <div className="row">
        <button className="btn primary" disabled={!!problem} title={problem ?? undefined} onClick={() => onSave({ ...r, text: r.text.trim() })}>Save</button>
        <button className="btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

/** The recurring tasks page (under Today). */
export function RepeatsPage({ game, today }: { game: Game; today: string }) {
  const rules = game.repeats
  const [editing, setEditing] = useState<string | 'new' | null>(rules.length ? null : 'new')
  const save = (r: Repeat) => {
    const next = rules.some((x) => x.id === r.id) ? rules.map((x) => (x.id === r.id ? tidy(r, today) : tidy(x, today))) : [...rules.map((x) => tidy(x, today)), r]
    setEditing(null)
    void game.setRepeats(next)
  }
  const remove = (id: string) => void game.setRepeats(rules.filter((x) => x.id !== id))
  const clash = clashes(rules, today, 366)
  // the next two weeks, and the month-day ones further on
  const ahead = Array.from({ length: 14 }, (_, i) => addDays(today, i)).filter((d) => weekday(d) !== 6)
  return (
    <div>
      <p className="muted" style={{ marginTop: 0 }}>Tasks that come round by themselves: every day, on chosen days of the week, or on the same weekday of each month (the 2nd Tuesday, the last Friday), so a month's tasks are easy to plan around. Private, like your task names.</p>
      {game.repeatStatus === 'error' && <p className="deal-no">Not saved online: they're kept on this device, and will save when you change them again.</p>}
      {clash.length > 0 && (
        <p className="deal-no">⚠ Too many {clash[0].over[0].size} tasks on {dayLabel(clash[0].date)}: {clash[0].over.map((x) => `“${x.text}”`).join(', ')} {clash[0].over.length === 1 ? "doesn't" : "don't"} fit{clash.length > 1 ? ` (and ${clash.length - 1} more day${clash.length > 2 ? 's' : ''} this year)` : ''}. Move one to another day or size.</p>
      )}
      {rules.map((r) => editing === r.id
        ? <RepeatForm key={r.id} start={r} onSave={save} onCancel={() => setEditing(null)} />
        : (
          <div key={r.id} className="repeat-row">
            <span className={`size ${r.size}`}>{SIZE_LABEL[r.size]}</span>
            <span className="repeat-text"><b>{r.text}</b><br /><small className="muted">{describe(r)} · next {nextDates(r, today, 2).map(dayLabel).join(', ') || 'none soon'}</small></span>
            <button className="btn ghost mini" onClick={() => setEditing(r.id)} aria-label={`Edit ${r.text}`}>✎</button>
            <button className="btn ghost mini" onClick={() => remove(r.id)} aria-label={`Delete ${r.text}`}>🗑</button>
          </div>
        ))}
      {editing === 'new' ? <RepeatForm onSave={save} onCancel={() => setEditing(null)} /> : <button className="btn" onClick={() => setEditing('new')}>+ Add a recurring task</button>}
      {rules.length > 0 && <>
        <h3>Coming up</h3>
        {ahead.map((d) => {
          const { slots, over } = dayPlan(rules, d)
          const on = slots.map((r, k) => (r ? { r, k } : null)).filter(Boolean) as { r: Repeat; k: number }[]
          if (!on.length && !over.length) return null
          return (
            <div key={d} className="ahead-day">
              <b>{d === today ? 'Today' : dayLabel(d)}</b>{' '}
              {on.map(({ r, k }) => <span key={k} className={`chip-mini ${PLAN_SIZES[k]}`}>{r.text}</span>)}
              {over.map((r) => <span key={r.id} className="chip-mini over" title="No free slot of its size">⚠ {r.text}</span>)}
            </div>
          )
        })}
      </>}
    </div>
  )
}

/** A repeated task's slot: skip it that day, or move it to another day. */
export function RepeatMenu({ game, r, date, onClose, onEdit }: { game: Game; r: Repeat; date: string; onClose: () => void; onEdit: () => void }) {
  const days = Array.from({ length: 14 }, (_, i) => addDays(date, i - 6)).filter((d) => d !== date && weekday(d) !== 6 && d >= game.today())
  const [to, setTo] = useState(days[0] ?? '')
  const change = (x: Repeat) => { void game.setRepeats(game.repeats.map((y) => (y.id === r.id ? x : y))); onClose() }
  const movedHere = r.moves?.find((m) => m.to === date)
  return (
    <div className="repeat-menu">
      <div className="muted">↻ {describe(r)}</div>
      <div className="row">
        {movedHere
          ? <button className="btn mini" onClick={() => change({ ...r, moves: r.moves!.filter((m) => m !== movedHere) })}>Move back to {dayLabel(movedHere.from)}</button>
          : <button className="btn mini" onClick={() => change({ ...r, skip: [...(r.skip ?? []), date] })}>Skip this day</button>}
        {!movedHere && days.length > 0 && <>
          <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Move to">{days.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}</select>
          <button className="btn mini" onClick={() => change({ ...r, moves: [...(r.moves ?? []), { from: date, to }] })}>Move</button>
        </>}
        <button className="btn ghost mini" onClick={onEdit}>Change the pattern…</button>
        <button className="btn ghost mini" onClick={onClose}>✕</button>
      </div>
    </div>
  )
}
