# Quex — notes for Claude

## Getting changes live (important)
The live site is **playquex.com** (domain and DNS on Cloudflare), served by the **Worker `quex`**: static files from
`dist`, no script (`wrangler.jsonc`; unknown paths get `404.html`; `_redirects` works). `www.playquex.com` is sent
to playquex.com by a Redirect Rule in the zone. The old address **quex.jamwheeler.com** (DNS on AWS Route 53, so it
can't be a Worker domain) is the **Pages project `quex`**, which now only holds `moved/`: a 302 (301 once settled) from every path to
the same path on playquex.com. Players moving over just sign in again; their villages are on the server.

**Pushing to `main` deploys.** GitHub Actions CI (`.github/workflows/ci.yml`) runs `test`, then `migrate` (applies
new `supabase/migrations/*.sql` and deploys the Edge Functions), then `deploy` (`npm run build`, `wrangler deploy`
for the Worker and `wrangler pages deploy moved` for the old address, using the `CLOUDFLARE_API_TOKEN` (Workers
Scripts: Edit, Pages: Edit) and `CLOUDFLARE_ACCOUNT_ID` repo secrets). The order means the new client never goes
live before its server. The Worker's own Git build (Workers Builds) is off for the same reason; don't turn it on.
1. Commit and `git push origin main`.
2. `gh run watch` until all three jobs pass.
3. Check: `curl -s https://playquex.com/ | grep -o '<title>[^<]*'`, or `npx wrangler deployments list`.

`npm run deploy` (`scripts/deploy.sh`) is the manual fallback: it builds and deploys both from your machine, and
refuses to run with uncommitted changes or if HEAD isn't `origin/main`.

Build settings for production are in `.env.production`: the site URL, the Supabase URL and
the publishable key. They're public by design. `.env.local` (gitignored) holds the same
Supabase values for `npm run dev`. To develop or run e2e tests **offline**, without writing
to the live database, start Vite with `VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npx vite`.

## The site
`/` is the landing page (`index.html`, `src/landing/`); the game is at **`/game/`** (`game/index.html`). `/news/`
and `/almanac/` are static pages made by `site/build.ts` from `site/news/*.md`, `site/almanac/*.md` and the game's
own rule data (`src/game/`), so the Almanac's reference pages follow rule changes by themselves. In Markdown,
`[[Wheat field]]` links to an Almanac page and `{{VILLAGE_RADIUS}}` puts in a rule's value (see `FACTS` in
`site/almanac.ts`); an unknown one fails the build.

**When a change is one players will notice, add a line to `src/app/news.ts`** in the same commit (newest entry
first, one line per change, saying what it means for the player). The game shows new entries once as "What's new",
and `/news/changelog/` and the RSS feed list them all. A longer story goes in `site/news/<slug>.md`, linked from
the entry's `post`.

## The iOS and Android apps
Capacitor (`capacitor.config.ts`, app id `com.playquex.app`, projects in `ios/` and `android/`). The apps **ship their
own copy of the game**: `npm run build:app` builds only `/game/` into `dist-app/` (`QUEX_APP=1`, see `vite.config.ts`
and `scripts/app-index.mjs`), and `npm run ios` / `npm run android` build, sync and open Xcode / Android Studio.
- In the app, links to the site and links meant for others (invites, parent links, sign-in emails) go to
  playquex.com: use `siteLink` / `shareBase` / `isNativeApp` from `src/app/site.ts`, never `location.origin`.
