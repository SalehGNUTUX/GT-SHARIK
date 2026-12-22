// Raw network services for the interface: LAN discovery (UDP multicast), a TCP listener, outgoing TCP
// connections. No protocol and no crypto here: everything that matters is done (and checked) in app/js.
'use strict';
const dgram = require('dgram');
const net = require('net');
const os = require('os');
const fs = require('fs');
const tls = require('tls');

const GROUP = '239.255.77.77';
const PORT = 53530;
// automated tests (SHARIK_TEST_NET=1): copies under test only see each other, never the real devices on the network
const MAGIC = process.env.SHARIK_TEST_NET ? 'GTSK-TEST' : 'GTSK';
const MAX_SOCKETS = 48;
const MAX_PACKET = 1500;
// Virtual networks (the "global" edition only, and only once the person turns them on): the interfaces of
// Tailscale, ZeroTier, Yggdrasil, WireGuard and the like. Their addresses are accepted only on such an interface:
// 100.64.0.0/10 is also what many mobile networks give their customers, who must never reach this device.
const TUNNEL_IF = /^(tailscale|zt|zerotier|ygg|tun|utun|wg|wireguard|nebula|netbird|wt)/i;

// made by programs on this computer (containers, virtual machines): not a network anyone else is on
const VIRTUAL_IF = /^(docker|br-|veth|virbr|vmnet|vboxnet|lxc|lxd|podman|cni|flannel|waydroid|tap|vEthernet|VirtualBox|VMware|Hyper-V|Npcap|Bluetooth Network)/i;   // the last ones: Windows' names

function rssiOf(name) {
  try {
    const l = fs.readFileSync('/proc/net/wireless', 'utf8').split('\n').find(x => x.trim().startsWith(name + ':'));
    const v = l ? parseFloat(l.trim().split(/\s+/)[3]) : NaN;
    return v < 0 && v > -120 ? v : null;
  } catch (e) { return null; }
}

/** The time (ms) github.com takes to take a connection, or null; its certificate is checked, so a Wi-Fi's login page is not "internet". */
function greet() {
  return new Promise(resolve => {
    let t0 = Date.now(), rtt = null, done = false;
    const end = v => { if (done) return; done = true; clearTimeout(timer); s.destroy(); resolve(v); };
    const s = tls.connect({ host: 'github.com', port: 443, servername: 'github.com' });
    const timer = setTimeout(() => end(null), 6000);
    s.on('lookup', () => { t0 = Date.now(); });       // the name lookup is not counted
    s.on('connect', () => { rtt = Date.now() - t0; });
    s.on('secureConnect', () => end(rtt));
    s.on('error', () => end(null));
  });
}

class Net {
  /** iroh: options for contact over the internet ({ keyFile, testDir }), the global edition only. */
  constructor(emit, edition, iroh) {
    this.emit = emit;                // (channel, ...args) → renderer
    this.global = edition === 'global';
    this.overlay = false;            // virtual networks allowed (never in the local edition)
    this.sockets = new Map();        // id → net.Socket
    this.seq = 1;
    this.server = null;
    this.port = 0;
    this.disc = null;
    this.info = null;
    this.timer = null;
    this.irohOpts = this.global ? iroh || null : null;
    this.iroh = null;                // contact over the internet: loaded only once the person turns it on
  }

  // ---------------------------------------------------------------- TCP

  listen(preferred = PORT) {
    return new Promise(resolve => {
      const start = (p, any) => {
        const srv = net.createServer(sock => this._adopt(sock, true));
        srv.on('error', err => {
          if (p !== 0 && err.code === 'EADDRINUSE') start(0, any);     // another copy runs here: take any free port
          else if (any === '::') start(p, '0.0.0.0');                 // no IPv6 on this system
          else resolve(0);
        });
        srv.listen(p, any, () => { this.server = srv; this.port = srv.address().port; resolve(this.port); });
      };
      // the global edition listens on IPv6 too (Yggdrasil and the IPv6 of the virtual networks)
      start(preferred, this.global ? '::' : '0.0.0.0');
    });
  }

  connect(host, port) {
    return new Promise((resolve, reject) => {
      if (this.sockets.size >= MAX_SOCKETS) return reject(new Error('too many connections'));
      host = String(host || '');
      if (host.startsWith('ir:')) {
        if (!this.iroh || !this.iroh.on) return reject(new Error('internet off'));
        return this._irohFor(host.slice(3)).connect(host.slice(3)).then(s => resolve(this._adopt(s, false)), reject);
      }
      const vpn = !isPrivate(host);
      if (vpn && !(this.overlay && isOverlay(host))) return reject(new Error('not a local address'));   // local network only, never the internet
      const sock = net.connect({ host, port: Number(port), timeout: 8000 });
      const fail = err => { sock.destroy(); reject(err); };
      sock.once('error', fail);
      sock.once('timeout', () => fail(new Error('timeout')));
      sock.once('connect', () => {
        sock.removeListener('error', fail);
        if (vpn && !onTunnel(sock.localAddress)) return fail(new Error('not a virtual network'));
        sock.setTimeout(0);
        resolve(this._adopt(sock, false));
      });
    });
  }

