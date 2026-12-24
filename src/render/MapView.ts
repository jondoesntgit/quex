/** Pixi map renderer.
 *
 *  Chunky pixels: the canvas is rendered at *art* resolution (1 canvas px =
 *  1 sprite px) and upscaled by CSS with `image-rendering: pixelated`, so
 *  every zoom level >= 1 is a clean integer scale and nothing is smoothed.
 *  Below 1 (overview zooms) the canvas is screen-sized and the scene is
 *  scaled down instead, so the whole continent fits on screen.
 *
 *  Painter's order: rows top to bottom, even columns before odd ones (odd
 *  columns sit half a hex lower). Each hex draws terrain column, river,
 *  then whatever stands on it, so nearer hexes correctly cover farther ones.
 */
import { Application, Container, Culler, ExtensionType, extensions, Graphics, Sprite, type Texture } from 'pixi.js'
import { Ambient, gust } from './ambient'
import { Smoke } from './smoke'
import type { Site } from './footprint'
import { rampKey, shoreEdge, waterEdge } from './ramps'
import { Mountains } from './mountains'
import { Flock } from './flock'
import { Herd } from './herd'
import { mulberry32 } from '../world/rng'
import { extend, riverLayout, roadLayout } from './waterways'
import { drawBridge } from './bridge'
import { hexToPixel, neighbours, pixelToHex, spiral } from '../world/hex'
import type { World } from '../world/types'
import { BUILDINGS, type BuildingId } from '../game/data'
import type { GameState } from '../game/types'
import { clayAt, clayRenews, inTerritory, landAt, pollination, territoryCells } from '../game/reducer'
import { weekSeason } from '../game/calendar'
import { jobs, jobsAtOnce, needOf } from '../game/workers'
import { strongholdsOf } from '../game/strongholds'
import { hasWater } from '../game/water'
import { isDeposit, MOUNTAIN_TERRAIN } from '../world/land'
import { leftAt } from '../game/deposits'
import { drawRocks, poisson, spots, type RockKind } from './rocks'
import { drawCottages } from './cottages'
import { drawCobbles } from './cobbles'
import type { HouseArt } from './houseart'
import { houseSpots, villageSpots, type Spot } from './townlayout'
import { dims as homeDims, hexAt } from '../game/city'
import { People } from './people'
import { Traders } from './traders'
import { HEARTH_TENTS, TENTS_PER_WAGON, isMobile, tentsPitched, trainAt } from '../game/nomad'
import { layOutNext, npcTowns, withNpcs } from './npcs'
import { onTownsReady, townsFed, wallOf, type GatePost, type NpcTown, type WallPiece } from './npctowns'
import { Fog } from './fog'
import { hearsayOf } from '../game/gossip'
import { inView } from './inview'
import type { Atlas } from './atlas'

export interface SceneInput {
  world: World
  state: GameState
  viewer: string | null
  selected: { col: number; row: number } | null
  highlight?: number[] // cells to tint (e.g. valid targets)
  /** a nomad flock's grazing (the tapped pen's): green, brighter where the grass is fuller (left 0..1) */
  pasture?: { i: number; left: number }[]
  blocked?: number[] // cells that can't be settled (too close to a neighbour): dimmed, gently pulsing
  /** a hex someone sent a link to: marked in pink */
  focus?: number
  /** lift the fog (choosing where to found a village) */
  showAll?: boolean
  /** a guest: no player, but sees only what the world's players have explored */
  guest?: boolean
  /** prospecting: dim everything except deposits worth mining or gathering */
  prospect?: boolean
  today: string
}

const BUILDING_SPRITE: Partial<Record<BuildingId, string>> = {
  garden: 'f_farm', field: 'f_farm', irrigation: 'f_farm', orchard: 'f_oak3', mill: 'f_hut',
  shore_fishery: 'f_dock', docks: 'f_dock', harbour: 'f_dock', shipyard: 'f_dock', salt_pans: 'f_farm', smokehouse: 'f_hut',
  quarry: 'f_mine', mine: 'f_mine', kiln: 'f_hut', smelter: 'f_hut', bloomery: 'f_hut', bronze_foundry: 'f_hut',
  lumber_camp: 'f_hut', forager_camp: 'f_hut', hunting_lodge: 'f_hut', charcoal_kiln: 'f_hut', sawmill: 'f_hut',
  pen: 'f_hut', dairy: 'f_hut', weaver: 'f_hut', tailor: 'f_hut', outfitter: 'f_hut',
  house: 'f_cottages', granary: 'f_hut', palisade: 'f_hut', chapel: 'f_hut', library: 'f_hut', market: 'f_village',
}
/** Where tents are pitched round a camp's wagon, as shares of the hex's width from its middle (screen x, y). */
const TENT_SPOTS: [number, number][] = [[-0.34, -0.1], [0.34, -0.08], [-0.3, 0.14]]
/** How far a building's front wall stands in front of its centre (ground px). */
const homeDepth = (key: string) => { try { return homeDims(key)[1] } catch { return 0 } }
const MONSTER_SPRITE = { goblins: 'f_goblins', orcs: 'f_orcs', trolls: 'f_troll', dragon: 'f_dragon' } as const
/** Sprites of things dug into the ground: on a mountain the peak stays and they sit in front of it. */
const DUG = new Set(['f_mine', 'k_quarry', 'k_quarry_2', 'k_quarry_3', 'k_mine_4', 'k_mine_4_c', 'k_mine', 'k_mine_2', 'k_mine_3', 'k_mine_c', 'k_mine_2_c', 'k_mine_3_c'])
/** a mine's way in on a mountainside (carts or not: the slope has none) */
const slopeOf = (name: string) => `${name.replace(/_c$/, '')}_slope`

/** 3x5 pixel digits, for the road planner's priority numbers. */
const DIGITS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'], '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'], '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '010', '010', '010'], '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
}
/** A little brown badge with a priority number, centred on (cx, cy). */
function badge(g: Graphics, cx: number, cy: number, n: number) {
  const txt = String(n)
  const w = txt.length * 4 - 1
  const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - 3)
  g.rect(x0 - 2, y0 - 2, w + 4, 9).fill({ color: 0x141424 })
  g.rect(x0 - 1, y0 - 1, w + 2, 7).fill({ color: 0xe8b860 })
  ;[...txt].forEach((ch, k) => {
    DIGITS[ch].forEach((row, ry) => {
      for (let c = 0; c < 3; c++) if (row[c] === '1') g.rect(x0 + k * 4 + c, y0 + ry, 1, 1).fill({ color: 0x141424 })
    })
  })
}

/** frames a second while nobody is touching the map */
const IDLE_FPS = 30

export class MapView {
  app = new Application()
  root = new Container()
  cells = new Container()
  overlay = new Container()
  /** the white outline on the tapped hex: redrawn alone, so a tap doesn't rebuild the scene */
  private selection = new Graphics()
  private sceneKey: unknown[] | null = null
  /** each laid-out city's layer (buildings and villagers sorted by how far forward they stand), by village */
  private townLayers = new Map<string, Container>()
  private revealedNow: Set<number> = new Set()
  people!: People
  traders!: Traders
  /** sheep and shepherds at the pens */
  flock!: Flock
  /** deer on hexes rich in game */
  herd!: Herd
  /** surf, glints, swaying trees, shimmering fields */
  ambient!: Ambient
  /** mountain ranges drawn from one height map (cached per world) */
  private mountains: Mountains | null = null
  zoom = typeof window !== "undefined" && window.innerWidth < 700 ? 1 : 2
  /** CSS upscale of the canvas (zoom >= 1) */
  private get cssScale() { return Math.max(1, this.zoom) }
  /** scene scale inside the canvas (zoom < 1) */
  private get sceneScale() { return Math.min(1, this.zoom) }
  camX = 0
  camY = 0
  private host!: HTMLElement
  private ro?: ResizeObserver
  private last: SceneInput | null = null
  /** a tap: the hex, and where on the map's plane (px, unlifted) it landed */
  onSelect: (col: number, row: number, x?: number, y?: number) => void = () => {}

  atlas: Atlas
  /** the Blender houses (villages and House buildings); without them the older drawings are used */
  houses: HouseArt | null
  constructor(atlas: Atlas, houses: HouseArt | null = null) {
    this.atlas = atlas
    this.houses = houses
    this.people = new People(atlas.meta.size, atlas.meta.tier)
    // a villager at a door: open the nearest home's front door for a moment
    this.people.onDoor = (vid, x, y) => {
      let best: (typeof this.doors)[number] | null = null, bd = 18
      for (const d of this.doors) {
        if (d.vid !== vid) continue
        const dist = Math.hypot(d.x - x, (d.y - y) * 1.5)
        if (dist < bd) { bd = dist; best = d }
      }
      if (best && !this.stillSails) { best.s.texture = best.open; best.until = performance.now() / 1000 + 0.7 }
    }
    this.traders = new Traders(atlas)
    this.flock = new Flock(atlas.meta.size, atlas.meta.tier)
    this.herd = new Herd(atlas.meta.size, atlas.meta.tier)
  }

  get W() { return this.atlas.meta.size }

  /** Buildings on a hex from the house sheet: soft shadows, then each sprite with its ground point at
   *  its spot (back to front). One container, so the whole group sorts as one thing in the hex. */
  private stand(spots: Spot[], cx: number, cy: number, alpha: number, dim: boolean, zIndex: number) {
    const art = this.houses
    if (!art) return
    const group = new Container()
    const shadows = new Graphics()
    const sprites: Sprite[] = []
    for (const sp of [...spots].sort((a, b) => a.y - b.y)) {
      const t = art.tex(sp.key)
      if (!t) continue
      const s = new Sprite(t)
      s.anchor.set(art.anchor.x / art.anchor.w, art.anchor.y / art.anchor.h)
      s.x = Math.round(cx + sp.x)
      s.y = Math.round(cy + sp.y)
      const half = sp.key === 'well' ? 4 : sp.key[0] === 't' ? 10 : 12
      shadows.ellipse(s.x + 2, s.y + 1, half, 2.5).fill({ color: 0x28281e, alpha: 0.25 })
      sprites.push(s)
    }
    group.addChild(shadows, ...sprites)
    group.alpha = alpha
    group.cullable = true
    if (dim) group.tint = DIM
    group.zIndex = zIndex
    this.cells.addChild(group)
  }

  async mount(host: HTMLElement) {
    this.host = host
    // villagers live inside `cells` so they sort into the painter's order with trees and houses
    this.cells.sortableChildren = true
    this.root.addChild(this.cells, this.fog.layer, this.overlay, this.selection)
    await this.startRenderer()
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    document.addEventListener('visibilitychange', this.onVisible)
  }

  /** Create the Pixi app and canvas. Also used to rebuild after the GPU context
   *  is lost (laptop sleep, graphics switch) and the browser doesn't give it
   *  back: the scene and the tile images are still in memory, so no network. */
  private async startRenderer(): Promise<void> {
    // WebGL by default (its context loss/restore is the best supported path);
    // ?renderer=canvas|webgl|webgpu overrides, and a failed texture check
    // below falls back to the canvas renderer.
    await this.app.init({ width: 10, height: 10, antialias: false, background: '#141424', resolution: 1, roundPixels: true, preference: this.preference })
    if (this.preference !== 'canvas' && !this.texturesWork()) {
      console.warn(`Tiles render blank with ${this.preference}: switching to the canvas renderer`)
      this.app.destroy({ removeView: true }, { children: false, texture: false, textureSource: false })
      this.app = new Application()
      this.preference = 'canvas'
      return this.startRenderer()
    }
    const c = this.app.canvas
    // one art pixel spare on every side: the camera's fraction of a pixel is a CSS shift (see applyCamera)
    c.style.position = 'absolute'
    c.style.left = '0'
    c.style.top = '0'
    c.style.willChange = 'transform'
    c.style.imageRendering = 'pixelated'
    c.style.touchAction = 'none'
    c.style.display = 'block'
    this.host.appendChild(c)
    c.addEventListener('webglcontextlost', () => {
      // Pixi asks for the context back; if the browser doesn't return it soon, rebuild
      clearTimeout(this.lostTimer)
      this.lostTimer = setTimeout(() => { if (this.contextLost()) void this.rebuild() }, 1500)
    })
    c.addEventListener('webglcontextrestored', () => clearTimeout(this.lostTimer))
    this.app.ticker.add((t) => {
      // while a finger drags the map, everything holds still: the frame goes to moving the picture
      if (this.dragging) return
      if (this.unsettlable.length) {
        const k = (1 - Math.cos((performance.now() / 1000) * (2 * Math.PI / UNSETTLABLE.period))) / 2
        const a = UNSETTLABLE.lo + (UNSETTLABLE.hi - UNSETTLABLE.lo) * k
        for (const g of this.unsettlable) g.alpha = a
      }
      this.fog.update(performance.now() / 1000, this.stillSails)
      this.people.update(Math.min(0.1, t.deltaMS / 1000))
      this.traders.update(Date.now())
      this.flock.update(Math.min(0.1, t.deltaMS / 1000))
      // deer only move where the camera is looking (scene px; the scene shrinks below zoom 1)
      if (this.host) {
        const k = this.zoom
        this.herd.update(Math.min(0.1, t.deltaMS / 1000), [this.camX, this.camY, this.camX + this.host.clientWidth / k, this.camY + this.host.clientHeight / k])
      }
      // new animated pieces came into view: draw them once now (see settle)
      if (this.stepAmbient()) { this.recull(); this.app.render() }
    })
    // villagers, smoke and sails move well enough at half the screen's rate, and the page's own taps then don't
    // wait behind the map; a finger on the map gets every frame (see bindInput)
    this.app.ticker.maxFPS = IDLE_FPS
    this.app.stage.addChild(this.root)
    this.resize()
    this.bindInput()
  }

