# A network of its own for test/overlay.js (run under: unshare -rn sh test/overlay-net.sh <command…>):
# only loopback and a dummy "tailscale0" with addresses of the virtual networks; no way out to any real network.
set -e
ip link set lo up
ip link add tailscale0 type dummy
ip addr add 100.64.0.1/32 dev tailscale0
ip addr add 100.64.0.2/32 dev tailscale0
ip addr add 200:1::1/128 dev tailscale0
ip link set tailscale0 up
exec "$@"
