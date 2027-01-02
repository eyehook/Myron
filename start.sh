#!/bin/bash
# Run ./start.sh from Terminal.
set -u

SITE_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
PORT=8080
ADB='/Applications/Meta Quest Developer Hub.app/Contents/Resources/bin/adb'

fail() {
  printf '\n%s\n' "$1" >&2
  if [[ -t 0 ]]; then read -r -p 'Press Return to close… ' unused; fi
  exit 1
}

[[ -f "$SITE_DIR/server.js" ]] || fail "Cannot find Myron at $SITE_DIR."
PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
NODE="$(command -v node || echo '/Applications/ChatGPT.app/Contents/Resources/node')"
[[ -x "$NODE" ]] || fail 'Install Node.js 22 or newer.'
[[ -x "$ADB" ]] || ADB='/Applications/Meta VR Developer Hub.app/Contents/Resources/bin/adb'
if [[ ! -x "$ADB" ]]; then
  ADB="$(command -v adb)" || fail 'Install Meta Quest Developer Hub in Applications or add Android platform-tools to PATH.'
fi
if /usr/sbin/lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  fail 'Port 8080 is in use. Stop CodexTest or the other local server and run this launcher again.'
fi

printf 'Checking your Quest…\n'
DEVICE_LIST="$("$ADB" devices)" || fail 'Could not list ADB devices.'
SERIAL=''
while read -r serial state remainder; do
  [[ "$state" == device ]] || continue
  [[ -z "$SERIAL" ]] || fail 'More than one ADB device is connected. Disconnect the others and try again.'
  SERIAL="$serial"
done <<< "$DEVICE_LIST"
if [[ -z "$SERIAL" ]]; then
  printf '%s\n' "$DEVICE_LIST"
  fail 'Connect and unlock the Quest. If it says unauthorized, accept USB debugging in the headset and try again.'
fi

 "$ADB" -s "$SERIAL" reverse "tcp:$PORT" "tcp:$PORT" || fail 'USB forwarding failed.'
printf 'Open http://localhost:%s/ in Meta Quest Browser and choose Enter VR. Keep this window open. Control-C stops Myron.\n' "$PORT"
PORT="$PORT" exec "$NODE" "$SITE_DIR/server.js"
