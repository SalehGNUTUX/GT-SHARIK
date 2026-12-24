// 2.4.8: the file gallery's photo view (a swipe or the arrows go through all its photos; the way to the chat it came
// from), and the camera panel following the finger as it is dragged up.
// node test/v248.js <desktop dir> <output dir>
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
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v248-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'GalA'); await onboard(B, 'GalB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'GalB' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    await Q.waitForSelector('#list .row'); await Q.click('#list .row'); await Q.waitForSelector('.composer');

    // three photos, one after another (not an album), and a word between
    const files = [[220, 40, 40], [40, 200, 60], [50, 80, 230]].map((c, i) => { const f = path.join(base, 'p' + i + '.png'); png(f, ...c); return f; });
    for (const f of files) { await P.setInputFiles('.composer input[type=file]', f); await sleep(1500); }
    await Q.waitForFunction(() => [...document.querySelectorAll('#msgs .msg.in img.photo')].filter(i => i.complete && i.naturalWidth).length >= 3, null, { timeout: 60000 }).catch(() => {});
    check('the other side has the three photos', await Q.evaluate(() => document.querySelectorAll('#msgs .msg.in img.photo').length) >= 3);
    // the file gallery
    await Q.click('#me > button:first-child');
    await Q.waitForSelector('.tile[data-sec=files]'); await Q.click('.tile[data-sec=files]');
    const opened = true;
    await Q.waitForSelector('#filegal .galcell.gphoto', { timeout: 10000 });
    check('the gallery opens with the photos', opened && await Q.evaluate(() => document.querySelectorAll('#filegal .galcell.gphoto').length) === 3);
    // the newest first: the blue one; a tap shows it with a way to the next ones
    await Q.click('#filegal .galcell.gphoto >> nth=0');
    await Q.waitForSelector('.viewer .vstage img', { timeout: 8000 });
    const colour = () => Q.evaluate(() => { const i = document.querySelector('.viewer .vstage img'); const c = document.createElement('canvas'); c.width = 4; c.height = 4; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 4, 4); const d = g.getImageData(1, 1, 1, 1).data; return d[0] > 150 ? 'red' : d[1] > 150 ? 'green' : d[2] > 150 ? 'blue' : '?'; });
    await sleep(300);
    const c1 = await colour();
    check('the photo shows, with its place among them (1/3)', c1 === 'blue' && /1\/3/.test(await Q.textContent('.viewer .vwho small')), c1);
    check('…and a button to its chat in the view', await Q.isVisible('#vinchat'));
    await Q.click('#vnext'); await Q.waitForFunction(() => /2\/3/.test((document.querySelector('.viewer .vwho small') || {}).textContent || ''), null, { timeout: 4000 }).catch(() => {}); await sleep(300);
    check('the next arrow: the next photo of the gallery', await colour() === 'green' && /2\/3/.test(await Q.textContent('.viewer .vwho small')));
    // a swipe with a finger
    const st = await box(Q, '.viewer .vstage');
    const cdp = await Q.context().newCDPSession(Q);
    const rtl = await Q.evaluate(() => document.documentElement.dir === 'rtl');
    const x0 = st.x + st.width / 2, y0 = st.y + st.height / 2, dir = rtl ? 1 : -1;      // towards the next one
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
    for (let k = 1; k <= 6; k++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dir * k * 25, y: y0 }] }); await sleep(16); }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await Q.waitForFunction(() => /3\/3/.test((document.querySelector('.viewer .vwho small') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
    await sleep(300);
    check('a swipe goes to the next photo of the gallery', await colour() === 'red' && /3\/3/.test(await Q.textContent('.viewer .vwho small')));
    // the menu of the view has it too
    const mid = await Q.getAttribute('.viewer', 'data-mid');
    await Q.click('#vmore');
    const item = Q.locator('.menu button', { hasText: /اعرضها في المحادثة|Show it in the chat/ });
    check('the menu of the view: "see it in its chat"', await item.count() === 1);
    await item.click();
    const atMsg = id => Q.waitForFunction(id => { const m = document.getElementById('m-' + id); return m && !document.querySelector('.viewer') && !document.querySelector('#overlay'); }, id, { timeout: 8000 }).then(() => true, () => false);
    check('…it opens the chat at that photo', await atMsg(mid));
    // and the button at the top of the view
    await Q.click('#me > button:first-child'); await Q.waitForSelector('.tile[data-sec=files]'); await Q.click('.tile[data-sec=files]');
    await Q.waitForSelector('#filegal .galcell.gphoto'); await Q.click('#filegal .galcell.gphoto >> nth=1');
    await Q.waitForSelector('.viewer #vinchat');
    const mid2 = await Q.getAttribute('.viewer', 'data-mid');
    await Q.click('#vinchat');
    check('the button at the top of the view does the same', mid2 !== mid && await atMsg(mid2));

    // ---------------------------------------------------------------- the camera panel follows the finger
    await P.click('#cambtn'); await P.waitForSelector('#msheet .mspanel');
    await sleep(500);
    const pb = await box(P, '#msheet .mspanel');
    const cd = await P.context().newCDPSession(P);
    const x = pb.x + pb.width / 2, y = pb.y + 30;
    await cd.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let k = 1; k <= 5; k++) { await cd.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - k * 24 }] }); await sleep(16); }
    const mid1 = await box(P, '#msheet .mspanel');
    check('while dragged up, the panel grows with the finger', mid1.height > pb.height + 80 && !(await P.evaluate(() => document.querySelector('#msheet').classList.contains('full'))), JSON.stringify([pb.height, mid1.height]));
    for (let k = 6; k <= 14; k++) { await cd.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - k * 24 }] }); await sleep(16); }
    await cd.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    check('let go far enough: it fills the screen', await P.waitForFunction(() => document.querySelector('#msheet.full'), null, { timeout: 3000 }).then(() => true, () => false));
    const ff = await box(P, '#msheet .mspanel'), vh = await P.evaluate(() => innerHeight);
    check('…no taller than the screen (so its list scrolls)', ff.height <= vh + 1, JSON.stringify([ff.height, vh]));
    // a short drag up comes back
    await sleep(600);                                            // the tap right after a drag is not taken
    await P.click('#msheet .mshead .iconbtn'); await P.waitForFunction(() => !document.querySelector('#msheet.full'), null, { timeout: 3000 }).catch(() => {});
    await sleep(400);
    const pb2 = await box(P, '#msheet .mspanel');
    await cd.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: pb2.y + 30 }] });
    for (let k = 1; k <= 3; k++) { await cd.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: pb2.y + 30 - k * 15 }] }); await sleep(16); }
    await cd.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(600);
    const pb3 = await box(P, '#msheet .mspanel');
    check('a short drag: it goes back to its place', !(await P.evaluate(() => !!document.querySelector('#msheet.full'))) && Math.abs(pb3.height - pb2.height) < 4, JSON.stringify([pb2.height, pb3.height]));
    await P.click('#msclose');                                   // the camera's close (the panel is small again)
  } catch (e) { console.log('ERR', e.stack || e); fails++; }
  finally {
    await A.app.close().catch(() => {}); await B.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
