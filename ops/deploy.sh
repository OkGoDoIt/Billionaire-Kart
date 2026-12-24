#!/usr/bin/env bash
# Deploy Billionaire Kart to the shared host. Run from a checkout on a Mac or Linux machine that has
# root SSH to the host, git, rsync 3, and (for the server app) the .NET 10 SDK.
#
#   ops/deploy.sh                 deploy origin/main: the game files and the server app
#   ops/deploy.sh <git-ref>       deploy that commit instead
#   ops/deploy.sh --site-only     only the game files (no build, no restart)
#   ops/deploy.sh --setup         first-time or changed host setup (accounts, database, certificate,
#                                 nginx site, service unit), then stop. Safe to re-run.
#
# Everything is built from the named commit, never from uncommitted files. Each release lands in its own
# directory named by commit; going live is a symlink swap. Five old releases are kept.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

HOST=${BK_DEPLOY_HOST:-root@178.128.11.103}
APP=billionaire-kart
SITE_URL=https://billionaire-kart.okgodoit.com
SSH=(ssh -o BatchMode=yes -o ConnectTimeout=15 "$HOST")

MODE=full; REF=origin/main
for arg in "$@"; do
  case "$arg" in
    --setup) MODE=setup ;;
    --site-only) MODE=site ;;
    -*) echo "unknown option $arg" >&2; exit 2 ;;
    *) REF=$arg ;;
  esac
done

if [[ $MODE == setup ]]; then
  "${SSH[@]}" 'bash -s' < ops/provision.sh
  scp -q -o BatchMode=yes ops/nginx/billionaire-kart.conf "$HOST:/etc/nginx/sites-available/$APP"
  scp -q -o BatchMode=yes ops/systemd/billionaire-kart.service "$HOST:/etc/systemd/system/$APP.service"
  "${SSH[@]}" 'mkdir -p /etc/systemd/system/apt-daily-upgrade.service.d /etc/systemd/system/apt-daily-upgrade.timer.d'
  scp -q -o BatchMode=yes ops/updates/wait-for-races.sh "$HOST:/usr/local/libexec/$APP-wait-for-races"
  scp -q -o BatchMode=yes ops/updates/races.conf "$HOST:/etc/systemd/system/apt-daily-upgrade.service.d/$APP.conf"
  scp -q -o BatchMode=yes ops/updates/quiet-hour.conf "$HOST:/etc/systemd/system/apt-daily-upgrade.timer.d/$APP.conf"
  "${SSH[@]}" "set -e
    test -e /srv/$APP/current || { mkdir -p /srv/$APP/releases/empty && ln -sfn /srv/$APP/releases/empty /srv/$APP/current; }
    ln -sf /etc/nginx/sites-available/$APP /etc/nginx/sites-enabled/$APP
    rm -f /etc/nginx/sites-enabled/$APP-bootstrap /etc/nginx/sites-available/$APP-bootstrap
    flock /run/lock/side-projects-nginx.lock sh -c 'nginx -t && systemctl reload nginx'
    systemctl daemon-reload
    chmod 755 /usr/local/libexec/$APP-wait-for-races
    systemctl restart apt-daily-upgrade.timer
    systemctl enable $APP.service >/dev/null 2>&1 || true
    echo 'setup done'"
  exit 0
fi

# A rollback with a stale registry can strand a newer app that is already in review.
git fetch -q origin
git rev-parse --verify --quiet origin/main^{commit} >/dev/null
SHA=$(git rev-parse --verify "$REF^{commit}")
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT
echo "deploying $SHA ($REF) to $HOST"

