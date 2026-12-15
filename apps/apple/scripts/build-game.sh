#!/bin/bash
# Assemble the game copy the app ships (apps/apple/build/Game), run by Xcode before every build of the app.
# `tools/build-site.mjs --stamp` builds from the committed tree (git archive HEAD), so uncommitted edits never ship,
# and writes version.txt and bundle.json.
# Debug builds also get the shell's own test pages under /__debug/ and the bridge probe page at
# /apps/shared/probe.html (never in Release).
set -euo pipefail
# Xcode's own PATH has no Homebrew node, so Homebrew comes last: a node already on PATH (setup-node in CI, a version
# manager on a Mac) is the one that runs, as in the Android build.
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"

APPLE="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$APPLE/../.." && pwd)"
OUT="$APPLE/build/Game"
BUILD_SITE="$REPO/tools/build-site.mjs"

# The Game Center configuration must match the game's achievements and tracks, or Game Center never hears of a new one.
node "$APPLE/scripts/gamekit.mjs" --check

node "$BUILD_SITE" "$OUT" --stamp

# The owner's private reference photo must never ship, whatever build-site does.
rm -f "$OUT/assets/bliss.jpg"

if [ "${CONFIGURATION:-Debug}" = "Debug" ]; then
  mkdir -p "$OUT/__debug"
  cp "$APPLE/iOS/DebugPages/"*.html "$OUT/__debug/"
  # the shared bridge probe page, at the same path as on the local server, so it also runs on the bundled origin
  mkdir -p "$OUT/apps/shared"
  git -C "$REPO" show HEAD:apps/shared/probe.html > "$OUT/apps/shared/probe.html"
fi
echo "build-game: $(cat "$OUT/version.txt") into $OUT (${CONFIGURATION:-Debug})"
