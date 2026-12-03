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
