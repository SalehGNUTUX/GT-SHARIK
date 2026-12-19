#!/bin/bash
# The phone app on an emulator: after a change of network a contact reaches it again (iroh, over the real internet), and
# the call's voice stays where the person chose when the page opens the microphone.
# bash desktop/test/ci/android.sh <apk (debug, global, x86_64)> <label>
set -u
APK=$1; L=$2; P=io.github.salehgnutux.sharik; HERE=$(cd "$(dirname "$0")" && pwd); OUT=${OUT:-$PWD/ci-out}; mkdir -p "$OUT"; fails=0
js(){ timeout 60 python3 -I "$HERE/cdp.py" "$1"; }
check(){ if [ "$2" = 1 ]; then echo "ok   [$L] $1"; else echo "FAIL [$L] $1 — ${3:-}"; fails=$((fails+1)); fi; }
adb uninstall $P > /dev/null 2>&1
adb shell svc wifi enable; adb shell svc data enable
adb install -r -g "$APK" | tail -1
adb shell am start -n $P/.MainActivity > /dev/null
ok=0; for i in $(seq 60); do pid=$(adb shell pidof $P | tr -d '\r'); [ -n "$pid" ] && adb forward tcp:9333 localabstract:webview_devtools_remote_$pid > /dev/null
  [ "$(js '!!(window.__sharik && window.__sharik.core && window.__sharik.core.info)' 2>/dev/null)" = true ] && ok=1 && break; sleep 2; done
check "the app starts" $ok; [ $ok = 1 ] || { adb logcat -d | tail -100; exit 1; }
js "window.__net=0; sharikNative.net.onNetChange && sharikNative.net.onNetChange(()=>{window.__net++}); 1" > /dev/null
KEY=$(js "(async()=>{const c=__sharik.core; return c.iroh || await c.setIroh(true)})()" | tr -d '"'); echo "phone key ${KEY:0:8}…"
check "iroh is on" $([ ${#KEY} = 64 ] && echo 1 || echo 0) "$KEY"
node "$HERE/dial.js" key > "$OUT/peer.key"; PEER=$(cat "$OUT/peer.key.pub" 2>/dev/null || node "$HERE/dial.js" pub "$OUT/peer.key")
js "sharikNative.net.irohAllow(['$PEER'],0).then(()=>1)" > /dev/null
dial(){ node "$HERE/dial.js" dial "$OUT/peer.key" "$KEY" "$1"; }
r=$(dial 90); check "a contact reaches the phone on Wi-Fi" $([[ $r == reached* ]] && echo 1 || echo 0) "$r"; echo "     $r"
adb shell svc wifi disable; sleep 12; adb shell dumpsys connectivity | grep -m1 "Active default network"
r=$(dial 90); echo "     mobile data: $r"; check "…and again after moving to mobile data" $([[ $r == reached* ]] && echo 1 || echo 0) "$r"
adb shell svc wifi enable; sleep 20; adb shell dumpsys connectivity | grep -m1 "Active default network"
r=$(dial 90); echo "     back on Wi-Fi: $r"; check "…and back on Wi-Fi" $([[ $r == reached* ]] && echo 1 || echo 0) "$r"
echo "     the page was told $(js 'window.__net') time(s); same key: $(js "sharikNative.net.iroh().then(r=>r.id==='$KEY')")"
[ "$L" = new ] && check "the page was told of both moves" $([ "$(js 'window.__net')" -ge 2 ] && echo 1 || echo 0)

# ---- where the voice comes out
route(){ adb shell dumpsys audio | tr -d '\r' | grep -iE "mode *[:=]|communication ?device|mActiveCommunicationDevice|speakerphone|preferredCommunicationDevice" | head -14 | sed 's/^/       /'; }
js "sharikNative.callAudio(true,false); 1" > /dev/null; sleep 1; echo "     chosen: earpiece"; route
js "navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true}}).then(s=>{window.__s=s; return s.getAudioTracks()[0].label},e=>'ERR '+e.name)"; sleep 5; echo "     microphone open:"; route | tee "$OUT/route-$L.txt"
js "sharikNative.callAudio(true,true); 1" > /dev/null; sleep 2; echo "     speaker on:"; route
js "window.__s && window.__s.getTracks().forEach(t=>t.stop()); sharikNative.callAudio(false,false); 1" > /dev/null; sleep 2; echo "     call over:"; route
adb logcat -d | grep -E "AndroidRuntime|FATAL" | head -20
check "no crash" $(adb logcat -d | grep -q "FATAL EXCEPTION" && echo 0 || echo 1)
echo "[$L] $fails failed"; exit $((fails > 0))
