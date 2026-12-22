#!/bin/bash
# Install a private, pinned copy of the Mac signing tools. No signing keys or credentials leave Keychain.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="/opt/homebrew/opt/node@22/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
base="$HOME/Library/Application Support/Billionaire Kart Mac Publisher"
root="$base/tools"
umask 077
mkdir -p "$root"/{apps/desktop,src/core,ops/mac,tools,styles,assets/fonts} "$base/builds"
if ! test -d "$base/history.git"; then
  git clone --bare --local --no-tags . "$base/history.git"
  git --git-dir="$base/history.git" remote set-url origin https://github.com/OkGoDoIt/Billionaire-Kart.git
fi
ops/mac/copy-tools.sh "$root"
(cd "$root" && npm ci --ignore-scripts --no-audit --no-fund)
(cd "$root/apps/desktop" && npm ci --ignore-scripts --no-audit --no-fund)
# Refuse an incomplete signing snapshot while the publisher is stopped.
(cd "$root" && node --input-type=module -e '
  import "./tools/i18n/packs.mjs";
  import { readCatalogs } from "./tools/i18n/native.mjs";
  import { languages } from "./src/i18n/index.js";
  if (Object.keys(readCatalogs()).length !== Object.keys(languages).length - 1) throw Error("Incomplete desktop translations");
')
python3 -m venv "$base/python"
"$base/python/bin/pip" install --disable-pip-version-check dmgbuild==1.6.7
PLAYWRIGHT_SKIP_BROWSER_GC=1 "$root/node_modules/.bin/playwright" install chromium --only-shell
