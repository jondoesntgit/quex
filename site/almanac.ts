/** The Almanac (/almanac/): how Quex works.
 *  - Written pages: site/almanac/*.md (front matter: title, order, summary).
 *  - Reference pages, made from the game's own rules (src/game), so they can't fall out of date: every building,
 *    every good, the actions and the tools.
 *  The numbers are the default rules. (When worlds get their own settings, pass a world's rules in here.) */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  ACTIONS, BUILDINGS, DEEPEN_COST, DEPTH_YIELD, EAT, FOOD, FOOD_SCALE, FUEL_PEOPLE, GATHER, GOOD_LABEL, GOODS, HABIT_PRESETS, isBulk, KIT,
  GEM_ODDS, MILLED, seedOf, seedPerField, isGrain, MAX_DEPTH, MAX_HABIT_SLOTS, MINE_RATE, ORES, PERFECT_DAYS_PER_SLOT, RAIN_BONUS, ROAD_TEAM, SIZE_POINTS, STATION_RATE,
  STREAK_MAX, STREAK_STEP, TOOL_FAMILIES, TOOLS, type BuildingDef, type BuildingId, type Good, type Goods, type TaskSize,
} from '../src/game/data'
import { CROP_SEASON, SEASON_WEEKS, type WeekSeason } from '../src/game/calendar'
import { CARRY_EACH, needOf } from '../src/game/workers'
import { GROW_MORALE, VILLAGE_RADIUS } from '../src/game/reducer'
import { COPPER_PER_SILVER, VALUE, WAGON_LB, WANT, WEIGHT, rates } from '../src/game/market'
import { DAY } from '../src/game/prices'

/** What one of a good weighs, in pounds, as it's counted (a wagon load, a ration, a piece). */
function lbOf(g: Good): string {
  // food by the ration (what the game shows), bulk goods by the wagon load, salt by the pinch, the rest by the piece
  const lb = WEIGHT[g] / (FOOD[g]?.value ?? 1)
  const n = lb >= 10 ? Math.round(lb).toLocaleString('en') : String(Math.round(lb * 100) / 100)
  return `${n} lb ${FOOD[g] ? 'a ration' : g === 'salt' ? 'a pinch' : isBulk(g) ? 'a load' : g === 'ox' || g === 'sheep' ? 'a head' : 'a piece'}`
}

/** A price in copper (silver too, past ten), to two figures. */
function copper(x: number): string {
  const c = x / VALUE.copper
  const r = c >= 10 ? Math.round(c) : c >= 1 ? Math.round(c * 10) / 10 : Math.round(c * 100) / 100
  return `${r} copper${c >= COPPER_PER_SILVER * 2 ? ` (${Math.round((c / COPPER_PER_SILVER) * 10) / 10} silver)` : ''}`
}
/** What one of a good is worth, and what merchants pay for it and ask for it: from the remotest village (a pedlar,
 *  at the worst rates) to the best-connected hub. Money (copper, silver) is taken at face value. */
function priceOf(g: Good): { worth: string; buy: string; sell: string } {
  // food by the ration, as the game shows it
  const v = VALUE[g] / (FOOD[g]?.value ?? 1)
  if (g === 'copper' || g === 'silver') return { worth: copper(v), buy: copper(v), sell: '—' }
  const lo = rates(0), hi = rates(1)
  const bare = (x: number) => copper(x).replace(/ copper.*$/, '')
  return { worth: copper(v), buy: `${bare(v * lo.buy)}–${copper(v * hi.buy)}`, sell: `${bare(v * hi.sell)}–${copper(v * lo.sell)}` }
}
import { shown, shownCost } from '../src/game/amount'
import { CAMP_RADIUS, HEARTH_CAP, HERD_ROAM, TENT_SLEEPS } from '../src/game/nomad'
import { BARN_BEASTS, CART_CARRY, GOBLIN_REACH, GOBLIN_TAKE, HANDCART, HAY_BARN, HAY_ROT, HEARTH_CARRY, HEARTH_CHEST, OXEN_PER_WAGON, RAIN_ROT } from '../src/game/cover'
import { esc, inline, readDocs, render, type Doc } from './md'

export interface Out { path: string; title: string; description?: string; body: string }

const pct = (x: number) => `${Math.round(x * 100)}%`

