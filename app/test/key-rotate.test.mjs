// node app/test/key-rotate.test.mjs — a new account key when a device is taken off (2.5.1)
import assert from 'node:assert/strict';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 };
const C = await import('../js/crypto.js');
const S = await import('../js/store.js');
const { Link, newer } = await import('../js/link.js');
const mem = new Map();
S.kv.get = async k => mem.get(k); S.kv.set = async (k, v) => { mem.set(k, v); };

async function device(platform = 'desktop') {
  const id = await C.newIdentity();
  const core = { devId: id.id, myId: id.id, me: { spki: id.spki }, id, native: { platform }, info: { host: 'pc' }, conns: new Map(), lastTry: new Map(),
    emit() {}, _irohAllow() {}, _tellDevKeys() {}, _send() {}, wiped: null, async wipe(w) { this.wiped = w; } };
  const L = new Link(core); core.link = L;
  return { id, core, L, dev: { id: id.id, k: C.b64(id.spki), n: 'd', t: platform } };
}
const PW = 'كلمة-سر-طويلة';
const A = await device(), B = await device('phone'), X = await device();
await A.L.openLinking({ history: 'none', password: PW });
// two more devices on the list (as _admit would)
let list = A.L.acct.list;
await A.L._setList({}, { ...list, v: list.v + 1, devs: [...list.devs, B.dev, X.dev] });
const v0 = await A.L.verify(A.L.hello());
assert.ok(v0 && v0.rot === 0 && v0.ak === v0.a, 'an account with no new key yet');
const sealed0 = A.L.acct.sealed;           // what every device got, the stolen X too

// B, X: linked devices that hold the account
for (const D of [B, X]) { D.L.acct = { ...A.L.acct }; }

// the wrong password: nothing changes
assert.equal(await A.L.removeDevice(X.dev.id, 'wrong-password'), 'wrong');
assert.equal(A.L.acct.list.devs.length, 3, 'the wrong password: X still on the list');

// the right one: X off, and a new key
assert.equal(await A.L.removeDevice(X.dev.id, PW), true);
const v1 = await A.L.verify(A.L.hello());
assert.ok(v1 && v1.rot === 1 && v1.ak !== v1.a && !v1.list.devs.some(d => d.id === X.dev.id), 'X off and a newer key');
assert.ok(A.L.hello().ls2 && A.L.hello().ch.length === 1, 'the handshake shows the chain');
assert.ok(newer(v0, v1), 'a contact takes the list with the new key');
assert.ok(!newer(v1, v0), '…and not the older list again');

// X, with the password, opens the first key from its sealed copy and signs a list with itself and a stranger's device
const k0 = await C.openAccountKey(PW, sealed0);
assert.ok(k0, 'X can still open the first key');
const evil = { ...v0.list, v: 999, devs: [...v0.list.devs, (await device()).dev] };
const el = JSON.stringify(evil);
const D_LIST = new TextEncoder().encode('gt-sharik devices v1\n');
const forged = { p: v0.p, pk: v0.pk, a: v0.a, as: A.L.acct.as, l: el, ls: C.b64(await C.sign(k0, C.concat(D_LIST, C.enc.encode(el)))) };
const fv = await A.L.verify(forged);
assert.ok(fv && fv.rot === 0, 'the forged list is well signed by the first key…');
assert.ok(!newer(v1, fv), '…but refused by anyone who saw the new key, however high its number');
// a contact that got the forged list first still moves to the real one (a newer key beats any number)
assert.ok(newer(fv, v1), 'the real list replaces a forged one with a higher number');
// a chain that does not go on from the one kept: refused
const badCh = { ...A.L.hello(), ch: [{ a: v0.a, s: A.L.hello().ch[0].s }] };
assert.equal(await A.L.verify(badCh), null, 'a chain with a wrong signature: refused');
const noLs2 = { ...A.L.hello() }; delete noLs2.ls2;
assert.equal(await A.L.verify(noLs2), null, 'a chain without the newest key\'s signature: refused');

// B takes the new list, then its sealed copy; X (off the list) wipes itself
await B.L.onList(A.L.hello());
assert.equal(B.L.acct.list.v, v1.list.v, 'B took the new list');
assert.equal(B.L.acct.sealedR, undefined, 'the sealed copy comes on its own');
await B.L._onMessage({ dev: A.dev.id }, { t: 'self-sealed', ch: A.L.acct.ch, sealedR: A.L.acct.sealedR });
assert.ok(B.L.acct.sealedR, 'B keeps the new key\'s sealed copy');
await B.L._onMessage({ dev: A.dev.id }, { t: 'self-sealed', ch: [], sealedR: sealed0 });
assert.ok(B.L.acct.sealedR.ct === A.L.acct.sealedR.ct, 'a copy for another chain: ignored');
await X.L.onList(A.L.hello());
assert.equal(X.core.wiped, 'unlinked', 'X erases itself when it hears');
// B ignores a forged list too
await B.L.onList(forged);
assert.equal(B.L.acct.list.v, v1.list.v, 'B refuses the forged list');

