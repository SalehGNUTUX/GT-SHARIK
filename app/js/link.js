// Linked devices (since 1.8): one person, up to four devices, each with its own key that never leaves it.
//
// The person keeps the id of their first device (the "central" one), so contacts and chats stay as they were. That
// device makes an account key; its own identity key signs it once (the account certificate), and the account key
// signs the list of the person's devices (with a version). A device shows both in its handshake, so anyone who knows
// the person (by the first device's key, as every contact does) can check that the device belongs to them, with no
// server and nothing learnt beforehand. A newer list wins: a device left out of it is refused everywhere it arrives.
//
// The devices of one person keep each other up to date over their own encrypted links (at home or over the
// internet): messages sent and received, contacts, groups and the profile. What one of them got from a contact the
// others get from it; a contact on an older version, which knows only the first device, is reached through it.
//
// The account key's private part is unextractable on the central device. A copy sealed with the person's password
// goes to their devices only: with that password one of them can take over when the central device is lost.
//
// A new account key when a device is taken off (2.5.1): a lost or stolen device kept the sealed copy, so with the
// password it could still sign lists. The central device then makes a new key, signed by the one before it (a chain,
// "ch", that anyone can follow from the first key), seals it with the same password for the devices that stay, and
// signs every list with it too ("ls2"). Once a contact has seen a newer key, a list signed only with an older one is
// refused. The first key still signs "ls", for versions before 2.5.1 (as before: they know nothing of the chain).
import * as C from './crypto.js';
import * as S from './store.js';
import { cleanRx, cleanAlb, cleanRe } from './core.js';

export const MAX_DEVICES = 4;
export const HISTORY = ['all', 'year', 'month', 'week', 'none'];
const SPAN_DAYS = { week: 7, month: 31, year: 366 };
const LINK_OPEN = 600000;                    // the central device waits ten minutes for the new one
const SELF_EVERY = 20000;                    // how often an own device away from home is called on its key
const ID_RE = /^[0-9a-f]{32}$/, MID_RE = /^[0-9a-f]{24}$/, GID_RE = /^g:[0-9a-f]{24}$/, IR_RE = /^[0-9a-f]{64}$/;
const KINDS = ['text', 'image', 'voice', 'file', 'call', 'game'];
const STATES = ['pending', 'sending', 'sent', 'delivered', 'read', 'failed', 'cancelled', 'receiving', 'unread', 'read-unsent'];
const INBOX = ['unread', 'read-unsent', 'read'];            // an incoming message only moves forward along these
const BATCH = 300 * 1024;                                    // bytes of messages per record (the frame limit is 1 MB)
const CHUNK = 256 * 1024;
// the interface's own choices that travel to a new device (nothing about this device itself)
const SETTINGS = /^sharik\.(lang|theme|vibrate|gameSound|poolTips|aiLevel|localMode|autoUpdate|emoji\.recent|look\..+|opt\..+|tone\..+)$/;
// what of a contact the person's devices share (where it was last seen, its Bluetooth pairing… stay on each device)
const C_FIELDS = ['spki', 'name', 'nick', 'avatar', 'pv', 'via', 'introducedBy', 'added', 'paired', 'acc', 'accDevs', 'accV', 'ir', 'irs', 'irv', 'vpn', 'vport', 'keyChanged'];
const D_ACCT = C.enc.encode('gt-sharik account v1\n'), D_LIST = C.enc.encode('gt-sharik devices v1\n'), D_ROT = C.enc.encode('gt-sharik account key v2\n');
export const MAX_ROT = 32;          // new account keys, one after the other

