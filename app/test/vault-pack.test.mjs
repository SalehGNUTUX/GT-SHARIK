// node app/test/vault-pack.test.mjs — the app's data encrypted (2.5.3): records turned into bytes and back, sealed and opened
import assert from 'node:assert/strict';
const P = await import('../js/vault-pack.js');
const key = await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), 'AES-GCM', false, ['encrypt', 'decrypt']);
const other = await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), 'AES-GCM', false, ['encrypt', 'decrypt']);

// every kind of value the app keeps comes back the same
const photo = new Uint8Array(70000).map((_, i) => i * 7);
const rec = {
  id: 'a1b2c3d4e5f6a1b2c3d4e5f6', chat: 'f'.repeat(32), ts: 1766700000000, state: 'read', text: 'مرحبا بالعالم 👋', n: -0, inf: Infinity, nan: NaN,
  none: null, und: undefined, big: 12345678901234567890n, flag: true, list: [1, 'two', { three: 3 }, [4], undefined],
  bytes: new Uint8Array([1, 2, 3]), f32: new Float32Array([1.5, -2.25]), buf: new Uint8Array([9, 8]).buffer, when: new Date(1766700000000),
  map: new Map([['k', { v: 1 }], [2, 'b']]), set: new Set(['x', 3]),
  blob: new Blob([photo], { type: 'image/jpeg' }), file: new File([new Uint8Array([5, 6])], 'صوت.webm', { type: 'audio/webm', lastModified: 1700000000000 }),
};
const back = P.unpack(await P.pack(rec));
assert.equal(back.text, rec.text); assert.ok(Object.is(back.n, -0)); assert.equal(back.inf, Infinity); assert.ok(Number.isNaN(back.nan));
assert.equal(back.none, null); assert.ok('und' in back && back.und === undefined); assert.equal(back.big, rec.big); assert.equal(back.flag, true);
assert.deepEqual(back.list, rec.list);
assert.ok(back.bytes instanceof Uint8Array && back.bytes.join() === '1,2,3');
assert.ok(back.f32 instanceof Float32Array && back.f32.join() === '1.5,-2.25');
assert.ok(back.buf instanceof ArrayBuffer && new Uint8Array(back.buf).join() === '9,8');
assert.ok(back.when instanceof Date && back.when.getTime() === rec.when.getTime());
assert.ok(back.map instanceof Map && back.map.get('k').v === 1 && back.map.get(2) === 'b');
assert.ok(back.set instanceof Set && back.set.has('x') && back.set.has(3));
assert.ok(back.blob instanceof Blob && back.blob.type === 'image/jpeg' && back.blob.size === photo.length);
assert.deepEqual(new Uint8Array(await back.blob.arrayBuffer()), photo);
assert.ok(back.file instanceof File && back.file.name === 'صوت.webm' && back.file.type === 'audio/webm' && back.file.lastModified === 1700000000000);
assert.deepEqual(P.unpack(await P.pack('just a string')), 'just a string');
assert.deepEqual(P.unpack(await P.pack([1, 2])), [1, 2]);

// what cannot be written out is kept as it is (a CryptoKey, an unknown kind of object, a key that is the tag)
assert.equal(await P.pack({ k: key }), null, 'a CryptoKey: not packed');
class Odd {} assert.equal(await P.pack({ o: new Odd() }), null, 'an unknown object: not packed');
assert.equal(await P.pack({ '\u0000t': 'x' }), null, 'a key that is the tag itself: not packed');
assert.equal(await P.pack(() => 1), null, 'a function: not packed');

// sealed: the words are not in the bytes; it opens only with the same key, store and record key
const x = await P.seal(key, 'messages', rec.id, rec);
const asText = Buffer.from(x).toString('latin1') + Buffer.from(x).toString('utf8');
assert.ok(!asText.includes('مرحبا') && !asText.includes(Buffer.from('مرحبا').toString('latin1')), 'the text is not in the sealed bytes');
assert.equal((await P.open(key, 'messages', rec.id, x)).text, rec.text, 'opens with the same key');
await assert.rejects(P.open(other, 'messages', rec.id, x), 'another key: refused');
await assert.rejects(P.open(key, 'messages', 'b'.repeat(24), x), 'moved to another id: refused');
await assert.rejects(P.open(key, 'contacts', rec.id, x), 'moved to another store: refused');
const bad = x.slice(); bad[40] ^= 1;
await assert.rejects(P.open(key, 'messages', rec.id, bad), 'a changed byte: refused');
await assert.rejects(P.open(key, 'messages', rec.id, x.subarray(0, 20)), 'cut short: refused');
const v2 = x.slice(); v2[0] = 9; await assert.rejects(P.open(key, 'messages', rec.id, v2), 'an unknown version: refused');
assert.equal(await P.seal(key, 'kv', 'identity', { privateKey: key }), null, 'a record with a key in it stays as it is');
const a1 = await P.seal(key, 'kv', 'k', 'same'), a2 = await P.seal(key, 'kv', 'k', 'same');
assert.notDeepEqual(a1, a2, 'the same value sealed twice gives other bytes (a new iv each time)');
console.log('vault-pack: all passed');
