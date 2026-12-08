import { execSync } from 'node:child_process'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { rulesHash } from './scripts/rules.mjs'

/** Link previews (iMessage, Discord, Slack, Facebook) want absolute URLs for
 *  og:image / og:url. Set VITE_SITE_URL (e.g. https://quex.example.workers.dev)
 *  as a build variable; without it the tags fall back to relative paths. */
function siteUrl(url: string): Plugin {
  const base = url.replace(/\/+$/, '')
  return { name: 'site-url', transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', base) }
}

/** The commit this build was made from (shown at the bottom of the Help page). */
function commit(): string {
  try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return 'dev' }
}

/** Development only: serve /news/ and /almanac/ (site/build.ts) fresh on every request, so an edited .md file shows
 *  on reload. In a build, site/build.ts writes them into dist/ after Vite (see npm run build). */
function sitePages(): Plugin {
  return {
    name: 'site-pages',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url ?? '').split(/[?#]/)[0]
        if (!/^\/(news|almanac|privacy|support)(\/|$)/.test(path)) return next()
        try {
          const { renderSite } = await server.ssrLoadModule('/site/build.ts')
          const pages: Map<string, string> = renderSite('')
          const key = path.endsWith('/') || path.endsWith('.xml') ? path : `${path}/`
          const body = pages.get(key)
          if (!body) return next()
          if (key !== path) { res.statusCode = 301; res.setHeader('Location', key); return res.end() }
          res.setHeader('Content-Type', key.endsWith('.xml') ? 'application/rss+xml; charset=utf-8' : 'text/html; charset=utf-8')
          res.end(body)
        } catch (e) {
          next(e)
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  // QUEX_APP=1 (npm run build:app): only the game, into dist-app/, for the iOS and Android apps (see capacitor.config.ts)
  const app = process.env.QUEX_APP === '1'
  return {
    plugins: [react(), siteUrl(env.VITE_SITE_URL ?? ''), sitePages()],
    // the landing page (/) and the game (/game/); site/build.ts adds /news/ and /almanac/ after
    build: {
      ...(app ? { outDir: 'dist-app' } : {}),
      rollupOptions: { input: app ? { game: 'game/index.html' } as Record<string, string> : { main: 'index.html', game: 'game/index.html' } },
    },
    define: {
      __BUILD_COMMIT__: JSON.stringify(commit()),
      __BUILD_TIME__: JSON.stringify(new Date().toISOString()),
      __RULES__: JSON.stringify(rulesHash()),
    },
  }
})
