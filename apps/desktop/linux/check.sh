#!/bin/bash
# Proves on an Ubuntu machine of GitHub's that the Linux packages start as players start them, always with the sandbox on
# (.github/workflows/apps.yml and desktop-release.yml):
#   check.sh <x64|arm64> deb       the installed .deb, with Ubuntu's block on namespaces left on; what the folder says there; removal
#   check.sh <x64|arm64> folder    the plain folder, where namespaces are allowed (most other systems, and the Deck)
#   check.sh x64 steam             the folder inside Valve's container, started as Steam does it, on a desktop and in gaming mode
# Each start is the app's self-test (smoke.js), in two of them with the first seconds of a race. Its line and pictures go to
# $RUNNER_TEMP/smoke-Linux-<name>.*
set -euo pipefail
cd "$(dirname "$0")/.."
arch=$1 what=$2
app="$PWD/out/Billionaire Kart-linux-$arch/billionaire-kart"
case $arch in x64) deb=out/billionaire-kart-linux-amd64.deb ;; *) deb=out/billionaire-kart-linux-arm64.deb ;; esac
block=/proc/sys/kernel/apparmor_restrict_unprivileged_userns
export BK_NO_DIALOG=1 BK_SOFTWARE_GL=1

# Valve's container for native games ("Steam Linux Runtime 3.0 (sniper)"), one fixed release, from Valve's own public server
RUNTIME=https://repo.steampowered.com/steamrt3/images/3.0.20261209.273065/SteamLinuxRuntime_sniper.tar.xz
RUNTIME_SHA=bd338a0cd8eab72b3095fd602831f71ccb0cbdd3277a7205e71cb21c30ec13f1

fail() { echo "::error::$*"; exit 1; }
allow() {
  if [ -e "$block" ] && [ "$(cat "$block")" != "$1" ]; then
    sudo sysctl -q -w kernel.apparmor_restrict_unprivileged_userns="$1"
  fi
}
# Each check temporarily selects the runner's namespace policy. Restore it even on a failed smoke run.
if [ -e "$block" ]; then
  previous=$(cat "$block")
  trap 'allow "$previous"' EXIT
fi

# smoke <name> <command...>: the self-test, through the command given. RACE=1: with a race
smoke() {
  local name=$1 result="$RUNNER_TEMP/smoke-Linux-$1.json" code=0; shift
  rm -f "$result"
  echo "--- $name: $*"
  timeout 400 xvfb-run -a -s '-screen 0 1280x800x24' "$@" --smoke="$result" --smoke-timeout=380 ${RACE:+--smoke-race} || code=$?
  [ -s "$result" ] || fail "$name: no result (exit $code)"
  cat "$result"
  node -e '
    const [file, name, arch, build, race] = process.argv.slice(1);
    const r = JSON.parse(require("fs").readFileSync(file, "utf8"));
    const fail = reason => { console.error("::error::" + name + ": " + reason); process.exit(1); };
    if (!r.ok) fail(r.reason || "failed");
    if (r.os !== "linux" || r.arch !== arch || r.build !== build) fail("expected linux " + arch + " at " + build);
    if (race && !(r.race?.seconds >= 5)) fail("missing race");
  ' "$result" "$name" "$arch" "$(git rev-parse HEAD)" "${RACE-}"
  [ "$code" = 0 ] || fail "$name: exit $code after a passing line"
}

command -v xvfb-run >/dev/null || { sudo apt-get update -q; sudo apt-get install -y -q xvfb; }

case $what in
deb)
  allow 1
  echo "namespaces blocked by AppArmor: $(cat $block 2>/dev/null || echo 'no such setting')"
  dpkg-deb --info "$deb"
  sudo apt-get update -q
  sudo apt-get install -y -q desktop-file-utils "./$deb"
  desktop-file-validate /usr/share/applications/billionaire-kart.desktop
  node -p 'require("./linux-entry").desktopEntry({ exe: "/home/p/My Games/$(x)/billionaire-kart", icon: "/home/p/My Games/icon.png", own: true })' > "$RUNNER_TEMP/billionaire-kart.desktop"
  desktop-file-validate "$RUNNER_TEMP/billionaire-kart.desktop"   # the one a plain folder writes
  [ "$(cat $block 2>/dev/null || echo 0)" = 0 ] || [ -e /etc/apparmor.d/billionaire-kart ] || fail 'the AppArmor profile is not installed'
  RACE=1 smoke deb billionaire-kart
  # the plain folder under the same block: one line that says what to do, and no start without a sandbox
  if [ "$(cat $block 2>/dev/null || echo 0)" = 1 ]; then
    if said=$("$app" --smoke="$RUNNER_TEMP/never.json" 2>&1); then fail 'the folder started although namespaces are blocked'; fi
    echo "$said"
    grep -q 'billionaire-kart.okgodoit.com' <<<"$said" || fail 'the folder did not say what to do'
    [ ! -e "$RUNNER_TEMP/never.json" ] || fail 'the folder ran'
  fi
  sudo apt-get remove -y -q billionaire-kart
  for left in /opt/billionaire-kart /etc/apparmor.d/billionaire-kart /usr/bin/billionaire-kart /usr/share/applications/billionaire-kart.desktop; do
    if [ -e $left ] || [ -L $left ]; then fail "still there after it was removed: $left"; fi
  done
  ;;
folder)
  allow 0
  smoke folder "$app"
  ;;
steam)
  allow 0   # Ubuntu's own profile for Steam allows its container; here it runs without Steam
  dir="$RUNNER_TEMP/steam-runtime"; mkdir -p "$dir"
  curl -fsSL --retry 3 -o "$dir/runtime.tar.xz" "$RUNTIME"
  echo "$RUNTIME_SHA  $dir/runtime.tar.xz" | sha256sum -c -
  tar -xJf "$dir/runtime.tar.xz" -C "$dir"; rm "$dir/runtime.tar.xz"
  enter="$dir/SteamLinuxRuntime_sniper/_v2-entry-point"
  [ -x "$enter" ] || fail "no entry point in Valve's archive: $(ls "$dir"/*)"
  # (--verb=run, not Steam's waitforexitandrun, which first waits for an earlier game to end)
  smoke steam-desktop env SteamAppId=480 SteamGameId=480 SteamClientLaunch=1 XDG_CURRENT_DESKTOP=KDE "$enter" --verb=run -- "$app"
  RACE=1 smoke steam-gaming-mode env SteamAppId=480 SteamGameId=480 SteamClientLaunch=1 SteamDeck=1 SteamGamepadUI=1 XDG_CURRENT_DESKTOP=gamescope "$enter" --verb=run -- "$app"
  ;;
*) fail "what is '$what'?" ;;
esac
