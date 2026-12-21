#!/bin/bash
# On a fresh Ubuntu runner (apps.yml), as the desktop user. Local installation skips the
# Store signature only. Leave AppArmor, snapd, and the kernel namespace policy in force.
set -euo pipefail
name=billionaire-kart
[[ $# == 1 && -f $1 ]] || { echo 'Expected one .snap file' >&2; exit 1; }
[[ $(snap debug confinement) == strict ]]
if snap list "$name" >/dev/null 2>&1; then echo 'Use a fresh VM with no installed game.' >&2; exit 1; fi
# review-tools itself is confined. It can only read user-owned files via its home plug.
review=$(mktemp -d "$HOME/bk-review.XXXXXX")
trap 'rm -rf "$review"' EXIT
cp "$1" "$review/game.snap"
/snap/bin/review-tools.snap-review "$review/game.snap"
sudo snap install --dangerous "$1"
snap connections "$name"
root=/snap/$name/current
desktop=/var/lib/snapd/desktop/applications/${name}_${name}.desktop
desktop-file-validate "$desktop"
grep -qx 'confinement: strict' "$root/meta/snap.yaml"
if grep -q 'allow-sandbox: true' "$root/meta/snap.yaml"; then exit 1; fi
[[ ! -e "$root/app/chrome-sandbox" ]]
# The mounted graphics provider is visible only in the Snap's mount namespace.
# shellcheck disable=SC2016
snap run --shell "$name" -c 'snapctl is-connected browser-support && snapctl is-connected opengl && test -r "$SNAP/app/libvulkan.so.1"'

# The application's own smoke profile is temporary. Give its report an absolute path that
# is writable even with no home plug. A successful run must draw both scenes offline.
mkdir -p out
temp=$(mktemp -d "$HOME/snap/$name/common/test.XXXXXX")
sudo snap disconnect "$name:network"
trap 'sudo snap connect "$name:network"; rm -rf "$review" "$temp"' EXIT
export BK_SOFTWARE_GL=1
timeout 430 xvfb-run -a -s '-screen 0 1280x800x24' snap run "$name" \
  --smoke="$temp/smoke-snap.json" --smoke-race --smoke-timeout=400
cp "$temp"/smoke-snap.* out/
python3 - "$root" <<'PY'
import json, pathlib, sys
r = json.loads(pathlib.Path('out/smoke-snap.json').read_text())
assert r['ok'] and r['mode'] == 'bundled' and r['webgl2'] and r['race']['seconds'] >= 5, r
assert r['build'] == (pathlib.Path(sys.argv[1]) / 'app/resources/game/version.txt').read_text().strip()
for ext in ['png', 'race.png']:
    assert pathlib.Path('out/smoke-snap.' + ext).stat().st_size > 0
PY
