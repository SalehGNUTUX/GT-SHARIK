// The messenger engine: identity, discovery, pairing, connections, messages, receipts, files, groups, call signals.
// The interface listens with core.on(event, fn). Everything a peer sends is checked here before it is stored.
import * as C from './crypto.js';
import { Socket, initiate, respond } from './channel.js';
import * as S from './store.js';
import { isAvatar } from './avatars.js';

const CHUNK = 256 * 1024;
const WINDOW = 8 * 1024 * 1024;            // bytes a sender may have in flight before the receiver confirms
const KEEP_IN_APP = 25 * 1024 * 1024;      // photos and voice messages up to this size are kept for showing in the chat
const MAX_TEXT = 8000;
const PAIR_TIMEOUT = 120000;
// a phone in the background may run timers only once a minute, so a link is dead only after 100 s of silence
const PING = 15000, DEAD = 100000;
const ID_RE = /^[0-9a-f]{32}$/, MID_RE = /^[0-9a-f]{24}$/, GID_RE = /^g:[0-9a-f]{24}$/;

export class Core {
  constructor(native) {
    this.native = native;
    this.handlers = {};
    this.contacts = new Map();     // id → contact
    this.groups = new Map();       // gid → group
    this.nearby = new Map();       // id → {id, name, type, host, port, seen}
    this.conns = new Map();        // peer id → live connection
    this.sockets = new Map();      // native socket id → Socket
    this.connecting = new Set();
    this.pairing = null;           // the one pairing in progress
    this.pairFails = new Map();    // host → {n, until}
    this.outFiles = new Map();     // message id → Blob/File still to send
    this.inFiles = new Map();      // `${peer}|${fid}` → incoming file state
    this.sending = new Map();      // `${peer}|${fid}` → {acked, cancelled, wake}
    this.lastTry = new Map();
  }

  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) { try { f(...a); } catch (e) { console.error(e); } } }

  // ------------------------------------------------------------------ start

  async init() {
    let id = await S.kv.get('identity');
    if (!id) { id = await C.newIdentity(); await S.kv.set('identity', id); }
    this.id = id;
    this.profile = (await S.kv.get('profile')) || null;
    for (const c of await S.contacts.all()) this.contacts.set(c.id, c);
    for (const g of await S.groups.all()) this.groups.set(g.id, g);
    this.info = await this.native.info();
    this.me = {
      spki: id.spki, privateKey: id.privateKey,
      info: () => ({ id: id.id, name: this.profile ? this.profile.name : '', type: this.native.platform === 'phone' ? 'phone' : 'desktop' }),
    };
    // anything that was "on the way" when the app closed goes back to the queue
    for (const m of await S.messages.byState('sending')) { m.state = 'pending'; await S.messages.put(m); }
    for (const m of await S.messages.byState('pending')) if (m.file && !m.file.inApp) { m.state = 'failed'; await S.messages.put(m); }
    for (const m of await S.messages.byState('receiving')) { m.state = 'failed'; await S.messages.put(m); }

    const n = this.native.net;
    n.onConnection((sid, remote) => this._incoming(sid, remote));
    n.onData((sid, bytes) => { const s = this.sockets.get(sid); if (s) s.data(bytes); });
    n.onClosed(sid => { const s = this.sockets.get(sid); if (s) { this.sockets.delete(sid); s.ended(); } });
    this.native.discovery.onPeer(p => this._discovered(p));
    this.port = await n.listen();
    setInterval(() => this._tick(), 5000);
    if (this.profile) this.goOnline();
  }

  get myId() { return this.id.id; }

  goOnline() { this.native.discovery.start(this.me.info()); }

  async saveProfile(name, avatar) {
    name = String(name).trim().slice(0, 40);
    const pv = ((this.profile && this.profile.pv) || 0) + 1;
    this.profile = { name, avatar: isAvatar(avatar) ? avatar : 'av:0', pv };
    await S.kv.set('profile', this.profile);
    this.native.discovery.update(this.me.info());
    this.goOnline();
    for (const c of this.conns.values()) c.channel.send({ t: 'prof', name, avatar: this.profile.avatar, pv });
  }

  // ------------------------------------------------------------------ discovery & reconnecting

  _discovered(p) {
    if (!ID_RE.test(p.id) || p.id === this.myId) return;
    const was = this.nearby.get(p.id);
    this.nearby.set(p.id, { ...p, seen: Date.now() });
    const c = this.contacts.get(p.id);
    if (c && (c.host !== p.host || c.port !== p.port)) { c.host = p.host; c.port = p.port; S.contacts.put(c); }
    if (!was) this.emit('nearby');
    if (c && !this.conns.has(p.id)) this._maybeConnect(c);
  }

  _maybeConnect(c) {
    if (!c.host || !c.port || this.conns.has(c.id) || this.connecting.has(c.id)) return;
    // the device with the smaller id calls first; the other one waits a little, then calls too
    const last = this.lastTry.get(c.id) || 0;
    const wait = this.myId < c.id ? 4000 : 9000;
    if (Date.now() - last < wait) return;
    this.lastTry.set(c.id, Date.now());
    this.connect(c.id, c.host, c.port, false).catch(() => {});
  }

  _tick() {
    const now = Date.now();
    let changed = false;
    for (const [id, p] of this.nearby) if (now - p.seen > 14000) { this.nearby.delete(id); changed = true; }
    if (changed) this.emit('nearby');
    for (const c of this.contacts.values()) this._maybeConnect(c);
    for (const conn of this.conns.values()) {
      if (now - conn.lastRx > DEAD) { conn.channel.close(); continue; }
      if (now - conn.lastTx > PING) this._send(conn, { t: 'ping' });
    }
    if (this.pairing && now - this.pairing.started > PAIR_TIMEOUT) this.cancelPairing();
  }

  // ------------------------------------------------------------------ connections

  _wrap(sid, remote) {
    const s = new Socket(this.native, sid, remote);
    this.sockets.set(sid, s);
    return s;
  }

  trust() {
    return { knows: async (id, spki) => { const c = this.contacts.get(id); return !!c && C.equal(C.unb64(c.spki), spki); } };
  }

  /** Calls a device. pair=true: to add it (shows a code); otherwise only for an existing contact. */
  async connect(peerId, host, port, pair) {
    if (this.connecting.has(peerId)) throw new Error('busy');
    this.connecting.add(peerId);
    try {
      const r = await this.native.net.connect(host, port);
      const sock = this._wrap(r.id, host);
      let res;
      try { res = await initiate(sock, this.me, this.trust()); } catch (e) { sock.close(); throw e; }
      if (res.peer.id !== peerId) { sock.close(); throw new Error('wrong device'); }
      if (!res.needsCode) { this._register(res, sock, this.myId); return 'connected'; }
      if (!pair) {
        sock.close();
        const c = this.contacts.get(peerId);
        if (c && !c.needsRepair) { c.needsRepair = true; await S.contacts.put(c); this.emit('contacts'); }
        return 'needs-pair';
      }
      return await this._pairAsInitiator(res, sock);
    } finally { this.connecting.delete(peerId); }
  }

  async _incoming(sid, remote) {
    const sock = this._wrap(sid, remote);
    let res;
    try { res = await respond(sock, this.me, this.trust()); } catch (e) { sock.close(); return; }
    if (!res.needsCode) { this._register(res, sock, res.peer.id); return; }
    this._pairAsResponder(res, sock, remote);
  }

  _register(res, sock, initiator) {
    const peerId = res.peer.id;
    const old = this.conns.get(peerId);
    if (old) {
      // both devices called each other at once: both keep the call made by the smaller id
      const keepOld = old.initiator !== initiator && old.initiator < initiator;
      if (keepOld) { sock.close(); return; }
      old.replaced = true; old.channel.close();
    }
    const conn = { peerId, channel: res.channel, sock, initiator, lastRx: Date.now(), lastTx: Date.now(), host: sock.remote };
    this.conns.set(peerId, conn);
    const ch = res.channel;
    ch.onJson = m => { conn.lastRx = Date.now(); return this._onMessage(conn, m); };
    ch.onChunk = (fid, b) => { conn.lastRx = Date.now(); return this._onChunk(conn, fid, b); };
    sock.onClose = () => this._closed(conn);
    ch.start();
    const c = this.contacts.get(peerId);
    if (c) {
      c.lastSeen = Date.now(); c.host = sock.remote;
      if (c.needsRepair) c.needsRepair = false;
      S.contacts.put(c);
    }
    this._send(conn, { t: 'hi', name: this.profile.name, pv: this.profile.pv });
    this._syncGroups(peerId);
    this.flushOutbox(peerId);
    this.emit('presence', peerId, true);
  }

  _closed(conn) {
    if (this.conns.get(conn.peerId) !== conn) return;
    this.conns.delete(conn.peerId);
    const c = this.contacts.get(conn.peerId);
    if (c) { c.lastSeen = Date.now(); S.contacts.put(c); }
    for (const [k, f] of this.inFiles) if (k.startsWith(conn.peerId + '|')) this._failIncoming(k, f);
    for (const [k, s] of this.sending) if (k.startsWith(conn.peerId + '|')) { s.cancelled = true; s.wake && s.wake(); }
    this.emit('presence', conn.peerId, false);
    this.emit('conn-lost', conn.peerId);
  }

  isOnline(id) { return this.conns.has(id); }

  _send(conn, obj) { conn.lastTx = Date.now(); return conn.channel.send(obj).catch(() => {}); }
  sendTo(peerId, obj) { const c = this.conns.get(peerId); if (!c) return false; this._send(c, obj); return true; }

  // ------------------------------------------------------------------ pairing (adding a contact)
  // Both devices show the same 6-digit code; each user confirms that it matches. Someone in the middle
  // could only get matching codes by luck (one in a million), so a match proves the two are talking directly.

  _pairState(p) { this.emit('pair', p ? { role: p.role, peer: p.peer, code: p.code, step: p.step, error: p.error } : null); }

  async _pairAsInitiator(res, sock) {
    if (this.pairing) { sock.close(); throw new Error('busy'); }
    const p = this.pairing = { role: 'out', peer: res.peer, spki: res.peerSpki, code: res.code, channel: res.channel, sock, step: 'wait', started: Date.now(), mine: false, theirs: false };
    this._pairState(p);
    res.channel.send({ t: 'pair-req' });
    let first;
    try { first = await res.channel.nextJson(30000); } catch (e) { this._endPair(p, 'failed'); return 'failed'; }
    if (first.t !== 'pair-shown') { this._endPair(p, first.t === 'pair-busy' ? 'busy' : 'cancelled'); return 'refused'; }
    p.step = 'compare';
    this._pairState(p);
    this._pairListen(p);
    return 'pairing';
  }

  async _pairAsResponder(res, sock, host) {
    const f = this.pairFails.get(host);
    let req;
    try { req = await res.channel.nextJson(15000); } catch (e) { sock.close(); return; }
    if (req.t !== 'pair-req') { sock.close(); return; }
    if (this.pairing || (f && f.until > Date.now()) || !this.profile) {
      res.channel.send({ t: 'pair-busy' }); await res.channel.flush().catch(() => {}); sock.close(); return;
    }
    const p = this.pairing = { role: 'in', peer: res.peer, spki: res.peerSpki, code: res.code, channel: res.channel, sock, host, step: 'compare', started: Date.now(), mine: false, theirs: false };
    res.channel.send({ t: 'pair-shown' });
    this._pairState(p);
    this._pairListen(p);
    this.native.attention && this.native.attention('شارك', res.peer.name);
  }

  _pairListen(p) {
    p.channel.onJson = async m => {
      if (this.pairing !== p) return;
      if (m.t === 'pair-ok') { p.theirs = true; p.theirProfile = m; await this._pairMaybeDone(p); }
      else if (m.t === 'pair-no') this._endPair(p, 'cancelled', true);
    };
    p.sock.onClose = () => { if (this.pairing === p && p.step !== 'done') this._endPair(p, 'cancelled'); };
    p.channel.start();
  }

  /** The user says the code matches (true) or not (false). */
  async confirmPairing(ok) {
    const p = this.pairing;
    if (!p || p.step !== 'compare') return;
    if (!ok) { p.channel.send({ t: 'pair-no' }); this._endPair(p, 'cancelled', true); return; }
    p.mine = true;
    p.channel.send({ t: 'pair-ok', name: this.profile.name, avatar: this.profile.avatar, pv: this.profile.pv });
    p.step = 'wait-other';
    this._pairState(p);
    await this._pairMaybeDone(p);
  }

  cancelPairing() { const p = this.pairing; if (!p) return; try { p.channel.send({ t: 'pair-no' }); } catch (e) {} this._endPair(p, 'cancelled', true); }

  async _pairMaybeDone(p) {
    if (!(p.mine && p.theirs) || p.step === 'done') return;
    p.step = 'done';
    const prev = this.contacts.get(p.peer.id);
    const tp = p.theirProfile || {};
    const c = {
      ...(prev || {}), id: p.peer.id, spki: C.b64(p.spki), name: cleanName(tp.name) || p.peer.name || '?', type: p.peer.type,
      avatar: isAvatar(tp.avatar) ? tp.avatar : (prev && prev.avatar) || null, pv: Number(tp.pv) || 0,
      host: p.sock.remote, port: (this.nearby.get(p.peer.id) || {}).port || (prev && prev.port) || 0,
      via: 'code', added: (prev && prev.added) || Date.now(), lastSeen: Date.now(), needsRepair: false,
    };
    if (prev && prev.spki !== c.spki) { c.keyChanged = Date.now(); }
    this.contacts.set(c.id, c);
    await S.contacts.put(c);
    if (!prev) await this.addSystem(c.id, 'added');
    this.pairing = null;
    this._pairState({ ...p, step: 'done' });
    this.emit('contacts');
    // this pairing channel becomes the normal connection
    this._register({ peer: p.peer, channel: p.channel }, p.sock, p.role === 'out' ? this.myId : p.peer.id);
  }

  _endPair(p, why, closeSock) {
    if (this.pairing !== p) return;
    this.pairing = null;
    if (p.role === 'in' && why === 'cancelled' && p.host) {
      const f = this.pairFails.get(p.host) || { n: 0, until: 0 };
      f.n++; if (f.n >= 3) { f.until = Date.now() + Math.min(30, 2 ** (f.n - 3)) * 60000; }
      this.pairFails.set(p.host, f);
    }
    if (closeSock !== false) setTimeout(() => p.sock.close(), 300);
    this._pairState({ ...p, step: 'end', error: why });
  }

  // ------------------------------------------------------------------ contacts & groups

  async renameContact(id, nick) { const c = this.contacts.get(id); if (!c) return; c.nick = String(nick || '').trim().slice(0, 40) || undefined; await S.contacts.put(c); this.emit('contacts'); }

  async removeContact(id) {
    const conn = this.conns.get(id);
    if (conn) { this._send(conn, { t: 'bye' }); setTimeout(() => conn.channel.close(), 300); }
    this.contacts.delete(id);
    await S.contacts.del(id);
    await S.messages.deleteChat(id);
    this.emit('contacts');
  }

  displayName(id) {
    if (id === this.myId) return this.profile.name;
    const c = this.contacts.get(id);
    return c ? (c.nick || c.name) : '?';
  }

  async createGroup(name, memberIds) {
    const g = { id: 'g:' + C.randomId(), name: cleanName(name) || '…', owner: this.myId, members: [this.myId, ...memberIds.filter(id => this.contacts.has(id))], v: 1, created: Date.now() };
    this.groups.set(g.id, g);
    await S.groups.put(g);
    await this.addSystem(g.id, 'group-created');
    for (const id of g.members) if (id !== this.myId) this._syncGroups(id);
    this.emit('contacts');
    return g;
  }

  async updateGroup(gid, { name, add = [] }) {
    const g = this.groups.get(gid);
    if (!g || g.owner !== this.myId) return;
    if (name) g.name = cleanName(name) || g.name;
    for (const id of add) if (this.contacts.has(id) && !g.members.includes(id)) g.members.push(id);
    g.v++;
    await S.groups.put(g);
    for (const id of g.members) if (id !== this.myId) this._syncGroups(id);
    this.emit('contacts');
  }

  async leaveGroup(gid) {
    const g = this.groups.get(gid);
    if (!g) return;
    for (const id of g.members) if (id !== this.myId) this.sendTo(id, { t: 'g-leave', g: gid });
    this.groups.delete(gid);
    await S.groups.del(gid);
    await S.messages.deleteChat(gid);
    this.emit('contacts');
  }

  /** The owner sends each member the group, with the other members' names and public keys. */
  _syncGroups(peerId) {
    const conn = this.conns.get(peerId);
    if (!conn) return;
    for (const g of this.groups.values()) {
      if (g.owner !== this.myId || !g.members.includes(peerId)) continue;
      const members = g.members.map(id => id === this.myId
        ? { id, name: this.profile.name, spki: C.b64(this.me.spki) }
        : { id, name: this.displayName(id), spki: (this.contacts.get(id) || {}).spki }).filter(m => m.spki);
      this._send(conn, { t: 'group', g: { id: g.id, name: g.name, v: g.v, members } });
    }
  }

  async _onGroup(from, gm) {
    if (!gm || !GID_RE.test(gm.id) || !Array.isArray(gm.members) || gm.members.length > 64) return;
    const prev = this.groups.get(gm.id);
    if (prev && (prev.owner !== from || prev.v >= gm.v)) return;              // only the owner changes a group
    const ids = [];
    for (const m of gm.members) {
      if (!m || !ID_RE.test(m.id)) continue;
      ids.push(m.id);
      if (m.id === this.myId || this.contacts.has(m.id)) continue;
      // a member I don't know yet: introduced by the group owner, a contact I added with a code
      let spki; try { spki = C.unb64(m.spki); } catch (e) { continue; }
      if (await C.fingerprint(spki) !== m.id) continue;
      const c = { id: m.id, spki: m.spki, name: cleanName(m.name) || '?', avatar: null, pv: 0, via: 'group', introducedBy: from, added: Date.now() };
      this.contacts.set(c.id, c); await S.contacts.put(c);
    }
    if (!ids.includes(this.myId) || !ids.includes(from)) return;
    const g = { id: gm.id, name: cleanName(gm.name) || '…', owner: from, members: ids, v: Number(gm.v) || 1, created: prev ? prev.created : Date.now() };
    this.groups.set(g.id, g); await S.groups.put(g);
    if (!prev) await this.addSystem(g.id, 'group-joined');
    this.emit('contacts');
  }

  recipients(chat) {
    if (GID_RE.test(chat)) { const g = this.groups.get(chat); return g ? g.members.filter(id => id !== this.myId) : []; }
    return this.contacts.has(chat) ? [chat] : [];
  }

  // ------------------------------------------------------------------ messages

  async addSystem(chat, what, extra = {}) {
    const m = { id: C.randomId(), chat, from: 'sys', ts: Date.now(), kind: 'sys', text: what, ...extra, state: 'read' };
    await S.messages.put(m);
    this.emit('message', m);
    return m;
  }

  async sendText(chat, text) {
    text = String(text).slice(0, MAX_TEXT);
    if (!text.trim()) return;
    return this._newOutgoing(chat, { kind: 'text', text });
  }

  /** kind: 'image' | 'voice' | 'file'. Photos and voice messages are also kept in the app to show in the chat. */
  async sendFile(chat, blob, kind, name, extra = {}) {
    const inApp = (kind === 'image' || kind === 'voice') && blob.size <= KEEP_IN_APP;
    const m = await this._newOutgoing(chat, { kind: inApp ? kind : 'file', file: { name: name || blob.name || 'file', size: blob.size, mime: blob.type || '', inApp, ...extra } }, blob);
    return m;
  }

  async _newOutgoing(chat, body, blob) {
    const to = this.recipients(chat);
    if (!to.length) return null;
    const m = { id: C.randomId(), chat, from: this.myId, ts: Date.now(), ...body, to, todo: [...to], acks: {}, state: 'pending' };
    if (blob) {
      if (m.file.inApp) await S.blobs.put(m.id, blob);
      this.outFiles.set(m.id, blob);
    }
    await S.messages.put(m);
    this.emit('message', m);
    for (const id of to) if (this.conns.has(id)) this._deliver(m, id);
    return m;
  }

  async retry(mid) {
    const m = await S.messages.get(mid);
    if (!m || m.from !== this.myId || m.state !== 'failed') return;
    if (m.file && !this.outFiles.has(m.id)) {
      const b = m.file.inApp ? await S.blobs.get(m.id) : null;
      if (!b) return;
      this.outFiles.set(m.id, b);
    }
    m.todo = m.to.filter(id => !m.acks[id]);
    m.state = 'pending';
    await S.messages.put(m); this.emit('message', m);
    for (const id of m.todo) if (this.conns.has(id)) this._deliver(m, id);
  }

  async flushOutbox(peerId) {
    const list = await S.messages.byState('pending');
    list.sort((a, b) => a.ts - b.ts);
    for (const m of list) if (m.todo && m.todo.includes(peerId)) await this._deliver(m, peerId);
    // receipts that could not be sent while the other device was away
    const unsentReads = await S.messages.byState('read-unsent');
    const ids = unsentReads.filter(m => m.from === peerId).map(m => m.id);
    if (ids.length && this.sendTo(peerId, { t: 'read', ids })) for (const m of unsentReads.filter(m => m.from === peerId)) { m.state = 'read'; await S.messages.put(m); }
  }

  async _deliver(m, peerId) {
    const conn = this.conns.get(peerId);
    if (!conn) return;
    const g = GID_RE.test(m.chat) ? m.chat : undefined;
    const head = { t: 'msg', id: m.id, ts: m.ts, kind: m.kind, g };
    if (m.kind === 'text') {
      head.text = m.text;
      await this._send(conn, head);
      await this._markSent(m.id, peerId);
      return;
    }
    const blob = this.outFiles.get(m.id) || (m.file.inApp ? await S.blobs.get(m.id) : null);
    if (!blob) { await this._update(m.id, x => { x.state = 'failed'; }); return; }
    head.file = { name: m.file.name, size: m.file.size, mime: m.file.mime, dur: m.file.dur };
    const key = peerId + '|' + m.id;
    const st = { acked: 0, cancelled: false, wake: null };
    this.sending.set(key, st);
    await this._update(m.id, x => { x.state = 'sending'; x.progress = 0; });
    this._send(conn, head);
    try {
      let off = 0, lastEmit = 0;
      while (off < blob.size) {
        while (!st.cancelled && off - st.acked > WINDOW) await new Promise(r => { st.wake = r; setTimeout(r, 2000); });
        if (st.cancelled || this.conns.get(peerId) !== conn) throw new Error('stopped');
        const bytes = new Uint8Array(await blob.slice(off, off + CHUNK).arrayBuffer());
        conn.lastTx = Date.now();
        await conn.channel.sendChunk(m.id, bytes);
        off += bytes.length;
        if (Date.now() - lastEmit > 250) { lastEmit = Date.now(); this.emit('progress', m.id, off / blob.size); }
        if (off % (4 * CHUNK) === 0) await conn.channel.flush();
      }
      this._send(conn, { t: 'fend', id: m.id });
      await conn.channel.flush();
      this.sending.delete(key);
      await this._markSent(m.id, peerId);
    } catch (e) {
      this.sending.delete(key);
      await this._update(m.id, x => { x.state = st.userCancel ? 'cancelled' : 'failed'; });
    }
  }

  async cancelTransfer(mid) {
    const m = await S.messages.get(mid);
    if (!m) return;
    if (m.from === this.myId) {
      for (const [k, st] of this.sending) if (k.endsWith('|' + mid)) { st.cancelled = true; st.userCancel = true; st.wake && st.wake(); this.sendTo(k.split('|')[0], { t: 'fcancel', id: mid }); }
    } else {
      const k = m.from + '|' + mid, f = this.inFiles.get(k);
      if (f) { this.sendTo(m.from, { t: 'fcancel', id: mid }); f.userCancel = true; await this._failIncoming(k, f); }
    }
  }

  async _markSent(mid, peerId) {
    await this._update(mid, m => {
      m.todo = (m.todo || []).filter(x => x !== peerId);
      if (!m.todo.length && (m.state === 'pending' || m.state === 'sending')) m.state = 'sent';
      else if (m.state === 'sending') m.state = 'pending';
      this._rollup(m);
    });
    if (!this.outFiles.size) return;
    const m = await S.messages.get(mid);
    if (m && !m.todo.length) this.outFiles.delete(mid);
  }

  _rollup(m) {
    if (m.from !== this.myId || !m.to) return;
    const all = m.to.every(id => m.acks[id]);
    if (!all) return;
    m.state = m.to.every(id => m.acks[id] === 'read') ? 'read' : 'delivered';
  }

  async _update(id, fn) {
    const m = await S.messages.get(id);
    if (!m) return null;
    fn(m);
    await S.messages.put(m);
    this.emit('message', m);
    return m;
  }

  /** Marks the chat's unread messages as read and tells their senders. */
  async markRead(chat) {
    const list = (await S.messages.chat(chat, 500)).filter(m => m.state === 'unread');
    if (!list.length) return;
    const bySender = new Map();
    for (const m of list) { (bySender.get(m.from) || bySender.set(m.from, []).get(m.from)).push(m); }
    for (const [from, ms] of bySender) {
      const sent = this.sendTo(from, { t: 'read', ids: ms.map(m => m.id) });
      for (const m of ms) { m.state = sent ? 'read' : 'read-unsent'; await S.messages.put(m); }
    }
    this.emit('unread');
  }

  typing(chat) {
    const now = Date.now();
    if (this._lastTyping && this._lastTyping.chat === chat && now - this._lastTyping.at < 3000) return;
    this._lastTyping = { chat, at: now };
    const g = GID_RE.test(chat) ? chat : undefined;
    for (const id of this.recipients(chat)) this.sendTo(id, { t: 'typing', g });
  }

  async deleteForMe(mid) {
    const m = await S.messages.get(mid);
    if (!m) return;
    await S.messages.del(mid);
    await S.blobs.del(mid);
    this.emit('deleted', m);
  }

  async clearChat(chat) { await S.messages.deleteChat(chat); this.emit('cleared', chat); }

  // ------------------------------------------------------------------ incoming

  async _onMessage(conn, m) {
    if (!m || typeof m.t !== 'string') return;
    const from = conn.peerId;
    const c = this.contacts.get(from);
    switch (m.t) {
      case 'ping': return;
      case 'hi':
        if (c && (c.pv || 0) !== Number(m.pv)) this._send(conn, { t: 'prof-req' });
        return;
      case 'prof-req':
        this._send(conn, { t: 'prof', name: this.profile.name, avatar: this.profile.avatar, pv: this.profile.pv });
        return;
      case 'prof':
        if (!c) return;
        c.name = cleanName(m.name) || c.name;
        if (isAvatar(m.avatar)) c.avatar = m.avatar;
        c.pv = Number(m.pv) || 0;
        await S.contacts.put(c); this.emit('contacts');
        return;
      case 'msg': return this._onChatMessage(conn, m);
      case 'ack': return this._onAck(from, m.id, 'delivered');
      case 'read':
        if (Array.isArray(m.ids)) for (const id of m.ids.slice(0, 1000)) await this._onAck(from, id, 'read');
        return;
      case 'typing': {
        const chat = m.g && GID_RE.test(m.g) ? m.g : from;
        if (chat !== from && !this._memberOf(chat, from)) return;
        this.emit('typing', chat, from);
        return;
      }
      case 'fack': { const st = this.sending.get(from + '|' + m.id); if (st) { st.acked = Number(m.n) || 0; st.wake && st.wake(); } return; }
      case 'fend': return this._fileEnd(conn, m.id);
      case 'fcancel': {
        const st = this.sending.get(from + '|' + m.id);
        if (st) { st.cancelled = true; st.userCancel = true; st.wake && st.wake(); }
        const k = from + '|' + m.id, f = this.inFiles.get(k);
        if (f) { f.userCancel = true; await this._failIncoming(k, f); }
        return;
      }
      case 'group': return this._onGroup(from, m.g);
      case 'g-leave': {
        const g = this.groups.get(m.g);
        if (!g || !g.members.includes(from)) return;
        g.members = g.members.filter(x => x !== from);
        await S.groups.put(g);
        await this.addSystem(g.id, 'member-left', { who: from });
        this.emit('contacts');
        return;
      }
      case 'bye':
        if (c) { c.needsRepair = true; await S.contacts.put(c); this.emit('contacts'); }
        conn.channel.close();
        return;
      default:
        if (m.t.startsWith('call')) this.emit('signal', from, m);
        else if (m.t.startsWith('game-') && this.contacts.has(from)) this.emit('game', from, m);
    }
  }

  _memberOf(gid, id) { const g = this.groups.get(gid); return !!g && g.members.includes(id) && g.members.includes(this.myId); }

  async _onChatMessage(conn, m) {
    const from = conn.peerId;
    if (!MID_RE.test(m.id || '')) return;
    let chat = from;
    if (m.g !== undefined) { if (!GID_RE.test(m.g) || !this._memberOf(m.g, from)) return; chat = m.g; }
    if (await S.messages.get(m.id)) { this._send(conn, { t: 'ack', id: m.id }); return; }       // already have it
    const ts = Math.min(Number(m.ts) || Date.now(), Date.now() + 60000);
    if (m.kind === 'text') {
      if (typeof m.text !== 'string' || !m.text.length) return;
      const msg = { id: m.id, chat, from, ts, kind: 'text', text: m.text.slice(0, MAX_TEXT), state: 'unread' };
      await S.messages.put(msg);
      this._send(conn, { t: 'ack', id: m.id });
      this.emit('message', msg, true);
      return;
    }
    if (!['image', 'voice', 'file'].includes(m.kind) || !m.file) return;
    const size = Number(m.file.size);
    if (!(size >= 0 && size < 2 ** 42)) return;
    const inApp = (m.kind === 'image' || m.kind === 'voice') && size <= KEEP_IN_APP;
    const kind = inApp ? m.kind : 'file';
    const mime = inApp ? (m.kind === 'voice' ? 'audio/webm' : safeImageMime(m.file.mime)) : 'application/octet-stream';
    const msg = { id: m.id, chat, from, ts, kind, file: { name: cleanFileName(m.file.name), size, mime, inApp, dur: Number(m.file.dur) || undefined }, state: 'receiving', progress: 0 };
    const f = { msg, got: 0, parts: inApp ? [] : null, handle: null, lastAck: 0, lastEmit: 0 };
    if (!inApp || kind === 'image') {
      try { f.handle = await this.native.files.open(msg.file.name, size); }
      catch (e) { msg.state = 'failed'; msg.error = /space/.test(e.message) ? 'space' : 'disk'; await S.messages.put(msg); this.emit('message', msg); this._send(conn, { t: 'fcancel', id: m.id }); return; }
    }
    this.inFiles.set(from + '|' + m.id, f);
    await S.messages.put(msg);
    this.emit('message', msg, true);
    if (size === 0) return;
  }

  async _onChunk(conn, fid, bytes) {
    const k = conn.peerId + '|' + fid, f = this.inFiles.get(k);
    if (!f) return;
    if (f.got + bytes.length > f.msg.file.size) { this._send(conn, { t: 'fcancel', id: fid }); await this._failIncoming(k, f); return; }
    if (f.parts) f.parts.push(bytes.slice());
    if (f.handle) await this.native.files.write(f.handle, bytes);
    f.got += bytes.length;
    if (f.got - f.lastAck >= 2 * 1024 * 1024) { f.lastAck = f.got; this._send(conn, { t: 'fack', id: fid, n: f.got }); }
    if (Date.now() - f.lastEmit > 250) { f.lastEmit = Date.now(); this.emit('progress', fid, f.got / f.msg.file.size); }
  }

  async _fileEnd(conn, fid) {
    const k = conn.peerId + '|' + fid, f = this.inFiles.get(k);
    if (!f) return;
    this.inFiles.delete(k);
    const msg = f.msg;
    if (f.got !== msg.file.size) { await this._failIncoming(k, f); return; }
    if (f.parts) await S.blobs.put(msg.id, new Blob(f.parts, { type: msg.file.mime }));
    if (f.handle) { try { msg.file.path = await this.native.files.commit(f.handle); } catch (e) { msg.state = 'failed'; } }
    if (msg.state !== 'failed') msg.state = 'unread';
    delete msg.progress;
    await S.messages.put(msg);
    this._send(conn, { t: 'fack', id: fid, n: f.got });
    this._send(conn, { t: 'ack', id: fid });
    this.emit('message', msg, true);
  }

  async _failIncoming(k, f) {
    this.inFiles.delete(k);
    if (f.handle) await this.native.files.abort(f.handle).catch(() => {});
    f.msg.state = f.userCancel ? 'cancelled' : 'failed';
    delete f.msg.progress;
    await S.messages.put(f.msg);
    this.emit('message', f.msg);
  }

  async _onAck(from, id, level) {
    if (!MID_RE.test(String(id))) return;
    await this._update(id, m => {
      if (m.from !== this.myId || !m.to || !m.to.includes(from)) return;
      if (m.acks[from] === 'read') return;
      m.acks[from] = level;
      m.todo = (m.todo || []).filter(x => x !== from);
      if (m.state === 'pending' && !m.todo.length) m.state = 'sent';
      this._rollup(m);
    });
  }

  // ------------------------------------------------------------------ lists for the interface

  async chatList() {
    const out = [];
    const unread = await S.messages.byState('unread');
    const count = new Map();
    for (const m of unread) count.set(m.chat, (count.get(m.chat) || 0) + 1);
    for (const c of this.contacts.values()) {
      const last = await S.messages.last(c.id);
      if (c.via === 'group' && !last) continue;          // members met through a group show up once you talk
      out.push({ id: c.id, type: 'contact', name: c.nick || c.name, avatar: c.avatar, last, unread: count.get(c.id) || 0, ts: last ? last.ts : c.added || 0 });
    }
    for (const g of this.groups.values()) {
      const last = await S.messages.last(g.id);
      out.push({ id: g.id, type: 'group', name: g.name, last, unread: count.get(g.id) || 0, ts: last ? last.ts : g.created });
    }
    return out.sort((a, b) => b.ts - a.ts);
  }

  /** A finished game, in the chat: what was played and the score, kept on this device only. */
  async logGame(peerId, game) {
    const m = { id: C.randomId(), chat: peerId, from: game.me === 0 ? this.myId : peerId, ts: game.ts || Date.now(), kind: 'game', game, state: 'read' };
    await S.messages.put(m);
    this.emit('message', m, false);
  }

  async logCall(peerId, call) {
    const m = { id: C.randomId(), chat: peerId, from: call.dir === 'out' ? this.myId : peerId, ts: call.ts || Date.now(), kind: 'call', call, state: call.status === 'missed' ? 'unread' : 'read' };
    await S.messages.put(m);
    this.emit('message', m, call.status === 'missed');
  }
}

function cleanName(n) { return String(n || '').replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim().slice(0, 40); }
function cleanFileName(n) {
  n = String(n || 'file').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').replace(/^\.+/, '').trim();
  return (n || 'file').slice(0, 180);
}
function safeImageMime(m) { return ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(m) ? m : 'application/octet-stream'; }
