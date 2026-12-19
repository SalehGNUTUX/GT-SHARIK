// Contact over the internet with no server of our own (the global edition only, and only once the person turns it on):
// iroh (https://iroh.computer) links two devices by their public key. It finds the other device through public helpers
// (n0's relays and address lookup) and tries to link the two directly; when it cannot, the relay forwards the bytes,
// encrypted end to end (QUIC/TLS here, and the app's own encryption inside it: the relay sees neither the words nor the files).
// This file only carries bytes, like a TCP socket: the handshake, the code and the encryption stay in app/js.
'use strict';
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');

const ALPN = [...Buffer.from('sharik/1')];
const HEX = /^[0-9a-f]{64}$/;
const READ = 256 * 1024;
const HIGH = 1024 * 1024;            // bytes waiting to be written before the sender is asked to wait ("drain")
const CONNECT_MS = 25000, ACCEPT_MS = 15000;
const MAX_PER_PEER = 4;

const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

/** One QUIC stream between two devices, with the few things net.js uses of a socket. */
class Stream extends EventEmitter {
  constructor(conn, bi, peer) {
    super();
    this.conn = conn; this.bi = bi; this.peer = peer;
    this.remoteAddress = 'ir:' + peer;
    this.destroyed = false;
    this.queued = 0;
    this.chain = Promise.resolve();
    this._read();
    conn.closed().then(() => this.destroy(), () => this.destroy());
  }
  get writableNeedDrain() { return this.queued > HIGH; }
  async _read() {
    try {
      for (;;) {
        const d = await this.bi.recv.read(READ);
        if (!d || !d.length) break;
        this.emit('data', Buffer.from(d));
      }
    } catch (e) {}
    this.destroy();
  }
  write(buf) {
    if (this.destroyed) return false;
    const n = buf.length, arr = Array.from(buf);
    this.queued += n;
    this.chain = this.chain.then(() => this.destroyed ? null : this.bi.send.writeAll(arr)).then(() => {
      const was = this.writableNeedDrain;
      this.queued -= n;
      if (was && !this.writableNeedDrain) this.emit('drain');
    }, () => this.destroy());
    return !this.writableNeedDrain;
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    try { this.conn.close(0n, []); } catch (e) {}
    this.emit('drain');
    this.emit('close');
  }
}

class Iroh {
  /**
   * keyFile: where this device's key is kept (0600), so contacts reach it again after a restart.
   * testDir (unpackaged test runs only): no relay and no lookup on the internet; the copies find each other's
   * addresses on this computer in that folder.
   */
  constructor(keyFile, onIncoming, testDir) {
    this.keyFile = keyFile; this.onIncoming = onIncoming; this.testDir = testDir || null;
    this.ep = null; this.I = null;
    this.allow = new Set();          // the contacts' keys: the only devices let in
    this.openUntil = 0;              // and anyone, while "let me be added" is open
    this.streams = new Set();
  }

  get on() { return !!this.ep; }
  id() { return this.ep ? this.ep.id().toString() : null; }

  _key() {
    try { const b = fs.readFileSync(this.keyFile); if (b.length === 32) return [...b]; } catch (e) {}
    const k = this.I.SecretKey.generate().toBytes();
    fs.writeFileSync(this.keyFile, Buffer.from(k), { mode: 0o600 });
    return k;
  }

  async start() {
    if (this.ep) return this.id();
    this.I = this.I || require('@number0/iroh');
    const I = this.I, b = I.Endpoint.builder();
    if (this.testDir) { I.presetMinimal(b); b.relayMode(I.RelayMode.disabled()); b.bindAddr('127.0.0.1:0'); }
    else I.presetN0(b);
    b.secretKey(this._key());
    b.alpns([ALPN]);
    const turn = this.turn = (this.turn || 0) + 1, ep = await b.bind();
    if (turn !== this.turn) { await ep.close().catch(() => {}); throw new Error('stopped'); }      // stopped while it was starting
    this.ep = ep;
    if (this.testDir) fs.writeFileSync(path.join(this.testDir, this.id()), JSON.stringify(this.ep.boundSockets().filter(a => a.startsWith('127.'))));
    this._accept(this.ep);
    return this.id();
  }

  async stop() {
    const ep = this.ep;
    this.ep = null; this.turn = (this.turn || 0) + 1;
    for (const s of [...this.streams]) s.destroy();
    if (ep) await ep.close().catch(() => {});
  }

  setAllow(ids, openUntil) {
    this.allow = new Set((ids || []).filter(x => HEX.test(x)));
    this.openUntil = Number(openUntil) || 0;
  }
  _allowed(peer) { return this.allow.has(peer) || this.openUntil > Date.now(); }

  /** One device needs one link, two while one is being replaced: never enough of them to keep the others out. */
  _many(peer) { let n = 0; for (const s of this.streams) if (s.peer === peer) n++; return n >= MAX_PER_PEER; }

  async _accept(ep) {
    while (this.ep === ep) {
      let inc;
      try { inc = await ep.acceptNext(); } catch (e) { break; }
      if (!inc) break;
      this._one(inc).catch(() => {});
    }
  }

  async _one(inc) {
    if (this.streams.size >= 32) { await inc.refuse(); return; }
    const conn = await timeout((await inc.accept()).connect(), ACCEPT_MS);
    const peer = conn.remoteId().toString();
    // not a contact, and nobody asked to be added: cut before anything reaches the app
    if (!this._allowed(peer) || peer === this.id() || this._many(peer)) { conn.close(1n, []); return; }
    let bi;
    try { bi = await timeout(conn.acceptBi(), ACCEPT_MS); } catch (e) { conn.close(1n, []); return; }
    this.onIncoming(this._keep(new Stream(conn, bi, peer)));
  }

  _keep(s) { this.streams.add(s); s.once('close', () => this.streams.delete(s)); return s; }

  async connect(peer) {
    if (!this.ep) throw new Error('internet off');
    if (!HEX.test(peer) || peer === this.id()) throw new Error('bad key');
    const I = this.I;
    let direct = null;
    if (this.testDir) { try { direct = JSON.parse(fs.readFileSync(path.join(this.testDir, peer), 'utf8')); } catch (e) { throw new Error('not found'); } }
    const addr = new I.EndpointAddr(I.EndpointId.fromString(peer), null, direct);
    const conn = await timeout(this.ep.connect(addr, ALPN), CONNECT_MS);
    if (conn.remoteId().toString() !== peer) { conn.close(1n, []); throw new Error('wrong device'); }
    let bi;
    try { bi = await conn.openBi(); } catch (e) { conn.close(1n, []); throw e; }
    return this._keep(new Stream(conn, bi, peer));
  }
}

module.exports = { Iroh, HEX };
