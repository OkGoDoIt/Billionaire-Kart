#!/bin/bash
# Initial publication seeds published.json and builds/<build>/release. Enable after verifying that baseline.
set -euo pipefail
base="$HOME/Library/Application Support/Billionaire Kart Mac Publisher"
label=com.okgodoit.billionairekart.mac-publisher
file="$HOME/Library/LaunchAgents/$label.plist"
test -s "$base/published.json"
test -s "$base/tools/ops/mac/watch.mjs"
test -x "$base/python/bin/dmgbuild"
test -x /opt/homebrew/opt/node@22/bin/node
mkdir -p "$HOME/Library/LaunchAgents"
python3 - "$base" "$file" "$label" <<'PY'
from pathlib import Path
import os,plistlib,sys,json
base=Path(sys.argv[1])
binary='/opt/homebrew/opt/node@22/bin/node'
desktop=base/'tools/apps/desktop'
version=json.loads((desktop/'package.json').read_text())['devDependencies']['electron']
cache=next((p.parent for p in (Path.home()/'Library/Caches/electron').glob('*/electron-v'+version+'-darwin-arm64.zip')
            if (p.parent/('electron-v'+version+'-darwin-x64.zip')).exists()),None)
env={'TMPDIR':os.environ['TMPDIR'],'PATH':'/opt/homebrew/opt/node@22/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin','GIT_TERMINAL_PROMPT':'0'}
if cache: env['BK_ELECTRON_ZIP_DIR']=str(cache)
config=dict(Label=sys.argv[3],ProgramArguments=[binary,str(base/'tools/ops/mac/watch.mjs')],WorkingDirectory=str(base/'tools'),
            RunAtLoad=True,StartInterval=120,ProcessType='Background',EnvironmentVariables=env,
            StandardOutPath=str(base/'publish.log'),StandardErrorPath=str(base/'error.log'))
Path(sys.argv[2]).write_bytes(plistlib.dumps(config))
PY
plutil -lint "$file"
launchctl bootstrap "gui/$(id -u)" "$file"
