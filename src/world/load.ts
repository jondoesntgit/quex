/** The world for a seed, made by the world worker (world.worker.ts) so the page stays responsive while it's
 *  generated and its towns laid out; the towns arrive after the world, and the map draws each batch as it comes
 *  (npctowns.ts primeTowns). Without workers (or if the worker fails) it's made here, the old way. */
import { generateWorld } from './generate'
import type { World } from './types'
import { primeTowns, setTownsFed, type NpcTown } from '../render/npctowns'

type Msg =
  | { t: 'world'; world: World; towns: { i: number; town: NpcTown | null }[] }
  | { t: 'towns'; towns: { i: number; town: NpcTown | null }[] }
  | { t: 'done' }
  | { t: 'error'; error: string }

export interface WorldLoad {
  world: Promise<World>
  /** where the player is: their towns are laid out first */
  focus(col: number, row: number): void
}

export function loadWorld(seed: string): WorldLoad {
  let worker: Worker | null = null
  try {
    worker = typeof Worker === 'undefined' ? null : new Worker(new URL('./world.worker.ts', import.meta.url), { type: 'module' })
  } catch (e) {
    console.warn('world worker', e)
  }
  if (!worker) return { world: Promise.resolve(generateWorld(seed)), focus: () => {} }
  const w = worker
  let world: World | null = null
  const ready = new Promise<World>((resolve) => {
    const fallback = (why: unknown) => {
      console.warn('world worker failed: making the world here', why)
      w.terminate()
      // the map lays out any towns still missing itself
      if (world) setTownsFed(world, false)
      else resolve(generateWorld(seed))
    }
    w.onerror = (e) => fallback(e.message)
    w.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data
      if (m.t === 'world') {
        world = m.world
        if (world.nomad) setTownsFed(world, true)
        if (m.towns.length) primeTowns(world, m.towns)
        resolve(world)
      } else if (m.t === 'towns' && world) primeTowns(world, m.towns)
      else if (m.t === 'done') { if (world) setTownsFed(world, false); w.terminate() }
      else if (m.t === 'error') fallback(m.error)
    }
  })
  w.postMessage({ seed })
  return { world: ready, focus: (col, row) => w.postMessage({ focus: [col, row] }) }
}