/** Numbers the written pages can use as {{NAME}}. */
export const FACTS: Record<string, string> = {
  VILLAGE_RADIUS: String(VILLAGE_RADIUS),
  SEASON_WEEKS: String(SEASON_WEEKS),
  EAT: String(EAT),
  FOOD_SCALE: String(FOOD_SCALE),
  STREAK_STEP: pct(STREAK_STEP),
  STREAK_MAX: pct(STREAK_MAX),
  RAIN_BONUS: pct(RAIN_BONUS),
  ROAD_TEAM: String(ROAD_TEAM),
  FUEL_PEOPLE: String(FUEL_PEOPLE),
  BIG_POINTS: String(SIZE_POINTS.big),
  MEDIUM_POINTS: String(SIZE_POINTS.medium),
  SMALL_POINTS: String(SIZE_POINTS.small),
  CARRY_EACH: String(CARRY_EACH),
  WAGON_LB: WAGON_LB.toLocaleString('en-US'),
  MAX_HABIT_SLOTS: String(MAX_HABIT_SLOTS),
  PERFECT_DAYS_PER_SLOT: String(PERFECT_DAYS_PER_SLOT),
  MAX_DEPTH: String(MAX_DEPTH),
  STATION_RATE: String(STATION_RATE),
  CROP_SPRING: pct(CROP_SEASON.spring),
  CROP_SUMMER: pct(CROP_SEASON.summer),
  CROP_AUTUMN: pct(CROP_SEASON.autumn),
  GROW_MORALE: `${GROW_MORALE}%`,
  // what a worker's day is worth, in copper (see src/game/prices.ts)
  DAY_COPPER: String(Math.round((DAY / VALUE.copper) * 10) / 10),
  COPPER_PER_SILVER: String(COPPER_PER_SILVER),
  WANT: `${WANT}×`,
  // a nomad world's wagon train (src/game/nomad.ts, cover.ts)
  CAMP_RADIUS: String(CAMP_RADIUS),
  HERD_ROAM: String(HERD_ROAM),
  HEARTH_CAP: String(HEARTH_CAP),
  TENT_SLEEPS: String(TENT_SLEEPS),
  HEARTH_CARRY: HEARTH_CARRY.toLocaleString('en-US'),
  HEARTH_CHEST: HEARTH_CHEST.toLocaleString('en-US'),
  LIVING_CHEST: (BUILDINGS.living_wagon.chest ?? 0).toLocaleString('en-US'),
  STORE_WAGON: (BUILDINGS.store_wagon.carries ?? 0).toLocaleString('en-US'),
  CART_CARRY: CART_CARRY.toLocaleString('en-US'),
  HANDCART: HANDCART.toLocaleString('en-US'),
  OXEN_PER_WAGON: String(OXEN_PER_WAGON),
  HAY_BARN: String(HAY_BARN),
  BARN_BEASTS: String(BARN_BEASTS),
  RAIN_ROT: pct(RAIN_ROT),
  HAY_ROT: pct(HAY_ROT),
  GOBLIN_TAKE: pct(GOBLIN_TAKE),
  GOBLIN_REACH: String(GOBLIN_REACH),
  WORKSHOP_CREW: String(needOf({ type: 'workshop_wagon', order: 'planks', fitting: 'workbench' })),
}

const slug = (id: string) => id.replace(/_/g, '-')
export const buildingPath = (id: BuildingId) => `/almanac/buildings/${slug(id)}/`
export const goodPath = (g: Good) => `/almanac/goods/${slug(g)}/`
const REFERENCE = [
  { path: '/almanac/buildings/', title: 'Buildings' },
  { path: '/almanac/goods/', title: 'Goods' },
  { path: '/almanac/actions/', title: 'Actions' },
  { path: '/almanac/tools/', title: 'Tools' },
]

