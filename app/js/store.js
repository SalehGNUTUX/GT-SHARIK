// Local storage in IndexedDB. Everything stays on this device; keys are non-extractable CryptoKeys.
// One database per account on this device (accounts.js): the open one, chosen when the app starts.
import { dbName } from './accounts.js';
import { seal, open } from './vault-pack.js';
const DB = dbName();
let dbp = null;

// ------------------------------------------------------------------ 2.5.3: the app's data encrypted (vault.js)
// V: null (never turned on), or { key, on }: on - what is written now is sealed; key - opens what was sealed. A sealed
// record keeps in the clear only what the database needs to find it: its id, and a message's chat, time and state.
// What must be read before the lock is opened stays as it is: the lock itself and the vault's own record. A value
// holding a CryptoKey (this device's identity, the account keys) stays too: such keys cannot be read by the app either.
let V = null;
export function setVault(v) { V = v; }
const CLEAR = { contacts: ['id'], groups: ['id'], messages: ['id', 'chat', 'ts', 'state'] };
const PLAIN_KV = new Set(['lock', 'vault']);
const isSealed = v => !!v && typeof v === 'object' && v.__x instanceof Uint8Array;
const keyOf = (store, k, v) => CLEAR[store] ? v && v.id : k;
async function sealed(store, k, v) {
  if (!V || !V.on || v === undefined || (store === 'kv' && PLAIN_KV.has(k)) || isSealed(v)) return v;
  if (!V.key) throw new Error('vault-locked');
  const x = await seal(V.key, store, keyOf(store, k, v), v);
  if (!x) return v;
  const out = { __x: x };
  for (const f of CLEAR[store] || []) if (v[f] !== undefined) out[f] = v[f];
  return out;
}
async function opened(store, k, v) {
  if (!isSealed(v)) return v;
  if (!V || !V.key) throw new Error('vault-locked');
  return open(V.key, store, keyOf(store, k, v), v.__x);
}
// writes one after another while the vault is in use, so its migration never puts back an older copy of a record
let wq = Promise.resolve();
function serial(fn) { if (!V) return fn(); const r = wq.then(fn, fn); wq = r.catch(() => {}); return r; }

function db() {
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('kv');
      d.createObjectStore('contacts', { keyPath: 'id' });
      const m = d.createObjectStore('messages', { keyPath: 'id' });
      m.createIndex('chat', ['chat', 'ts']);
      m.createIndex('state', 'state');
      d.createObjectStore('blobs');
      d.createObjectStore('groups', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}

async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    let out;
    const r = fn(t.objectStore(store));
    if (r && 'onsuccess' in r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

const getOne = async (store, k) => opened(store, k, await tx(store, 'readonly', s => s.get(k)));
const getAll = async (store, q) => { const l = await tx(store, 'readonly', s => s.getAll(q)); return Promise.all(l.map(v => opened(store, undefined, v))); };
const putOne = (store, v, k) => serial(async () => { const x = await sealed(store, k, v); return tx(store, 'readwrite', s => k === undefined ? s.put(x) : s.put(x, k)); });
const delOne = (store, k) => serial(() => tx(store, 'readwrite', s => s.delete(k)));

export const kv = {
  get: k => getOne('kv', k),
  set: (k, v) => putOne('kv', v, k),
  del: k => delOne('kv', k),
};

export const contacts = {
  all: () => getAll('contacts'),
  get: id => getOne('contacts', id),
  put: c => putOne('contacts', c),
  del: id => delOne('contacts', id),
};

export const groups = {
  all: () => getAll('groups'),
  get: id => getOne('groups', id),
  put: g => putOne('groups', g),
  del: id => delOne('groups', id),
};

export const messages = {
  get: id => getOne('messages', id),
  put: m => putOne('messages', m),
  del: id => delOne('messages', id),
  /** Reads, changes and writes a message in one go, so two changes at the same moment are both kept. → the message, or null */
  async update(id, fn) {
    if (V) return serial(async () => {
      const raw = await tx('messages', 'readonly', s => s.get(id));
      if (!raw) return null;
      const m = await opened('messages', id, raw); fn(m);
      const x = await sealed('messages', id, m); await tx('messages', 'readwrite', s => s.put(x));
      return m;
    });
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('messages', 'readwrite'), s = t.objectStore('messages'), r = s.get(id);
      let out = null;
      r.onsuccess = () => { if (!r.result) return; out = r.result; fn(out); s.put(out); };
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => rej(t.error);
    });
  },
  /** The last `limit` messages of a chat, oldest first. */
  async chat(chat, limit = 200) {
    const d = await db();
    return new Promise((res, rej) => {
      const out = [];
      const t = d.transaction('messages', 'readonly');
      const r = t.objectStore('messages').index('chat').openCursor(IDBKeyRange.bound([chat, 0], [chat, Infinity]), 'prev');
      r.onsuccess = () => { const c = r.result; if (c && out.length < limit) { out.push(c.value); c.continue(); } };
      t.oncomplete = () => res(out.reverse());
      t.onerror = () => rej(t.error);
    }).then(l => Promise.all(l.map(v => opened('messages', undefined, v))));
  },
  last: async chat => (await messages.chat(chat, 1))[0] || null,
  all: () => getAll('messages'),
  async byState(st) { const l = await tx('messages', 'readonly', s => s.index('state').getAll(st)); return Promise.all(l.map(v => opened('messages', undefined, v))); },
  /** A chat's messages and what they carried (photos, voice, files kept in the app), all in one go. → their ids */
  deleteChat(chat) { return serial(() => deleteChat(chat)); },
};
async function deleteChat(chat) {
  {
    const d = await db();
    return new Promise((res, rej) => {
      const ids = [], t = d.transaction(['messages', 'blobs'], 'readwrite'), b = t.objectStore('blobs');
      const r = t.objectStore('messages').index('chat').openCursor(IDBKeyRange.bound([chat, -Infinity], [chat, []]));
      r.onsuccess = () => { const c = r.result; if (!c) return; ids.push(c.value.id); b.delete(c.value.id); c.delete(); c.continue(); };
      t.oncomplete = () => res(ids);
      t.onerror = t.onabort = () => rej(t.error);
    });
  }
}

