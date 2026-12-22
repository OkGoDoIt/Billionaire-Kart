#!/bin/bash
# Test the command boundary offline: what is sent and released, and what a second run repeats.
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
export GITHUB_STEP_SUMMARY=$tmp/summary SNAP_VERSION=1.0.0-2527 SNAP_RACE=0c3613df84642b
export SOURCE_SHA=b57d0a3e0219f122adbeaa3612135f94628a51f8 SNAPCRAFT_STORE_CREDENTIALS=test SNAP_RETRY_SECONDS=0
export PATH="$tmp:$PATH"
# The bash of macOS goes on after a false [[ ]], even with set -e.
fail() { echo "Not as expected in line ${BASH_LINENO[0]}" >&2; exit 1; }
cat > snapcraft <<'FAKE'
#!/bin/bash
set -eu
[[ $SNAPCRAFT_STORE_CREDENTIALS == test ]] || exit 1
case "$*" in
  'revisions billionaire-kart') cat revisions ;;
  'status billionaire-kart')
    echo 'Track    Arch    Channel    Version     Revision    Progress'
    while read -r cpu version rev; do
      echo "latest   $cpu   stable     $version  $rev           -"
      echo "latest   $cpu   candidate  ↑           ↑           -"
    done < stable ;;
  whoami) printf 'email: private@example.com\npermissions: %s\nchannels: stable\n' "$(cat permissions)" ;;
  upload\ *)
    case $2 in
      billionaire-kart-snap-x64/snap-x64/billionaire-kart_1.0.0-2527_amd64.snap) cpu=amd64; n=15 ;;
      billionaire-kart-snap-arm64/snap-arm64/billionaire-kart_1.0.0-2527_arm64.snap) cpu=arm64; n=16 ;;
      *) exit 1 ;;
    esac
    echo "$cpu" >> uploads
    echo "$n   2026-12-21 22:47    $cpu   $SNAP_VERSION   -" >> revisions
    # The server may already have the file when the connection fails or review pauses.
    [[ $cpu != "${INTERRUPT:-}" ]] ;;
  'release billionaire-kart 15 stable'|'release billionaire-kart 16 stable')
    echo "$3" >> tries
    # REFUSE fails one revision for good. SLOW fails the first attempt at each.
    if [[ $3 == "${REFUSE:-}" || ( -n ${SLOW:-} && $(grep -c "^$3$" tries) == 1 ) ]]; then echo 'Not ready' >&2; exit 1; fi
    echo "$3" >> releases
    cpu=amd64; if [[ $3 == 16 ]]; then cpu=arm64; fi
    grep -v "^$cpu " stable > next || true
    echo "$cpu $SNAP_VERSION $3" >> next
    mv next stable ;;
  *) exit 1 ;;
esac
FAKE
chmod +x snapcraft
upload() { : > summary; bash "$scripts/upload.sh" . > log 2>&1; }
# $1: what is public now. The Store has both new revisions, and this login may release.
store() {
  printf '%s\n' "$1" > stable
  printf 'Rev.    Uploaded    Arches    Version    Channels\n15   2026-12-21   amd64   1.0.0-2527   -\n16   2026-12-21   arm64   1.0.0-2527   -\n' > revisions
  echo 'package_access, package_push, package_release' > permissions
  : > releases; : > tries
}
before=$'amd64 1.0.0-2526 13\narm64 1.0.0-2526 14'

# One architecture is never released alone, however far an upload came.
store "$before"
printf 'Rev.    Uploaded    Arches    Version\n' > revisions
if INTERRUPT=amd64 upload; then exit 1; fi
[[ $(cat uploads) == amd64 && ! -s releases ]] || fail
if INTERRUPT=arm64 upload; then exit 1; fi
[[ $(cat uploads) == $'amd64\narm64' && ! -s releases ]] || fail
# The next run finishes the pair, and the one after that has nothing left to do.
upload
[[ $(cat releases) == $'15\n16' ]] || fail
grep -Fq '| amd64 | 15 |' summary
grep -Fq '| arm64 | 16 |' summary
grep -Fq 'Public on [latest/stable]' summary
upload
[[ $(cat uploads) == $'amd64\narm64' && $(cat releases) == $'15\n16' ]] || fail
grep -Fq 'Public on [latest/stable]' summary

# A half-released pair fails the job. A retry releases only the other half.
store "$before"
if REFUSE=16 upload; then exit 1; fi
[[ $(cat releases) == 15 && $(cat tries) == $'15\n16\n16\n16' ]] || fail
grep -Fq 'did not release revision 16 (arm64)' summary
if grep -Fq 'Public on' summary; then exit 1; fi
upload
[[ $(cat releases) == $'15\n16' ]] || fail
# The Store may need a moment. The very first release has no version before it. A login without limits may release too.
store $'amd64 - -\narm64 - -'
echo 'no restrictions' > permissions
SLOW=yes upload
[[ $(cat releases) == $'15\n16' ]] || fail

# An upload-only login leaves a green job that says what to do, and that nothing is public.
store "$before"
echo 'package_access, package_push' > permissions
upload
[[ ! -s tries ]] || fail
grep -Fq '::notice::Not released' log
grep -Fq 'not released yet' summary
if grep -Fq 'Public on' summary; then exit 1; fi
: > permissions
if upload; then exit 1; fi
[[ ! -s tries ]] || fail
if grep -Fq 'private@example.com' log; then exit 1; fi

# An older build never replaces a newer one, even if only one architecture has it.
for newer in $'amd64 1.0.0-2530 17\narm64 1.0.0-2530 18' $'amd64 1.0.0-2526 13\narm64 1.0.0-10000 18'; do
  store "$newer"
  upload
  [[ ! -s tries ]] || fail
  grep -Fq 'it is newer. Nothing was released' summary
done
# Stop when the answers no longer look the way this script reads them.
store 'amd64 1.0.0-2526 13'
if upload; then exit 1; fi
[[ ! -s tries ]] || fail
store "$before"
echo 'Unexpected format' > revisions
if upload; then exit 1; fi
if SNAPCRAFT_STORE_CREDENTIALS='' upload; then exit 1; fi
[[ $(cat uploads) == $'amd64\narm64' && ! -s tries ]] || fail
echo 'Snap upload and release checks passed.'
