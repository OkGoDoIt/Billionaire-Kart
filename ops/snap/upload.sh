#!/bin/bash
# A failed upload can still create a revision. On retry send only the missing architecture.
set -euo pipefail
: "${SNAPCRAFT_STORE_CREDENTIALS:?Run ops/snap/authorize.sh on the publisher machine}"
cd "${1:?Expected the verified Snap artifacts}"
[[ $SNAP_VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9]+$ ]]
{
  echo "## Billionaire Kart $SNAP_VERSION"
  echo "Source \`$SOURCE_SHA\` · Race \`$SNAP_RACE\`"
  echo
  echo '[Review the two revisions](https://snapcraft.io/billionaire-kart/releases). No release channel was changed.'
  echo
  echo '| Architecture | Store revision |'
  echo '| --- | --- |'
} >> "$GITHUB_STEP_SUMMARY"

# Snapcraft displays the architecture immediately before the version, with optional channel columns.
revision() {
  awk -v arch="$1" -v version="$SNAP_VERSION" '
    $1 ~ /^[0-9]+$/ {for (i=2; i<NF; i++) if ($i==arch && $(i+1)==version) print $1}
  ' <<< "$revisions"
}
revisions=$(snapcraft revisions billionaire-kart)
grep -Eq '^Rev\.[[:space:]]+Uploaded[[:space:]]+Arches[[:space:]]+Version' <<< "$revisions"
for arch in amd64 arm64; do
  rev=$(revision "$arch")
  if [[ -z $rev ]]; then
    cpu=$arch
    if [[ $arch == amd64 ]]; then cpu=x64; fi
    snapcraft upload "billionaire-kart-snap-$cpu/snap-$cpu/billionaire-kart_${SNAP_VERSION}_$arch.snap"
    revisions=$(snapcraft revisions billionaire-kart)
    rev=$(revision "$arch")
  fi
  if [[ ! $rev =~ ^[0-9]+$ ]]; then
    echo "Expected one $arch revision of $SNAP_VERSION. Check Store review before retrying." >&2
    exit 1
  fi
  echo "| $arch | $rev |" | tee -a "$GITHUB_STEP_SUMMARY"
done