const SIZE_WORD: Record<TaskSize, string> = { small: 'Small', medium: 'Medium', big: 'Big' }
const SEASONS: WeekSeason[] = ['spring', 'summer', 'autumn', 'winter']
const ROLE_TITLE: Record<string, string> = {
  any: 'For every village', farm: 'Farming', port: 'The shore and the sea', mining: 'Mining, metal and powder',
  forestry: 'The forest', herding: 'Herding', explorer: 'Exploring',
}
const list = (xs: string[], last = 'or') => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${last} ${xs.at(-1)}`)

export class Almanac {
  docs: Doc[]
  private icons: Set<Good>

  constructor(root: string) {
    this.docs = readDocs(join(root, 'site/almanac')).sort((a, b) => Number(a.meta.order ?? 99) - Number(b.meta.order ?? 99))
    for (const d of this.docs) if (!d.meta.title) throw new Error(`${d.file}: needs a title`)
    this.icons = new Set(GOODS.filter((g) => existsSync(join(root, 'public/icons', `${g}.png`))))
  }

  /** [[name]] → a page: written pages by title or file name, buildings and goods by name or id, the reference lists. */
  link = (name: string): string | undefined => {
    const k = name.toLowerCase()
    if (k === 'the almanac' || k === 'almanac') return '/almanac/'
    const doc = this.docs.find((d) => d.slug === k || d.meta.title.toLowerCase() === k)
    if (doc) return `/almanac/${doc.slug}/`
    const ref = REFERENCE.find((r) => r.title.toLowerCase() === k)
    if (ref) return ref.path
    const b = Object.values(BUILDINGS).find((x) => x.id === k || x.name.toLowerCase() === k)
    if (b) return buildingPath(b.id)
    const g = GOODS.find((x) => x === k || GOOD_LABEL[x].toLowerCase() === k)
    if (g) return goodPath(g)
    const t = TOOLS.find((x) => x.name.toLowerCase() === k)
    if (t) return goodPath(t.id)
    return undefined
  }

  fact = (name: string) => FACTS[name]

  /** What makes a good: each building (and recipe) that turns out some, with what it takes. Wagons and camp
   *  buildings only where nothing else makes it, so a settled village's tree isn't doubled by the workshop wagon. */
  makers(g: Good): { b: BuildingId | 'gather'; takes: Goods; label?: string }[] {
    const all: { b: BuildingId | 'gather'; takes: Goods; label?: string; camp?: boolean }[] = []
    for (const def of Object.values(BUILDINGS)) {
      if (def.legacy) continue
      const camp = !!def.wagon || !!def.camp
      // a smelting station's orders name no ore: it works the ores that go to it, with charcoal
      const ores = def.smelts ? Object.fromEntries([...(Object.keys(ORES) as Good[]).filter((o) => ORES[o]!.station === def.id).map((o) => [o, 1]), ['charcoal', 1]]) : {}
      for (const r of def.recipes ?? []) if (r.produces[g]) all.push({ b: def.id, takes: Object.keys(r.consumes).length ? r.consumes : ores, label: r.level ? `level ${r.level}` : r.fitting ? GOOD_LABEL[r.fitting].toLowerCase() : undefined, camp })
      if (!def.recipes && (def.produces?.[g] || SEASONS.some((x) => def.seasonal?.[x]?.[g]))) all.push({ b: def.id, takes: def.consumes ?? {}, camp })
      if (def.crops?.some((c) => c.produces[g])) all.push({ b: def.id, takes: {}, label: def.crops.find((c) => c.produces[g])!.name.toLowerCase(), camp })
      if (def.mine && def.resource && (ORES[g] || g === 'coal')) all.push({ b: def.id, takes: {} })
    }
    if (g === 'stone') all.push({ b: 'quarry', takes: {} })
    if (g === 'marble') all.push({ b: 'quarry', takes: {}, label: 'level 3' })
    for (const [ore, o] of Object.entries(ORES) as [Good, NonNullable<(typeof ORES)[Good]>][]) {
      if (o.metal === g || o.byproduct?.[g]) all.push({ b: o.station, takes: { [ore]: 1, charcoal: 1 }, label: o.with ? `${GOOD_LABEL[ore].toLowerCase()} roasted at a ${BUILDINGS[o.with].name.toLowerCase()}` : undefined })
    }
    if (Object.values(GATHER).includes(g)) all.push({ b: 'gather', takes: {} })
    const settled = all.filter((m) => !m.camp)
    return settled.length ? settled : all
  }

  /** How a good is made (or a building built), traced back to what comes out of the ground: a Mermaid flowchart.
   *  Goods are rounded, buildings square; an arrow runs from what a building takes to what it makes. */
  tree = (name: string): string | undefined => {
    const root = GOODS.includes(name as Good) ? { good: name as Good } : BUILDINGS[name as BuildingId] ? { building: name as BuildingId } : null
    if (!root) return undefined
    const q = (x: string) => x.replace(/"/g, '#quot;')
    const gid = (g: string) => `g_${g}`, bid = (b: string) => `b_${b}`
    const goods = new Set<Good>(), blds = new Set<BuildingId | 'gather'>(), edges = new Set<string>()
    const flow = (from: string, to: string, label?: string, dotted = false) => edges.add(`${from} ${dotted ? '-.->' : '-->'}${label ? `|${q(label)}|` : ''} ${to}`)
    const seen = new Set<Good>()
    const visit = (g: Good) => {
      goods.add(g)
      if (seen.has(g)) return
      seen.add(g)
      for (const m of this.makers(g)) {
        blds.add(m.b)
        flow(bid(m.b), gid(g), m.label)
        for (const x of Object.keys(m.takes) as Good[]) { flow(gid(x), bid(m.b)); visit(x) }
      }
    }
    if (root.building) {
      blds.add(root.building)
      for (const g of Object.keys(BUILDINGS[root.building].cost) as Good[]) { flow(gid(g), bid(root.building), 'built from', true); visit(g) }
    } else visit(root.good!)
    const top = root.good ? gid(root.good) : bid(root.building!)
    const lines = ['flowchart LR',
      ...[...blds].map((b) => b === 'gather' ? `  ${bid(b)}["Gathered by hand"]:::bld` : `  ${bid(b)}["${q(BUILDINGS[b].name)}"]:::bld`),
      ...[...goods].map((g) => `  ${gid(g)}(["${q(GOOD_LABEL[g])}"]):::good`),
      ...[...edges].map((e) => `  ${e}`),
      ...[...blds].filter((b) => b !== 'gather').map((b) => `  click ${bid(b)} "${buildingPath(b as BuildingId)}"`),
      ...[...goods].map((g) => `  click ${gid(g)} "${goodPath(g)}"`),
      '  classDef bld font-weight:bold,stroke-width:2px',
      `  style ${top} stroke-width:3px`]
    const title = root.good ? GOOD_LABEL[root.good] : BUILDINGS[root.building!].name
    return `<figure class="tree" data-pagefind-ignore><figcaption>${esc(title)}</figcaption><pre class="mermaid">\n${esc(lines.join('\n'))}\n</pre></figure>`
  }

  /** The crops a field can grow (each once), with the field that grows them. */
  private cropList() {
    const seen = new Map<string, { crop: NonNullable<BuildingDef['crops']>[number]; nomad: boolean }>()
    for (const def of Object.values(BUILDINGS)) for (const c of def.crops ?? []) if (!def.legacy && !seen.has(c.id)) seen.set(c.id, { crop: c, nomad: !!c.nomad })
    return [...seen.values()]
  }

  /** What grows into what: each crop, the seed that sows it, what it gives in autumn, and what those become. */
  crops(): string {
    const goodsOf = (gs: Good[]) => gs.map((g) => this.good(g)).join(', ')
    const rows = this.cropList().map(({ crop: c, nomad }) => {
      const seed = seedOf(c.id), out = Object.keys(c.produces) as Good[]
      const grain = isGrain(seed) ? MILLED[seed] : null
      const onward = grain ? [grain.flour, grain.bread] : out.includes('flax') ? (['linen'] as Good[]) : []
      return `<tr><td><b>${esc(c.name)}</b>${nomad ? ' (nomad world)' : ''}</td><td>${this.good(seed)}, ${seedPerField(c.id)} a field in spring</td><td>${goodsOf(out)}</td><td>${onward.length ? goodsOf(onward) : '–'}</td></tr>`
    }).join('')
    return `<div class="table"><table><thead><tr><th>Crop</th><th>Sown with</th><th>Reaped in autumn</th><th>Then</th></tr></thead><tbody>${rows}</tbody></table></div>`
  }

  /** Whether a good is made from other goods (so it has a tree worth drawing). */
  hasTree = (g: Good) => this.makers(g).some((m) => Object.keys(m.takes).length > 0)

  /** A building's levels: what each takes, and what it unlocks. */
  levels(def: BuildingDef): string {
    if (def.mine) {
      const rows = [2, 3, 4].filter((d) => DEEPEN_COST[d]).map((d) => `<tr><td>${d}</td><td>${this.amounts(DEEPEN_COST[d], true)}</td><td>${d <= MAX_DEPTH ? '' : 'nomad world only. '}${DEPTH_YIELD[d] ? `×${DEPTH_YIELD[d]} ore a night (nomad world)` : ''}${GEM_ODDS[d] ? `, rough gems ${Math.round(GEM_ODDS[d] * 100)}% of nights` : ''}</td></tr>`).join('')
      return `<h2>Levels</h2>
