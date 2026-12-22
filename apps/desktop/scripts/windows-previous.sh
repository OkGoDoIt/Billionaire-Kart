#!/bin/bash
# A real older game and shell for the install-over-running check. Use the current
# installer recipe so this also works before the first native ARM64 download.
set -euo pipefail
cd "$(dirname "$0")/.."
arch=${1:?expected x64 or arm64}
previous=$(mktemp -d "$(cygpath -u "${RUNNER_TEMP:?}")/bk-previous-XXXXXXXX")
# A previous package may still use the LF-only translation compiler.
git -c core.autocrlf=input worktree add --detach "$previous" HEAD^1
trap 'git worktree remove --force "$previous"' EXIT
(
  cd "$previous"
  npm ci --ignore-scripts
  cd apps/desktop
  npm ci
  node scripts/package.mjs win "$arch"
)
node scripts/installer.mjs "$arch" --previous "$previous/apps/desktop"
