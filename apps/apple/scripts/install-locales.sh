#!/bin/bash
# Install only the native strings belonging to this target and edition, before signing.
set -euo pipefail
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"
root="$(cd "$(dirname "$0")/../../.." && pwd -P)"
node "$root/tools/i18n/native.mjs" --apple "$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH" "$1" "${BK_EDITION:-}"
