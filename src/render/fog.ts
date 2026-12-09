/** Fog of war over land known only from hearsay (a nomad world's gossip): its ground shows, but through a haze, a
 *  pale wash over each hex with wisps of mist lying across it, until someone goes and sees it. Nothing there moves.
 *  (Land nobody has seen or heard of stays black.) Scenery only. */
import { Container, Sprite, Texture } from 'pixi.js'
import { rngFor } from '../world/rng'

/** Nothing moves in the fog of war: the wisps stay where they lie. */
const STILL = true

interface Wisp { s: Sprite; x: number; y: number; phase: number; drift: number; speed: number; base: number }

/** A soft wisp of mist: a long, feathered oval, white fading to nothing. Made once. */
let wisp: Texture | null = null
function wispTexture(): Texture {
  if (wisp) return wisp
  const W = 96, H = 40
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(W / 2, H / 2, 2, W / 2, H / 2, W / 2)
  grad.addColorStop(0, 'rgba(236,240,246,0.95)')
  grad.addColorStop(0.5, 'rgba(226,232,240,0.55)')
  grad.addColorStop(1, 'rgba(220,226,236,0)')
  g.setTransform(1, 0, 0, H / W, 0, 0)
  g.fillStyle = grad
  g.fillRect(0, 0, W, W)
  wisp = Texture.from(c)
  return wisp
}

export class Fog {
  private wisps: Wisp[] = []
  layer = new Container()

  /** Haze over these hexes: each hex's outline as it stands (its top and the cliff below it, to wash), its middle,
   *  and its index (to seed the wisps). */
  build(hexes: { shape: number[][]; x: number; y: number; i: number }[]) {
    for (const c of this.layer.removeChildren()) c.destroy()
    this.wisps = []
    if (!hexes.length) return
    // a pale wash over the hearsay land: each patch of it painted solid on a canvas of its own (feathered at its
    // edge), then laid over the map see-through as one, so it doesn't double up where hexes overlap. (No filters:
    // the canvas renderer, which iPhones use, has none.)
    for (const patch of patches(hexes)) {
      const xs = patch.flatMap((h) => h.shape.flatMap((p) => p.filter((_, k) => k % 2 === 0)))
      const ys = patch.flatMap((h) => h.shape.flatMap((p) => p.filter((_, k) => k % 2 === 1)))
      const pad = 14
      const x0 = Math.floor(Math.min(...xs)) - pad, y0 = Math.floor(Math.min(...ys)) - pad
      const w = Math.ceil(Math.max(...xs)) + pad - x0, hgt = Math.ceil(Math.max(...ys)) + pad - y0
      const c = document.createElement('canvas')
      c.width = w; c.height = hgt
      const g = c.getContext('2d')!
      g.fillStyle = '#dfe5ee'
      g.shadowColor = '#dfe5ee'
      g.shadowBlur = 10
      for (const h of patch) for (const poly of h.shape) {
        g.beginPath()
        for (let k = 0; k < poly.length; k += 2) (k ? g.lineTo : g.moveTo).call(g, poly[k] - x0, poly[k + 1] - y0)
        g.closePath()
        g.fill()
      }
      const sheet = new Sprite(Texture.from(c))
      sheet.x = x0; sheet.y = y0
      sheet.alpha = 0.5
      this.layer.addChild(sheet)
    }
    const tex = wispTexture()
    for (const h of hexes) {
      const rng = rngFor('haze', h.i)
      if (rng() < 0.45) continue
      const s = new Sprite(tex)
      s.anchor.set(0.5)
      s.cullable = true
      const k = 0.7 + rng() * 0.6
      s.scale.set(k, k)
      const p: Wisp = { s, x: h.x + (rng() - 0.5) * 20, y: h.y + (rng() - 0.5) * 8, phase: rng() * Math.PI * 2, drift: 8 + rng() * 10, speed: 0.05 + rng() * 0.07, base: 0.35 + rng() * 0.25 }
      s.x = p.x; s.y = p.y; s.alpha = p.base
      this.layer.addChild(s)
      this.wisps.push(p)
    }
  }

  /** The haze is still, like everything else on land known only from hearsay (kept for a later change of mind). */
  update(t: number, still: boolean) {
    if (still || STILL) return
    for (const p of this.wisps) {
      const a = t * p.speed + p.phase
      p.s.x = p.x + Math.sin(a) * p.drift
      p.s.y = p.y + Math.sin(a * 0.6) * 2
      p.s.alpha = p.base * (0.65 + 0.35 * Math.sin(a * 1.4 + 2))
    }
  }
}

/** Fog of war over land that has been seen but isn't in view now: a dark, see-through wash (the map shows through, dim).
 *  Painted per patch on one canvas, like the haze, so it doesn't double up where hexes overlap. */
export class Dimmer {
  layer = new Container()
  build(hexes: { shape: number[][]; x: number; y: number }[]) {
    for (const c of this.layer.removeChildren()) c.destroy()
    if (!hexes.length) return
    for (const patch of patches(hexes)) {
      const xs = patch.flatMap((h) => h.shape.flatMap((p) => p.filter((_, k) => k % 2 === 0)))
      const ys = patch.flatMap((h) => h.shape.flatMap((p) => p.filter((_, k) => k % 2 === 1)))
      const x0 = Math.floor(Math.min(...xs)) - 2, y0 = Math.floor(Math.min(...ys)) - 2
      const c = document.createElement('canvas')
      c.width = Math.ceil(Math.max(...xs)) + 2 - x0; c.height = Math.ceil(Math.max(...ys)) + 2 - y0
      const g = c.getContext('2d')!
      g.fillStyle = '#12122a'
      for (const h of patch) for (const poly of h.shape) {
        g.beginPath()
        for (let k = 0; k < poly.length; k += 2) (k ? g.lineTo : g.moveTo).call(g, poly[k] - x0, poly[k + 1] - y0)
        g.closePath()
        g.fill()
      }
      const sheet = new Sprite(Texture.from(c))
      sheet.x = x0; sheet.y = y0; sheet.alpha = 0.5
      this.layer.addChild(sheet)
    }
  }
}

/** Hexes in patches: those within two hexes' width of each other together. */
function patches<T extends { x: number; y: number }>(hexes: T[]): T[][] {
  const out: T[][] = []
  for (const h of hexes) {
    const near = out.filter((p) => p.some((q) => Math.abs(q.x - h.x) < 100 && Math.abs(q.y - h.y) < 60))
    if (!near.length) { out.push([h]); continue }
    const merged = near.flat().concat(h)
    for (const p of near) out.splice(out.indexOf(p), 1)
    out.push(merged)
  }
  return out
}
