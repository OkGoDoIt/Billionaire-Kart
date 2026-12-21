#!/bin/sh
# Optional Debian / Ubuntu installer for #439. Run a verified local copy as a
# normal user. The Snap Store is a separate install path. Never launch as root.
set -eu
fail() { printf '%s\n' "$*" >&2; exit 1; }

# Only an owner-reviewed build may fill these in. The digest covers the entire
# deb822 file, including the repository-specific inline Signed-By public key.
# Nothing can be selected through environment variables or arguments.
source_url='https://billionaire-kart-apt.okgodoit.com/billionaire-kart.sources'
source_sha256='53cbe2efae1fc699e6ecbec6c5fbbb6977366ff00ac840ef39687482ea2388eb'
[ -n "$source_url" ] && [ -n "$source_sha256" ] ||
  fail 'The signed Linux installer is not available yet. Play at https://billionaire-kart.okgodoit.com/play'
[ "$#" = 0 ] || fail 'This installer takes no arguments.'
[ "$(id -u)" != 0 ] || fail 'Run the installer as your regular user.'
for tool in apt-get dpkg dpkg-deb dpkg-query sudo curl sha256sum awk cmp; do
  command -v "$tool" >/dev/null || fail "This installer requires $tool on Debian or Ubuntu."
done
apt_version=$(dpkg-query -W -f="\${Version}" apt)
dpkg --compare-versions "$apt_version" ge 2.4 || fail 'This installer requires APT 2.4 or later.'
arch=$(dpkg --print-architecture)
case "$arch" in amd64|arm64) ;; *) fail "No package for $arch." ;; esac
case "$source_url" in https://*) ;; *) fail 'Invalid repository address.' ;; esac

work=$(mktemp -d /tmp/billionaire-kart.XXXXXXXX)
source_file=/etc/apt/sources.list.d/billionaire-kart.sources
preferences=/etc/apt/preferences.d/billionaire-kart.pref
added=no
pinned=no
cleanup() {
  if [ "$added" = yes ] && cmp -s game.sources "$source_file"; then
    sudo rm -f -- "$source_file"
  fi
  if [ "$pinned" = yes ] && cmp -s game.pref "$preferences"; then
    sudo rm -f -- "$preferences"
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
cd "$work"
curl --proto '=https' --fail --silent --show-error --max-time 45 --output game.sources "$source_url"
printf '%s  game.sources\n' "$source_sha256" | sha256sum -c - ||
  fail 'The repository details have changed. Get the latest installer.'
if ! grep -iq '^Signed-By:[[:space:]]*$' game.sources ||
   ! grep -q '^ -----BEGIN PGP PUBLIC KEY BLOCK-----$' game.sources; then
  fail 'The repository has no dedicated signing key.'
fi

# Require a single, dedicated host in the reviewed source. Never make it a
# general source of system packages, even for the initial dependency install.
host=$(awk 'tolower($1) == "uris:" { if (NF != 2 || seen++) exit 1; print $2 }' game.sources) ||
  fail 'Expected one repository URL.'
case "$host" in https://*) host=${host#https://}; host=${host%%/*} ;; *) fail 'Invalid repository URL.' ;; esac
case "$host" in ''|*[!a-z0-9.-]*) fail 'Invalid repository host.' ;; esac
cat >game.pref <<EOF
Package: billionaire-kart
Pin: origin "$host"
Pin-Priority: 500

Package: *
Pin: origin "$host"
Pin-Priority: -1
EOF
check_path() {
  [ ! -L "$2" ] || fail 'The repository path is already in use.'
  if [ -e "$2" ]; then
    cmp -s "$1" "$2" || fail 'An existing repository setting differs. No settings were changed.'
  fi
}
check_path game.sources "$source_file"
check_path game.pref "$preferences"
if [ ! -e "$preferences" ]; then
  sudo install -o root -g root -m 0644 game.pref "$preferences"
  pinned=yes
fi
if [ ! -e "$source_file" ]; then
  printf '%s\n' 'Adding the Billionaire Kart repository for installation and updates.'
  sudo install -o root -g root -m 0644 game.sources "$source_file"
  added=yes
fi

# Select the game only from its signed repository. Let normal APT sources
# supply system dependencies. Keep all authentication and removal prompts.
# Refresh all configured sources. Narrowing this update discards the distro's
# package lists during APT cleanup and leaves missing dependencies unavailable.
sudo apt-get update --error-on=any
set -- -o "Dir::Etc::sourcelist=$source_file" -o 'Dir::Etc::sourceparts=-'
apt-get "$@" download "billionaire-kart:$arch"
set -- ./billionaire-kart_*.deb
[ "$#" = 1 ] && [ -f "$1" ] &&
  [ "$(dpkg-deb -f "$1" Package)" = billionaire-kart ] &&
  [ "$(dpkg-deb -f "$1" Architecture)" = "$arch" ] ||
  fail 'The downloaded package does not match this computer.'
# APT's unprivileged helper needs to traverse the temporary directory.
chmod 0644 "$1"
chmod 0711 "$work"
sudo apt-get --no-remove install "$1"
added=no
pinned=no
printf '%s\n' 'Open Billionaire Kart from your applications menu.'
