/// <reference lib="webworker" />
/** The ⚠ list worked out off the page (see app/forecasts.ts): it runs a week of nights ahead on a copy of the world,
 *  which on a phone takes long enough to be felt if a tap has to wait behind it.
 *
 *  in:  { seed } once, then { id, state, pid, now }
 *  out: { id, dangers } or { id, error } */
import { generateWorld } from '../world/generate'
import type { World } from '../world/types'
import { dangers } from './dangers'
import type { GameState } from './types'

const ctx = self as unknown as DedicatedWorkerGlobalScope
let world: World | null = null

ctx.onmessage = (e: MessageEvent<{ seed?: string; id?: number; state?: GameState; pid?: string; now?: string }>) => {
  const m = e.data
  // (the same world the page has: generated from the same seed; laying out towns doesn't change it)
  if (m.seed) { world = generateWorld(m.seed); return }
  if (m.id === undefined || !m.state || !m.pid || !m.now) return
  try {
    const p = m.state.players[m.pid]
    ctx.postMessage({ id: m.id, dangers: p && world ? dangers(m.state, world, p, new Date(m.now)) : [] })
  } catch (err) {
    ctx.postMessage({ id: m.id, error: String(err) })
  }
}
