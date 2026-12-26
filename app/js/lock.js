// The app's lock: a password or a pattern (pattern.js) asked when Sharik is opened (off until the person turns it on, on this device only).
// What is kept is a salted PBKDF2 hash, never the password. Sharik itself goes on behind the lock, so messages and calls
// still arrive. It keeps people who hold the device away from the app. Since 2.5.3 it can also open the app's data
// encrypted on the disk (vault.js), when the person turns that on.
import * as C from './crypto.js';
import * as S from './store.js';
import { isPattern } from './pattern.js';

export const MIN = 4;
export const AFTER = [0, 1, 5, 15];                  // minutes out of the app before it asks again
const FREE = 5, MAX_WAIT = 60;                       // wrong tries before waiting; the longest wait (minutes)

async function hash(password, salt, iter) {
  const k = await crypto.subtle.importKey('raw', C.enc.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, k, 256));
}

export class AppLock {
  constructor() { this.rec = null; this.locked = false; this.busy = null; }
  async load() { this.rec = (await S.kv.get('lock')) || null; this.locked = this.opens; }
  // what the lock guards (2.4.0), each on its own: opening the app (and after leaving it), the settings, deleting
  get opens() { return !!this.rec && this.rec.open !== false; }
  get guards() { return !!this.rec && this.rec.settings !== false; }
  get dels() { return !!this.rec && this.rec.dels === true; }
  get on() { return !!this.rec; }
  async _save() { await S.kv.set('lock', this.rec); }

  get pattern() { return !!this.rec && this.rec.kind === 'pattern'; }
  /** A new password or pattern (the caller has checked the old one, when there was one). */
  async set(password, kind = 'pw') {
    if (kind === 'pattern' ? !isPattern(password) : String(password).length < MIN) throw new Error('short');
    const salt = C.random(16), h = await hash(password, salt, C.PBKDF2_ITER);
    this.rec = { after: 1, calls: false, bio: false, ...(this.rec || {}), kind: kind === 'pattern' ? 'pattern' : 'pw', salt: C.b64(salt), hash: C.b64(h), iter: C.PBKDF2_ITER, n: 0, until: 0, at: 0 };
    await this._save();
    if (this.onSet) await this.onSet(password);          // 2.5.3: the encrypted data's key, wrapped again (vault.js)
  }
  async option(k, v) { if (!this.rec || !(k === 'calls' || k === 'bio' || k === 'tip' || k === 'open' || k === 'settings' || k === 'dels' ? typeof v === 'boolean' : k === 'after' && AFTER.includes(v))) return; this.rec[k] = v; await this._save(); }
  async off() { this.rec = null; this.locked = false; await S.kv.del('lock'); }

  /** Opened by the fingerprint: the wrong passwords before it no longer count. */
  async passed() { const r = this.rec; if (r && (r.n || r.until)) { r.n = 0; r.until = 0; await this._save(); } }

  /** Seconds still to wait after too many wrong tries. The clock turned back does not shorten it. */
  wait() {
    const r = this.rec; if (!r || !r.until) return 0;
    const now = Date.now();
    if (now < r.at) { r.until = now + (r.until - r.at); r.at = now; this._save(); }      // counted again from the new time
    return Math.max(0, Math.ceil((r.until - now) / 1000));
  }

  /** → 'ok' | 'wrong' | 'wait'. One at a time: tries sent together are counted one by one. */
  check(password) {
    const run = async () => {
      const r = this.rec; if (!r) return 'ok';
      if (this.wait() > 0) return 'wait';
      // counted before it is looked at: closing the app in the middle does not give a free try
      r.n++; r.at = Date.now(); r.until = r.n >= FREE ? r.at + Math.min(MAX_WAIT, 2 ** (r.n - FREE)) * 60000 : 0;
      await this._save();
      const ok = C.equal(await hash(password, C.unb64(r.salt), r.iter), C.unb64(r.hash));
      if (!ok) return this.wait() > 0 ? 'wait' : 'wrong';
      r.n = 0; r.until = 0; await this._save();
      return 'ok';
    };
    return (this.busy = (this.busy || Promise.resolve()).then(run, run));
  }
}