// A is lost: B takes over with the password and drops it: one more key
B.L.tries = { n: 0, until: 0 };
assert.equal(await B.L.takeOver(PW, true), 'ok');
const v2 = await B.L.verify(B.L.hello());
assert.ok(v2 && v2.rot === 2 && v2.list.central === B.dev.id && v2.list.devs.length === 1, 'B central, A off, a third key');
assert.ok(newer(v1, v2), 'contacts follow');
// the lost A cannot sign any more for those who saw v2
await A.L._setList({}, { ...A.L.acct.list, v: 5000 });
assert.ok(!newer(v2, await A.L.verify(A.L.hello())), 'A\'s list with an older key: refused');

// removing without the password (a device leaving by itself): as before, no new key
const C2 = await device();
const before = B.L.acct.ch.length;
await B.L._setList({}, { ...B.L.acct.list, v: B.L.acct.list.v + 1, devs: [...B.L.acct.list.devs, C2.dev] });
assert.equal(await B.L.removeDevice(C2.dev.id), true);
assert.equal(B.L.acct.ch.length, before, 'no password: no new key');
assert.ok(await B.L.verify(B.L.hello()), 'and the list still checks');

// 2.5.3: a device that was away when another was taken off still gets the new key's sealed copy later, so it is not cut
// off from taking over: it asks the central device for it as soon as they are connected again
{
  const M = await device(), W = await device('phone'), Y = await device(), R = await device();
  await M.L.openLinking({ history: 'none', password: PW });
  const l0 = M.L.acct.list;
  await M.L._setList({}, { ...l0, v: l0.v + 1, devs: [...l0.devs, W.dev, Y.dev, R.dev] });
  for (const D of [W, Y, R]) D.L.acct = { ...M.L.acct };
  // the links between own devices: what is sent is kept, to be handed over by the test
  const box = { M: [], W: [], R: [] };
  const pipe = (from, to, name) => ({ dev: to.dev.id, channel: { send: async o => { box[name].push(o); }, close() {} } });
  M.L.mine.set(R.dev.id, pipe(M, R, 'M'));            // R is connected when Y is taken off; W is away
  assert.equal(await M.L.removeDevice(Y.dev.id, PW), true);
  const toR = box.M.filter(o => o.t === 'self-sealed');
  assert.equal(toR.length, 1, 'the connected device gets the sealed copy at once');
  // W comes back: it takes the new list (in the central device's hello), has no sealed copy yet, and asks for it
  W.L.mine.set(M.dev.id, pipe(W, M, 'W'));
  await W.L._onMessage(W.L.mine.get(M.dev.id), { t: 'self-hi', acc: M.L.hello() });
  assert.equal(W.L.acct.list.v, M.L.acct.list.v, 'W took the new list');
  assert.ok(box.W.some(o => o.t === 'self-sealed-ask'), 'W, without the copy, asks the central device for it');
  box.M.length = 0;
  M.L.mine.set(W.dev.id, pipe(M, W, 'M'));
  await M.L._onMessage(M.L.mine.get(W.dev.id), { t: 'self-sealed-ask' });
  const reply = box.M.find(o => o.t === 'self-sealed');
  assert.ok(reply && reply.sealedR, 'the central device sends it');
  await W.L._onMessage({ dev: M.dev.id }, reply);
  assert.ok(W.L.acct.sealedR && W.L.acct.sealedR.ct === M.L.acct.sealedR.ct, 'W keeps it');
  // asked again with the copy already here: nothing more is sent
  box.W.length = 0; await W.L._onMessage(W.L.mine.get(M.dev.id), { t: 'self-hi', acc: M.L.hello() });
  assert.ok(!box.W.some(o => o.t === 'self-sealed-ask'), 'with the copy, W does not ask again');
  // a stranger (not one of the account's devices) asking: nothing
  box.M.length = 0; await M.L._onMessage(pipe(M, Y, 'M'), { t: 'self-sealed-ask' });
  assert.equal(box.M.length, 0, 'the device taken off gets nothing when it asks');
  // M is lost: W takes over with the password (it would have answered "nokey" without the copy)
  W.L.tries = { n: 0, until: 0 };
  assert.equal(await W.L.takeOver(PW, true), 'ok', 'W can take over');
  const vw = await W.L.verify(W.L.hello());
  assert.ok(vw && vw.list.central === W.dev.id && vw.list.devs.some(d => d.id === R.dev.id), 'W central, R still on the list');
  // R, still connected, follows W's list and stays linked (not erased)
  await R.L.onList(W.L.hello());
  assert.equal(R.core.wiped, null, 'R is not cut off');
  assert.equal(R.L.acct.list.central, W.dev.id, 'R knows W is central now');
}
console.log('key-rotate: all passed');
