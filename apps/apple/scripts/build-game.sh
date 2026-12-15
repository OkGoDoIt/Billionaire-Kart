#!/bin/bash
# Assemble the game copy the app ships (apps/apple/build/Game), run by Xcode before every build of the app.
# Uses `tools/build-site.mjs --stamp` (built from the committed tree, writes version.txt and bundle.json) when that
# option exists; until then a plain build-site copy plus a version.txt with the current commit.
# Debug builds also get the shell's own test pages under /__debug/ (never in Release).
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"   # Xcode's PATH has no Homebrew node

APPLE="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$APPLE/../.." && pwd)"
OUT="$APPLE/build/Game"
BUILD_SITE="$REPO/tools/build-site.mjs"

if grep -q -- '--stamp' "$BUILD_SITE"; then
  node "$BUILD_SITE" "$OUT" --stamp
else
  node "$BUILD_SITE" "$OUT"
  git -C "$REPO" rev-parse HEAD > "$OUT/version.txt"
fi

# The owner's private reference photo must never ship, whatever build-site does.
rm -f "$OUT/assets/bliss.jpg"

if [ "${CONFIGURATION:-Debug}" = "Debug" ]; then
  mkdir -p "$OUT/__debug"
  cp "$APPLE/iOS/DebugPages/"*.html "$OUT/__debug/"
fi
echo "build-game: $(cat "$OUT/version.txt") into $OUT (${CONFIGURATION:-Debug})"
