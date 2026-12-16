#!/bin/sh
# After the .deb is removed (scripts/deb.mjs). Saves stay: they are the player's, in their own folder.
set -e
case $1 in remove|purge)
  if [ -e /etc/apparmor.d/billionaire-kart ]; then
    apparmor_parser --remove /etc/apparmor.d/billionaire-kart >/dev/null 2>&1 || true
    rm -f /etc/apparmor.d/billionaire-kart
  fi ;;
esac
exit 0
