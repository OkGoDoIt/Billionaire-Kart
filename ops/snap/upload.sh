#!/bin/bash
# Upload the tested pair, then release it to everyone. Safe to run again after any failure: a revision the Store
# already has is not sent twice, and one that is already public is not released twice.
set -euo pipefail
: "${SNAPCRAFT_STORE_CREDENTIALS:?Run ops/snap/authorize.sh on the publisher machine}"
cd "${1:?Expected the verified Snap artifacts}"
[[ $SNAP_VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9]+$ ]]
snap=billionaire-kart
{
  echo "## Billionaire Kart $SNAP_VERSION"
  echo "Source \`$SOURCE_SHA\` · Race \`$SNAP_RACE\`"
  echo
  echo '| Architecture | Store revision |'
  echo '| --- | --- |'
} >> "$GITHUB_STEP_SUMMARY"
# The table needs an empty line after it.
report() { printf '\n%s\n' "$1" | tee -a "$GITHUB_STEP_SUMMARY"; }

# Snapcraft displays the architecture immediately before the version, with optional channel columns.
revision() {
  awk -v arch="$1" -v version="$SNAP_VERSION" '
    $1 ~ /^[0-9]+$/ {for (i=2; i<NF; i++) if ($i==arch && $(i+1)==version) print $1}
  ' <<< "$revisions"
}
revisions=$(snapcraft revisions "$snap")
grep -Eq '^Rev\.[[:space:]]+Uploaded[[:space:]]+Arches[[:space:]]+Version' <<< "$revisions"
pair=()
for arch in amd64 arm64; do
  rev=$(revision "$arch")
  if [[ -z $rev ]]; then
    cpu=$arch
    if [[ $arch == amd64 ]]; then cpu=x64; fi
    # Returns once the Store has reviewed the package, and fails if it was not accepted.
    snapcraft upload "billionaire-kart-snap-$cpu/snap-$cpu/billionaire-kart_${SNAP_VERSION}_$arch.snap"
    revisions=$(snapcraft revisions "$snap")
    rev=$(revision "$arch")
  fi
  if [[ ! $rev =~ ^[0-9]+$ ]]; then
    echo "Expected one $arch revision of $SNAP_VERSION. Check Store review before retrying." >&2
    exit 1
  fi
  echo "| $arch | $rev |" | tee -a "$GITHUB_STEP_SUMMARY"
  pair+=("$arch $rev")
done

# Both exist. Now see what is public, for both, before changing either.
status=$(snapcraft status "$snap")
waiting=()
for item in "${pair[@]}"; do
  read -r arch rev <<< "$item"
  read -r version public <<< "$(awk -v arch="$arch" '
    {for (i=1; i<NF; i++) if ($i==arch && $(i+1)=="stable") print $(i+2), $(i+3)}
  ' <<< "$status")"
  if [[ ! $version =~ ^(-|.*-[0-9]+)$ ]]; then
    echo "Could not read which $arch version is public. Nothing was released." >&2
    exit 1
  fi
  build=${version##*-}
  if (( ${build:-0} > ${SNAP_VERSION##*-} )); then
    report "$version is already public, and it is newer. Nothing was released."
    exit 0
  fi
  if [[ $public != "$rev" ]]; then waiting+=("$item"); fi
done

# A login from before automatic releases can upload only. Its details stay out of the public log.
if (( ${#waiting[@]} )); then
  login=$(snapcraft whoami)
  permissions=$(sed -n 's/^permissions: //p' <<< "$login")
  if [[ -z $permissions ]]; then
    echo 'Could not read what this login may do. Nothing was released.' >&2
    exit 1
  fi
  if [[ $permissions != 'no restrictions' && ", $permissions," != *', package_release,'* ]]; then
    echo '::notice::Not released: this Store login can only upload. Run ops/snap/authorize.sh once on the publisher machine.'
    report 'Uploaded, and **not released yet**. Run `ops/snap/authorize.sh` once on the publisher machine. It allows releases, and then finishes this one.'
    exit 0
  fi
  for item in "${waiting[@]}"; do
    read -r arch rev <<< "$item"
    # A new revision can take a moment before the Store lets it out.
    for try in 1 2 3; do
      if snapcraft release "$snap" "$rev" stable; then break; fi
      if [[ $try == 3 ]]; then
        report "The Store did not release revision $rev ($arch). Run this job again to finish the pair."
        exit 1
      fi
      sleep "${SNAP_RETRY_SECONDS:-20}"
    done
  done
fi
report "Public on [latest/stable](https://snapcraft.io/$snap) for amd64 and arm64."