export const blobs = {
  keys: () => tx('blobs', 'readonly', s => s.getAllKeys()),
  get: k => getOne('blobs', k),
  put: (k, v) => putOne('blobs', v, k),
  del: k => delOne('blobs', k),
};

/**
 * 2.5.3: one pass over everything kept, sealing what is in the clear (V.on) or opening what is sealed (V off), a few
 * records at a time. Each record is changed on its own, in one write: stopped anywhere (the app closed, the battery),
 * every record is still whole, either as it was or as it is to be, and the next pass goes on. → how many were changed
 * progress(done, total); stopAfter (tests): stops after that many records, as a closed app would.
 */
export async function migrate(progress, stopAfter = Infinity) {
  if (!V) return 0;
  const stores = ['kv', 'contacts', 'groups', 'messages', 'blobs'];
  const keys = {};
  let total = 0, done = 0, changed = 0;
  for (const st of stores) { keys[st] = await tx(st, 'readonly', s => s.getAllKeys()); total += keys[st].length; }
  for (const st of stores) {
    const list = keys[st];
    for (let i = 0; i < list.length; i += 20) {
      const part = list.slice(i, i + 20);
      await serial(async () => {
        for (const k of part) {
          if (done >= stopAfter) return;
          const raw = await tx(st, 'readonly', s => s.get(k));
          done++;
          if (raw === undefined || (st === 'kv' && PLAIN_KV.has(k))) continue;
          let nu = raw;
          if (V.on && !isSealed(raw)) nu = await sealed(st, k, raw);
          else if (!V.on && isSealed(raw)) nu = await opened(st, k, raw);
          if (nu === raw) continue;
          await tx(st, 'readwrite', s => CLEAR[st] ? s.put(nu) : s.put(nu, k));
          changed++;
        }
      });
      if (done >= stopAfter) { const e = new Error('stopped'); e.stopped = true; throw e; }
      if (progress) progress(done, total);
    }
  }
  return changed;
}

/** What is kept in the clear, for the tests and the check after a migration: [store, key] of each such record. */
export async function inClear() {
  const out = [];
  for (const st of ['kv', 'contacts', 'groups', 'messages', 'blobs']) {
    const ks = await tx(st, 'readonly', s => s.getAllKeys());
    for (const k of ks) { const v = await tx(st, 'readonly', s => s.get(k)); if (!isSealed(v) && !(st === 'kv' && PLAIN_KV.has(k))) out.push([st, k]); }
  }
  return out;
}

/** Photos, voice messages and files whose message is gone (until 2.1.2 clearing a chat or removing a contact left them). → how many */
export function sweepBlobs() { return serial(sweep); }
async function sweep() {
  const d = await db();
  return new Promise((res, rej) => {
    let n = 0;
    const t = d.transaction(['messages', 'blobs'], 'readwrite'), b = t.objectStore('blobs'), r = t.objectStore('messages').getAllKeys();
    r.onsuccess = () => {
      const known = new Set(r.result), k = b.getAllKeys();
      k.onsuccess = () => { for (const id of k.result) if (typeof id === 'string' && /^[0-9a-f]{24}$/.test(id) && !known.has(id)) { b.delete(id); n++; } };
    };
    t.oncomplete = () => res(n);
    t.onerror = t.onabort = () => rej(t.error);
  });
}

/** Erases everything this app keeps on this device (a device that leaves its person's account). */
export async function wipe() {
  const d = await db();
  d.close(); dbp = null;
  await new Promise(res => { const r = indexedDB.deleteDatabase(DB); r.onsuccess = r.onerror = r.onblocked = () => res(); });
}