  _adopt(sock, incoming) {
    const remote = (sock.remoteAddress || '').replace(/^::ffff:/, '');
    const ir = remote.startsWith('ir:');     // a stream of iroh.js: it let in only contacts, or while adding is open
    if (incoming && (this.sockets.size >= MAX_SOCKETS || !(ir || this._allowedIn(remote, sock.localAddress)))) { sock.destroy(); return null; }
    const id = this.seq++;
    this.sockets.set(id, sock);
    if (!ir) { sock.setNoDelay(true); sock.setKeepAlive(true, 15000); }
    sock.on('data', d => this.emit('net:data', id, new Uint8Array(d.buffer, d.byteOffset, d.byteLength)));
    sock.on('error', () => {});
    sock.on('close', () => { this.sockets.delete(id); this.emit('net:closed', id); });
    if (incoming) this.emit('net:conn', id, remote);
    return { id, remote };
  }

  write(id, data) {
    const s = this.sockets.get(id);
    if (!s || s.destroyed) return false;
    return s.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  }

  /** Resolves once the socket's buffer has drained (flow control for large files). */
  drain(id) {
    const s = this.sockets.get(id);
    if (!s || !s.writableNeedDrain) return Promise.resolve();
    return new Promise(res => { s.once('drain', res); s.once('close', res); });
  }

  close(id) { const s = this.sockets.get(id); if (s) s.destroy(); }

  // ---------------------------------------------------------------- discovery

  startDiscovery(info) {
    this.info = info;
    if (this.disc) { this.announce(true); return; }
    const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    s.on('error', () => {});
    s.on('message', (buf, rinfo) => this._packet(buf, rinfo));
    s.bind(PORT, () => {
      try { s.setMulticastTTL(1); s.setMulticastLoopback(true); } catch (e) {}
      this._join(s);
      this.disc = s;
      this.announce(true);
      let tick = 0;
      this.timer = setInterval(() => { if (++tick % 5 === 0) this._join(s); this.announce(false); }, 4000);
    });
  }

  updateInfo(info) { this.info = info; this.announce(false); }

  _ifaces() {
    const out = [];
    for (const list of Object.values(os.networkInterfaces())) {
      for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
    }
    return out;
  }

  _join(s) {
    this.joined = this.joined || new Set();
    for (const addr of this._ifaces()) {
      if (this.joined.has(addr)) continue;
      try { s.addMembership(GROUP, addr); this.joined.add(addr); } catch (e) {}
    }
  }

  announce(askReply) {
    if (!this.disc || !this.info) return;
    const pkt = Buffer.from(JSON.stringify({ m: MAGIC, v: 1, k: askReply ? 2 : 1, ...this.info, port: this.port }));
    const ifs = this._ifaces();
    for (const addr of ifs.length ? ifs : [null]) {
      try { if (addr) this.disc.setMulticastInterface(addr); this.disc.send(pkt, PORT, GROUP); } catch (e) {}
    }
  }

  _packet(buf, rinfo) {
    if (buf.length > MAX_PACKET) return;
    let m;
    try { m = JSON.parse(buf.toString('utf8')); } catch (e) { return; }
    if (!m || m.m !== MAGIC || m.v !== 1 || typeof m.id !== 'string' || !/^[0-9a-f]{32}$/.test(m.id)) return;
    if (this.info && m.id === this.info.id) return;
    if (!isPrivate(rinfo.address)) return;
    const peer = { id: m.id, name: String(m.name || '').slice(0, 40), type: m.type === 'phone' ? 'phone' : 'desktop',
      port: Number(m.port) | 0, host: rinfo.address };
    if (!(peer.port > 0 && peer.port < 65536)) return;
    this.emit('disc:peer', peer);
    if (m.k === 2 && this.disc && this.info) {      // a newcomer: answer it directly
      const pkt = Buffer.from(JSON.stringify({ m: MAGIC, v: 1, k: 1, ...this.info, port: this.port }));
      try { this.disc.send(pkt, PORT, rinfo.address); } catch (e) {}
    }
  }

  addresses() { return this._ifaces(); }

