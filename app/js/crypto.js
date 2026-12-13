// Crypto helpers on WebCrypto only (P-256 ECDSA/ECDH, HKDF-SHA256, AES-256-GCM).
const subtle = crypto.subtle;
export const enc = new TextEncoder();
export const dec = new TextDecoder();

export const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
export const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const hex = u8 => Array.from(u8, b => b.toString(16).padStart(2, '0')).join('');
export const random = n => crypto.getRandomValues(new Uint8Array(n));
export const randomId = () => hex(random(12));

export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
export function equal(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function hmac(key, ...parts) { const k = await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return new Uint8Array(await subtle.sign('HMAC', k, concat(...parts))); }
export const b64url = u8 => b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64url = s => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4));
export async function sha256(...parts) { return new Uint8Array(await subtle.digest('SHA-256', concat(...parts))); }

/** The long-term identity: ECDSA P-256, private key never extractable. */
export async function newIdentity() {
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
  const spki = new Uint8Array(await subtle.exportKey('spki', kp.publicKey));
  return { privateKey: kp.privateKey, publicKey: kp.publicKey, spki, id: await fingerprint(spki) };
}
export async function fingerprint(spki) { return hex(await sha256(spki)).slice(0, 32); }
export const importVerifyKey = spki => subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
export async function sign(privateKey, data) { return new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, data)); }
export async function verify(publicKey, data, sig) {
  try { return await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, sig, data); } catch (e) { return false; }
}

export async function newEphemeral() {
  const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  return { privateKey: kp.privateKey, raw: new Uint8Array(await subtle.exportKey('raw', kp.publicKey)) };
}
export async function ecdh(privateKey, peerRaw) {
  const pub = await subtle.importKey('raw', peerRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  return new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: pub }, privateKey, 256));
}
export async function hkdf(ikm, salt, info, bytes) {
  const k = await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) }, k, bytes * 8));
}
export const aesKey = raw => subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
export async function seal(key, iv, data) { return new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, data)); }
export async function open(key, iv, data) { return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv }, key, data)); }

/** "١٢٣ ٤٥٦" or "123-456" → "123456". */
export function normaliseCode(s) {
  return String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/\D/g, '');
}

// ------------------------------------------------------------------ the account key (linked devices, since 1.8)
// One per person, made on the first device that links another one. It signs the list of the person's devices; the
// first device's identity key signs the account key once, so anyone who knows that identity can check the chain.
// The private part is kept unextractable; a copy sealed with a password (PBKDF2-SHA256, AES-256-GCM) goes to the
// person's own devices only, so one of them can take over when the first device is lost.
export const PBKDF2_ITER = 600000;
export async function newAccountKey(password) {
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pkcs8 = new Uint8Array(await subtle.exportKey('pkcs8', kp.privateKey));
  const spki = new Uint8Array(await subtle.exportKey('spki', kp.publicKey));
  const sealed = await sealWithPassword(password, pkcs8);
  const privateKey = await subtle.importKey('pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  pkcs8.fill(0);
  return { privateKey, spki, sealed };
}
async function passKey(password, salt, iter) {
  const base = await subtle.importKey('raw', enc.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function sealWithPassword(password, bytes) {
  const salt = random(16), iv = random(12);
  const k = await passKey(password, salt, PBKDF2_ITER);
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('gt-sharik account v1') }, k, bytes));
  return { salt: b64(salt), iv: b64(iv), ct: b64(ct), iter: PBKDF2_ITER };
}
/** The account's private key from its sealed copy, or null when the password is wrong. */
export async function openAccountKey(password, sealed) {
  try {
    const iter = Number(sealed.iter);
    if (!(iter >= 100000 && iter <= 10000000)) return null;
    const k = await passKey(password, unb64(sealed.salt), iter);
    const pkcs8 = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv), additionalData: enc.encode('gt-sharik account v1') }, k, unb64(sealed.ct)));
    const key = await subtle.importKey('pkcs8', pkcs8, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    pkcs8.fill(0);
    return key;
  } catch (e) { return null; }
}
