// Framing, handshake and the encrypted channel over one TCP socket.
//
// Handshake (the same design as the earlier, tested Kotlin core):
//  1. initiator → responder  hello : identity key, profile basics, commitment H(ephemeral ‖ nonce)
//  2. responder → initiator  reply : identity key, profile basics, ephemeral key, nonce, "I know you", signature
//  3. initiator → responder  key   : ephemeral key, nonce (must match the commitment), "I know you", signature
// Both derive keys with HKDF from ECDH(ephemeral keys) and the hash of the three messages (forward secrecy).
// Each signs the transcript with its identity key. If they do not both already know each other, a 6-digit
// code is derived from the same secret: the responder shows it, the initiator's user types it. Thanks to the
// commitment, someone in the middle cannot make the two codes equal (one chance in a million per try).
import * as C from './crypto.js';

export const VERSION = 1;
const MAX_FRAME = 1024 * 1024 + 64;
const MAX_WAITING = 32 * 1024 * 1024;      // bytes kept for a link that is not being read yet: a stranger cannot fill the memory
export const T_JSON = 1, T_CHUNK = 2;

export class ProtocolError extends Error {}

/** Turns a byte stream into length-prefixed frames; `next()` waits for the next one. */
class Frames {
  constructor() { this.buf = new Uint8Array(0); this.waiters = []; this.queue = []; this.waiting = 0; this.closed = false; this.onFrame = null; }
  push(data) {
    if (this.closed) return;
    this.buf = this.buf.length ? C.concat(this.buf, data) : data;
    while (this.buf.length >= 4) {
      const len = new DataView(this.buf.buffer, this.buf.byteOffset, 4).getUint32(0);
      if (len > MAX_FRAME) { this.refuse('frame too large'); return; }
      if (this.buf.length < 4 + len) break;
      const f = this.buf.slice(4, 4 + len);
      this.buf = this.buf.subarray(4 + len);
      if (this.onFrame) this.onFrame(f);
      else if (this.waiters.length) this.waiters.shift().res(f);
      else { this.waiting += f.length + 64; if (this.waiting > MAX_WAITING) { this.queue = []; this.refuse('too much waiting'); return; } this.queue.push(f); }
    }
  }
  next(timeoutMs = 15000) {
    if (this.queue.length) { const f = this.queue.shift(); this.waiting -= f.length + 64; return Promise.resolve(f); }
    if (this.closed) return Promise.reject(this.err || new ProtocolError('closed'));
    return new Promise((res, rej) => {
      const w = { res: f => { clearTimeout(t); res(f); }, rej: e => { clearTimeout(t); rej(e); } };
      const t = setTimeout(() => { this.waiters = this.waiters.filter(x => x !== w); rej(new ProtocolError('timeout')); }, timeoutMs);
      this.waiters.push(w);
    });
  }
  /** The other side does not keep to the rules: nothing more is kept from it, and the link itself is closed. */
  refuse(why) { this.buf = new Uint8Array(0); this.close(new ProtocolError(why)); if (this.onRefuse) this.onRefuse(); }
  close(err) { this.closed = true; this.err = err; this.waiters.splice(0).forEach(w => w.rej(err || new ProtocolError('closed'))); }
}

function frame(payload) {
  const out = new Uint8Array(4 + payload.length);
  new DataView(out.buffer).setUint32(0, payload.length);
  out.set(payload, 4);
  return out;
}

/** Wraps a native socket ({id}) from window.sharikNative.net. */
export class Socket {
  constructor(native, id, remote) {
    this.native = native; this.id = id; this.remote = remote;
    this.frames = new Frames();
    this.frames.onRefuse = () => this.close();
    this.closed = false;
    this.onClose = null;
  }
  data(d) { this.frames.push(d instanceof Uint8Array ? d : new Uint8Array(d)); }
  ended() { if (this.closed) return; this.closed = true; this.frames.close(); if (this.onClose) this.onClose(); }
  write(bytes) { if (!this.closed) this.native.net.write(this.id, frame(bytes)); }
  drain() { return this.native.net.drain(this.id); }
  close() { if (!this.closed) this.native.net.close(this.id); }
}

const json = o => C.enc.encode(JSON.stringify(o));
const parse = b => { try { return JSON.parse(C.dec.decode(b)); } catch (e) { throw new ProtocolError('bad message'); } };

async function codeFrom(shared, th) {
  const b = await C.hkdf(shared, th, 'gt-sharik code v1', 8);
  let v = 0n; for (const x of b) v = (v << 8n) | BigInt(x);
  return String((v >> 1n) % 1000000n).padStart(6, '0');
}