  /**
   * What this device is connected to: { lan: 'wifi' | 'cable' | null, rssi (dBm) or null, ip, cell, net, rtt }.
   * net: true / false / null (not asked). The internet is looked at only when probe is set: an empty TLS greeting to
   * github.com, the same host the update check asks; nothing is sent about the user. rtt: how long it answered in (ms).
   */
  async state(probe) {
    if (process.env.SHARIK_TEST_NET) {                // tests: never the internet; what they say in a file, if any
      try { return JSON.parse(fs.readFileSync(process.env.SHARIK_NET_STATE, 'utf8')); } catch (e) { probe = false; }
    }
    const s = { lan: null, rssi: null, ip: null, cell: false, cellLevel: null, net: null, rtt: null };
    for (const [name, list] of Object.entries(os.networkInterfaces())) {
      const a = (list || []).find(x => x.family === 'IPv4' && !x.internal);
      if (!a || TUNNEL_IF.test(name) || VIRTUAL_IF.test(name)) continue;
      if (/^(wwan|wwp|ppp)/.test(name)) { s.cell = true; continue; }
      if (!isPrivate(a.address)) continue;
      const wifi = fs.existsSync(`/sys/class/net/${name}/wireless`) || fs.existsSync(`/sys/class/net/${name}/phy80211`);
      if (s.lan === 'cable' || (s.lan && wifi)) continue;       // the cable first, when there are both
      s.lan = wifi ? 'wifi' : 'cable'; s.ip = a.address;
      s.rssi = wifi ? rssiOf(name) : null;
    }
    if (probe) {
      s.rtt = await greet();
      // a second greeting: the quicker one counts, and one lost on the way does not yet mean "no internet"
      const again = await greet();
      s.rtt = s.rtt === null ? again : again === null ? s.rtt : Math.min(s.rtt, again);
      s.net = s.rtt !== null;
    }
    return s;
  }

  _allowedIn(remote, local) { return isPrivate(remote) || (this.overlay && isOverlay(remote) && onTunnel(local)); }

  /** Turns the virtual networks on or off; the local edition always answers false. Closes what they no longer allow. */
  setOverlay(on) {
    this.overlay = this.global && !!on;
    if (!this.overlay) for (const s of this.sockets.values()) if (isOverlay(s.remoteAddress)) s.destroy();
    return this.overlay;
  }

  /** This device on the virtual networks: what to give the other person. */
  overlayInfo() {
    const addrs = [];
    if (this.global) for (const [name, list] of Object.entries(os.networkInterfaces())) {
      if (!TUNNEL_IF.test(name)) continue;
      for (const a of list || []) if (!a.internal && isOverlay(a.address)) addrs.push(a.address);
    }
    return { global: this.global, on: this.overlay, port: this.port, addrs };
  }

  // ---------------------------------------------------------------- the internet, by key (iroh)

  /** On or off (the global edition only); answers { on, id, old }: id is what to give the other person; old: the key
   *  before it, still answering for the contacts that do not know the new one yet (see irohRenew), or null. */
  setIroh(on) { return this._inTurn(() => this._setIroh(on)); }
  /** Changes to the keys happen one after the other (a new key, another account…), never across each other. */
  _inTurn(f) { const p = (this.irohTurn || Promise.resolve()).then(f, f); this.irohTurn = p.catch(() => {}); return p; }
  async _setIroh(on) {
    if (!this.irohOpts) return { on: false, id: null, old: null };
    if (on) {
      if (!this.iroh) this.iroh = this._irohOn(this.irohOpts.keyFile);
      try { await this.iroh.start(); await this._startOld(); } catch (e) { await this.iroh.stop(); }
    } else { if (this.iroh) await this.iroh.stop(); if (this.irohOld) await this.irohOld.stop(); }
    return this.irohInfo();
  }
  _irohOn(file) { const { Iroh } = require('./iroh'); return new Iroh(file, s => this._adopt(s, true), this.irohOpts.testDir); }
  _oldFile() { return this.irohOpts.keyFile.replace(/\.key$/, '') + '.old.key'; }
  async _startOld() {
    if (!require('fs').existsSync(this._oldFile())) return;
    if (!this.irohOld) this.irohOld = this._irohOn(this._oldFile());
    try { await this.irohOld.start(); } catch (e) { await this.irohOld.stop(); }
  }

  irohInfo() { const on = !!(this.iroh && this.iroh.on); return { on, id: on ? this.iroh.id() : null, old: on && this.irohOld && this.irohOld.on ? this.irohOld.id() : null, oldKept: on && require('fs').existsSync(this._oldFile()) }; }

  /** The contacts' keys (the only devices let in) and until when anyone may add this device; oldIds: those that may
   *  still know only the key of before (only they are let in by it, never anyone new). */
  irohAllow(ids, openUntil, oldIds) {
    if (this.iroh) this.iroh.setAllow(Array.isArray(ids) ? ids.map(String) : [], openUntil);
    this.oldIds = new Set(Array.isArray(oldIds) ? oldIds.map(String) : []);
    if (this.irohOld) this.irohOld.setAllow([...this.oldIds], 0);
  }

