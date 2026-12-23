// 2.4.6: the camera button (a photo with a tap, a video while held, a look before sending, a message with it), and the
// file gallery (by kind, shown and played here, a long press to share it or to see it in its chat).
// node test/v246.js <desktop dir> <output dir>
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
const lastMsgs = (page, n) => page.evaluate(n => [...document.querySelectorAll('#msgs .msg')].slice(-n).map(m => ({
  photo: !!m.querySelector('img.photo'), video: !!m.querySelector('.mbox'), text: (m.querySelector('.bubble .txt, .bubble .text') || {}).textContent || m.querySelector('.bubble')?.innerText || '' })), n);
const camLive = page => page.waitForFunction(() => { const v = document.querySelector('#msheet .mscamv'); return v && v.readyState >= 2 && v.videoWidth > 0; }, null, { timeout: 20000 }).then(() => true, () => false);

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v246-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'CamA'); await onboard(B, 'CamB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'CamB' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    await Q.waitForSelector('#list .row'); await Q.click('#list .row'); await Q.waitForSelector('.composer');
    const n0 = await Q.evaluate(() => document.querySelectorAll('#msgs .msg').length);

    // ---------------------------------------------------------------- the camera button
    check('the chat has a camera button', await P.isVisible('#cambtn'));
    await P.click('#cambtn');
    check('it opens the camera panel', await P.waitForSelector('#msheet', { timeout: 5000 }).then(() => true, () => false));
    check('…the camera shows', await camLive(P));
    check('…on a computer: choosing files, no phone gallery', await P.isVisible('#mschoose'));
    await P.screenshot({ path: path.join(OUT, 'v246-camera.png') });
    // a tap: a photo, a look at it, a message with it
    await P.click('#msshutter');
    check('a tap of the round button: a photo to look at', await P.waitForSelector('#msreview img.msview', { timeout: 8000 }).then(() => true, () => false));
    await P.fill('#mscap2', 'صورة من الكاميرا');
    await P.screenshot({ path: path.join(OUT, 'v246-review.png') });
    await P.click('#mssend2');
    check('sent: the panel closes', await P.waitForFunction(() => !document.querySelector('#msheet'), null, { timeout: 15000 }).then(() => true, () => false));
    await Q.waitForFunction(n => document.querySelectorAll('#msgs .msg').length >= n + 2, n0, { timeout: 60000 }).catch(() => {});
    await sleep(1500);
    let got = await lastMsgs(Q, 2);
    check('the other side gets the photo, then the message with it', got.length === 2 && got[0].photo && /صورة من الكاميرا/.test(got[1].text), JSON.stringify(got));
    // held: a video for as long as it is held
    await P.click('#cambtn'); await camLive(P);
    const sb = await (await P.$('#msshutter')).boundingBox();
    await P.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2); await P.mouse.down();
    check('held: it records, with its time', await P.waitForSelector('#msheet .msrec:not([hidden])', { timeout: 5000 }).then(() => true, () => false));
    await sleep(2200); await P.mouse.up();
    check('let go: the video to look at', await P.waitForSelector('#msreview video.msview', { timeout: 10000 }).then(() => true, () => false));
    const vname = await P.textContent('#msreview .msname');
    check('…named as a camera names it', /^VID_\d{8}_\d{6}\.(mp4|webm)$/.test(vname || ''), vname);
    await P.click('#mssend2');
    await Q.waitForFunction(n => document.querySelectorAll('#msgs .msg').length >= n + 3, n0, { timeout: 60000 }).catch(() => {});
    await Q.waitForFunction(() => [...document.querySelectorAll('#msgs .msg')].slice(-1).every(m => !m.querySelector('.prog')), null, { timeout: 60000 }).catch(() => {});
    await sleep(2500);
    got = await lastMsgs(Q, 1);
    check('the other side gets the video in the app\'s player', got[0] && got[0].video, JSON.stringify(got));
    const dur = await Q.evaluate(() => { const v = [...document.querySelectorAll('.mbox video')].pop(); return v ? v.duration : 0; });
    check('…about as long as it was held', dur > 1 && dur < 6, String(dur));
    // closing: nothing of the camera stays on
    await P.click('#cambtn'); await camLive(P);
    await P.click('#msclose');
    check('closed: the panel is gone', await P.waitForFunction(() => !document.querySelector('#msheet'), null, { timeout: 5000 }).then(() => true, () => false));
    check('…and no camera left open', await P.evaluate(() => ![...document.querySelectorAll('video')].some(v => v.srcObject && v.srcObject.getVideoTracks().some(t => t.readyState === 'live'))));

    // ---------------------------------------------------------------- the file gallery
    await Q.click('#me > button:first-child');
    await Q.waitForSelector('.tile[data-sec=files]');
    check('the section is named "file gallery"', /معرض الملفات/.test(await Q.textContent('.tile[data-sec=files]')));
    await Q.click('.tile[data-sec=files]');
    check('…it keeps "open the folder"', await Q.isVisible('#openfolder'));
    await Q.waitForSelector('#filegal .galcell', { timeout: 10000 }).catch(() => {});
    const tabs = await Q.evaluate(() => Object.fromEntries([...document.querySelectorAll('#filegal .galtabs .chip')].map(c => [c.dataset.kind, Number(c.textContent.match(/\d+$/)[0])])));
    check('by kind: the photo and the video are there', tabs.photo >= 1 && tabs.video >= 1 && tabs.all >= 2, JSON.stringify(tabs));
    await Q.screenshot({ path: path.join(OUT, 'v246-gallery.png') });
    await Q.click('#filegal .chip[data-kind=photo]');
    check('the photos tab shows only photos', await Q.evaluate(() => [...document.querySelectorAll('#filegal .galcell')].every(c => c.classList.contains('gphoto'))));
    await Q.waitForFunction(() => { const i = document.querySelector('#filegal .galcell.gphoto img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 10000 }).catch(() => {});
    check('…with its picture', await Q.evaluate(() => { const i = document.querySelector('#filegal .galcell.gphoto img'); return !!(i && i.naturalWidth > 0); }));
    await Q.click('#filegal .galcell.gphoto');
    check('a tap shows the photo here', await Q.waitForSelector('.viewer .vstage img', { timeout: 8000 }).then(() => true, () => false));
    await Q.evaluate(() => window.__sharikBack()); await sleep(400);
    await Q.click('#filegal .chip[data-kind=video]');
    await Q.click('#filegal .galcell.gvideo');
    check('a tap on the video: the app\'s player, here', await Q.waitForSelector('#dlg .mbox video', { timeout: 8000 }).then(() => true, () => false));
    await Q.click('#dlgback');
    await Q.waitForSelector('#filegal .galcell', { timeout: 10000 });
    await Q.click('#filegal .chip[data-kind=video]');
    await Q.click('#filegal .galcell.gvideo', { button: 'right' });
    check('a long press (right button): share, and see it in its chat', await Q.waitForSelector('#galshare', { timeout: 5000 }).then(() => true, () => false) && await Q.isVisible('#galchat'));
    const mid = await Q.getAttribute('#filegal .galcell.gvideo', 'data-mid');
    await Q.click('#galchat');
    check('…"see it in its chat" opens the chat at it', await Q.waitForFunction(id => { const m = document.getElementById('m-' + id); return m && !document.querySelector('#overlay'); }, mid, { timeout: 8000 }).then(() => true, () => false));
  } catch (e) { console.log('ERR', e.stack || e); fails++; }
  finally {
    await A.app.close().catch(() => {}); await B.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
  console.log(fails ? fails + ' FAILED' : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
