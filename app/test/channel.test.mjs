// node app/test/channel.test.mjs — handshake + encrypted channel between two in-memory sockets
import assert from 'node:assert/strict';
import * as C from '../js/crypto.js';
import { Socket, initiate, respond } from '../js/channel.js';

function pair() {
  const ends = [];
  const mk = i => ({ net: { write: (id, b) => setImmediate(() => ends[1 - i].data(b.slice())), drain: async () => {}, close: () => { ends[0].ended(); ends[1].ended(); } } });
  ends[0] = new Socket(mk(0), 1, 'a'); ends[1] = new Socket(mk(1), 2, 'b');
  return ends;
}
async function device(name) {
  const id = await C.newIdentity();
  return { ...id, info: () => ({ id: id.id, name, type: 'desktop' }) };
}
const trustOf = map => ({ knows: async (id, spki) => !!map[id] && C.equal(map[id], spki) });

const A = await device('A'), B = await device('B');
const tA = {}, tB = {};

// 1) strangers: code needed, both compute the same code
let [sa, sb] = pair();
let [ra, rb] = await Promise.all([initiate(sa, A, trustOf(tA)), respond(sb, B, trustOf(tB))]);
assert.equal(ra.needsCode, true); assert.equal(rb.needsCode, true);
assert.equal(ra.code, rb.code); assert.match(ra.code, /^\d{6}$/);
assert.equal(ra.peer.id, B.id); assert.equal(rb.peer.id, A.id);

// encrypted JSON + chunks both ways, in order
const got = [];
rb.channel.onJson = m => got.push(m.n); rb.channel.onChunk = (fid, b) => got.push(fid + ':' + b.length);
rb.channel.start();
for (let i = 0; i < 50; i++) ra.channel.send({ n: i });
ra.channel.sendChunk('f1', new Uint8Array(65536));
await ra.channel.flush(); await new Promise(r => setTimeout(r, 200));
assert.deepEqual(got.slice(0, 50), [...Array(50).keys()]); assert.equal(got[50], 'f1:65536');
console.log('ok: strangers need a code, codes equal, records in order');

// 2) remembered on both sides: no code
tA[B.id] = B.spki; tB[A.id] = A.spki;
[sa, sb] = pair();
[ra, rb] = await Promise.all([initiate(sa, A, trustOf(tA)), respond(sb, B, trustOf(tB))]);
assert.equal(ra.needsCode, false); assert.equal(rb.needsCode, false);
console.log('ok: contacts connect without a code');

// 3) impostor: E claims B's id with its own key -> refused
const E = await device('E'); const fake = { ...E, info: () => ({ id: B.id, name: 'B', type: 'desktop' }) };
[sa, sb] = pair();
await assert.rejects(Promise.all([initiate(sa, A, trustOf(tA)), respond(sb, fake, trustOf({}))]), /id does not match key/);
console.log('ok: a device cannot use someone else\'s id');

// 4) only one side remembers: code needed again
[sa, sb] = pair();
[ra, rb] = await Promise.all([initiate(sa, A, trustOf(tA)), respond(sb, B, trustOf({}))]);
assert.equal(ra.needsCode, true); assert.equal(rb.needsCode, true);
console.log('ok: if one side forgot, the code is asked again');

// 5) tampered record is rejected
[sa, sb] = pair();
[ra, rb] = await Promise.all([initiate(sa, A, trustOf(tA)), respond(sb, B, trustOf(tB))]);
let err = null; rb.channel.onError = e => { err = e; }; rb.channel.onJson = () => {};
rb.channel.start();
const orig = sa.native.net.write; sa.native.net.write = (id, b) => { b[10] ^= 1; orig(id, b); };
ra.channel.send({ x: 1 }); await new Promise(r => setTimeout(r, 200));
assert.match(String(err), /authentication/);
console.log('ok: a modified record is refused');
console.log('ALL OK');
