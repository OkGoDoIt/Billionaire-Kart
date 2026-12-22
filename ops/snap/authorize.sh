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
# If credentials expired or the first build finished before setup, resume that upload.
if gh api "repos/$repo/actions/workflows/snap-store.yml" >/dev/null 2>&1; then
  retry=$(gh run list --repo "$repo" --workflow snap-store.yml --event workflow_run --branch main \
    --limit 1 --json databaseId,conclusion --jq '.[0] | select(.conclusion == "failure") | .databaseId')
  if [[ -n $retry ]]; then gh run rerun "$retry" --repo "$repo" --failed; fi
fi
