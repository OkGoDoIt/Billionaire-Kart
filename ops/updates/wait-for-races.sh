#!/bin/sh
# Holds back the system's own updates until nobody races online (apt-daily-upgrade.service, races.conf in this folder).
# They can restart nginx, which hangs up on every race after five seconds, so the server's own wait for races does not help.
# Goes on at once when the game's server does not answer, and in any case after BK_WAIT_MINUTES: updates are never skipped.
# Installed as /usr/local/libexec/billionaire-kart-wait-for-races by ops/deploy.sh --setup.
health=${BK_HEALTH:-http://127.0.0.1:5105/healthz} every=${BK_WAIT_EVERY:-10} minutes=${BK_WAIT_MINUTES:-60}
end=$(($(date +%s) + minutes * 60)) told=
while :; do
  racing=$(curl -sf -m 5 "$health" | sed -n 's/.*"racing":\([0-9][0-9]*\).*/\1/p')
  [ "${racing:-0}" -eq 0 ] && exit 0
  [ "$(date +%s)" -ge "$end" ] && { echo "$racing online race(s) still going after $minutes minutes: updating anyway"; exit 0; }
  [ -n "$told" ] || { echo "Waiting for $racing online race(s) to finish, for $minutes minutes at most"; told=1; }
  sleep "$every"
done
