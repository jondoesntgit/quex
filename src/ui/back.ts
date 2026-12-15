/** The phone's Back button (and swipe back, and the browser's back) closes what's open, one level at a time: a
 *  dialog, a page of the sheet, a selected hex. While anything is open there is one extra entry in the browser's
 *  history; Back takes it off and closes the newest open thing (and the entry comes back if more is still open).
 *  When the last thing is closed some other way (✕, a tab), the entry is taken off too. */
import { useEffect, useRef } from 'react'

interface Entry { close: () => void; popped: boolean }
const stack: Entry[] = []
/** is our history entry there? */
let guarded = false
/** history.back() calls of our own still to come through popstate (to ignore) */
let ours = 0

function guard() {
  if (!stack.length || guarded) return
  try { history.pushState({ quexBack: true }, '') ; guarded = true } catch { /* no history: Back does nothing */ }
}

if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (ours > 0) { ours--; return }
    if (!guarded) return
    guarded = false
    const top = stack.pop()
    if (top) { top.popped = true; top.close() }
    setTimeout(guard, 0)
  })
}

/** While `open`, Back calls `close`. */
export function useBack(open: boolean, close: () => void) {
  const ref = useRef(close)
  useEffect(() => { ref.current = close })
  useEffect(() => {
    if (!open || typeof history === 'undefined') return
    const entry: Entry = { close: () => ref.current(), popped: false }
    stack.push(entry)
    guard()
    return () => {
      const i = stack.indexOf(entry)
      if (i >= 0) stack.splice(i, 1)
      if (entry.popped) return
      // closed by ✕ or a tap: once nothing is left open, take our entry off (later, in case something opens again)
      setTimeout(() => {
        if (stack.length || !guarded) return
        guarded = false
        ours++
        history.back()
      }, 0)
    }
  }, [open])
}
