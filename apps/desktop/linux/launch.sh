#!/bin/sh
# Starts Billionaire Kart on Linux. Installed as "billionaire-kart", beside the program itself, "billionaire-kart.bin"
# (scripts/package.mjs). What it settles has to be settled before the program starts:
#   - Started by Steam: Steam loads its overlay into every program it starts. The overlay cannot draw in this one, and in
#     Chromium's sandboxed helpers it is a known cause of starts that never end, so it is left out.
#   - X11 under Steam, as Valve advises, and wherever the session says Wayland with no Wayland screen to be found.
#   - Gaming mode: no input method of the desktop's, which would call Steam's keyboard up again and again.
#   - No way to start Chromium's sandbox (Ubuntu 24.04 and later, from a plain folder): one line that says what to do.
#     The sandbox is never switched off: the game goes online.
# POSIX sh. Tested by test/launch.test.js with a stand-in program.

self=$(readlink -f "$0") || self=$0
here=$(dirname "$self")
app=$here/billionaire-kart.bin

steam=; gaming=
[ -z "${SteamAppId-}${SteamGameId-}" ] || steam=1
case ":${XDG_CURRENT_DESKTOP-}:" in *:gamescope:*) gaming=1 ;; esac
[ "${SteamGamepadUI-}" != 1 ] || gaming=1
# Match form.js when there is no named desktop. A Deck running KDE stays windowed.
case "${XDG_CURRENT_DESKTOP-}" in *[!:]*) ;; *) [ "${SteamDeck-}" != 1 ] || gaming=1 ;; esac

if [ -n "$steam$gaming" ] && [ -n "${LD_PRELOAD-}" ]; then
  kept=
  set -f   # the list is split at spaces and colons, as the system's loader does
  for lib in $(printf '%s' "$LD_PRELOAD" | tr ':' ' '); do
    case $lib in *gameoverlayrenderer.so) ;; *) kept=${kept:+$kept:}$lib ;; esac
  done
  set +f
  if [ -n "$kept" ]; then LD_PRELOAD=$kept; export LD_PRELOAD; else unset LD_PRELOAD; fi
fi

[ -z "$gaming" ] || { GTK_IM_MODULE=None; export GTK_IM_MODULE; }

if [ -n "${DISPLAY-}" ]; then
  if [ -n "$steam$gaming" ] || { [ "${XDG_SESSION_TYPE-}" = wayland ] && [ -z "${WAYLAND_DISPLAY-}" ]; }; then
    set -- --ozone-platform=x11 "$@"
  fi
fi

# A switch that players add by habit to games like this one. The app would not start with it.
for arg do
  shift
  [ "$arg" = --no-sandbox ] || set -- "$@" "$arg"
done

# Can the sandbox start? Through its setuid helper, through the installed AppArmor profile (which covers the program and
# not this test), or with a user namespace of its own. Only a clear refusal counts: a test that cannot be made is no answer.
sandbox() {
  [ -u "$here/chrome-sandbox" ] && return 0
  [ "$here" = /opt/billionaire-kart ] && [ -e /etc/apparmor.d/billionaire-kart ] && return 0
  command -v unshare >/dev/null 2>&1 || return 0
  why=$(LC_ALL=C unshare --user --map-root-user true 2>&1) && return 0
  case $why in *"not permitted"*|*"ermission denied"*|*"No space left"*) return 1 ;; esac
  return 0
}

if ! sandbox; then
  say="Billionaire Kart can’t start from this folder. Play in your browser at https://billionaire-kart.okgodoit.com/play"
  lang=${LC_ALL:-${LC_MESSAGES:-${LANG:-en}}}
  case "$lang" in
    zh_TW*|zh_HK*|zh_MO*|zh_Hant*|zh-TW*|zh-HK*|zh-MO*|zh-Hant*) lang=zh-Hant ;;
    zh*) lang=zh-Hans ;;
    pt*) lang=pt-BR ;;
    *) lang=${lang%%[._@-]*} ;;
  esac
  case "$lang" in
    [a-z][a-z]|zh-Hant|zh-Hans|pt-BR)
      file=$here/resources/launch-$lang.txt
      if [ -r "$file" ] && IFS= read -r message < "$file" && [ -n "$message" ]; then say=$message; fi ;;
  esac
  echo "$say" >&2
  if [ -n "${BK_NO_DIALOG-}" ]; then :   # automated checks
  elif command -v zenity >/dev/null 2>&1; then zenity --error --no-markup --title="Billionaire Kart" --text="$say" >/dev/null 2>&1
  elif command -v kdialog >/dev/null 2>&1; then kdialog --title "Billionaire Kart" --error "$say" >/dev/null 2>&1
  elif command -v notify-send >/dev/null 2>&1; then notify-send "Billionaire Kart" "$say" >/dev/null 2>&1
  fi
  exit 1
fi

exec "$app" "$@"