const now = () => Date.now();
/** The same JSON whatever the order of the keys (to tell whether a merge changed anything). */
function canon(x) {
  if (Array.isArray(x)) return '[' + x.map(canon).join(',') + ']';
  if (x && typeof x === 'object') return '{' + Object.keys(x).filter(k => x[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(x[k])).join(',') + '}';
  return JSON.stringify(x);
}
const facts = m => canon({ rx: m.rx || {}, state: m.state, acks: m.acks || {}, todo: [...(m.todo || [])].sort(), mt: m.mt });

const sealedOk = x => x && typeof x === 'object' && ['salt', 'iv', 'ct'].every(k => typeof x[k] === 'string' && x[k].length < 400) && Number(x.iter) >= 100000 ? { salt: x.salt, iv: x.iv, ct: x.ct, iter: Number(x.iter) } : undefined;
// devices taken off an account's list, remembered in the list itself (2.4.5)
const MAX_GONE = 256;
const goneWith = (list, id) => [...new Set([...(Array.isArray(list.gone) ? list.gone : []), id])].slice(-MAX_GONE);
/** A newer list must still name every device an older one took off (unless the oldest were let go for room). */
/**
 * Whether a checked list nu should replace cur (both from verify()): a newer key wins (its chain must go on from
 * cur's), whatever the numbers; with the same key, only a later list. A list with an older key: refused.
 */
export function newer(cur, nu) {
  if (!cur) return true;
  if (nu.a !== cur.a || nu.p !== cur.p) return false;
  if (nu.rot < cur.rot) return false;
  if (nu.rot > cur.rot) return cur.ch.every((x, i) => nu.ch[i] && nu.ch[i].a === x.a);
  if (nu.ak !== cur.ak) return false;
  return nu.list.v > cur.list.v && keepsGone(cur.list, nu.list);
}
export function keepsGone(old, nu) {
  const was = Array.isArray(old && old.gone) ? old.gone : [], now = new Set(Array.isArray(nu && nu.gone) ? nu.gone : []);
  if (nu.devs.some(d => was.includes(d.id))) return false;
  return was.length >= MAX_GONE || was.every(id => now.has(id));
}

export class Link {
  constructor(core) {
    this.core = core;
    this.acct = null;          // { p, pk, a, as, l, ls, list, sealed }: the account, once this device is part of one
    this.key = null;           // the account's private key (the central device only)
    this.keyR = null;          // its newest key, once one was made (2.5.1: see newer())
    this.mine = new Map();     // own device id → its live link
    this.open = null;          // { until, history }: the central device waits for a new one
    this.syncFrom = {};        // own device id → how far its changes have been taken (its own clock)
    this.devs = {};            // own device id → { ir } (its key on the internet, as it said)
    this.checked = new Map();  // signature → the account it proved (checked once)
    this.tries = { n: 0, until: 0 };    // wrong passwords: kept across restarts (see takeOver)
    this.blobsIn = new Map();  // message id → { parts, got } (a photo or voice message coming from an own device)
    this.blobWait = new Set();
    this.joining = null;       // { conn, got, total } while this device takes in the account it joins
    this.qrJoin = null;        // { id, secret, at }: the code this new device scanned (2.1.1)
    this.offer = null;         // { secret, until }: the code this new device shows, for a central one to scan (2.1.1)
    this.qrAdmit = null;       // { id, secret, at }: the new device's code the central one scanned (2.1.1)
    this.lastTry = new Map();
  }

  async init() {
    this.acct = (await S.kv.get('acct')) || null;
    this.key = (await S.kv.get('acctKey')) || null;
    this.keyR = (await S.kv.get('acctKeyR')) || null;
    this.syncFrom = (await S.kv.get('linkSync')) || {};
    this.tries = (await S.kv.get('linkTries')) || { n: 0, until: 0 };
    this.devs = (await S.kv.get('linkDevs')) || {};
    if (this.acct && !this.acct.list.devs.some(d => d.id === this.core.devId)) { this.acct = null; this.key = null; }
    // photos and voice messages still to be fetched from an own device
    if (this.acct) for (const m of await S.messages.all()) if (m.file && m.file.inApp && !['receiving', 'failed', 'cancelled'].includes(m.state) && !(await S.blobs.get(m.id))) this.blobWait.add(m.id);
  }

  get linked() { return !!this.acct; }
  get person() { return this.acct ? this.acct.p : null; }
  get central() { return !!this.acct && this.acct.list.central === this.core.devId && !!this.key; }
  /** The person's devices: [{ id, name, type, central, me, online }]. */
  devices() {
    if (!this.acct) return [];
    return this.acct.list.devs.map(d => ({ id: d.id, name: d.n, type: d.t, central: d.id === this.acct.list.central, me: d.id === this.core.devId, online: d.id === this.core.devId || this.mine.has(d.id) }));
  }
  /** One of this person's other devices, with this key. */
  isMine(dev, spki) {
    if (!this.acct || dev === this.core.devId) return false;
    const d = this.acct.list.devs.find(x => x.id === dev);
    return !!d && (!spki || d.k === C.b64(spki));
  }
  /** What this device shows in its handshake: the account certificate and the newest list. */
  hello() { const a = this.acct; return a ? { p: a.p, pk: a.pk, a: a.a, as: a.as, l: a.l, ls: a.ls, ...(a.ch && a.ch.length ? { ch: a.ch, ls2: a.ls2 } : {}) } : null; }
  /** Until when a new device may be linked (0: not now). */
  openUntil() { return this.open && this.open.until > now() ? this.open.until : 0; }
  /** Until when a stranger may reach this device to link: the central one waiting, or a new one showing its code (2.1.1). */
  doorUntil() { return Math.max(this.openUntil(), this.offerOpen() ? this.offer.until : 0); }

  _me() {
    const info = this.core.info || {};
    return { id: this.core.devId, k: C.b64(this.core.me.spki), n: String(info.user && info.platform === 'android' ? info.user : info.host || '').slice(0, 40) || (this.core.native.platform === 'phone' ? 'phone' : 'desktop'), t: this.core.native.platform === 'phone' ? 'phone' : 'desktop' };
  }

  // ------------------------------------------------------------------ checking an account (anyone's)

  /**
   * { p, pk, a, list } when acc proves itself: the first device's key (whose fingerprint is the person's id) signed
   * the account key, and the account key signed the list. null otherwise.
   */
  async verify(acc) {
    if (!acc || typeof acc !== 'object') return null;
    const k = acc.ls + '|' + acc.as + '|' + (acc.ls2 || '');
    if (this.checked.has(k)) { const v = this.checked.get(k); return v && v.p === acc.p && v.l === acc.l && JSON.stringify(v.ch) === JSON.stringify(acc.ch || []) ? v : null; }
    let out = null;
    try {
      const pk = C.unb64(acc.pk), a = C.unb64(acc.a);
      if (await C.fingerprint(pk) !== acc.p) throw 0;
      if (!await C.verify(await C.importVerifyKey(pk), C.concat(D_ACCT, a, C.enc.encode(acc.p)), C.unb64(acc.as))) throw 0;
      if (!await C.verify(await C.importVerifyKey(a), C.concat(D_LIST, C.enc.encode(acc.l)), C.unb64(acc.ls))) throw 0;
      // newer account keys (2.5.1): each signed by the one before; the newest signs the list as well
      const ch = acc.ch === undefined ? [] : acc.ch;
      if (!Array.isArray(ch) || ch.length > MAX_ROT) throw 0;
      let prev = a;
      for (let i = 0; i < ch.length; i++) {
        const x = ch[i];
        if (!x || typeof x.a !== 'string' || x.a.length > 400 || typeof x.s !== 'string' || x.s.length > 200) throw 0;
        const nk = C.unb64(x.a);
        if (!await C.verify(await C.importVerifyKey(prev), C.concat(D_ROT, nk, C.enc.encode(acc.p + '|' + i)), C.unb64(x.s))) throw 0;
        prev = nk;
      }
      if (ch.length && (typeof acc.ls2 !== 'string' || !await C.verify(await C.importVerifyKey(prev), C.concat(D_LIST, C.enc.encode(acc.l)), C.unb64(acc.ls2)))) throw 0;
      const list = JSON.parse(acc.l);
      if (!list || list.p !== acc.p || !Number.isInteger(list.v) || list.v < 1 || !Array.isArray(list.devs) || !list.devs.length || list.devs.length > MAX_DEVICES) throw 0;
      const ids = new Set();
      for (const d of list.devs) {
        if (!d || !ID_RE.test(d.id) || ids.has(d.id) || typeof d.k !== 'string' || d.k.length > 400) throw 0;
        if (await C.fingerprint(C.unb64(d.k)) !== d.id) throw 0;
        ids.add(d.id);
        d.n = String(d.n || '').replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').slice(0, 40);
        d.t = d.t === 'phone' ? 'phone' : 'desktop';
      }
      if (!ids.has(list.central)) throw 0;
      // devices taken off the list (2.4.5): never on it again, so one lost or stolen cannot come back with the password
      if (list.gone !== undefined && (!Array.isArray(list.gone) || list.gone.length > MAX_GONE || !list.gone.every(id => ID_RE.test(id)) || list.gone.some(id => ids.has(id)))) throw 0;
      out = { p: acc.p, pk: acc.pk, a: acc.a, l: acc.l, list, ch: ch.map(x => ({ a: x.a, s: x.s })), rot: ch.length, ak: ch.length ? ch[ch.length - 1].a : acc.a };
    } catch (e) { out = null; }
    if (this.checked.size > 200) this.checked.clear();
    this.checked.set(k, out);
    return out;
  }

  // ------------------------------------------------------------------ the central device: making the account, letting a device in

  /** Opens linking for ten minutes. history: what the new device gets ('all' | 'year' | 'month' | 'week' | 'none').
   *  The first time it makes the account, sealed with the password (8 characters or more). */
  async openLinking({ history, password }) {
    if (!HISTORY.includes(history)) throw new Error('bad history');
    if (!this.acct) {
      if (typeof password !== 'string' || [...password].length < 8) throw new Error('weak password');
      const k = await C.newAccountKey(password);
      const p = this.core.devId, pk = C.b64(this.core.me.spki), a = C.b64(k.spki);
      const as = C.b64(await C.sign(this.core.id.privateKey, C.concat(D_ACCT, k.spki, C.enc.encode(p))));
      this.key = k.privateKey;
      await this._setList({ p, pk, a, as, sealed: k.sealed }, { p, v: 1, central: p, devs: [this._me()] });
      await S.kv.set('acctKey', this.key);
    }
    if (!this.central) throw new Error('not central');
    if (this.acct.list.devs.length >= MAX_DEVICES) throw new Error('full');
    this.open = { until: now() + LINK_OPEN, history, qr: C.b64url(C.random(16)) };
    this.core._irohAllow();
    this.core.emit('link', { open: this.open.until });
    return this.open.until;
  }
  closeLinking() { this.open = null; this.core._irohAllow(); this.core.emit('link', { open: 0 }); }

  /** Signs and keeps a new list (the central device), then tells everyone who should know. */
  async _setList(base, list) {
    const l = JSON.stringify(list);
    const ls = C.b64(await C.sign(this.key, C.concat(D_LIST, C.enc.encode(l))));
    const acct = { ...(this.acct || {}), ...base, l, ls, list };
    if (acct.ch && acct.ch.length) {
      if (!this.keyR) throw new Error('no key');
      acct.ls2 = C.b64(await C.sign(this.keyR, C.concat(D_LIST, C.enc.encode(l))));
    } else delete acct.ls2;
    const v = await this.verify(acct);
    if (!v) throw new Error('bad list');
    this.acct = { ...acct, list: v.list };
    await S.kv.set('acct', this.acct);
  }

  /**
   * A new account key (2.5.1), signed by the newest one so far and sealed with the person's password (checked first
   * against the sealed copy of the first key): → { ch, sealedR } to keep with the next list, or null (wrong password).
   */
  async _newKey(password) {
    if (!this.central || typeof password !== 'string') return null;
    const ch = this.acct.ch || [];
    if (ch.length >= MAX_ROT) return null;
    if (!await C.openAccountKey(password, this.acct.sealed || {})) return null;
    const k = await C.newAccountKey(password);
    const s = C.b64(await C.sign(this.keyR || this.key, C.concat(D_ROT, k.spki, C.enc.encode(this.acct.p + '|' + ch.length))));
    this.keyR = k.privateKey;
    await S.kv.set('acctKeyR', this.keyR);
    return { ch: [...ch, { a: C.b64(k.spki), s }], sealedR: k.sealed };
  }
  /** The newest key's sealed copy, to the devices that stay (each needs it to take over one day). */
  /**
   * 2.5.3: the newest key's sealed copy was sent only to the devices connected when it was made. One that was away (or
   * got the new list before the copy) asks the central device for it, so it can still take over if that one is lost.
   */
  _wantSealed(conn) {
    const a = this.acct;
    if (!a || this.central || !(a.ch && a.ch.length) || a.sealedR || !a.list) return;
    const c = conn && conn.dev === a.list.central ? conn : this.mine.get(a.list.central);
    if (c) this._send(c, { t: 'self-sealed-ask' });
  }
  _sendSealed() {
    if (!this.acct || !this.acct.sealedR) return;
    for (const conn of this.mine.values()) this._send(conn, { t: 'self-sealed', ch: this.acct.ch, sealedR: this.acct.sealedR });
  }

  /** Both devices confirmed the code: the central one adds the new device and sends it everything; the new one waits. */
  async paired(p) {
    if (p.asCentral) return this._admit(p);
    this.offer = null;
    // the new device: the account and the chats arrive on this link
    const conn = this._attach(p.channel, p.sock, p.peer.id, true);
    this.joining = { conn, got: 0, total: 0, central: p.peer.id };
    this.core.emit('link', { step: 'joining', got: 0, total: 0 });
  }

  async _admit(p) {
    const dev = { id: p.peer.id, k: C.b64(p.spki), n: String((p.theirProfile && p.theirProfile.dn) || p.peer.name || '').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, 40), t: p.peer.type };
    const history = this.open ? this.open.history : 'none';
    if (!this.central || this.acct.list.devs.length >= MAX_DEVICES || this.acct.list.devs.some(d => d.id === dev.id)) { p.sock.close(); return; }
    this.open = null;
    const list = { ...this.acct.list, v: this.acct.list.v + 1, devs: [...this.acct.list.devs, dev] };
    await this._setList({}, list);
    const conn = this._attach(p.channel, p.sock, dev.id, true);
    const a = this.acct;
    const settings = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (SETTINGS.test(k)) settings[k] = String(localStorage.getItem(k)).slice(0, 2000); }
    this._send(conn, { t: 'link-acct', acct: { p: a.p, pk: a.pk, a: a.a, as: a.as, l: a.l, ls: a.ls, sealed: a.sealed, ...(a.ch && a.ch.length ? { ch: a.ch, ls2: a.ls2, sealedR: a.sealedR } : {}) }, profile: this.core.profile, settings });
    this._send(conn, { t: 'link-contacts', list: [...this.core.contacts.values()].map(c => this._contactOut(c)) });
    this._send(conn, { t: 'link-groups', list: [...this.core.groups.values()] });
    const since = history === 'all' ? 0 : history === 'none' ? Infinity : now() - SPAN_DAYS[history] * 86400000;
    const msgs = since === Infinity ? [] : (await S.messages.all()).filter(m => m.kind !== 'sys' && m.ts >= since).sort((x, y) => x.ts - y.ts);
    this._send(conn, { t: 'link-count', n: msgs.length });
    await this._sendMsgs(conn, msgs);
    this.core._told(conn); this._send(conn, { t: 'self-hi', ir: this.core.iroh || '', acc: this.hello() });
    this._send(conn, { t: 'link-fin', lt: now() });
    this.syncFrom[dev.id] = now(); await S.kv.set('linkSync', this.syncFrom);
    this.pushList();
    this.core.emit('link', { open: 0, added: dev.id });
  }

  // ------------------------------------------------------------------ a new device joining

  // ------------------------------------------------------------------ the QR code (2.1.1)
  // While linking is open, the central device shows a QR code: its device id, a one-time secret of 16 random bytes and,
  // when on, its key on the internet. The new device scans it and calls exactly that device (the id is checked in the
  // handshake, so no one else can answer), then proves it saw the screen: an HMAC with the secret over bytes only the two
  // ends of this encrypted link know (no one in the middle can reuse it). The six digits are not compared then; the
  // central device's owner still says yes to the name shown. The secret is new each time linking opens and dies with it.

  /** The text in the central device's QR code while linking is open, or null. */
  qrText() {
    const o = this.open;
    if (!o || !o.qr || o.until <= now() || !this.central) return null;
    return `GTSHARIK1:L:${this.core.devId}:${o.qr}:${this.core.iroh || ''}`;
  }
  /** A scanned text: { kind, id, secret, key } when it is a linking code, null otherwise.
   *  kind 'L': shown by the central device (the new one scans it); 'J': shown by a new device (the central one scans it). */
  static parseQr(text) {
    const m = /^GTSHARIK1:([LJ]):([0-9a-f]{32}):([A-Za-z0-9_-]{22}):([0-9a-f]{64})?$/.exec(String(text || '').trim());
    return m ? { kind: m[1], id: m[2], secret: m[3], key: m[4] || null } : null;
  }

  // ---- the other way round (2.1.1): a new device without a camera shows its own code, the central one scans it.
  // Same rules: the central device calls exactly the device the code names and proves it saw the code over this link;
  // the new device then only asks its owner to say yes to the account's name. The secret lives ten minutes, once.

  /** A new device that can be linked: no account, no contacts, no groups. */
  fresh() { return !this.acct && !this.core.contacts.size && !this.core.groups.size; }
  offerOpen() { const o = this.offer; return !!o && o.until > now() && this.fresh(); }
  /** The new device: opens its code for ten minutes → the text to show. */
  openOffer() {
    if (!this.fresh()) throw new Error('not empty');
    this.offer = { secret: C.b64url(C.random(16)), until: now() + LINK_OPEN };
    this.core._irohAllow();
    return this.offerText();
  }
  offerText() { return this.offerOpen() ? `GTSHARIK1:J:${this.core.devId}:${this.offer.secret}:${this.core.iroh || ''}` : null; }
  closeOffer() { this.offer = null; this.core._irohAllow(); }
  /** The central device, linking open: calls the new device whose code it scanned. */
  async admitQr(text) {
    const q = Link.parseQr(text);
    if (!q || q.kind !== 'J' || q.id === this.core.devId) throw new Error('bad code');
    if (!this.central || !this.openUntil()) throw new Error('not open');
    if (this.acct.list.devs.length >= MAX_DEVICES) throw new Error('full');
    if (this.acct.list.devs.some(d => d.id === q.id)) throw new Error('linked');
    this.qrAdmit = { id: q.id, secret: q.secret, at: now() };
    const far = !!(q.key && this.core.iroh);
    for (let i = 0; i < (far ? 4 : 12) && !this.core.nearby.get(q.id); i++) await new Promise(r => setTimeout(r, 500));
    const near = this.core.nearby.get(q.id);
    if (near && near.port) return this.core.connect(q.id, near.host, near.port, 'offer');
    if (q.key && this.core.iroh && q.key !== this.core.iroh) return this.core.connect(q.id, 'ir:' + q.key, 0, 'offer');
    throw new Error(q.key ? 'internet off' : 'not near');
  }
  /** The central device's proof, for the new device it scanned. */
  async qrAdmitProof(res) {
    const j = this.qrAdmit;
    if (!j || j.id !== res.peer.id || now() - j.at > LINK_OPEN || !res.bind) return null;
    return C.b64(await C.hmac(C.unb64url(j.secret), C.enc.encode('gt-sharik qr-j v1\n' + this.core.devId + '\n'), res.bind));
  }
  /** The new device: does this proof come from someone who scanned the code shown here now? */
  async qrOfferCheck(res, proof) {
    if (!this.offerOpen() || typeof proof !== 'string' || proof.length > 100 || !res.bind) return false;
    const want = await C.hmac(C.unb64url(this.offer.secret), C.enc.encode('gt-sharik qr-j v1\n' + res.peer.id + '\n'), res.bind);
    let got; try { got = C.unb64(proof); } catch (e) { return false; }
    return C.equal(got, want);
  }
  /** The new device: links to the device in the scanned code, at home if it is seen there, else by its key. */
  async joinQr(text) {
    const q = Link.parseQr(text);
    if (!q || q.kind !== 'L') throw new Error('bad code');
    if (this.acct) throw new Error('linked');
    if (this.core.contacts.size || this.core.groups.size) throw new Error('not empty');
    if (q.id === this.core.devId) throw new Error('bad code');
    this.qrJoin = { id: q.id, secret: q.secret, at: now() };
    // at home: the discovery may need a moment to show it
    const far = !!(q.key && this.core.iroh);           // the home network first (faster); the internet after a short look
    for (let i = 0; i < (far ? 4 : 12) && !this.core.nearby.get(q.id); i++) await new Promise(r => setTimeout(r, 500));
    const near = this.core.nearby.get(q.id);
    if (near && near.port) return this.core.connect(q.id, near.host, near.port, 'link');
    if (q.key && this.core.iroh && q.key !== this.core.iroh) return this.core.connect(q.id, 'ir:' + q.key, 0, 'link');
    throw new Error(q.key ? 'internet off' : 'not near');
  }
  /** The proof the new device sends in its request (only to the device the code named). */
  async qrProof(res) {
    const j = this.qrJoin;
    if (!j || j.id !== res.peer.id || now() - j.at > LINK_OPEN || !res.bind) return null;
    return C.b64(await C.hmac(C.unb64url(j.secret), C.enc.encode('gt-sharik qr v1\n' + this.core.devId + '\n'), res.bind));
  }
  /** The central device: does this proof come from someone who saw the code shown now? */
  async qrCheck(res, proof) {
    const o = this.open;
    if (!o || !o.qr || o.until <= now() || typeof proof !== 'string' || proof.length > 100 || !res.bind) return false;
    const want = await C.hmac(C.unb64url(o.qr), C.enc.encode('gt-sharik qr v1\n' + res.peer.id + '\n'), res.bind);
    let got; try { got = C.unb64(proof); } catch (e) { return false; }
    return C.equal(got, want);
  }

  /** Links this device to the person on another one (it must be new: no contacts, no groups). target: { id, host, port } or { key }. */
  async join(target) {
    if (this.acct) throw new Error('linked');
    if (this.core.contacts.size || this.core.groups.size) throw new Error('not empty');
    if (target.key) {
      const k = String(target.key).toLowerCase().replace(/\s+/g, '').match(/[0-9a-f]{64}/);
      if (!k || !this.core.iroh || k[0] === this.core.iroh) throw new Error('bad address');
      return this.core.connect(null, 'ir:' + k[0], 0, 'link');
    }
    if (!ID_RE.test(target.id || '') || !target.host) throw new Error('bad address');
    return this.core.connect(target.id, target.host, target.port, 'link');
  }

  async _onJoin(conn, m) {
    const j = this.joining;
    if (!j || j.conn !== conn) return;
    switch (m.t) {
      case 'link-acct': {
        const v = await this.verify(m.acct);
        const meIn = v && v.list.devs.find(d => d.id === this.core.devId);
        if (!v || !meIn || meIn.k !== C.b64(this.core.me.spki) || v.list.central !== j.central || !m.acct.sealed) { conn.channel.close(); this.joining = null; this.core.emit('link', { step: 'failed' }); return; }
        this.acct = { p: v.p, pk: v.pk, a: v.a, as: m.acct.as, l: v.l, ls: m.acct.ls, list: v.list, sealed: m.acct.sealed, ...(v.rot ? { ch: v.ch, ls2: m.acct.ls2, sealedR: sealedOk(m.acct.sealedR) } : {}) };
        await S.kv.set('acct', this.acct);
        if (m.profile && typeof m.profile.name === 'string') { this.core.profile = { name: String(m.profile.name).slice(0, 40), avatar: m.profile.avatar, pv: Number(m.profile.pv) || 1 }; await S.kv.set('profile', this.core.profile); }
        for (const [k, x] of Object.entries(m.settings || {})) if (SETTINGS.test(k) && typeof x === 'string') localStorage.setItem(k, x.slice(0, 2000));
        return;
      }
      case 'link-contacts': for (const c of Array.isArray(m.list) ? m.list.slice(0, 5000) : []) await this._contactIn(c, true); this.core._reindex(); return;
      case 'link-groups': for (const g of Array.isArray(m.list) ? m.list.slice(0, 1000) : []) await this._groupIn(g, true); return;
      case 'link-count': j.total = Number(m.n) || 0; this.core.emit('link', { step: 'joining', got: j.got, total: j.total }); return;
      case 'link-fin':
        this.syncFrom[conn.dev] = Number(m.lt) || 0; await S.kv.set('linkSync', this.syncFrom);
        this.joining = null;
        this.core._told(conn); this._send(conn, { t: 'self-hi', ir: this.core.iroh || '', acc: this.hello() });
        this.core._irohAllow();
        this.core.emit('link', { step: 'joined' });
        this.core.emit('contacts');
        this._pullBlobs(conn);
        return;
    }
  }

  // ------------------------------------------------------------------ the links between own devices

  /** A link with one of this person's devices: from a pairing (linking) or a normal connection. */
  _attach(channel, sock, dev, joining) {
    const old = this.mine.get(dev);
    if (old && old.channel !== channel) { old.replaced = true; old.channel.close(); }
    const conn = { dev, channel, sock, lastRx: now(), lastTx: now(), self: true, host: sock.remote };
    this.mine.set(dev, conn);
    channel.onJson = m => { conn.lastRx = now(); return this._onMessage(conn, m).catch(e => console.error(e)); };
    channel.onChunk = (fid, b) => { conn.lastRx = now(); return this._onChunk(conn, fid, b); };
    sock.onClose = () => { if (this.mine.get(dev) === conn) { this.mine.delete(dev); this.core.emit('link', { online: dev, up: false }); } if (this.joining && this.joining.conn === conn) { this.joining = null; this.core.emit('link', { step: 'failed' }); } };
    if (!joining) this._hello(conn);
    this.core.emit('link', { online: dev, up: true });
    if (channel.taken) channel.taken();        // what it said while the link was being made (see core._pairListen)
    return conn;
  }
  /** A normal connection from or to an own device (see core._register). */
  attach(res, sock) { const conn = this._attach(res.channel, sock, res.peer.id, false); res.channel.start(); return conn; }

  _send(conn, obj) { conn.lastTx = now(); return conn.channel.send(obj).catch(() => {}); }
  _hello(conn) {
    this.core._told(conn); this._send(conn, { t: 'self-hi', ir: this.core.iroh || '', acc: this.hello() });
    this._send(conn, { t: 'self-state', contacts: [...this.core.contacts.values()].map(c => this._contactOut(c)), groups: [...this.core.groups.values()], gone: this.core.gone, profile: this.core.profile });
    this._send(conn, { t: 'self-since', lt: this.syncFrom[conn.dev] || 0 });
  }

  async _onMessage(conn, m) {
    if (!m || typeof m.t !== 'string') return;
    if (m.t.startsWith('link-')) return this._onJoin(conn, m);
    if (m.t === 'ping') return;
    if (m.t === 'acct') return this.onList(m.acc);
    if (!this.isMine(conn.dev)) return;
    switch (m.t) {
      case 'self-hi':
        if (m.acc) await this.onList(m.acc);
        this._wantSealed(conn);
        if (typeof m.ir === 'string' && IR_RE.test(m.ir) && (this.devs[conn.dev] || {}).ir !== m.ir) { this.devs[conn.dev] = { ir: m.ir }; await S.kv.set('linkDevs', this.devs); this.core._irohAllow(); this.core._tellDevKeys(); }
        return;
      case 'self-state':
        // what was deleted there first (2.2), so that nothing below brings it back
        if (m.gone && typeof m.gone === 'object') for (const [id, at] of Object.entries(m.gone).slice(0, 5000)) if ((ID_RE.test(id) || GID_RE.test(id)) && at > 0 && at < 1e14) await this.core.learnGone(id, Number(at), conn);
        for (const c of Array.isArray(m.contacts) ? m.contacts.slice(0, 5000) : []) await this._contactIn(c, false, conn);
        this.core._reindex();
        for (const g of Array.isArray(m.groups) ? m.groups.slice(0, 1000) : []) await this._groupIn(g, false, conn);
        if (m.profile) await this._profileIn(m.profile);
        this.core.emit('contacts');
        return;
      case 'self-since': {
        const since = Number(m.lt) || 0, at = now();
        const list = (await S.messages.all()).filter(x => x.kind !== 'sys' && (x.lt || x.ts) > since).sort((x, y) => (x.lt || x.ts) - (y.lt || y.ts));
        await this._sendMsgs(conn, list);
        this._send(conn, { t: 'self-upto', lt: at });
        return;
      }
      case 'self-upto': this.syncFrom[conn.dev] = Number(m.lt) || 0; await S.kv.set('linkSync', this.syncFrom); this._pullBlobs(conn); return;
      case 'self-msgs':
        for (const x of Array.isArray(m.list) ? m.list.slice(0, 5000) : []) await this._msgIn(x, conn);
        if (this.joining && this.joining.conn === conn) { this.joining.got += (m.list || []).length; this.core.emit('link', { step: 'joining', got: this.joining.got, total: this.joining.total }); }
        return;
      case 'self-msg': if (await this._msgIn(m.m, conn)) this._pullBlobs(conn); return;
      case 'self-contact': await this._contactIn(m.c, false, conn); this.core._reindex(); this.core.emit('contacts'); return;
      // at: when (2.2); a version before that says only that it is gone, as it happens
      case 'self-cdel': if (ID_RE.test(m.id || '')) await this.core.learnGone(m.id, m.at > 0 && m.at < 1e14 ? Number(m.at) : now(), conn); return;
      case 'self-group': await this._groupIn(m.g, false, conn); this.core.emit('contacts'); return;
      case 'self-gdel': if (GID_RE.test(m.id || '')) await this.core.learnGone(m.id, m.at > 0 && m.at < 1e14 ? Number(m.at) : now(), conn); return;
      case 'self-prof': await this._profileIn(m.profile); return;
      case 'self-blob-req': return this._sendBlob(conn, m.id);
      case 'self-blob': return this._blobEnd(conn, m.id);
      case 'self-sealed':     // the newest account key's sealed copy (2.5.1): only for the chain this device already took
        if (!this.central && Array.isArray(m.ch) && this.acct.ch && JSON.stringify(m.ch) === JSON.stringify(this.acct.ch) && sealedOk(m.sealedR)) { this.acct.sealedR = m.sealedR; await S.kv.set('acct', this.acct); }
        return;
      case 'self-sealed-ask': // 2.5.3: a device of mine that was away when the key changed asks for its sealed copy
        if (this.central && this.acct && this.acct.sealedR && this.acct.ch) this._send(conn, { t: 'self-sealed', ch: this.acct.ch, sealedR: this.acct.sealedR });
        return;
      case 'self-leave':      // the device unlinks itself: the central one takes it off the list
        if (this.central) await this.removeDevice(conn.dev);
        return;
    }
  }

  async _sendMsgs(conn, list) {
    let batch = [], size = 0;
    for (const m of list) {
      const x = this._msgOut(m), n = JSON.stringify(x).length;
      if (size + n > BATCH && batch.length) { this._send(conn, { t: 'self-msgs', list: batch }); await conn.channel.flush().catch(() => {}); batch = []; size = 0; }
      batch.push(x); size += n;
    }
    if (batch.length) this._send(conn, { t: 'self-msgs', list: batch });
  }

  // ------------------------------------------------------------------ messages between own devices

  _msgOut(m) {
    const x = { ...m };
    delete x.progress;
    if (x.file) { x.file = { ...x.file }; delete x.file.path; delete x.file.enc; }     // the file and its key (2.5.4) stay on this device
    return x;
  }
  /** Sends a message that changed here to the person's other devices (not the ones it came from). */
  push(m, except) {
    if (!this.acct || !m || m.kind === 'sys') return;
    for (const conn of this.mine.values()) if (conn !== except) this._send(conn, { t: 'self-msg', m: this._msgOut(m) });
  }

  /** A message from an own device: kept if new, merged if known. True when this device needs its photo or voice. */
  async _msgIn(x, from) {
    if (!x || !MID_RE.test(x.id || '') || !KINDS.includes(x.kind)) return false;
    if (!(ID_RE.test(x.chat || '') || GID_RE.test(x.chat || '')) || !(ID_RE.test(x.from || ''))) return false;
    if (!STATES.includes(x.state)) return false;
    if ((this.core.gone[x.chat] || 0) >= (Number(x.ts) || 0) && this.core.gone[x.chat]) return false;       // of a chat deleted since
    if (this.core._isGone(x.chat)) return false;
    if (this.core.delIds && this.core.delIds[x.id]) return false;                 // deleted on this device (2.4.5)
    const m = {
      id: x.id, chat: x.chat, from: x.from, ts: Number(x.ts) || 0, kind: x.kind, state: x.state, mt: Number(x.mt) || 0,
      ...(typeof x.text === 'string' ? { text: x.text.slice(0, 8000) } : {}),
      ...(cleanRe(x.re) ? { re: cleanRe(x.re) } : {}), ...(x.fw ? { fw: true } : {}),
      ...(cleanAlb(x.alb) ? { alb: cleanAlb(x.alb) } : {}), ...(x.md === true ? { md: true } : {}),
      ...(Array.isArray(x.to) ? { to: x.to.filter(id => ID_RE.test(id)).slice(0, 64) } : {}),
      ...(Array.isArray(x.todo) ? { todo: x.todo.filter(id => ID_RE.test(id)).slice(0, 64) } : {}),
      ...(x.acks && typeof x.acks === 'object' ? { acks: Object.fromEntries(Object.entries(x.acks).filter(([k, v]) => ID_RE.test(k) && (v === 'delivered' || v === 'read'))) } : {}),
      ...(x.call && typeof x.call === 'object' ? { call: x.call } : {}), ...(x.game && typeof x.game === 'object' ? { game: x.game } : {}),
      ...(ID_RE.test(x.holder || '') ? { holder: x.holder } : {}), ...(typeof x.error === 'string' ? { error: x.error.slice(0, 40) } : {}), ...(Number(x.tries) ? { tries: Number(x.tries) } : {}),
    };
    if (x.file && typeof x.file === 'object') {
      m.file = { name: String(x.file.name || 'file').slice(0, 200), size: Number(x.file.size) || 0, mime: String(x.file.mime || '').slice(0, 100), inApp: !!x.file.inApp, ...(Number(x.file.dur) ? { dur: Number(x.file.dur) } : {}) };
      if (m.kind !== 'file' && !m.file.inApp) return false;
    }
    const rx = cleanRx(x.rx);
    if (rx) m.rx = rx;
    const local = await S.messages.get(m.id);
    let out;
    if (!local) out = m;
    else {
      out = m.mt > (local.mt || 0) ? { ...local, ...m } : { ...local };
      if (local.rx || m.rx) {            // each person's latest reaction, whichever device learnt it
        out.rx = { ...(local.rx || {}) };
        for (const [k, r] of Object.entries(m.rx || {})) if (!out.rx[k] || r.at > out.rx[k].at) out.rx[k] = r;
      }
      if (local.file && local.file.path) out.file = { ...out.file, path: local.file.path, ...(local.file.enc ? { enc: local.file.enc } : {}) };
      if (local.from === this.core.myId && local.to) {
        // sent by this person: what any device learnt about the delivery counts
        const acks = { ...(local.acks || {}) };
        for (const [k, v] of Object.entries(m.acks || {})) if (v === 'read' || !acks[k]) acks[k] = v;
        out.acks = acks;
        out.todo = (local.todo || []).filter(id => (m.todo || []).includes(id) && !acks[id]);
        if (!out.todo.length && ['pending', 'sending', 'failed'].includes(out.state) && (local.state === 'sent' || m.state === 'sent' || Object.keys(acks).length)) out.state = 'sent';
        if (out.to && out.to.every(id => acks[id])) out.state = out.to.every(id => acks[id] === 'read') ? 'read' : 'delivered';
      } else if (INBOX.includes(local.state) && INBOX.includes(m.state)) out.state = INBOX[Math.max(INBOX.indexOf(local.state), INBOX.indexOf(m.state))];
      else if (local.holder === this.core.devId && local.file) out.state = local.state;          // a file this device holds: its own state
      out.mt = Math.max(local.mt || 0, m.mt);
      const strip = x => { const o = this._msgOut(x); delete o.lt; return canon(o); };
      if (strip(out) === strip(local)) return false;
    }
    out.lt = now();
    await S.messages.put(out);
    this.push(out, facts(out) === facts(m) ? from : null);     // merged into something new: the sender gets it too
    this.core.relay(out);
    const fresh = !local && out.state === 'unread' && now() - out.ts < 10 * 60000;
    this.core.emit('message', out, fresh);
    if (out.file && out.file.inApp && !['receiving', 'failed', 'cancelled'].includes(out.state) && !(await S.blobs.get(out.id))) { this.blobWait.add(out.id); return true; }
    return false;
  }

  // a photo or voice message kept in the app: asked for once its message is here, one at a time
  async _pullBlobs(conn) {
    if (conn.pulling) return;
    conn.pulling = true;
    try {
      for (const id of [...this.blobWait]) {
        if (!this.mine.has(conn.dev)) break;
        if (await S.blobs.get(id)) { this.blobWait.delete(id); continue; }
        const m = await S.messages.get(id);
        if (!m || !m.file) { this.blobWait.delete(id); continue; }
        await new Promise(res => {
          this.blobsIn.set(id, { parts: [], got: 0, done: res, conn });
          this._send(conn, { t: 'self-blob-req', id });
          setTimeout(res, 60000);
        });
        this.blobsIn.delete(id);
      }
    } finally { conn.pulling = false; }
  }
  async _sendBlob(conn, id) {
    if (!MID_RE.test(id || '')) return;
    const b = await S.blobs.get(id);
    const size = b ? b.size : 0;
    for (let off = 0; b && off < size; off += CHUNK) {
      if (this.mine.get(conn.dev) !== conn) return;
      await conn.channel.sendChunk('s:' + id, new Uint8Array(await b.slice(off, off + CHUNK).arrayBuffer()));
      if (off % (8 * CHUNK) === 0) await conn.channel.flush().catch(() => {});
    }
    this._send(conn, { t: 'self-blob', id, size: b ? size : -1 });
  }
  _onChunk(conn, fid, bytes) {
    if (!fid.startsWith('s:')) return;
    const f = this.blobsIn.get(fid.slice(2));
    if (!f || f.conn !== conn || f.got + bytes.length > 30 * 1024 * 1024) return;
    f.parts.push(bytes.slice()); f.got += bytes.length;
  }
  async _blobEnd(conn, id) {
    const f = this.blobsIn.get(id);
    if (!f || f.conn !== conn) return;
    const m = await S.messages.get(id);
    if (m && m.file && f.got === m.file.size) {
      await S.blobs.put(id, new Blob(f.parts, { type: m.file.mime }));
      this.blobWait.delete(id);
      this.core.emit('message', m, false);
    } else if (m && f.got === 0) this.blobWait.delete(id);    // the other device does not have it either
    f.done();
  }

  // ------------------------------------------------------------------ contacts, groups, profile between own devices

  _contactOut(c) { const o = { id: c.id, ct: c.ct || c.added || 0 }; for (const k of C_FIELDS) if (c[k] !== undefined) o[k] = c[k]; return o; }
  pushContact(c) {
    if (!this.acct || !c) return;
    c.ct = now();
    for (const conn of this.mine.values()) this._send(conn, { t: 'self-contact', c: this._contactOut(c) });
  }
  /** A contact or a group deleted, told to the person's other devices (those away learn it when they are back: see _hello). */
  pushGone(id, at, except) { if (this.acct) for (const conn of this.mine.values()) if (conn !== except) this._tellGone(conn, id, at); }
  _tellGone(conn, id, at) { this._send(conn, { t: GID_RE.test(id) ? 'self-gdel' : 'self-cdel', id, at }); }
  /** Deleted here after that device had it: not taken back, and the device is told (one before 2.2 does not know it). */
  _wasDeleted(x, all, conn) {
    const at = this.core.gone[x.id];
    if (!at) return false;
    if (all) { delete this.core.gone[x.id]; S.kv.set('gone', this.core.gone); return false; }       // joining an account: its contacts as they are
    if (this.core._since(x) > at) return false;
    if (conn) this._tellGone(conn, x.id, at);
    return true;
  }

  async _contactIn(x, all, conn) {
    if (!x || !ID_RE.test(x.id || '') || x.id === this.core.myId || this.isMine(x.id) || typeof x.spki !== 'string') return;
    if (this._wasDeleted(x, all, conn)) return;
    try { if (await C.fingerprint(C.unb64(x.spki)) !== x.id) return; } catch (e) { return; }
    const local = this.core.contacts.get(x.id);
    if (local && (local.ct || 0) >= (Number(x.ct) || 0) && !all) return;
    if (local && local.spki !== x.spki && !(Number(x.keyChanged) > 0)) return;
    const c = { ...(local || {}), id: x.id, ct: Number(x.ct) || now() };
    for (const k of C_FIELDS) if (x[k] !== undefined && k !== 'acc' && k !== 'accDevs' && k !== 'accV') c[k] = x[k];
    c.name = String(c.name || '?').slice(0, 40); c.via = c.via === 'group' ? 'group' : c.via === 'asked' ? 'asked' : 'code';   // asked: accepted from a group (2.4.2)
    if (c.ir && !IR_RE.test(c.ir)) delete c.ir;
    for (const f of ['irs', 'irv']) if (c[f]) c[f] = typeof c[f] === 'object' ? Object.fromEntries(Object.entries(c[f]).filter(([k, v]) => ID_RE.test(k) && IR_RE.test(v)).slice(0, 8)) : {};
    // the contact's own devices: only what its signed list proves
    if (x.acc) {
      const v = await this.verify(x.acc), cur = c.acc ? await this.verify(c.acc) : null;
      if (v && v.p === c.id && v.pk === c.spki && (!cur || newer(cur, v) || (cur.ak === v.ak && v.list.v === cur.list.v))) { c.acc = x.acc; c.accDevs = v.list.devs.map(d => ({ id: d.id, k: d.k })); c.accV = v.list.v; }
    }
    c.added ||= now();
    this.core.contacts.set(c.id, c);
    await S.contacts.put(c);
  }

  pushGroup(g) { if (this.acct && g) for (const conn of this.mine.values()) this._send(conn, { t: 'self-group', g }); }
  async _groupIn(g, all, conn) {
    if (!g || !GID_RE.test(g.id || '') || !Array.isArray(g.members) || g.members.length > 256 || !g.members.every(id => ID_RE.test(id))) return;
    if (this._wasDeleted({ ...g, owner: g.owner || 'x' }, all, conn)) return;
    const local = this.core.groups.get(g.id);
    const v = Number(g.v) || 1;
    if (local && local.v >= v && !all) return;
    const list = x => Array.isArray(x) ? x.filter(id => ID_RE.test(id)).slice(0, 256) : [];
    const ok = {
      id: g.id, name: String(g.name || '…').slice(0, 40), owner: ID_RE.test(g.owner || '') ? g.owner : g.members[0], members: g.members, v,
      created: Number(g.created) || now(), admins: list(g.admins), banned: list(g.banned), posters: list(g.posters),
      mode: ['all', 'admins', 'owner', 'list'].includes(g.mode) ? g.mode : 'all', limits: {}, closed: !!g.closed, ...(g.removed ? { removed: true } : {}),
      ...(g.kind === 'channel' ? { kind: 'channel', count: Math.max(0, Math.min(100000, Math.floor(Number(g.count)) || 0)) } : {}), ...(Array.isArray(g.invited) ? { invited: list(g.invited) } : {}),
    };
    if (g.limits && typeof g.limits === 'object') for (const [id, x] of Object.entries(g.limits)) if (ID_RE.test(id) && (x === 'slow' || x === 'mute')) ok.limits[id] = x;
    this.core.groups.set(ok.id, ok);
    await S.groups.put(ok);
  }

  pushProfile() { if (this.acct) for (const conn of this.mine.values()) this._send(conn, { t: 'self-prof', profile: this.core.profile }); }
  async _profileIn(p) {
    if (!p || typeof p.name !== 'string' || !(Number(p.pv) > ((this.core.profile && this.core.profile.pv) || 0))) return;
    await this.core.saveProfile(p.name, p.avatar, Number(p.pv), { st: p.st, away: p.away === true });     // 2.5.4: with the status
  }

  // ------------------------------------------------------------------ the list: news, removing a device, taking over

  /** Everyone who should know the newest list: the contacts' devices that are connected, and own devices. */
  pushList() {
    const acc = this.hello();
    if (!acc) return;
    for (const conn of this.core.conns.values()) this.core._send(conn, { t: 'acct', acc });
    for (const conn of this.mine.values()) this._send(conn, { t: 'acct', acc });
    this.core._tellDevKeys();       // after the list, so contacts already know the devices the keys are for
  }

  /** A list from an own device (or in its handshake): taken if newer. Left out of it, this device forgets the account. */
  async onList(acc) {
    if (!this.acct) return;
    const v = await this.verify(acc), cur = await this.verify(this.hello());
    if (!v || !newer(cur, v)) return;
    const meIn = v.list.devs.some(d => d.id === this.core.devId);
    const newKey = !cur || v.ak !== cur.ak;
    this.acct = { ...this.acct, as: acc.as, l: v.l, ls: acc.ls, list: v.list, ch: v.ch, ...(v.rot ? { ls2: acc.ls2 } : {}) };
    if (newKey) delete this.acct.sealedR;               // its sealed copy follows from the central device (self-sealed)
    if (!meIn) { await this.core.wipe('unlinked'); return; }
    if (v.list.central !== this.core.devId && this.key) { this.key = null; this.keyR = null; await S.kv.set('acctKey', null); await S.kv.set('acctKeyR', null); }
    await S.kv.set('acct', this.acct);
    for (const [dev, conn] of this.mine) if (!v.list.devs.some(d => d.id === dev)) conn.channel.close();
    this._wantSealed();
    this.pushList();
    this.core._irohAllow();
    this.core.emit('link', { list: v.list.v });
  }

  /**
   * The central device takes a device off the list (lost, sold…): refused everywhere the new list arrives. With the
   * account's password (2.5.1) a new account key is made too, so the sealed copy the device kept is of no more use.
   * → true, 'wrong' (the password), or false
   */
  async removeDevice(dev, password) {
    if (!this.central || dev === this.core.devId) return false;
    const list = this.acct.list;
    if (!list.devs.some(d => d.id === dev)) return false;
    let nk = {};
    if (password !== undefined) { nk = await this._newKey(password); if (!nk) return 'wrong'; }
    await this._setList(nk, { ...list, v: list.v + 1, devs: list.devs.filter(d => d.id !== dev), gone: goneWith(list, dev) });
    this.pushList();
    this._sendSealed();
    const conn = this.mine.get(dev);
    if (conn) setTimeout(() => conn.channel.close(), 1500);
    delete this.syncFrom[dev]; delete this.devs[dev];
    await S.kv.set('linkSync', this.syncFrom); await S.kv.set('linkDevs', this.devs);
    this.core.emit('link', { removed: dev });
    return true;
  }

  /** This device takes over from a lost central one, with the password; dropOld: take the old one off the list. */
  async takeOver(password, dropOld) {
    if (!this.acct || this.central) return 'no';
    if (this.tries.until > now()) return 'wait';
    const key = await C.openAccountKey(password, this.acct.sealed || {});
    if (!key) {
      this.tries.n++;
      if (this.tries.n >= 5) { this.tries.until = now() + Math.min(60, 5 * 2 ** (this.tries.n - 5)) * 60000; }
      await S.kv.set('linkTries', this.tries);
      return 'wrong';
    }
    // the key must really be this account's
    const probe = C.random(32);
    if (!await C.verify(await C.importVerifyKey(C.unb64(this.acct.a)), probe, await C.sign(key, probe))) return 'wrong';
    // the newest key too (2.5.1), from its sealed copy; without it this device cannot sign for those who know it
    let keyR = null;
    if (this.acct.ch && this.acct.ch.length) {
      keyR = this.acct.sealedR ? await C.openAccountKey(password, this.acct.sealedR) : null;
      const probe2 = C.random(32);
      if (!keyR || !await C.verify(await C.importVerifyKey(C.unb64(this.acct.ch[this.acct.ch.length - 1].a)), probe2, await C.sign(keyR, probe2))) return 'nokey';
    }
    this.tries = { n: 0, until: 0 }; await S.kv.set('linkTries', this.tries);
    this.key = key; this.keyR = keyR;
    await S.kv.set('acctKey', key); await S.kv.set('acctKeyR', keyR);
    const list = this.acct.list, old = list.central;
    const nl = { ...list, v: list.v + 1, central: this.core.devId, devs: dropOld ? list.devs.filter(d => d.id !== old) : list.devs, ...(dropOld ? { gone: goneWith(list, old) } : {}) };
    this.acct.list = { ...list, central: this.core.devId };                // central now, for the new key below
    const nk = dropOld ? (await this._newKey(password)) || {} : {};         // the lost device kept a sealed copy: a new key
    await this._setList(nk, nl);
    this._sendSealed();
    // contacts taken for older ones (reached through the lost device until now) are called at once, not in ten minutes
    for (const k of [...this.core.lastTry.keys()]) if (k.startsWith('old|')) this.core.lastTry.delete(k);
    this.pushList();
    this.core.emit('link', { central: this.core.devId });
    return 'ok';
  }

  /** This device leaves the account: the central one is told (if it can be), then everything here is erased. */
  async leave() {
    if (!this.acct) return;
    if (this.central) {
      if (this.acct.list.devs.length > 1) return 'central';
      await S.kv.set('acct', null); await S.kv.set('acctKey', null); await S.kv.set('acctKeyR', null); this.acct = null; this.key = null; this.keyR = null;
      this.core.emit('link', { left: true });
      return 'ok';
    }
    for (const conn of this.mine.values()) this._send(conn, { t: 'self-leave' });
    await new Promise(r => setTimeout(r, 800));
    await this.core.wipe('left');
    return 'ok';
  }

  // ------------------------------------------------------------------ reaching own devices

  /** The iroh keys of own devices, let in like contacts'. */
  irohKeys() { return this.acct ? Object.entries(this.devs).filter(([id, d]) => this.isMine(id) && d && d.ir).map(([, d]) => d.ir) : []; }

  /** Own devices nearby on the home network, or by their key on the internet: the smaller id calls first. */
  tick() {
    if (!this.acct) return;
    const core = this.core, t = now();
    for (const conn of this.mine.values()) {
      if (core._silent(conn, t)) { conn.channel.close(); continue; }
      if (t - conn.lastTx > 15000) this._send(conn, { t: 'ping' });
    }
    for (const d of this.acct.list.devs) {
      if (d.id === core.devId || this.mine.has(d.id) || core.connecting.has(d.id)) continue;
      const wait = core.devId < d.id ? 4000 : 9000;
      const near = core.nearby.get(d.id);
      if (near && near.port) {
        if (t - (this.lastTry.get(d.id) || 0) < wait) continue;
        this.lastTry.set(d.id, t);
        core.connect(d.id, near.host, near.port, false).catch(() => {});
        continue;
      }
      const ir = (this.devs[d.id] || {}).ir;
      if (core.iroh && ir && t - (this.lastTry.get('ir|' + d.id) || 0) >= (core.devId < d.id ? SELF_EVERY : 2 * SELF_EVERY)) {
        this.lastTry.set('ir|' + d.id, t);
        core.connect(d.id, 'ir:' + ir, 0, false).catch(() => {});
      }
    }
  }
}