  /** Renderer to try first (see startRenderer): WebGL everywhere, iPhones and iPads too (they used the canvas
   *  renderer for a while after WebGL drew blank tiles there; the atlas is now decoded the way iOS handles, and the
   *  texture check still falls back to the canvas renderer if tiles come out blank). */
  preference: 'webgl' | 'webgpu' | 'canvas' = (() => {
    const r = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('renderer') : null
    if (r === 'canvas' || r === 'webgpu' || r === 'webgl') return r
    return 'webgl'
  })()

  /** Draw one grass tile off-screen and read it back: some phone GPUs leave
   *  textures blank (flat white quads). A real tile has many colours. */
  private texturesWork(): boolean {
    const t = this.atlas.tex('t_grass_0')
    if (!t) return true
    try {
      const s = new Sprite(t.texture)
      const { pixels } = this.app.renderer.extract.pixels({ target: s })
      s.destroy()
      const seen = new Set<number>()
      for (let i = 0; i < pixels.length; i += 4 * 7) if (pixels[i + 3] > 200) seen.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2])
      return seen.size >= 3
    } catch (e) {
      console.warn('texture check failed', e)
      return true // can't tell: keep the renderer we have
    }
  }

  /** Windmill sails: each turns at the wind's pace (gusts roll across the land), a frame per step of its turn. */
  private spinners: { s: Sprite; frames: Texture[]; at: number; x: number; y: number; water?: boolean }[] = []
  private spunAt = 0
  /** city homes' doors: the open-door sprite shows for a moment as a villager goes in or out (people.ts onDoor) */
  private doors: { s: Sprite; shut: Texture; open: Texture; x: number; y: number; vid: string; until: number }[] = []
  /** smoke from chimneys, furnaces and fires */
  private smoke = new Smoke()
  private stillSails = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  /** People, carts and animals in fog of war fade away as they walk into it (and back in as they walk out): where they
   *  are is checked a couple of times a second, and their opacity eases towards it every frame. */
  private walkerGoal = new WeakMap<object, number>()
  private fadeWalkers(now: number, dt: number) {
    const fog = this.fogNow, world = this.last?.world
    const nodes = [...this.people.nodes(), ...this.traders.nodes(), ...this.flock.nodes(), ...this.herd.nodes()]
    const check = now - this.fogTintAt >= 0.4
    if (check) this.fogTintAt = now
    const tier = this.atlas.meta.tier
    for (const n of nodes) {
      if (check) {
        let goal = 1
        if (fog && world) {
          const h = pixelToHex(n.x, n.y, this.W)
          const t = world.cells[h.row * world.width + h.col]?.tier ?? 0
          const g = pixelToHex(n.x, n.y + t * tier, this.W)
          const i = g.row * world.width + g.col
          if (this.revealedNow.has(i) && !fog.has(i)) goal = 0
        }
        this.walkerGoal.set(n, goal)
      }
      const goal = this.walkerGoal.get(n) ?? 1
      if (n.alpha !== goal) n.alpha = goal > n.alpha ? Math.min(goal, n.alpha + dt * 2.5) : Math.max(goal, n.alpha - dt * 2.5)
    }
  }

  private spin() {
    const now = performance.now() / 1000
    for (const d of this.doors) if (d.until && now > d.until) { d.s.texture = d.shut; d.until = 0 }
    const dt = Math.min(0.1, this.spunAt ? now - this.spunAt : 0)
    this.spunAt = now
    this.fadeWalkers(now, dt)
    if (this.stillSails) return
    for (const w of this.spinners) {
      // a quarter turn every 2-5 s, with the gusts
      w.at = (w.at + dt * (w.water ? 1.3 : 0.2 + 0.35 * gust(w.x, w.y, now))) % 1
      const tex = w.frames[Math.floor(w.at * w.frames.length) % w.frames.length]
      if (w.s.texture !== tex) w.s.texture = tex
    }
  }

  /** Keep the animated pieces around the camera and move them; true if it had to build new ones. */
  private stepAmbient(): boolean {
    this.spin()
    if (!this.ambient || !this.host) return false
    const z = this.zoom
    this.smoke.update(performance.now() / 1000, this.camX, this.camY, this.camX + this.host.clientWidth / z, this.camY + this.host.clientHeight / z, this.stillSails)
    const built = this.ambient.view(this.cells, this.camX, this.camY, this.camX + this.host.clientWidth / z, this.camY + this.host.clientHeight / z, this.sceneScale)
    this.ambient.update(performance.now() / 1000, this.sceneScale)
    return built
  }

  /** Draw a freshly rebuilt scene before the browser shows it. Pixi leaves Graphics made since the
   *  last frame out of the first frame that meets them (cobbles, borders, rocks, roads), so a
   *  rebuild flashed for one frame without them. Rendering twice here means only the second,
   *  complete picture ever reaches the screen. */
  private settle() {
    if (!this.app?.renderer) return
    this.stepAmbient()
    this.recull()
    this.app.render()
    this.app.render()
  }

  private lostTimer?: ReturnType<typeof setTimeout>
  /** the fog of war's haze, over land known only from hearsay */
  private fog = new Fog()
  /** a nomad world: the hexes in view now (the rest of what has been seen is dimmed); null elsewhere */
  private fogNow: Set<number> | null = null
  private fogTintAt = 0
  /** hexes known only from hearsay: drawn still */
  private hearsay = new Set<number>()
  /** re-draws the map each minute while a wagon train is on the road */
  private trainTimer?: ReturnType<typeof setInterval>
  private rebuilding = false
  /** shades over land too close to a neighbour, while choosing where to settle */
  private unsettlable: Graphics[] = []

  private contextLost(): boolean {
    const gl = (this.app.renderer as unknown as { gl?: WebGLRenderingContext }).gl
    return !!gl && gl.isContextLost()
  }

  /** Coming back to the tab (e.g. opening the laptop): make sure the map can draw. */
  private onVisible = () => {
    if (document.visibilityState === 'visible' && this.contextLost()) void this.rebuild()
  }

  private async rebuild() {
    if (this.rebuilding) return
    this.rebuilding = true
    try {
      this.app.stage.removeChild(this.root)
      // drop the dead renderer but keep our scene, textures and tile images
      this.app.destroy({ removeView: true }, { children: false, texture: false, textureSource: false })
      this.app = new Application()
      await this.startRenderer()
      if (this.last) this.render(this.last)
    } finally {
      this.rebuilding = false
    }
  }

  destroy() {
    this.gone = true
    this.ro?.disconnect()
    document.removeEventListener('visibilitychange', this.onVisible)
    clearTimeout(this.lostTimer)
    clearInterval(this.trainTimer)
    clearTimeout(this.townTimer)
    this.townsCame()
    this.app.destroy(true, { children: true })
  }

  resize() {
    const z = this.cssScale
    const w = Math.max(1, Math.ceil(this.host.clientWidth / z)) + 2 * PAD
    const h = Math.max(1, Math.ceil(this.host.clientHeight / z)) + 2 * PAD
    this.app.renderer.resize(w, h)
    const c = this.app.canvas
    c.style.width = `${w * z}px`
    c.style.height = `${h * z}px`
    this.applyCamera()
  }

  /** step through ZOOMS: +1 in, -1 out */
  zoomStep(dir: number, anchor?: { x: number; y: number }) {
    const k = ZOOMS.indexOf(this.zoom)
    this.setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, k + dir))], anchor)
  }

  setZoom(z: number, anchor?: { x: number; y: number }) {
    // snap to the nearest level (in log space, so pinches feel even)
    const nz = ZOOMS.reduce((best, l) => (Math.abs(Math.log(l / z)) < Math.abs(Math.log(best / z)) ? l : best))
    if (nz === this.zoom) return
    // keep the art pixel under the anchor (CSS px) fixed
    const ax = anchor?.x ?? this.host.clientWidth / 2
    const ay = anchor?.y ?? this.host.clientHeight / 2
    const wx = this.camX + ax / this.zoom
    const wy = this.camY + ay / this.zoom
    this.zoom = nz
    this.camX = wx - ax / nz
    this.camY = wy - ay / nz
    this.resize()
  }

  /** Make sure a hex shows above a bottom sheet covering the screen below `topFrac` of its height: if it's lower
   *  (or off the top), move the map up or down just enough to put it at a third of the way down. */
  keepAbove(col: number, row: number, tier = 0, topFrac = 0.45) {
    const p = hexToPixel(col, row, this.W)
    const h = this.host.clientHeight
    const y = (p.y - tier * this.atlas.meta.tier - this.camY) * this.zoom
    if (y > 40 && y < h * topFrac) return
    this.camY = p.y - tier * this.atlas.meta.tier - (h * 0.3) / this.zoom
    this.applyCamera()
  }

  /** Where a hex's centre is on screen, in CSS px from the map's top left (for review scripts: e2e/look.mjs). */
  screenOf(col: number, row: number) {
    const p = hexToPixel(col, row, this.W)
    const tier = this.last?.world.cells[row * this.last.world.width + col]?.tier ?? 0
    return { x: (p.x - this.camX) * this.zoom, y: (p.y - tier * this.atlas.meta.tier - this.camY) * this.zoom, hex: this.W * this.zoom }
  }

  /** yFrac: where on screen the hex should land (0 = top). Phones keep it
   *  above the bottom sheet. */
  centreOn(col: number, row: number, tier = 0, yFrac = this.host.clientWidth < 900 ? 0.27 : 0.5) {
    const p = hexToPixel(col, row, this.W)
    this.camX = p.x - this.host.clientWidth / this.zoom / 2
    this.camY = p.y - tier * this.atlas.meta.tier - (this.host.clientHeight / this.zoom) * yFrac
    this.applyCamera()
  }

  /** The scene is drawn at whole canvas pixels (crisp pixel art), and the canvas is a little larger than the map
   *  (PAD canvas pixels each side). The camera's fraction of a canvas pixel moves the canvas itself, by a CSS
   *  transform the browser does for free, so a drag glides instead of jumping a whole (zoom-sized) pixel at a time. */
  /** what's on screen may have changed: check what to hide off-screen before the next frame (see LazyCuller) */
  private recull() { (this.app as Application & { cullDirty?: boolean }).cullDirty = true }

  private applyCamera() {
    this.recull()
    const s = this.sceneScale, z = this.cssScale
    const px = this.camX * s, py = this.camY * s
    const fx = Math.floor(px), fy = Math.floor(py)
    this.root.scale.set(s)
    this.root.x = PAD - fx
    this.root.y = PAD - fy
    // snap the shift to device pixels, so the art's pixels keep their size
    const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1
    const tx = Math.round(-(PAD + px - fx) * z * dpr) / dpr
    const ty = Math.round(-(PAD + py - fy) * z * dpr) / dpr
    const c = this.app?.canvas
    if (c) c.style.transform = `translate(${tx}px, ${ty}px)`
  }
  /** a finger is dragging the map (see bindInput) */
  private dragging = false

  // ---------------------------------------------------------------- scene

  private drawSelection(input: SceneInput) {
    const g = this.selection
    g.clear()
    if (!input.selected) return
    const { col, row } = input.selected
    const { world } = input
    const i = row * world.width + col
    const cell = world.cells[i]
    if (!cell) return
    const p = hexToPixel(col, row, this.W)
    const tier = this.revealedNow.has(i) ? cell.tier : 0
    const cs = hexCorners(p.x, p.y - tier * this.atlas.meta.tier, this.W)
    g.poly(cs.flat(), true).stroke({ width: 2, color: 0xffffff })
  }

  /** a town is being laid out (see moreTowns) */
  private townTimer?: ReturnType<typeof setTimeout>
  /** Lay out the seen towns not yet laid out, one at a time between frames, the one nearest the middle of the screen
   *  first, redrawing as each is ready (laying out a big walled town takes a moment). */
  private moreTowns(world: World, revealed: Set<number>) {
    // the world worker is laying them out: they come by onTownsReady
    if (this.townTimer || townsFed(world)) return
    this.townTimer = setTimeout(() => {
      this.townTimer = undefined
      if (!this.host || !this.last || this.last.world !== world) return
      const mid = pixelToHex(this.camX + this.host.clientWidth / this.zoom / 2, this.camY + this.host.clientHeight / this.zoom / 2, this.W)
      if (!layOutNext(world, revealed, mid.col, mid.row)) return
      this.sceneKey = null
      this.render(this.last)
    }, 0)
  }
  /** towns laid out by the world worker have come: draw them (once per batch) */
  private townsCame = onTownsReady((world) => {
    if (this.townTimer || this.last?.world !== world) return
    this.townTimer = setTimeout(() => {
      this.townTimer = undefined
      if (!this.last || this.last.world !== world) return
      this.sceneKey = null
      this.render(this.last)
    }, 0)
  })

  render(input: SceneInput) {
    // only the selection changed (a tap): move the outline, keep the scene as it is
    // wagon trains on the road move on by the minute
    const rolling = Object.values(input.state.villages).some((v) => v.trek)
    if (rolling && !this.trainTimer) this.trainTimer = setInterval(() => { if (this.last) this.render(this.last) }, 60_000)
    if (!rolling && this.trainTimer) { clearInterval(this.trainTimer); this.trainTimer = undefined }
    const key = [input.world, input.state, input.state.version, input.viewer, input.focus, input.showAll, input.guest, input.prospect, input.today, input.highlight?.join(','), input.pasture?.map((x) => `${x.i}:${x.left.toFixed(2)}`).join(','), input.blocked, rolling ? Math.floor(Date.now() / 60_000) : 0]
    const same = this.sceneKey && key.every((k, n) => k === this.sceneKey![n])
    this.last = input
    if (same) { if (!this.buildQueued) this.drawSelection(input); return }
    this.sceneKey = key
    // the first picture at once; after that, the tap that changed something paints its own change first and the
    // map follows a frame later (rebuilding the scene takes a while on a phone), once for any number of changes
    if (!this.builtOnce) { this.builtOnce = true; this.build(input); return }
    if (this.buildQueued) return
    this.buildQueued = true
    requestAnimationFrame(() => setTimeout(() => {
      this.buildQueued = false
      if (!this.gone && this.last) this.build(this.last)
    }, 0))
  }
  private builtOnce = false
  private buildQueued = false
  private gone = false

  private build(input: SceneInput) {
    const { world, state, viewer } = input
    const { tier: TP } = this.atlas.meta
    const W = this.W
    const walkers = new Set<unknown>([...this.people.nodes(), ...this.traders.nodes(), ...this.flock.nodes(), ...this.herd.nodes()])
    // villagers walking in a city live in its town layer: take them out before the layer goes
    for (const layer of this.townLayers.values()) for (const c of [...layer.children]) if (walkers.has(c)) layer.removeChild(c)
    this.townLayers.clear()
    for (const c of this.cells.removeChildren()) if (!walkers.has(c)) c.destroy({ children: true })
    this.ambient ??= new Ambient(W)
    if (!this.mountains || (this.mountains as unknown as { world: World }).world !== world) this.mountains = new Mountains(world, W, TP)
    this.ambient.reset()
    // choosing a site shows the whole world at once: keep that screen still (and quick)
    const animate = !input.showAll
    this.overlay.removeChildren().forEach((c) => c.destroy())
    this.unsettlable = []

    const revealed = visibleSet(input)
    this.revealedNow = revealed
    // a nomad world: land seen before but out of view now is dimmed (not while choosing a site, or as a guest)
    const fogNow = world.nomad && !input.showAll && !input.guest && input.viewer ? inView(world, input.state) : null
    this.fogNow = fogNow && fogNow.size ? fogNow : null
    /** where things live and move (people, game, carts): only what is in view; everything else seen stays, dimmed and still */
    const shown = this.fogNow ? new Set([...revealed].filter((i) => this.fogNow!.has(i))) : revealed
    // land known only from hearsay (gossip) is drawn still: nothing moves there, no people, no water, no smoke
    // (each player's own: the land their camp heard of; a guest, or anyone choosing a site, sees none)
    this.hearsay = new Set(input.showAll || input.guest ? [] : hearsayOf(input.state, input.viewer))
    const hearsay = this.hearsay
    /** hexes where things live and move: everything drawn, less the hearsay */
    const alive = hearsay.size || this.fogNow ? new Set([...shown].filter((i) => !hearsay.has(i))) : revealed
    // draw box: revealed bounds + margin of fog
    let c0 = Infinity, r0 = Infinity, c1 = -Infinity, r1 = -Infinity
    for (const i of revealed) {
      const c = i % world.width, r = Math.floor(i / world.width)
      c0 = Math.min(c0, c); c1 = Math.max(c1, c); r0 = Math.min(r0, r); r1 = Math.max(r1, r)
    }
    const M = 4
    c0 = Math.max(0, c0 - M); r0 = Math.max(0, r0 - M)
    c1 = Math.min(world.width - 1, c1 + M); r1 = Math.min(world.height - 1, r1 + M)

    // lookup tables for things standing on hexes
    const things = new Map<number, { name: string; alpha?: number; /** a wagon's canvas in its camp's colour */ tint?: number; /** tents pitched round it */ tents?: number; /** a field's crop rows, tinted by what grows in them */ crop?: number; /** a beehive's bees: how many, and the hexes they fly out to */ bees?: { n: number; to: { col: number; row: number }[] } }>()
    /** a camp's colour: the player's own border colour, else the borders' defaults */
    const campColor = (v: { playerId: string }) => {
      const own = state.players[v.playerId]?.colors?.border
      return own ? parseInt(own.slice(1), 16) : v.playerId === viewer ? 0xfff070 : 0xff90c0
    }
    /** building hexes' walking grids, by hex */
    const sites = new Map<number, Site>()
    // a building nobody works in today gives off no smoke or sawdust: the hands every camp or village puts in each
    const season = input.today ? weekSeason(input.today) : null
    const worked = new Set<string>()
    if (season) jobsAtOnce(() => { for (const v of Object.values(state.villages)) for (const [id, n] of Object.entries(jobs(v, season))) if (n > 0) worked.add(id) })
    /** hexes of finished buildings that want hands and have none */
    const unworked = new Set<number>()
    this.spinners = []
    this.doors = []
    this.smoke.clear()
    const idx = (c: number, r: number) => r * world.width + c
    // the Blender-rendered building or camp (`k_…` in the house sheet) where there is one, else the atlas's
    const own = (key: string, fallback: string) => (this.houses?.tex(key) ? key : fallback)
    for (const l of state.lairs) if (!l.cleared) things.set(idx(l.col, l.row), { name: own(`k_lair_${l.kind}`, MONSTER_SPRITE[l.kind]) })
    for (const v of Object.values(state.villages)) {
      // a wagon train on the road: the hearth wagon on the hex it has reached, the others queued behind it
      const train = v.nomad && v.trek ? trainAt(v, Date.now()) : null
      // a camp's tents, pitched round its hearth wagon (2) and living wagons (3 each) while it's camped
      let tentsLeft = v.nomad && !v.trek ? tentsPitched(v) : 0
      const pitch = (most: number) => { const n = Math.min(most, tentsLeft); tentsLeft -= n; return n }
      const hearthTents = pitch(HEARTH_TENTS)
      for (const b of v.buildings) {
        const i = (train && isMobile(v, b) ? train.wagons.find((w) => w.id === b.id)?.i : undefined) ?? idx(b.col, b.row)
        // a pier runs to the shore hex that holds it up: the sprite for that edge
        const key = b.type === 'docks' || b.type === 'harbour'
          ? `k_${b.type}${b.type === 'docks' && (b.level ?? 1) > 1 ? `_${Math.min(3, b.level!)}` : ''}_r${shoreEdge(world, i, W, (j) => inTerritory(v, world.cells[j].col, world.cells[j].row))}`
          // a quarry cut deeper; marble from its third level
          : b.type === 'quarry' ? `k_quarry${(b.depth ?? 1) > 1 ? `_${Math.min(3, b.depth!)}` : ''}`
          // a manured field: a muck heap at the corner
          : b.type === 'irrigation' && (b.level ?? 1) > 1 ? 'k_irrigation_2'
          : b.type === 'shipyard' ? `k_shipyard_r${waterEdge(world, i, W)}` // its slipway runs down to the water
          // a timbered shaft at level 2, a headframe tower at 3; carts on rails once the village has mine carts
          : b.type === 'mine' ? `k_mine${(b.depth ?? 1) > 1 ? `_${Math.min(4, b.depth!)}` : ''}${(v.goods.mine_cart ?? 0) >= 1 ? '_c' : ''}`
          // a beehive has more skeps at each level
          : b.type === 'beehive' ? `k_beehive${(b.level ?? 1) > 1 ? `_${b.level}` : ''}`
          // a charcoal kiln at level 2 has brick beehive ovens: the coke oven
          : b.type === 'charcoal_kiln' && (b.level ?? 1) > 1 ? 'k_coke_oven'
          // a stable with a hayloft
          : b.type === 'stable' && (b.level ?? 1) > 1 ? 'k_stable_2'
          // a workshop wagon shows its fitting
          : b.type === 'workshop_wagon' ? `k_workshop_wagon${b.fitting ? `_${b.fitting}` : ''}`
          : this.houses?.tex(`k_${b.type}_${b.order}`) ? `k_${b.type}_${b.order}` : `k_${b.type}` // a workshop shows what it's making
        if (season && b.progress >= 1 && needOf(b) > 0 && !worked.has(b.id)) unworked.add(i)
        const tents = b.type === 'living_wagon' && b.progress >= 1 && !train ? pitch(TENTS_PER_WAGON) : 0
        const crop = BUILDINGS[b.type].crops && b.order ? CROP_TINT[b.order] : undefined
        // bees fly out to the crops they pollinate, as far as the hive reaches
        const bees = b.type === 'beehive' && b.progress >= 1 ? { n: 2 + 2 * (b.level ?? 1), to: Object.values(state.villages).flatMap((o) => o.buildings).filter((x) => x.progress >= 1 && pollination(state, x, 'summer', [b]) > 1).map((x) => ({ col: x.col, row: x.row })) } : undefined
        things.set(i, { ...(bees ? { bees } : {}), name: own(key.startsWith('k_mine_4') && !this.houses?.tex(key) ? key.replace('k_mine_4', 'k_mine_3') : key, BUILDING_SPRITE[b.type] ?? 'f_hut'), alpha: b.progress < 1 ? 0.55 : 1, ...(BUILDINGS[b.type].wagon ? { tint: campColor(v) } : {}), ...(tents ? { tents } : {}), ...(crop !== undefined ? { crop } : {}) })
        // a mine at the foot of a mountain digs into it: its way in shows on the slope next door
        if (b.dig !== undefined && b.dig !== i && !things.has(b.dig)) things.set(b.dig, { name: own(key.replace(/_c$/, ''), 'f_mine'), alpha: b.progress < 1 ? 0.55 : 1 })
        // where people and roads can go on the hex, from the building's model (not on a mountainside)
        const site = this.houses?.site(key)
        if (site && !MOUNTAIN_FEATURE.has(world.cells[i].feature ?? '')) sites.set(i, site)
      }
      for (const o of v.outposts) things.set(idx(o.col, o.row), { name: 'f_hut' })
      // the hearth wagon (at sea, the train's own ship), and the camp's ships moored offshore
      const at = train ? train.hearth : idx(v.col, v.row)
      if (v.nomad) things.set(at, { name: world.cells[at].tier === 0 ? own('k_moored_ship', 'f_dock') : own('k_hearth_wagon', 'f_village'), tint: campColor(v), ...(hearthTents ? { tents: hearthTents } : {}) })
      for (const m of v.moored ?? []) if (!things.has(idx(m.col, m.row))) things.set(idx(m.col, m.row), { name: own('k_moored_ship', 'f_dock'), tint: campColor(v) })
      else things.set(idx(v.col, v.row), { name: this.houses ? 'f_townhouses' : 'f_village' })
    }
    // a nomad world's trading posts, ferry landings, castles and the goal town, and its old mines
    if (world.nomad) {
      // the big town looks like Dawnhaven, the regent's quay is a castle, a bare landing a ferry landing, the slipway a shipyard
      const SPRITE: Partial<Record<string, string>> = { town: 'k_goal', regent: 'k_castle', landing: 'k_ferry', mine: 'k_mine_2', lumber: 'k_sawmill' }
      for (const pl of world.nomad.places) {
        // an outpost's cottages round its mine or mill
        if (pl.centre === undefined) for (const h of pl.hexes ?? []) if (h !== pl.i && revealed.has(h) && !things.has(h)) things.set(h, { name: 'f_cottages' })
        if (!revealed.has(pl.i) || things.has(pl.i)) continue
        // a town or village is its streets (laid out below); a ferry village keeps its pier
        if (pl.centre !== undefined && pl.kind !== 'ferry') continue
        const key = pl.kind === 'slipway' ? `k_shipyard_r${waterEdge(world, pl.i, W)}` : SPRITE[pl.kind] ?? `k_${pl.kind}`
        things.set(pl.i, { name: own(key, 'f_village') })
      }
      // old buildings left standing: drawn faded (nobody's), at the level they were left at
      for (const m of world.nomad.mines) if (revealed.has(m.i) && !things.has(m.i)) {
        const lv = m.level ?? 1
        const key = m.kind === 'docks' ? `k_docks${lv > 1 ? `_${Math.min(3, lv)}` : ''}_r${shoreEdge(world, m.i, W, (j) => world.cells[j].tier > 0)}`
          : m.kind === 'beehive' ? `k_beehive${lv > 1 ? `_${lv}` : ''}` : m.kind ? `k_${m.kind}` : 'k_mine_old'
        things.set(m.i, m.kind ? { name: own(key, BUILDING_SPRITE[m.kind] ?? 'f_hut'), alpha: 0.7 } : { name: own(key, 'f_mine') })
      }
    }

    // cobbled hexes: every village's city (its square, and every hex laid with cobblestone since), and
    // the homes built on them, by the hex each stands in
    const cobbled = new Set<number>()
    const homesByHex = new Map<number, Spot[]>()
    /** cities laid out in the city (well and homes on the cobbles): everything standing there, by village */
    const towns: { vid: string; hexes: number[]; spots: { key: string; x: number; y: number; front: number; hex: number }[]; npc?: NpcTown }[] = []
    /** villages whose square is laid out across the city: no fixed picture on the village hex */
    const squareLaidOut = new Set<number>()
    // a nomad world's towns and villages, laid out on their streets like a player's city (scenery: see npctowns.ts)
    // (only those laid out already: the rest follow one by one, so the map shows at once, see moreTowns)
    const npcCities = world.nomad ? npcTowns(world, revealed, true) : []
    if (world.nomad) this.moreTowns(world, revealed)
    /** their cobbled hexes */
    const npcCobbles = new Set(npcCities.flatMap((t) => t.city ?? []))
    for (const v of [...Object.values(state.villages), ...npcCities]) {
      if (!v.nomad) cobbled.add(idx(v.col, v.row)) // a wagon camp stands on the grass
      if (v.starter) squareLaidOut.add(idx(v.col, v.row))
      for (const c of v.city ?? []) cobbled.add(c)
      const vp = hexToPixel(v.col, v.row, W)
      // the square's well, when it's laid out in the city (and not the fixed picture)
      const spots = [...(v.homes ?? []).map((h) => ({ key: h.key + (h.side === 'back' && /^[cht]_/.test(h.key) ? '_b' : ''), x: h.x, y: h.y, base: h.key })), ...(v.starter ? [{ key: 'well', x: v.starter.x, y: v.starter.y, base: 'well' }] : [])]
      if (v.starter) {
        // drawn together, each by how far forward it stands, with the villagers walking among them
        const town = { vid: v.id, hexes: [...new Set([idx(v.col, v.row), ...(v.city ?? [])])], spots: [] as { key: string; x: number; y: number; front: number; hex: number }[], npc: 'place' in v ? v as NpcTown : undefined }
        for (const h of spots) {
          const hi = hexAt(world, v, [h.x, h.y])
          if (hi < 0) continue
          town.spots.push({ key: h.key, x: vp.x + h.x, y: vp.y + h.y * 0.5774, front: vp.y + (h.y + (homeDepth(h.base))) * 0.5774, hex: hi })
        }
        towns.push(town)
        continue
      }
      for (const h of spots) {
        const hi = hexAt(world, v, [h.x, h.y])
        if (hi < 0) continue
        const hp = hexToPixel(world.cells[hi].col, world.cells[hi].row, W)
        // ground point -> screen: x as is, y squashed by the view; relative to the hex it stands in
        const spot: Spot = { key: h.key, x: vp.x + h.x - hp.x, y: vp.y + h.y * 0.5774 - hp.y }
        homesByHex.set(hi, [...(homesByHex.get(hi) ?? []), spot])
      }
    }

    const order: number[] = []
    for (let r = r0; r <= r1; r++) {
      for (let c = c0 + (c0 & 1 ? 1 : 0); c <= c1; c += 2) order.push(idx(c, r))
      for (let c = c0 + (c0 & 1 ? 0 : 1); c <= c1; c += 2) order.push(idx(c, r))
    }
    // draw rank of each hex: everything on a hex sorts as rank*4 + layer
    // (0 terrain column, 1 road/river, 3 features); villagers slot in at 2 or 3.5
    const rank = new Int32Array(world.cells.length).fill(-1)
    order.forEach((i, k) => { rank[i] = k })
    const z = (i: number, layer: number) => rank[i] * 4 + layer
    const hl = new Set(input.highlight ?? [])
    const blocked = new Set(input.blocked ?? [])
    // roads join each other and the places they lead to: village squares, cities and outposts. Not every building
    // beside a road: a branch to each made the roads look like webs, and roads that aren't there (only the road plan
    // lays a road, and only a laid road carries caravans)
    const roadSet = new Set<number>()
    const pavedSet = new Set<number>()
    const hubs = new Set<number>()
    for (const v of Object.values(state.villages)) {
      for (const r of v.roads) if (revealed.has(r)) roadSet.add(r)
      for (const r of v.paved ?? []) pavedSet.add(r)
      hubs.add(idx(v.col, v.row))
      for (const o of v.outposts) hubs.add(idx(o.col, o.row))
      // a city's cobbles are paved: roads run into them from any side
      for (const c of v.city ?? []) hubs.add(c)
    }
    // a nomad world's NPC roads, and the places they run between
    for (const r of world.nomad?.roads ?? []) {
      for (const i of r.path) if (revealed.has(i)) { roadSet.add(i); if (r.paved) pavedSet.add(i) }
      hubs.add(world.nomad!.places[r.a].i); hubs.add(world.nomad!.places[r.b].i)
    }
    // the roads end at a town's gates: its streets are cobbled
    // (a walled town's only at its gates)
    for (const c of npcCobbles) roadSet.delete(c)
    for (const t of npcCities) for (const c of t.walled ? t.gates.map(([inside]) => inside) : t.city ?? []) hubs.add(c)
    // development only (?roadtest): roads on every river hex and a scatter of their
    // neighbours, so every kind of crossing and bridge can be reviewed at once
    if (import.meta.env.DEV && typeof location !== 'undefined' && location.search.includes('roadtest')) {
      for (const i of revealed) {
        const c = world.cells[i]
        if (c.riverTo === -1 || c.tier === 0) continue
        roadSet.add(i)
        neighbours(c.col, c.row).forEach(([nc, nr], k) => {
          const j = idx(nc, nr)
          if (nc >= 0 && nr >= 0 && nc < world.width && nr < world.height && world.cells[j].tier > 0 && (i * 7 + k * 3) % 5 < 2) roadSet.add(j)
        })
      }
    }

    // the fog of war: land known only from hearsay shows through a haze (land nobody knows of stays black)
    const hazy: { shape: number[][]; x: number; y: number; i: number }[] = []
    for (const i of hearsay) {
      if (!revealed.has(i)) continue
      const cell = world.cells[i]
      const p = hexToPixel(cell.col, cell.row, W)
      const y = p.y - cell.tier * TP
      // the hex as it stands: its top, and the cliff face down to the ground
      // one outline: the top's back half, then down its sides to the ground and round the front at the foot
      const top = hexCorners(p.x, y, W), foot = hexCorners(p.x, p.y, W)
      const outline = [top[0], foot[0], foot[1], foot[2], foot[3], top[3], top[4], top[5]]
      hazy.push({ shape: [outline.flat()], x: p.x, y, i })
    }
    this.fog.build(hazy)
    const forts = new Map(strongholdsOf(world).map((f) => [f.i, f]))
    for (const i of order) {
      const cell = world.cells[i]
      const known = revealed.has(i)
      const p = hexToPixel(cell.col, cell.row, W)
      const tier = known ? cell.tier : 0
      const cx = p.x, cy = p.y - tier * TP
      const land = known ? landAt(world, state, i, input.today) : null
      const deposit = !!land && isDeposit(land.resource, land.feature)
      const fogged = !!this.fogNow && known && !this.fogNow.has(i)
      const dim = (!!input.prospect && known && !deposit) || fogged
      /** out of view (fog of war) the land lies still: no waves, surf or glints, no wind in the grass, no smoke or turning wheels */
      const quiet = hearsay.has(i) || fogged
      const terrainName = land ? `t_${land.terrain}_${(cell.col * 7 + cell.row * 13) % 3}` : `t_deep_${(cell.col + cell.row) % 3}`
      const t = this.atlas.tex(terrainName)
      if (t) {
        const s = new Sprite(t.texture)
        s.cullable = true
        s.x = cx - t.frame.ax
        s.y = cy - t.frame.ay
        if (!known) s.tint = 0x3a3a58
        else if (hl.has(i)) s.tint = 0xfff0a0
        else if (dim) s.tint = DIM
        s.zIndex = z(i, 0)
        this.cells.addChild(s)
      }
      if (!known) continue
      // cobblestone: just short of the hex's edge, running on into cobbled neighbours (down a ramp if they are lower)
      if (cobbled.has(i)) {
        const nbs = neighbours(cell.col, cell.row).map(([nc, nr]) => (nc < 0 || nr < 0 || nc >= world.width || nr >= world.height ? -1 : idx(nc, nr)))
        const joined = nbs.map((ni) => ni >= 0 && cobbled.has(ni))
        // a cobbled neighbour that is lower: the cobbles run down the cliff between, as a ramp
        const drops = nbs.map((ni) => (ni >= 0 && cobbled.has(ni) ? Math.max(0, cell.tier - world.cells[ni].tier) * this.atlas.meta.tier : 0))
        const cb = new Graphics()
        drawCobbles(cb, cx, cy, W, joined, drops)
        cb.cullable = true
        if (dim) cb.tint = DIM
        cb.zIndex = z(i, 1.5)
        this.cells.addChild(cb)
        // homes standing on this hex (placed in the city, see game/city.ts)
        const homes = this.houses ? homesByHex.get(i) : undefined
        if (homes) this.stand(homes, cx, cy, 1, dim, z(i, 3.2))
      }
      // land too close to a neighbour to settle: a shade over the hex and what stands on it, breathing slowly
      if (blocked.has(i) && cell.tier > 0) {
        // the top of the hex and its cliff face below, down to the ground
        const [r, br, bl, l, tl, tr] = hexCorners(cx, cy, W)
        const d = cell.tier * TP + this.atlas.meta.face
        const shade = new Graphics().poly([r, [r[0], r[1] + d], [br[0], br[1] + d], [bl[0], bl[1] + d], [l[0], l[1] + d], l, tl, tr].flat(), true).fill({ color: 0x141424 })
        shade.alpha = UNSETTLABLE.lo
        shade.zIndex = z(i, 3.9)
        this.cells.addChild(shade)
        this.unsettlable.push(shade)
      }
      if (WATER.has(land!.terrain)) {
        // surf where the water meets land, glints out on open water
        const corners = hexCorners(cx, cy, W)
        const edges: [number, number, number, number][] = []
        neighbours(cell.col, cell.row).forEach(([nc, nr], k) => {
          if (nc < 0 || nr < 0 || nc >= world.width || nr >= world.height) return
          const ni = idx(nc, nr)
          if (!revealed.has(ni) || world.cells[ni].tier <= cell.tier) return
          const [a, b] = EDGE_CORNERS[k]
          edges.push([corners[a][0], corners[a][1], corners[b][0], corners[b][1]])
        })
        const deep = land!.terrain !== 'shallow', zw = z(i, 0.4), zs = z(i, 0.5)
        if (animate && !quiet) this.ambient.add(cx, cy, (() => [
          ...this.ambient.water(cx, cy, i, deep, edges.length > 0).map((n) => [n, zw] as [Container, number]),
          ...(edges.length ? this.ambient.shore(cx, cy, edges, i).map((n) => [n, zs] as [Container, number]) : []),
        ]))
      } else if ((land!.terrain === 'meadow' || land!.terrain === 'savannah') && !land!.feature && !things.has(i) && !cobbled.has(i) && ((i * 2654435761) >>> 0) % 3 === 0) {
        const zf = z(i, 0.5)
        if (animate && !quiet) this.ambient.add(cx, cy, () => [[this.ambient.field(cx, cy, i, 2), zf]])
      }
      if ((roadSet.has(i) || (hubs.has(i) && neighbours(cell.col, cell.row).some(([nc, nr]) => roadSet.has(idx(nc, nr))))))
      {
        const { g: rg, bridges, ramps } = this.road(world, i, cx, cy, roadSet, hubs, pavedSet.has(i), sites.get(i) ?? null, pavedSet)
        // ramps sit on this hex's ground against the cliff, over its road
        if (ramps) { ramps.zIndex = z(i, 1.05); ramps.cullable = true; if (dim) ramps.tint = DIM; this.cells.addChild(ramps) }
        rg.zIndex = z(i, 1)
        if (dim) rg.tint = DIM
        this.cells.addChild(rg)
        // bridges go over the river (which is drawn after the road, covering it where they cross)
        if (bridges) { bridges.zIndex = z(i, 1.6); bridges.cullable = true; if (dim) bridges.tint = DIM; this.cells.addChild(bridges) }
      }
      if (cell.riverTo !== -1 && cell.tier > 0) {
        const rv = this.cells.addChild(this.river(world, i, cx, cy))
        rv.zIndex = z(i, 1)
        if (dim) rv.tint = DIM
        // (out of view the river lies still: no ripples or falls)
        if (!fogged) this.riverLife(world, i, cx, cy, revealed, z)
      }
      const thing = things.get(i)
      // forests, mountains and hills come in three shapes, picked per hex so ranges don't look stamped
      const variant = ((i * 2654435761) >>> 16) % 3
      // hills are the raised ground itself: no mounds drawn on top
      // (development review, ?roadtest&bare: no trees, to see the waterways)
      const bare = import.meta.env.DEV && typeof location !== 'undefined' && location.search.includes('bare') && !MOUNTAIN_FEATURE.has(land!.feature ?? '')
      // a felled stand: the same trees, with stumps where some were cut
      const base = land!.stumps ? `${land!.feature}_c${land!.stumps}` : land!.feature
      const natural = land!.feature && land!.feature !== 'hills' && !bare && !cobbled.has(i)
        ? (variant && this.atlas.tex(`f_${base}_v${variant}`) ? `f_${base}_v${variant}` : this.atlas.tex(`f_${base}`) ? `f_${base}` : `f_${land!.feature}`)
        : null
      // mines and quarries are dug into the mountain: keep the peak, put the shaft in front
      const dug = !!thing && DUG.has(thing.name) && (land!.feature === 'mountain' || land!.feature === 'mountain_snow' || land!.feature === 'hills')
      const layers: { name: string; alpha: number; dx?: number; dy: number; tint?: number; tents?: number; crop?: number; bees?: { n: number; to: { col: number; row: number }[] } }[] = []
      // an outcrop on open ground says what's in it (on mountains, the ore stains the rock instead)
      const outcrop = deposit && !MOUNTAIN_FEATURE.has(land!.feature ?? '')
      if (outcrop) {
        // the deposit itself is drawn as rocks scattered on the ground (below)
        if (thing) layers.push({ name: thing.name, alpha: thing.alpha ?? 1, dy: 0, tint: thing.tint, tents: thing.tents, crop: thing.crop, bees: thing.bees })
        else if (natural) layers.push({ name: natural, alpha: 1, dy: 0 })
      }
      // on a mountainside, its way in on the slope as it is (k_…_slope, placed by the height map)
      else if (dug && natural && this.houses?.tex(slopeOf(thing!.name))) layers.push({ name: natural, alpha: 1, dy: 0 }, { name: slopeOf(thing!.name), alpha: thing!.alpha ?? 1, dy: 0 })
      else if (dug && natural) layers.push({ name: natural, alpha: 1, dy: 0 }, { name: thing!.name, alpha: thing!.alpha ?? 1, dy: Math.round(W / 10) })
      else if (dug) layers.push({ name: thing!.name, alpha: thing!.alpha ?? 1, dy: 0 })
      else if (thing) layers.push({ name: thing.name, alpha: thing.alpha ?? 1, dy: 0, tint: thing.tint, tents: thing.tents, crop: thing.crop, bees: thing.bees })
      else if (natural) layers.push({ name: natural, alpha: 1, dy: 0 })
      // a warlord's stronghold out in the wastes (a ruin once it has fallen)
      const fort = forts.get(i)
      if (fort) {
        const fg = new Graphics()
        drawKeep(fg, cx, cy, W, !!state.sieges?.[i]?.fallen)
        fg.cullable = true
        if (dim) fg.tint = DIM
        fg.zIndex = z(i, 3.1)
        this.cells.addChild(fg)
      }
      // fresh water dug by the villagers: a pond in an old clay pit (dry in summer), or a well
      // clay dug from ground that doesn't renew: a pit that grows as it's dug, and once dug out its floor is wet
      const clayTaken = state.clayDug?.[i] ?? 0
      const pit = !state.ponds?.[i] && clayTaken > 0 && !clayRenews(world, i) ? Math.min(1, clayTaken / Math.max(1, clayAt(world, i))) : 0
      if (state.wells?.[i] || state.ponds?.[i] || pit > 0) {
        const wg = new Graphics()
        if (state.wells?.[i]) drawWell(wg, cx + Math.round(W * 0.16), cy + Math.round(W * 0.06), W)
        else if (pit > 0 && !state.ponds?.[i]) drawPit(wg, cx - Math.round(W * 0.12), cy + Math.round(W * 0.05), W, pit)
        else drawPond(wg, cx - Math.round(W * 0.12), cy + Math.round(W * 0.05), W, !!input.today && weekSeason(input.today) === 'summer')
        wg.cullable = true
        if (dim) wg.tint = DIM
        wg.zIndex = z(i, 3.05)
        this.cells.addChild(wg)
      }
      // what lies on the ground: an outcrop of the deposit, or loose stone (until it's picked off)
      if (cell.tier > 0 && !MOUNTAIN_FEATURE.has(land!.feature ?? '') && land!.resource !== 'clay' && !npcCobbles.has(i)) {
        const left = leftAt(world, state, i)
        // how many: a Poisson count whose mean follows how much the hex held at the start; as it's
        // gathered they go one by one (an ore deposit keeps one while a mine could reach more below)
        let kind: RockKind | null = null, n = 0, size = 0.085
        if (outcrop && left) {
          kind = land!.resource as RockKind
          const all = 1 + poisson(i, left.ore === land!.resource ? Math.min(4, left.start / 5) - 1 : 1.5)
          n = left.total <= 0 ? 0 : left.start > 0 ? Math.max(1, Math.round(all * left.surface / left.start)) : all
        } else if (!input.showAll && left && left.ore === 'stone' && left.start > 0 && !MOUNTAIN_TERRAIN.includes(cell.terrain)) {
          kind = 'pebble'
          n = Math.ceil(poisson(i, left.start * 0.45) * left.surface / left.start)
          size = 0.035
        }
        if (kind && n > 0) {
          const roads: [number, number][] = []
          const onRoad = roadSet.has(i)
          neighbours(cell.col, cell.row).forEach(([nc, nr], k) => {
            if (nc < 0 || nr < 0 || nc >= world.width || nr >= world.height) return
            const ni = idx(nc, nr)
            const road = (onRoad && (roadSet.has(ni) || hubs.has(ni))) || (hubs.has(i) && roadSet.has(ni))
            const river = cell.riverTo === ni || world.cells[ni].riverTo === i
            if (!road && !river) return
            const [a, b] = EDGE_CORNERS[k]
            const cs = hexCorners(0, 0, W)
            roads.push([(cs[a][0] + cs[b][0]) / 2, (cs[a][1] + cs[b][1]) / 2])
          })
          const wooded = !!land!.feature && land!.feature !== 'hills' && !thing
          const busy = !!thing || hubs.has(i)
          const at = spots(i, n, W, { busy, roads, wooded }, W * size * 1.7)
          if (at.length) {
            const rg = new Graphics()
            drawRocks(rg, cx, cy, W, kind, at, size, i)
            rg.cullable = true
            if (dim) rg.tint = DIM
            rg.zIndex = z(i, busy || wooded ? 3.1 : 1.8)
            this.cells.addChild(rg)
          }
        }
      }
      // a village square is a well with town houses on its cobbles (drawn above); a House is three cottages (Blender art)
      const townIdx = layers.findIndex((l) => l.name === 'f_townhouses')
      if (townIdx >= 0) {
        const [row] = layers.splice(townIdx, 1)
        if (!squareLaidOut.has(i)) this.stand(villageSpots(i), cx, cy, row.alpha, dim, z(i, 3))
      }
      const cottageIdx = layers.findIndex((l) => l.name === 'f_cottages')
      if (cottageIdx >= 0) {
        const [row] = layers.splice(cottageIdx, 1)
        if (this.houses) this.stand(houseSpots(i), cx + (row.dx ?? 0), cy + row.dy, row.alpha, dim, z(i, 3))
        else {
          // (the sheet didn't load) a row of cottages drawn in code
          const cg = new Graphics()
          drawCottages(cg, cx + (row.dx ?? 0), cy + row.dy, W)
          cg.alpha = row.alpha
          cg.cullable = true
          if (dim) cg.tint = DIM
          cg.zIndex = z(i, 3)
          this.cells.addChild(cg)
        }
      }
      for (const l of layers) {
        if (l.name.startsWith('f_mountain')) {
          // ranges come from the height map, not a sprite
          const m = this.mountains!.slice(i)
          if (m) {
            const s = new Sprite(m.texture)
            s.cullable = true
            s.x = cx + m.ox
            s.y = cy + m.oy
            if (dim) s.tint = DIM
            s.zIndex = z(i, 3)
            this.cells.addChild(s)
          }
          continue
        }
        const ht = l.name.startsWith('k_') ? this.houses?.tex(l.name) : null
        if (ht) {
          const art = this.houses!
          const put = (tex: Texture, zi: number, x: number, y: number) => {
            const s = new Sprite(tex)
            s.cullable = true
            s.anchor.set(art.anchor.x / art.anchor.w, art.anchor.y / art.anchor.h)
            s.x = x
            s.y = y
            s.alpha = l.alpha
            if (dim) s.tint = DIM
            s.zIndex = zi
            this.cells.addChild(s)
            return s
          }
          // a mine's way in on a mountainside stands on the slope, at the height of the ground there
          const ledge = l.name.endsWith('_slope') ? this.mountains!.ledge(i) : null
          const x = cx + (l.dx ?? 0) + (ledge?.dx ?? 0), y = cy + l.dy + (ledge ? ledge.dy - ledge.h : 0)
          // crops, yards and pits lie under the roads; what stands is drawn over them
          const ground = art.ground(l.name)
          if (ground) { const g = put(ground, z(i, 0.9), x, y); if (l.crop !== undefined && !dim) g.tint = l.crop }
          put(ht, z(i, ledge ? 3.05 : 3), x, y)
          // a wagon's canvas in its camp's colour, over it
          const colour = l.tint !== undefined ? art.tex(`${l.name}_t`) : null
          if (colour && !dim) put(colour, z(i, ledge ? 3.051 : 3.001), x, y).tint = l.tint!
          // tents pitched round a camp's wagon: behind it, to either side, in front (in the camp's colour)
          const tent = l.tents ? art.tex('k_tent') : null
          const tentCol = l.tents ? art.tex('k_tent_t') : null
          if (tent) TENT_SPOTS.slice(0, l.tents).forEach(([dx, dy]) => {
            const zt = z(i, dy < 0 ? 2.98 : 3.02)
            put(tent, zt, x + dx * W, y + dy * W)
            if (tentCol && l.tint !== undefined) put(tentCol, zt + 0.001, x + dx * W, y + dy * W).tint = l.tint
          })
          // the windmill's sails turn (in front of the tower)
          // (a sawmill's water wheel turns only where there is running water)
          const onRiver = l.name === 'k_sawmill' && world.cells[i].riverTo !== -1 && !ledge
          const river = onRiver ? art.anim('k_sawmill_r') : []
          if (river.length) {
            // a river runs through the hex: the wheel stands in it, on the stretch just clear of the shed (about 20 px
            // off), in front of it where it can be; its frames put the wheel 16 px right of their anchor
            const R = riverLayout(world, i, cx, cy, W, this.atlas.meta.tier)
            const score = (q: [number, number]) => Math.abs(Math.hypot(q[0] - x, (q[1] - y) * 1.6) - 20) + (q[1] < y ? 8 : 0)
            let best = R.flows[0][0]
            for (const f of R.flows) for (const q of f) if (score(q) < score(best)) best = q
            const wx = best[0] - 16, wy = best[1]
            const still = put(river[0], z(i, 3.02), wx, wy)
            if (dim) still.tint = DIM
            if (!hearsay.has(i) && !fogged) this.spinners.push({ s: still, frames: river, at: (i * 0.37) % 1, x: wx, y: wy, water: true })
          } else {
            const frames = art.anim(`${l.name}_s`)
            const stream = l.name === 'k_sawmill' ? hasWater(world, state, i) : null
            const runs = l.name !== 'k_sawmill' || (!!stream && stream.kind !== 'well' && !stream.dry)
            if (frames.length && runs && (hearsay.has(i) || fogged)) { const sp = put(frames[0], z(i, 3.02), x, y); if (dim) sp.tint = DIM }
            else if (frames.length && runs) this.spinners.push({ s: put(frames[0], z(i, 3.02), x, y), frames, at: (i * 0.37) % 1, x, y, water: l.name === 'k_sawmill' })
          }
          // smoke from a finished building's chimney, furnace or fire: above the building and the hexes behind it
          // (it rises into them), below whatever stands in front of this hex
          if (!dim && l.alpha === 1 && !ledge && !hearsay.has(i) && !unworked.has(i)) art.smoke(l.name).forEach((v, n) => this.smoke.add(this.cells, x + v.x, y + v.y, v.size, z(i, 3.03), i * 7 + n, v.dust))
          // bees about a finished beehive (in front of it and the hexes round it)
          if (l.bees && !dim && animate && !hearsay.has(i)) {
            const to = l.bees.to.map((t) => { const q = hexToPixel(t.col, t.row, W); return { x: q.x, y: q.y - world.cells[idx(t.col, t.row)].tier * TP - 6 } })
            this.ambient.add(x, y, () => this.ambient.hive(x, y - 10, i, l.bees!.n, to).map((n) => [n, 1e9] as [Container, number])) // in the air: over everything
          }
          continue
        }
        const f = this.atlas.tex(l.name)
        if (!f) continue
        const s = new Sprite(f.texture)
        s.cullable = true
        // anchored at its foot, so trees can sway from the ground
        s.anchor.set(f.frame.ax / f.frame.w, f.frame.ay / f.frame.h)
        s.x = cx + (l.dx ?? 0)
        s.y = cy + l.dy
        s.alpha = l.alpha
        if (dim) s.tint = DIM
        s.zIndex = z(i, 3)
        this.cells.addChild(s)
        if (l.name === 'f_farm' && l.alpha === 1) {
          const zf = z(i, 3.2)
          if (animate && !quiet) this.ambient.add(cx, cy, () => [[this.ambient.field(cx, cy, i + 0.5), zf]])
        }
      }
    }

    this.mountains!.flush()

    // Each laid-out city is one layer: its buildings and the villagers walking among them, sorted by how
    // far forward each stands (so villagers pass behind houses as well as in front). The layer sits with
    // the city's front-most hex. Things on the land just in front of the city's further hexes (trees,
    // buildings) would be drawn under it, so they move into the layer too, sorted by their hex's middle.
    for (const t of towns) {
      if (!this.houses) continue
      const known = t.hexes.filter((h) => revealed.has(h) && rank[h] >= 0)
      if (!known.length) continue
      const top = Math.max(...known.map((h) => rank[h]))
      const layer = new Container()
      layer.sortableChildren = true
      // its own render group: folk walking in the town re-sort it at every step, and that then redoes only this
      // town's drawing list, not the whole map's (thousands of pieces)
      layer.isRenderGroup = true
      layer.zIndex = top * 4 + 3.2
      const shadows = new Graphics()
      shadows.zIndex = -1e9
      layer.addChild(shadows)
      const art = this.houses
      for (const sp of t.spots) {
        const tex = art.tex(sp.key)
        if (!tex) continue
        const lift = world.cells[sp.hex].tier * TP
        const s = new Sprite(tex)
        s.anchor.set(art.anchor.x / art.anchor.w, art.anchor.y / art.anchor.h)
        s.x = Math.round(sp.x)
        s.y = Math.round(sp.y - lift)
        s.zIndex = sp.front
        // out of view: dimmed, like the land under it
        if (this.fogNow && !this.fogNow.has(sp.hex)) s.tint = DIM
        // (a nomad world's towns have churches, manors, halls and market stalls too: their shadows from their footprints)
        const half = sp.key === 'well' ? 4 : /^(church|manor|stall|h_)/.test(sp.key) ? Math.round(homeDims(sp.key)[0]) : sp.key[0] === 't' ? 10 : sp.key[0] === 'b' ? 17 : 12
        shadows.ellipse(s.x + 2, s.y + 1, half, 2.5).fill({ color: 0x28281e, alpha: 0.25 })
        layer.addChild(s)
        // a front door that opens (the Blender sheet has an open-door copy of every front-facing home)
        const open = sp.key.endsWith('_b') ? null : art.tex(`${sp.key}_o`)
        if (open) this.doors.push({ s, shut: tex, open, x: s.x, y: s.y, vid: t.vid, until: 0 })
      }
      // a big town's wall, sorted among its buildings and folk piece by piece (drawn in code: npctowns.ts wallOf)
      if (t.npc?.walled) {
        const { pieces, gates } = wallOf(world, t.npc, W, TP, (c, r) => hexToPixel(c, r, W))
        const townFog = !!this.fogNow && !t.hexes.some((h) => this.fogNow!.has(h))
        const add = (z: number, draw: (g: Graphics) => void) => { const g = new Graphics(); draw(g); g.zIndex = z; if (townFog) g.tint = DIM; layer.addChild(g) }
        for (const pc of pieces) add(pc.z, (g) => drawWall(g, pc))
        // each gate: a pillar either side and a beam across the top, over the folk going through
        for (const gt of gates) {
          add(Math.min(...gt.posts.map((q) => q.z)) - 4, (g) => drawGateway(g, gt.posts[0], gt.posts[1]))
          for (const post of gt.posts) add(post.z, (g) => drawGatePost(g, post.x, post.y))
          add(gt.beam.z + 0.5, (g) => drawWall(g, gt.beam, GATE_H - 3, 3))
        }
      }
      const city = new Set(t.hexes)
      for (const h of t.hexes) {
        const c = world.cells[h]
        for (const [nc, nr] of neighbours(c.col, c.row)) {
          if (nc < 0 || nr < 0 || nc >= world.width || nr >= world.height) continue
          const j = idx(nc, nr)
          if (city.has(j) || rank[j] < 0 || rank[j] >= top || rank[j] <= rank[h]) continue
          const lo = rank[j] * 4 + 2.5, hi = rank[j] * 4 + 4, cyj = hexToPixel(nc, nr, W).y
          for (const ch of [...this.cells.children]) {
            if (ch.zIndex < lo || ch.zIndex >= hi || walkers.has(ch)) continue
            this.cells.removeChild(ch)
            ch.zIndex = cyj + (ch.zIndex - lo) * 0.01
            layer.addChild(ch)
          }
        }
      }
      this.cells.addChild(layer)
      this.townLayers.set(t.vid, layer)
    }

    // Territory borders: dashed, Civilization-style, and part of the painter's
    // order. Each border hex draws its outside edges at its own height just
    // above its ground (z = rank*4 + 0.5), so its own trees, mountains and
    // houses, nearer hexes and villagers all cover the line. Where border hexes
    // of different heights meet at a corner, a dashed stroke runs down the
    // cliff corner between them; it sorts with the hex further back, so it
    // shows on a visible cliff face and hides behind a taller hex in front.
    // (not while choosing where to settle: the shaded land says where neighbours are)
    //
    // Where higher land or a mountain in front hides part of a border, a faint copy of
    // that part is drawn over everything, so you can still see where your land runs.
    // (A guess that something hides an edge when it doesn't only lays the faint copy
    // over the line itself, so the test is generous: hex columns plus the tallest peaks.)
    const ghost = new Graphics()
    ghost.alpha = 0.4
    ghost.zIndex = order.length * 4 + 10
    const PEAK = 1.7 * W
    const hidden = (x: number, y: number, behind: number, tier: number) => {
      const c0 = Math.floor((x - W / 2) / (W * 0.75)) - 1
      for (let c = c0; c <= c0 + 3; c++) {
        if (c < 0 || c >= world.width) continue
        const cxj = c * W * 0.75 + W / 2
        if (Math.abs(x - cxj) > W / 2) continue
        // hexes whose ground lies below this point (nearer the viewer), close enough to rise over it
        const r0 = Math.max(0, Math.floor(y / (W / 2)) - 1)
        for (let r = r0; r < Math.min(world.height, r0 + 2 + Math.ceil((6 * TP + PEAK) / (W / 2))); r++) {
          const j = r * world.width + c
          if (rank[j] <= behind || !revealed.has(j)) continue
          const cj = world.cells[j]
          const mtn = cj.feature === 'mountain' || cj.feature === 'mountain_snow'
          if (!mtn && cj.tier <= tier) continue
          const pj = hexToPixel(c, r, W)
          const top = pj.y - cj.tier * TP - W / 4 - (mtn ? PEAK : 0)
          if (y > top && y < pj.y + W / 4) return true
        }
      }
      return false
    }
    /** an edge at this height, sorted at draw rank `behind`: does anything taller in front cover it? */
    const ghostly = (x0: number, y0: number, x1: number, y1: number, behind: number, tier: number) =>
      hidden(x0, y0, behind, tier) || hidden(x1, y1, behind, tier) || hidden((x0 + x1) / 2, (y0 + y1) / 2, behind, tier)
    // (a nomad world shows only the viewer's own land: other camps' ground isn't theirs to fence)
    for (const v of blocked.size ? [] : Object.values(state.villages)) {
      if (world.nomad && v.playerId !== viewer) continue
      const own = state.players[v.playerId]?.colors?.border
      const color = own ? parseInt(own.slice(1), 16) : v.playerId === viewer ? 0xfff070 : 0xff90c0
      const terr = new Set(territoryCells(world, v))
      const ends = new Map<string, { x: number; y: number; cell: number }[]>() // ground-plane corner -> drawn ends
      for (const i of terr) {
        const cell = world.cells[i]
        if (!revealed.has(i) || rank[i] < 0) continue
        const p = hexToPixel(cell.col, cell.row, W)
        const lift = cell.tier * TP
        const corners = hexCorners(p.x, p.y - lift, W)
        // each edge is its own Graphics, sorted just above the ground of both hexes it lies between:
        // a neighbour drawn later (in front) that is no taller than this hex must not paint over the line.
        // A taller neighbour in front does hide it, as a hill would.
        neighbours(cell.col, cell.row).forEach(([nc, nr], k) => {
          if (nc < 0 || nr < 0 || nc >= world.width || nr >= world.height) return
          const ni = nr * world.width + nc
          if (terr.has(ni)) return
          const [a, b] = EDGE_CORNERS[k]
          const low = rank[ni] >= 0 && world.cells[ni].tier <= cell.tier && revealed.has(ni)
          const eg = new Graphics()
          dashed(eg, corners[a][0], corners[a][1], corners[b][0], corners[b][1], color)
          const sortBy = low && rank[ni] > rank[i] ? ni : i
          eg.zIndex = z(sortBy, 0.5)
          this.cells.addChild(eg)
          if (ghostly(corners[a][0], corners[a][1], corners[b][0], corners[b][1], rank[sortBy], cell.tier)) {
            dashed(ghost, corners[a][0], corners[a][1], corners[b][0], corners[b][1], color)
          }
          for (const c of [corners[a], corners[b]]) {
            const key = `${Math.round(c[0])},${Math.round(c[1] + lift)}`
            const list = ends.get(key)
            const e = { x: c[0], y: c[1], cell: i }
            if (list) list.push(e)
            else ends.set(key, [e])
          }
        })
      }
      for (const list of ends.values()) {
        if (list.length < 2) continue
        const ys = list.map((e) => e.y)
        const top = Math.min(...ys), bottom = Math.max(...ys)
        if (bottom - top < 0.5) continue
        const back = list.reduce((m, e) => (rank[e.cell] < rank[m.cell] ? e : m))
        const cg = new Graphics()
        dashed(cg, list[0].x, top, list[0].x, bottom, color)
        cg.zIndex = z(back.cell, 0.5)
        this.cells.addChild(cg)
        if (ghostly(list[0].x, top, list[0].x, bottom, rank[back.cell], Math.min(...list.map((e) => world.cells[e.cell].tier)))) dashed(ghost, list[0].x, top, list[0].x, bottom, color)
      }
    }
    this.cells.addChild(ghost)
    // selection and highlights stay on top of everything
    const g = new Graphics()
    // highlighted hexes (e.g. the spot chosen for a new village): gold wash + bold outline;
    // a linked hex gets the same treatment in pink
    // a flock's grazing: a green wash, fuller where the grass is, under the other marks
    for (const { i, left } of input.pasture ?? []) {
      const cell = world.cells[i]
      if (!cell) continue
      const p = hexToPixel(cell.col, cell.row, W)
      const cs = hexCorners(p.x, p.y - (revealed.has(i) ? cell.tier : 0) * TP, W * 0.92).flat()
      g.poly(cs, true).fill({ color: 0x60e070, alpha: 0.15 + 0.35 * left })
      g.poly(cs, true).stroke({ width: 2, color: 0x2a7a34 })
    }
    const marks: [number, number, number][] = [...hl].map((i) => [i, 0xffe040, 0xfff6c0])
    const reviewing = import.meta.env.DEV && typeof location !== 'undefined' && location.search.includes('roadtest')
    if (input.focus !== undefined && !hl.has(input.focus) && !reviewing) marks.push([input.focus, 0xff60b0, 0xffd0ec])
    for (const [i, wash, rim] of marks) {
      const cell = world.cells[i]
      if (!cell) continue
      const p = hexToPixel(cell.col, cell.row, W)
      const cs = hexCorners(p.x, p.y - (revealed.has(i) ? cell.tier : 0) * TP, W).flat()
      g.poly(cs, true).fill({ color: wash, alpha: 0.45 })
      g.poly(cs, true).stroke({ width: 4, color: 0x141424 })
      g.poly(cs, true).stroke({ width: 2, color: rim })
    }
    this.drawSelection(input)
    // everyone else's road plans, in their own colour (no numbers): where plans line up, the teams dig together
    for (const v of Object.values(state.villages)) {
      if (v.playerId === viewer || !v.roadPlan?.length) continue
      const own = state.players[v.playerId]?.colors?.border
      const color = own ? parseInt(own.slice(1), 16) : 0xff90c0
      for (const i of v.roadPlan) {
        const cell = world.cells[i]
        if (!cell || !revealed.has(i)) continue
        const p = hexToPixel(cell.col, cell.row, W)
        // a little inside the hex, so a hex on two plans shows both
        const cs = hexCorners(p.x, p.y - cell.tier * TP, W * 0.86).flat()
        // dark under the owner's colour, so any colour reads on any ground
        g.poly(cs, true).stroke({ width: 3, color: 0x141424, alpha: 0.55 })
        g.poly(cs, true).stroke({ width: 1, color })
      }
    }
    // the road planner: the viewer's own dirt-road plan, numbered in the order the team will dig it
    const mine = Object.values(state.villages).find((v) => v.playerId === viewer)
    mine?.roadPlan?.forEach((i, k) => {
      const cell = world.cells[i]
      if (!cell || !revealed.has(i)) return
      const p = hexToPixel(cell.col, cell.row, W)
      const cs = hexCorners(p.x, p.y - cell.tier * TP, W).flat()
      g.poly(cs, true).stroke({ width: 1, color: 0xe8b860, alpha: 0.9 })
      // the hex being dug shows its digger instead of a number (the badge would sit on top of them)
      if (k === 0 && (mine.roadCrew ?? 0) > 0) return
      badge(g, p.x, p.y - cell.tier * TP, k + 1)
    })
    // caravans on the road
    const now = Date.now()
    for (const cv of state.caravans) {
      const a = state.villages[cv.from], b = state.villages[cv.to]
      const f = this.atlas.tex('f_caravan')
      if (!a || !b || !f) continue
      const t0 = Date.parse(cv.departAt), t1 = Date.parse(cv.arriveAt)
      const k = Math.max(0, Math.min(1, (now - t0) / Math.max(1, t1 - t0)))
      const pa = hexToPixel(a.col, a.row, W), pb = hexToPixel(b.col, b.row, W)
      const ta = world.cells[idx(a.col, a.row)].tier, tb = world.cells[idx(b.col, b.row)].tier
      const s = new Sprite(f.texture)
      s.x = Math.round(pa.x + (pb.x - pa.x) * k - f.frame.ax)
      s.y = Math.round(pa.y - ta * TP + (pb.y - tb * TP - pa.y + ta * TP) * k - f.frame.ay)
      this.overlay.addChild(s)
    }
    this.overlay.addChildAt(g, 0)
    this.people.siteAt = (j) => sites.get(j) ?? null
    this.traders.siteAt = (j) => sites.get(j) ?? null
    // a nomad world's towns, villages, outposts and herders have folk of their own (scenery: see npcs.ts)
    // (only on land someone has seen: hearsay is still)
    const peopled = withNpcs(world, state, alive, true)
    this.people.sync(world, peopled, alive)
    this.people.attach(this.cells, rank, this.townLayers)
    this.traders.sync(world, peopled, alive)
    this.traders.attach(this.cells, rank)
    this.flock.sync(world, peopled, alive, (vid) => this.people.shirt(vid))
    this.flock.attach(this.cells, rank)
    // no deer while choosing where to settle (that screen stays still)
    this.herd.sync(world, state, input.showAll ? new Set() : alive, input.today)
    this.herd.attach(this.cells, rank)
    this.settle()
  }

  /** Dirt track across the hex top toward neighbouring roads/buildings; where it climbs to a higher
   *  neighbour, a ramp against the cliff on this side carries it up (ramps.ts). */
  private road(world: World, i: number, cx: number, cy: number, roads: Set<number>, hubs: Set<number>, paved = false, site: Site | null = null, pavedSet: Set<number> = new Set()): { g: Graphics; bridges: Graphics | null; ramps: Container | null } {
    const W = this.W
    const TP = this.atlas.meta.tier
    const g = new Graphics()
    const L = roadLayout(world, i, cx, cy, W, TP, roads, hubs, site)
    // a paved road is laid in grey stone; a dirt road is packed earth
    const dirt = paved ? 0xb8b2a2 : 0xc09858, edge = paved ? 0x6c665a : 0x7a5830
    const w = L.width
    if (!L.legs.length) {
      g.ellipse(cx, cy, w + 1, Math.ceil(w / 2) + 1).fill(edge).ellipse(cx, cy, w, Math.ceil(w / 2)).fill(dirt)
      return { g, bridges: null, ramps: null }
    }
    // Each hex draws its half of every road segment, from its middle to the
    // shared edge, with flat (butt) ends: a round cap there would paint its
    // dark rim across the neighbour's dirt. Halves run 2 px past the edge so
    // the next hex's tile outline never shows through the join (that overlap is
    // the same dirt colour). All rims go down first, then all dirt, so no rim
    // ever lands on dirt. The middle gets a round patch so bends look smooth,
    // and a dead end gets a rounded tip.
    const rim = (w + 2) / 2, core = w / 2
    const legs = L.legs.map((leg) => extend(leg, 2, true))
    const { mid, tip } = L
    const paint = (width: number, r: number, color: number) => {
      for (const leg of legs) polyline(g, leg)
      if (tip) g.moveTo(tip[0], tip[1]).lineTo(mid[0], mid[1])
      g.stroke({ width, color, cap: 'butt', join: 'round' })
      // round patches where legs meet (the middle, or each hub on a river hex)
      g.circle(mid[0], mid[1], r).fill(color)
      for (const leg of legs) g.circle(leg[0][0], leg[0][1], r).fill(color)
      if (tip) g.circle(tip[0], tip[1], r).fill(color)
    }
    paint(w + 2, rim, edge)
    paint(w, core, dirt)
    // cobbles: a scatter of darker setts along each leg
    if (paved) for (const leg of legs) {
      for (let k = 1; k < leg.length; k++) {
        const [x0, y0] = leg[k - 1], [x1, y1] = leg[k]
        const steps = Math.floor(Math.hypot(x1 - x0, y1 - y0) / 3)
        for (let t = 0; t < steps; t++) {
          const f = (t + 0.5) / steps
          const off = ((t + k) % 2 ? 1 : -1) * Math.max(0, core - 1.5)
          g.rect(Math.round(x0 + (x1 - x0) * f), Math.round(y0 + (y1 - y0) * f + off * 0.5), 1, 1).fill(edge)
        }
      }
    }
    // ramps up to higher neighbours, against the cliff on this side (ramps.ts; Blender sprites, r_…)
    let ramps: Container | null = null
    for (const { ramp, at } of L.ramps) {
      ramps ??= new Container()
      const both = paved && pavedSet.has(ramp.upper)
      const tex = this.houses?.tex(rampKey(ramp, both))
      if (tex) {
        const art = this.houses!
        const s = new Sprite(tex)
        s.anchor.set(art.anchor.x / art.anchor.w, art.anchor.y / art.anchor.h)
        s.x = Math.round(at[0])
        s.y = Math.round(at[1])
        ramps.addChild(s)
        continue
      }
      // no sprite sheet: a plain track along its walking line, rising as it goes
      const pts = ramp.way.map((q) => [at[0] + q.p[0] - ramp.anchor[0], at[1] + q.p[1] - ramp.anchor[1] - q.h * ramp.drop * this.atlas.meta.tier] as [number, number])
      const rg = new Graphics()
      polyline(rg, pts)
      rg.stroke({ width: w + 4, color: edge, cap: 'butt', join: 'round' })
      polyline(rg, pts)
      rg.stroke({ width: w + 2, color: both ? 0xb8b2a2 : 0xc09858, cap: 'butt', join: 'round' })
      ramps.addChild(rg)
    }
    // bridges where the road crosses the river (planned by roadLayout)
    let bridges: Graphics | null = null
    if (L.bridges.length) {
      bridges = new Graphics()
      for (const br of L.bridges) drawBridge(bridges, br.a, br.b, w)
    }
    return { g, bridges, ramps }
  }


  /** A river hex's shape: its width, the edge where it leaves (the lip), and
   *  its legs as curves through a slightly off-centre middle. Each leg runs from
   *  an edge (upstream legs first, then the downstream one from the middle). */
  private riverShape(world: World, i: number, cx: number, cy: number) {
    const R = riverLayout(world, i, cx, cy, this.W, this.atlas.meta.tier)
    // drawn paths run 2 px past each edge so neighbouring hexes overlap (no seam)
    return { ...R, paths: R.flows.map((f) => extend(f, 2, R.spring)) }
  }

  private river(world: World, i: number, cx: number, cy: number): Graphics {
    const { width, paths, spring } = this.riverShape(world, i, cx, cy)
    // Drawn on the ground plane and then foreshortened (half height), so the
    // water and its banks are thinner where the river runs across the screen
    // than where it runs up it, as they would be lying on the ground.
    const g = new Graphics()
    const flat = (pts: [number, number][], dy = 0) => pts.map(([x, y]) => [x, cy + (y - cy) * 2 + dy] as [number, number])
    const cell = world.cells[i]
    // river clay, wherever this hex or a neighbour holds clay
    const clay = cell.resource === 'clay' || neighbours(cell.col, cell.row).some(([nc, nr]) =>
      nc >= 0 && nr >= 0 && nc < world.width && nr < world.height && world.cells[nr * world.width + nc].resource === 'clay')
    const paint = (color: number, w: number, dy = 0, cap: 'butt' | 'round' = 'butt') => {
      for (const path of paths) polyline(g, flat(path, dy))
      g.stroke({ width: w, color, cap, join: 'round' })
      if (spring) { const [sx, sy] = flat(paths[0], dy)[0]; g.circle(sx, sy, w / 2).fill(color) }
    }
    if (clay) {
      // Clay banks: a mottled band of red-brown clay with ochre, rust, grey and
      // dried-pale patches, wet and dark right at the water. Rounded ends, so
      // where the clay country starts or stops it tapers instead of squaring off.
      paint(0xa4684a, width + 2 + 4, 0, 'round')
      const rnd = mulberry32(i * 2654435761)
      const MOTTLE = [0xc08a54, 0x8e4a2e, 0x9a958a, 0xd4ae7c, 0xb06c44]
      for (const path of paths) {
        const pts = flat(path)
        for (let k = 0; k + 1 < pts.length; k++) {
          const [x0, y0] = pts[k], [x1, y1] = pts[k + 1]
          const len = Math.hypot(x1 - x0, y1 - y0) || 1
          const nx = -(y1 - y0) / len, ny = (x1 - x0) / len
          for (let d = 0; d < len; d += 1.6) {
            const t = d / len, side = rnd() < 0.5 ? -1 : 1
            const off = (width / 2 + 1.5 + rnd() * 5) * side
            const x = x0 + (x1 - x0) * t + nx * off, y = y0 + (y1 - y0) * t + ny * off
            g.ellipse(x, y, 1 + rnd() * 1.8, 1 + rnd() * 1.4).fill(MOTTLE[Math.floor(rnd() * MOTTLE.length)])
          }
        }
      }
      paint(0x84503a, width + 3) // wet clay at the water's edge
    } else {
      // an earthy cut where the river has worn into the ground
      paint(0x5c4a34, width + 4)
    }
    // the water sits a little below the ground: shifted down, it leaves the far bank's face showing
    paint(0x2868b8, width + 2, 2)
    paint(0x50a8f0, width, 2)
    g.scale.set(1, 0.5)
    g.y = cy / 2
    return g
  }


  /** Flowing current on a river hex, and a waterfall where it drops off a cliff toward the viewer. */
  private riverLife(world: World, i: number, cx: number, cy: number, revealed: Set<number>, z: (i: number, layer: number) => number) {
    const TP = this.atlas.meta.tier
    const cell = world.cells[i]
    const down = world.cells[cell.riverTo]
    const { width, lip, flows } = this.riverShape(world, i, cx, cy)
    const legs = flows
    const zr = z(i, 1.1)
    const animate = !this.last?.showAll && !this.hearsay.has(i)
    if (animate) this.ambient.add(cx, cy, () => legs.flatMap((pts, k) => this.ambient.stream(pts, width, i * 7 + k).map((n) => [n, zr] as [Container, number])))
    // a waterfall shows only on the cliff faces facing us (the hex below is SE, S or SW)
    const drop = cell.tier - down.tier
    const k = neighbours(cell.col, cell.row).findIndex(([nc, nr]) => nr * world.width + nc === cell.riverTo)
    if (drop > 0 && k >= 1 && k <= 3 && revealed.has(cell.riverTo)) {
      // the water column down the cliff (static), then its motion (animated, near the camera only)
      const w = Math.max(2, width), x0 = Math.round(lip[0] - w / 2), y0 = Math.round(lip[1]), h = drop * TP
      const col = new Graphics()
      col.rect(x0 - 1, y0, w + 2, h).fill({ color: 0x2868b8 })
      col.rect(x0, y0, w, h).fill({ color: 0x50a8f0 })
      col.cullable = true
      col.zIndex = z(i, 1.15)
      this.cells.addChild(col)
      const zc = z(i, 1.2), zd = z(cell.riverTo, 1.2)
      if (animate) this.ambient.add(lip[0], lip[1], () => {
        const [col, splash] = this.ambient.fall(lip[0], lip[1], drop * TP, width, i)
        return [...col.map((n) => [n, zc] as [Container, number]), ...splash.map((n) => [n, zd] as [Container, number])]
      })
    }
  }

  // ---------------------------------------------------------------- input

  private pick(cssX: number, cssY: number) {
    const s = this.last
    if (!s) return null
    const x = this.camX + cssX / this.zoom
    const y = this.camY + cssY / this.zoom
    const TP = this.atlas.meta.tier
    const revealed = visibleSet(s)
    let best: { col: number; row: number; depth: number; x: number; y: number } | null = null
    for (let t = 0; t <= this.atlas.meta.maxTier; t++) {
      const h = pixelToHex(x, y + t * TP, this.W)
      if (h.col < 0 || h.row < 0 || h.col >= s.world.width || h.row >= s.world.height) continue
      const i = h.row * s.world.width + h.col
      const tier = revealed.has(i) ? s.world.cells[i].tier : 0
      if (tier !== t) continue
      const depth = h.row * 2 + (h.col & 1)
      if (!best || depth > best.depth) best = { ...h, depth, x, y: y + t * TP }
    }
    return best
  }

  private bindInput() {
    const c = this.app.canvas
    const pts = new Map<number, { x: number; y: number }>()
    let moved = 0
    let pinch0 = 0, zoom0 = this.zoom
    const rel = (e: PointerEvent) => {
      const r = this.host.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId)
      pts.set(e.pointerId, rel(e))
      this.app.ticker.maxFPS = 0
      moved = 0
      if (pts.size === 2) {
        const [a, b] = [...pts.values()]
        pinch0 = Math.hypot(a.x - b.x, a.y - b.y)
        zoom0 = this.zoom
      }
    })
    c.addEventListener('pointermove', (e) => {
      const prev = pts.get(e.pointerId)
      if (!prev) return
      const p = rel(e)
      pts.set(e.pointerId, p)
      if (pts.size === 1) {
        const dx = p.x - prev.x, dy = p.y - prev.y
        moved += Math.abs(dx) + Math.abs(dy)
        if (moved >= 8) this.dragging = true
        this.camX -= dx / this.zoom
        this.camY -= dy / this.zoom
        this.applyCamera()
      } else if (pts.size === 2 && pinch0 > 0) {
        moved = 99
        const [a, b] = [...pts.values()]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        this.setZoom(zoom0 * (d / pinch0), { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
      }
    })
    const up = (e: PointerEvent) => {
      const p = pts.get(e.pointerId)
      pts.delete(e.pointerId)
      if (pts.size < 2) pinch0 = 0
      if (pts.size === 0) { this.dragging = false; this.app.ticker.maxFPS = IDLE_FPS }
      if (p && moved < 8 && pts.size === 0) {
        const h = this.pick(p.x, p.y)
        if (h) this.onSelect(h.col, h.row, h.x, h.y)
      }
    }
    c.addEventListener('pointerup', up)
    c.addEventListener('pointercancel', up)
    // Wheel and trackpad: a Mac trackpad sends dozens of small wheel events per
    // swipe, so collect them and zoom one level per notch-sized amount, at most
    // every 260 ms. Pinch (ctrlKey) gives small deltas, so it needs less.
    let wheelAcc = 0, lastStep = 0
    c.addEventListener('wheel', (e) => {
      e.preventDefault()
      const px = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY
      const NOTCH = e.ctrlKey ? 30 : 160
      if (Math.sign(px) !== Math.sign(wheelAcc)) wheelAcc = 0
      wheelAcc += px
      const now = performance.now()
      if (Math.abs(wheelAcc) < NOTCH || now - lastStep < 260) return
      const r = this.host.getBoundingClientRect()
      this.zoomStep(wheelAcc < 0 ? 1 : -1, { x: e.clientX - r.left, y: e.clientY - r.top })
      wheelAcc = 0
      lastStep = now
    }, { passive: false })
  }
}

