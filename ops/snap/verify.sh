#!/bin/bash
# Work on artifacts from this run before handing either file to Snapcraft.
set -euo pipefail
cd "${1:?Expected the directory of Snap artifacts}"
[[ $SOURCE_SHA =~ ^[0-9a-f]{40}$ ]]
version=
race=
for arch in amd64 arm64; do
  cpu=$arch
  if [[ $arch == amd64 ]]; then cpu=x64; fi
  dir="billionaire-kart-snap-$cpu"
  files=("$dir/snap-$cpu/"*.snap)
  [[ ${#files[@]} == 1 && -f ${files[0]} ]] || { echo "Expected one $arch package" >&2; exit 1; }
  file=${files[0]}
  echo "Checking $file"
  jq -e --arg sha "$SOURCE_SHA" --arg cpu "$cpu" '
    .ok and .build == $sha and .arch == $cpu and .os == "linux" and
    .mode == "bundled" and .webgl2 and .race.seconds >= 5' "$dir/smoke-snap.json" >/dev/null
  manifest=$(unsquashfs -cat "$file" meta/snap.yaml)
  grep -Fxq 'name: billionaire-kart' <<< "$manifest"
  grep -Fxq 'confinement: strict' <<< "$manifest"
  grep -Fxq -- "- $arch" <<< "$manifest"
  v=$(awk '$1=="version:" {print $2}' <<< "$manifest")
  [[ $v =~ ^[0-9]+\.[0-9]+\.[0-9]+-[0-9]+$ && ${file##*/} == "billionaire-kart_${v}_$arch.snap" ]]
  [[ $(unsquashfs -cat "$file" app/resources/game/version.txt) == "$SOURCE_SHA" ]]
  r=$(unsquashfs -cat "$file" app/resources/game/race.txt)
  [[ $r =~ ^[a-f0-9]{14}$ ]]
  if [[ -n $version && ($v != "$version" || $r != "$race") ]]; then
    echo 'The two packages disagree on version or race.' >&2
    exit 1
  fi
  version=$v
  race=$r
done
echo "version=$version" >> "$GITHUB_OUTPUT"
echo "race=$race" >> "$GITHUB_OUTPUT"
