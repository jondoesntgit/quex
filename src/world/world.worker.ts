/// <reference lib="webworker" />
/** The world, made off the main thread: generated from its seed (or read from this device's saved copy), then, in a
 *  nomad world, its towns and villages laid out one at a time, the ones nearest the player first. Laying out a big
 *  walled town takes a while on a phone, and doing it here keeps the game responsive. Each finished batch is sent
 *  over as it's ready; once all are done the world and its towns are saved on the device, so next time they come at
 *  once. See load.ts for the other side.
 *
 *  in:  { seed } to start; { focus: [col, row] } whenever the player's position is known
 *  out: { t: 'world', world, towns } (towns: those saved, maybe none); { t: 'towns', towns }; { t: 'done' } */
import { generateWorld } from './generate'
import type { Place, World } from './types'
import { layOutTown } from '../render/npcs'
import { townData, type NpcTown } from '../render/npctowns'

type TownMsg = { i: number; town: NpcTown | null }
type Saved = { world: World; towns: TownMsg[] }

const ctx = self as unknown as DedicatedWorkerGlobalScope
let focus: [number, number] | null = null

ctx.onmessage = (e: MessageEvent<{ seed?: string; focus?: [number, number] }>) => {
  if (e.data.focus) focus = e.data.focus
  if (e.data.seed) void start(e.data.seed).catch((err) => ctx.postMessage({ t: 'error', error: String(err) }))
}

async function start(seed: string) {
  const saved = await read(seed)
  if (saved) { ctx.postMessage({ t: 'world', world: saved.world, towns: saved.towns }); ctx.postMessage({ t: 'done' }); return }
  const world = generateWorld(seed)
  // the copy to save: as generated (laying out towns doesn't change the world)
  const pristine = structuredClone(world)
  ctx.postMessage({ t: 'world', world, towns: [] })
  if (!world.nomad) { await write(seed, { world: pristine, towns: [] }); ctx.postMessage({ t: 'done' }); return }
  const todo: Place[] = world.nomad.places.filter((p) => p.centre !== undefined)
  const all: TownMsg[] = []
  let batch: TownMsg[] = []
  let sentAt = performance.now()
  while (todo.length) {
    // the town nearest the player next (or the first, before we know where they are)
    let k = 0
    if (focus) for (let j = 1; j < todo.length; j++) if (dist(todo[j], focus) < dist(todo[k], focus)) k = j
    const p = todo.splice(k, 1)[0]
    const m = { i: p.i, town: townData(layOutTown(world, p)) }
    all.push(m)
    batch.push(m)
    // send what's ready every so often (each batch redraws the map)
    if (performance.now() - sentAt > 300 || !todo.length) { ctx.postMessage({ t: 'towns', towns: batch }); batch = []; sentAt = performance.now() }
    // let a new focus arrive between towns
    await new Promise((r) => setTimeout(r, 0))
  }
  await write(seed, { world: pristine, towns: all })
  ctx.postMessage({ t: 'done' })
}

const dist = (p: Place, [c, r]: [number, number]) => Math.hypot(p.col - c, p.row - r)

// ------------------------------------------------------------------ the device's saved copy
/** Saved worlds are kept for this build of the game only (the worker's own address changes with its code), and
 *  never in development, where the code changes under us. */
const VERSION = import.meta.env.DEV ? null : import.meta.url
const DB = 'quex-worlds', STORE = 'worlds'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function read(seed: string): Promise<Saved | null> {
  if (!VERSION || typeof indexedDB === 'undefined') return null
  try {
    const db = await open()
    return await new Promise<Saved | null>((resolve) => {
      const req = db.transaction(STORE).objectStore(STORE).get(`${seed}|${VERSION}`)
      req.onsuccess = () => resolve((req.result as Saved | undefined) ?? null)
      req.onerror = () => resolve(null)
    })
  } catch { return null }
}

async function write(seed: string, saved: Saved) {
  if (!VERSION || typeof indexedDB === 'undefined') return
  try {
    const db = await open()
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      // drop copies saved by other builds of the game (all within the one transaction, in its own callbacks)
      const keys = store.getAllKeys()
      keys.onsuccess = () => {
        for (const k of keys.result) if (!String(k).endsWith(`|${VERSION}`)) store.delete(k)
        store.put(saved, `${seed}|${VERSION}`)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
      tx.onabort = () => resolve()
    })
  } catch { /* no room, or private browsing: make it again next time */ }
}
