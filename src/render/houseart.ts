/** The Blender-rendered houses (cottages, town houses, well, church, ...): one sheet, loaded next to
 *  the tile atlas. Made by tools/blender/render_houses.py and packed by tools/pack_houses.py into
 *  public/art/houses. Every sprite is 64x96 with its ground point at (32, 80), like the atlas's
 *  features, so it's placed the same way.
 *  The same sheet holds a sprite for each building on the map (`k_<building id>`) and the orc and goblin
 *  camps (`k_lair_<kind>`), from tools/blender/render_buildings.py; MapView falls back to the atlas without them.
 *
 *  The sheet is a nicety: if it can't be loaded the game keeps drawing the old village and
 *  houses, so a failure here is never fatal. */
import { ImageSource, Rectangle, Texture } from 'pixi.js'
import { decodeSite, type Site, type SiteGrid } from './footprint'

export interface HouseArt {
  /** the sprite for a key (e.g. 't_tile_y_0', 'c_M_thatch_x_1', 'well'), or null if the sheet lacks it */
  tex: (key: string) => Texture | null
  /** where the ground point sits in a sprite (px from its top left) */
  anchor: { x: number; y: number; w: number; h: number }
  /** a hex building's walking plan (from its Blender model), or null if it has none */
  site: (key: string) => Site | null
  /** a hex building's ground layer (crops, yards, pits: drawn under roads), or null */
  ground: (key: string) => Texture | null
  /** an animation's frames (`k_mill_s` -> the windmill's sails), or [] */
  anim: (key: string) => Texture[]
  /** where a building's smoke leaves it: px from the sprite's ground point (x right, y down) and a size, or [] */
  smoke: (key: string) => { x: number; y: number; size: number; dust?: boolean }[]
}

interface Sheet {
  w: number; h: number; ax: number; ay: number; hash?: string
  /** the sheets (a texture stays within 2048 px): a frame is [x, y] on the first, [x, y, page] on a later one */
  pages?: { file: string; hash: string }[]
  frames: Record<string, [number, number] | [number, number, number]>
  buildings?: { grid: SiteGrid; walk: Record<string, string>; doors: Record<string, [number, number]>; ground: string[]; anim: Record<string, number>; smoke?: Record<string, [number, number, number, number, string?][]> }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`couldn't load ${url}`))
    img.src = url
  })
}

export async function loadHouseArt(): Promise<HouseArt> {
  const base = `${import.meta.env.BASE_URL}art/houses/`
  const sheet: Sheet = await (await fetch(`${base}houses.json`, { cache: 'no-cache' })).json()
  // versioned by each image's fingerprint, like the tile atlas
  const pages = sheet.pages ?? [{ file: 'houses.png', hash: sheet.hash ?? '' }]
  const imgs = await Promise.all(pages.map((p) => loadImage(`${base}${p.file}${p.hash ? `?v=${p.hash}` : ''}`)))
  const sources = imgs.map((img) => new ImageSource({ resource: img, scaleMode: 'nearest' }))
  const cache = new Map<string, Texture>()
  const sites = new Map<string, Site | null>()
  const B = sheet.buildings
  const tex = (key: string) => {
    const hit = cache.get(key)
    if (hit) return hit
    const f = sheet.frames[key]
    if (!f) return null
    const t = new Texture({ source: sources[f[2] ?? 0], frame: new Rectangle(f[0], f[1], sheet.w, sheet.h) })
    cache.set(key, t)
    return t
  }
  return {
    anchor: { x: sheet.ax, y: sheet.ay, w: sheet.w, h: sheet.h },
    tex,
    site(key) {
      if (!sites.has(key)) sites.set(key, B?.walk[key] && B.doors[key] ? decodeSite(B.grid, B.walk[key], B.doors[key]) : null)
      return sites.get(key)!
    },
    ground: (key) => (B?.ground.includes(key) ? tex(`${key}_g`) : null),
    // model units to px: 32 across, 32/sqrt(3) up the screen per unit back, 32*sin(tilt) up per unit of height
    smoke: (key) => (B?.smoke?.[key] ?? []).map(([x, y, z, size, kind]) => ({ x: x * 32, y: -y * 18.475 - z * 26.13, size, dust: kind === 'dust' })),
    anim: (key) => Array.from({ length: B?.anim[key] ?? 0 }, (_, k) => tex(`${key}${k}`)).filter((t): t is Texture => !!t),
  }
}