<p>Sink the shaft a level at a time (a big task; in the nomad world a level takes as many big tasks as its number). Each level reaches ore the one above doesn't.</p>
<div class="table"><table><thead><tr><th>Level</th><th>Shoring</th><th>Gives</th></tr></thead><tbody>${rows}</tbody></table></div>`
    }
    if (!def.maxLevel) return ''
    const rows = Array.from({ length: def.maxLevel - 1 }, (_, k) => k + 2).map((lv) => {
      const opens = (def.recipes ?? []).filter((r) => r.level === lv).map((r) => esc(r.name))
      return `<tr><td>${lv}</td><td>${lv} big</td><td>${def.levelCost?.[lv] ? this.amounts(def.levelCost[lv]!, true) : 'nothing more'}</td><td>${opens.length ? `Makes ${opens.join(', ')}` : ''}</td></tr>`
    }).join('')
    return `<h2>Levels</h2>
<p>Raise it a level with the <a href="/almanac/actions/">Improve</a> action: all the big tasks for the level at once, and the goods. What each level does is in the description above.</p>
<div class="table"><table><thead><tr><th>Level</th><th>Tasks</th><th>Goods</th><th>Opens</th></tr></thead><tbody>${rows}</tbody></table></div>`
  }

  sidebar(here: string): string {
    const item = (path: string, title: string) => `<li><a href="${path}"${path === here ? ' aria-current="page"' : ''}>${esc(title)}</a></li>`
    return `<div id="search" class="search"></div>