/** Hexes drawn unfogged: everything while choosing a site (or with no
 *  player yet, or a visitor to an empty world), otherwise what any player in the world has seen. */
function visibleSet(s: SceneInput): Set<number> {
  // a visitor to a world nobody has explored yet sees the land waiting to be settled
  // a nomad world is too big to show whole: what's been seen, and the land round the start
  const nw = s.world.nomad
  // development review (?seeall): a nomad world's places and the land round them, to look over the towns
  if (nw && import.meta.env.DEV && typeof location !== 'undefined' && location.search.includes('seeall')) {
    const out = new Set([...s.state.revealed, ...hearsayOf(s.state, s.viewer)])
    for (const p of nw.places) for (const o of spiral(p, 6)) if (o.col >= 0 && o.row >= 0 && o.col < s.world.width && o.row < s.world.height) out.add(o.row * s.world.width + o.col)
    return out
  }
  if (nw && (s.showAll || !s.viewer)) {
    const out = new Set(s.state.revealed)
    for (const o of spiral(nw.start, nw.start.radius + 8)) if (o.col >= 0 && o.row >= 0 && o.col < s.world.width && o.row < s.world.height) out.add(o.row * s.world.width + o.col)
    return out
  }
  if (s.showAll || (!s.viewer && (!s.guest || !s.state.revealed.length))) return new Set(s.world.cells.map((_, i) => i))
  // land this player's camp heard of (gossip) is drawn too, under a haze (see Fog); a guest sees only what's been seen
  return new Set([...s.state.revealed, ...(s.guest ? [] : hearsayOf(s.state, s.viewer))])
}

