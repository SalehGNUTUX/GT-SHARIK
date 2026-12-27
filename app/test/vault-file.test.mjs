// node app/test/vault-file.test.mjs — files written sealed to the disk (2.5.4): every size, written in any pieces, opens
// back the same; another key, another message, a changed, cut, lengthened or reordered file is refused.
import assert from 'node:assert/strict';
const F = await import('../js/vault-file.js');
const MID = 'a1b2c3d4e5f6a1b2c3d4e5f6';

async function seal(k, mid, data, step) {
  const out = [];
  const w = await new F.SealWriter(k, mid, async b => { out.push(b.slice()); }).start();
  for (let at = 0; at < data.length; at += step) await w.write(data.subarray(at, Math.min(at + step, data.length)));
  await w.end();
  const all = new Uint8Array(out.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of out) { all.set(b, o); o += b.length; }
  return all;
}
const reader = file => async (off, len) => file.slice(off, off + len);
const open = (k, mid, file, o) => F.openSealed(k, mid, reader(file), file.length, o);
const same = async (blob, data) => { const b = new Uint8Array(await blob.arrayBuffer()); assert.equal(b.length, data.length); assert.ok(b.every((x, i) => x === data[i])); };

const k = F.newFileKey(), k2 = F.newFileKey();
assert.ok(F.isFileKey(k) && k !== k2);
const C = F.CHUNK;
for (const n of [0, 1, 1000, C - 1, C, C + 1, 2 * C, 3 * C + 17]) {
  const data = new Uint8Array(n).map((_, i) => (i * 131 + n) & 255);
  for (const step of [1 + Math.floor(n / 3) || 1, C, 7777, C * 4]) {
    const file = await seal(k, MID, data, step);
    assert.equal(file.length, F.sealedSize(MID, n), `size of ${n} by ${step}`);
    await same(await open(k, MID, file), data);
  }
}
// what it looks like: the name of the format and the message, nothing of the content
const data = new TextEncoder().encode('سرّي جداً '.repeat(20000));
const file = await seal(k, MID, data, 50000);
assert.equal(new TextDecoder().decode(file.subarray(0, 8)), 'GTSHRK01');
const hd = F.readHeader(file.subarray(0, 100)); assert.equal(hd.mid, MID);
assert.ok(!new TextDecoder().decode(file).includes('سرّي'));
assert.equal(F.readHeader(new TextEncoder().encode('PK\u0003\u0004 not ours at all, a zip file')), null);

const refused = async (p, why) => { await assert.rejects(p, undefined, why); };
await refused(open(k2, MID, file), 'another key');
await refused(open(k, 'b'.repeat(24), file), 'another message');
const flip = file.slice(); flip[hd.start + 70000] ^= 1; await refused(open(k, MID, flip), 'a changed byte');
await refused(open(k, MID, file.slice(0, file.length - 1)), 'cut by a byte');
await refused(open(k, MID, file.slice(0, hd.start + C + 16)), 'cut at a piece: the last one is missing');
const longer = new Uint8Array(file.length + 16); longer.set(file); await refused(open(k, MID, longer), 'lengthened');
const sw = file.slice(); sw.set(file.subarray(hd.start, hd.start + C + 16), hd.start + C + 16); sw.set(file.subarray(hd.start + C + 16, hd.start + 2 * (C + 16)), hd.start);
await refused(open(k, MID, sw), 'pieces swapped');
await refused(open(k, MID, file, { maxBytes: 1000 }), 'too big for memory');
const w = await new F.SealWriter(k, MID, async () => {}).start(); await w.end(); await assert.rejects(w.write(new Uint8Array(1)));
await assert.rejects(new F.SealWriter('short', MID, async () => {}).start());
console.log('vault-file: ok');
