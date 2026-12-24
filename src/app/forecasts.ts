/** Heavy forecasts worked out off the page, in a worker (game/forecast.worker.ts), so a tap never waits behind them.
 *  Without workers, or if the worker fails, they're worked out here as before. */
import { dangers, type Danger } from '../game/dangers'
import type { Game } from './store'

let worker: Worker | null = null
let seed: string | null = null
let failed = false
let next = 0
const waiting = new Map<number, { resolve: (d: Danger[]) => void; here: () => Danger[] }>()

function start(game: Game): Worker | null {
  if (failed || typeof Worker === 'undefined') return null
  if (worker && seed === game.meta.worldSeed) return worker
  worker?.terminate()
  try {
    worker = new Worker(new URL('../game/forecast.worker.ts', import.meta.url), { type: 'module' })
  } catch (e) {
    console.warn('forecast worker', e)
    failed = true
    return null
  }
  seed = game.meta.worldSeed
  const give = (id: number, d: Danger[] | null) => {
    const w = waiting.get(id)
    if (!w) return
    waiting.delete(id)
    w.resolve(d ?? w.here())
  }
  worker.onmessage = (e: MessageEvent<{ id: number; dangers?: Danger[]; error?: string }>) => {
    if (e.data.error) console.warn('forecast', e.data.error)
    give(e.data.id, e.data.dangers ?? null)
  }
  worker.onerror = (e) => {
    console.warn('forecast worker failed: working forecasts out here', e.message)
    failed = true
    worker?.terminate()
    worker = null
    for (const id of [...waiting.keys()]) give(id, null)
  }
  worker.postMessage({ seed })
  return worker
}

/** What could go badly for the player's village soon (the ⚠ list). */
export function dangersOff(game: Game, pid: string): Promise<Danger[]> {
  const p = game.state.players[pid]
  if (!p) return Promise.resolve([])
  const now = game.now()
  const here = () => dangers(game.state, game.world, p, now)
  const w = start(game)
  if (!w) return Promise.resolve(here())
  const id = next++
  return new Promise((resolve) => {
    waiting.set(id, { resolve, here })
    w.postMessage({ id, state: game.state, pid, now: now.toISOString() })
  })
}
