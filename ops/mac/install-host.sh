#!/bin/bash
# Replace just the locations that the signing Mac fills, keeping everything else on the shared host: the Mac download and the
# live updates for the App Store's app (docs/native/live-updates.md).
set -euo pipefail
cd "$(dirname "$0")/.."
host=root@178.128.11.103
block=$(sed -n '/^  # A website deploy can finish/,/^  # A version kept for the store builds/{ /^  # A version kept for the store builds/!p; }' nginx/billionaire-kart.conf)
test -n "$block"
ssh -oBatchMode=yes -oStrictHostKeyChecking=yes "$host" bash -se -- "$(printf '%s\n' "$block" | base64 | tr -d '\n')" <<'REMOTE'
set -euo pipefail
install -d -m 755 /srv/billionaire-kart/live /srv/billionaire-kart/live/store /srv/billionaire-kart/live/store/f
exec 9>/run/lock/side-projects-nginx.lock
flock 9
cd /etc/nginx/sites-available
old=billionaire-kart
new=.bk-mac-next
# Only move the guide back to the website once it ships in the site build.
test -s /srv/billionaire-kart/current/download/mac/index.html
python3 - "$old" "$new" "$1" <<'PY'
import base64, sys
from pathlib import Path
old, new, block = sys.argv[1:]
s = Path(old).read_text()
end = s.index('  # A version kept for the store builds')
start = s.find('  # A website deploy can finish', 0, end)
if start < 0:
    if '/download/mac' in s: raise SystemExit('Unrecognized Mac locations')
    start = end
Path(new).write_text(s[:start] + base64.b64decode(block).decode() + s[end:])
PY
if cmp -s "$old" "$new"; then rm "$new"; echo "The Mac's locations are configured already"; exit 0; fi
cp -p "$old" .bk-mac-before
chmod 644 "$new"
mv -f "$new" "$old"
if ! nginx -t || ! systemctl reload nginx; then
  mv .bk-mac-before "$old"
  nginx -t && systemctl reload nginx
  exit 1
fi
echo 'Updated the locations of the Mac download and the live updates'
REMOTE