# Built here from that exact commit, then handed to the same root-owned installer CI uses (ops/site-deploy/):
# it dumps the database, migrates, swaps the server and waits for /healthz, puts the old server back if the
# new one is not healthy, and only then swaps the game files. One go-live path, by hand or from CI.
mkdir -p "$WORK/tree" "$WORK/up"
git archive "$SHA" | tar -x -C "$WORK/tree" --exclude screenshots --exclude docs
( cd "$WORK/tree" && npm ci --ignore-scripts --silent )   # the minifier build-site uses, pinned in package-lock.json
# Naming the commit also writes version.txt, and race.txt and bundle.json, which the online server and the apps go by
# (docs/native/offline-updates.md). A commit from before those were added is published as it was then.
if grep -q -- '--commit' "$WORK/tree/tools/build-site.mjs"; then
  node "$WORK/tree/tools/build-site.mjs" "$WORK/up/site" --commit "$SHA" --time "$(git show -s --format=%ct "$SHA")" >/dev/null
else
  node "$WORK/tree/tools/build-site.mjs" "$WORK/up/site" >/dev/null
  printf '%s\n' "$SHA" > "$WORK/up/site/version.txt"
fi
# Print the site's social cards from the same translations as its pages.
# The publisher needs local Playwright Chromium and system fonts for the supported scripts.
if [[ -f $WORK/tree/tools/i18n/publish.mjs ]]; then
  node "$WORK/tree/tools/i18n/publish.mjs" "$WORK/up/site"
  if [[ -f $WORK/tree/tools/i18n/published-check.mjs ]]; then
    ( cd "$WORK/tree" && node tools/i18n/published-check.mjs "$WORK/up/site" )
  fi
fi
# The versions that store builds carry, under /v/, from the whole list on GitHub (tools/store-list.mjs), so that deploying an
# older commit forgets none of them, and the Snaps that are out. This stops when the list cannot be read.
if [[ $MODE == site ]]; then
  node tools/keep-versions.mjs "$WORK/up/site" "$SHA" --live-server
else
  node tools/keep-versions.mjs "$WORK/up/site" "$SHA"
fi
node tools/compress-site.mjs "$WORK/up/site"   # last: nothing may change a file after this
LINKS=(); if [[ -d $WORK/up/site/v ]]; then LINKS=(-H); fi   # files they share with the site go up once
if [[ $MODE == full ]]; then
  ( cd "$WORK/tree" && node tools/with-slot.mjs dotnet publish server/src/BillionaireKart.Server -c Release -o "$WORK/up/server" --nologo -v quiet )
fi

INCOMING=/var/lib/billionaire-kart-deploy/incoming/$SHA
"${SSH[@]}" "mkdir -p $INCOMING"
rsync -rt ${LINKS[@]+"${LINKS[@]}"} --delete -e 'ssh -o BatchMode=yes' "$WORK/up/" "$HOST:$INCOMING/"
"${SSH[@]}" "SSH_ORIGINAL_COMMAND='activate $SHA' /usr/local/libexec/billionaire-kart-site-ssh"

# --- check from outside -----------------------------------------------------------------------
live=$(curl -fsS "$SITE_URL/version.txt" || true)
[[ $live == "$SHA" ]] || { echo "the site is not serving $SHA (got '${live}')" >&2; exit 1; }
if [[ $MODE == full ]]; then curl -fsS "$SITE_URL/healthz" | grep -q "$SHA" || { echo "healthz does not report $SHA" >&2; exit 1; }; fi
node tools/check-live-versions.mjs "$WORK/up/site"
echo "deployed $SHA: $SITE_URL"

# This route bypasses the Checks workflow. Queue the same build for the verified live
# commit, without making a completed site deployment depend on the Windows runners.
# Only the current main deployment may publish. Rollbacks and other refs still get read-only builds.
WINDOWS_WORKFLOW=windows-builds.yml
if [[ "$SHA" == "$(git rev-parse origin/main)" ]]; then WINDOWS_WORKFLOW=windows-direct.yml; fi
if ! gh workflow run "$WINDOWS_WORKFLOW" --repo OkGoDoIt/Billionaire-Kart --ref main --raw-field "commit=$SHA"; then
  echo "Windows builds did not queue for $SHA. Check GitHub Actions and the commit's availability on origin." >&2
fi
