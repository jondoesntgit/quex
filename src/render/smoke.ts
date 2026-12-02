/** Smoke curling out of chimneys, furnaces and fires: a handful of small round puffs per vent that rise, drift
 *  downwind (east, harder in a gust), swell and fade. Vents come from the building models (tools/smoke_vents.json
 *  -> houses.json -> HouseArt.smoke). Cosmetic only; the map view drives `update` every frame. */
import { Container, Sprite, Texture } from 'pixi.js'
import { gust } from './ambient'

const LIFE = 4.2 // seconds from vent to nothing
let puff: Texture | null = null
/** a small hard-edged disc, drawn once (nearest-neighbour, like the rest of the pixel art) */
function puffTexture(): Texture {
  if (puff) return puff
  const c = document.createElement('canvas')
  c.width = c.height = 6
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'
  for (const [x, y, w, h] of [[1, 0, 4, 6], [0, 1, 6, 4]]) g.fillRect(x, y, w, h)
  puff = Texture.from(c)
  puff.source.scaleMode = 'nearest'
  return puff
}

const hash = (a: number) => { const s = Math.sin(a * 127.1) * 43758.5453; return s - Math.floor(s) }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const grey = (v: number) => (v << 16) | (v << 8) | v

interface Emitter { box: Container; puffs: Sprite[]; size: number; seed: number; x: number; y: number; dust: boolean }
const DUST_LIFE = 1.3 // seconds a mote of sawdust is in the air

export class Smoke {
  private emitters: Emitter[] = []

  clear() { this.emitters = [] }

  /** A vent at (x, y) on the map (its mouth), drawn at `zIndex` in `parent`, with a puff count and swell by `size`. */
  add(parent: Container, x: number, y: number, size: number, zIndex: number, seed: number, dust = false) {
    const box = new Container()
    box.x = x
    box.y = y
    box.zIndex = zIndex
    box.eventMode = 'none'
    const n = dust ? 7 : Math.round(5 + 2 * size)
    const puffs: Sprite[] = []
    for (let k = 0; k < n; k++) {
      const s = new Sprite(puffTexture())
      s.anchor.set(0.5)
      box.addChild(s)
      puffs.push(s)
    }
    parent.addChild(box)
    const e = { box, puffs, size, seed, x, y, dust }
    this.emitters.push(e)
    this.place(e, 0, 0.35)
  }

  /** Sawdust: pale motes thrown up and out from the blade that arc over and fall. */
  private placeDust(e: Emitter, now: number) {
    const n = e.puffs.length
    for (let k = 0; k < n; k++) {
      const t = (((now / DUST_LIFE + k / n + hash(e.seed)) % 1) + 1) % 1
      const p = e.puffs[k]
      const dir = hash(e.seed + k * 3.7 + Math.floor(now / DUST_LIFE + k / n)) // each mote its own throw
      p.x = Math.round((dir * 2 - 0.6) * 9 * t)
      p.y = Math.round(-(10 * t - 11 * t * t) * (0.6 + 0.8 * hash(k + e.seed)))
      p.scale.set(0.5)
      p.alpha = 0.9 * Math.min(1, t * 8) * (1 - t * t)
      p.tint = 0xe6c48a
    }
  }

  private place(e: Emitter, now: number, wind: number) {
    if (e.dust) return this.placeDust(e, now)
    const n = e.puffs.length
    const s = Math.sqrt(e.size)
    for (let k = 0; k < n; k++) {
      const t = (((now / LIFE + k / n + hash(e.seed)) % 1) + 1) % 1 // 0 at the vent, 1 gone
      const p = e.puffs[k]
      // rises quickly at first, slows; drifts downwind with a little waver
      p.x = Math.round(t * (2 + 11 * wind) * (0.6 + 0.4 * s) + Math.sin(now * 1.3 + k * 2.1 + e.seed) * t * 1.6)
      p.y = Math.round(-(Math.sqrt(t) * 13 * s))
      p.scale.set(Math.round((0.5 + t * 1.0) * s * 4) / 4)
      p.alpha = 0.85 * Math.pow(1 - t, 1.3) * Math.min(1, t * 10)
      p.tint = grey(Math.round(lerp(0xe6, 0xa4, t)))
    }
  }

  /** Move every puff; skip vents outside the view (x0..x1, y0..y1 in map px). `still`: leave them where they are. */
  update(now: number, x0: number, y0: number, x1: number, y1: number, still: boolean) {
    if (still) return
    for (const e of this.emitters) {
      if (e.x < x0 - 40 || e.x > x1 + 40 || e.y < y0 - 60 || e.y > y1 + 40) continue
      this.place(e, now, gust(e.x, e.y, now))
    }
  }
}
