#!/bin/bash
# Copy reviewed, committed tools and the inputs read by the desktop resource
# compiler. The game itself comes from the deployed commit in the bare repo.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=${1:?Pass the Mac publisher tools directory}
mkdir -p "$root"
git archive --format=tar HEAD -- \
  package.json package-lock.json 'ops/mac/*.mjs' \
  tools/{slot,with-slot,build-site,home-downloads,gen-audio}.mjs \
  tools/i18n/{packs,voices,native,native-installer}.mjs \
  src/core/{version,race-files,util}.js src/content/{tracks,audio-manifest}.js \
  src/audio/announcer.js src/track/track.js src/i18n/index.js \
  styles/{site,main}.css 'assets/fonts/*.woff2' \
  ':(glob)apps/desktop/*.js' ':(glob)apps/desktop/*.json' \
  apps/desktop/{build-game.mjs,entitlements.mac.plist,scripts,icons} \
  i18n/locales apps/desktop/steam/rich-presence.vdf docs/native/steam.md \
  apps/desktop/linux/{install.sh,launch.sh,snapcraft.yaml} \
  'apps/apple/*.swift' apps/apple/{iOS/Info.plist,iOS/Settings.bundle/Root.plist,TV/Sources/GameController.m} \
  apps/apple/{AppStore/listing.md,scripts/testflight.mjs,iOS/BillionaireKart.gamekit/gameCenterResources.json} \
  editions/store/gameCenterResources.json apps/android/app/src/main/res/values/strings.xml \
  | tar -xf - -C "$root"