/** A chunky 2 px dashed line (3 on, 2 off), pixel-snapped, with a dark
 *  1 px shadow under each dash so it reads on light and dark ground. */
function dashed(g: Graphics, x0: number, y0: number, x1: number, y1: number, color: number) {
  const len = Math.hypot(x1 - x0, y1 - y0)
  if (len < 0.5) return
  const ux = (x1 - x0) / len, uy = (y1 - y0) / len
  const ON = 3, OFF = 2
  for (let d = 0; d < len; d += ON + OFF) {
    const e = Math.min(len, d + ON)
    for (let t = d; t < e; t += 1) {
      const x = Math.round(x0 + ux * t), y = Math.round(y0 + uy * t)
      g.rect(x, y + 1, 2, 1).fill({ color: 0x141424, alpha: 0.45 })
      g.rect(x, y, 2, 1).fill(color)
    }
  }
}

/** Skip drawing anything off-screen (matters most for the canvas renderer). Pixi's own CullerPlugin checks every piece
 *  of the map (some 10,000) every frame; the pieces it hides only stand still or sway on the spot, so they're checked
 *  again only when the camera moves or the scene changes (see MapView.recull), and twice a second in any case. */
const CULL_EVERY_MS = 500
class LazyCuller {
  static extension = { priority: 10, type: ExtensionType.Application, name: 'lazy-culler' }
  static init(this: Application & { cullDirty?: boolean }) {
    let at = 0
    this.render = () => {
      const now = performance.now()
      if (this.cullDirty !== false || now - at > CULL_EVERY_MS) {
        Culler.shared.cull(this.stage, this.renderer.screen, true)
        this.cullDirty = false
        at = now
      }
      this.renderer.render({ container: this.stage })
    }
  }
  static destroy() {}
}
extensions.add(LazyCuller)

