#!/bin/bash
# Run on the publisher's Mac. Only Snapcraft reads the password and second factor.
set -euo pipefail
umask 077
repo=OkGoDoIt/Billionaire-Kart
target=repos/$repo/environments/snap-store
export GH_HOST=github.com
unset SNAPCRAFT_STORE_CREDENTIALS
if [[ $(gh api "$target" --jq '.deployment_branch_policy.custom_branch_policies') != true ||
      $(gh api "$target/deployment-branch-policies" --jq '[.branch_policies[] | .type+":"+.name] | join(",")') != branch:main ]]; then
  echo 'The snap-store environment must allow only the main branch.' >&2
  exit 1
fi
tmp=$(mktemp -d)
trap 'rm -f "$tmp/login"; rmdir "$tmp"' EXIT
cd "$tmp"
echo 'Sign in to Ubuntu One to allow GitHub to upload Billionaire Kart and release it to latest/stable.'
# This snap and the stable channel only. "stable" is the Store's own name for latest/stable, and upload.sh uses the same.
snapcraft export-login --snaps=billionaire-kart --channels=stable \
  --acls=package_access,package_push,package_release "$tmp/login"
test -s "$tmp/login"
SNAPCRAFT_STORE_CREDENTIALS=$(cat "$tmp/login") snapcraft revisions billionaire-kart >/dev/null
login=$(SNAPCRAFT_STORE_CREDENTIALS=$(cat "$tmp/login") snapcraft whoami)
if ! grep -q '^permissions: .*package_release' <<< "$login"; then
  echo 'This login cannot release. GitHub keeps the one it had.' >&2
  exit 1
fi
gh secret set SNAPCRAFT_STORE_CREDENTIALS --repo "$repo" --env snap-store < "$tmp/login"
echo 'GitHub can now upload and release each new Snap by itself.'
# Finish a build that was ready before setup, or resume after an expired login. A rerun uses the scripts of its own
# commit. The job had another name before it could release, so an older run is left alone.
if gh api "repos/$repo/actions/workflows/snap-store.yml" >/dev/null 2>&1; then
  run=$(gh run list --repo "$repo" --workflow snap-store.yml --event workflow_run --branch main \
    --json databaseId,conclusion --jq '[.[] | select(.conclusion != "skipped")][0] |
      select(.conclusion == "success" or .conclusion == "failure") | .databaseId')
  if [[ -n $run ]]; then
    job=$(gh run view "$run" --repo "$repo" --json jobs --jq '.jobs[] |
      select(.name == "Upload and release both revisions" and .conclusion != "skipped") | .databaseId')
    if [[ -n $job ]]; then
      gh run rerun --job "$job" --repo "$repo"
      echo 'GitHub is finishing the latest build. It becomes public if the website still runs it.'
    else
      echo 'The next website deployment releases its Snap.'
    fi
  fi
fi