- **An app can be a release behind the server.** The server stamps its rules fingerprint (`scripts/rules.mjs`, a
  hash of `src/game`, `src/world`, `src/server/act.ts`) on every state and event; a client with other rules
  (`Game.stale`) reloads the server's state instead of applying events itself, and shows an "Update" chip. If a
  change would break older apps outright (new building, good or action kinds they can't draw), release the apps
  first, then raise `minBuild` in `public/app.json`: older builds then show "Time to update" (`src/ui/Update.tsx`).
- Every store release: bump `APP_BUILD` (and `APP_VERSION`) in `src/app/version.ts`; `build:app` copies them into
  Xcode and Gradle (`scripts/app-version.mjs`). The App Store id (6844535753) is in `STORE_URL`.
- Xcode Cloud builds from a fresh clone: `ios/App/ci_scripts/ci_post_clone.sh` installs Node, runs `npm run build:app` and
  `npx cap sync ios`, since the web bundle, `capacitor.config.json` and `config.xml` are generated and gitignored.
- Icons and splash: `npm run app:assets` (from `tools/make_icons.py` → `assets/`).
- Android needs `JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home` and
  `ANDROID_HOME=/opt/homebrew/share/android-commandlinetools` for `./gradlew`; Play signing reads
  `android/keystore.properties` (gitignored, see `android/app/build.gradle`).
- App Store rules the game now meets, keep them working: account deletion in the app (Account → Delete my account,
  `quex-act` op `deleteAccount`), reporting players (`player_reports`, `src/ui/Report.tsx`), `/privacy/` and
  `/support/` (`site/pages/*.md`). Turning Google sign-in on in the app would also need Sign in with Apple.

## Database
Supabase project `snzgotquolwdbdnmbdov`. Schema changes go in a new file under
`supabase/migrations/` and are applied on push to main, both by CI (`supabase db push --yes`)
and by the Supabase GitHub integration (the "Supabase Preview" check). Whichever runs first
applies them and the other finds nothing to do. Don't hand-edit the live schema. Check with
the Supabase MCP `list_migrations`.

The `migrate` CI job also deploys the Edge Functions:
- `quex-act`, **the game server**. It holds each world's state in `world_state` and is the
  only writer of `events`: clients send actions to it, and it stamps the time, checks them with
  the same reducer (`src/server/act.ts`, bundled to `supabase/functions/quex-act/game.js` by
  `npm run build:functions`, which CI runs first), and saves the event and the new state in one
  transaction (`commit_event`). pg_cron calls it hourly (`op: 'tick'`) for the nightly work.
  Clients load the state, apply realtime events on top (`events.n` counts them per world) and
  reload it if one is missed. Rule changes therefore take effect from deploy: no more
  `…_FROM` cutoffs are needed for online worlds. The offline build (LocalStore) still
  replays a local log.
  **One habit and task tracker per person, everywhere; the worlds are a layer on top** (`src/server/ledger.ts`): a
  person's tasks, habits, freezes and unspent actions are one list (table `task_ledgers`, kept for people with
  villages in several worlds) that the server sets on each of their villages (`ledger` events) whenever it changes,
  so an action spent anywhere is gone everywhere; each world still works out its own nights. Joining a new world
  needs every whole action spent (half-done ones are given up). Task names are per person too (table `task_names`;
  `task_labels` keeps parents' names for children's tasks). Its `mine` op feeds the 🌍 world switcher.
- Recurring tasks and the to-do list (`src/app/repeats.ts`, `src/app/todos.ts`) are private like task names: kept in
  `task_repeats` (one row per person) and on the device, never in game state; they only fill in slot names. The weekly
  goal (`src/game/goals.ts`) is a game rule and a village's own (`Player.goal`, not in the ledger): habits help in every
  world, a goal in one.
- `quex-mcp`, the MCP endpoint for AI assistants (`verify_jwt = false`; it authenticates with
  its own link tokens through the `mcp_*` SQL functions).

Worlds: `quex-season-1` is the friends-and-family playtest (public to view, `closed` to new
players); `quex-sandbox` is open to anyone and is the default for people without a village in
the family world. See `src/app/worlds.ts`.
`quex-nomad-1` is a **nomad world** (`src/world/modes.ts`; any seed starting `nomad-` is one too, for trying it
offline): wagon trains crossing a 384x160 strip west to east (`src/game/nomad.ts`, `graze.ts`, `src/world/nomad.ts`,
`e2e/nomad.mjs`). All its rules hang off `world.nomad` / `village.nomad`, so other worlds are untouched. New hex
building sprites can be added to the house sheet without repacking it: render them with `ONLY=k_a,k_b` and run
`PYTHONPATH=tools python3 tools/add_houses.py <render dir>`.

## Checks before committing
`npx tsc --noEmit -p tsconfig.app.json`, `npx vitest run`, `npx oxlint src`, `npm run build`.
Browser flows: `e2e/*.mjs` (Playwright; pass `APP_URL` and, if needed, `CHROME_PATH`). The game is at `/game/`;
`e2e/site.mjs` checks the landing page, `/news/` and `/almanac/` (run it against a production build, e.g.
`npx wrangler pages dev dist`, to test search and the redirects too).

## Backward compatibility (keep BACKCOMPAT.md up to date)
Old worlds, offline event logs and saved state must keep working through the playtest, so the code carries
shims: `…_FROM` rule cutoffs, one-time conversions in `apply()`, fallbacks for fields older saves lack, kept ids,
and display-time rewrites of old log text. **Every time you add one, add a line to `BACKCOMPAT.md`.**
At the end of a playtest season, once its worlds are retired or reset, use that file as the checklist for a
codebase cleanup: delete each shim and keep only the current rule.