/** Zoom levels: below 1 shrinks the scene to see the whole continent. */
/** A field's crop rows, tinted a little by the crop (wheat as drawn, golden): flax a blue-green with its flowers, barley
 *  a duller tan, maize a yellower green. (A tint only darkens, so each is a shift of hue, not a lighter colour.) */
const CROP_TINT: Record<string, number> = { flax: 0xa8c8f0, barley: 0xe4dccc, maize: 0xd8f090 }

/** spare canvas pixels round the map on each side (see applyCamera) */
const PAD = 1

export const ZOOMS = [0.125, 0.25, 0.5, 1, 2, 3, 4, 5, 6]

/** Corners of the projected top face (flat-top hex squashed to W x W/2),
 *  clockwise from the right-hand point. */
const WATER = new Set(['deep', 'ocean', 'shallow'])
const MOUNTAIN_FEATURE = new Set(['mountain', 'mountain_snow'])
const DIM = 0x5c5c70

/** A stronghold: a stone curtain wall with corner towers round a tall keep and a red banner (or broken stumps once fallen). */
/** A piece of a town wall: grey stone, its face towards the viewer, its walk on top, battlements along the
 *  outer edge (wallOf gives the line it stands on and the line inward of it). Raised and shorter, a gate's beam.
 *  On whole pixels, so it stays as crisp as the sprites when zoomed in. */
