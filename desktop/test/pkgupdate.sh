#!/bin/bash
# 2.4.6: the Linux update, on a real Debian/Ubuntu system (needs sudo; run by CI, never on a person's computer).
# A package whose setup was cut off half way (as a 15-minute limit once did) must not stop the next update: the
# updater's own command (pkgCmd in updater.js, run here with sudo in place of pkexec) finishes it and installs the new one.
# A file name with a space and a ";" stays a name, never a command.
set -u
cd "$(dirname "$0")/.."
W=$(mktemp -d); fails=0
check() { if [ "$2" = 0 ]; then echo "ok   $1"; else echo "FAIL $1 ${3:-}"; fails=$((fails+1)); fi; }
mk() {   # mk <version> <dir>: a tiny package; its setup waits while /tmp/pkgtest-slow exists
  local d="$W/src-$1"; mkdir -p "$d/DEBIAN" "$d/opt/sharik-pkgtest"
  echo "$1" > "$d/opt/sharik-pkgtest/version"
  printf 'Package: sharik-pkgtest\nVersion: %s\nArchitecture: all\nMaintainer: test <t@t>\nDescription: test\n' "$1" > "$d/DEBIAN/control"
  printf '#!/bin/sh\nwhile [ -e /tmp/pkgtest-slow ]; do sleep 1; done\nexit 0\n' > "$d/DEBIAN/postinst"; chmod 755 "$d/DEBIAN/postinst"
  mkdir -p "$2"; dpkg-deb -b --root-owner-group "$d" "$2/sharik-pkgtest_$1_all.deb" >/dev/null
}
state() { dpkg-query -W -f='${db:Status-Abbrev}${Version}' sharik-pkgtest 2>/dev/null | tr -d ' '; }
mk 1.0 "$W"; mk 2.0 "$W/a b;c"
NEW="$W/a b;c/sharik-pkgtest_2.0_all.deb"

# version 1, its setup cut off as the old limit did
sudo touch /tmp/pkgtest-slow
sudo dpkg -i "$W/sharik-pkgtest_1.0_all.deb" >/dev/null 2>&1 &
for i in $(seq 60); do pgrep -f "sharik-pkgtest.postinst" >/dev/null && break; sleep 1; done
sudo pkill -9 -x dpkg; sudo pkill -9 -f "sharik-pkgtest.postinst"; sudo rm -f /tmp/pkgtest-slow; wait 2>/dev/null
st=$(state); echo "after the cut: $st"
[ "${st:1:1}" = F ] || [ "${st:1:1}" = U ]; check "the setup was left half done, as on the reported computer" $? "$st"

# the old command fails in that state (this is the reported "install failed")
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y "$NEW" >"$W/old.log" 2>&1; r=$?
[ $r != 0 ]; check "apt-get alone refuses (dpkg was interrupted)" $? "exit $r"

# the updater's command
mapfile -t CMD < <(node -e 'const {pkgCmd}=require("./updater.js"); console.log(pkgCmd("deb", false, process.argv[1]).join("\n"))' "$NEW")
sudo "${CMD[@]}" >"$W/new.log" 2>&1; r=$?
check "the updater's command finishes the old setup and installs the new version" $r "$(tail -3 "$W/new.log")"
st=$(state); [ "$st" = "ii2.0" ]; check "installed and set up: 2.0" $? "$st"
[ "$(cat /opt/sharik-pkgtest/version 2>/dev/null)" = 2.0 ]; check "the new files are in place" $?
[ ! -e "$W/a b" ] && [ ! -e c ]; check "the file name stayed a name" $?

# the same version again (the other edition): --reinstall
mapfile -t CMD < <(node -e 'const {pkgCmd}=require("./updater.js"); console.log(pkgCmd("deb", true, process.argv[1]).join("\n"))' "$NEW")
sudo "${CMD[@]}" >"$W/re.log" 2>&1; check "the same version is put in again" $? "$(tail -3 "$W/re.log")"

# updater.js waits for the package manager however long it takes (no time limit in the call)
! grep -n "execFile('pkexec'" updater.js | grep -q timeout; check "no time limit on the package manager" $?

sudo dpkg -P sharik-pkgtest >/dev/null 2>&1; rm -rf "$W"
[ $fails = 0 ] && echo "ALL OK" || { echo "$fails FAILED"; exit 1; }
