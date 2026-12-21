#!/usr/bin/env bash
# Run only on the target CPU, on a fresh, unprivileged Ubuntu runner.
set -euo pipefail
case "$DEB" in
  amd64) arch=x64 ;;
  arm64) arch=arm64 ;;
  *) exit 2 ;;
esac
test "$(dpkg --print-architecture)" = "$DEB"
test "$(git rev-parse HEAD)" = "$SOURCE_SHA"
test "$(git rev-parse --is-shallow-repository)" = false
python3 -B -m unittest discover -s ops/linux-apt -p 'test*.py'
npm ci --ignore-scripts
cd apps/desktop
npm ci
node build-game.mjs
npm test
test "$(cat game/version.txt)" = "$SOURCE_SHA"
# One production binary. Enrolled installations defer application upgrades to APT.
env -u BK_APP_FEED -u BK_EDITION -u BK_STORE BK_RELEASE=1 BK_GAME_UPDATES=1 \
    node scripts/package.mjs linux "$arch" --skip-game
node scripts/deb.mjs "$arch"
file="out/billionaire-kart-linux-$DEB.deb"
version="$(node -p 'require("./package.json").version')-$(git rev-list --count HEAD)"
test "$(dpkg-deb -f "$file" Version)" = "$version"
test "$(dpkg-deb -f "$file" Architecture)" = "$DEB"
test "$(dpkg-deb -f "$file" Package)" = billionaire-kart
sudo apt-get update -q
sudo apt-get install -qy xvfb xauth desktop-file-utils "./$file"
desktop-file-validate /usr/share/applications/billionaire-kart.desktop
if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null || echo 0)" = 1 ]; then
  test -f /etc/apparmor.d/billionaire-kart
  folder="out/Billionaire Kart-linux-$arch/billionaire-kart"
  if message=$(BK_NO_DIALOG=1 timeout 30 "$folder" --smoke="$RUNNER_TEMP/blocked.json" 2>&1); then exit 1; fi
  grep -Fq 'billionaire-kart.okgodoit.com' <<<"$message"
  test ! -e "$RUNNER_TEMP/blocked.json"
fi
test "$(cat /opt/billionaire-kart/resources/game/version.txt)" = "$SOURCE_SHA"
node --input-type=module - "$version" <<'JS'
import assert from 'node:assert/strict';
import { extractFile } from '@electron/asar';
const app = JSON.parse(extractFile('/opt/billionaire-kart/resources/app.asar','package.json'));
assert.equal(app.version+'-'+app.buildNumber, process.argv[2]);
assert.equal(app.testCopy, false);
assert.equal(app.gameUpdates, true);
assert.equal(app.appUpdates, true);
assert.equal(app.store, undefined);
JS
# Do not change namespace settings or pass a sandbox exception. Xvfb has no hardware GPU.
result="$RUNNER_TEMP/linux-apt.json"
timeout 410 xvfb-run -a -s '-screen 0 1280x800x24' billionaire-kart \
    --use-angle=swiftshader --smoke="$result" --smoke-timeout=380 --smoke-race
node - "$result" "$arch" <<'JS'
const assert = require('node:assert/strict');
const r = JSON.parse(require('node:fs').readFileSync(process.argv[2]));
assert.ok(r.ok && r.webgl2 && r.race?.seconds>=5);
assert.equal(r.arch,process.argv[3]);
assert.equal(r.os,'linux');
assert.equal(r.build,process.env.SOURCE_SHA);
JS
sudo apt-get remove -qy billionaire-kart
for path in /opt/billionaire-kart /etc/apparmor.d/billionaire-kart /usr/bin/billionaire-kart /usr/share/applications/billionaire-kart.desktop; do
  test ! -e "$path" && test ! -L "$path" || exit 1
done
mkdir -p out/release
mv "out/Billionaire Kart-linux-$arch" "out/Billionaire Kart"
tar -czf "out/release/billionaire-kart-linux-$arch.tar.gz" -C out "Billionaire Kart"
mv "$file" out/release/
echo "version=$version" >> "$GITHUB_OUTPUT"