const WALL_H = 7, GATE_H = 13
const STONE = { face: 0x8f887b, inner: 0x6c665b, top: 0x9a9487, line: 0x3e3a32, merlon: 0x8a8478 }
function drawWall(g: Graphics, p: WallPiece, raise = 0, h = WALL_H) {
  const px = (q: [number, number], d: number): [number, number] => [Math.round(q[0]), Math.round(q[1]) - d]
  // its top at each end: higher where it climbs to meet a run of wall a level up
  const ta = raise + h + (p.ha ?? 0), tb = raise + h + (p.hb ?? 0)
  // the face we see: the outer one on the near side of the town, the inner one across the far side
  const [f0, f1] = p.front ? [p.a, p.b] : [p.ai, p.bi]
  const face = p.front ? STONE.face : STONE.inner
  // the wall's shadow on the cobbles at its foot (inside the town, where the far side faces us)
  if (!p.front && !raise) g.poly([px(f0, 0), px(f1, 0), px(f1, -3), px(f0, -3)].flat(), true).fill({ color: 0x2a251e, alpha: 0.3 })
  g.poly([px(f0, raise), px(f1, raise), px(f1, tb), px(f0, ta)].flat(), true).fill(face)
  if (!raise) g.poly([px(f0, 3), px(f1, 3), px(f1, 4), px(f0, 4)].flat(), true).fill(shadeOf(face, 0.85))
  g.poly([px(f0, raise - 1), px(f1, raise - 1), px(f1, raise), px(f0, raise)].flat(), true).fill(STONE.line)
  // the top, with a dark edge all round so it stands out from the cobbles behind
  const top = [px(p.a, ta), px(p.b, tb), px(p.bi, tb), px(p.ai, ta)]
  g.poly(top.flat(), true).fill(STONE.top).stroke({ width: 1, color: STONE.line, alignment: 0, alpha: 0.9 })
  // battlements on the outer edge, every few pixels, dark-capped
  const L = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1])
  for (let d = 1; d < L - 1; d += 3) {
    const k = d / L, x = Math.round(p.a[0] + (p.b[0] - p.a[0]) * k), y = Math.round(p.a[1] + (p.b[1] - p.a[1]) * k - ta - (tb - ta) * k)
    g.rect(x - 0.5, y - 3, 3, 3).fill(STONE.line).rect(x, y - 2, 2, 2).fill(STONE.merlon)
  }
}

