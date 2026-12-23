#!/bin/bash
# Assemble the game copy the app ships (apps/apple/build/Game), run by Xcode before every build of the app.
# `tools/build-site.mjs --stamp --app` builds from the committed tree (git archive HEAD), so uncommitted edits never ship,
# and writes version.txt and bundle.json. BK_EDITION (project.yml) builds an edition of the game instead.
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
# The check imports the game's tracks, which import three from the root packages: a fresh clone needs `npm ci` at the
# repository root before its first iOS build.
if [ ! -d "$REPO/node_modules/three" ]; then
  echo "error: run npm ci in $REPO first (the Game Center check reads the game's tracks, which need the three package)"
  exit 1
fi
node "$APPLE/scripts/gamekit.mjs" --check
node "$APPLE/scripts/tracks.mjs" --check   # and the names that Siri and Spotlight know

if [ -n "${BK_EDITION:-}" ]; then
  # what the app may take from a signed list, for whoever makes the list; an update from the site would bring the website's copy
  case "${BK_GAME_UPDATES:-}" in
    NO) UPDATES="" ;;
    CONTENT) UPDATES=content ;;
    FIXES) UPDATES=fixes ;;
    *) echo "error: the $BK_EDITION edition needs BK_GAME_UPDATES=NO, CONTENT, or FIXES"; exit 1 ;;
  esac
  node "$BUILD_SITE" "$OUT" --stamp --edition "$BK_EDITION" ${UPDATES:+--updates "$UPDATES"}
  # An archive is what gets uploaded: never one with a word or a picture the edition must not carry. CI runs the whole check.
  if [ "${ACTION:-}" = install ]; then node "$REPO/tools/edition-check.mjs" "$BK_EDITION" --quick --built "$OUT" 2>&1; fi
else
  node "$BUILD_SITE" "$OUT" --stamp --app
fi

# The owner's private reference photo must never ship, whatever build-site does.
rm -f "$OUT/assets/bliss.jpg"

if [[ "${CONFIGURATION:-Debug}" = *Debug ]]; then
  mkdir -p "$OUT/__debug"
  cp "$APPLE/iOS/DebugPages/"*.html "$OUT/__debug/"
  # the shared bridge probe page, at the same path as on the local server, so it also runs on the bundled origin
  mkdir -p "$OUT/apps/shared"
  git -C "$REPO" show HEAD:apps/shared/probe.html > "$OUT/apps/shared/probe.html"
fi
echo "build-game: $(cat "$OUT/version.txt") into $OUT (${CONFIGURATION:-Debug})"
