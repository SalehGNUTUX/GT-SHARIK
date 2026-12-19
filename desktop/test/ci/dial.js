// A contact's side of iroh, for test/ci/android.sh:  key | pub <file> | dial <file> <key of the phone> <seconds>
const fs = require('fs'), I = require('@number0/iroh');
const [, , what, file, peer, secs] = process.argv, ALPN = Buffer.from('sharik/1');
const bytes = () => [...Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex')];
const open = async () => { const b = I.Endpoint.builder(); I.presetN0(b); b.secretKey(bytes()); b.alpns([[...ALPN]]); return b.bind(); };
const limit = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);
(async () => {
  if (what === 'key') { console.log(Buffer.from(I.SecretKey.generate().toBytes()).toString('hex')); process.exit(0); }
  const ep = await open();
  if (what === 'pub') { console.log(ep.id().toString()); process.exit(0); }
  const t0 = Date.now(); let n = 0, last = '';
  while (Date.now() - t0 < secs * 1000) {
    n++;
    try {
      const conn = await limit(ep.connect(new I.EndpointAddr(I.EndpointId.fromString(peer), null, []), [...ALPN]), 20000);
      // let in = it stays open; a stranger is closed at once
      const bi = await limit(conn.openBi(), 5000); await bi.send.writeAll([0]);
      const cut = await Promise.race([conn.closed().then(() => true), new Promise(r => setTimeout(() => r(false), 1500))]);
      if (!cut) { console.log(`reached after ${((Date.now() - t0 - 1500) / 1000).toFixed(1)} s, try ${n}`); process.exit(0); }
      last = 'closed by the phone';
    } catch (e) { last = e.message; }
    await new Promise(r => setTimeout(r, 1000));
  }
  console.log(`not reached in ${secs} s (${n} tries): ${String(last).slice(0, 160)}`); process.exit(0);
})().catch(e => { console.log('error ' + e.message); process.exit(1); });