/** A gate's pillar: a square stone pier, taller than the wall, capped (its front and top, as the view sees a box). */
function drawGatePost(g: Graphics, x0: number, y0: number) {
  const x = Math.round(x0), y = Math.round(y0), hw = 3, hd = 2, h = GATE_H
  g.rect(x - hw - 1, y + hd - 1, hw * 2 + 3, 2).fill({ color: 0x28281e, alpha: 0.3 })
  // the front face, its right side in shade (the light comes from the left), dark-edged
  g.rect(x - hw - 1, y + hd - h - 1, hw * 2 + 2, h + 2).fill(STONE.line)
  g.rect(x - hw, y + hd - h, hw * 2, h).fill(STONE.face)
  g.rect(x + 1, y + hd - h, hw - 1, h).fill(STONE.inner)
  g.rect(x - hw, y + hd - 5, hw * 2, 1).fill(shadeOf(STONE.face, 0.82))
  g.rect(x - hw, y + hd - 10, hw * 2, 1).fill(shadeOf(STONE.face, 0.82))
  // its top
  g.rect(x - hw, y - hd - h, hw * 2, hd * 2).fill(STONE.top)
}

/** The way through a gate, under its beam: the shadow of the passage, and the two wooden doors standing open
 *  against the pillars. */
function drawGateway(g: Graphics, a: GatePost, b: GatePost) {
  const ax = Math.round(a.x), ay = Math.round(a.y), bx = Math.round(b.x), by = Math.round(b.y)
  // shadow under the beam
  g.poly([ax, ay - GATE_H + 3, bx, by - GATE_H + 3, bx, by - GATE_H + 6, ax, ay - GATE_H + 6], true).fill({ color: 0x2a251e, alpha: 0.55 })
  // the doors, folded back beside each pillar
  const door = (x: number, y: number, dir: number) => {
    g.rect(x + dir * 4 - (dir < 0 ? 2 : 0), y - GATE_H + 4, 2, GATE_H - 3).fill(0x6a4424)
    g.rect(x + dir * 4 - (dir < 0 ? 2 : 0), y - GATE_H + 6, 2, 1).fill(0x3a2614).rect(x + dir * 4 - (dir < 0 ? 2 : 0), y - 4, 2, 1).fill(0x3a2614)
  }
  door(ax, ay, ax < bx ? 1 : -1)
  door(bx, by, bx < ax ? 1 : -1)
}
const shadeOf = (c: number, k: number) => (Math.round(((c >> 16) & 255) * k) << 16) | (Math.round(((c >> 8) & 255) * k) << 8) | Math.round((c & 255) * k)

