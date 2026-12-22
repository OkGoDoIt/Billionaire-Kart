#!/bin/bash
# Install from this checkout on the Mac that uploads builds. Re-run after collector changes.
set -euo pipefail
cd "$(dirname "$0")/.."
label=com.okgodoit.billionaire-kart.testflight
dir="$HOME/Library/Application Support/Billionaire Kart/TestFlight"
plist="$HOME/Library/LaunchAgents/$label.plist"
domain="gui/$(id -u)"
# Homebrew's plain node can stop starting when one of its libraries is upgraded, so try each one first. node@22 keeps its path.
# A Node without import.meta.main would end without an error and count nothing.
runs() { "$1" --input-type=module -e 'process.exit(import.meta.main ? 0 : 1)'; }
node=
while IFS= read -r candidate; do
  if (runs "$candidate") >/dev/null 2>&1; then node=$candidate; break; fi
done < <(echo "${HOMEBREW_PREFIX:-/opt/homebrew}/opt/node@22/bin/node"; type -ap node)
if [ -z "$node" ]; then
  echo "No Node here starts and can run the collector, so nothing was installed. Run brew install node@22, then this again." >&2
  exit 1
fi
echo "The hourly job runs $node ($("$node" --version))"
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
    <string>$node</string>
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