<details class="side-nav"><summary>The Almanac</summary>
<p class="side-head"><a href="/almanac/"${here === '/almanac/' ? ' aria-current="page"' : ''}>Contents</a></p>
<p class="side-head">How it works</p>
<ul>${this.docs.map((d) => item(`/almanac/${d.slug}/`, d.meta.title)).join('')}</ul>
<p class="side-head">Reference</p>
<ul>${REFERENCE.map((r) => item(r.path, r.title)).join('')}</ul>
</details>`
  }

  // ---------------------------------------------------------------- pieces

  icon(g: Good, size = 16) {
    return this.icons.has(g) ? `<img class="ico" src="/icons/${g}.png" width="${size}" height="${size}" alt="" />` : ''
  }
  good(g: Good) { return `<a href="${goodPath(g)}">${this.icon(g)}${esc(GOOD_LABEL[g].toLowerCase())}</a>` }
  building(id: BuildingId) { return `<a href="${buildingPath(id)}">${esc(BUILDINGS[id].name)}</a>` }

  /** "4 loads of timber, 2 copper", as the game counts them: food in rations, bulk goods in wagon loads, salt in pinches. */
  amounts(goods: Goods, cost = false): string {
    const parts = (Object.entries(goods) as [Good, number][]).filter(([, n]) => n).map(([g, n]) => {
      const f = FOOD[g]
      const x = n * (f ? f.value : 1)
      const a = cost ? shownCost(x) : shown(x, 0.01)
      const unit = f ? ` ration${a === 1 ? '' : 's'} of` : g === 'salt' ? ` pinch${a === 1 ? '' : 'es'} of` : isBulk(g) ? ` load${a === 1 ? '' : 's'} of` : ''
      return `${a.toLocaleString('en-US')}${unit} ${this.good(g)}`
    })
    return parts.length ? parts.join(', ') : 'nothing'
  }

  where(def: BuildingDef): string[] {
    const out: string[] = []
    if (def.upgrades) out.push(`Built over one of your finished ${this.building(def.upgrades)}s, which it replaces.`)
    if (def.terrain) out.push(`On ${list(def.terrain)}.`)
    if (def.resource) out.push(`On a hex with ${list(def.resource)} in the ground.`)
    if (def.nearTerrain) out.push(`Beside ${list(def.nearTerrain.map((t) => (t === 'shallow' ? 'shallow water' : t)))}${def.river ? ', or a river' : ''}.`)
    if (def.shallows) out.push('Out over the shallows, from your own shore.')
    if (def.riverWoods) out.push('It may stand among trees where a river runs through them.')
    if (def.mountain) out.push('It may be dug into a mountain.')
    if (def.needs) out.push(`The village needs a ${this.building(def.needs)} first.`)
    if (!out.length) out.push('Anywhere open in your land.')
    return out
  }

  /** The people a building needs, through the week. */
  crew(def: BuildingDef): string | null {
    if (def.id === 'pen') return 'A shepherd for every four sheep.'
    const all = needOf({ type: def.id })
    if (!all) return null
    if (!def.labor) return `${all} people.`
    const by = SEASONS.filter((s) => s !== 'winter').map((s) => `${s} ${needOf({ type: def.id }, s) || 'none'}`).join(', ')
    return `${by[0].toUpperCase()}${by.slice(1)}.`
  }

  // ---------------------------------------------------------------- pages

  pages(): Out[] {
    return [this.index(), ...this.written(), this.buildingsIndex(), ...Object.values(BUILDINGS).map((b) => this.buildingPage(b)),
      this.goodsIndex(), ...GOODS.map((g) => this.goodPage(g)), this.actionsPage(), this.toolsPage()]
  }

  index(): Out {
    const cards = this.docs.map((d) => `<li><a href="/almanac/${d.slug}/"><b>${esc(d.meta.title)}</b></a>${d.meta.summary ? `<br /><span class="muted">${esc(d.meta.summary)}</span>` : ''}</li>`).join('')
    return {
      path: '/almanac/', title: 'The Almanac',
      description: 'How Quex works: your day, food and winter, roads and caravans, and every building and good.',
      body: `<h1>The Almanac</h1>
<p class="lede">How Quex works, from your first day's tasks to steel cannon. The numbers on these pages come straight from the game's rules, so they're always the ones the game is using.</p>
<h2>How it works</h2>
<ul class="cards">${cards}</ul>
<h2>Reference</h2>
<ul class="cards">${REFERENCE.map((r) => `<li><a href="${r.path}"><b>${r.title}</b></a></li>`).join('')}</ul>`,
    }
  }

  written(): Out[] {
    return this.docs.map((d) => ({
      path: `/almanac/${d.slug}/`, title: d.meta.title, description: d.meta.summary,
      body: `<h1>${esc(d.meta.title)}</h1>\n${render(d.body, this, d.file)}`,
    }))
  }

  buildingsIndex(): Out {
    const roles = [...new Set(Object.values(BUILDINGS).map((b) => b.role))]
    const sections = roles.map((role) => {
      const rows = Object.values(BUILDINGS).filter((b) => b.role === role && !b.legacy).map((b) =>
        `<tr><td>${this.building(b.id)}</td><td>${SIZE_WORD[b.size]}</td><td>${this.amounts(b.cost, true)}</td></tr>`).join('')
      return `<h2>${ROLE_TITLE[role] ?? role}</h2>
<div class="table"><table><thead><tr><th>Building</th><th>Task</th><th>Costs</th></tr></thead><tbody>${rows}</tbody></table></div>`
    }).join('\n')
    const legacy = Object.values(BUILDINGS).filter((b) => b.legacy)
    return {
      path: '/almanac/buildings/', title: 'Buildings', description: 'Every building in Quex: what it costs, where it goes and what it makes.',
      body: `<h1>Buildings</h1>
