#!/bin/bash
# Install from this checkout on the Mac that uploads builds. Re-run after collector changes.
set -euo pipefail
cd "$(dirname "$0")/.."
label=com.okgodoit.billionaire-kart.testflight
dir="$HOME/Library/Application Support/Billionaire Kart/TestFlight"
plist="$HOME/Library/LaunchAgents/$label.plist"
domain="gui/$(id -u)"
umask 077
mkdir -p "$dir" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
cp apps/apple/scripts/{connect,testflight-counts}.mjs "$dir/"
cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(command -v node)</string>
    <string>$dir/testflight-counts.mjs</string>
    <string>--sync</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>3600</integer>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/$label.log</string>
</dict>
</plist>
PLIST
plutil -lint "$plist"
if launchctl print "$domain/$label" >/dev/null 2>&1; then launchctl bootout "$domain/$label"; fi
launchctl bootstrap "$domain" "$plist"
