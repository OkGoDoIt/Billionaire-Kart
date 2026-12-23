#!/bin/bash
# Installs the store job on the Mac that signs the apps, or refreshes it after run.sh changed (ops/stores/README.md). The App
# Store part stays switched off in settings.json until somebody turns it on there.
set -euo pipefail
cd "$(dirname "$0")/../.."
. ops/mac/node.sh
base="$HOME/Library/Application Support/Billionaire Kart Store Publisher"
label=com.okgodoit.billionairekart.store-publisher
plist="$HOME/Library/LaunchAgents/$label.plist"
domain="gui/$(id -u)"
umask 077
mkdir -p "$base" "$HOME/Library/LaunchAgents"
if ! test -d "$base/clone/.git"; then git clone -q --no-tags https://github.com/OkGoDoIt/Billionaire-Kart.git "$base/clone"; fi
cp ops/stores/run.sh ops/mac/node.sh "$base/"
if ! test -e "$base/settings.json"; then echo '{ "appStore": false }' > "$base/settings.json"; fi
cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array><string>/usr/bin/caffeinate</string><string>-i</string><string>/bin/bash</string><string>$base/run.sh</string></array>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>900</integer>
  <key>ProcessType</key><string>Background</string>
  <key>EnvironmentVariables</key><dict><key>TMPDIR</key><string>$TMPDIR</string></dict>
  <key>StandardOutPath</key><string>$base/publish.log</string>
  <key>StandardErrorPath</key><string>$base/publish.log</string>
</dict>
</plist>
PLIST
plutil -lint "$plist"
if launchctl print "$domain/$label" >/dev/null 2>&1; then launchctl bootout "$domain/$label"; fi
launchctl bootstrap "$domain" "$plist"
echo "On, every 15 minutes. What it does: $base/publish.log"