  /** A new key. The one before keeps answering beside it, so nobody is cut off, until irohDropOld(). One at a time. */
  irohRenew() { return this._inTurn(() => this._irohRenew()); }
  async _irohRenew() {
    const fs = require('fs');
    if (!this.irohOpts || !this.iroh || !this.iroh.on || fs.existsSync(this._oldFile())) return this.irohInfo();
    await this.iroh.stop();
    fs.renameSync(this.irohOpts.keyFile, this._oldFile());
    try { await this.iroh.start(); } catch (e) {
      await this.iroh.stop(); fs.renameSync(this._oldFile(), this.irohOpts.keyFile);      // as it was
      await this.iroh.start().catch(() => {});
      return this.irohInfo();
    }
    await this._startOld();
    return this.irohInfo();
  }

  /** Everyone knows the new key (or the person says so): the one before stops and is erased. */
  irohDropOld() { return this._inTurn(() => this._irohDropOld()); }
  async _irohDropOld() {
    if (!this.irohOpts) return this.irohInfo();
    if (this.irohOld) await this.irohOld.stop();
    this.irohOld = null;
    try { require('fs').unlinkSync(this._oldFile()); } catch (e) {}
    return this.irohInfo();
  }

  /** This account leaves this computer: its keys are erased, so nothing ties whoever comes next to it. */
  irohForget() {
    return this._inTurn(async () => {
      if (!this.irohOpts) return true;
      if (this.iroh) await this.iroh.stop();
      if (this.irohOld) await this.irohOld.stop();
      this.iroh = this.irohOld = null;
      for (const f of [this.irohOpts.keyFile, this._oldFile()]) try { require('fs').unlinkSync(f); } catch (e) {}
      return true;
    });
  }

  /** The side to call a key from: one that may know only the key of before is called from both in turn. */
  _irohFor(peer) {
    if (!(this.irohOld && this.irohOld.on && this.oldIds && this.oldIds.has(peer))) return this.iroh;
    this.turns = this.turns || new Map();
    const old = !this.turns.get(peer); this.turns.set(peer, old);
    return old ? this.irohOld : this.iroh;
  }

  /** Another account on this computer (see app/js/accounts.js): its own key on the internet, and nothing of the one
   *  before stays connected. slot: '' for the first account, else a few lowercase letters and digits. */
  setAccount(slot) { return this._inTurn(() => this._setAccount(slot)); }
  async _setAccount(slot) {
    slot = /^[a-z0-9]{1,12}$/.test(String(slot)) ? String(slot) : '';
    if (this.slot === slot) return true;
    this.slot = slot; this.oldIds = new Set(); this.turns = null;
    for (const s of [...this.sockets.values()]) s.destroy();
    if (this.irohOpts) {
      const path = require('path'), file = path.join(path.dirname(this.irohOpts.keyFile), slot ? `iroh-${slot}.key` : 'iroh.key');
      if (file !== this.irohOpts.keyFile) { if (this.iroh) await this.iroh.stop(); if (this.irohOld) await this.irohOld.stop(); this.iroh = this.irohOld = null; this.irohOpts = { ...this.irohOpts, keyFile: file }; }
    }
    return true;
  }

  stop() {
    if (this.iroh) this.iroh.stop();
    if (this.irohOld) this.irohOld.stop();
    clearInterval(this.timer);
    try { this.disc && this.disc.close(); } catch (e) {}
    try { this.server && this.server.close(); } catch (e) {}
    for (const s of this.sockets.values()) s.destroy();
  }
}

/** The address (as a socket gives it) is on a virtual network's interface of this device. */
function onTunnel(local) {
  const ip = String(local || '').replace(/^::ffff:/, '').replace(/%.*$/, '');
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (TUNNEL_IF.test(name) && (list || []).some(a => a.address.replace(/%.*$/, '') === ip)) return true;
  }
  return false;
}

/** Addresses of the virtual networks: 100.64.0.0/10 (Tailscale), fc00::/7 (Tailscale, ZeroTier IPv6), 200::/7 (Yggdrasil). */
function isOverlay(ip) {
  ip = String(ip || '').replace(/^::ffff:/, '');
  let m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip);
  if (m) return Number(m[1]) === 100 && Number(m[2]) >= 64 && Number(m[2]) <= 127 && Number(m[3]) <= 255 && Number(m[4]) <= 255;
  m = /^([0-9a-f]{1,4}):[0-9a-f:]*$/i.exec(ip);
  if (!m || ip.includes('%')) return false;
  const first = parseInt(m[1], 16);
  return (first >= 0xfc00 && first <= 0xfdff) || (first >= 0x0200 && first <= 0x03ff);
}

/** Private, link-local or loopback IPv4: the app never talks to the internet. */
function isPrivate(ip) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip || '');
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

module.exports = { Net, isPrivate, isOverlay, PORT };
