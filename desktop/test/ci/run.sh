#!/bin/bash
# One interface test on a screen of its own (KWin without a display) and a D-Bus of its own.
# bash test/ci/run.sh <test name>      (from desktop/, after npm run sync-app; NODE_PATH must have playwright)
set -u
T=$1; HERE=$(cd "$(dirname "$0")" && pwd); DESK=$(cd "$HERE/../.." && pwd); OUT=${OUT:-$DESK/../ci-out}; mkdir -p "$OUT"
export XDG_RUNTIME_DIR=$(mktemp -d); chmod 700 "$XDG_RUNTIME_DIR"; export HERE DESK OUT T
export PULSE_SERVER=unix:/nonexistent PIPEWIRE_REMOTE=nonexistent ALSA_CONFIG_PATH=$XDG_RUNTIME_DIR/asound.conf
printf 'pcm.!default { type null }\nctl.!default { type null }\n' > "$ALSA_CONFIG_PATH"
# that output swallows a sound at once (1.5 s in 10 ms); with none at all Chromium keeps the time itself, as this test needs
case $T in vnext|media) : > "$ALSA_CONFIG_PATH";; esac
# the wide picture photo.js sends (made here, not kept in the repository)
[ "$T" != photo ] || python3 - "$OUT/../big.png" <<'PY'
import struct, sys, zlib
w, h = 1600, 1000
raw = b''.join(b'\0' + bytes(c for x in range(w) for c in (x * 255 // w, y * 255 // h, (x ^ y) & 255)) for y in range(h))
part = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
open(sys.argv[1], 'wb').write(b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + part(b'IDAT', zlib.compress(raw)) + part(b'IEND', b''))
PY
NS=""; case $T in overlay|iroh|irlink|qrlink|newkey) NS="unshare -rn sh test/overlay-net.sh";; esac; export NS
export LANG=ar_DZ.UTF-8 LC_ALL=ar_DZ.UTF-8 LANGUAGE=ar      # the tests look for the buttons by their Arabic names
cd "$DESK"
timeout -k 5 900 dbus-run-session -- bash -c '
  unset DISPLAY; export ELECTRON_OZONE_PLATFORM_HINT=wayland XDG_SESSION_TYPE=wayland WAYLAND_DISPLAY=$XDG_RUNTIME_DIR/w
  kwin_wayland --virtual --no-lockscreen --no-global-shortcuts --width 3840 --height 2400 --socket "$WAYLAND_DISPLAY" > "$OUT/kwin.log" 2>&1 & K=$!
  for i in $(seq 100); do [ -S "$WAYLAND_DISPLAY" ] && break; sleep .2; done
  python3 "$HERE/notifyd.py" > /dev/null 2>&1 & D=$!
  sleep .5
  $NS node "test/$T.js" "$DESK" "$OUT"; r=$?
  kill -9 $K $D; exit $r' > "$OUT/$T.log" 2>&1 < /dev/null
r=$?
grep -E "^(ok|FAIL|ERR|ALL|[0-9]+ FAILED)|pageerror" "$OUT/$T.log"
[ $r = 0 ] || { echo "---- exit $r"; tail -n 40 "$OUT/$T.log"; }
exit $r
