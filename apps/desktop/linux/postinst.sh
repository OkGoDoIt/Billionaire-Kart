#!/bin/sh
# After the .deb is unpacked (scripts/deb.mjs).
set -e
[ "$1" = configure ] || exit 0
dir=/opt/billionaire-kart

# Chromium's sandbox wants namespaces of its own. Where the system gives them to nobody but root, its setuid helper does it.
if [ "$(cat /proc/sys/kernel/unprivileged_userns_clone 2>/dev/null)" = 0 ] || [ "$(cat /proc/sys/user/max_user_namespaces 2>/dev/null)" = 0 ]; then
  chmod 4755 "$dir/chrome-sandbox"
fi

# Where AppArmor gives them only to programs it knows (Ubuntu 23.10 and later), the game's profile. An AppArmor too old to read
# it asks for no such thing.
if command -v apparmor_parser >/dev/null 2>&1 && apparmor_parser --skip-kernel-load --skip-cache "$dir/resources/apparmor" >/dev/null 2>&1; then
  cp "$dir/resources/apparmor" /etc/apparmor.d/billionaire-kart
  # (an image being built has no AppArmor running: the system loads the profile when it starts)
  apparmor_parser --replace --write-cache --skip-read-cache /etc/apparmor.d/billionaire-kart >/dev/null 2>&1 || true
fi
exit 0
