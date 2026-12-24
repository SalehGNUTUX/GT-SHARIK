// 2.5.0: the update download goes on from where it stopped. No network: https.get is played by this test (a GitHub
// address, a file of 1 MB that the "server" cuts off half way, then sends from the byte asked for).
// node test/update-resume.test.js
'use strict';
const https = require('https'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };

const DATA = crypto.randomBytes(1 << 20), SHA = crypto.createHash('sha256').update(DATA).digest('hex');
let plan = [], asked = [];
https.get = (u, opts, cb) => {
  const req = new EventEmitter(); req.destroy = e => { if (e) setImmediate(() => req.emit('error', e)); };
  const range = opts.headers.Range, from = range ? Number(/bytes=(\d+)-/.exec(range)[1]) : 0;
  asked.push(from);
  const step = plan.shift() || 'all';
  setImmediate(() => {
    const res = new PassThrough();
    res.headers = {};
    if (step === 'ignore-range' || !from) { res.statusCode = 200; res.headers['content-length'] = String(DATA.length); }
    else if (step === 'bad-range') { res.statusCode = 206; res.headers['content-range'] = `bytes ${from + 5}-${DATA.length - 1}/${DATA.length}`; }
    else { res.statusCode = 206; res.headers['content-range'] = `bytes ${from}-${DATA.length - 1}/${DATA.length}`; }
    const start = res.statusCode === 206 ? from : 0, body = DATA.subarray(start);
    cb(res);
    if (step === 'cut') { res.write(body.subarray(0, body.length >> 1)); setTimeout(() => { res.emit('aborted'); }, 20); }
    else res.end(body);
  });
  return req;
};
const { _download } = require('../updater.js');
const asset = { name: 'GT-SHARIK-9.9.9.AppImage', size: DATA.length, browser_download_url: 'https://github.com/SalehGNUTUX/GT-SHARIK/releases/download/v9.9.9/x' };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-upd-')), tmp = path.join(dir, 'x.part');
const same = f => { try { return fs.readFileSync(f).equals(DATA); } catch (e) { return false; } };

(async () => {
  try {
    // cut off half way: tried again at once, from where it stopped
    plan = ['cut', 'all']; asked = [];
    const out = await _download(asset, SHA, tmp, () => {});
    check('cut off half way: goes on from the byte where it stopped', asked.length === 2 && asked[0] === 0 && asked[1] === DATA.length / 2, JSON.stringify(asked));
    check('…and the file is whole and right', same(out));
    check('…its note beside it is gone once done', !fs.existsSync(tmp + '.json'));
    fs.rmSync(tmp, { force: true });

    // the app closed during the download: the next try goes on from the part on disk
    fs.writeFileSync(tmp, DATA.subarray(0, 300000)); fs.writeFileSync(tmp + '.json', JSON.stringify({ sha: SHA, size: DATA.length, name: asset.name }));
    plan = ['all']; asked = [];
    await _download(asset, SHA, tmp, () => {});
    check('closed and opened again: goes on from the part kept', asked.length === 1 && asked[0] === 300000 && same(tmp), JSON.stringify(asked));
    fs.rmSync(tmp, { force: true });

    // a part of another file (another release): not used
    fs.writeFileSync(tmp, Buffer.alloc(300000, 7)); fs.writeFileSync(tmp + '.json', JSON.stringify({ sha: 'f'.repeat(64), size: DATA.length }));
    plan = ['all']; asked = [];
    await _download(asset, SHA, tmp, () => {});
    check('a part of another file: thrown away, the whole file fetched', asked[0] === 0 && same(tmp), JSON.stringify(asked));
    fs.rmSync(tmp, { force: true });

    // a server that sends the whole file again instead of the rest: taken from the start, not added to the part
    fs.writeFileSync(tmp, DATA.subarray(0, 400000)); fs.writeFileSync(tmp + '.json', JSON.stringify({ sha: SHA, size: DATA.length }));
    plan = ['ignore-range']; asked = [];
    await _download(asset, SHA, tmp, () => {});
    check('the whole file sent again (200): written from the start', same(tmp));
    fs.rmSync(tmp, { force: true });

    // a range that does not start where the part ends: never glued on
    fs.writeFileSync(tmp, DATA.subarray(0, 400000)); fs.writeFileSync(tmp + '.json', JSON.stringify({ sha: SHA, size: DATA.length }));
    plan = ['bad-range', 'all']; asked = [];
    await _download(asset, SHA, tmp, () => {});
    check('a wrong range: the part is dropped and the file fetched whole', asked.length === 2 && asked[1] === 0 && same(tmp), JSON.stringify(asked));
    fs.rmSync(tmp, { force: true });

    // a part with wrong bytes: the checksum refuses it and nothing is kept
    const bad = Buffer.from(DATA.subarray(0, 500000)); bad[10] ^= 1;
    fs.writeFileSync(tmp, bad); fs.writeFileSync(tmp + '.json', JSON.stringify({ sha: SHA, size: DATA.length }));
    plan = ['all'];
    const r = await _download(asset, SHA, tmp, () => {}).then(() => 'installed', e => e.message);
    check('wrong bytes in the part: refused by the checksum, part and note removed', r === 'checksum mismatch' && !fs.existsSync(tmp) && !fs.existsSync(tmp + '.json'), r);
  } catch (e) { console.log('ERR', e.stack || e); fails++; }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