<p class="lede">Any village can build anything, at the same price: these groups are just a way to find things. A building goes up with a task of the size shown, in your own land, and starts work the night it's finished.</p>
${sections}
${legacy.length ? `<h2>No longer built</h2><p>${legacy.map((b) => this.building(b.id)).join(', ')}: villages that have them keep them.</p>` : ''}`,
    }
  }

  buildingPage(def: BuildingDef): Out {
    const rows: [string, string][] = [
      ['Task', `${SIZE_WORD[def.size]}`],
      ['Costs', this.amounts(def.cost, true)],
      ['Where', this.where(def).join(' ')],
    ]
    const crew = this.crew(def)
    if (crew) rows.push(['Workers', crew])
    if (def.produces && Object.keys(def.produces).length && !def.recipes) rows.push(['A full night makes', this.amounts(def.produces)])
    if (def.seasonal) for (const s of SEASONS) if (def.seasonal[s]) rows.push([`In ${s}`, this.amounts(def.seasonal[s]!)])
    if (def.consumes && !def.recipes) rows.push(['From', this.amounts(def.consumes)])
    if (def.mine) rows.push(['Digs', `${MINE_RATE[def.id] ?? 0} loads a night at most, down to level ${MAX_DEPTH} (see <a href="/almanac/actions/">Sink the shaft</a>)`])
    if (def.smelts) {
      const ores = (Object.keys(ORES) as Good[]).filter((g) => ORES[g]!.station === def.id)
      rows.push(['Works', `up to ${STATION_RATE} ore a night: ${ores.map((g) => `${this.good(g)} → ${ORES[g]!.yield} ${this.good(ORES[g]!.metal)} each, for ${ORES[g]!.fuel} ${this.good('charcoal')}${ORES[g]!.with ? ` (with a ${this.building(ORES[g]!.with!)})` : ''}`).join('; ')}`])
    }
    if (def.harvest) rows.push(['Harvest', 'Sown in spring, left in summer, reaped in autumn: all its food comes at the harvest.'])
    if (def.crop && !def.harvest) rows.push(['Season', `Grows at ${FACTS.CROP_SPRING} in spring, ${FACTS.CROP_SUMMER} in summer and ${FACTS.CROP_AUTUMN} in autumn.`])
    if (def.popCap) rows.push(['Homes for', `${def.popCap} people`])
    if (def.storage) rows.push(['Stores', `${def.storage * FOOD_SCALE} rations of food`])
    if (def.defence) rows.push(['Defence', `+${def.defence}`])
    if (def.morale) rows.push(['Morale', `+${def.morale}%`])
    const tools = Object.entries(TOOL_FAMILIES).filter(([, f]) => f.users.includes(def.id)).flatMap(([fam]) => TOOLS.filter((t) => t.family === fam))
    if (tools.length) rows.push(['Tools that help', tools.map((t) => this.good(t.id)).join(', ')])
    const recipes = def.recipes ? `<h2>What it makes</h2>
<p>It makes one thing at a time: tap it in the game to choose.</p>
<div class="table"><table><thead><tr><th>Order</th><th>A full night makes</th><th>From</th></tr></thead><tbody>
${def.recipes.map((r) => `<tr><td>${esc(r.name)}${r.level ? ` (level ${r.level})` : ''}</td><td>${this.amounts(r.produces)}</td><td>${this.amounts(r.consumes)}</td></tr>`).join('')}
</tbody></table></div>` : ''
    const usedBy = Object.values(BUILDINGS).filter((b) => b.needs === def.id || b.upgrades === def.id)
    return {
      path: buildingPath(def.id), title: def.name, description: def.blurb,
      body: `<p class="crumbs"><a href="/almanac/">Almanac</a> › <a href="/almanac/buildings/">Buildings</a></p>
<h1>${esc(def.name)}</h1>
${def.legacy ? '<p class="note">No longer built: villages that have one keep it.</p>' : ''}
<p class="lede">${inline(esc(def.blurb))}</p>
<dl class="facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
${recipes}
${this.levels(def)}
${usedBy.length ? `<p>Leads to: ${usedBy.map((b) => this.building(b.id)).join(', ')}.</p>` : ''}
<p class="muted">A full night is a perfect day's work with a full crew; your score, morale, tools and the weather scale it. The game's morning report shows each step.</p>`,
    }
  }

  goodsIndex(): Out {
    const groups: [string, Good[]][] = [
      ['Food', GOODS.filter((g) => FOOD[g])],
      ['Ores', GOODS.filter((g) => ORES[g])],
      ['Tools', TOOLS.map((t) => t.id)],
      ["Soldiers' kit", KIT],
    ]
    const placed = new Set(groups.flatMap(([, gs]) => gs))
    groups.push(['Everything else', GOODS.filter((g) => !placed.has(g))])
    return {
      path: '/almanac/goods/', title: 'Goods', description: 'Every good in Quex: where it comes from and what uses it.',
      body: `<h1>Goods</h1>
