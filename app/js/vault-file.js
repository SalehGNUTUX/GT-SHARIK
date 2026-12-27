// Encrypted files on the disk (2.5.4): with the app's data encrypted (vault.js), what a chat writes to the Downloads
// folder (a received file, a received photo's copy, a copy of a file sent from the disk) is written sealed, as
// "<name>.sharik". Outside the app it is unreadable; the phone or computer opens it with Sharik, which shows it after
// the lock. A plain copy is made only on purpose, after the lock again ("save a copy").
//
// Each file has its own random 256-bit key, kept in its message (the message itself is sealed in the encrypted
// storage): deleting the message forgets the key, and the file can never be read again, even if it stays on the disk.
//
// The format, chunked so a large file is written and read piece by piece (and cut or reordered pieces are refused):
//   "GTSHRK01" (8) | version 1 (1) | length of the message id (1) | message id (ASCII) | nonce (8)
//   then pieces of CHUNK bytes of the file (the last one shorter, maybe empty), each AES-256-GCM:
//   iv = nonce ‖ piece number (32-bit big-endian); AAD = "sharik-file\0" + id + "\0" + number + "\0" + (last ? "L" : "M")
// The message id in the clear only lets Sharik find the message (and its key) when the file is opened from outside.

export const MAGIC = 'GTSHRK01';
export const EXT = '.sharik';
export const CHUNK = 65536;
const TAG = 16;
const te = new TextEncoder();
const MID_RE = /^[A-Za-z0-9_-]{8,64}$/;

const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** A new random key, as it is kept in the message (base64). */
export function newFileKey() { return b64(crypto.getRandomValues(new Uint8Array(32))); }
export function isFileKey(k) { return typeof k === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(k); }

function header(mid, nonce) {
  const id = te.encode(mid);
  const h = new Uint8Array(8 + 2 + id.length + 8);
  h.set(te.encode(MAGIC), 0); h[8] = 1; h[9] = id.length; h.set(id, 10); h.set(nonce, 10 + id.length);
  return h;
}
/** The size of the sealed file for a file of n bytes. */
export function sealedSize(mid, n) { return 18 + te.encode(mid).length + n + TAG * (Math.floor(n / CHUNK) + 1); }

/** The header's message id and nonce, or null when these bytes are not a sealed file's beginning. */
export function readHeader(bytes) {
  if (!bytes || bytes.length < 18 || String.fromCharCode(...bytes.subarray(0, 8)) !== MAGIC || bytes[8] !== 1) return null;
  const n = bytes[9]; if (bytes.length < 18 + n) return null;
  const mid = String.fromCharCode(...bytes.subarray(10, 10 + n));
  if (!MID_RE.test(mid)) return null;
  return { mid, nonce: bytes.slice(10 + n, 18 + n), start: 18 + n };
}

const ivOf = (nonce, i) => { const iv = new Uint8Array(12); iv.set(nonce, 0); new DataView(iv.buffer).setUint32(8, i); return iv; };
const aadOf = (mid, i, last) => te.encode('sharik-file\0' + mid + '\0' + i + '\0' + (last ? 'L' : 'M'));
const keyOf = k => crypto.subtle.importKey('raw', unb64(k), 'AES-GCM', false, ['encrypt', 'decrypt']);

/**
 * Writes a file sealed, through out(bytes) (the app's file handle); write() takes the pieces as they come, end()
 * seals the last one. The writer never holds more than one piece.
 */
export class SealWriter {
  constructor(fileKey, mid, out) { this.k = fileKey; this.mid = mid; this.out = out; this.buf = new Uint8Array(CHUNK); this.n = 0; this.i = 0; this.done = false; }
  async start() {
    if (!MID_RE.test(this.mid) || !isFileKey(this.k)) throw new Error('bad key');
    this.key = await keyOf(this.k); this.nonce = crypto.getRandomValues(new Uint8Array(8));
    await this.out(header(this.mid, this.nonce));
    return this;
  }
  async _piece(last) {
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivOf(this.nonce, this.i), additionalData: aadOf(this.mid, this.i, last) }, this.key, this.buf.subarray(0, this.n)));
    this.i++; this.n = 0;
    await this.out(ct);
  }
  async write(bytes) {
    if (this.done) throw new Error('ended');
    let at = 0;
    while (at < bytes.length) {
      // a full piece is sealed only once more follows: the last piece is always the one end() seals (maybe empty)
      if (this.n === CHUNK) await this._piece(false);
      const take = Math.min(CHUNK - this.n, bytes.length - at);
      this.buf.set(bytes.subarray(at, at + take), this.n); this.n += take; at += take;
    }
  }
  async end() {
    if (this.done) return; this.done = true;
    if (this.n === CHUNK) { await this._piece(false); }
    await this._piece(true);
  }
}

/**
 * The whole file opened, from read(offset, length) → bytes (the app's file reader). Throws when it is not a sealed
 * file of this message, was changed, cut short or lengthened. maxBytes: a guard against opening a huge file in memory.
 */
export async function openSealed(fileKey, mid, read, total, { mime = '', maxBytes = 1 << 30 } = {}) {
  const head = await read(0, 18 + 64);
  const hd = readHeader(head);
  if (!hd || hd.mid !== mid) throw new Error('not this file');
  const key = await keyOf(fileKey);
  const body = total - hd.start;
  const pieces = Math.ceil(body / (CHUNK + TAG));
  if (body < TAG || pieces < 1 || body - pieces * TAG > maxBytes) throw new Error(body < TAG ? 'short' : 'too big');
  const parts = [];
  for (let i = 0, at = hd.start; i < pieces; i++) {
    const len = Math.min(CHUNK + TAG, total - at);
    const ct = await read(at, len);
    if (ct.length !== len) throw new Error('short');
    const last = i === pieces - 1;
    if (!last && len !== CHUNK + TAG) throw new Error('short');
    parts.push(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivOf(hd.nonce, i), additionalData: aadOf(mid, i, last) }, key, ct)));
    at += len;
  }
  return new Blob(parts, { type: mime });
}
