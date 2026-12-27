// The messenger engine: identity, discovery, pairing, connections, messages, receipts, files, groups, call signals.
// The interface listens with core.on(event, fn). Everything a peer sends is checked here before it is stored.
import * as C from './crypto.js';
import { Socket, initiate, respond } from './channel.js';
import * as S from './store.js';
import * as A from './accounts.js';
import { isAvatar, groupPic } from './avatars.js';
import { Link, newer } from './link.js';
import { isEmoji } from './emoji.js';
import { SealWriter, newFileKey, sealedSize, EXT as SEALED_EXT } from './vault-file.js';

const CHUNK = 256 * 1024;
const WINDOW = 8 * 1024 * 1024;            // bytes a sender may have in flight before the receiver confirms
const KEEP_PIECE = 512 * 1024;            // a sent file is copied to the app's folder in pieces this big
const KEEP_IN_APP = 25 * 1024 * 1024;      // photos and voice messages up to this size are kept for showing in the chat
const MAX_TEXT = 8000;
const PAIR_TIMEOUT = 120000;
// a phone in the background may run timers only once a minute, so a link is dead only after 100 s of silence
const PING = 15000, DEAD = 100000;
// a file cut off on the way (the other phone frozen, out of Wi-Fi…) goes back to the queue and is sent again
// when the device is back, up to this many times; after that the user decides ("Retry")
const AUTO_TRIES = 5, AUTO_WITHIN = 24 * 3600 * 1000;
const RESEND_MAX = 16 * 1024 * 1024;      // 2.4.9: a file sent without its receipt is sent again only up to this size
const SLOW_MS = 5 * 60000;
const GROUP_MAX = 64, CHANNEL_MAX = 256;    // members of a group; followers of a channel (each post is sent to each one)
const INVITES_MAX = 50;                 // a member on "slow" posts once every 5 minutes
const ID_RE = /^[0-9a-f]{32}$/, MID_RE = /^[0-9a-f]{24}$/, GID_RE = /^g:[0-9a-f]{24}$/;
const RE_KINDS = ['text', 'image', 'voice', 'file', 'call', 'game', 'album'];
/** Several photos and videos sent as one message (2.4.4): each stays a message of its own (so an older version shows them
 *  one by one), with the album's id, its place in it and how many there are. */
export function cleanAlb(a) {
  if (!a || typeof a !== 'object' || !/^[0-9a-f]{12}$/.test(a.id || '')) return undefined;
  const n = Number(a.n), i = Number(a.i);
  return Number.isInteger(n) && Number.isInteger(i) && n >= 2 && n <= 30 && i >= 0 && i < n ? { id: a.id, i, n } : undefined;
}
/** "In reply to": a short copy of the quoted message, checked field by field (it comes from the other device). */
export function cleanRe(re) {
  if (!re || typeof re !== 'object' || !MID_RE.test(re.id || '') || !(ID_RE.test(re.from || ''))) return undefined;
  const kind = RE_KINDS.includes(re.kind) ? re.kind : 'text', alb = kind === 'album' ? cleanAlb({ id: re.alb, i: 0, n: re.n }) : null;
  if (kind === 'album' && !alb) return undefined;
  return { id: re.id, from: re.from, kind, text: typeof re.text === 'string' ? re.text.slice(0, 200) : '', ...(alb ? { alb: alb.id, n: alb.n } : {}) };
}

// reactions: an emoji per person on a message. One not yet confirmed by everyone is sent again when they are back
const REACT_KINDS = ['text', 'image', 'voice', 'file'], REACT_KEEP = 14 * 86400000, REACT_MAX = 500;
// a text of one's own may be changed for a day after it was sent; the change is sent again until each one has it
const GONE_MAX = 2000;
const DEL_MAX = 5000;                        // messages deleted, remembered so an old copy does not come back                       // deletions remembered, for the person's other devices
export const EDIT_FOR = 86400000; const EDIT_MAX_LEN = 8000;
/** A message's reactions, checked field by field: { person: { e: an emoji, or '' once taken back, at } } */
export function cleanRx(rx) {
  if (!rx || typeof rx !== 'object') return undefined;
  const out = {};
  for (const [id, r] of Object.entries(rx).slice(0, 64)) if (ID_RE.test(id) && r && (r.e === '' || isEmoji(r.e)) && Number(r.at) > 0 && Number(r.at) < 1e14) out[id] = { e: r.e, at: Number(r.at) };
  return Object.keys(out).length ? out : undefined;
}

