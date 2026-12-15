/** The loading screen: what's happening, and a bar that keeps moving. Making the world and drawing the map are long
 *  stretches of work that hold up the page, so the bar is a CSS transform animation (the browser runs it apart from
 *  the page's work): each stage starts it from where the last left off and eases it towards the stage's end. */
import { useEffect, useState } from 'react'

export type LoadStage = 'world' | 'art' | 'map'
/** Each stage's share of the bar (from, to), and how long it usually takes on a phone (s). */
// (the pictures and the map share one run of the bar: once the map starts drawing, the page is too busy to start a
// new one, so it must already be moving)
const STAGES: Record<LoadStage, { label: string; run: string; from: number; to: number; secs: number }> = {
  world: { label: 'Making the world…', run: 'world', from: 0.04, to: 0.45, secs: 4 },
  art: { label: 'Unpacking the pictures…', run: 'map', from: 0.45, to: 0.97, secs: 7 },
  map: { label: 'Drawing the map…', run: 'map', from: 0.45, to: 0.97, secs: 7 },
}

export function Loading({ stage, fixed }: { stage: LoadStage; fixed?: boolean }) {
  const s = STAGES[stage]
  // start at the stage's beginning, then (next frame) head for its end
  const [go, setGo] = useState(false)
  useEffect(() => {
    setGo(false)
    const f = requestAnimationFrame(() => requestAnimationFrame(() => setGo(true)))
    return () => cancelAnimationFrame(f)
  }, [s.run])
  return (
    <div className={`modal ${fixed ? 'fixed' : ''}`} style={fixed ? { background: 'var(--sky)', zIndex: 50 } : undefined}>
      <div className="card loading" role="progressbar" aria-label={s.label} aria-busy="true">
        <h1>QUEX</h1>
        <div className="loadbar"><i style={{ transform: `scaleX(${go ? s.to : s.from})`, transition: go ? `transform ${s.secs}s cubic-bezier(0.15, 0.7, 0.3, 1)` : 'none' }} /></div>
        <p className="muted">{s.label}</p>
      </div>
    </div>
  )
}
