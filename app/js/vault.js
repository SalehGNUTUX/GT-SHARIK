// 2.5.3: "Encrypt the app's data" - everything Sharik keeps on this device (messages, photos, voice messages, files kept
// in the app, contacts, groups, drafts) is sealed with a storage key (AES-256-GCM, vault-pack.js) before it is written.
// The storage key is random, made on this device and never sent anywhere (not to linked devices either). It is kept only
// wrapped: by a key made from the app lock's password or pattern (PBKDF2-SHA256), and on Android, when the fingerprint
// opens the lock, also by a key in the phone's secure hardware that works only just after a real fingerprint.
// After the app is started again nothing can be read until the lock is opened once, as with a phone after a restart.
// The record of the vault itself is not secret: { v, want: 'on'|'off', done, salt, iter, w, bio }.
import * as C from './crypto.js';
import * as S from './store.js';

const META = 'vault', AD = C.enc.encode('gt-sharik vault v1');

async function passKey(password, salt, iter) {
  const base = await crypto.subtle.importKey('raw', C.enc.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const useKey = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export class Vault {
  constructor() { this.meta = null; this.raw = null; this.running = null; this.progress = null; this.subs = []; this.native = null; }
  on(fn) { this.subs.push(fn); }
  _say() { for (const f of this.subs) try { f(this); } catch (e) {} }
  async load() {
    const m = await S.kv.get(META).catch(() => null);
    this.meta = m && typeof m === 'object' && (m.want === 'on' || m.want === 'off') && typeof m.w === 'string' ? m : null;
    return this.meta;
  }
  /** Turned on (or still being undone): the lock must be opened before anything is read. */
  get needed() { return !!this.meta; }
  get enabled() { return !!this.meta && this.meta.want === 'on'; }
  get open() { return !!this.raw; }
  get hasBio() { return !!(this.meta && this.meta.bio); }
  async _save() { await S.kv.set(META, this.meta); }
  async _use(raw) { this.raw = raw; S.setVault({ key: await useKey(raw), on: this.meta.want === 'on' }); }

  async _wrap(password) {
    const salt = C.random(16), iv = C.random(12), k = await passKey(password, salt, C.PBKDF2_ITER);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: AD }, k, this.raw));
    return { salt: C.b64(salt), iter: C.PBKDF2_ITER, w: C.b64(C.concat(iv, ct)) };
  }

  /** Opened with the lock's password or pattern (already checked by the lock). → true, or false when it does not open it */
  async unlock(password) {
    if (!this.meta) return true;
    try {
      const iter = Number(this.meta.iter);
      if (!(iter >= 100000 && iter <= 10000000)) return false;
      const k = await passKey(password, C.unb64(this.meta.salt), iter), w = C.unb64(this.meta.w);
      const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: w.subarray(0, 12), additionalData: AD }, k, w.subarray(12)));
      if (raw.length !== 32) return false;
      await this._use(raw);
      return true;
    } catch (e) { return false; }
  }

  /** Opened by the fingerprint (Android, just after the phone said yes to a real one). → true or false */
  async unlockBio(native) {
    if (!this.meta || !this.meta.bio || !native.vault) return false;
    const r = await native.vault.open(this.meta.bio).catch(() => '');
    if (typeof r !== 'string' || !r) return false;
    try { const raw = C.unb64(r); if (raw.length !== 32) return false; await this._use(raw); return true; } catch (e) { return false; }
  }

  /** The fingerprint may open it too: wrapped by the phone's key, right after the fingerprint was given. → true or false */
  async addBio(native) {
    if (!this.meta || !this.raw || !native.vault) return false;
    const r = await native.vault.wrap(C.b64(this.raw)).catch(() => '');
    if (typeof r !== 'string' || !r) return false;
    this.meta.bio = r; await this._save(); return true;
  }
  async dropBio(native = this.native) {
    if (native && native.vault) native.vault.forget();
    if (this.meta && this.meta.bio) { this.meta.bio = null; await this._save(); }
  }

  /** Turned on, with the lock's password or pattern (checked by the caller). Then sealed, a part at a time. */
  async enable(password) {
    if (this.meta && this.meta.want === 'on') return;
    if (!this.raw) this.raw = C.random(32);
    this.meta = { v: 1, want: 'on', done: false, at: Date.now(), bio: (this.meta && this.meta.bio) || null, ...(await this._wrap(password)) };
    await this._save();
    await this._use(this.raw);
    this._say();
    this.run().catch(e => console.error(e));             // the caller may wait for it: vault.running, or run()
  }

  /** A new password or pattern for the lock: the storage key is wrapped again (nothing else is written again). */
  async rewrap(password) {
    if (!this.meta || !this.raw) return;
    Object.assign(this.meta, await this._wrap(password));
    await this._save();
  }

  /** Turned off: everything opened again, then the storage key is forgotten. */
  async disable() {
    if (!this.meta || !this.raw) return false;
    if (this.running) await this.running.catch(() => {});
    this.meta.want = 'off'; this.meta.done = false; await this._save();
    S.setVault({ key: await useKey(this.raw), on: false });
    this._say();
    await this.run();
    return !this.meta;
  }

  /** Seals (or opens) whatever is not yet as it should be, until a whole pass finds nothing left. Resumed at each start. */
  run(stopAfter) {
    if (this.running) return this.running;
    const go = async () => {
      try {
        for (let pass = 0; pass < 6; pass++) {
          const n = await S.migrate((d, t) => { this.progress = { d, t }; this._say(); }, stopAfter);
          if (n === 0) break;
        }
        if (this.meta && this.meta.want === 'off') {
          // all in the clear again: the key is forgotten (here, and the phone's copy for the fingerprint)
          await S.kv.del(META);
          if (this.native && this.native.vault) this.native.vault.forget();
          this.meta = null; this.raw = null; S.setVault(null);
        } else if (this.meta) { this.meta.done = true; await this._save(); }
      } finally { this.running = null; this.progress = null; this._say(); }
    };
    return (this.running = go());
  }
}
