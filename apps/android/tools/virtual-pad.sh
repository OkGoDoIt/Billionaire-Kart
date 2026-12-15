#!/bin/sh
# A virtual controller with rumble on an emulator (or a rooted test device), for checking controllers without one:
# Android's own `uinput` shell tool registers an Xbox One S style pad (vendor 045e, product 02ea, A/B/X/Y,
# shoulders, sticks, triggers, hat, and an FF_RUMBLE motor), so the system, the app's Pads.kt, and the WebView's
# Gamepad API all see a real input device. It lives while this script runs.
#
# usage: apps/android/tools/virtual-pad.sh <adb serial> <command file>
#   then, from another shell, append one JSON line per action to <command file>:
#   A down:  {"id":1,"command":"inject","events":[1,304,1,0,0,0]}     (EV_KEY BTN_A 1, EV_SYN)
#   A up:    {"id":1,"command":"inject","events":[1,304,0,0,0,0]}
#   stick:   {"id":1,"command":"inject","events":[3,0,30000,0,0,0]}   (EV_ABS ABS_X)
# The tool prints {"reason":"vibrating","id":1,"status":1} when the pad's motor starts and status 0 when it stops,
# but over adb its output is buffered and may arrive late or not at all; for timings, poll the motor on the device:
#   adb shell 'while :; do echo $(date +%T.%N | cut -c1-12) $(dumpsys input | grep -m1 Vibrating:); done'
# Stop the script (Ctrl-C, or kill its tail) to unplug the pad.
set -e
serial=${1:?adb serial, e.g. emulator-5560}
file=${2:?a command file to append actions to}
adb=${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}/platform-tools/adb
cat > "$file" <<'JSON'
{"id":1,"command":"register","name":"Xbox Wireless Controller","vid":1118,"pid":746,"bus":"usb","configuration":[{"type":100,"data":[1,3,21]},{"type":101,"data":[304,305,307,308,310,311,314,315,316,317,318]},{"type":103,"data":[0,1,2,3,4,5,16,17]},{"type":107,"data":[80]}],"ff_effects_max":1,"abs_info":[{"code":0,"info":{"value":0,"minimum":-32768,"maximum":32767,"fuzz":16,"flat":128,"resolution":0}},{"code":1,"info":{"value":0,"minimum":-32768,"maximum":32767,"fuzz":16,"flat":128,"resolution":0}},{"code":3,"info":{"value":0,"minimum":-32768,"maximum":32767,"fuzz":16,"flat":128,"resolution":0}},{"code":4,"info":{"value":0,"minimum":-32768,"maximum":32767,"fuzz":16,"flat":128,"resolution":0}},{"code":2,"info":{"value":0,"minimum":0,"maximum":1023,"fuzz":0,"flat":0,"resolution":0}},{"code":5,"info":{"value":0,"minimum":0,"maximum":1023,"fuzz":0,"flat":0,"resolution":0}},{"code":16,"info":{"value":0,"minimum":-1,"maximum":1,"fuzz":0,"flat":0,"resolution":0}},{"code":17,"info":{"value":0,"minimum":-1,"maximum":1,"fuzz":0,"flat":0,"resolution":0}}]}
JSON
tail -n +1 -f "$file" | "$adb" -s "$serial" shell uinput -
