// 2.5.3: what the app keeps, encrypted before it is written (the choice "encrypt the app's data", see vault.js).
// A record is turned into bytes (pack: its shape as JSON, its binary parts - photos, voice, files - after it), then
// sealed with AES-GCM under the storage key. The store's name and the record's key are bound in (additional data),
// so a sealed record moved to another place or another id does not open. Pure functions: also run by the unit tests.

const TAG = '\u0000t';
const VIEWS = ['Uint8Array', 'Int8Array', 'Uint8ClampedArray', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array', 'DataView'];
const enc = new TextEncoder(), dec = new TextDecoder();
export const VERSION = 1;

/**
 * A value as bytes, or null when it holds something that cannot be written out (a CryptoKey: kept as the browser keeps
 * it, which is not readable by the app either, or an object of an unknown kind): then it is kept as it is.
 */
export async function pack(value) {
  const bins = [];
  let no = false;
  const bin = u => { bins.push(u); return bins.length - 1; };
  const walk = async x => {
    if (no) return null;
    if (x === null || typeof x === 'boolean' || typeof x === 'string') return x;
    if (typeof x === 'number') return Number.isFinite(x) && !Object.is(x, -0) ? x : { [TAG]: 'n', v: Object.is(x, -0) ? '-0' : String(x) };
    if (x === undefined) return { [TAG]: 'u' };
    if (typeof x === 'bigint') return { [TAG]: 'i', v: x.toString() };
    if (typeof x !== 'object') { no = true; return null; }
    if (Array.isArray(x)) { const o = []; for (let i = 0; i < x.length; i++) o.push(await walk(x[i])); return o; }
    if (ArrayBuffer.isView(x)) {
      const c = x.constructor && x.constructor.name;
      if (!VIEWS.includes(c)) { no = true; return null; }
      return { [TAG]: 'a', c, i: bin(new Uint8Array(x.buffer, x.byteOffset, x.byteLength).slice()) };
    }
    if (x instanceof ArrayBuffer) return { [TAG]: 'b', i: bin(new Uint8Array(x.slice(0))) };
    if (typeof Blob !== 'undefined' && x instanceof Blob) {
      const o = { [TAG]: 'B', t: x.type, i: bin(new Uint8Array(await x.arrayBuffer())) };
      if (typeof File !== 'undefined' && x instanceof File) { o.n = x.name; o.m = x.lastModified; }
      return o;
    }
    if (x instanceof Date) return { [TAG]: 'd', v: x.getTime() };
    if (x instanceof Map) { const e = []; for (const [k, v] of x) e.push([await walk(k), await walk(v)]); return { [TAG]: 'M', e }; }
    if (x instanceof Set) { const e = []; for (const v of x) e.push(await walk(v)); return { [TAG]: 'S', e }; }
    const p = Object.getPrototypeOf(x);
    if ((p !== Object.prototype && p !== null) || Object.prototype.hasOwnProperty.call(x, TAG)) { no = true; return null; }
    const o = {};
    for (const k of Object.keys(x)) o[k] = await walk(x[k]);
    return o;
  };
  const shape = await walk(value);
  if (no) return null;
  const head = enc.encode(JSON.stringify(shape));
  let size = 4 + head.length;
  for (const b of bins) size += 4 + b.length;
  const out = new Uint8Array(size), dv = new DataView(out.buffer);
  let at = 0;
  dv.setUint32(at, head.length); at += 4; out.set(head, at); at += head.length;
  for (const b of bins) { dv.setUint32(at, b.length); at += 4; out.set(b, at); at += b.length; }
  return out;
}

/** The value back from pack()'s bytes. */
export function unpack(bytes) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  let at = 0;
  const n = dv.getUint32(at); at += 4;
  const shape = JSON.parse(dec.decode(u.subarray(at, at + n))); at += n;
  const bins = [];
  while (at < u.length) { const l = dv.getUint32(at); at += 4; bins.push(u.slice(at, at + l)); at += l; }
  const walk = x => {
    if (x === null || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.map(walk);
    const t = x[TAG];
    if (t === undefined) { const o = {}; for (const k of Object.keys(x)) o[k] = walk(x[k]); return o; }
    switch (t) {
      case 'n': return x.v === '-0' ? -0 : Number(x.v);
      case 'u': return undefined;
      case 'i': return BigInt(x.v);
      case 'a': { const b = bins[x.i]; if (x.c === 'DataView') return new DataView(b.buffer); if (!VIEWS.includes(x.c)) throw new Error('bad view'); return new globalThis[x.c](b.buffer); }
      case 'b': return bins[x.i].buffer;
      case 'B': return x.n !== undefined && typeof File !== 'undefined' ? new File([bins[x.i]], x.n, { type: x.t, lastModified: x.m }) : new Blob([bins[x.i]], { type: x.t });
      case 'd': return new Date(x.v);
      case 'M': return new Map(x.e.map(([k, v]) => [walk(k), walk(v)]));
      case 'S': return new Set(x.e.map(walk));
    }
    throw new Error('bad tag');
  };
  return walk(shape);
}

const aad = (store, key) => enc.encode('sharik-store\u0000' + store + '\u0000' + String(key));

/** → the sealed bytes [version, iv(12), ciphertext], or null when the value is kept as it is (see pack). */
export async function seal(cryptoKey, store, key, value) {
  const p = await pack(value);
  if (!p) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(store, key) }, cryptoKey, p));
  const out = new Uint8Array(13 + ct.length);
  out[0] = VERSION; out.set(iv, 1); out.set(ct, 13);
  return out;
}

/** The value from sealed bytes. Throws when they were changed, or belong to another store or key. */
export async function open(cryptoKey, store, key, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 29 || bytes[0] !== VERSION) throw new Error('vault: bad record');
  const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 13), additionalData: aad(store, key) }, cryptoKey, bytes.subarray(13));
  return unpack(new Uint8Array(p));
}
