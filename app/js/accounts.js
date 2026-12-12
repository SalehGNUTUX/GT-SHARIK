// Several accounts on one device (since 2.0): each one is a person of its own, with its own keys, contacts, chats and
// lock, kept in a database of its own. Only the open account is connected; the others take in what was sent to them
// when they are opened (whoever sent it tries again until it arrives). Moving to another one starts the app again on it,
// so nothing of the one before stays in memory, and its own lock asks for its own password or pattern.
//
// What this list keeps of each account is only what the switcher shows (its name and picture); nothing secret.
const LIST = 'sharik.accounts', CUR = 'sharik.account';
const SLOT_RE = /^[a-z0-9]{1,12}$/;
export const MAX_ACCOUNTS = 5;

const valid = a => a && typeof a === 'object' && (a.slot === '' || SLOT_RE.test(a.slot));
/** The accounts on this device, the first one's slot being ''. */
export function list() {
  let l = null;
  try { l = JSON.parse(localStorage.getItem(LIST)); } catch (e) {}
  l = Array.isArray(l) ? l.filter(valid).slice(0, MAX_ACCOUNTS) : [];
  const seen = new Set();
  l = l.filter(a => !seen.has(a.slot) && seen.add(a.slot)).map(a => ({ slot: a.slot, name: String(a.name || '').slice(0, 40), avatar: typeof a.avatar === 'string' && a.avatar.length < 120000 ? a.avatar : '' }));
  return l.length ? l : [{ slot: '', name: '', avatar: '' }];
}
const save = l => localStorage.setItem(LIST, JSON.stringify(l));
/** The open account. */
export function current() {
  const s = localStorage.getItem(CUR) || '';
  return list().some(a => a.slot === s) ? s : list()[0].slot;
}
/** The database of an account: the first one keeps the name it always had. */
export const dbName = (slot = current()) => slot ? 'sharik.' + slot : 'sharik';
/** The switcher shows these (the open account tells them each time its profile is drawn). */
export function remember(slot, name, avatar) {
  const l = list(), a = l.find(x => x.slot === slot); if (!a) return;
  const n = String(name || '').slice(0, 40), v = typeof avatar === 'string' && avatar.length < 120000 ? avatar : '';
  if (a.name === n && a.avatar === v && localStorage.getItem(LIST)) return;
  a.name = n; a.avatar = v; save(l);
}
/** A new, empty account; answers its slot (null when there are already as many as allowed). */
export function add() {
  const l = list(); if (l.length >= MAX_ACCOUNTS) return null;
  let slot;
  do { slot = [...crypto.getRandomValues(new Uint8Array(5))].map(b => b.toString(16).padStart(2, '0')).join(''); } while (l.some(a => a.slot === slot));
  l.push({ slot, name: '', avatar: '' }); save(l);
  return slot;
}
/** Open this account at the next start. */
export function use(slot) { if (list().some(a => a.slot === slot)) localStorage.setItem(CUR, slot); }
/** This account is no longer on this device (its database is already erased); the next start opens another one. */
export function forget(slot) {
  const l = list().filter(a => a.slot !== slot);
  if (l.length) { save(l); localStorage.setItem(CUR, l[0].slot); } else { localStorage.removeItem(LIST); localStorage.removeItem(CUR); }
  return l.length;
}
