/** Markdown pages for the site: front matter, and two extras on top of Markdown.
 *  - `[[Wheat field]]` or `[[field|the fields]]` links to an Almanac page by its title or id.
 *  - `{{VILLAGE_RADIUS}}` puts in a number from the game's rules (see FACTS in almanac.ts).
 *  - `{{CROPS}}`, on a line of its own, tabulates what each crop is sown with, what it gives and what that becomes.
 *  - `{{TREE steel}}`, on a line of its own, draws how a good is made (or a building built), from the rules.
 *  An unknown link or number stops the build, so a renamed building or rule can't leave the pages wrong. */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { marked } from 'marked'

export interface Doc { slug: string; meta: Record<string, string>; body: string; file: string }

export const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Every .md file in a folder (files starting with _ are left out). */
export function readDocs(dir: string): Doc[] {
  return readdirSync(dir).filter((f) => f.endsWith('.md') && !f.startsWith('_')).sort().map((f) => {
    const file = join(dir, f)
    return { ...parse(readFileSync(file, 'utf8'), file), slug: f.replace(/\.md$/, ''), file }
  })
}

/** `---\nkey: value\n---\nbody` */
function parse(src: string, file: string): { meta: Record<string, string>; body: string } {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src)
  if (!m) throw new Error(`${file}: needs front matter (--- title: … ---)`)
  const meta: Record<string, string> = {}
  for (const line of m[1].split('\n')) {
    const kv = /^(\w+):\s*(.*)$/.exec(line.trim())
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, '')
  }
  return { meta, body: m[2] }
}

export interface Links {
  /** the page a [[name]] points at, if any */
  link(name: string): string | undefined
  /** a rule's value for {{NAME}}, if any */
  fact(name: string): string | undefined
  /** a tech tree's diagram for {{TREE name}}, as HTML, if there's one by that name */
  tree?(name: string): string | undefined
  /** the table of what grows into what for {{CROPS}} */
  crops?(): string
}

/** Markdown to HTML, with [[links]] and {{facts}} filled in. `where` names the file for error messages. */
export function render(md: string, ctx: Links, where: string): string {
  const filled = md
    .replace(/^\{\{\s*CROPS\s*\}\}$/gm, () => `\n${ctx.crops?.() ?? ''}\n`)
    .replace(/^\{\{\s*TREE\s+([a-z_]+)\s*\}\}$/gm, (_, name: string) => {
      const html = ctx.tree?.(name)
      if (html === undefined) throw new Error(`${where}: no tech tree called {{TREE ${name}}}`)
      return `\n${html}\n`
    })
    .replace(/\{\{\s*([A-Z0-9_]+)\s*\}\}/g, (_, name: string) => {
      const v = ctx.fact(name)
      if (v === undefined) throw new Error(`${where}: no rule called {{${name}}}`)
      return v
    })
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target: string, text?: string) => {
      const href = ctx.link(target.trim())
      if (!href) throw new Error(`${where}: [[${target}]] doesn't match any Almanac page`)
      return `[${(text ?? target).trim()}](${href})`
    })
  return marked.parse(filled, { async: false })
}

/** Markdown for one line (no surrounding <p>). */
export const inline = (md: string) => marked.parseInline(md, { async: false })