<p class="lede">Food is counted in rations, one person's food for a day. Timber, stone, ore and other bulk goods are counted in wagon loads of ${FACTS.WAGON_LB} lb. Metals, cloth, tools and kit are counted by the piece.</p>
${groups.map(([t, gs]) => `<h2>${t}</h2><ul class="goods">${gs.map((g) => `<li>${this.good(g)}</li>`).join('')}</ul>`).join('\n')}
<h2 id="prices">Prices</h2>
<p>What each good is worth, in copper (ten copper make a silver). Merchants pay less than this and ask more: how much less and more depends on how well connected the village is.</p>
<div class="table"><table><thead><tr><th>Good</th><th>Counted in</th><th>Weighs</th><th>Worth</th><th>Merchants pay</th><th>Merchants ask</th></tr></thead><tbody>
${[...GOODS].sort((a, b) => GOOD_LABEL[a].localeCompare(GOOD_LABEL[b])).map((g) => { const pr = priceOf(g); return `<tr><td>${this.good(g)}</td><td>${FOOD[g] ? 'rations' : g === 'salt' ? 'pinches' : isBulk(g) ? 'wagon loads' : 'pieces'}</td><td>${lbOf(g)}</td><td>${pr.worth}</td><td>${pr.buy}</td><td>${pr.sell}</td></tr>` }).join('')}
</tbody></table></div>`,
    }
  }

  goodPage(g: Good): Out {
    const made: string[] = []
    const used: string[] = []
    for (const b of Object.values(BUILDINGS)) {
      if (b.produces?.[g] || SEASONS.some((s) => b.seasonal?.[s]?.[g])) made.push(this.building(b.id))
      for (const r of b.recipes ?? []) {
        if (r.produces[g]) made.push(`${this.building(b.id)} (${esc(r.name.toLowerCase())})`)
        if (r.consumes[g]) used.push(`${this.building(b.id)} (${esc(r.name.toLowerCase())})`)
      }
      if (b.consumes?.[g] && !b.recipes) used.push(this.building(b.id))
      if (b.cost[g]) used.push(`building a ${this.building(b.id)}`)
    }
    for (const [ore, o] of Object.entries(ORES) as [Good, NonNullable<(typeof ORES)[Good]>][]) {
      if (o.metal === g || o.byproduct?.[g]) made.push(`${this.building(o.station)} (from ${this.good(ore)})`)
      if (ore === g) used.push(`${this.building(o.station)}, which works it into ${this.good(o.metal)}`)
    }
    if (ORES[g] || g === 'coal') made.push(`a ${this.building('mine')}`)
    if (g === 'stone') made.push(`a ${this.building('quarry')}`)
    // fields: the crops that give it, the crop it sows, and the other goods of the same harvest
    const grownBy = this.cropList().filter(({ crop }) => crop.produces[g]).map(({ crop }) => crop)
    const sows = this.cropList().filter(({ crop }) => seedOf(crop.id) === g).map(({ crop }) => crop)
    if (grownBy.length && !made.length) made.push(...grownBy.map((c) => `a ${this.building('field')} sown with ${esc(c.name.toLowerCase())}`))
    const gathered = Object.entries(GATHER).filter(([, x]) => x === g).map(([r]) => r)
    const tool = TOOLS.find((t) => t.id === g)
    const f = FOOD[g]
    const rows: [string, string][] = []
    rows.push(['Counted in', f ? `rations (${f.value === 1 ? 'one ration a piece' : `${f.value} to a wagon load`})` : g === 'salt' ? 'pinches, one to a ration of cheese or cured meat' : isBulk(g) ? `wagon loads (${FACTS.WAGON_LB} lb)` : 'pieces'])
    if (f) rows.push(['Keeps', f.keeps ? 'Yes: it lasts through winter.' : 'No: fresh food partly spoils each night.'])
    const price = priceOf(g)
    rows.push(['Weighs', lbOf(g)])
    rows.push(['Worth', `${price.worth} a ${f ? 'ration' : g === 'salt' ? 'pinch' : isBulk(g) ? 'wagon load' : g === 'ox' || g === 'sheep' ? 'head' : 'piece'}. Merchants pay ${price.buy} for it, and ask ${price.sell}: the better your village's trade routes, the better the deal (and a merchant pays a fifth more for what it wants).`])
    if (gathered.length) rows.push(['Gathered', `by hand from hexes with ${list(gathered)} (a small task)`])
    if (grownBy.length) {
      const together = [...new Set(grownBy.flatMap((c) => Object.keys(c.produces) as Good[]))].filter((x) => x !== g)
      const seeds = [...new Set(grownBy.map((c) => seedOf(c.id)))].filter((x) => x !== g)
      if (seeds.length) rows.push(['Grows from', `${seeds.map((x) => this.good(x)).join(', ')}, sown in spring and reaped in autumn`])
      if (grownBy.some((c) => seedOf(c.id) === g)) rows.push(['Seed', `Part of the harvest is held back to sow next spring: ${seedPerField(grownBy.find((c) => seedOf(c.id) === g)!.id)} a field. With none left the field isn't sown.`])
      if (together.length) rows.push(['Same harvest', `Reaping it also gives ${together.map((x) => this.good(x)).join(', ')}.`])
    }
    if (sows.some((c) => (Object.keys(c.produces) as Good[]).some((x) => x !== g))) rows.push(['Grows into', `${sows.map((c) => `${esc(c.name.toLowerCase())} (${(Object.keys(c.produces) as Good[]).map((x) => this.good(x)).join(', ')})`).join('; ')}: sown in a ${this.building('field')} in spring, ${seedPerField(sows[0].id)} a field. Each harvest gives more seed than it takes.`])
    if (grownBy.some((c) => seedOf(c.id) === g) && isGrain(g)) rows.push(['Milled into', `${this.good(MILLED[g].flour)}, then ${this.good(MILLED[g].bread)}`])
    // what it's made from and what it goes into, with links
    const from = [...new Set(this.makers(g).flatMap((m) => Object.keys(m.takes) as Good[]))].filter((x) => x !== g)
    const into = [...new Set(Object.values(BUILDINGS).filter((b) => !b.legacy).flatMap((b) => (b.recipes ?? []).filter((r) => r.consumes[g]).flatMap((r) => Object.keys(r.produces) as Good[])))].filter((x) => x !== g)
    if (from.length) rows.push(['Made from', from.map((x) => this.good(x)).join(', ')])
    if (into.length) rows.push(['Goes into', into.map((x) => this.good(x)).join(', ')])
    if (made.length) rows.push(['Made by', [...new Set(made)].join(', ')])
    if (used.length) rows.push(['Used for', [...new Set(used)].join(', ')])
    if (tool) {
      rows.push(['As a tool', `${esc(tool.blurb)} ${tool.per && tool.per > 1 ? `One serves ${tool.per} workers.` : 'One a worker.'} About ${(tool.wear * 100).toFixed(1).replace(/\.0$/, '')}% of those in use wear out each night.`])
      const fam = TOOL_FAMILIES[tool.family]
      if (fam.users.length) rows.push(['Used at', fam.users.map((u) => this.building(u)).join(', ')])
    }
    return {
      path: goodPath(g), title: GOOD_LABEL[g],
      body: `<p class="crumbs"><a href="/almanac/">Almanac</a> › <a href="/almanac/goods/">Goods</a></p>
<h1>${this.icon(g, 32)} ${esc(GOOD_LABEL[g])}</h1>
<dl class="facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
${this.hasTree(g) ? `<h2>How it's made</h2>\n${this.tree(g)}` : ''}
${!made.length && !gathered.length ? '<p class="muted">Not made in any village: it comes from trade, loot or newcomers\' packs.</p>' : ''}`,
    }
  }

  actionsPage(): Out {
    // caravans take no action (reducer.ts); some actions are only for a nomad world's wagon trains
    const FREE_ACTIONS = ['caravan']
    const NOMAD_ACTIONS = ['move', 'teardown', 'refit', 'hay']
    const sizes: TaskSize[] = ['small', 'medium', 'big']
    return {
      path: '/almanac/actions/', title: 'Actions', description: 'Everything you can spend a finished task on.',
      body: `<h1>Actions</h1>
<p class="lede">Every task you finish earns an action of the same size: a big task (${FACTS.BIG_POINTS} points) a big action, a medium (${FACTS.MEDIUM_POINTS}) a medium, a small (${FACTS.SMALL_POINTS}) a small. Each action takes one of its own size. Tap an action in the tray to split it: a big into a medium and a small, a medium into two small. Pieces never join back up.</p>
${sizes.map((s) => `<h2>${SIZE_WORD[s]}</h2>
<div class="table"><table><tbody>${(Object.entries(ACTIONS) as [string, (typeof ACTIONS)[keyof typeof ACTIONS]][]).filter(([k, a]) => a.size === s && !FREE_ACTIONS.includes(k)).map(([k, a]) => `<tr><td><b>${esc(a.name)}</b>${NOMAD_ACTIONS.includes(k) ? '<br><small class="muted">nomad world</small>' : ''}</td><td>${esc(a.blurb)}</td></tr>`).join('')}</tbody></table></div>`).join('\n')}
<h2>Free</h2>
<div class="table"><table><tbody>${FREE_ACTIONS.map((k) => ACTIONS[k as keyof typeof ACTIONS]).map((a) => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.blurb)} It takes no action: the people and animals that go are the cost, away until they're home.</td></tr>`).join('')}</tbody></table></div>
<h2>Habits</h2>
<p>Habits are small daily things that also help the village. You start with one slot; do all your habits for ${PERFECT_DAYS_PER_SLOT} days to unlock another, up to ${MAX_HABIT_SLOTS}.</p>
<ul>${HABIT_PRESETS.map((h) => `<li><b>${esc(h.name)}:</b> ${esc(h.blurb)}.</li>`).join('')}</ul>`,
    }
  }

  toolsPage(): Out {
    const rows = TOOLS.map((t) => {
      const fam = TOOL_FAMILIES[t.family]
      return `<tr><td>${this.good(t.id)}</td><td>+${Math.round((t.boost - 1) * 100)}%</td><td>${t.per ?? 1}</td><td>${fam.users.length ? fam.users.map((u) => this.building(u)).join(', ') : 'Homes'}</td><td>${esc(fam.makers)}</td></tr>`
    }).join('')
    return {
      path: '/almanac/tools/', title: 'Tools', description: 'Tools: what each one adds, who uses it and who makes it.',
      body: `<h1>Tools</h1>
<p class="lede">Tools are goods: they sit in the stores, trade like anything else, and wear out with use. The village hands its best tools to the people doing the work. A worker with none works at the plain rate.</p>
<div class="table"><table><thead><tr><th>Tool</th><th>Adds</th><th>Workers each</th><th>Used at</th><th>Made at</th></tr></thead><tbody>${rows}</tbody></table></div>`,
    }
  }
}
