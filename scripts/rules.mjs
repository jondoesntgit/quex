// The game rules' fingerprint: a hash of the code that turns actions into state (src/game, src/world and the
// server's src/server/act.ts, tests left out). The client and the game server are both built with it (__RULES__,
// see vite.config.ts and npm run build:functions), and the server stamps it on every state it saves, so an app
// running older rules than the server can tell (see Game.stale in src/app/store.ts).
//   node scripts/rules.mjs   prints it
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

function files(dir) {
  return readdirSync(dir).sort().flatMap((f) => {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) return files(p)
    return /\.ts$/.test(f) && !/\.test\.ts$/.test(f) ? [p] : []
  })
}

export function rulesHash() {
  const h = createHash('sha256')
  for (const p of [...files(join(root, 'src/game')), ...files(join(root, 'src/world')), join(root, 'src/server/act.ts')]) {
    h.update(p.slice(root.length)).update('\0').update(readFileSync(p)).update('\0')
  }
  return h.digest('hex').slice(0, 12)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(rulesHash())
