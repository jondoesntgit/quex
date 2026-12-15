/** The running to-do list: add, prioritise, and drag a to-do onto a day of the calendar to pin it there. */
import { useRef, useState } from 'react'
import type { Game } from '../app/store'
import { addDays, weekday } from '../game/calendar'
import type { TaskSize } from '../game/data'
import { dayPlan } from '../app/repeats'
import { PRIORITY_LABEL, ordered, type Todo } from '../app/todos'
import { SIZE_LABEL } from './helpers'

const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })

export function TodosPage({ game, today }: { game: Game; today: string }) {
  const todos = game.todos
  const [text, setText] = useState('')
  const [size, setSize] = useState<TaskSize>('small')
  const [priority, setPriority] = useState<Todo['priority']>(2)
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const moved = useRef(false)
  const set = (id: string, x: Partial<Todo>) => void game.setTodos(todos.map((t) => (t.id === id ? { ...t, ...x } : t)))
  const add = () => {
    if (!text.trim()) return
    void game.setTodos([...todos, { id: `t${Date.now().toString(36)}`, text: text.trim(), size, priority, added: new Date().toISOString() }])
    setText('')
  }
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i)).filter((d) => weekday(d) !== 6)
  const open = ordered(todos)
  const done = todos.filter((t) => t.done).sort((a, b) => (b.done ?? '').localeCompare(a.done ?? ''))
  // where a dragged to-do would land: a day of the calendar, or the list (unpinned)
  const target = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest('[data-drop]') as HTMLElement | null)?.dataset.drop ?? null

  const startDrag = (e: React.PointerEvent, id: string) => {
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    moved.current = false
    setDrag({ id, x: e.clientX, y: e.clientY })
  }
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return
    moved.current = true
    // near the top or bottom of the panel, it scrolls (the calendar and the list don't both fit on a phone)
    const box = (e.currentTarget as HTMLElement).closest('.sheet-body') as HTMLElement | null
    if (box) {
      const r = box.getBoundingClientRect()
      if (e.clientY < r.top + 48) box.scrollTop -= 14
      else if (e.clientY > r.bottom - 48) box.scrollTop += 14
    }
    setDrag({ ...drag, x: e.clientX, y: e.clientY })
    setOver(target(e.clientX, e.clientY))
  }
  const endDrag = (e: React.PointerEvent) => {
    if (!drag) return
    const to = target(e.clientX, e.clientY)
    if (moved.current && to) set(drag.id, { on: to === 'list' ? undefined : to })
    setDrag(null)
    setOver(null)
  }
  const dragged = drag && todos.find((t) => t.id === drag.id)

  return (
    <div onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={() => { setDrag(null); setOver(null) }}>
      <p className="muted" style={{ marginTop: 0 }}>Each day, your free task slots fill from this list, the most important first, and a to-do keeps coming back until you tick it fully done. Drag one onto a day to do it then. Private, like your task names.</p>
      <div className="todo-add">
        <input type="text" value={text} maxLength={200} placeholder="Something to do…" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} />
        <select value={size} onChange={(e) => setSize(e.target.value as TaskSize)} aria-label="Size">{(['big', 'medium', 'small'] as TaskSize[]).map((s) => <option key={s} value={s}>{SIZE_LABEL[s]}</option>)}</select>
        <select value={priority} onChange={(e) => setPriority(Number(e.target.value) as Todo['priority'])} aria-label="Priority">{([1, 2, 3] as const).map((n) => <option key={n} value={n}>{PRIORITY_LABEL[n]}</option>)}</select>
        <button className="btn primary" disabled={!text.trim()} onClick={add}>Add</button>
      </div>

      <h3>Calendar</h3>
      <div className="todo-cal">
        {days.map((d) => {
          const reps = dayPlan(game.repeats, d).slots.filter(Boolean).length
          const pinned = open.filter((t) => t.on === d || (d === today && t.on && t.on < today))
          return (
            <div key={d} data-drop={d} className={`todo-day ${over === d ? 'over' : ''} ${d === today ? 'today' : ''}`}>
              <b>{d === today ? 'Today' : dayLabel(d)}</b>
              {reps > 0 && <small className="muted"> ↻{reps}</small>}
              {pinned.map((t) => <span key={t.id} className={`chip-mini ${t.size}`} onPointerDown={(e) => startDrag(e, t.id)}>{t.text}</span>)}
            </div>
          )
        })}
      </div>

      <h3>To do <small className="muted">({open.length})</small></h3>
      <div data-drop="list" className={`todo-list ${over === 'list' ? 'over' : ''}`}>
        {!open.length && <p className="muted">Nothing on the list.</p>}
        {open.map((t) => (
          <div key={t.id} className={`todo-row ${drag?.id === t.id ? 'dragging' : ''}`}>
            <span className="grip" onPointerDown={(e) => startDrag(e, t.id)} title="Drag onto a day" aria-label="Drag onto a day">⠿</span>
            <span className={`size ${t.size}`}>{SIZE_LABEL[t.size]}</span>
            <span className="todo-text">{t.text}<br /><small className="muted">{PRIORITY_LABEL[t.priority]}{t.on ? ` · ${t.on < today ? 'from' : 'on'} ${dayLabel(t.on)}` : ''}{t.worked?.length ? ' · under way' : ''}</small></span>
            <div className="todo-ctrl">
            <select value={t.priority} onChange={(e) => set(t.id, { priority: Number(e.target.value) as Todo['priority'] })} aria-label="Priority">{([1, 2, 3] as const).map((n) => <option key={n} value={n}>{PRIORITY_LABEL[n]}</option>)}</select>
            <select value={t.on ?? ''} onChange={(e) => set(t.id, { on: e.target.value || undefined })} aria-label="Day">
              <option value="">Any day</option>
              {days.map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
            </select>
            <button className="btn ghost mini" onClick={() => set(t.id, { done: today })} title="Done" aria-label={`Mark ${t.text} done`}>✓</button>
            <button className="btn ghost mini" onClick={() => void game.setTodos(todos.filter((x) => x.id !== t.id))} aria-label={`Delete ${t.text}`}>🗑</button>
            </div>
          </div>
        ))}
      </div>
      {done.length > 0 && <button className="btn ghost mini" onClick={() => setShowDone(!showDone)}>{showDone ? '▾' : '▸'} Done ({done.length})</button>}
      {showDone && done.map((t) => (
        <div key={t.id} className="todo-row done">
          <span className={`size ${t.size}`}>{SIZE_LABEL[t.size]}</span>
          <span className="todo-text"><s>{t.text}</s> <small className="muted">{dayLabel(t.done!)}</small></span>
          <button className="btn ghost mini" onClick={() => set(t.id, { done: undefined })}>Undo</button>
        </div>
      ))}
      {drag && dragged && <div className="drag-ghost" style={{ left: drag.x + 8, top: drag.y + 8 }}>{dragged.text}</div>}
    </div>
  )
}
