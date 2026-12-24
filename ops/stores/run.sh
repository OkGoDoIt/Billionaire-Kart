#!/bin/bash
# One wake of the store job. launchd runs a copy of this file (enable.sh), and everything else comes from the commit that the
# site serves: a deploy brings the job its next version too. Only commits on main are ever run with the owner's access.
#   run.sh [--look | --first]
set -euo pipefail
# shellcheck source=ops/mac/node.sh
. "$(dirname "$0")/node.sh"
export PATH="${node_bin:?}:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin" GIT_TERMINAL_PROMPT=0 PLAYWRIGHT_SKIP_BROWSER_GC=1
cd "$(dirname "$0")/clone"
if pgrep -qf 'node .*stores/tick\.mjs'; then echo "Another wake is still at work. Nothing was done."; exit 0; fi
live=$(curl -fsS --max-time 20 -H 'Cache-Control: no-cache' https://billionaire-kart.okgodoit.com/version.txt)
if [[ ! $live =~ ^[0-9a-f]{40}$ ]]; then echo "The site does not say which commit it serves." >&2; exit 1; fi
git fetch -q --no-tags origin main
git merge-base --is-ancestor "$live" origin/main
git checkout -q --detach --force "$live"
if ! cmp -s package-lock.json node_modules/.installed; then
  npm ci --ignore-scripts --silent --no-audit --no-fund
  node node_modules/esbuild/install.js
  node_modules/.bin/playwright install chromium
  cp package-lock.json node_modules/.installed
fi
exec node ops/stores/tick.mjs "$@"