/** 32 bytes only these two ends of this very link know (the linking QR code proves itself over them, see link.js). */
const bindFrom = (shared, th) => C.hkdf(shared, th, 'gt-sharik bind v1', 32);

function checkInfo(i) {
  if (!i || typeof i.id !== 'string' || !/^[0-9a-f]{32}$/.test(i.id)) throw new ProtocolError('bad info');
  return { id: i.id, name: String(i.name || '').slice(0, 40), type: i.type === 'phone' ? 'phone' : 'desktop', acc: checkAcc(i.acc) };
}
/**
 * The person this device belongs to (linked devices, since 1.8): only its shape here; the signatures are checked by
 * the trust (see link.js). Older versions do not send it, and ignore it.
 */
function checkAcc(a) {
  if (!a || typeof a !== 'object') return null;
  const s = (x, n) => typeof x === 'string' && x.length > 0 && x.length <= n;
  if (!(typeof a.p === 'string' && /^[0-9a-f]{32}$/.test(a.p) && s(a.pk, 400) && s(a.a, 400) && s(a.as, 300) && s(a.l, 6000) && s(a.ls, 300))) return null;
  return { p: a.p, pk: a.pk, a: a.a, as: a.as, l: a.l, ls: a.ls };
}

/**
 * Initiator side. `trust.knows(id, spki, acc)` tells whether a key is a known contact (or a device of one, by acc).
 * Returns {channel, peer, peerSpki, needsCode, code}.
 */
export async function initiate(sock, me, trust, opts = {}) {
  const eph = await C.newEphemeral();
  const nonceC = C.random(32);
  const hello = json({ v: VERSION, pub: C.b64(me.spki), info: me.hello ? me.hello() : me.info(), commit: C.b64(await C.sha256(eph.raw, nonceC)) });
  sock.write(hello);

  const replyF = await sock.frames.next();
  const reply = parse(replyF);
  if (reply.error) throw new ProtocolError(reply.error);
  const body = JSON.parse(reply.b || 'null');
  if (!body || body.v !== VERSION) throw new ProtocolError('version');
  const peer = checkInfo(body.info);
  const peerSpki = C.unb64(body.pub);
  if (await C.fingerprint(peerSpki) !== peer.id) throw new ProtocolError('id does not match key');
  const peerKey = await C.importVerifyKey(peerSpki);
  if (!await C.verify(peerKey, await C.sha256(C.enc.encode('srv'), hello, C.enc.encode(reply.b)), C.unb64(reply.s))) throw new ProtocolError('bad signature');

  const iKnow = await trust.knows(peer.id, peerSpki, peer.acc);
  // a look only (a paired Bluetooth device that may run Sharik): stop before the last message, so the other side
  // shows nothing (no code can be made without it); the device's signed name and id are given back
  if (opts.onlyKnown && !(iKnow && body.knows === true)) { const e = new ProtocolError('unknown'); e.peer = peer; throw e; }
  const keyBody = JSON.stringify({ eph: C.b64(eph.raw), nonce: C.b64(nonceC), knows: iKnow });
  const sig = await C.sign(me.privateKey, await C.sha256(C.enc.encode('cli'), hello, replyF, C.enc.encode(keyBody)));
  const keyF = json({ b: keyBody, s: C.b64(sig) });
  sock.write(keyF);

  const shared = await C.ecdh(eph.privateKey, C.unb64(body.eph));
  const th = await C.sha256(hello, replyF, keyF);
  const keys = await C.hkdf(shared, th, 'gt-sharik keys v1', 64);
  const channel = new Channel(sock, await C.aesKey(keys.slice(0, 32)), await C.aesKey(keys.slice(32)));
  return { channel, peer, peerSpki, needsCode: !(iKnow && body.knows === true), code: await codeFrom(shared, th), bind: await bindFrom(shared, th) };
}

