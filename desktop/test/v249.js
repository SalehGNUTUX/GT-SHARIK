// 2.4.9: the file gallery from the top bar; the photo view as slides (the photo goes with the finger, the next one comes
// in beside it); the camera's flash (off, auto, always; the screen's light for a front camera without one); a photo
// that went into a dead link (sent, no receipt) is sent again when the contact is back; a voice message cut off on
// the way is no player.
// node test/v249.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1280, height: 860 }).catch(() => {});
  page.on('pageerror', e => { console.log('pageerror', name, e.message); fails++; });
  await page.evaluate(() => { document.hasFocus = () => true; });
  return { app, page, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
const box = async (page, sel) => (await page.$(sel)).boundingBox();
// a small PNG of one colour, written for the test
function png(file, r, g, b) {
  const zlib = require('zlib'), w = 40, hh = 30;
  const raw = Buffer.concat([...Array(hh)].map(() => Buffer.concat([Buffer.from([0]), Buffer.from([...Array(w)].flatMap(() => [r, g, b]))])));
  const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = buf => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const part = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(hh, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part('IHDR', ihdr), part('IDAT', zlib.deflateSync(raw)), part('IEND', Buffer.alloc(0))]));
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v249-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'GalA'); await onboard(B, 'GalB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'GalB' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    await Q.waitForSelector('#list .row'); await Q.click('#list .row'); await Q.waitForSelector('.composer');

    const files = [[220, 40, 40], [40, 200, 60], [50, 80, 230]].map((c, i) => { const f = path.join(base, 'p' + i + '.png'); png(f, ...c); return f; });
    for (const f of files) { await P.setInputFiles('.composer input[type=file]', f); await sleep(1500); }
    await Q.waitForFunction(() => [...document.querySelectorAll('#msgs .msg.in img.photo')].filter(i => i.complete && i.naturalWidth).length >= 3, null, { timeout: 60000 }).catch(() => {});
    check('the other side has the three photos', await Q.evaluate(() => document.querySelectorAll('#msgs .msg.in img.photo').length) >= 3);

    // ---------------------------------------------------------------- the gallery from the top bar
    check('the top bar has the gallery button', await Q.isVisible('#galbtn'));
    await Q.click('#galbtn');
    check('…it opens the gallery at once (not the settings first)', await Q.waitForSelector('#filegal .galcell.gphoto', { timeout: 8000 }).then(() => true, () => false)
      && !(await Q.$('.tile[data-sec=files]')));

    // ---------------------------------------------------------------- slides
    await Q.click('#filegal .galcell.gphoto >> nth=0');
    await Q.waitForSelector('.viewer .vstage img', { timeout: 8000 }); await sleep(400);
    check('the next photo waits beside it', await Q.evaluate(() => { const p = document.querySelector('.viewer .vpeek img'); return !!(p && p.src); }));
    const st = await box(Q, '.viewer .vstage');
    const cdp = await Q.context().newCDPSession(Q);
    const rtl = await Q.evaluate(() => document.documentElement.dir === 'rtl');
    const x0 = st.x + st.width / 2, y0 = st.y + st.height / 2, dir = rtl ? 1 : -1;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let k = 1; k <= 4; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dir * k * 25, y: y0 }] }); await sleep(16); }
    const mid = await Q.evaluate(() => { const i = document.querySelector('.viewer .vstage > img'); const p = [...document.querySelectorAll('.viewer .vpeek')].map(e => e.style.transform); return { img: i.style.transform, p }; });
    check('while the finger moves, the photo goes with it', /translateX\(-?\d/.test(mid.img) && mid.img !== 'translateX(0px)', JSON.stringify(mid));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    check('let go: the next one comes (2/3)', await Q.waitForFunction(() => /2\/3/.test((document.querySelector('.viewer .vwho small') || {}).textContent || ''), null, { timeout: 4000 }).then(() => true, () => false));
    check('…in one view only (the last one gone, no flash of the chat)', await Q.evaluate(() => document.querySelectorAll('.viewer').length) === 1);
    // a short move comes back
    await sleep(300);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dir * 12, y: y0 }] }); await sleep(16);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dir * 30, y: y0 }] }); await sleep(16);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(500);
    check('a short move: the same photo, back in its place', /2\/3/.test(await Q.textContent('.viewer .vwho small')) && await Q.evaluate(() => !document.querySelector('.viewer .vstage > img').style.transform));
    await Q.click('#vnext');
    check('the arrow slides to the next too (3/3)', await Q.waitForFunction(() => /3\/3/.test((document.querySelector('.viewer .vwho small') || {}).textContent || ''), null, { timeout: 4000 }).then(() => true, () => false));
    await Q.click('#vclose'); await Q.keyboard.press('Escape'); await sleep(300);

    // ---------------------------------------------------------------- the flash
    await P.click('#cambtn'); await P.waitForSelector('#msheet #msflash');
    await sleep(800);
    const mode = () => P.getAttribute('#msflash', 'data-mode');
    check('the flash starts off', await mode() === 'off');
    await P.click('#msflash'); check('a tap: auto', await mode() === 'auto');
    await P.click('#msflash'); check('a tap: always on', await mode() === 'on');
    check('…kept for the next time', await P.evaluate(() => localStorage.getItem('sharik.flash')) === 'on');
    await P.click('#msflip'); await sleep(1200);
    check('front camera without a torch: the screen lights a white frame', await P.evaluate(() => document.querySelector('#msheet').classList.contains('mslight')));
    await P.click('#msflash'); await sleep(200);
    check('off again: no light', await mode() === 'off' && !(await P.evaluate(() => document.querySelector('#msheet').classList.contains('mslight'))));
    await P.click('#msclose');

    // ---------------------------------------------------------------- a file sent into a dead link is sent again
    const bId = await P.evaluate(() => [...__sharik.core.contacts.keys()][0]);
    await Q.evaluate(() => { const c = __sharik.core; c.__take = c._takeMessage; c._takeMessage = async function (conn, m) { if (m.kind === 'image' && !window.__dropped) { window.__dropped = m.id; return; } return this.__take(conn, m); }; });
    const f4 = path.join(base, 'p4.png'); png(f4, 230, 230, 30);
    await P.setInputFiles('.composer input[type=file]', f4);
    const lostId = await Q.waitForFunction(() => window.__dropped, null, { timeout: 20000 }).then(h => h.jsonValue(), () => null);
    await sleep(1500);
    const sent = await P.evaluate(id => __sharik.S.messages.get(id).then(m => m && { state: m.state, acks: m.acks }), lostId);
    check('the photo "went" but no receipt came (lost on the way)', !!lostId && sent && sent.state === 'sent', JSON.stringify(sent));
    await Q.evaluate(() => { const c = __sharik.core; c._takeMessage = c.__take; });
    await P.evaluate(id => __sharik.core.flushOutbox(id), bId);          // as when the contact comes back
    check('…when the contact is back it is sent again and arrives', await Q.waitForFunction(id => { const m = document.getElementById('m-' + id); const i = m && m.querySelector('img.photo'); return i && i.naturalWidth; }, lostId, { timeout: 20000 }).then(() => true, () => false));
    check('…and the sender has its receipt', await P.waitForFunction(id => __sharik.S.messages.get(id).then(m => m && m.state !== 'sent'), lostId, { timeout: 10000 }).then(() => true, () => false));
    await P.evaluate(id => __sharik.core.flushOutbox(id), bId); await sleep(800);
    check('…once only: with its receipt it is not sent again', await Q.evaluate(id => document.querySelectorAll('#m-' + id).length, lostId) === 1
      && await P.evaluate(id => __sharik.S.messages.get(id).then(m => (m.again || 0) === 1), lostId));

    // ---------------------------------------------------------------- a voice message cut off on the way
    const aId = await Q.evaluate(() => [...__sharik.core.contacts.keys()][0]);
    const vid = await Q.evaluate(async from => {
      const c = __sharik.core, id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
      const msg = { id, chat: from, from, ts: Date.now(), kind: 'voice', file: { name: 'voice.webm', size: 30000, mime: 'audio/webm', inApp: true, dur: 4 }, state: 'failed' };
      await c._put(msg); c.emit('message', msg, true); return id;
    }, aId);
    await sleep(500);
    const cut = await Q.evaluate(id => { const m = document.getElementById('m-' + id); return m ? { card: !!m.querySelector('.filecard'), wave: !!m.querySelector('.wave'), text: m.textContent } : null; }, vid);
    check('a voice message cut off: no player, and it says so', cut && cut.card && !cut.wave && /لم تصل كاملة|Cut off/.test(cut.text), JSON.stringify(cut));
  } catch (e) { console.log('ERR', e.stack || e); fails++; }
  finally {
    await A.app.close().catch(() => {}); await B.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
