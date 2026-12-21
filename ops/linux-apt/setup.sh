#!/usr/bin/env bash
# Owner workstation only. Install the restricted uploader. Public files only.
set -euo pipefail
cd "$(dirname "$0")"
pub=$1
test "$(wc -l < "$pub" | tr -d ' ')" = 1
grep -Eq '^ssh-ed25519 [A-Za-z0-9+/=]+( |$)' "$pub"
ssh-keygen -lf "$pub" >/dev/null
work=$(mktemp -d)
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1])" "$work"' EXIT
python3 -B prepare.py "$work/public"
awk '{print "restrict,command=\"/usr/bin/python3 -E -s /usr/local/libexec/billionaire-kart-apt/receive.py\"",$1,$2}' "$pub" > "$work/authorized_keys"
cp archive.py receive.py archive-key.gpg "$work/"
cp "$work"/public/billionaire-kart.sources "$work/"
# No archive state, shell profiles, server configuration or site credentials are replaced.
# shellcheck disable=SC2016 # The quoted block is evaluated only by the remote shell.
remote='
set -eu
work=$(mktemp -d)
trap "find \"$work\" -type f -delete; rmdir \"$work\"" EXIT
tar -xf - -C "$work"
name=billionaire-kart-apt
home=/var/lib/$name
root=/srv/$name
etc=/etc/$name
code=/usr/local/libexec/$name
if id "$name" >/dev/null 2>&1; then
  test "$(getent passwd "$name" | cut -d: -f6)" = "$home"
  test "$(id -u "$name")" != 0
else
  test ! -e "$home"
  useradd --system --user-group --home-dir "$home" --no-create-home --shell /bin/sh "$name"
fi
install -d -o root -g root -m 0755 "$home" "$home/.ssh" "$code" "$etc"
for pair in "$home/.ssh/authorized_keys" "$etc/archive-key.gpg"; do
  if test -e "$pair"; then cmp "$work/$(basename "$pair")" "$pair"; fi
done
install -o root -g root -m 0644 "$work/archive.py" "$work/receive.py" "$code"
install -o root -g root -m 0644 "$work/archive-key.gpg" "$work/billionaire-kart.sources" "$etc"
install -d -o "$name" -g "$name" -m 0755 "$root" "$root/pool" "$root/releases" "$root/indexes"
install -d -o "$name" -g "$name" -m 0700 "$root/incoming"
runuser -u "$name" -- test -r /srv/billionaire-kart/current/version.txt
install -o root -g root -m 0644 "$work/authorized_keys" "$home/.ssh/authorized_keys"
echo "Restricted Linux archive account ready"
'
COPYFILE_DISABLE=1 tar --no-xattrs -C "$work" -cf - archive.py receive.py archive-key.gpg billionaire-kart.sources authorized_keys |
  ssh -T -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=yes -o UpdateHostKeys=no \
    -o UserKnownHostsFile="$PWD/../site-deploy/known_hosts" -o ForwardAgent=no -o ClearAllForwardings=yes \
    root@178.128.11.103 "$remote"