function drawKeep(g: Graphics, x: number, y: number, W: number, fallen: boolean) {
  const u = Math.max(1, Math.round(W / 32))
  const stone = 0x8a8478, dark = 0x5a554c, light = 0xb0aa9c
  if (fallen) {
    g.rect(x - 9 * u, y - 3 * u, 4 * u, 3 * u).fill(dark).rect(x + 2 * u, y - 5 * u, 3 * u, 5 * u).fill(stone).rect(x + 6 * u, y - 2 * u, 4 * u, 2 * u).fill(dark)
    return
  }
  g.ellipse(x, y + u, 12 * u, 4 * u).fill({ color: 0x000000, alpha: 0.2 })
  // curtain wall and towers
  g.rect(x - 10 * u, y - 6 * u, 20 * u, 6 * u).fill(stone)
  for (const tx of [-11, 8]) g.rect(x + tx * u, y - 9 * u, 4 * u, 9 * u).fill(dark).rect(x + tx * u, y - 10 * u, u, u).fill(dark).rect(x + (tx + 2) * u, y - 10 * u, u, u).fill(dark)
  // the keep, its gate and banner
  g.rect(x - 4 * u, y - 15 * u, 8 * u, 15 * u).fill(light).rect(x - 4 * u, y - 15 * u, 8 * u, u).fill(dark)
  g.rect(x - u, y - 3 * u, 2 * u, 3 * u).fill(0x2a2018)
  g.rect(x, y - 21 * u, u, 6 * u).fill(0x3a2a1a).rect(x + u, y - 21 * u, 4 * u, 3 * u).fill(0xc0302a)
}

/** A pond: dark water with a reedy rim (or cracked mud when it's dried up). */
function drawPond(g: Graphics, x: number, y: number, W: number, dry: boolean) {
  const rx = Math.round(W * 0.13), ry = Math.round(W * 0.055)
  g.ellipse(x, y, rx + 1, ry + 1).fill(dry ? 0x8a6a48 : 0x5a7a3a)
  g.ellipse(x, y, rx, ry).fill(dry ? 0xa88660 : 0x3f78b0)
  if (dry) {
    for (let k = -1; k <= 1; k++) g.rect(x + k * Math.round(rx / 2), y - 1, 1, 2).fill(0x6a4c30)
    return
  }
  g.rect(x - Math.round(rx / 2), y - 1, Math.max(2, Math.round(rx / 3)), 1).fill(0x9cd0f0)
  for (const dx of [-rx, -rx + 2, rx - 2, rx]) g.rect(x + dx, y - ry - 2, 1, 3).fill(0x4e8a2e)
}

/** A clay pit: a scoop in the ground that grows as it's dug. Once dug out (`fill` 1) its floor is wet and
 *  has a faint sheen of water. */
function drawPit(g: Graphics, x: number, y: number, W: number, fill: number) {
  const rx = Math.max(3, Math.round(W * (0.06 + 0.07 * fill))), ry = Math.max(2, Math.round(rx * 0.42))
  g.ellipse(x, y, rx + 1, ry + 1).fill(0x5a3e26)
  g.ellipse(x, y, rx, ry).fill(fill >= 1 ? 0x7a5a3c : 0xb08a58)
  // heaps of dug clay on the rim
  g.rect(x + rx - 1, y - ry - 1, 3, 2).fill(0xc29a64)
  g.rect(x - rx - 1, y + ry - 1, 2, 2).fill(0xc29a64)
  if (fill >= 1) {
    g.rect(x - Math.round(rx / 2), y - 1, Math.max(2, Math.round(rx / 2)), 1).fill({ color: 0x8cb4d0, alpha: 0.85 })
    g.rect(x + 1, y + 1, Math.max(1, Math.round(rx / 4)), 1).fill({ color: 0x8cb4d0, alpha: 0.6 })
  } else {
    for (let k = -1; k <= 1; k++) g.rect(x + k * Math.max(1, Math.round(rx / 2)), y, 1, 1).fill(0x7a5a3c)
  }
}

/** A well: a ring of stones round a dark shaft, under a little roof on two posts. */
function drawWell(g: Graphics, x: number, y: number, W: number) {
  const r = Math.max(3, Math.round(W * 0.05))
  g.ellipse(x + 1, y + 2, r + 2, Math.ceil(r / 2) + 1).fill({ color: 0x000000, alpha: 0.2 })
  g.rect(x - r, y - r, r * 2, r).fill(0x8c887c)
  g.ellipse(x, y, r, Math.ceil(r / 2)).fill(0x8c887c)
  g.ellipse(x, y - r, r, Math.ceil(r / 2)).fill(0xb4b0a4)
  g.ellipse(x, y - r, r - 1, Math.max(1, Math.ceil(r / 2) - 1)).fill(0x1e2430)
  g.rect(x - r, y - r * 3, 1, r * 2).fill(0x6a4a2a)
  g.rect(x + r - 1, y - r * 3, 1, r * 2).fill(0x6a4a2a)
  g.poly([x - r - 2, y - r * 3, x, y - r * 4, x + r + 2, y - r * 3]).fill(0x9a4a30)
}
/** the shade over land that can't be settled: its alpha drifts between lo and hi every `period` seconds */
const UNSETTLABLE = { lo: 0.3, hi: 0.5, period: 3.2 }




function polyline(g: Graphics, pts: [number, number][]) {
  g.moveTo(pts[0][0], pts[0][1])
  for (let k = 1; k < pts.length; k++) g.lineTo(pts[k][0], pts[k][1])
}

function hexCorners(cx: number, cy: number, W: number): [number, number][] {
  const hw = W / 2, qw = W / 4, hh = W / 4
  return [[cx + hw, cy], [cx + qw, cy + hh], [cx - qw, cy + hh], [cx - hw, cy], [cx - qw, cy - hh], [cx + qw, cy - hh]]
}

// neighbour order from hex.ts: NE, SE, S, SW, NW, N  ->  matching face edge (corner pairs)
const EDGE_CORNERS: [number, number][] = [[5, 0], [0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]
