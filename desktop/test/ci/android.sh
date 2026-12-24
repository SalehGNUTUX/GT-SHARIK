#!/bin/bash
# The phone app on an emulator: after a change of network a contact reaches it again (iroh, over the real internet), and
# the call's voice stays where the person chose when the page opens the microphone.
# bash desktop/test/ci/android.sh <apk (debug, global, x86_64)> <label>
set -u
APK=$1; L=$2; P=io.github.salehgnutux.sharik; HERE=$(cd "$(dirname "$0")" && pwd); OUT=${OUT:-$PWD/ci-out}; mkdir -p "$OUT"; fails=0
js(){ timeout 60 python3 -I "$HERE/cdp.py" "$1"; }
check(){ if [ "$2" = 1 ]; then echo "ok   [$L] $1"; else echo "FAIL [$L] $1 — ${3:-}"; fails=$((fails+1)); fi; }
# the network in use, "none" without one; net <a pattern>: waits until it is like that
now_on(){ adb shell dumpsys connectivity | tr -d '\r' | sed -n 's/^Active default network: //p' | head -1; }
net(){ local i n; for i in $(seq 90); do n=$(now_on); [[ $n =~ ^($1)$ && $n != "${2:-}" ]] && { echo "     network: $n"; return; }; sleep 1; done; echo "     network: still $n"; }
adb uninstall $P > /dev/null 2>&1
adb shell svc wifi enable; adb shell svc data enable
adb install -r -g "$APK" | tail -1
open_app(){
adb shell am start -n $P/.MainActivity > /dev/null
ok=0; for i in $(seq 60); do pid=$(adb shell pidof $P | tr -d '\r'); [ -n "$pid" ] && adb forward tcp:9333 localabstract:webview_devtools_remote_$pid > /dev/null
  [ "$(js '!!(window.__sharik && window.__sharik.core && window.__sharik.core.info)' 2>/dev/null)" = true ] && ok=1 && break; sleep 2; done
}
open_app
check "the app starts" $ok; [ $ok = 1 ] || { adb logcat -d | tail -100; exit 1; }

# ---- 2.4.6 (this version's apk only): the camera panel's latest photos and videos, the app's own player, the folder
if [ "$L" = new ]; then
  adb exec-out screencap -p > "$OUT/open-$L.png" 2>/dev/null
  python3 - "$OUT/g.png" <<'PY'
