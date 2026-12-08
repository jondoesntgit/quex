#!/usr/bin/env bash
# Build and publish the live site (the Worker "quex" -> playquex.com) and the old address's forwarding
# (the Pages project "quex" -> quex.jamwheeler.com). CI does this on every push to main
# (.github/workflows/ci.yml, job "deploy"); this is the manual fallback.
# Deploys only committed, pushed code so the site always matches a commit on main.
set -euo pipefail
cd "$(dirname "$0")/.."
if ! git diff --quiet HEAD || [ -n "$(git ls-files --others --exclude-standard)" ]; then
  echo "Uncommitted changes: commit (and push) before deploying." >&2; exit 1
fi
git fetch -q origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  echo "HEAD is not origin/main: push first (CI applies DB migrations on push)." >&2; exit 1
fi
npm run build
npx wrangler deploy --message "$(git rev-parse --short HEAD) $(git log -1 --format=%s)"
npx wrangler pages deploy moved --project-name quex --branch main \
  --commit-hash "$(git rev-parse --short HEAD)" --commit-message "$(git log -1 --format=%s)"
