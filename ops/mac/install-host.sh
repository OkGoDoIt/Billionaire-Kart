#!/bin/bash
# Only install the Mac download locations. Refuse to overwrite an unrelated change on the shared host.
set -euo pipefail
cd "$(dirname "$0")/.."
host=root@178.128.11.103
cfg=nginx/billionaire-kart.conf
prior=$(sed '/^  # A website deploy can finish/,/^  # A version kept for the store builds/{ /^  # A version kept for the store builds/!d; }' "$cfg" | shasum -a 256 | cut -d' ' -f1)
next=$(shasum -a 256 "$cfg" | cut -d' ' -f1)
ssh -oBatchMode=yes -oStrictHostKeyChecking=yes "$host" "cat > /etc/nginx/sites-available/.bk-mac-$next" < "$cfg"
ssh -oBatchMode=yes -oStrictHostKeyChecking=yes "$host" bash -se -- "$prior" "$next" <<'REMOTE'
set -euo pipefail
exec 9>/run/lock/side-projects-nginx.lock
flock 9
cd /etc/nginx/sites-available
old=billionaire-kart
new=.bk-mac-$2
echo "$2  $new" | sha256sum -c -
if cmp -s "$old" "$new"; then rm "$new"; echo "Mac locations already configured"; exit 0; fi
echo "$1  $old" | sha256sum -c -
cp -p "$old" .bk-mac-before
chmod 644 "$new"
mv -f "$new" "$old"
if ! nginx -t || ! systemctl reload nginx; then
  mv .bk-mac-before "$old"
  nginx -t && systemctl reload nginx
  exit 1
fi
echo 'Updated the Mac download locations'
REMOTE
