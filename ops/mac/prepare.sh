#!/bin/bash
# Install a private, pinned copy of the Mac signing tools. No signing keys or credentials leave Keychain.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="/opt/homebrew/opt/node@22/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
base="$HOME/Library/Application Support/Billionaire Kart Mac Publisher"
root="$base/tools"
umask 077
mkdir -p "$root"/{apps/desktop,src/core,ops/mac,download/mac,tools,styles,assets/fonts} "$base/builds"
if ! test -d "$base/history.git"; then
  git clone --bare --local --no-tags . "$base/history.git"
  git --git-dir="$base/history.git" remote set-url origin https://github.com/OkGoDoIt/Billionaire-Kart.git
fi
cp ops/mac/*.mjs "$root/ops/mac/"
cp download/mac/* "$root/download/mac/"
cp tools/{slot,with-slot,build-site,home-downloads}.mjs "$root/tools/"
cp src/core/{version,race-files}.js "$root/src/core/"
cp styles/{site,main}.css "$root/styles/"
cp assets/fonts/*.woff2 "$root/assets/fonts/"
cp package*.json "$root/"
cp apps/desktop/{*.js,*.json,build-game.mjs,entitlements.mac.plist} "$root/apps/desktop/"
rsync -a apps/desktop/{scripts,icons} "$root/apps/desktop/"
(cd "$root" && npm ci --ignore-scripts --no-audit --no-fund)
(cd "$root/apps/desktop" && npm ci --ignore-scripts --no-audit --no-fund)
python3 -m venv "$base/python"
"$base/python/bin/pip" install --disable-pip-version-check dmgbuild==1.6.7
PLAYWRIGHT_SKIP_BROWSER_GC=1 "$root/node_modules/.bin/playwright" install chromium --only-shell
