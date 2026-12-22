#!/bin/bash
# Test the command boundary offline with both empty and populated Store responses.
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
export GITHUB_STEP_SUMMARY=$tmp/summary SNAP_VERSION=1.0.0-2527 SNAP_RACE=0c3613df84642b
export SOURCE_SHA=b57d0a3e0219f122adbeaa3612135f94628a51f8 SNAPCRAFT_STORE_CREDENTIALS=test
export PATH="$tmp:$PATH"
cat > snapcraft <<'FAKE'
#!/bin/bash
set -eu
[[ $# == 2 && $SNAPCRAFT_STORE_CREDENTIALS == test ]]
case $1 in
  revisions)
    [[ $2 == billionaire-kart ]]
    cat revisions ;;
  upload)
    case $2 in
      billionaire-kart-snap-x64/snap-x64/billionaire-kart_1.0.0-2527_amd64.snap) cpu=amd64; n=15 ;;
      billionaire-kart-snap-arm64/snap-arm64/billionaire-kart_1.0.0-2527_arm64.snap) cpu=arm64; n=16 ;;
      *) exit 1 ;;
    esac
    echo "$cpu" >> uploads
    echo "$n   2026-12-21 22:47    $cpu   $SNAP_VERSION   -" >> revisions
    # The server may already have the file when the connection fails or review pauses.
    [[ $cpu != "${INTERRUPT:-}" ]] ;;
  *) exit 1 ;;
esac
FAKE
chmod +x snapcraft
printf 'Rev.    Uploaded    Arches    Version\n' > revisions
if INTERRUPT=amd64 bash "$scripts/upload.sh" .; then exit 1; fi
[[ $(cat uploads) == amd64 ]]
echo '14   2026-12-20   arm64   1.0.0-2526   latest/stable*' >> revisions
bash "$scripts/upload.sh" . >/dev/null
bash "$scripts/upload.sh" . >/dev/null
[[ $(cat uploads) == $'amd64\narm64' ]]
grep -Fq '| amd64 | 15 |' summary
grep -Fq '| arm64 | 16 |' summary
if SNAPCRAFT_STORE_CREDENTIALS='' bash "$scripts/upload.sh" . 2>/dev/null; then exit 1; fi
echo 'Unexpected format' > revisions
if bash "$scripts/upload.sh" .; then exit 1; fi
[[ $(cat uploads) == $'amd64\narm64' ]]
echo 'Snap upload checks passed.'
