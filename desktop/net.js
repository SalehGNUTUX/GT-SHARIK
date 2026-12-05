// Raw network services for the interface: LAN discovery (UDP multicast), a TCP listener, outgoing TCP
// connections. No protocol and no crypto here: everything that matters is done (and checked) in app/js.
'use strict';
const dgram = require('dgram');
const net = require('net');
const os = require('os');

const GROUP = '239.255.77.77';
const PORT = 53530;
// automated tests (SHARIK_TEST_NET=1): copies under test only see each other, never the real devices on the network
const MAGIC = process.env.SHARIK_TEST_NET ? 'GTSK-TEST' : 'GTSK';
const MAX_SOCKETS = 48;
const MAX_PACKET = 1500;

class Net {
  constructor(emit) {
    this.emit = emit;                // (channel, ...args) → renderer
    this.sockets = new Map();        // id → net.Socket
    this.seq = 1;
    this.server = null;
    this.port = 0;
    this.disc = null;
    this.info = null;
    this.timer = null;
  }

  // ---------------------------------------------------------------- TCP

  listen(preferred = PORT) {
    return new Promise(resolve => {
      const start = p => {
        const srv = net.createServer(sock => this._adopt(sock, true));
        srv.on('error', err => {
          if (p !== 0 && err.code === 'EADDRINUSE') start(0);     // another copy runs here: take any free port
          else resolve(0);
        });
        srv.listen(p, '0.0.0.0', () => { this.server = srv; this.port = srv.address().port; resolve(this.port); });
      };
      start(preferred);
    });
  }

  connect(host, port) {
    return new Promise((resolve, reject) => {
      if (this.sockets.size >= MAX_SOCKETS) return reject(new Error('too many connections'));
      if (!isPrivate(host)) return reject(new Error('not a local address'));   // local network only, never the internet
      const sock = net.connect({ host, port: Number(port), timeout: 8000 });
      const fail = err => { sock.destroy(); reject(err); };
      sock.once('error', fail);
      sock.once('timeout', () => fail(new Error('timeout')));
      sock.once('connect', () => {
        sock.removeListener('error', fail);
        sock.setTimeout(0);
        resolve(this._adopt(sock, false));
      });
    });
  }

  _adopt(sock, incoming) {
    const remote = (sock.remoteAddress || '').replace(/^::ffff:/, '');
    if (incoming && (this.sockets.size >= MAX_SOCKETS || !isPrivate(remote))) { sock.destroy(); return null; }
    const id = this.seq++;
    this.sockets.set(id, sock);
    sock.setNoDelay(true);
    sock.setKeepAlive(true, 15000);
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

  stop() {
    clearInterval(this.timer);
    try { this.disc && this.disc.close(); } catch (e) {}
    try { this.server && this.server.close(); } catch (e) {}
    for (const s of this.sockets.values()) s.destroy();
  }
}

/** Private, link-local or loopback IPv4: the app never talks to the internet. */
function isPrivate(ip) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip || '');
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

module.exports = { Net, isPrivate, PORT };