import struct, sys, zlib
w, h = 64, 48
raw = b''.join(b'\0' + bytes(c for x in range(w) for c in (x * 4, y * 5, 128)) for y in range(h))
part = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
open(sys.argv[1], 'wb').write(b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + part(b'IDAT', zlib.compress(raw)) + part(b'IEND', b''))
PY
  adb push "$OUT/g.png" /sdcard/Pictures/sharik-test.png > /dev/null
  adb shell content call --uri content://media/ --method scan_volume --arg external_primary > /dev/null 2>&1
  adb shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/sharik-test.png > /dev/null 2>&1; sleep 3
  G=$(js "sharikNative.gallery.recent(20).then(r=>JSON.stringify({a:r.access,n:r.items.length,it:r.items.find(x=>x.name==='sharik-test.png')||null}))")
  echo "     gallery: $G"
  check "the latest photos are listed, with Android's permission" $([[ $G == *'\"a\":\"all\"'* && $G == *sharik-test.png* ]] && echo 1 || echo 0) "$G"
  R=$(js "(async()=>{const r=await sharikNative.gallery.recent(20), it=r.items.find(x=>x.name==='sharik-test.png'); if(!it) return 'none';
    const th=await fetch(sharikNative.gallery.thumb(it.t)); const ty=th.headers.get('content-type'); const tb=(await th.arrayBuffer()).byteLength;
    const pc=new Uint8Array(await (await fetch(sharikNative.gallery.url(it.t,0,it.size))).arrayBuffer());
    const bad=await fetch('/gallery/'+'0'.repeat(32)).then(x=>x.status);
    return [th.status,ty,tb>100,pc.length===it.size,pc[1]===80&&pc[2]===78&&pc[3]===71,bad].join(' ')})()")
  echo "     thumb and file: $R"
  check "a small picture and the whole file come from the panel's token" $([[ $R == '"200 image/jpeg true true true 404"' ]] && echo 1 || echo 0) "$R"
  # a video received by the app (made here by the page), played by the app's own player with the phone's decoders
  V=$(js "(async()=>{const c=document.createElement('canvas');c.width=160;c.height=120;const g=c.getContext('2d');const st=c.captureStream(15);
    const rec=new MediaRecorder(st,{mimeType:'video/webm;codecs=vp8'});const parts=[];rec.ondataavailable=e=>parts.push(e.data);rec.start();
    let i=0;const tm=setInterval(()=>{g.fillStyle='hsl('+(i++*20)+',80%,50%)';g.fillRect(0,0,160,120)},60);await new Promise(r=>setTimeout(r,1500));clearInterval(tm);
    await new Promise(r=>{rec.onstop=r;rec.stop()});const b=new Uint8Array(await new Blob(parts).arrayBuffer());
    const f=sharikNative.files;const hd=await f.open('sharik-test.webm',b.length);let s='';for(let k=0;k<b.length;k+=30000){await f.write(hd,b.subarray(k,k+30000))}
    const uri=await f.commit(hd);const m=await f.media(uri);window.__testMedia=m&&m.url;return m?m.url:'none'})()")
  echo "     received video: $V"
  P1=$(js "sharikNative.files.play(window.__testMedia,'sharik-test.webm')"); sleep 3
  TOP=$(adb shell dumpsys activity activities | tr -d '\r' | grep -E "topResumedActivity|mResumedActivity" | head -2)
  echo "     $TOP"
  check "the app's own player opens for a file of the app" $([[ $P1 == true && $TOP == *PlayerActivity* ]] && echo 1 || echo 0) "$P1 $TOP"
  adb exec-out screencap -p > "$OUT/player-$L.png" 2>/dev/null
  adb shell input keyevent KEYCODE_BACK; sleep 2
  P2=$(js "sharikNative.files.play('/__media/'+'0'.repeat(24),'x')")
  check "…and for nothing else" $([ "$P2" = false ] && echo 1 || echo 0) "$P2"
  # "open the folder": the app's folder itself in the files app
  js "sharikNative.files.show('').then(()=>1)" > /dev/null; sleep 4
  TOP=$(adb shell dumpsys activity activities | tr -d '\r' | grep -E "topResumedActivity|mResumedActivity" | head -2)
  echo "     $TOP"
  adb exec-out screencap -p > "$OUT/folder-$L.png" 2>/dev/null
  adb logcat -d | grep -E "Sharik *: folder|START u0|ActivityTaskManager.*(documentsui|Exception)" | tail -12 | sed 's/^/       /'
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; UI=$(adb shell cat /sdcard/ui.xml 2>/dev/null)
  check "open the folder: the app's folder itself in the files app" $([[ $TOP != *ViewDownloadsActivity* && $UI == *GT-SHARIK* ]] && echo 1 || echo 0) "$TOP"
  adb shell am start -n $P/.MainActivity > /dev/null; sleep 3
  # ---- 2.4.7: a video without a picture yet (the camera as it starts) shows no grey frame with a play sign
  js "(()=>{const v=document.createElement('video');v.id='__pv';v.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;background:#000';document.body.append(v);return 1})()" > /dev/null; sleep 1
  adb exec-out screencap -p > "$OUT/poster-$L.png" 2>/dev/null
  js "document.getElementById('__pv').remove()" > /dev/null
  PV=$(python3 - "$OUT/poster-$L.png" <<'PY'
import struct, sys, zlib
d = open(sys.argv[1], 'rb').read(); i = 8; idat = b''; w = h = 0
while i < len(d):
    n, t = struct.unpack('>I4s', d[i:i + 8]); c = d[i + 8:i + 8 + n]; i += 12 + n
    if t == b'IHDR': w, h, bd, ct = struct.unpack('>IIBB', c[:10]); bpp = {6: 4, 2: 3}[ct]
    elif t == b'IDAT': idat += c
raw = zlib.decompress(idat); st = w * bpp; prev = bytearray(st); rows = []
for y in range(h):
    f = raw[y * (st + 1)]; line = bytearray(raw[y * (st + 1) + 1:(y + 1) * (st + 1)])
    for x in range(st):
        a = line[x - bpp] if x >= bpp else 0; b = prev[x]; cc = prev[x - bpp] if x >= bpp else 0
        if f == 1: line[x] = (line[x] + a) & 255
        elif f == 2: line[x] = (line[x] + b) & 255
        elif f == 3: line[x] = (line[x] + (a + b) // 2) & 255
        elif f == 4:
            p = a + b - cc; pa, pb, pc = abs(p - a), abs(p - b), abs(p - cc)
            line[x] = (line[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else cc)) & 255
    rows.append(line); prev = line
# the middle of the screen, where the poster's play sign would be: grey or white points counted
grey = sum(1 for y in range(h * 2 // 5, h * 3 // 5, 4) for x in range(w * 2 // 5, w * 3 // 5, 4) if min(rows[y][x * bpp:x * bpp + 3]) > 60)
print(grey)
PY
)
  check "a video with no picture yet: no grey frame (default poster clear)" $([ "${PV:-999}" -lt 5 ] && echo 1 || echo 0) "$PV light points"
  # ---- 2.4.8: the camera panel with many photos: a finger drags it up (it follows), the full list scrolls, down again
  for k in $(seq 1 45); do adb shell cp /sdcard/Pictures/sharik-test.png /sdcard/Pictures/sharik-t$k.png; done
  adb shell content call --uri content://media/ --method scan_volume --arg external_primary > /dev/null 2>&1; sleep 4
  js "window.__sharik.camSheet('test'); 1" > /dev/null
  for i in $(seq 20); do n=$(js "document.querySelectorAll('#msgrid .mscell').length"); [ "${n:-0}" -ge 30 ] && break; sleep 1; done
  echo "     panel cells: $n"
  # screen points of the panel (CSS pixels times the screen's ratio)
  read PX PY <<<"$(js "(()=>{const r=document.querySelector('#msheet .mspanel').getBoundingClientRect(),d=devicePixelRatio;return Math.round((r.left+r.width/2)*d)+' '+Math.round((r.top+r.height*0.6)*d)})()" | tr -d '"')"
  SH=$(adb shell wm size | tr -d '\r' | sed 's/.*x//' | tail -1)
  adb shell input swipe $PX $PY $PX $((SH/5)) 600; sleep 1
  F1=$(js "!!document.querySelector('#msheet.full')")
  check "a finger dragging the panel up shows all the photos" $([ "$F1" = true ] && echo 1 || echo 0) "$F1"
  adb exec-out screencap -p > "$OUT/panel-full-$L.png" 2>/dev/null
  # 2.4.9: in the full list every photo keeps its square and none lies over another (they were squashed and stacked)
  SQ=$(js "(()=>{const c=[...document.querySelectorAll('#msgrid .mscell')].slice(0,12).map(e=>e.getBoundingClientRect());if(c.length<6)return 'few';for(const r of c)if(Math.abs(r.width-r.height)>2)return 'notsquare '+Math.round(r.width)+'x'+Math.round(r.height);for(let i=0;i<c.length;i++)for(let j=i+1;j<c.length;j++){const a=c[i],b=c[j];if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)return 'overlap '+i+' '+j}return 'ok'})()" | tr -d '"')
  check "the full list: square photos, none over another" $([ "$SQ" = ok ] && echo 1 || echo 0) "$SQ"
  adb shell input swipe $PX $((SH*3/4)) $PX $((SH/4)) 400; sleep 1
  ST=$(js "Math.round(document.querySelector('#msgrid').scrollTop)")
  check "the full list scrolls to more photos" $([ "${ST:-0}" -gt 50 ] && echo 1 || echo 0) "scrollTop $ST"
  js "document.querySelector('#msgrid').scrollTop=0; 1" > /dev/null; sleep 0.5
  read GX GY <<<"$(js "(()=>{const r=document.querySelector('#msgrid').getBoundingClientRect(),d=devicePixelRatio;return Math.round((r.left+r.width/2)*d)+' '+Math.round((r.top+20)*d)})()" | tr -d '"')"
  adb shell input swipe $GX $GY $GX $((GY+SH/3)) 500; sleep 1
  F2=$(js "!!document.querySelector('#msheet.full')")
  check "dragging down from the top gives the camera back" $([ "$F2" = false ] && echo 1 || echo 0) "$F2"
  js "document.querySelector('#msclose').click(); 1" > /dev/null
fi
for i in $(seq 60); do adb shell dumpsys wifi | grep -q "mWifiInfo.*COMPLETED" && break; sleep 1; done; net "[0-9]+"
js "window.__net=0; sharikNative.net.onNetChange && sharikNative.net.onNetChange(()=>{window.__net++}); 1" > /dev/null
KEY=$(js "(async()=>{const c=__sharik.core; return c.iroh || await c.setIroh(true)})()" | tr -d '"'); echo "phone key ${KEY:0:8}…"
check "iroh is on" $([ ${#KEY} = 64 ] && echo 1 || echo 0) "$KEY"
node "$HERE/dial.js" key > "$OUT/peer.key"; PEER=$(cat "$OUT/peer.key.pub" 2>/dev/null || node "$HERE/dial.js" pub "$OUT/peer.key")
js "sharikNative.net.irohAllow(['$PEER'],0).then(()=>1)" > /dev/null
dial(){ node "$HERE/dial.js" dial "$OUT/peer.key" "$KEY" "$1"; }
r=$(dial 90); check "a contact reaches the phone on Wi-Fi" $([[ $r == reached* ]] && echo 1 || echo 0) "$r"; echo "     $r"
W=$(now_on); adb shell svc wifi disable; net "[0-9]+" "$W"
r=$(dial 90); echo "     mobile data: $r"; check "…and again after moving to mobile data" $([[ $r == reached* ]] && echo 1 || echo 0) "$r"
W=$(now_on); adb shell svc wifi enable; net "[0-9]+" "$W"
r=$(dial 90); echo "     back on Wi-Fi: $r"; check "…and back on Wi-Fi" $([[ $r == reached* ]] && echo 1 || echo 0) "$r"
for i in $(seq 40); do [ "$L" != new ] || [ "$(js 'window.__net')" -ge 2 ] && break; sleep 1; done
echo "     the page was told $(js 'window.__net') time(s); same key: $(js "sharikNative.net.iroh().then(r=>r.id==='$KEY')")"
[ "$L" = new ] && check "the page was told of both moves" $([ "$(js 'window.__net')" -ge 2 ] && echo 1 || echo 0)

# ---- no network for some minutes, then mobile data
adb shell svc wifi disable; adb shell svc data disable; net none; sleep 240
adb shell svc data enable; net "[0-9]+"
r=$(dial 180); echo "     after 4 minutes without a network: $r"; check "reached after some minutes without a network" $([[ $r == reached* ]] && echo 1 || echo 0) "$r"

# ---- the app opened where there is no network, which comes later
adb shell svc data disable; net none; adb shell am force-stop $P
open_app; check "the app starts without a network" $ok
js "sharikNative.net.irohAllow(['$PEER'],0).then(()=>1)" > /dev/null
echo "     iroh without a network: $(js "sharikNative.net.iroh().then(r=>r.on+' '+(r.id==='$KEY'))")"
adb shell svc data enable; net "[0-9]+"
r=$(dial 180); echo "     opened without a network: $r"; check "reached when opened without a network" $([[ $r == reached* ]] && echo 1 || echo 0) "$r"
adb shell svc wifi enable

# ---- where the voice comes out
route(){ adb shell dumpsys audio | tr -d '\r' | grep -iE "mode *[:=]|communication ?device|mActiveCommunicationDevice|speakerphone|preferredCommunicationDevice" | head -14 | sed 's/^/       /'; }
js "sharikNative.callAudio(true,false); 1" > /dev/null; sleep 1; echo "     chosen: earpiece"; route
js "navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true}}).then(s=>{window.__s=s; return s.getAudioTracks()[0].label},e=>'ERR '+e.name)"; sleep 5; echo "     microphone open:"; route | tee "$OUT/route-$L.txt"
js "sharikNative.callAudio(true,true); 1" > /dev/null; sleep 2; echo "     speaker on:"; route
js "window.__s && window.__s.getTracks().forEach(t=>t.stop()); sharikNative.callAudio(false,false); 1" > /dev/null; sleep 2; echo "     call over:"; route
adb logcat -d | grep -E "AndroidRuntime|FATAL" | head -20
check "no crash" $(adb logcat -d | grep -q "FATAL EXCEPTION" && echo 0 || echo 1)
echo "[$L] $fails failed"; exit $((fails > 0))
