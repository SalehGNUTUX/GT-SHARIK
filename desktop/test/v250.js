// 2.5.0: the gallery from the top bar asks the settings' lock when there is one (once for all its views); its top
// (folder, tabs) stays in view while it scrolls, all its tabs shown; the photo view taken by a finger: one tap shows or
// hides the bar (no zoom, no closing), two at the same spot zoom, two apart do not, a touch taken away leaves the photo
// in its place.
// node test/v250.js <desktop dir> <output dir>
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
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v250-'));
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
    // many sounds, so that the gallery has to scroll (only listed: they are never played here)
    await Q.evaluate(async () => {
      const c = __sharik.core, from = [...c.contacts.keys()][0];
      for (let i = 0; i < 40; i++) {
        const id = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
        await c._put({ id, chat: from, from, ts: Date.now() - 100000 - i * 1000, kind: 'voice', file: { name: 'voice.webm', size: 3000, mime: 'audio/webm', inApp: true, dur: 2 }, state: 'read' });
        if (i === 0) await __sharik.S.blobs.put(id, new Blob([new Uint8Array(3000)], { type: 'audio/webm' }));      // the first one can be opened
      }
    });

    // ---------------------------------------------------------------- the lock of the settings
    await Q.evaluate(async () => { const L = __sharik.lock; await L.set('سرّي-2468'); await L.option('open', false); L.locked = false; });
    await Q.click('#galbtn'); await sleep(400);
    check('settings guarded: the gallery button asks the lock first', await Q.isVisible('#lock.front') && !(await Q.$('#filegal')));
    await Q.fill('#lockpw', 'سرّي-2468'); await Q.press('#lockpw', 'Enter');
    check('…the right one opens the gallery', await Q.waitForSelector('#filegal .galcell', { timeout: 8000 }).then(() => true, () => false));
    // a sound of the gallery and back: not asked again
    await Q.click('#filegal .chip[data-kind=audio]'); await Q.click('#filegal .galcell.gaudio >> nth=0');
    await Q.waitForSelector('.dialog #dlgback', { timeout: 5000 }).catch(() => {});
    await Q.click('.dialog #dlgback'); await sleep(400);
    check('…inside it, back from a sound: not asked again', !(await Q.isVisible('#lock.front')) && !!(await Q.$('#filegal')));
    await Q.keyboard.press('Escape'); await sleep(300);
    await Q.click('#galbtn'); await sleep(400);
    check('closed and opened again: asked again', await Q.isVisible('#lock.front'));
    await Q.fill('#lockpw', 'سرّي-2468'); await Q.press('#lockpw', 'Enter');
    await Q.waitForSelector('#filegal .galcell', { timeout: 8000 });

    // ---------------------------------------------------------------- its top stays
    await Q.setViewportSize({ width: 420, height: 760 }).catch(() => {}); await sleep(500);
    const tabsIn = await Q.evaluate(() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return [...document.querySelectorAll('#filegal .galtabs .chip')].every(c => { const r = c.getBoundingClientRect(); return r.left >= d.left - 1 && r.right <= d.right + 1 && r.width > 0; }); });
    check('all five tabs in view on a narrow screen', tabsIn);
    const top0 = await Q.evaluate(() => document.querySelector('#galtop').getBoundingClientRect().top);
    await Q.evaluate(() => { const c = document.querySelector('.dialog > .content'); c.scrollTop = c.scrollHeight; });
    await sleep(300);
    const st = await Q.evaluate(() => {
      const c = document.querySelector('.dialog > .content'), t = document.querySelector('#galtop').getBoundingClientRect(), cr = c.getBoundingClientRect();
      const chip = document.querySelector('#filegal .chip[data-kind=photo]').getBoundingClientRect();
      const hit = document.elementFromPoint(chip.left + chip.width / 2, chip.top + chip.height / 2);
      return { scrolled: c.scrollTop, top: t.top, ctop: cr.top, hit: !!(hit && hit.closest('.chip[data-kind=photo]')), folder: !!document.elementFromPoint(...(() => { const b = document.querySelector('#openfolder').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()).closest('#openfolder') };
    });
    check('scrolled down, the tabs and the folder button stay at the top, usable', st.scrolled > 200 && Math.abs(st.top - st.ctop) < 3 && st.hit && st.folder, JSON.stringify({ top0, ...st }));
    await Q.click('#filegal .chip[data-kind=photo]');
    check('…a tab used from there', await Q.evaluate(() => [...document.querySelectorAll('#filegal .galcell')].every(c => c.classList.contains('gphoto'))));
    await Q.setViewportSize({ width: 1280, height: 860 }).catch(() => {}); await sleep(300);

    // ---------------------------------------------------------------- the photo view and a finger
    await Q.click('#filegal .galcell.gphoto >> nth=0');
    await Q.waitForSelector('.viewer .vstage img', { timeout: 8000 }); await sleep(400);
    const cdp = await Q.context().newCDPSession(Q);
    const sb = await box(Q, '.viewer .vstage'); const cx = sb.x + sb.width / 2, cy = sb.y + sb.height / 2;
    const tap = async (x, y) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(30); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    const v = () => Q.evaluate(() => ({ n: document.querySelectorAll('.viewer').length, bare: !!document.querySelector('.viewer.bare'), zoomed: !!document.querySelector('.viewer .vstage.zoomed'), tr: (document.querySelector('.viewer .vstage > img') || {}).style.transform || '' }));
    await tap(cx, cy); await sleep(500);
    let s1 = await v();
    check('one tap: the bar goes (no zoom, still open)', s1.n === 1 && s1.bare && !s1.zoomed, JSON.stringify(s1));
    await tap(cx, cy); await sleep(500);
    s1 = await v(); check('…another: the bar comes back', s1.n === 1 && !s1.bare && !s1.zoomed, JSON.stringify(s1));
    await tap(cx + 300, cy + 200); await sleep(500);
    s1 = await v(); check('a tap beside the photo does not close the view', s1.n === 1, JSON.stringify(s1));
    await tap(cx, cy); await sleep(500);                       // the bar back
    await tap(cx, cy); await sleep(120); await tap(cx + 4, cy + 3); await sleep(500);
    s1 = await v(); check('two taps at the same spot: zoomed (the bar as it was)', s1.zoomed && !s1.bare, JSON.stringify(s1));
    await tap(cx, cy); await sleep(120); await tap(cx, cy); await sleep(500);
    s1 = await v(); check('…two more: back to the whole photo', !s1.zoomed, JSON.stringify(s1));
    await tap(cx - 150, cy); await sleep(120); await tap(cx + 150, cy); await sleep(500);
    s1 = await v(); check('two taps far apart: no zoom', !s1.zoomed, JSON.stringify(s1));
    if (s1.bare) { await tap(cx, cy); await sleep(500); }
    // a drag taken away by the system half way
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] });
    for (let k = 1; k <= 3; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - k * 20, y: cy }] }); await sleep(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    await sleep(400);
    s1 = await v(); check('a touch taken away half way: the photo back in its place', s1.n === 1 && !s1.tr, JSON.stringify(s1));
    check('with a mouse the arrows stay', await Q.isVisible('#vnext'));
  } catch (e) { console.log('ERR', e.stack || e); fails++; }
  finally {
    await A.app.close().catch(() => {}); await B.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
