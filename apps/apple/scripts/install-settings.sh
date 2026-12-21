#!/bin/bash
# Only the Store edition ships a switch. A downloaded copy of the game can predate it.
set -euo pipefail
[[ "${BK_EDITION:-}" == store ]] || exit 0
resources="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH"
root="$resources/Settings.bundle/Root.plist"
mkdir -p "$(dirname "$root")"
plutil -convert xml1 -o "$root" "$SRCROOT/iOS/Settings.bundle/Root.plist"
plutil -insert StringsTable -string Root "$root"
plutil -replace PreferenceSpecifiers.3.DefaultValue -string "$MARKETING_VERSION ($CURRENT_PROJECT_VERSION)" "$root"

# The Mac uses the same data collection declarations but does not access UserDefaults.
plutil -replace NSPrivacyAccessedAPITypes -json '[{"NSPrivacyAccessedAPIType":"NSPrivacyAccessedAPICategoryUserDefaults","NSPrivacyAccessedAPITypeReasons":["CA92.1"]}]' "$resources/PrivacyInfo.xcprivacy"