const BT_EVERY = 20000, BT_LOOK_EVERY = 10 * 60000;
const PORT = 53530;
// virtual networks (global edition): a contact away from home is called on its address there, less often
const VPN_EVERY = 15000;
// adding by address: this device accepts it only for a short while after its owner asked for it
const ADDR_OPEN = 600000;   // ten minutes: a key sent to another country takes a while to arrive (since 1.7.0; it was two)
// the internet by key (iroh, global edition): a contact away from home, reached through its key
const IR_EVERY = 20000;
const UNSURE_WITHIN = 14 * 86400000;      // texts without a receipt are sent again for this long
const IR_RE = /^[0-9a-f]{64}$/;
// Carried through another member (2.4.2): what a member sends in a group, for a member it cannot reach itself (met
// only through the group: neither knows the other's address on the internet), goes through a member who reaches both.
// Signed by the sender's device (and, for a person with several devices, its signed list): the member who carries it
// can neither change it nor make one up. Kept by the carrier a while for one who is away.
const D_CARRY = C.enc.encode('sharik carried v1\n');
const CARRY_FILE = 600 * 1024;               // a voice message or a photo carried whole, up to this size
const CARRY_KEEP = 3 * 86400000, CARRY_Q = 100, CARRY_BYTES = 8 * 1024 * 1024, CARRY_VIA = 2, CARRY_AGAIN = 10 * 60000;
const CARRY_TYPES = ['msg', 'ack', 'read', 'dm-req', 'dm-ok', 'dm-no'];
const ASK_FOR = 30 * 86400000, ASK_EVERY = 86400000;   // a private request: answered within, asked again at most once a day
const isBt = h => typeof h === 'string' && h.startsWith('bt:');
const isIr = h => typeof h === 'string' && h.startsWith('ir:');
/** An address of a virtual network (Tailscale 100.64.0.0/10, fc00::/7, Yggdrasil 200::/7); the native side checks it again. */
export function isOverlay(ip) {
  ip = String(ip || '').replace(/^::ffff:/, '');
  let m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (m) return +m[1] === 100 && +m[2] >= 64 && +m[2] <= 127 && +m[3] <= 255 && +m[4] <= 255;
  m = /^([0-9a-f]{1,4}):[0-9a-f:]*$/i.exec(ip);
  if (!m) return false;
  const first = parseInt(m[1], 16);
  return (first >= 0xfc00 && first <= 0xfdff) || (first >= 0x0200 && first <= 0x03ff);
}
const isVpn = h => typeof h === 'string' && isOverlay(h);
/** Where a contact was last reached: its Wi-Fi address, its Bluetooth one, its virtual network one, its key (each kept apart). */
function setAddr(c, remote) {
  if (isBt(remote)) c.bt = remote.slice(3); else if (isIr(remote)) c.ir = remote.slice(3); else if (isVpn(remote)) c.vpn = remote; else c.host = remote;
}
/** A link's kind, for keeping the better of two: the home network, a virtual network, the internet, then Bluetooth. */
const rank = conn => conn.bt ? 0 : conn.ir ? 1 : conn.vpn ? 2 : 3;
const far = conn => !!(conn.bt || conn.vpn || conn.ir);
/** Messages that stay with one device of a person once begun: a call, a group call, a game. */
const pinKind = t => typeof t !== 'string' ? null : t === 'gcall-on' || t === 'gcall-off' || t === 'game-gon' || t === 'game-goff' ? null : t.startsWith('gcall-') ? 'gcall' : t.startsWith('call') ? 'call' : t.startsWith('game-') ? 'game' : null;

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
    this.carryQ = new Map();       // carrying for a member who is away: id → [{ env, at, n }]
    this.carried = new Map();      // `${mid}|${member}|${via}` → when it was given to be carried
    this.lastTry = new Map();
    this.gone = {};                // contacts and groups deleted: id → when (see removeContact)
    this.taking = new Set();       // messages being taken in right now
    this.lastPost = new Map();     // `${gid}|${member}` → when their last message arrived (the "slow" limit)
    this.overlay = false;          // virtual networks on (global edition, the person's choice)
    this.addrOpenUntil = 0;        // until when someone may add this device by its address
    this.irohPrev = null;          // the key before it, while someone may know only that one: { key, now, wait: {device: 1} }
    this.iroh = null;              // the internet by key on: this device's key (global edition, the person's choice)
    // linked devices (1.8): a contact may have several devices; connections are kept per device (conns: device id →
    // connection, conn.peerId the person), and the interface still speaks of people
    this.link = new Link(this);
    this.devOwner = new Map();     // a contact's other device id → the person (from their signed list)
    this.pins = new Map();         // `${person}|call|game|gcall` → { dev, at }: which of their devices a call or game is with
    this.ring = new Map();         // call id → { pid, devs, pinned }: a call ringing on all of someone's devices
    this.accSeen = new Map();      // device id → the account it showed in its last handshake (checked), for adding it
  }

  on(ev, fn) { (this.handlers[ev] ||= []).push(fn); }
  emit(ev, ...a) { for (const f of this.handlers[ev] || []) { try { f(...a); } catch (e) { console.error(e); } } }

  // ------------------------------------------------------------------ start

  async init() {
    let id = await S.kv.get('identity');
    if (!id) { id = await C.newIdentity(); await S.kv.set('identity', id); }
    this.id = id;
    this.profile = (await S.kv.get('profile')) || null;
    this.info = await this.native.info();
    this.me = {
      spki: id.spki, privateKey: id.privateKey,
      info: () => ({ id: id.id, name: this.profile ? this.profile.name : '', type: this.native.platform === 'phone' ? 'phone' : 'desktop' }),
      // in the handshake: also the person this device belongs to, when it is linked (older versions ignore it)
      hello: () => { const o = this.me.info(), acc = this.link.hello(); if (acc) o.acc = acc; return o; },
    };
    await this.link.init();
    for (const c of await S.contacts.all()) this.contacts.set(c.id, c);
    for (const g of await S.groups.all()) this.groups.set(g.id, g);
    this.gone = (await S.kv.get('gone')) || {};                // what was deleted, and when (see removeContact)
    this.delIds = (await S.kv.get('delIds')) || {};             // messages deleted here: never taken again (2.4.5)
    this._reindex();
    this.rxOut = (await S.kv.get('rxOut')) || {};
    this.dmReqs = (await S.kv.get('dmReqs')) || {};     // asked by a member met in a group to talk privately: id → { at, g, ir, dev }
    this.dmAsked = (await S.kv.get('dmAsked')) || {};   // asked by me: id → { at, n } (n: what its answer must repeat)
    this.edOut = (await S.kv.get('edOut')) || {};
    this.invites = (await S.kv.get('invites')) || {};          // groups and channels I was invited to, not yet answered (2.1)
    this.quiet = new Set(((await S.kv.get('quiet')) || []).filter(x => typeof x === 'string'));   // chats without notifications (this device)
    this.topped = ((await S.kv.get('pins')) || []).filter(x => typeof x === 'string');      // chats kept on top, in this order (this device only)
    await this._finishDeletes();
    // anything that was "on the way" when the app closed goes back to the queue (what another own device holds: its business)
    const here = m => !m.holder || m.holder === this.devId;
    for (const m of await S.messages.byState('sending')) if (here(m)) { m.state = 'pending'; await this._put(m); }
    for (const m of await S.messages.byState('pending')) if (m.file && !m.file.inApp && here(m)) { m.state = 'failed'; await this._put(m); }
    for (const m of await S.messages.byState('receiving')) if (here(m)) { m.state = 'failed'; await this._put(m); }

    const n = this.native.net;
    n.onConnection((sid, remote) => this._incoming(sid, remote));
    n.onData((sid, bytes) => { const s = this.sockets.get(sid); if (s) s.data(bytes); });
    n.onClosed(sid => { const s = this.sockets.get(sid); if (s) { this.sockets.delete(sid); s.ended(); } });
    if (n.onNetChange) n.onNetChange(() => this.netChanged());                       // a phone on another network
    window.addEventListener('online', () => this.netChanged());
    this.native.discovery.onPeer(p => this._discovered(p));
    this.port = await n.listen();
    if (this.info.edition === 'global' && n.setOverlay && (await S.kv.get('overlay'))) this.overlay = !!(await n.setOverlay(true).catch(() => false));
    if (this.info.edition === 'global' && n.setIroh && (await S.kv.get('iroh'))) { const r = (await n.setIroh(true).catch(() => null)) || {}; this.iroh = r.id || null; await this._prevFrom(r); this._irohAllow(); this._tellKey(); }       // told again: some may have linked at home before it was on
    setInterval(() => this._tick(), 5000);
    if (this.profile) this.goOnline();
  }

  /** The person: this device's id, or the first device's when this one is linked to another (see link.js). */
  get myId() { return this.link.person || this.id.id; }
  /** This device (its own key, in every handshake). */
  get devId() { return this.id.id; }

  /** Keeps a message and hands it to the person's other devices. */
  async _put(m) {
    if (this._isGone(m.chat)) return;                          // late, for a chat deleted meanwhile
    m.mt = Math.max(Date.now(), (m.mt || 0) + 1); m.lt = Date.now();
    if (m.file && !m.file.inApp && !m.holder) m.holder = this.devId;          // a file on this device's disk: only this one has it
    await S.messages.put(m);
    this.link.push(m);
  }
  /** Changes a kept message in one go (nothing learnt meanwhile is lost) and tells the person's other devices. */
  async _touch(id, fn) {
    const m = await S.messages.update(id, x => {
      fn(x);
      x.mt = Math.max(Date.now(), (x.mt || 0) + 1); x.lt = Date.now();
      if (x.file && !x.file.inApp && !x.holder) x.holder = this.devId;
    });
    if (m) this.link.push(m);
    return m;
  }
  /** Writes a contact that is still one (something slow may end after it was removed). */
  async _keep(c) { if (this.contacts.has(c.id)) await S.contacts.put(c); }
  async _putGroup(g) { await S.groups.put(g); this.link.pushGroup(g); }

  // ------------------------------------------------------------------ people and their devices

  /** The contacts' other devices, from their signed lists (kept with the contact once checked). */
  _reindex() {
    this.devOwner.clear();
    for (const c of this.contacts.values()) for (const d of c.accDevs || []) if (d.id !== c.id) this.devOwner.set(d.id, c.id);
  }
  /** The person a device belongs to (a contact), or null. */
  personOf(dev) {
    const c = this.contacts.get(dev);
    if (c && (!c.accDevs || c.accDevs.some(d => d.id === dev))) return dev;
    return this.devOwner.get(dev) || null;
  }
  /** A contact's devices (one, unless they linked others). */
  devicesOf(c) { return c.accDevs ? c.accDevs.map(d => d.id) : [c.id]; }
  _connsOf(pid) { const out = []; for (const conn of this.conns.values()) if (conn.peerId === pid) out.push(conn); return out; }
  /** The best live connection with a person: the fastest way, then the liveliest. */
  _conn(pid) {
    let best = null;
    for (const conn of this.conns.values()) if (conn.peerId === pid && (!best || rank(conn) > rank(best) || (rank(conn) === rank(best) && conn.lastRx > best.lastRx))) best = conn;
    return best;
  }
  /** A call, a group call or a game stays with the device of that person it started with. */
  _pinned(pid, k) {
    const p = this.pins.get(pid + '|' + k);
    if (!p || Date.now() - p.at > 3 * 3600000) return null;
    const conn = this.conns.get(p.dev);
    return conn && conn.peerId === pid ? conn : null;
  }

  /**
   * A message this person sent from another of their devices, still waiting for someone this device is connected
   * to (a contact on an older version knows only the first device): sent from here, if still waiting a moment later.
   */
  relay(m) {
    if (m.from !== this.myId || m.state !== 'pending' || !m.todo || !m.todo.some(id => this.isOnline(id))) return;
    setTimeout(async () => {
      const x = await S.messages.get(m.id);
      if (x && x.state === 'pending') for (const id of x.todo || []) if (this.isOnline(id)) await this._deliver(x, id);
    }, 4000);
  }

  /** A contact's newer list of devices (checked): kept, and the devices it leaves out are cut off. */
  async _contactList(c, acc) {
    const v = await this.link.verify(acc);
    if (!v || v.p !== c.id || v.pk !== c.spki) return false;
    const cur = c.acc ? await this.link.verify(c.acc) : null;
    if (cur && cur.ak === v.ak && v.list.v === cur.list.v) return true;
    // an older list, a device taken off it back on (2.4.5), or a list signed with an account key since replaced (2.5.1): refused
    if (!newer(cur, v)) return false;
    c.acc = acc; c.accDevs = v.list.devs.map(d => ({ id: d.id, k: d.k })); c.accV = v.list.v;
    // keys of devices no longer on the list are forgotten
    for (const f of ['irs', 'irv']) if (c[f]) { const o = Object.fromEntries(Object.entries(c[f]).filter(([id]) => c.accDevs.some(d => d.id === id))); if (Object.keys(o).length) c[f] = o; else delete c[f]; }
    await this._keep(c);
    this._reindex();
    for (const conn of [...this.conns.values()]) if (conn.peerId === c.id && !c.accDevs.some(d => d.id === conn.dev)) conn.channel.close();
    this.link.pushContact(c);
    this._irohAllow();
    return true;
  }

  /** Erases this device (it left its person's account, or was taken off the list) and starts again, new. */
  async wipe(why) {
    for (const conn of [...this.conns.values(), ...this.link.mine.values()]) { try { conn.channel.close(); } catch (e) {} }
    if (this.native.net.irohForget) await this.native.net.irohForget().catch(() => {});      // the next person here gets keys of their own
    await S.wipe();
    // another account still on this device keeps the device's own choices; the next start opens it
    if (!A.forget(A.current())) for (const k of Object.keys(localStorage)) if (k.startsWith('sharik.')) localStorage.removeItem(k);
    localStorage.setItem('sharik.wiped', why || '1');
    this.emit('wiped', why);
  }

  goOnline() { this.native.discovery.start(this.me.info()); }

  /** pvFrom: the profile as another own device changed it (kept as is, not sent back). */
  async saveProfile(name, avatar, pvFrom, more) {
    name = String(name).trim().slice(0, 40);
    const pv = pvFrom || ((this.profile && this.profile.pv) || 0) + 1;
    const was = this.profile || {}, wasAway = !!was.away;
    // 2.5.4: the status said to my contacts and "invisible" go with the profile (to my linked devices too)
    const st = more ? cleanStatus(more.st) : cleanStatus(was.st), away = more ? more.away === true : wasAway;
    this.profile = { name, avatar: isAvatar(avatar) ? avatar : 'av:0', pv, ...(st ? { st } : {}), ...(away ? { away } : {}) };
    await S.kv.set('profile', this.profile);
    this.native.discovery.update(this.me.info());
    this.goOnline();
    for (const c of this.conns.values()) c.channel.send({ t: 'prof', name, avatar: this.profile.avatar, pv });
    this._sendStatus();
    if (wasAway && !away) this._backFromAway().catch(() => {});
    if (!pvFrom) this.link.pushProfile();
    if (pvFrom) this.emit('profile');      // changed on another device of mine: the screen shows it (2.5.4)
  }

  /** 2.5.4: a status for my contacts (null: none) and/or "invisible" (true/false); undefined leaves it as it is. */
  async setStatus(st, away) {
    const p = this.profile;
    await this.saveProfile(p.name, p.avatar, 0, { st: st === undefined ? p.st : st, away: away === undefined ? !!p.away : !!away });
  }
  get away() { return !!(this.profile && this.profile.away); }
  /** What a contact said of itself (2.5.4): { st, off }; off = it chose to look offline. */
  statusOf(id) { const c = this.contacts.get(id); return c && this.isOnline(id) ? { st: c.st || null, off: !!c.off } : { st: null, off: false }; }
  /** Online as it is shown: a contact that chose to look offline is shown so, though its messages still come and go. */
  seenOnline(id) { return this.isOnline(id) && !this.statusOf(id).off; }
  _statusMsg() { const p = this.profile || {}; return { t: 'st', ...(p.st ? { s: p.st } : {}), ...(p.away ? { off: true } : {}) }; }
  _sendStatus(conn) {
    const msg = this._statusMsg();
    if (conn) { if (this.contacts.has(conn.peerId)) this._send(conn, msg); return; }
    for (const c of this.conns.values()) if (this.contacts.has(c.peerId)) this._send(c, msg);
  }
  /** Back from "invisible": the receipts of what was read meanwhile go now. */
  async _backFromAway() {
    for (const id of this.contacts.keys()) if (this.isOnline(id)) await this._flushReads(id);
  }
  async _flushReads(peerId) {
    if (this.away) return;
    const unsentReads = (await S.messages.byState('read-unsent')).filter(m => m.from === peerId);
    const ids = unsentReads.map(m => m.id);
    if (ids.length && this.sendTo(peerId, { t: 'read', ids })) for (const m of unsentReads) { m.state = 'read'; await this._touch(m.id, x => { x.state = 'read'; }); }
  }

  // ------------------------------------------------------------------ discovery & reconnecting

  _discovered(p) {
    if (!ID_RE.test(p.id) || p.id === this.devId) return;
    const was = this.nearby.get(p.id);
    this.nearby.set(p.id, { ...p, seen: Date.now() });
    if (this.link.isMine(p.id)) { if (!was) this.emit('nearby'); return; }          // own devices: see link.tick()
    const pid = this.personOf(p.id), c = pid ? this.contacts.get(pid) : null;
    if (c && p.id === c.id && (c.host !== p.host || c.port !== p.port)) { c.host = p.host; c.port = p.port; this._keep(c); }
    if (!was) this.emit('nearby');
    if (c && (!this.conns.has(p.id) || far(this.conns.get(p.id)))) this._maybeConnectDev(c, p.id);
  }

  _maybeConnect(c) { for (const dev of this.devicesOf(c)) this._maybeConnectDev(c, dev); }

  /** One device of a contact (the first one is the contact's own id; their other devices come from their list). */
  _maybeConnectDev(c, dev) {
    const on = this.conns.get(dev);
    if (this.connecting.has(dev)) return;
    if ((this.lastTry.get('old|' + dev) || 0) > Date.now()) return;          // an older version that does not know this linked device
    const near = this.nearby.get(dev)?.port;
    const first = dev === c.id, ir = (c.irs && c.irs[dev]) || (first ? c.ir : null), irv = c.irv && c.irv[dev];
    // away from home: through the virtual network, if both are on one, or the internet by key (the one
    // tried longest ago first); a link over Bluetooth or the internet is replaced by a better one when it answers
    if (!near) {
      const ways = [];
      if (first && this.overlay && c.vpn && (!on || rank(on) < 2)) ways.push(['vpn|' + dev, VPN_EVERY, () => this.connect(dev, c.vpn, c.vport || PORT, false)]);
      if (this.iroh && ir && (!on || rank(on) < 1)) ways.push(['ir|' + dev, IR_EVERY, () => this.connect(dev, 'ir:' + ir, 0, false)]);
      if (this.iroh && irv && irv !== ir && (!on || rank(on) < 1)) ways.push(['irv|' + dev, IR_EVERY, () => this.connect(dev, 'ir:' + irv, 0, false)]);
      const now = Date.now(), due = ways.filter(([k, every]) => now - (this.lastTry.get(k) || 0) >= (this.devId < dev ? every : 2 * every))
        .sort((a, b) => (this.lastTry.get(a[0]) || 0) - (this.lastTry.get(b[0]) || 0));
      if (due.length) { this.lastTry.set(due[0][0], now); due[0][2]().catch(() => {}); }
      if (ways.length) return;
    }
    const host = near ? this.nearby.get(dev).host : first ? c.host : null, port = near || (first ? c.port : 0);
    if (!host || !port || (on && !(far(on) && near))) return;
    // the device with the smaller id calls first; the other one waits a little, then calls too
    const last = this.lastTry.get(dev) || 0;
    const wait = this.devId < dev ? 4000 : 9000;
    if (Date.now() - last < wait) return;
    this.lastTry.set(dev, Date.now());
    this.connect(dev, host, port, false).catch(() => {});
  }

  /** This device moved to another network (2.1.2): contacts are called at once, not at their next turn, and a link that
   *  stays silent since then is given up sooner (it belonged to the network of before). */
  netChanged() {
    const now = Date.now();
    for (const m of [this.lastTry, this.link.lastTry]) for (const k of [...m.keys()]) if (!/^(old|bt|btlook)\|/.test(k)) m.delete(k);
    for (const conn of [...this.conns.values(), ...this.link.mine.values()]) conn.doubt = now;
    this._tick();
  }
  /** Nothing heard for too long; after a change of network, 40 s is enough (the other side says something every 15 s). */
  _silent(conn, now) { return now - conn.lastRx > DEAD || !!(conn.doubt && conn.lastRx <= conn.doubt && now - conn.doubt > 40000); }

  _tick() {
    const now = Date.now();
    let changed = false;
    for (const [id, p] of this.nearby) if (now - p.seen > 14000) { this.nearby.delete(id); changed = true; }
    if (changed) this.emit('nearby');
    for (const c of this.contacts.values()) this._maybeConnect(c);
    this.link.tick();
    this._btTick(now);
    this._prevTick(now);
    for (const conn of this.conns.values()) {
      if (this._silent(conn, now)) { conn.channel.close(); continue; }
      if (now - conn.lastTx > PING) this._send(conn, { t: 'ping' });
    }
    if (this.pairing && now - this.pairing.started > PAIR_TIMEOUT) this.cancelPairing();
    for (const [cid, r] of this.ring) if (now - r.at > 120000) this.ring.delete(cid);
  }

  // ------------------------------------------------------------------ connections

  _wrap(sid, remote) {
    const s = new Socket(this.native, sid, remote);
    this.sockets.set(sid, s);
    return s;
  }

  /** adding: when adding with the code, someone met only through a group counts as not known yet (so both see the code). */
  trust(adding = false) {
    return {
      knows: async (id, spki, acc) => {
        // a newer list of this person's own devices (this device may have been taken off it)
        if (acc && this.link.acct && acc.p === this.link.acct.p) await this.link.onList(acc);
        if (this.link.isMine(id, spki)) return true;                         // one of this person's own devices
        // a device of a contact: its first one (the contact's own id), unless the contact's newer list left it out…
        const c = this.contacts.get(id);
        if (c && C.equal(C.unb64(c.spki), spki)) {
          if (acc) await this._contactList(c, acc);
          if (c.accDevs && !c.accDevs.some(d => d.id === id)) return false;
          return !adding || c.via !== 'group';
        }
        // …or one of their other devices, proved by their signed list (only a newer list than the one kept counts)
        if (!acc) return false;
        const v = await this.link.verify(acc);
        if (!v) return false;
        this.accSeen.set(id, { v, acc, at: Date.now() });
        const pc = this.contacts.get(v.p);
        if (!pc || pc.spki !== v.pk || (adding && pc.via === 'group')) return false;
        await this._contactList(pc, acc);
        const d = (pc.accDevs || []).find(x => x.id === id);
        return !!d && d.k === C.b64(spki);
      },
    };
  }

  /** Calls a device. pair=true: to add it (shows a code); pair='link': to link this device to the person there;
   *  otherwise only for an existing contact (or an own device). peerId null: a device known only by its address
   *  (added by address or key); whoever answers is checked as usual. */
  async connect(peerId, host, port, pair) {
    const key = peerId || 'addr|' + host;
    if (this.connecting.has(key)) throw new Error('busy');
    this.connecting.add(key);
    try {
      const r = isBt(host) ? await this.native.bt.connect(host.slice(3)) : await this.native.net.connect(host, port);
      const sock = this._wrap(r.id, host);
      let res;
      try { res = await initiate(sock, this.me, this.trust(pair)); } catch (e) { sock.close(); throw e; }
      if (!peerId && ID_RE.test(res.peer.id) && res.peer.id !== this.devId) peerId = res.peer.id;
      if (res.peer.id !== peerId) { sock.close(); throw new Error('wrong device'); }
      if (isVpn(host)) { const c = this.contacts.get(peerId); if (c && c.vport !== port) { c.vport = port; this._keep(c); } else if (!c) this.addrPort = port; }
      if (!res.needsCode && pair !== 'link' && pair !== 'offer') { this._register(res, sock, this.devId); return 'connected'; }
      if (!pair) {
        sock.close();
        if (this.link.isMine(peerId)) return 'needs-pair';
        // a linked device and a contact still on an older version (it knows only the first device): reached through that one
        if (this.devId !== this.myId && peerId !== this.myId) { this.lastTry.set('old|' + peerId, Date.now() + 10 * 60000); return 'needs-pair'; }
        const c = this.contacts.get(this.personOf(peerId) || peerId);
        if (c && !c.needsRepair && peerId === c.id) { c.needsRepair = true; await this._keep(c); this.emit('contacts'); }
        return 'needs-pair';
      }
      return await this._pairAsInitiator(res, sock, pair === 'link' || pair === 'offer' ? pair : false);
    } finally { this.connecting.delete(key); }
  }

  /** Adds a device by its address on a virtual network (or the home network, where discovery is blocked).
   *  Its owner must have opened "let me be added by address" first. */
  pairAt(host, port) {
    host = String(host || '').trim().replace(/^\[(.*)\]$/, '$1');
    port = Number(port) || PORT;
    if (!(port > 0 && port < 65536)) return Promise.reject(new Error('bad address'));
    if (!isVpn(host) && !/^(\d{1,3}\.){3}\d{1,3}$/.test(host)) return Promise.reject(new Error('bad address'));
    if (isVpn(host) && !this.overlay) return Promise.reject(new Error('overlay off'));
    return this.connect(null, host, port, true);
  }

  /** Adds a device by its key on the internet (global edition). Its owner must have opened "let me be added" first. */
  pairByKey(key) {
    const k = String(key || '').toLowerCase().match(/[0-9a-f]{64}/);
    if (!k) return Promise.reject(new Error('bad address'));
    if (!this.iroh) return Promise.reject(new Error('internet off'));
    if (k[0] === this.iroh) return Promise.reject(new Error('bad address'));
    return this.connect(null, 'ir:' + k[0], 0, true);
  }

  /** Lets someone add this device by its address or key, for ten minutes (0: stop now); it closes after the first one. */
  openByAddress(on = true) {
    this.addrOpenUntil = on ? Date.now() + ADDR_OPEN : 0;
    this._irohAllow();
    this.emit('addr-open', this.addrOpenUntil);
    return this.addrOpenUntil;
  }

  /** The contacts added with the code (and linked otherwise) learn this device's key; own devices too. */
  _tellKey() {
    if (!this.iroh) return;         // turned off: they keep it, so turning it on again finds everyone (2.1.2; before, they forgot it)
    for (const conn of this.conns.values()) if (!conn.ir && this.isDirect(conn.peerId)) { this._told(conn); this._send(conn, { t: 'ir', key: this.iroh }); }
    for (const conn of this.link.mine.values()) if (!conn.host.startsWith('ir:')) { this._told(conn); this.link._send(conn, { t: 'self-hi', ir: this.iroh }); }
  }

  /** Tells the native side whose keys to let in: the contacts', and anyone's while adding is open. */
  _irohAllow() {
    const n = this.native.net;
    if (!this.iroh || !n.irohAllow) return;
    const keys = [];
    for (const c of this.contacts.values()) if (c.via !== 'group') {
      if (c.ir) keys.push(c.ir);
      // their other devices: only those still on their signed list (a device taken off it is not let in any more)
      const on = id => !c.accDevs || c.accDevs.some(d => d.id === id);
      for (const [id, k] of [...Object.entries(c.irs || {}), ...Object.entries(c.irv || {})]) if (on(id)) keys.push(k);
    }
    keys.push(...this.link.irohKeys());
    const old = [];
    if (this.irohPrev) for (const dev of Object.keys(this.irohPrev.wait)) old.push(...this._keysOf(dev));
    n.irohAllow([...new Set(keys)], Math.max(this.addrOpenUntil, this.link.doorUntil()), [...new Set(old)]).catch(() => {});
  }

  /** The internet by key on or off (global edition): answers this device's key, or null when off. */
  async setIroh(on) {
    const n = this.native.net;
    if (this.info.edition !== 'global' || !n.setIroh) return null;
    const r = (await n.setIroh(!!on).catch(() => null)) || {};
    this.iroh = r.on ? r.id : null;
    await S.kv.set('iroh', !!this.iroh);
    if (this.iroh) { await this._prevFrom(r); this._irohAllow(); }
    else { this.addrOpenUntil = 0; for (const conn of [...this.conns.values()]) if (conn.ir) conn.channel.close(); }
    this._tellKey();     // contacts linked now learn it (or that it is gone), to reach this device later from afar
    this.emit('iroh', this.iroh);
    return this.iroh;
  }

  /**
   * A new key for this device, without cutting anyone off (2.1.2): the key of before keeps answering, beside the new one,
   * for the contacts (and own devices) that do not know the new one yet. Each learns it as soon as it connects, whatever
   * its version and however long it was away; once all have, the key of before stops by itself. One at a time.
   */
  async renewIroh() {
    const n = this.native.net;
    if (!this.iroh || !n.irohRenew || this.irohPrev) return this.iroh;
    const was = this.iroh, r = (await n.irohRenew().catch(() => null)) || {};
    this._irohAllow();          // the native side let nobody in while it changed
    if (!r.on || r.id === was) { if (r.id !== this.iroh) { this.iroh = r.id || null; this.emit('iroh', this.iroh); } return this.iroh; }
    this.iroh = r.id;
    await this._prevFrom(r);
    this._irohAllow();
    this._tellKey();
    this.netChanged();          // its links were closed with the change: called again at once
    this.emit('iroh', this.iroh);
    return this.iroh;
  }

  /** A device's keys on the internet (a contact's, or an own one's). */
  _keysOf(dev) {
    if (this.link.isMine(dev)) { const d = this.link.devs[dev]; return d && d.ir ? [d.ir] : []; }
    const c = this.contacts.get(this.personOf(dev) || dev);
    if (!c || c.via === 'group' || (c.accDevs && !c.accDevs.some(d => d.id === dev))) return [];
    return [dev === c.id ? c.ir : null, (c.irs || {})[dev], (c.irv || {})[dev]].filter(Boolean);
  }
  /** Who may know only the key of before: kept on this device; if that was lost, everyone again (telling twice harms nobody). */
  async _prevFrom(r) {
    // kept but not running (it could not start just now): nobody is forgotten, and it is tried again
    if (!r.old && !r.oldKept) { if (this.irohPrev || await S.kv.get('irohPrev')) await S.kv.set('irohPrev', null); this.irohPrev = null; return; }
    const kept = await S.kv.get('irohPrev');
    if (kept && kept.now === r.id && (!r.old || kept.key === r.old)) { this.irohPrev = kept; this.prevOff = !r.old; return; }
    const devs = [...[...this.contacts.values()].flatMap(c => this.devicesOf(c)), ...Object.keys(this.link.devs || {}).filter(d => d !== this.devId && this.link.isMine(d))];
    this.prevOff = !r.old;
    this.irohPrev = { key: r.old || null, now: r.id, wait: Object.fromEntries(devs.filter(d => this._keysOf(d).length).map(d => [d, 1])) };
    await S.kv.set('irohPrev', this.irohPrev);
  }
  /** What this link was told, and when: the key itself, so a hello sent before the internet was on does not count. */
  _told(conn) { conn.told = { key: this.iroh, at: Date.now() }; }
  /** Says the key arrived, only once it is really kept, and only to someone added with the code. */
  _gotKey(conn, key) { if (this.isDirect(conn.peerId) && this._keysOf(conn.dev).includes(key)) this._send(conn, { t: 'ir-ok', key }); }
  _knowsNew(dev) {
    if (!this.irohPrev || !this.irohPrev.wait[dev]) return;
    delete this.irohPrev.wait[dev];
    S.kv.set('irohPrev', this.irohPrev); this._irohAllow(); this.emit('iroh', this.iroh);
  }
  /** Who has not learnt the new key yet: people's names are for the interface. */
  waitingForKey() { return this.irohPrev ? [...new Set(Object.keys(this.irohPrev.wait).map(d => this.link.isMine(d) ? this.myId : this.personOf(d) || d))] : []; }
  _prevTick(now) {
    const p = this.irohPrev;
    if (!p || !this.iroh || p.now !== this.iroh) return;
    if (this.prevOff && now - (this.prevTry || 0) > 60000) {
      this.prevTry = now;
      this.native.net.setIroh(true).then(r => { if (r && r.old && this.irohPrev === p) { this.prevOff = false; p.key = r.old; S.kv.set('irohPrev', p); this._irohAllow(); } }).catch(() => {});
    }
    for (const dev of Object.keys(p.wait)) {
      if (!this._keysOf(dev).length) { this._knowsNew(dev); continue; }            // removed, or off its person's list
      // a version before 2.1.2 does not say it has the key: something heard from it well after it was told is enough
      const conn = this.conns.get(dev) || this.link.mine.get(dev);
      if (conn && conn.told && conn.told.key === p.now && conn.lastRx - conn.told.at > 20000) this._knowsNew(dev);
    }
    // all know it: the key of before stops, when nothing is going on over its links
    if (!Object.keys(p.wait).length && !this.sending.size && !this.inFiles.size && !(this.busy && this.busy())) this.dropOldKey();
  }
  /** The key of before stops now: whoever has not learnt the new one needs to meet this device at home, or add it again. */
  async dropOldKey() {
    const n = this.native.net;
    if (!this.irohPrev) return;
    this.irohPrev = null;
    await S.kv.set('irohPrev', null);
    if (n.irohDropOld) await n.irohDropOld().catch(() => {});
    this._irohAllow();
    this.netChanged();
    this.emit('iroh', this.iroh);
  }

  /** Virtual networks on or off (global edition): the native side decides; answers whether they are on. */
  async setOverlay(on) {
    const n = this.native.net;
    if (this.info.edition !== 'global' || !n.setOverlay) return false;
    this.overlay = !!(await n.setOverlay(!!on).catch(() => false));
    await S.kv.set('overlay', this.overlay);
    if (!this.overlay) { this.addrOpenUntil = 0; for (const conn of [...this.conns.values()]) if (conn.vpn) conn.channel.close(); }
    this.emit('overlay', this.overlay);
    return this.overlay;
  }

  /** This device on the virtual networks: { global, on, port, addrs }. */
  async overlayInfo() {
    const n = this.native.net;
    if (this.info.edition !== 'global' || !n.overlay) return { global: false, on: false, port: this.port, addrs: [] };
    return n.overlay().catch(() => ({ global: true, on: this.overlay, port: this.port, addrs: [] }));
  }

  async _incoming(sid, remote) {
    const sock = this._wrap(sid, remote);
    let res;
    try { res = await respond(sock, this.me, this.trust()); } catch (e) { sock.close(); return; }
    if (!res.needsCode) { this._register(res, sock, res.peer.id); return; }
    // a stranger through a virtual network: only while this device's owner lets someone add it by address
    if ((isVpn(remote) && !this.overlay) || (isIr(remote) && !this.iroh) || ((isVpn(remote) || isIr(remote)) && !(this.addrOpenUntil > Date.now() || this.link.doorUntil()))) { sock.close(); return; }
    this._pairAsResponder(res, sock, remote);
  }

  _register(res, sock, initiator) {
    const dev = res.peer.id;
    if (this.link.isMine(dev)) { this.link.attach(res, sock); return; }           // one of this person's own devices
    const peerId = this.personOf(dev) || dev;
    const old = this.conns.get(dev);
    const first = !this._connsOf(peerId).some(x => x !== old);      // no other device of theirs connected (a replaced link counts as new)
    const bt = isBt(sock.remote), vpn = isVpn(sock.remote), ir = isIr(sock.remote);
    if (old) {
      // the home network is preferred to a virtual network, and that to Bluetooth (faster; calls need it for video);
      // between two of a kind, both devices called each other at once: both keep the call made by the smaller id
      const rNew = rank({ bt, vpn, ir }), rOld = rank(old);
      const keepOld = rOld !== rNew ? rOld > rNew : old.initiator !== initiator && old.initiator < initiator;
      if (keepOld) { sock.close(); return; }
      old.replaced = true;
      // 2.4.9: what was on the way over the old link ends with it (its close comes when the new one is in its place, and
      // would then be ignored): a file cut off here is failed, so the sender's copy sent again is taken in
      for (const [k, f] of this.inFiles) if (k.startsWith(peerId + '|') && f.dev === dev) this._failIncoming(k, f);
      for (const [k, st] of this.sending) if (k.startsWith(peerId + '|') && st.dev === dev) { st.cancelled = true; st.wake && st.wake(); }
      old.channel.close();
    }
    const conn = { peerId, dev, channel: res.channel, sock, initiator, lastRx: Date.now(), lastTx: Date.now(), host: sock.remote, bt, vpn, ir };
    this.conns.set(dev, conn);
    const ch = res.channel;
    ch.onJson = m => { conn.lastRx = Date.now(); return this._onMessage(conn, m); };
    ch.onChunk = (fid, b) => { conn.lastRx = Date.now(); return this._onChunk(conn, fid, b); };
    sock.onClose = () => this._closed(conn);
    ch.start();
    if (ch.taken) ch.taken();
    const c = this.contacts.get(peerId);
    if (c) {
      c.lastSeen = Date.now(); if (dev === c.id) setAddr(c, sock.remote);
      if (c.needsRepair) c.needsRepair = false;
      this._keep(c);
    }
    // app: this version, so the other side offers only what both know (1.2 did not send it)
    // ir: this device's key on the internet (when on), so a contact added at home reaches it from afar too
    this._send(conn, { t: 'hi', name: this.profile.name, pv: this.profile.pv, app: String(this.info.version || ''), port: this.port, inv: 1, ...(this.iroh && this.isDirect(peerId) ? { ir: this.iroh } : {}) });
    if (this.iroh && this.isDirect(peerId)) this._told(conn);
    this._tellDevKeys(conn);
    if (!first) return;
    this._syncGroups(peerId);
    this.flushOutbox(peerId);
    // asked to talk over the internet while they were away (2.5.2): asked now
    { const c = this.contacts.get(peerId); if (c && c.irAsk && Date.now() - c.irAsk < 7 * 86400000 && this.isDirect(peerId)) this._send(conn, { t: 'ir-ask' }); }
    this.emit('presence', peerId, true);
  }

  // ------------------------------------------------------------------ over the internet, asked from home (2.5.2)
  /** Whether this device can reach the contact from afar: it knows one of its keys on the internet. */
  reachesFar(id) { const c = this.contacts.get(id); return !!c && !!(c.ir || Object.keys(c.irs || {}).length || Object.keys(c.irv || {}).length); }
  /** Asks a contact met at home to turn the internet on too (or to take the global edition), so that both stay in
   *  touch from afar. This device's own must be on (global edition). Kept for a week until they are near. → 'sent' | 'later' | false */
  async askInternet(id) {
    const c = this.contacts.get(id);
    if (!c || !this.isDirect(id) || this.info.edition !== 'global' || !this.iroh) return false;
    c.irAsk = Date.now(); await this._keep(c);
    const conns = this._connsOf(id);
    for (const conn of conns) this._send(conn, { t: 'ir-ask' });
    return conns.length ? 'sent' : 'later';
  }
  /** The answer to that: 'on' (turned on here), 'local' (this edition stays at home), 'later'. */
  async answerInternet(id, ans) {
    if (!this.isDirect(id)) return;
    if (ans === 'on') await this.setIroh(true);
    const ok = ans === 'on' && !!this.iroh;
    for (const conn of this._connsOf(id)) this._send(conn, { t: 'ir-ans', ok, ...(ok ? {} : { why: ans === 'local' ? 'local' : 'later' }) });
  }

  _closed(conn) {
    if (this.conns.get(conn.dev) !== conn) return;
    this.conns.delete(conn.dev);
    const pid = conn.peerId, rest = this._connsOf(pid);
    const c = this.contacts.get(pid);
    if (c) { c.lastSeen = Date.now(); this._keep(c); }
    // what was going on with that device: files on the way, and a call or game held with it
    for (const [k, f] of this.inFiles) if (k.startsWith(pid + '|') && f.dev === conn.dev) this._failIncoming(k, f);
    for (const [k, s] of this.sending) if (k.startsWith(pid + '|') && s.dev === conn.dev) { s.cancelled = true; s.wake && s.wake(); }
    const held = ['call', 'gcall', 'game'].some(k => { const p = this.pins.get(pid + '|' + k); return p && p.dev === conn.dev; });
    if (!rest.length) this.emit('presence', pid, false);
    if (!rest.length || held) this.emit('conn-lost', pid);
    else this.flushOutbox(pid);
  }

  isOnline(id) { return !!this._conn(id); }
  /** 'bt' when the link with this person is Bluetooth, 'vpn' on a virtual network, 'net' the internet by key, 'lan' on Wi-Fi, null when not connected
   *  (the device a call is with, when there is one). */
  via(id) { const c = this._pinned(id, 'call') || this._conn(id); return c ? (c.bt ? 'bt' : c.vpn ? 'vpn' : c.ir ? 'net' : 'lan') : null; }

  // ------------------------------------------------------------------ Bluetooth (phones paired in Android's settings)
  // No shared Wi-Fi: a contact whose phone is paired is reached over Bluetooth, with the same handshake and
  // encryption. Paired devices not known yet are looked at once in a while (a look shows nothing on the other
  // side): Sharik devices among them are linked if they are contacts, or listed to be added with the code.
  async _btTick(now) {
    const bt = this.native.bt;
    if (!bt || this.btBusy || now - (this.btLast || 0) < BT_EVERY) return;
    this.btLast = now; this.btBusy = true;
    try {
      const st = await bt.status();
      if (!st || !st.permitted || !st.enabled) return;
      const lanSeen = id => { const p = this.nearby.get(id); return p && p.port; };
      // contacts already known by their Bluetooth address: the smaller id calls, the other later as a fallback
      for (const c of this.contacts.values()) {
        if (!c.bt || this.isOnline(c.id) || lanSeen(c.id) || this.connecting.has(c.id)) continue;
        const k = 'bt|' + c.id, wait = this.devId < c.id ? BT_EVERY : 3 * BT_EVERY;
        if (now - (this.lastTry.get(k) || 0) < wait) continue;
        this.lastTry.set(k, now);
        await this.connect(c.id, 'bt:' + c.bt, 0, false).catch(() => {});
      }
      // paired devices not linked to a contact yet
      const known = new Set([...this.contacts.values()].map(c => c.bt).filter(Boolean));
      for (const d of (await bt.bonded()) || []) {
        if (known.has(d.mac)) continue;
        const k = 'btlook|' + d.mac;
        if (now - (this.lastTry.get(k) || 0) < BT_LOOK_EVERY) continue;
        this.lastTry.set(k, now);
        await this._btLook(d.mac);
      }
    } catch (e) { /* Bluetooth off or busy: next time */ }
    finally { this.btBusy = false; }
  }

  /** Look at once (not in ten minutes) whether paired phones run Sharik: after pairing one from the app. */
  btLookNow() {
    for (const k of [...this.lastTry.keys()]) if (k.startsWith('btlook|')) this.lastTry.delete(k);
    this.btLast = 0; this._btTick(Date.now());
  }

  async _btLook(mac) {
    let r; try { r = await this.native.bt.connect(mac); } catch (e) { return; }
    const sock = this._wrap(r.id, 'bt:' + mac);
    try {
      const res = await initiate(sock, this.me, this.trust(), { onlyKnown: true });
      const c = this.contacts.get(res.peer.id);
      if (c && c.bt !== mac) { c.bt = mac; this._keep(c); }
      this._register(res, sock, this.devId);
    } catch (e) {
      sock.close();
      // a Sharik device that is not a contact (or met only through a group): offered in "Add a device"
      if (e.peer && e.peer.id !== this.devId) {
        this.nearby.set(e.peer.id, { ...e.peer, host: 'bt:' + mac, port: 0, seen: Date.now() + BT_LOOK_EVERY });
        this.emit('nearby');
      }
    }
  }
  /**
   * Added by me with the code (not only met through a group). A member the group's owner or an admin introduced
   * is known for the group (its messages, calls and games), but private messages, files, calls and games need
   * adding them with the code first, on both sides.
   */
  isDirect(id) { const c = this.contacts.get(id); return !!c && c.via !== 'group'; }
  /** The version a connected device said it runs ('' for 1.2 and older, or not connected). */
  peerApp(id) { const c = this._pinned(id, 'call') || this._conn(id); return c && c.app || ''; }

  _send(conn, obj) { conn.lastTx = Date.now(); return conn.channel.send(obj).catch(() => {}); }
  /** A piece of a call's voice (calls over Bluetooth): skipped rather than queued when the link is gone. */
  sendVoice(peerId, cid, bytes) { const c = this._pinned(peerId, 'call') || this._conn(peerId); if (!c) return false; c.lastTx = Date.now(); c.channel.sendChunk('v:' + cid, bytes).catch(() => {}); return true; }
  /** A piece of a call's video (calls over the internet by key), the same way. */
  sendVideo(peerId, cid, bytes) { const c = this._pinned(peerId, 'call') || this._conn(peerId); if (!c) return false; c.lastTx = Date.now(); c.channel.sendChunk('w:' + cid, bytes).catch(() => {}); return true; }
  /**
   * To a person: a call rings on all their devices (the one that answers keeps it, the others stop); a call, group
   * call or game goes on with the device it started with; anything else to the best link with them.
   */
  sendTo(peerId, obj) {
    const k = pinKind(obj.t);
    if (obj.t === 'call') {
      const all = this._connsOf(peerId);
      if (!all.length) return false;
      if (all.length > 1) this.ring.set(obj.cid, { pid: peerId, devs: new Set(all.map(c => c.dev)), at: Date.now() });
      else this.pins.set(peerId + '|call', { dev: all[0].dev, at: Date.now() });
      for (const c of all) this._send(c, obj);
      return true;
    }
    if (k === 'call' && obj.t === 'call-end' && this.ring.has(obj.cid)) {          // hung up before anyone answered: all of them stop
      const r = this.ring.get(obj.cid); this.ring.delete(obj.cid);
      for (const c of this._connsOf(peerId)) if (r.devs.has(c.dev)) this._send(c, obj);
      return true;
    }
    const c = (k && this._pinned(peerId, k)) || this._conn(peerId);
    if (!c) return false;
    if (k) this.pins.set(peerId + '|' + k, { dev: c.dev, at: Date.now() });
    this._send(c, obj);
    return true;
  }

  /** A call, group call or game message from one of a person's devices: that device is the one it is with.
   *  false: the message is not for the call (another device of theirs declined while the others still ring). */
  _pinFrom(conn, m) {
    const k = pinKind(m.t), pid = conn.peerId;
    if (!k) return true;
    const r = k === 'call' && this.ring.get(m.cid);
    if (r && r.pid === pid) {
      if (m.t === 'call-no' || m.t === 'call-busy') {
        r.devs.delete(conn.dev);
        if (r.devs.size) return false;
        this.ring.delete(m.cid);
      } else {
        this.ring.delete(m.cid);
        for (const c of this._connsOf(pid)) if (c !== conn && r.devs.has(c.dev)) this._send(c, { t: 'call-end', cid: m.cid, other: true });
      }
    }
    this.pins.set(pid + '|' + k, { dev: conn.dev, at: Date.now() });
    return true;
  }

  // ------------------------------------------------------------------ pairing (adding a contact)
  // Both devices show the same 6-digit code; each user confirms that it matches. Someone in the middle
  // could only get matching codes by luck (one in a million), so a match proves the two are talking directly.

  _pairState(p) { this.emit('pair', p ? { role: p.role, peer: p.peer, code: p.code, step: p.step, error: p.error, link: !!p.link, qr: !!p.qr, offer: !!p.offer, central: !!p.asCentral } : null); }

  /** mode: false (adding a contact), 'link' (this new device asks the central one), 'offer' (the central one calls a new
   *  device whose code it scanned, 2.1.1). */
  async _pairAsInitiator(res, sock, mode) {
    if (this.pairing) { sock.close(); throw new Error('busy'); }
    const link = !!mode, offer = mode === 'offer';
    const p = this.pairing = { role: 'out', peer: res.peer, spki: res.peerSpki, code: res.code, channel: res.channel, sock, step: 'wait', started: Date.now(), mine: false, theirs: false, link, offer, asCentral: offer };
    this._pairState(p);
    // linking by the QR code: the proof that this device saw the code, for the very device it names (see link.js)
    const qr = offer ? await this.link.qrAdmitProof(res) : link ? await this.link.qrProof(res) : null;
    if (offer && !qr) { this._endPair(p, 'failed'); return 'failed'; }
    res.channel.send({ t: 'pair-req', ...(link ? { link: true } : {}), ...(offer ? { offer: true } : {}), ...(qr ? { qr } : {}) });
    let first;
    try { first = await res.channel.nextJson(30000); } catch (e) { this._endPair(p, 'failed'); return 'failed'; }
    if (first.t !== 'pair-shown') { this._endPair(p, first.t === 'pair-busy' ? 'busy' : 'cancelled'); return 'refused'; }
    p.step = 'compare';
    this._pairListen(p);
    // the other side took the proof: this side called exactly the device the code named, so there is nothing to compare
    if (qr && first.qr === true) { this.link.qrJoin = null; this.link.qrAdmit = null; p.qr = true; await this.confirmPairing(true); return 'pairing'; }
    this._pairState(p);
    return 'pairing';
  }

  async _pairAsResponder(res, sock, host) {
    const f = this.pairFails.get(host);
    let req;
    try { req = await res.channel.nextJson(15000); } catch (e) { sock.close(); return; }
    if (req.t !== 'pair-req') { sock.close(); return; }
    // a device asking to be linked to this person: only while linking is open here (the central device)
    const link = req.link === true, offer = link && req.offer === true;     // offer: a central device that scanned this new one's code (2.1.1)
    if (this.pairing || (f && f.until > Date.now()) || !this.profile || (link && !offer && !(this.link.central && this.link.openUntil())) || (offer && !this.link.offerOpen()) || (!link && (isVpn(host) || isIr(host)) && !(this.addrOpenUntil > Date.now()))) {
      res.channel.send({ t: 'pair-busy' }); await res.channel.flush().catch(() => {}); sock.close(); return;
    }
    // the QR code: a request that proves it saw this screen's code needs only a yes to the name; a wrong proof is refused
    let qr = false;
    if (offer || (link && req.qr !== undefined)) {
      qr = offer ? await this.link.qrOfferCheck(res, req.qr) : await this.link.qrCheck(res, req.qr);
      if (!qr) {
        const g = this.pairFails.get(host) || { n: 0, until: 0 }; g.n++; if (g.n >= 3) g.until = Date.now() + Math.min(30, 2 ** (g.n - 3)) * 60000; this.pairFails.set(host, g);
        res.channel.send({ t: 'pair-busy' }); await res.channel.flush().catch(() => {}); sock.close(); return;
      }
    }
    const p = this.pairing = { role: 'in', peer: res.peer, spki: res.peerSpki, code: res.code, channel: res.channel, sock, host, step: 'compare', started: Date.now(), mine: false, theirs: false, link, qr, offer, asCentral: link && !offer };
    res.channel.send({ t: 'pair-shown', ...(qr ? { qr: true } : {}) });
    this._pairState(p);
    this._pairListen(p);
    this.native.attention && this.native.attention('شارك', res.peer.name);
  }

  _pairListen(p) {
    // Both said yes, and this side is still writing the contact down: what the other one already says (its hello with its
    // key on the internet, a first message) waits for the link to be ready, in order; it was lost before 2.1.2.
    const ready = new Promise(r => { p.channel.taken = r; });
    const listen = p.channel.onJson = async m => {
      if (p.step === 'done') { await ready; return p.channel.onJson !== listen ? p.channel.onJson(m) : undefined; }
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
    if (!ok) { if (p.offer && p.role === 'in') this.link.closeOffer(); p.channel.send({ t: 'pair-no' }); this._endPair(p, 'cancelled', true); return; }     // a refused code is not offered again
    p.mine = true;
    p.channel.send({ t: 'pair-ok', name: this.profile.name, avatar: this.profile.avatar, pv: this.profile.pv, ...(p.link ? { dn: this.link._me().n } : {}) });
    p.step = 'wait-other';
    this._pairState(p);
    await this._pairMaybeDone(p);
  }

  cancelPairing() { const p = this.pairing; if (!p) return; try { p.channel.send({ t: 'pair-no' }); } catch (e) {} this._endPair(p, 'cancelled', true); }

  async _pairMaybeDone(p) {
    if (!(p.mine && p.theirs) || p.step === 'done') return;
    p.step = 'done';
    if (p.link) {           // linking a device of this person, not adding a contact
      this.pairing = null;
      this._pairState({ ...p, step: 'done' });
      await this.link.paired(p);
      return;
    }
    const prev = this.contacts.get(p.peer.id);
    const tp = p.theirProfile || {};
    const c = {
      ...(prev || {}), id: p.peer.id, spki: C.b64(p.spki), name: cleanName(tp.name) || p.peer.name || '?', type: p.peer.type,
      avatar: isAvatar(tp.avatar) ? tp.avatar : (prev && prev.avatar) || null, pv: Number(tp.pv) || 0,
      host: isBt(p.sock.remote) || isVpn(p.sock.remote) || isIr(p.sock.remote) ? (prev && prev.host) || null : p.sock.remote, bt: isBt(p.sock.remote) ? p.sock.remote.slice(3) : (prev && prev.bt) || null,
      vpn: isVpn(p.sock.remote) ? p.sock.remote : (prev && prev.vpn) || null,
      ir: isIr(p.sock.remote) ? p.sock.remote.slice(3) : (prev && prev.ir) || null,
      port: (this.nearby.get(p.peer.id) || {}).port || (prev && prev.port) || 0,
      via: 'code', added: (prev && prev.added) || Date.now(), paired: Math.max(Date.now(), (this.gone[p.peer.id] || 0) + 1), lastSeen: Date.now(), needsRepair: false,
    };
    if (prev && prev.spki !== c.spki) { c.keyChanged = Date.now(); }
    if (isVpn(p.sock.remote) && p.role === 'out' && this.addrPort) { c.vport = this.addrPort; this.addrPort = 0; }
    if ((isVpn(p.sock.remote) || isIr(p.sock.remote)) && p.role === 'in') { this.addrOpenUntil = 0; this.emit('addr-open', 0); }     // one device added: the window closes
    if (p.peer.acc) { const v = await this.link.verify(p.peer.acc); if (v && v.p === c.id && v.pk === c.spki) { c.acc = p.peer.acc; c.accDevs = v.list.devs.map(d => ({ id: d.id, k: d.k })); c.accV = v.list.v; } }
    this.contacts.set(c.id, c);
    await this._keep(c);
    this._reindex();
    this.link.pushContact(c);
    this._irohAllow();
    if (!prev || prev.via === 'group') await this.addSystem(c.id, 'added');
    this.pairing = null;
    this._pairState({ ...p, step: 'done' });
    this.emit('contacts');
    // this pairing channel becomes the normal connection
    this._register({ peer: p.peer, channel: p.channel }, p.sock, p.role === 'out' ? this.devId : p.peer.id);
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

  async renameContact(id, nick) { const c = this.contacts.get(id); if (!c) return; c.nick = String(nick || '').trim().slice(0, 40) || undefined; await this._keep(c); this.link.pushContact(c); this.emit('contacts'); }

  // Deleting a contact or a group (2.2). What was deleted, and when, is written down first and told to the person's other
  // devices, now or when they are back: one that was off does not bring it back, and if the app is closed half way the
  // next start finishes it. Added again later, it is newer than its deletion.
  /** Since when a contact or a group has been here. */
  _since(x) { return x.owner ? Number(x.created) || 0 : Math.max(Number(x.paired) || 0, Number(x.added) || 0); }
  _isGone(chat) { return !!this.gone[chat] && !this.contacts.has(chat) && !this.groups.has(chat); }
  async _markGone(id, at) {
    if ((this.gone[id] || 0) >= at) return;
    this.gone[id] = at;
    const old = Object.entries(this.gone).sort((a, b) => a[1] - b[1]);
    for (const [k] of old.slice(0, Math.max(0, old.length - GONE_MAX))) delete this.gone[k];
    await S.kv.set('gone', this.gone);
  }
  /** A chat's messages and everything kept for them; looked at again afterwards. → true when nothing is left */
  async _purge(chat) {
    for (let i = 0; i < 3; i++) {
      const ids = await S.messages.deleteChat(chat);
      let rx = false, ed = false;
      for (const id of ids) {
        this.outFiles.delete(id); this.link.blobWait.delete(id);
        if (this.rxOut && this.rxOut[id]) { delete this.rxOut[id]; rx = true; }
        if (this.edOut && this.edOut[id]) { delete this.edOut[id]; ed = true; }
      }
      if (rx) await S.kv.set('rxOut', this.rxOut);
      if (ed) await S.kv.set('edOut', this.edOut);
      if (!await S.messages.last(chat)) return true;
    }
    return false;
  }
  /** What a deleted chat leaves besides its messages. */
  async _forget(id) {
    await this.pin(id, false);
    if (this.quiet.delete(id)) await S.kv.set('quiet', [...this.quiet]);
    const inv = Object.values(this.invites).filter(i => i.by === id);
    if (inv.length) { for (const i of inv) delete this.invites[i.gid]; this._saveInvites(); }
    await S.blobs.del('vdraft:' + id);
  }
  /** At the start: deletions the app did not get to finish, and files that older versions left behind. */
  async _finishDeletes() {
    for (const [id, at] of Object.entries(this.gone)) {
      const c = this.contacts.get(id), g = this.groups.get(id);
      if (c && this._since(c) <= at) { this.contacts.delete(id); await S.contacts.del(id); }
      if (g && this._since(g) <= at) { this.groups.delete(id); await S.groups.del(id); }
      if (this._isGone(id)) await this._purge(id);
    }
    this._reindex();
    await S.sweepBlobs().catch(e => console.error(e));
  }
  /** The groups and channels shared with someone. */
  sharedWith(id) { return [...this.groups.values()].filter(g => !g.closed && !g.removed && g.members.includes(id)); }

  /**
   * Removes a contact: the chat, its photos and files kept in the app, its keys. Someone still in a group with me stays
   * known for that group only, as any member I never added. at: when another device of this person removed it (and from:
   * the link it came over). → true once it is checked that nothing is left
   */
  async removeContact(id, at, from) {
    const c = this.contacts.get(id);
    if (!c) return true;
    at = at || Math.max(Date.now(), this._since(c) + 1);
    await this._markGone(id, at);
    for (const conn of this._connsOf(id)) {
      this._send(conn, { t: 'bye' });
      conn.channel.onJson = conn.channel.onChunk = () => {};          // nothing more is taken from it
      setTimeout(() => conn.channel.close(), 300);
    }
    for (const [k, s] of this.sending) if (k.startsWith(id + '|')) { s.cancelled = true; s.wake && s.wake(); }
    for (const [k, f] of this.inFiles) if (k.startsWith(id + '|')) await this._failIncoming(k, f);
    this.contacts.delete(id);
    const member = this.sharedWith(id).length ? { id, spki: c.spki, name: c.name, avatar: c.avatar || null, pv: c.pv || 0, via: 'group', introducedBy: c.introducedBy || null, added: at + 1 } : null;
    await S.contacts.del(id);
    if (member) { this.contacts.set(id, member); await S.contacts.put(member); }
    this._reindex();
    this._irohAllow();
    await this._forget(id);
    let ok = await this._purge(id);
    this.link.pushGone(id, at, from);
    const left = await S.contacts.get(id);
    ok = ok && (member ? !!left && left.via === 'group' : !left);
    // something already under way may still end after this: once more when its links are closed
    setTimeout(() => { const x = this.contacts.get(id); if (!x || x.via === 'group') this._purge(id).catch(() => {}); }, 3000);
    this.emit('gone', id);
    this.emit('contacts');
    return ok;
  }
  /** Another device of this person deleted it, at that time: here too, unless it was added again since. */
  async learnGone(id, at, from) {
    const x = this.contacts.get(id) || this.groups.get(id);
    if (x && this._since(x) <= at) { if (this.groups.has(id)) await this.dropGroup(id, at, from); else await this.removeContact(id, at, from); return; }
    if ((this.gone[id] || 0) >= at) return;
    await this._markGone(id, at);
    if (this._isGone(id)) await this._purge(id);
    this.link.pushGone(id, at, from);
  }

  displayName(id) {
    if (id === this.myId) return this.profile.name;
    const c = this.contacts.get(id);
    return c ? (c.nick || c.name) : '?';
  }

  /**
   * A group, or a channel (kind 'channel': only the owner and the admins post; the others follow it, react, and see
   * nobody but the owner and the admins). Those chosen are invited: they are in it, and the others see them, only once
   * they accept (2.1). A contact still on an older version gets the invitation once it is updated.
   */
  async createGroup(name, memberIds, kind = 'group') {
    const chan = kind === 'channel';
    const g = { id: 'g:' + C.randomId(), name: cleanName(name) || '…', owner: this.myId, members: [this.myId],
      invited: [...new Set(memberIds)].filter(id => this.isDirect(id)).slice(0, chan ? CHANNEL_MAX : GROUP_MAX - 1), v: 1, created: Date.now() };
    if (chan) { g.kind = 'channel'; g.mode = 'admins'; }
    this.groups.set(g.id, g);
    await this._putGroup(g);
    await this.addSystem(g.id, chan ? 'channel-created' : 'group-created');
    for (const id of g.invited) this._invite(g, id);
    this.emit('contacts');
    return g;
  }
  isChannel(g) { if (typeof g === 'string') g = this.groups.get(g); return !!g && g.kind === 'channel'; }
  staff(g, id = this.myId) { const r = this.role(g, id); return r === 'owner' || r === 'admin'; }
  /** How many follow a channel: counted by its owner and admins, told to the others. */
  followers(g) { return !g ? 0 : this.staff(g) ? g.members.filter(id => !this.staff(g, id)).length : Number(g.count) || 0; }

  // ------------------------------------------------------------------ invitations (2.1)
  _canInvite(pid) { return this._connsOf(pid).some(c => c.inv); }
  /** It said itself, on a live link, that it is a version before invitations, and was never seen with a newer one:
   *  saying nothing yet (a link just made) is not enough to be taken for one (2.1.2). */
  _beforeInvites(pid) {
    const c = this.contacts.get(pid), l = this._connsOf(pid);
    // only a contact added in person (2.4.5): one met in a group can never put me in a group without asking
    return this.isDirect(pid) && !(c && c.inv) && l.some(x => x.hi) && !l.some(x => x.inv);
  }
  /** Sends the invitation: the group's name and kind, who invites, and how many are in it; nobody's name or key. */
  _invite(g, pid) {
    if (!this.isOnline(pid) || !this._canInvite(pid)) return false;
    return this.sendTo(pid, { t: 'g-invite', g: { id: g.id, name: g.name, kind: g.kind || 'group', owner: g.owner }, n: g.kind === 'channel' ? this.followers(g) : g.members.length });
  }
  /** On a contact's hello: the invitations it still has to answer, and my answers it has not had yet. */
  _invitesFor(pid) {
    for (const g of this.groups.values()) if (!g.closed && !g.removed && this.staff(g) && (g.invited || []).includes(pid)) this._invite(g, pid);
    for (const inv of Object.values(this.invites)) if (inv.by === pid) {
      if (inv.ok) this.sendTo(pid, { t: 'g-accept', g: inv.gid });
      else if (inv.no && this.sendTo(pid, { t: 'g-decline', g: inv.gid })) { delete this.invites[inv.gid]; this._saveInvites(); }
    }
    // a channel's follower back: how the posts were received since (counts only)
    for (const g of this.groups.values()) if (this.isChannel(g) && !g.closed && this.staff(g) && g.members.includes(pid) && !this.staff(g, pid)) this._rxSumsTo(g, pid);
  }
  _saveInvites() { S.kv.set('invites', this.invites); this.emit('invites'); }
  pendingInvites() { return Object.values(this.invites).filter(i => !i.no).sort((a, b) => b.at - a.at); }

  async _onInvite(from, m) {
    const gm = m && m.g;
    if (!this.isDirect(from) || !gm || !GID_RE.test(gm.id || '') || !ID_RE.test(gm.owner || '')) return;
    const had = this.groups.get(gm.id);
    if (had && !had.removed && !had.closed) return;                       // already in it
    const old = this.invites[gm.id];
    if (!old && Object.keys(this.invites).length >= INVITES_MAX) return;
    if (old && old.no) return;                                            // declined: the answer is on its way
    this.invites[gm.id] = { gid: gm.id, name: cleanName(gm.name) || '…', kind: gm.kind === 'channel' ? 'channel' : 'group', owner: gm.owner, by: from,
      n: Math.max(0, Math.min(100000, Math.floor(Number(m.n)) || 0)), at: old ? old.at : Date.now(), ok: old ? !!old.ok : false };
    this._saveInvites();
    if (!old) this.emit('invited', this.invites[gm.id]);
    else if (old.ok) this.sendTo(from, { t: 'g-accept', g: gm.id });
  }
  /** Yes: the one who invited puts me in (now or when back), and sends me the group. */
  async acceptInvite(gid) {
    const inv = this.invites[gid]; if (!inv || inv.no) return false;
    inv.ok = true; this._saveInvites();
    this.sendTo(inv.by, { t: 'g-accept', g: gid });
    return true;
  }
  async declineInvite(gid) {
    const inv = this.invites[gid]; if (!inv) return false;
    if (this.sendTo(inv.by, { t: 'g-decline', g: gid })) delete this.invites[gid]; else inv.no = true;
    this._saveInvites();
    return true;
  }
  async _onAccept(from, gid) {
    const g = this.groups.get(gid);
    if (!g || g.closed || !this.staff(g) || !(g.invited || []).includes(from) || !this.isDirect(from)) return;
    if (g.members.length >= (this.isChannel(g) ? CHANNEL_MAX : GROUP_MAX)) return;
    g.invited = g.invited.filter(x => x !== from);
    if (!g.members.includes(from)) g.members.push(from);
    g.banned = (g.banned || []).filter(x => x !== from);
    g.v++;
    await this._putGroup(g);
    await this.addSystem(g.id, this.isChannel(g) ? 'follower-joined' : 'member-joined', { who: from });
    for (const id of g.members) if (id !== this.myId) this._sendGroup(id, g);
    this.emit('contacts');
  }
  async _onDecline(from, gid) {
    const g = this.groups.get(gid);
    if (!g || !(g.invited || []).includes(from)) return;
    g.invited = g.invited.filter(x => x !== from);
    if (this.staff(g)) { g.v++; await this._putGroup(g); for (const id of g.members) if (id !== this.myId && this.staff(g, id)) this._sendGroup(id, g); }
    await this.addSystem(g.id, 'invite-declined', { who: from });
    this.emit('contacts');
  }
  _onUninvite(from, gid) {
    const inv = this.invites[gid];
    if (inv && (inv.by === from || inv.owner === from)) { delete this.invites[gid]; this._saveInvites(); }
  }

  // ------------------------------------------------------------------ chats without notifications (this device)
  isQuiet(chat) { return this.quiet.has(chat); }
  async setQuiet(chat, on) { if (on) this.quiet.add(chat); else this.quiet.delete(chat); await S.kv.set('quiet', [...this.quiet]); this.emit('contacts'); }

  // Group rules (1.3). The creator ("owner") can name admins; owner and admins can add, remove and ban members and
  // limit what a member posts (slow: one message every 5 minutes; muted: none). Only the owner chooses who may post
  // at all (everyone / admins / only the owner / chosen members), names admins, and deletes the group (it then stays
  // on the members' devices, read-only). Every device enforces the rules on what it receives, so a device cannot
  // post around them; a device still on 1.2 does not know the rules (it only follows the owner's member list).
  role(g, id) { return !g ? null : id === g.owner ? 'owner' : (g.admins || []).includes(id) ? 'admin' : g.members.includes(id) ? 'member' : null; }

  /** May `id` post in group g now? {ok} or {ok: false, why: 'closed'|'removed'|'mode'|'muted'|'slow', wait}. */
  canPost(gid, id = this.myId) {
    const g = this.groups.get(gid);
    if (!g) return { ok: false, why: 'removed' };
    if (g.closed) return { ok: false, why: 'closed' };
    if (!g.members.includes(id) || (g.banned || []).includes(id)) return { ok: false, why: 'removed' };
    const r = this.role(g, id);
    if (r === 'owner') return { ok: true };
    if (g.kind === 'channel') return r === 'admin' ? { ok: true } : { ok: false, why: 'channel' };
    const mode = g.mode || 'all';
    if (mode === 'owner') return { ok: false, why: 'mode' };
    if (mode === 'admins' && r !== 'admin') return { ok: false, why: 'mode' };
    if (mode === 'list' && r !== 'admin' && !(g.posters || []).includes(id)) return { ok: false, why: 'mode' };
    if (r === 'admin') return { ok: true };
    const lim = (g.limits || {})[id];
    if (lim === 'mute') return { ok: false, why: 'muted' };
    if (lim === 'slow') {
      const last = this.lastPost.get(gid + '|' + id) || 0, wait = last + SLOW_MS - Date.now();
      if (wait > 0) return { ok: false, why: 'slow', wait };
    }
    return { ok: true };
  }

  /**
   * Changes a group: { name, add, remove, ban, unban, admin, unadmin, mode, posters, limit: {id: 'slow'|'mute'|''} }.
   * Each change is checked against the role of this device; what it may not do is ignored.
   */
  async updateGroup(gid, ch = {}) {
    const g = this.groups.get(gid);
    const me = this.role(g, this.myId);
    if (!g || g.closed || (me !== 'owner' && me !== 'admin')) return;
    const owner = me === 'owner', before = [...g.members], chan = g.kind === 'channel';
    g.admins ||= []; g.banned ||= []; g.posters ||= []; g.limits ||= {}; g.invited ||= [];
    const plain = id => id !== g.owner && (owner || !g.admins.includes(id));       // what an admin may touch
    if (owner && ch.name) g.name = cleanName(ch.name) || g.name;
    // added = invited: in it once they accept (2.1)
    const asked = [];
    for (const id of ch.add || []) if (this.isDirect(id) && !g.members.includes(id) && !g.invited.includes(id) && g.members.length + g.invited.length < (chan ? CHANNEL_MAX : GROUP_MAX)) { g.invited.push(id); asked.push(id); g.banned = g.banned.filter(x => x !== id); }
    const unasked = (ch.uninvite || []).filter(id => g.invited.includes(id));
    g.invited = g.invited.filter(id => !unasked.includes(id));
    for (const id of [...(ch.remove || []), ...(ch.ban || [])]) if (g.members.includes(id) && plain(id) && id !== this.myId) {
      g.members = g.members.filter(x => x !== id); g.admins = g.admins.filter(x => x !== id); g.posters = g.posters.filter(x => x !== id); delete g.limits[id];
    }
    for (const id of ch.ban || []) if (plain(id) && id !== this.myId && !g.banned.includes(id)) g.banned.push(id);
    for (const id of ch.unban || []) g.banned = g.banned.filter(x => x !== id);
    if (owner) {
      for (const id of ch.admin || []) if (g.members.includes(id) && id !== g.owner && !g.admins.includes(id)) { g.admins.push(id); delete g.limits[id]; }
      for (const id of ch.unadmin || []) g.admins = g.admins.filter(x => x !== id);
      if (!chan && ['all', 'admins', 'owner', 'list'].includes(ch.mode)) g.mode = ch.mode;
      if (!chan && Array.isArray(ch.posters)) g.posters = ch.posters.filter(id => g.members.includes(id));
    }
    for (const [id, v] of Object.entries(ch.limit || {})) if (g.members.includes(id) && plain(id)) { if (v === 'slow' || v === 'mute') g.limits[id] = v; else delete g.limits[id]; }
    // its picture (2.4.0): one of the group emblems or a photo, by the owner or an admin; who lets someone into its call
    const picNow = g.pic || null;
    if (ch.pic !== undefined) g.pic = groupPic(ch.pic) ? ch.pic : null;
    if (!chan && ['any', 'staff'].includes(ch.callJoin)) g.callJoin = ch.callJoin;
    if (owner && !chan && typeof ch.teams === 'boolean') g.teams = ch.teams;      // teams in its games (2.4.2): the owner only
    g.v++;
    await this._putGroup(g);
    const gone = before.filter(id => !g.members.includes(id));
    for (const id of gone) await this.addSystem(g.id, (ch.ban || []).includes(id) ? 'member-banned' : 'member-removed', { who: id });
    for (const id of asked) await this.addSystem(g.id, 'member-invited', { who: id });
    if ((g.pic || null) !== picNow) await this.addSystem(g.id, 'group-pic', { who: this.myId });
    // everyone, and those just removed (so they know)
    for (const id of new Set([...g.members, ...gone])) if (id !== this.myId) this._sendGroup(id, g);
    for (const id of asked) this._invite(g, id);
    for (const id of unasked) this.sendTo(id, { t: 'g-uninvite', g: g.id });
    this.emit('contacts');
  }

  /** The owner deletes the group: it stays on the members' devices, read-only, and is gone from this one. */
  async deleteGroup(gid) {
    const g = this.groups.get(gid);
    if (!g || g.owner !== this.myId) return false;
    g.closed = true; g.v++;
    for (const id of g.members) if (id !== this.myId) this._sendGroup(id, g);
    return this.dropGroup(gid);
  }

  /** Gone from this device, and the person's others (at, from: see removeContact). → true once nothing is left */
  async dropGroup(gid, at, from) {
    const g = this.groups.get(gid);
    if (!g) return true;
    at = at || Math.max(Date.now(), this._since(g) + 1);
    await this._markGone(gid, at);
    this.groups.delete(gid);
    await S.groups.del(gid);
    await this._forget(gid);
    const ok = await this._purge(gid) && !(await S.groups.get(gid));
    this.link.pushGone(gid, at, from);
    setTimeout(() => { if (this._isGone(gid)) this._purge(gid).catch(() => {}); }, 3000);
    this.emit('gone', gid);
    this.emit('contacts');
    return ok;
  }

  async leaveGroup(gid) {
    const g = this.groups.get(gid);
    if (!g) return true;
    if (!g.closed && !g.removed) for (const id of g.members) if (id !== this.myId) this.sendTo(id, { t: 'g-leave', g: gid });
    return this.dropGroup(gid);
  }

  /** The group as sent to one person. A channel's follower learns only the owner and the admins (and itself), and how many follow. */
  _groupMsg(g, peerId) {
    const staff = !!peerId && this.staff(g, peerId), follower = g.kind === 'channel' && !staff;
    const ids = follower ? g.members.filter(id => this.staff(g, id) || id === peerId) : g.members;
    const members = ids.map(id => id === this.myId
      ? { id, name: this.profile.name, spki: this.link.acct ? this.link.acct.pk : C.b64(this.me.spki) }
      : { id, name: this.displayName(id), spki: (this.contacts.get(id) || {}).spki }).filter(m => m.spki);
    const out = { id: g.id, name: g.name, v: g.v, owner: g.owner, members, admins: g.admins || [], banned: follower ? [] : g.banned || [], mode: g.mode || 'all', posters: g.posters || [], limits: follower ? {} : g.limits || {}, closed: !!g.closed };
    if (g.pic) out.pic = g.pic;
    if (g.callJoin) out.callJoin = g.callJoin;
    if (g.kind !== 'channel') out.teams = g.teams !== false;
    if (g.kind === 'channel') { out.kind = 'channel'; out.count = this.followers(g); }
    if (staff) out.invited = g.invited || [];                // who is asked and has not answered: for those who run it
    return { t: 'group', g: out };
  }
  // to each device of that person: the one that accepted an invitation has to get it, whichever is connected first
  _sendGroup(peerId, g) { const all = this._connsOf(peerId); if (all.length) { const o = this._groupMsg(g, peerId); for (const c of all) this._send(c, o); } }

  /** The owner and the admins send each member the group, with the other members' names and public keys. */
  _syncGroups(peerId) {
    if (!this.isOnline(peerId)) return;
    for (const g of this.groups.values()) {
      const r = this.role(g, this.myId);
      if ((r !== 'owner' && r !== 'admin') || g.removed || !g.members.includes(peerId)) continue;
      this._sendGroup(peerId, g);
    }
  }

  async _onGroup(from, gm) {
    if (!gm || !GID_RE.test(gm.id) || !Array.isArray(gm.members) || gm.members.length > (gm.kind === 'channel' ? CHANNEL_MAX : GROUP_MAX)) return;
    const prev = this.groups.get(gm.id);
    // a new one: only if I said yes to its invitation (a device before 2.1 still adds straight away, as it always did)
    // (or back in it after being removed: asked again too)
    const putsMeIn = gm.members.some(x => x && x.id === this.myId);
    if ((!prev || (prev.removed && putsMeIn)) && putsMeIn) { const inv = this.invites[gm.id]; if (!(inv && inv.ok) && (gm.kind === 'channel' || (prev && prev.kind === 'channel') || !this._beforeInvites(from))) return; }
    // its version: a whole number, and a step forward of reasonable size (2.4.5): one far ahead would freeze the group,
    // every later change of its owner then taken for an old one
    const v = Number(gm.v) || 1;
    if (!Number.isSafeInteger(v) || v < 1 || v > (prev ? (Number.isSafeInteger(prev.v) ? prev.v : 0) + 1000 : 1000000)) return;
    if (prev && prev.v >= v) return;
    const list = x => Array.isArray(x) ? x.filter(id => ID_RE.test(id)).slice(0, CHANNEL_MAX) : [];
    const ids = [];
    for (const m of gm.members) if (m && ID_RE.test(m.id) && !ids.includes(m.id)) ids.push(m.id);
    const nu = {
      owner: prev ? prev.owner : (ID_RE.test(gm.owner || '') ? gm.owner : from),
      admins: list(gm.admins).filter(id => ids.includes(id)), banned: [], posters: list(gm.posters).filter(id => ids.includes(id)),
      mode: ['all', 'admins', 'owner', 'list'].includes(gm.mode) ? gm.mode : 'all', closed: !!gm.closed, limits: {},
      invited: list(gm.invited).filter(id => !ids.includes(id)),
      // 2.4.0: a device before it sends neither, and keeps what was there
      pic: gm.pic === undefined ? (prev ? prev.pic || null : null) : groupPic(gm.pic) ? gm.pic : null,
      callJoin: ['any', 'staff'].includes(gm.callJoin) ? gm.callJoin : prev ? prev.callJoin : undefined,
    };
    if (!nu.callJoin) delete nu.callJoin;
    nu.banned = list(gm.banned).filter(id => id !== nu.owner);                           // the owner is never banned
    nu.teams = typeof gm.teams === 'boolean' ? gm.teams : prev ? prev.teams : undefined;      // a device before 2.4.2 sends nothing: kept
    if (nu.teams === undefined) delete nu.teams;
    const chan = prev ? prev.kind === 'channel' : gm.kind === 'channel';
    if (chan) { nu.kind = 'channel'; nu.mode = 'admins'; nu.count = Math.max(0, Math.min(100000, Math.floor(Number(gm.count)) || 0)); }
    if (gm.limits && typeof gm.limits === 'object') for (const [id, x] of Object.entries(gm.limits)) if (ids.includes(id) && (x === 'slow' || x === 'mute')) nu.limits[id] = x;
    // who may send this change: the owner anything; an admin only members, bans and limits of plain members
    if (prev) {
      const r = this.role(prev, from);
      if (r !== 'owner') {
        if (r !== 'admin') return;
        if ((nu.teams !== false) !== (prev.teams !== false)) return;                 // teams: the owner's choice
        const same = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());
        if (!same(nu.admins, prev.admins) || nu.mode !== (prev.mode || 'all') || !same(nu.posters, (prev.posters || []).filter(id => ids.includes(id))) || nu.closed !== !!prev.closed || cleanName(gm.name) !== prev.name) return;
        const removed = prev.members.filter(id => !ids.includes(id));
        if (removed.some(id => id === prev.owner || (prev.admins || []).includes(id))) return;
        // bans: of plain members only (2.4.5); an admin banning the owner or another admin would silence them everywhere
        const banNew = nu.banned.filter(id => !(prev.banned || []).includes(id));
        if (banNew.some(id => id === prev.owner || (prev.admins || []).includes(id))) return;
        for (const id of [...new Set([...Object.keys(prev.limits || {}), ...Object.keys(nu.limits)])])
          if ((id === prev.owner || (prev.admins || []).includes(id)) && (prev.limits || {})[id] !== nu.limits[id]) return;
      }
    } else if (nu.owner !== from && !nu.admins.includes(from)) return;          // a new group: from its owner or an admin
    const inIt = ids.includes(this.myId);
    if (!prev && (!inIt || nu.closed)) return;
    if (!ids.includes(nu.owner) && !nu.closed) return;
    // members I don't know yet: only of a group I am in, and that this one may change (2.4.5: not before, so a group
    // that does not concern me plants no contacts)
    for (const m of gm.members) {
      if (!m || !ID_RE.test(m.id) || m.id === this.myId || this.contacts.has(m.id)) continue;
      // a member I don't know yet: introduced by the group owner, a contact I added with a code
      let spki; try { spki = C.unb64(m.spki); } catch (e) { continue; }
      if (await C.fingerprint(spki) !== m.id) continue;
      const c = { id: m.id, spki: m.spki, name: cleanName(m.name) || '?', avatar: null, pv: 0, via: 'group', introducedBy: from, added: Date.now() };
      this.contacts.set(c.id, c); await this._keep(c);
    }
    const g = { id: gm.id, name: cleanName(gm.name) || '…', members: inIt ? ids : (prev ? prev.members : ids), v, created: prev ? prev.created : Math.max(Date.now(), (this.gone[gm.id] || 0) + 1), ...nu };
    if (!inIt) { g.removed = true; g.members = prev.members.filter(id => id !== this.myId); }
    this.groups.set(g.id, g); await this._putGroup(g);
    if (this.invites[g.id]) { delete this.invites[g.id]; this._saveInvites(); }
    if (!prev) await this.addSystem(g.id, chan ? 'channel-joined' : 'group-joined');
    else if (chan && !this.staff(g)) {                       // a follower hears only of the channel itself
      if (nu.closed && !prev.closed) await this.addSystem(g.id, 'group-closed');
      else if (!inIt && !prev.removed) await this.addSystem(g.id, (nu.banned || []).includes(this.myId) ? 'you-banned' : 'you-removed');
    } else {
      if (nu.closed && !prev.closed) await this.addSystem(g.id, 'group-closed');
      else if (!inIt && !prev.removed) await this.addSystem(g.id, (nu.banned || []).includes(this.myId) ? 'you-banned' : 'you-removed');
      else if (inIt) {
        for (const id of ids.filter(id => !prev.members.includes(id))) await this.addSystem(g.id, 'member-added', { who: id });
        for (const id of prev.members.filter(id => !ids.includes(id) && id !== this.myId)) await this.addSystem(g.id, nu.banned.includes(id) ? 'member-banned' : 'member-removed', { who: id });
        if (nu.mode !== (prev.mode || 'all')) await this.addSystem(g.id, 'mode-' + nu.mode);
        if ((nu.pic || null) !== (prev.pic || null)) await this.addSystem(g.id, 'group-pic', { who: from });
        if ((nu.teams !== false) !== (prev.teams !== false)) await this.addSystem(g.id, nu.teams === false ? 'teams-off' : 'teams-on');
        if (nu.admins.includes(this.myId) && !(prev.admins || []).includes(this.myId)) await this.addSystem(g.id, 'you-admin');
        const lim = nu.limits[this.myId], was = (prev.limits || {})[this.myId];
        if (lim !== was) await this.addSystem(g.id, lim === 'mute' ? 'you-muted' : lim === 'slow' ? 'you-slow' : 'you-free');
      }
    }
    this.emit('contacts');
  }

  /** 2.5.4: the chat of notes to myself has my own account's id: one chat, the same on every linked device. */
  isNotes(chat) { return !!chat && chat === this.myId; }

  recipients(chat) {
    if (GID_RE.test(chat)) { const g = this.groups.get(chat); return g && !g.closed && !g.removed ? g.members.filter(id => id !== this.myId) : []; }
    return this.contacts.has(chat) ? [chat] : [];
  }

  // ------------------------------------------------------------------ messages

  async addSystem(chat, what, extra = {}) {
    const m = { id: C.randomId(), chat, from: 'sys', ts: Date.now(), kind: 'sys', text: what, ...extra, state: 'read' };
    await this._put(m);
    this.emit('message', m);
    return m;
  }

  /** meta: { re } to reply to a message (see quote()), { fw: true } for a forwarded one. */
  async sendText(chat, text, meta = {}) {
    this._lastTyping = null;               // the others clear "typing" when it arrives: the next one is told at once (2.5.1)
    text = String(text).slice(0, MAX_TEXT);
    if (!text.trim()) return;
    return this._newOutgoing(chat, { kind: 'text', text, ...this._meta(meta) });
  }

  _meta(meta) { const o = {}; const re = cleanRe(meta && meta.re); if (re) o.re = re; if (meta && meta.fw) o.fw = true; const alb = cleanAlb(meta && meta.alb); if (alb) o.alb = alb; if (meta && meta.md === true) o.md = true; return o; }   // md (2.4.7): written in Markdown

  /** The short copy of a message that a reply carries. */
  quote(m, album = 0) {
    if (album > 1 && m.alb) return cleanRe({ id: m.id, from: m.from, kind: 'album', text: '', alb: m.alb.id, n: album });   // the whole album
    const text = m.kind === 'text' ? m.text : m.file ? m.file.name : '';
    return cleanRe({ id: m.id, from: m.from, kind: m.kind, text: String(text || '').slice(0, 200) });
  }

  /** Send a copy of message mid to other chats. Text, photos and voice messages kept in the app, and files still at hand. */
  async forward(mid, chats) {
    const m = await S.messages.get(mid);
    if (!m) return 'gone';
    let blob = null;
    if (m.kind !== 'text') {
      if (!m.file || m.state === 'receiving' || m.state === 'failed' || m.state === 'cancelled') return 'nofile';
      blob = (m.file.inApp ? await S.blobs.get(m.id) : null) || this.outFiles.get(m.id) || null;
      if (!blob) return 'nofile';
    }
    let sent = 0;
    for (const chat of chats) {
      const r = m.kind === 'text' ? await this.sendText(chat, m.text, { fw: true, md: !!m.md })
        : await this.sendFile(chat, blob, m.kind, m.file.name, m.file.dur ? { dur: m.file.dur } : {}, { fw: true });
      if (r) sent++;
    }
    return sent ? 'ok' : 'refused';
  }

  /** kind: 'image' | 'voice' | 'file'. Photos and voice messages are also kept in the app to show in the chat. */
  async sendFile(chat, blob, kind, name, extra = {}, meta = {}) {
    this._lastTyping = null;               // the others clear "typing" when it arrives: the next one is told at once (2.5.1)
    const inApp = (kind === 'image' || kind === 'voice') && blob.size <= KEEP_IN_APP;
    const m = await this._newOutgoing(chat, { kind: inApp ? kind : 'file', file: { name: name || blob.name || 'file', size: blob.size, mime: blob.type || '', inApp, ...extra }, ...this._meta(meta) }, blob);
    if (m && !inApp) this._keepSent(m.id, blob, m.file.name).catch(() => {});
    return m;
  }

  /**
   * A copy of a file sent from the disk, in the app's own folder (2.4.3), the way a received one is kept: the chat can
   * still play it, open it in another app and show it in its folder after it went and after the app restarted. Written
   * in pieces like a received file (the same checks of name and room); no room or no folder: the chat goes on without it.
   */
  async _keepSent(mid, blob, name) {
    const F = this.native && this.native.files;
    if (!F || !F.open || !F.write || !F.commit || !blob || !blob.size) return null;
    let h = null;
    try {
      h = await this._diskSink(mid, name, blob.size);
      for (let at = 0; at < blob.size; at += KEEP_PIECE) await h.write(new Uint8Array(await blob.slice(at, at + KEEP_PIECE).arrayBuffer()));
      const p = await h.commit(); const enc = h.enc; h = null;
      if (typeof p !== 'string' || !p) return null;
      await this._update(mid, x => { if (x.file && x.from === this.myId) { x.file.path = p; if (enc) x.file.enc = enc; } });
      return p;
    } catch (e) {
      if (h !== null) await h.abort().catch(() => {});
      return null;
    }
  }

  /**
   * 2.5.4: where a chat's file is written on the disk: as it is, or sealed ("<name>.sharik", vault-file.js) while the
   * app's data is encrypted (sealFiles, set by the interface). → { write, commit, abort, enc? }; enc = { k, v } is kept
   * in the message (itself sealed in the storage) and never leaves this device.
   */
  async _diskSink(mid, name, size) {
    const F = this.native.files;
    if (!(this.sealFiles && this.sealFiles()) || !F.read) {
      const h = await F.open(name, size);
      return { write: b => F.write(h, b), commit: () => F.commit(h), abort: () => F.abort(h) };
    }
    const k = newFileKey(), h = await F.open(name + SEALED_EXT, sealedSize(mid, size));
    let w;
    try { w = await new SealWriter(k, mid, b => F.write(h, b)).start(); }
    catch (e) { await F.abort(h).catch(() => {}); throw e; }
    return { enc: { k, v: 1 }, write: b => w.write(b), commit: async () => { await w.end(); return F.commit(h); }, abort: () => F.abort(h) };
  }

  async _newOutgoing(chat, body, blob) {
    const to = this.recipients(chat);
    if (this.isNotes(chat)) {
      // 2.5.4: notes to myself: sent to nobody, kept here and copied to my linked devices like any other chat
      const m = { id: C.randomId(), chat, from: this.myId, ts: Date.now(), ...body, to: [], todo: [], acks: {}, state: 'sent' };
      if (blob && m.file.inApp) await S.blobs.put(m.id, blob);
      await this._put(m);
      this.emit('message', m);
      return m;
    }
    if (!to.length) return null;
    if (!GID_RE.test(chat) && !this.isDirect(chat)) { this.emit('refused', chat, { why: 'pairFirst' }); return null; }
    if (GID_RE.test(chat)) {
      const may = this.canPost(chat);
      if (!may.ok) { this.emit('refused', chat, may); return null; }
      this.lastPost.set(chat + '|' + this.myId, Date.now());
    }
    const m = { id: C.randomId(), chat, from: this.myId, ts: Date.now(), ...body, to, todo: [...to], acks: {}, state: 'pending' };
    if (blob) {
      if (m.file.inApp) await S.blobs.put(m.id, blob);
      this.outFiles.set(m.id, blob);
    }
    await this._put(m);
    this.emit('message', m);
    for (const id of to) if (this.isOnline(id)) this._deliver(m, id);
    if (GID_RE.test(chat)) setTimeout(() => this._carryPending(m.id).catch(() => {}), 6000);
    return m;
  }

  /** auto: from the queue when the device is back (keeps counting the tries); otherwise the user's "Retry". */
  async retry(mid, auto = false) {
    const m = await S.messages.get(mid);
    if (!m || m.from !== this.myId || !(m.state === 'failed' || (!auto && m.state === 'cancelled'))) return false;
    if (!auto) m.tries = 0;
    if (m.file && !this.outFiles.has(m.id)) {
      const b = m.file.inApp ? await S.blobs.get(m.id) : null;
      if (!b) return 'nofile';                                  // not kept by the app (sent from disk, the app restarted since)
      this.outFiles.set(m.id, b);
    }
    delete m.error;
    m.todo = m.to.filter(id => !m.acks[id]);
    m.state = 'pending';
    await this._put(m); this.emit('message', m);
    for (const id of m.todo) if (this.isOnline(id)) this._deliver(m, id);
    return true;
  }

  async flushOutbox(peerId) {
    const list = await S.messages.byState('pending');
    list.sort((a, b) => a.ts - b.ts);
    for (const m of list) if (m.todo && m.todo.includes(peerId)) await this._deliver(m, peerId);
    // texts sent over a link that was lost before their receipt came (2.1.2): the other side may never have had them.
    // Once more; whoever has one already only answers with the receipt
    const recent = Date.now() - UNSURE_WITHIN, unsure = m => m.kind === 'text' && m.from === this.myId && m.ts > recent && m.to && m.to.includes(peerId) && !(m.acks || {})[peerId] && !(m.todo || []).includes(peerId);
    for (const m of [...await S.messages.byState('sent'), ...list].filter(unsure).sort((a, b) => a.ts - b.ts)) await this._deliver(m, peerId);
    // 2.4.9: small files too (voice messages, photos kept in the app) that went into a link already dead before their
    // receipt came: "sent" only meant this side had written them. Once more, a few times at most; a device that has one
    // whole answers with its receipt, one that got it cut off takes it anew
    const lately = Date.now() - AUTO_WITHIN;
    const unsureFile = m => m.file && m.file.inApp && m.file.size <= RESEND_MAX && m.from === this.myId && m.ts > lately && m.to && m.to.includes(peerId) && !(m.acks || {})[peerId]
      && !(m.todo || []).includes(peerId) && (m.again || 0) < AUTO_TRIES && !(this.delIds && this.delIds[m.id]);
    for (const m of (await S.messages.byState('sent')).filter(unsureFile).sort((a, b) => a.ts - b.ts)) {
      if (!this.isOnline(peerId)) break;
      await this._update(m.id, x => { x.again = (x.again || 0) + 1; x.todo = [...new Set([...(x.todo || []), peerId])]; });
      const fresh = await S.messages.get(m.id);
      if (fresh) await this._deliver(fresh, peerId);
    }
    // files that failed on the way to this device lately (not cancelled): once more, if we still have them
    const since = Date.now() - AUTO_WITHIN;
    for (const m of await S.messages.byState('failed'))
      if (m.from === this.myId && m.file && m.ts > since && !String(m.error || '').startsWith('peer-') && (m.tries || 0) < AUTO_TRIES && m.todo && m.todo.includes(peerId) && this.isOnline(peerId) && (!m.holder || m.holder === this.devId)) await this.retry(m.id, true);
    for (const [mid, o] of Object.entries(this.rxOut)) if (o.todo.includes(peerId)) await this._sendReact(mid, peerId);
    await this._carryFlush(peerId).catch(() => {});
    for (const [mid, o] of Object.entries(this.edOut)) if (o.todo.includes(peerId)) await this._sendEdit(mid, peerId);
    // receipts that could not be sent while the other device was away (or I looked offline, 2.5.4)
    await this._flushReads(peerId);
    { const c = this._conn(peerId); if (c) this._sendStatus(c); }      // my status (or none), to one just connected (2.5.4)
  }

  async _deliver(m, peerId) {
    const conn = this._conn(peerId);
    if (!conn) return;
    if (m.file && !m.file.inApp && m.holder && m.holder !== this.devId) return;      // on another device's disk: that one sends it
    if (m.from !== this.myId) return;
    const g = GID_RE.test(m.chat) ? m.chat : undefined;
    if (!g && !this.isDirect(peerId)) return;                  // privately: only to someone added with the code
    const head = { t: 'msg', id: m.id, ts: m.ts, kind: m.kind, g };
    if (m.re) head.re = m.re;
    if (m.fw) head.fw = true;
    if (m.alb) head.alb = m.alb;
    if (m.md) head.md = true;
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
    const st = { acked: 0, cancelled: false, wake: null, dev: conn.dev };
    this.sending.set(key, st);
    await this._update(m.id, x => { x.state = 'sending'; x.progress = 0; });
    this._send(conn, head);
    try {
      let off = 0, lastEmit = 0;
      while (off < blob.size) {
        while (!st.cancelled && off - st.acked > WINDOW) await new Promise(r => { st.wake = r; setTimeout(r, 2000); });
        if (st.cancelled || this.conns.get(conn.dev) !== conn) throw new Error('stopped');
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
      await this._update(m.id, x => {
        if (st.userCancel) x.state = 'cancelled';
        else if (st.peerStop) { x.state = 'failed'; x.error = 'peer-' + st.peerStop; }
        else if ((x.tries || 0) < AUTO_TRIES) { x.state = 'pending'; x.tries = (x.tries || 0) + 1; }   // again when it is back
        else x.state = 'failed';
      });
      // 2.4.9: the link was replaced by a better one while this went (not lost): at once over the new one, not at the
      // next time the contact comes back
      if (!st.userCancel && !st.peerStop) setTimeout(async () => {
        if (!this.isOnline(peerId)) return;
        const x = await S.messages.get(m.id).catch(() => null);
        if (x && x.state === 'pending' && (x.todo || []).includes(peerId)) this._deliver(x, peerId);
      }, 400);
    }
  }

  async cancelTransfer(mid) {
    const m = await S.messages.get(mid);
    if (!m) return;
    if (m.from === this.myId) {
      if (m.state === 'pending') { await this._update(mid, x => { if (x.state === 'pending') x.state = 'cancelled'; }); return; }
      for (const [k, st] of this.sending) if (k.endsWith('|' + mid)) { st.cancelled = true; st.userCancel = true; st.wake && st.wake(); this.sendTo(k.split('|')[0], { t: 'fcancel', id: mid }); }
    } else {
      const k = m.from + '|' + mid, f = this.inFiles.get(k);
      if (f) { this.sendTo(m.from, { t: 'fcancel', id: mid, why: 'user' }); f.userCancel = true; await this._failIncoming(k, f); }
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
    const m = await this._touch(id, fn);
    if (m) this.emit('message', m);
    return m;
  }

  // ------------------------------------------------------------------ reactions

  /** May this person (me, or a contact) react in this chat: whoever is in it, except a member silenced in the group. */
  canReact(chat, who = this.myId) {
    if (!GID_RE.test(chat)) { const c = this.contacts.get(chat); return this.isDirect(chat) && !c.needsRepair; }
    const g = this.groups.get(chat);
    return !!g && !g.closed && !g.removed && this._memberOf(chat, who) && (g.limits || {})[who] !== 'mute';
  }
  reactable(m) { return REACT_KINDS.includes(m.kind) && this.canReact(m.chat) && m.state !== 'receiving'; }

  /** My reaction to a message: an emoji, or '' to take it back. */
  async react(mid, e) {
    const m = await S.messages.get(mid), me = this.myId;
    if (!m || !this.reactable(m) || !(e === '' || isEmoji(e))) return false;
    await this._update(mid, x => { const cur = (x.rx || {})[me]; x.rx = { ...(x.rx || {}), [me]: { e, at: Math.max(Date.now(), cur ? cur.at + 1 : 0) } }; });
    const todo = this.recipients(m.chat);
    delete this.rxOut[mid]; this.rxOut[mid] = { todo, at: Date.now() };
    const old = Object.keys(this.rxOut); for (const k of old.slice(0, Math.max(0, old.length - REACT_MAX))) delete this.rxOut[k];
    await S.kv.set('rxOut', this.rxOut);
    for (const id of todo) if (this.isOnline(id)) await this._sendReact(mid, id);
    if (this.isChannel(m.chat) && this.staff(this.groups.get(m.chat))) this._rxSumSoon(mid, m.chat);
    return true;
  }
  async _sendReact(mid, pid) {
    const m = await S.messages.get(mid), r = m && m.rx && m.rx[this.myId];
    if (!r || Date.now() - (this.rxOut[mid] || { at: 0 }).at > REACT_KEEP) { if (this.rxOut[mid]) { delete this.rxOut[mid]; await S.kv.set('rxOut', this.rxOut); } return; }
    this.sendTo(pid, { t: 'react', id: mid, g: GID_RE.test(m.chat) ? m.chat : undefined, e: r.e, at: r.at });
  }
  async _onReactAck(from, m) {
    const o = this.rxOut[m.id], x = o && await S.messages.get(m.id);
    if (!o || !x || !x.rx || !x.rx[this.myId] || x.rx[this.myId].at !== Number(m.at)) return;        // changed since: the newer one is on its way
    o.todo = o.todo.filter(id => id !== from);
    if (!o.todo.length) delete this.rxOut[m.id];
    await S.kv.set('rxOut', this.rxOut);
  }
  async _onReact(conn, m) {
    const from = conn.peerId, at = Number(m.at);
    if (!MID_RE.test(m.id || '') || !(m.e === '' || isEmoji(m.e)) || !(at > 0 && at < 1e14)) return;
    const x = await S.messages.get(m.id), chat = m.g === undefined ? from : m.g;
    // the message must be one of that very chat: nobody touches another conversation's messages
    if (!x || x.chat !== chat || !REACT_KINDS.includes(x.kind)) return;
    if (GID_RE.test(chat) ? !this._memberOf(chat, from) : !this.isDirect(from)) return;
    let news = false;
    if (this.canReact(chat, from) && !((x.rx || {})[from] && x.rx[from].at >= at))
      await this._update(m.id, y => { const cur = (y.rx || {})[from]; if (cur && cur.at >= at) return; news = !!m.e && (!cur || cur.e !== m.e); y.rx = { ...(y.rx || {}), [from]: { e: m.e, at } }; });
    this._send(conn, { t: 'react-ack', id: m.id, at });
    if (news && x.from === this.myId) this.emit('reacted', x, from, m.e);
    if (this.isChannel(chat) && this.staff(this.groups.get(chat))) this._rxSumSoon(m.id, chat);
  }

  // A channel's followers do not see who reacted: its owner and admins send them how many, for each emoji.
  _rxSumOf(x) { const s = {}; for (const r of Object.values(x.rx || {})) if (r.e) s[r.e] = (s[r.e] || 0) + 1; return s; }
  _rxSumSoon(mid, gid) {
    (this.rxSumT ||= new Map());
    clearTimeout(this.rxSumT.get(mid));
    this.rxSumT.set(mid, setTimeout(async () => {
      this.rxSumT.delete(mid);
      const g = this.groups.get(gid), x = await S.messages.get(mid);
      if (!g || !x || x.chat !== gid || !this.staff(g)) return;
      const o = { t: 'rx-sum', g: gid, id: mid, s: this._rxSumOf(x), at: Date.now() };
      for (const id of g.members) if (id !== this.myId && !this.staff(g, id) && this.isOnline(id)) this.sendTo(id, o);
    }, 1200));
  }
  async _rxSumsTo(g, pid) {
    for (const x of (await S.messages.chat(g.id, 40)).filter(x => x.rx && Object.keys(x.rx).length))
      this.sendTo(pid, { t: 'rx-sum', g: g.id, id: x.id, s: this._rxSumOf(x), at: Date.now() });
  }
  async _onRxSum(from, m) {
    const g = this.groups.get(m.g || ''), at = Number(m.at);
    if (!g || !this.isChannel(g) || !this.staff(g, from) || this.staff(g) || !MID_RE.test(m.id || '') || !(at > 0 && at < 1e14) || !m.s || typeof m.s !== 'object') return;
    const s = {};
    for (const [e, n] of Object.entries(m.s).slice(0, 30)) if (isEmoji(e) && Number.isInteger(n) && n > 0 && n <= 100000) s[e] = n;
    const x = await S.messages.get(m.id);
    if (!x || x.chat !== g.id || (x.rxSum && x.rxSum.at >= at)) return;
    await this._update(m.id, y => { if (!y.rxSum || y.rxSum.at < at) y.rxSum = { s, at }; });
  }

  // ------------------------------------------------------------------ editing a text
  /** May I still change this message: my own text, in a chat I may write in, sent less than a day ago. */
  editable(m) { return !!m && m.kind === 'text' && m.from === this.myId && !m.fw && this.canReact(m.chat) && Date.now() - m.ts < EDIT_FOR && !['failed', 'cancelled', 'pending'].includes(m.state); }
  async editText(mid, text) {
    const m = await S.messages.get(mid);
    text = String(text || '').slice(0, EDIT_MAX_LEN);
    if (!this.editable(m) || !text.trim() || text === m.text) return false;
    const at = Math.max(Date.now(), (m.edited || 0) + 1);
    await this._update(mid, x => { x.text = text; x.edited = at; });
    this.edOut[mid] = { todo: this.recipients(m.chat), at: Date.now() };
    const old = Object.keys(this.edOut); for (const k of old.slice(0, Math.max(0, old.length - REACT_MAX))) delete this.edOut[k];
    await S.kv.set('edOut', this.edOut);
    for (const id of this.edOut[mid].todo) if (this.isOnline(id)) await this._sendEdit(mid, id);
    return true;
  }
  async _sendEdit(mid, pid) {
    const m = await S.messages.get(mid);
    if (!m || !m.edited || Date.now() - (this.edOut[mid] || { at: 0 }).at > REACT_KEEP) { if (this.edOut[mid]) { delete this.edOut[mid]; await S.kv.set('edOut', this.edOut); } return; }
    this.sendTo(pid, { t: 'edit', id: mid, g: GID_RE.test(m.chat) ? m.chat : undefined, text: m.text, at: m.edited });
  }
  async _onEditAck(from, m) {
    const o = this.edOut[m.id], x = o && await S.messages.get(m.id);
    if (!o || !x || x.edited !== Number(m.at)) return;
    o.todo = o.todo.filter(id => id !== from);
    if (!o.todo.length) delete this.edOut[m.id];
    await S.kv.set('edOut', this.edOut);
  }
  async _onEdit(conn, m) {
    const from = conn.peerId, at = Number(m.at);
    if (!MID_RE.test(m.id || '') || typeof m.text !== 'string' || !m.text.trim() || m.text.length > EDIT_MAX_LEN || !(at > 0 && at < 1e14)) return;
    const x = await S.messages.get(m.id), chat = m.g === undefined ? from : m.g;
    // only the one who wrote it changes it, in its own chat, and only a text
    if (!x || x.chat !== chat || x.from !== from || x.kind !== 'text') return;
    if (GID_RE.test(chat) ? !this._memberOf(chat, from) : !this.isDirect(from)) return;
    if (!(x.edited >= at)) await this._update(m.id, y => { if (y.edited >= at) return; y.text = m.text; y.edited = at; });
    this._send(conn, { t: 'edit-ack', id: m.id, at });
  }

  /** Marks the chat's unread messages as read and tells their senders. */
  async markRead(chat) {
    const list = (await S.messages.chat(chat, 500)).filter(m => m.state === 'unread');
    if (!list.length) return;
    const bySender = new Map();
    for (const m of list) { (bySender.get(m.from) || bySender.set(m.from, []).get(m.from)).push(m); }
    for (const [from, ms] of bySender) {
      // 2.5.4: looking offline: read here, the receipt waits until I am back
      const sent = !this.away && this.sendTo(from, { t: 'read', ids: ms.map(m => m.id) });
      if (!sent && !this.away && GID_RE.test(chat)) this._carrySend(chat, from, { t: 'read', ids: ms.map(m => m.id) }).catch(() => {});
      for (const m of ms) { m.state = sent ? 'read' : 'read-unsent'; await this._touch(m.id, x => { x.state = m.state; }); }
    }
    this.emit('unread');
  }

  /** Told to the others in the chat: typing, or (2.5.1) recording a voice message ('rec'; older versions show it as typing). */
  typing(chat, kind = 'type') {
    const now = Date.now(), k = kind === 'rec' ? 'rec' : 'type';
    if (this._lastTyping && this._lastTyping.chat === chat && this._lastTyping.k === k && now - this._lastTyping.at < 3000) return;
    this._lastTyping = { chat, at: now, k };
    const g = GID_RE.test(chat) ? chat : undefined;
    if (this.away) return;                 // looking offline: no "typing" either (2.5.4)
    for (const id of this.recipients(chat)) this.sendTo(id, { t: 'typing', g, ...(k === 'rec' ? { k } : {}) });
  }

  async deleteForMe(mid) {
    const m = await S.messages.get(mid);
    if (!m) return;
    // remembered (2.4.5): an old copy brought again (carried by another member, sent again) does not come back
    this.delIds[mid] = Date.now();
    const keys = Object.keys(this.delIds);
    if (keys.length > DEL_MAX) for (const k of keys.sort((a, b) => this.delIds[a] - this.delIds[b]).slice(0, keys.length - DEL_MAX)) delete this.delIds[k];
    await S.kv.set('delIds', this.delIds);
    await S.messages.del(mid);
    await S.blobs.del(mid);
    this.emit('deleted', m);
  }

  /** → true once nothing is left of it */
  async clearChat(chat) { const ok = await this._purge(chat); this.emit('cleared', chat); return ok; }

  // ------------------------------------------------------------------ incoming

  /** A contact's key on the internet, as it said over our encrypted link (only for contacts added with the code).
   *  relayed (2.1.1): said by another device of the same person, for one of its devices this one may never have met
   *  (a phone linked while abroad). Kept apart (irv), so a stale relayed key never replaces what a device said itself:
   *  both are let in and tried; the device's own word wins and clears the relayed one. */
  _learnKey(c, key, dev, relayed = false) {
    if (!c || c.via === 'group' || !IR_RE.test(key)) return;
    const k = key || null;
    dev = dev || c.id;
    const own = dev === c.id ? (c.ir || null) : ((c.irs || {})[dev] || null);
    const irv = { ...(c.irv || {}) };
    if (relayed) {
      if (k && k !== own) irv[dev] = k; else delete irv[dev];
    } else {
      delete irv[dev];
      if (dev !== c.id) { const irs = { ...(c.irs || {}) }; if (k) irs[dev] = k; else delete irs[dev]; c.irs = irs; } else c.ir = k;
    }
    const before = JSON.stringify([own, c.irv || {}]), after = JSON.stringify([dev === c.id ? (c.ir || null) : ((c.irs || {})[dev] || null), irv]);
    if (before === after) return;
    if (Object.keys(irv).length) c.irv = irv; else delete c.irv;
    this._keep(c); this._irohAllow(); this.link.pushContact(c);
  }

  /** Tells contacts added with the code the keys on the internet of this person's other devices (2.1.1), so a device
   *  linked while a contact is far away reaches them, and they reach it, without ever meeting at home. Only devices on
   *  the current signed list; the receiver takes it only for a device its checked copy of that list has. */
  _tellDevKeys(only) {
    if (!this.link.acct) return;
    const keys = Object.entries(this.link.devs).filter(([id, d]) => id !== this.devId && this.link.isMine(id) && d && IR_RE.test(d.ir || ''));
    if (!keys.length) return;
    for (const conn of only ? [only] : this.conns.values()) if (this.isDirect(conn.peerId)) for (const [dev, d] of keys) this._send(conn, { t: 'ir-dev', dev, key: d.ir });
  }

  async _onMessage(conn, m) {
    if (!m || typeof m.t !== 'string') return;
    const from = conn.peerId;
    const c = this.contacts.get(from);
    switch (m.t) {
      case 'ping': return;
      case 'acct': if (c && m.acc) await this._contactList(c, m.acc); return;
      case 'hi':
        conn.app = typeof m.app === 'string' && /^\d+\.\d+(\.\d+)?$/.test(m.app) ? m.app : '';
        conn.hi = true; conn.inv = m.inv === 1;                   // knows invitations and channels (2.1)
        if (c && conn.inv && !c.inv) { c.inv = 1; this._keep(c); }
        this._invitesFor(from);
        // where it listens: to call it back on its virtual network address
        if (c && conn.vpn && Number.isInteger(m.port) && m.port > 0 && m.port < 65536 && c.vport !== m.port) { c.vport = m.port; this._keep(c); }
        if (c && (c.pv || 0) !== Number(m.pv)) this._send(conn, { t: 'prof-req' });
        if (typeof m.ir === 'string') { this._learnKey(c, m.ir, conn.dev); this._gotKey(conn, m.ir); }
        this.emit('presence', from, true);
        return;
      case 'ir':      // its key on the internet changed ('': versions before 2.1.2 turning it off; the key is kept)
        if (typeof m.key === 'string') { this._learnKey(c, m.key, conn.dev); this._gotKey(conn, m.key); }
        return;
      case 'ir-ask': {   // a contact met at home asks to talk over the internet too (2.5.2)
        if (!c || !this.isDirect(from)) return;
        if (this.iroh) { this._send(conn, { t: 'ir', key: this.iroh }); this._told(conn); this._send(conn, { t: 'ir-ans', ok: true }); return; }   // already on: its key again
        const seen = (this._irAsked ||= new Map());
        if (Date.now() - (seen.get(from) || 0) < 10 * 60000) return;        // asked again and again: once in ten minutes
        seen.set(from, Date.now());
        this.emit('ir-ask', from);
        return;
      }
      case 'ir-ans': {
        if (!c || !this.isDirect(from)) return;
        if (c.irAsk) { delete c.irAsk; await this._keep(c); }
        this.emit('ir-ans', from, m.ok === true ? 'ok' : m.why === 'local' ? 'local' : 'later');
        return;
      }
      case 'ir-ok':   // it has this device's key (2.1.2)
        if (m.key && m.key === this.iroh) this._knowsNew(conn.dev);
        return;
      case 'ir-dev':  // the key of another device of the same person (2.1.1): only one its signed list proves
        if (c && typeof m.key === 'string' && ID_RE.test(m.dev || '') && m.dev !== conn.dev && c.accDevs && c.accDevs.some(d => d.id === m.dev)) this._learnKey(c, m.key, m.dev, true);
        return;
      case 'prof-req':
        this._send(conn, { t: 'prof', name: this.profile.name, avatar: this.profile.avatar, pv: this.profile.pv });
        return;
      case 'prof':
        if (!c) return;
        c.name = cleanName(m.name) || c.name;
        if (isAvatar(m.avatar)) c.avatar = m.avatar;
        c.pv = Number(m.pv) || 0;
        await this._keep(c); this.emit('contacts');
        return;
      case 'msg': return this._onChatMessage(conn, m);
      case 'g-carry': return this._onCarry(conn, m);
      case 'g-carried': return this._onCarried(conn, m);
      case 'ack': return this._onAck(from, m.id, 'delivered');
      case 'read':
        if (Array.isArray(m.ids)) for (const id of m.ids.slice(0, 1000)) await this._onAck(from, id, 'read');
        return;
      case 'react': return this._onReact(conn, m);
      case 'react-ack': return this._onReactAck(from, m);
      case 'edit': return this._onEdit(conn, m);
      case 'edit-ack': return this._onEditAck(from, m);
      case 'typing': {
        const chat = m.g && GID_RE.test(m.g) ? m.g : from;
        if (chat !== from && !this._memberOf(chat, from)) return;
        this.emit('typing', chat, from, m.k === 'rec' ? 'rec' : 'type');
        return;
      }
      case 'fack': { const st = this.sending.get(from + '|' + m.id); if (st) { st.acked = Number(m.n) || 0; st.wake && st.wake(); } return; }
      case 'fend': return this._fileEnd(conn, m.id);
      case 'fcancel': {
        // stopped by the other device: "failed" on this side with the reason (no space there…), never "cancelled":
        // only this device's own user cancels; either way it can be sent again
        const st = this.sending.get(from + '|' + m.id);
        if (st) { st.cancelled = true; st.peerStop = ['space', 'disk', 'size', 'user'].includes(m.why) ? m.why : 'peer'; st.wake && st.wake(); }
        const k = from + '|' + m.id, f = this.inFiles.get(k);
        if (f) { f.userCancel = true; await this._failIncoming(k, f); }
        return;
      }
      case 'group': return this._onGroup(from, m.g);
      case 'g-leave': {
        const g = this.groups.get(m.g);
        if (!g || !g.members.includes(from)) return;
        g.members = g.members.filter(x => x !== from);
        g.admins = (g.admins || []).filter(x => x !== from);
        // a channel: its owner tells the others how many follow now
        if (g.kind === 'channel' && g.owner === this.myId) { g.v++; await this._putGroup(g); for (const id of g.members) if (id !== this.myId) this._sendGroup(id, g); }
        else await this._putGroup(g);
        if (g.kind !== 'channel' || this.staff(g)) await this.addSystem(g.id, g.kind === 'channel' ? 'follower-left' : 'member-left', { who: from });
        this.emit('contacts');
        return;
      }
      case 'g-invite': return this._onInvite(from, m);
      case 'g-accept': return GID_RE.test(m.g || '') && this._onAccept(from, m.g);
      case 'g-decline': return GID_RE.test(m.g || '') && this._onDecline(from, m.g);
      case 'g-uninvite': return GID_RE.test(m.g || '') && this._onUninvite(from, m.g);
      case 'rx-sum': return this._onRxSum(from, m);
      case 'bye':
        if (c) { c.needsRepair = true; await this._keep(c); this.emit('contacts'); }
        conn.channel.close();
        return;
      case 'st':      // 2.5.4: its status, and whether it looks offline; kept for while it is connected
        if (!c) return;
        { const st = cleanStatus(m.s), off = m.off === true;
          if (JSON.stringify(c.st || null) !== JSON.stringify(st) || !!c.off !== off) { c.st = st || undefined; c.off = off || undefined; if (!st) delete c.st; if (!off) delete c.off; await this._keep(c); this.emit('contacts'); this.emit('presence', from); } }
        return;
      default:
        // 2.5.4: looking offline takes no calls: a call or a group call's ring is not heard (the other side sees no answer)
        if (this.away && (m.t === 'call' || m.t === 'gcall-inv')) return;
        if (!this._pinFrom(conn, m)) return;
        if (m.t.startsWith('call')) { if (this.isDirect(from)) this.emit('signal', from, m); }
        else if (m.t.startsWith('gcall-') && this.contacts.has(from)) this.emit('gsignal', from, m);
        else if (m.t === 'game-inv' && !this.isDirect(from)) this.sendTo(from, { t: 'game-no', gid: m.gid });   // a private game: added with the code only
        else if (m.t.startsWith('game-') && this.contacts.has(from)) this.emit('game', from, m);
    }
  }

  _memberOf(gid, id) { const g = this.groups.get(gid); return !!g && g.members.includes(id) && g.members.includes(this.myId); }

  /** The same message may come twice at once (over the link being lost and the new one): taken in once. */
  async _onChatMessage(conn, m) {
    if (this.taking.has(m.id)) return;
    this.taking.add(m.id);
    try { await this._takeMessage(conn, m); } finally { this.taking.delete(m.id); }
  }
  async _takeMessage(conn, m) {
    const from = conn.peerId;
    if (!MID_RE.test(m.id || '')) return;
    let chat = from;
    if (m.g !== undefined) { if (!GID_RE.test(m.g) || !this._memberOf(m.g, from)) return; chat = m.g; }
    else if (!this.isDirect(from)) return;                     // privately: only someone I added with the code
    if (this.delIds && this.delIds[m.id]) { this._send(conn, { t: 'ack', id: m.id }); return; }     // deleted here before
    const old = await S.messages.get(m.id);
    if (old) {
      // a file that was cut off on the way and is sent again: received anew; anything else we already have
      const again = old.from === from && old.file && (old.state === 'failed' || old.state === 'receiving');
      if (!again) { this._send(conn, { t: 'ack', id: m.id }); return; }
      const k = from + '|' + m.id, f = this.inFiles.get(k);
      if (f) await this._failIncoming(k, f);
    }
    if (chat !== from) {
      // the group's rules, checked here whatever the sender's device allowed: refused = acknowledged, not kept
      const may = this.canPost(chat, from);
      if (!may.ok) { this._send(conn, { t: 'ack', id: m.id }); return; }
      this.lastPost.set(chat + '|' + from, Date.now());
    }
    const ts = Math.min(Number(m.ts) || Date.now(), Date.now() + 60000);
    if (m.kind === 'text') {
      if (typeof m.text !== 'string' || !m.text.length) return;
      const msg = { id: m.id, chat, from, ts, kind: 'text', text: m.text.slice(0, MAX_TEXT), state: 'unread', ...this._meta(m) };
      await this._put(msg);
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
    const msg = { id: m.id, chat, from, ts, kind, file: { name: cleanFileName(m.file.name), size, mime, inApp, dur: Number(m.file.dur) || undefined }, state: 'receiving', progress: 0, ...this._meta(m) };
    const f = { msg, got: 0, parts: inApp ? [] : null, handle: null, lastAck: 0, lastEmit: 0, dev: conn.dev };
    if (!inApp || kind === 'image') {
      try { f.handle = await this._diskSink(msg.id, msg.file.name, size); if (f.handle.enc) msg.file.enc = f.handle.enc; }
      catch (e) { msg.state = 'failed'; msg.error = /space/.test(e.message) ? 'space' : 'disk'; await this._put(msg); this.emit('message', msg); this._send(conn, { t: 'fcancel', id: m.id, why: msg.error }); return; }
    }
    this.inFiles.set(from + '|' + m.id, f);
    await this._put(msg);
    this.emit('message', msg, true);
    if (size === 0) return;
  }

  async _onChunk(conn, fid, bytes) {
    if (fid.startsWith('v:')) { this.emit('voice', conn.peerId, fid.slice(2), bytes); return; }      // a call's voice over Bluetooth or the internet
    if (fid.startsWith('w:')) { this.emit('video', conn.peerId, fid.slice(2), bytes); return; }      // its video over the internet
    const k = conn.peerId + '|' + fid, f = this.inFiles.get(k);
    if (!f || f.dev !== conn.dev) return;
    if (f.got + bytes.length > f.msg.file.size) { this._send(conn, { t: 'fcancel', id: fid, why: 'size' }); await this._failIncoming(k, f); return; }
    if (f.parts) f.parts.push(bytes.slice());
    if (f.handle) await f.handle.write(bytes);
    f.got += bytes.length;
    if (f.got - f.lastAck >= 2 * 1024 * 1024) { f.lastAck = f.got; this._send(conn, { t: 'fack', id: fid, n: f.got }); }
    if (Date.now() - f.lastEmit > 250) { f.lastEmit = Date.now(); this.emit('progress', fid, f.got / f.msg.file.size); }
  }

  async _fileEnd(conn, fid) {
    const k = conn.peerId + '|' + fid, f = this.inFiles.get(k);
    if (!f || f.dev !== conn.dev) return;
    this.inFiles.delete(k);
    const msg = f.msg;
    if (f.got !== msg.file.size) { await this._failIncoming(k, f); return; }
    if (f.parts) await S.blobs.put(msg.id, new Blob(f.parts, { type: msg.file.mime }));
    if (f.handle) { try { msg.file.path = await f.handle.commit(); } catch (e) { msg.state = 'failed'; } }
    if (msg.state !== 'failed') msg.state = 'unread';
    delete msg.progress;
    await this._put(msg);
    this._send(conn, { t: 'fack', id: fid, n: f.got });
    this._send(conn, { t: 'ack', id: fid });
    this.emit('message', msg, true);
  }

  async _failIncoming(k, f) {
    this.inFiles.delete(k);
    if (f.handle) await f.handle.abort().catch(() => {});
    f.msg.state = f.userCancel ? 'cancelled' : 'failed';
    delete f.msg.progress;
    await this._put(f.msg);
    this.emit('message', f.msg);
  }

  // ------------------------------------------------------------------ carried through another member (2.4.2)

  /** The key others know me by (my identity, or my account's when linked). */
  _myKey() { return this.link.acct ? this.link.acct.pk : C.b64(this.me.spki); }

  async _carryEnv(g, o) {
    const from = this.myId, dk = C.b64(this.me.spki);
    const sig = C.b64(await C.sign(this.me.privateKey, C.concat(D_CARRY, C.enc.encode(JSON.stringify([g, from, o])))));
    const env = { g, from, dk, o, sig };
    if (this.link.acct && this.link.acct.pk !== dk) env.acc = this.link.hello();
    return env;
  }

  /** Signed by whom it says, a member of that group as this device knows it (the key the group gave). */
  async _carryOk(env) {
    if (!env || typeof env !== 'object' || !GID_RE.test(env.g || '') || !ID_RE.test(env.from || '') || typeof env.dk !== 'string' || env.dk.length > 400 || typeof env.sig !== 'string' || env.sig.length > 200) return false;
    if (!env.o || typeof env.o !== 'object' || !CARRY_TYPES.includes(env.o.t)) return false;
    const c = this.contacts.get(env.from);
    if (!c || !c.spki || !this._memberOf(env.g, env.from)) return false;
    if (env.dk !== c.spki) {
      const v = env.acc ? await this.link.verify(env.acc) : null;
      if (!v || v.pk !== c.spki || v.p !== env.from || !v.list.devs.some(d => d.k === env.dk)) return false;
    }
    try {
      const k = await C.importVerifyKey(C.unb64(env.dk));
      return await C.verify(k, C.concat(D_CARRY, C.enc.encode(JSON.stringify([env.g, env.from, env.o]))), C.unb64(env.sig));
    } catch (e) { return false; }
  }

  /** Who may carry for this member of that group: online members, the one who brought it into the group first. */
  _carriers(g, to) {
    const gr = this.groups.get(g); if (!gr) return [];
    const c = this.contacts.get(to), first = [c && c.introducedBy, gr.owner, ...(gr.admins || [])];
    const all = [...first, ...gr.members].filter((id, i, a) => id && a.indexOf(id) === i && id !== to && id !== this.myId && gr.members.includes(id) && this.isOnline(id));
    return all.slice(0, CARRY_VIA);
  }

  /** Something small for a member: straight to it when connected, else through those who can carry it. */
  async _carrySend(g, to, o, via) {
    const env = await this._carryEnv(g, o);
    if (this.isOnline(to)) { this.sendTo(to, { t: 'g-carried', env }); return true; }
    const list = via ? [via] : this._carriers(g, to);
    for (const id of list) this.sendTo(id, { t: 'g-carry', to, env });
    return list.length > 0;
  }

  /** A message of a group still waiting for members this device does not reach: given to be carried. */
  async _carryPending(mid, via) {
    const m = await S.messages.get(mid);
    if (!m || m.from !== this.myId || !GID_RE.test(m.chat) || m.state === 'cancelled' || !(m.todo || []).length) return;
    const o = { t: 'msg', id: m.id, ts: m.ts, kind: m.kind, g: m.chat };
    if (m.re) o.re = m.re;
    if (m.alb) o.alb = m.alb;
    if (m.md) o.md = true;
    if (m.fw) o.fw = true;
    if (m.kind === 'text') o.text = m.text;
    else if ((m.kind === 'voice' || m.kind === 'image') && m.file && m.file.inApp && m.file.size <= CARRY_FILE) {
      const b = this.outFiles.get(m.id) || await S.blobs.get(m.id);
      if (!b || b.size !== m.file.size) return;
      o.file = { name: m.file.name, size: m.file.size, mime: m.file.mime, dur: m.file.dur };
      o.data = C.b64(new Uint8Array(await b.arrayBuffer()));
    } else return;                                               // a bigger file waits until the member is reached
    let env = null;
    for (const to of m.todo || []) {
      if (this.isOnline(to)) continue;
      const list = via ? (to !== via ? [via] : []) : this._carriers(m.chat, to);
      for (const id of list) {
        const k = m.id + '|' + to + '|' + id;
        if (Date.now() - (this.carried.get(k) || 0) < CARRY_AGAIN) continue;
        this.carried.set(k, Date.now());
        env ||= await this._carryEnv(m.chat, o);
        this.sendTo(id, { t: 'g-carry', to, env });
      }
    }
    if (this.carried.size > 5000) this.carried.clear();
  }

  /** A device is back: what I carry for it, and what of mine it may carry for others. */
  async _carryFlush(peerId) {
    const q = this.carryQ.get(peerId);
    if (q) { this.carryQ.delete(peerId); for (const e of q) if (Date.now() - e.at < CARRY_KEEP) this.sendTo(peerId, { t: 'g-carried', env: e.env }); }
    if (!this.sharedWith(peerId).length) return;
    const list = (await S.messages.byState('pending')).filter(m => m.from === this.myId && GID_RE.test(m.chat) && Date.now() - m.ts < CARRY_KEEP && (m.todo || []).some(id => id !== peerId && !this.isOnline(id)));
    for (const m of list.sort((a, b) => a.ts - b.ts).slice(-50)) if (this._memberOf(m.chat, peerId)) await this._carryPending(m.id, peerId);
    // receipts not yet said to members away
    const reads = this.away ? [] : (await S.messages.byState('read-unsent')).filter(m => GID_RE.test(m.chat) && m.from !== peerId && !this.isOnline(m.from) && this._memberOf(m.chat, peerId));
    const by = new Map(); for (const m of reads) { const k = m.chat + ' ' + m.from; (by.get(k) || by.set(k, []).get(k)).push(m.id); }
    for (const [k, ids] of by) { const [g, from] = k.split(' '); await this._carrySend(g, from, { t: 'read', ids: ids.slice(-500) }, peerId); }
    // my private requests not answered yet, to members this one may reach
    for (const [id, a] of Object.entries(this.dmAsked)) {
      if (Date.now() - a.at > ASK_FOR || this.isOnline(id) || this.isDirect(id)) continue;
      const g = this.sharedWith(id).find(x => this._memberOf(x.id, peerId));
      if (g) await this._carrySend(g.id, id, { t: 'dm-req', ir: this.iroh || '', at: a.at, n: a.n }, peerId);
    }
  }

  /** Asked to carry: only between members of the same group, only what its sender gave itself. */
  _onCarry(conn, m) {
    const from = conn.peerId, env = m && m.env;
    if (!env || !ID_RE.test(m.to || '') || m.to === from || m.to === this.myId || env.from !== from || !GID_RE.test(env.g || '')) return;
    if (!this._memberOf(env.g, from) || !this._memberOf(env.g, m.to) || !env.o || !CARRY_TYPES.includes(env.o.t)) return;
    const n = JSON.stringify(env).length;
    if (n > CARRY_FILE * 1.4 + 20000) return;
    if (this.isOnline(m.to)) { this.sendTo(m.to, { t: 'g-carried', env }); return; }
    const q = (this.carryQ.get(m.to) || []).filter(e => Date.now() - e.at < CARRY_KEEP);
    const key = env.from + env.o.t + (env.o.id || JSON.stringify(env.o.ids || '')) ;
    if (q.some(e => e.key === key)) return;
    q.push({ env, at: Date.now(), n, key });
    let total = 0; for (const qq of this.carryQ.values()) for (const e of qq) total += e.n;
    while (q.length > CARRY_Q || (total > CARRY_BYTES && q.length)) total -= q.shift().n;
    this.carryQ.set(m.to, q);
  }

  /** Carried to me: checked, then taken as if its sender had sent it to me. */
  async _onCarried(conn, m) {
    const by = conn.peerId, env = m && m.env;
    if (!env || !GID_RE.test(env.g || '') || !this._memberOf(env.g, by)) return;
    if (!await this._carryOk(env)) return;
    const from = env.from, o = env.o, g = env.g;
    if (from === this.myId) return;
    // answers (receipts) go back the same way
    const back = { peerId: from, dev: 'carry:' + from, carried: true, lastTx: 0,
      channel: { send: async x => { if (x && (x.t === 'ack')) await this._carrySend(g, from, { t: 'ack', id: x.id }, this.isOnline(from) ? undefined : by); } } };
    switch (o.t) {
      case 'msg': {
        if (o.g !== g || !MID_RE.test(o.id || '')) return;
        if (o.kind === 'text') return this._onChatMessage(back, o);
        if (!['voice', 'image'].includes(o.kind) || !o.file || typeof o.data !== 'string' || o.data.length > CARRY_FILE * 1.4) return;
        const bytes = C.unb64(o.data);
        if (bytes.length !== Number(o.file.size)) return;
        const head = { ...o }; delete head.data;
        await this._onChatMessage(back, head);
        if (!this.inFiles.has(from + '|' + o.id)) return;
        await this._onChunk(back, o.id, bytes);
        await this._fileEnd(back, o.id);
        return;
      }
      case 'ack': return this._onAck(from, o.id, 'delivered');
      case 'read': if (Array.isArray(o.ids)) for (const id of o.ids.slice(0, 1000)) await this._onAck(from, id, 'read'); return;
      case 'dm-req': return this._onAskPrivate(from, g, env, o);
      case 'dm-ok': return this._onPrivateOk(from, env, o);
      case 'dm-no': if (this.dmAsked[from] && o.n === this.dmAsked[from].n) { delete this.dmAsked[from]; await S.kv.set('dmAsked', this.dmAsked); this.emit('contacts'); this.emit('dm', from, 'no'); } return;
    }
  }

  // ------------------------------------------------------------------ talking privately with a member met in a group

  /** The state of a private request with this member: 'direct' | 'asked' (by me) | 'asks' (me) | 'none' | null. */
  privateState(id) {
    if (this.isDirect(id)) return 'direct';
    if (!this.contacts.has(id) || !this.sharedWith(id).length) return null;
    if (this.dmReqs[id] && Date.now() - this.dmReqs[id].at < ASK_FOR) return 'asks';
    if (this.dmAsked[id] && Date.now() - this.dmAsked[id].at < ASK_FOR) return 'asked';
    return 'none';
  }

  /** Numbers both sides see the same, to compare (by a call, in person) that the group gave the right keys. */
  async safetyCode(id) {
    const c = this.contacts.get(id); if (!c || !c.spki) return '';
    const ks = [this._myKey(), c.spki].sort();
    const h = await C.sha256(C.enc.encode(ks.join('|')));
    let out = []; for (let i = 0; i < 6; i++) out.push(String(((h[i * 2] << 8) | h[i * 2 + 1]) % 100000).padStart(5, '0'));
    return out.join(' ');
  }

  async askPrivate(id) {
    const st = this.privateState(id);
    if (st === 'asks') return this.acceptPrivate(id);
    if (st !== 'none' && st !== 'asked') return false;
    if (st === 'asked' && Date.now() - this.dmAsked[id].at < ASK_EVERY) return 'wait';
    const g = this.sharedWith(id)[0].id, n = C.randomId();
    this.dmAsked[id] = { at: Date.now(), n }; await S.kv.set('dmAsked', this.dmAsked);
    const ok = await this._carrySend(g, id, { t: 'dm-req', ir: this.iroh || '', at: Date.now(), n });
    this.emit('contacts');
    return ok ? true : 'later';
  }

  async _onAskPrivate(from, g, env, o) {
    const at = Number(o.at);
    if (!MID_RE.test(o.n || '') || !(at > Date.now() - ASK_FOR && at < Date.now() + 86400000)) return;      // an old request said again: not news
    if (this.isDirect(from)) { await this._carrySend(g, from, { t: 'dm-ok', ir: this.iroh || '', n: o.n }); return; }
    const req = { at: Date.now(), g, ir: IR_RE.test(o.ir || '') ? o.ir : '', dev: await C.fingerprint(C.unb64(env.dk)), n: o.n };
    // both asked: as good as accepted on both sides
    if (this.dmAsked[from] && Date.now() - this.dmAsked[from].at < ASK_FOR) { this.dmReqs[from] = req; return this.acceptPrivate(from); }
    const prev = this.dmReqs[from];
    if (prev && (prev.n === o.n || Date.now() - prev.at < ASK_EVERY)) return;
    if ((this.dmSeen ||= new Set()).has(o.n)) return;                                     // declined already
    this.dmReqs[from] = req;
    await S.kv.set('dmReqs', this.dmReqs);
    await this.addSystem(g, 'dm-asked', { who: from });
    this.emit('contacts'); this.emit('dm', from, 'asks');
  }

  async _becomeDirect(id, ir, dev) {
    const c = this.contacts.get(id); if (!c) return;
    c.via = 'asked'; c.added = Date.now();
    await this._keep(c);
    if (ir && ID_RE.test(dev || '')) this._learnKey(c, ir, dev);
    await this.addSystem(id, 'added');
    this.emit('contacts');
    if (this.isOnline(id)) { for (const conn of this._connsOf(id)) if (this.iroh) { this._send(conn, { t: 'ir', key: this.iroh }); this._told(conn); } }
  }

  async acceptPrivate(id) {
    const r = this.dmReqs[id];
    if (!r || this.isDirect(id) || !this.contacts.has(id)) return false;
    const g = this.groups.has(r.g) && this._memberOf(r.g, id) ? r.g : (this.sharedWith(id)[0] || {}).id;
    if (!g) return false;
    delete this.dmReqs[id]; delete this.dmAsked[id];
    await S.kv.set('dmReqs', this.dmReqs); await S.kv.set('dmAsked', this.dmAsked);
    await this._becomeDirect(id, r.ir, r.dev);
    await this._carrySend(g, id, { t: 'dm-ok', ir: this.iroh || '', n: r.n });
    this.emit('dm', id, 'ok');
    return true;
  }

  async declinePrivate(id) {
    const r = this.dmReqs[id]; if (!r) return false;
    delete this.dmReqs[id]; await S.kv.set('dmReqs', this.dmReqs);
    (this.dmSeen ||= new Set()).add(r.n);
    const g = this.groups.has(r.g) ? r.g : (this.sharedWith(id)[0] || {}).id;
    if (g) await this._carrySend(g, id, { t: 'dm-no', n: r.n }).catch(() => {});
    this.emit('contacts');
    return true;
  }

  async _onPrivateOk(from, env, o) {
    if (this.isDirect(from)) return;
    const a = this.dmAsked[from];
    if (!a || Date.now() - a.at > ASK_FOR || o.n !== a.n) return;                    // only an answer to my own request, this one
    delete this.dmAsked[from]; await S.kv.set('dmAsked', this.dmAsked);
    await this._becomeDirect(from, IR_RE.test(o.ir || '') ? o.ir : '', await C.fingerprint(C.unb64(env.dk)));
    this.emit('dm', from, 'ok');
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
      if (c.via === 'group' && !last && !this.topped.includes(c.id)) continue;          // members met through a group show up once you talk
      out.push({ id: c.id, type: 'contact', name: c.nick || c.name, avatar: c.avatar, last, unread: count.get(c.id) || 0, ts: last ? last.ts : c.added || 0 });
    }
    for (const g of this.groups.values()) {
      const last = await S.messages.last(g.id);
      out.push({ id: g.id, type: 'group', name: g.name, last, unread: count.get(g.id) || 0, ts: last ? last.ts : g.created });
    }
    // the pinned ones first, in the order they were put in; a new message lifts its chat only up to them
    const at = new Map(this.topped.map((id, i) => [id, i]));
    for (const o of out) o.pin = at.has(o.id);
    out.sort((a, b) => (b.pin - a.pin) || (a.pin ? at.get(a.id) - at.get(b.id) : b.ts - a.ts));
    // 2.5.4: notes to myself, always on top of the pinned ones (once there is an account)
    if (this.myId && this.notesShown !== false) { const last = await S.messages.last(this.myId); out.unshift({ id: this.myId, type: 'notes', name: '', last, unread: 0, ts: last ? last.ts : 0, pin: true, notes: true }); }
    return out;
  }

  /** Keeps a chat on top (below those already there), or lets it go back among the others. */
  async pin(id, on) {
    if (this.topped.includes(id) === !!on) return;
    await this.setPins(on ? [...this.topped, id] : this.topped.filter(x => x !== id));
  }
  async setPins(list) {
    this.topped = [...new Set(list)].filter(id => this.contacts.has(id) || this.groups.has(id));
    this.emit('pins');
    await S.kv.set('pins', this.topped);
  }

  /** A finished game, in the chat: what was played and the score, kept on this device only. */
  async logGame(peerId, game) {
    const m = { id: C.randomId(), chat: peerId, from: game.me === 0 ? this.myId : peerId, ts: game.ts || Date.now(), kind: 'game', game, state: 'read' };
    await this._put(m);
    this.emit('message', m, false);
  }

  async logCall(peerId, call) {
    const m = { id: C.randomId(), chat: peerId, from: call.dir === 'out' ? this.myId : peerId, ts: call.ts || Date.now(), kind: 'call', call, state: call.status === 'missed' ? 'unread' : 'read' };
    await this._put(m);
    this.emit('message', m, call.status === 'missed');
  }
}

/** 2.5.4: a status said to the contacts: one of the known ones, or a short text of one's own (with an emoji). */
export const STATUS_KEYS = ['meeting', 'work', 'study', 'busy', 'sleep', 'travel', 'drive', 'gym', 'shop', 'eat', 'pray', 'sick'];
export function cleanStatus(s) {
  if (!s || typeof s !== 'object') return null;
  if (STATUS_KEYS.includes(s.k)) return { k: s.k };
  if (s.k !== 'x') return null;
  const x = cleanName(s.x).slice(0, 40), e = typeof s.e === 'string' ? s.e.replace(/[\u0000-\u001f\u007f\s<>]/g, '').slice(0, 16) : '';
  return x || e ? { k: 'x', ...(x ? { x } : {}), ...(e ? { e } : {}) } : null;
}
function cleanName(n) { return String(n || '').replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim().slice(0, 40); }
function cleanFileName(n) {
  n = String(n || 'file').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').replace(/^\.+/, '').trim();
  return (n || 'file').slice(0, 180);
}
function safeImageMime(m) { return ['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(m) ? m : 'application/octet-stream'; }
