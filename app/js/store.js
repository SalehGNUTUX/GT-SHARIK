// Local storage in IndexedDB. Everything stays on this device; keys are non-extractable CryptoKeys.
// One database per account on this device (accounts.js): the open one, chosen when the app starts.
import { dbName } from './accounts.js';
const DB = dbName();
let dbp = null;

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

export const kv = {
  get: k => tx('kv', 'readonly', s => s.get(k)),
  set: (k, v) => tx('kv', 'readwrite', s => s.put(v, k)),
  del: k => tx('kv', 'readwrite', s => s.delete(k)),
};

export const contacts = {
  all: () => tx('contacts', 'readonly', s => s.getAll()),
  get: id => tx('contacts', 'readonly', s => s.get(id)),
  put: c => tx('contacts', 'readwrite', s => s.put(c)),
  del: id => tx('contacts', 'readwrite', s => s.delete(id)),
};

export const groups = {
  all: () => tx('groups', 'readonly', s => s.getAll()),
  get: id => tx('groups', 'readonly', s => s.get(id)),
  put: g => tx('groups', 'readwrite', s => s.put(g)),
  del: id => tx('groups', 'readwrite', s => s.delete(id)),
};

export const messages = {
  get: id => tx('messages', 'readonly', s => s.get(id)),
  put: m => tx('messages', 'readwrite', s => s.put(m)),
  del: id => tx('messages', 'readwrite', s => s.delete(id)),
  /** Reads, changes and writes a message in one go, so two changes at the same moment are both kept. → the message, or null */
  async update(id, fn) {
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
    });
  },
  last: async chat => (await messages.chat(chat, 1))[0] || null,
  all: () => tx('messages', 'readonly', s => s.getAll()),
  byState: st => tx('messages', 'readonly', s => s.index('state').getAll(st)),
  /** A chat's messages and what they carried (photos, voice, files kept in the app), all in one go. → their ids */
  async deleteChat(chat) {
    const d = await db();
    return new Promise((res, rej) => {
      const ids = [], t = d.transaction(['messages', 'blobs'], 'readwrite'), b = t.objectStore('blobs');
      const r = t.objectStore('messages').index('chat').openCursor(IDBKeyRange.bound([chat, -Infinity], [chat, []]));
      r.onsuccess = () => { const c = r.result; if (!c) return; ids.push(c.value.id); b.delete(c.value.id); c.delete(); c.continue(); };
      t.oncomplete = () => res(ids);
      t.onerror = t.onabort = () => rej(t.error);
    });
  },
};

export const blobs = {
  keys: () => tx('blobs', 'readonly', s => s.getAllKeys()),
  get: k => tx('blobs', 'readonly', s => s.get(k)),
  put: (k, v) => tx('blobs', 'readwrite', s => s.put(v, k)),
  del: k => tx('blobs', 'readwrite', s => s.delete(k)),
};

/** Photos, voice messages and files whose message is gone (until 2.1.2 clearing a chat or removing a contact left them). → how many */
export async function sweepBlobs() {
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
