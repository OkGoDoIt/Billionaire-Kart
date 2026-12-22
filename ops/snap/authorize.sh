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
echo 'Sign in to Ubuntu One to allow GitHub to check and upload Billionaire Kart revisions.'
snapcraft export-login --snaps=billionaire-kart --acls=package_access,package_push "$tmp/login"
test -s "$tmp/login"
SNAPCRAFT_STORE_CREDENTIALS=$(cat "$tmp/login") snapcraft revisions billionaire-kart >/dev/null
gh secret set SNAPCRAFT_STORE_CREDENTIALS --repo "$repo" --env snap-store < "$tmp/login"
echo 'Snap uploads authorized. Releases remain manual.'
# Finish a build that was ready before setup, or resume after an expired login.
if gh api "repos/$repo/actions/workflows/snap-store.yml" >/dev/null 2>&1; then
  run=$(gh run list --repo "$repo" --workflow snap-store.yml --event workflow_run --branch main \
    --json databaseId,conclusion --jq '[.[] | select(.conclusion != "skipped")][0] |
      select(.conclusion == "success" or .conclusion == "failure") | .databaseId')
  if [[ -n $run ]]; then
    job=$(gh run view "$run" --repo "$repo" --json jobs --jq '.jobs[] |
      select(.name == "Upload both revisions for review" and .conclusion != "skipped") | .databaseId')
    if [[ -n $job ]]; then gh run rerun --job "$job" --repo "$repo"; fi
  fi
fi