/** Responder side. */
export async function respond(sock, me, trust) {
  const helloF = await sock.frames.next();
  const hello = parse(helloF);
  if (hello.v !== VERSION) { sock.write(json({ error: 'version' })); throw new ProtocolError('version'); }
  const peer = checkInfo(hello.info);
  const peerSpki = C.unb64(hello.pub);
  if (await C.fingerprint(peerSpki) !== peer.id) throw new ProtocolError('id does not match key');
  const commit = C.unb64(hello.commit);
  const peerKey = await C.importVerifyKey(peerSpki);

  const eph = await C.newEphemeral();
  const iKnow = await trust.knows(peer.id, peerSpki, peer.acc);
  const body = JSON.stringify({ v: VERSION, pub: C.b64(me.spki), info: me.hello ? me.hello() : me.info(), eph: C.b64(eph.raw), nonce: C.b64(C.random(32)), knows: iKnow });
  const sig = await C.sign(me.privateKey, await C.sha256(C.enc.encode('srv'), helloF, C.enc.encode(body)));
  const replyF = json({ b: body, s: C.b64(sig) });
  sock.write(replyF);

  const keyF = await sock.frames.next();
  const k = parse(keyF);
  const kb = JSON.parse(k.b || 'null');
  if (!kb) throw new ProtocolError('bad key message');
  const ephC = C.unb64(kb.eph), nonceC = C.unb64(kb.nonce);
  if (!C.equal(await C.sha256(ephC, nonceC), commit)) throw new ProtocolError('commitment mismatch');
  if (!await C.verify(peerKey, await C.sha256(C.enc.encode('cli'), helloF, replyF, C.enc.encode(k.b)), C.unb64(k.s))) throw new ProtocolError('bad signature');

  const shared = await C.ecdh(eph.privateKey, ephC);
  const th = await C.sha256(helloF, replyF, keyF);
  const keys = await C.hkdf(shared, th, 'gt-sharik keys v1', 64);
  const channel = new Channel(sock, await C.aesKey(keys.slice(32)), await C.aesKey(keys.slice(0, 32)));
  return { channel, peer, peerSpki, needsCode: !(iKnow && kb.knows === true), code: await codeFrom(shared, th), bind: await bindFrom(shared, th) };
}

/**
 * Encrypted records: AES-256-GCM, one key per direction, the nonce is a counter (no drop, replay or reorder).
 * Plaintext = [type][body]: JSON messages, or file chunks [fid length][fid][bytes].
 */
export class Channel {
  constructor(sock, sendKey, recvKey) {
    this.sock = sock; this.sendKey = sendKey; this.recvKey = recvKey;
    this.sendCounter = 0; this.recvCounter = 0;
    this.sendChain = Promise.resolve();
    this.recvChain = Promise.resolve();
    this.onJson = null; this.onChunk = null; this.onError = null;
    this.pending = [];
  }
  static iv(n) { const iv = new Uint8Array(12); new DataView(iv.buffer).setBigUint64(4, BigInt(n)); return iv; }

  /** Starts delivering incoming records to onJson/onChunk (call once the handlers are set). */
  start() {
    const handle = f => {
      const n = this.recvCounter++;
      this.recvChain = this.recvChain.then(async () => {
        let p;
        try { p = await C.open(this.recvKey, Channel.iv(n), f); } catch (e) { throw new ProtocolError('record failed authentication'); }
        if (p[0] === T_JSON) { const m = parse(p.subarray(1)); if (this.onJson) await this.onJson(m); }
        else if (p[0] === T_CHUNK) {
          const l = p[1]; const fid = C.dec.decode(p.subarray(2, 2 + l));
          if (this.onChunk) await this.onChunk(fid, p.subarray(2 + l));
        }
      }).catch(e => { if (this.onError) this.onError(e); this.sock.close(); });
    };
    this.sock.frames.queue.splice(0).forEach(handle);
    this.sock.frames.onFrame = handle;
  }

  /** Waits for one JSON record (only before start()). */
  async nextJson(timeoutMs) {
    const f = await this.sock.frames.next(timeoutMs);
    let p;
    try { p = await C.open(this.recvKey, Channel.iv(this.recvCounter++), f); } catch (e) { throw new ProtocolError('record failed authentication'); }
    if (p[0] !== T_JSON) throw new ProtocolError('unexpected record');
    return parse(p.subarray(1));
  }

  _send(plain) {
    const n = this.sendCounter++;
    const p = this.sendChain.then(async () => { const c = await C.seal(this.sendKey, Channel.iv(n), plain); this.sock.write(c); });
    this.sendChain = p.catch(() => {});
    return p;
  }
  send(obj) { return this._send(C.concat(new Uint8Array([T_JSON]), json(obj))); }
  sendChunk(fid, bytes) {
    const f = C.enc.encode(fid);
    return this._send(C.concat(new Uint8Array([T_CHUNK, f.length]), f, bytes));
  }
  /** Waits until queued records are written and the socket buffer has drained. */
  async flush() { await this.sendChain; await this.sock.drain(); }
  close() { this.sock.close(); }
}
