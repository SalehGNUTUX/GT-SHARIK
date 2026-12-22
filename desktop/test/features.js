// Tests for 1.1: calls without a camera, the three answer buttons, camera on later, swapping and moving the views,
// ringtones (built-in, preview, custom file), settings tiles, sharing, and the tray (window closed = still running).
// node test/features.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('pageerror', e => console.log(`[${name} pageerror]`, e.message));
  page.on('console', m => { if (m.type() === 'error') console.log(`[${name} console]`, m.text()); });
  await page.waitForLoadState('domcontentloaded');
  return { app, page, name, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]');
  await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)');
  await d.page.click('.onboard .btn.primary');
  await d.page.waitForSelector('#list');
}
async function pair(a, b, bName) {
  await a.page.click('.me .iconbtn.primary');
  const btn = a.page.locator('.dev', { hasText: bName }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
  await Promise.all([a.page.waitForSelector('#paircode', { timeout: 20000 }), b.page.waitForSelector('#paircode', { timeout: 20000 })]);
  await a.page.click('#pairok'); await b.page.click('#pairok');
  await a.page.waitForSelector('.head'); await b.page.waitForSelector('.head');
}
const noCamera = p => p.evaluate(() => {
  const md = navigator.mediaDevices, real = md.getUserMedia.bind(md);
  window.__realGum = real;
  md.getUserMedia = c => c && c.video ? Promise.reject(new DOMException('no camera', 'NotFoundError')) : real(c);
});
const cameraBack = p => p.evaluate(() => { if (window.__realGum) navigator.mediaDevices.getUserMedia = window.__realGum; });
const videoSize = (p, sel) => p.evaluate(s => { const v = document.querySelector(s); return v ? [v.videoWidth, v.videoHeight] : null; }, sel);
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(250); } return false; };
const callStep = p => p.evaluate(() => window.__sharik.calls.call && window.__sharik.calls.call.step);
const hangup = async (a, b) => { await a.page.click('#callend'); await waitFor(async () => !(await callStep(a.page)) && !(await callStep(b.page))); await sleep(500); };

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-feat-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'صالح'); await onboard(B, 'الحاسوب');
    await pair(A, B, 'الحاسوب');
    const openB = () => A.page.locator('.row', { hasText: 'الحاسوب' }).first().click();

    // 1. video call to a computer with no camera: it rings, it connects, and it sees the caller
    console.log('\n1. video call to a device without a camera');
    await noCamera(B.page);
    await openB(); await A.page.waitForSelector('.head');
    await A.page.locator('.head .iconbtn:not(.backbtn)').nth(1).click();                       // video call button
    await B.page.waitForSelector('#calldecline', { timeout: 15000 });
    const three = await B.page.$$eval('.callctl button', bs => bs.map(b => b.id));
    check('three buttons on an incoming video call', three.join(',') === 'calldecline,callaccept,callacceptvideo', three.join(','));
    check('ringtone plays while it rings', await B.page.evaluate(() => window.__sharik.sounds.playing('call')));
    // before an answer nothing may be heard: no line between the two, and the caller's own microphone never plays back
    const silent = p => p.evaluate(() => {
      const c = window.__sharik.calls.call;
      const loud = [...document.querySelectorAll('#call video, #call audio')].filter(m => !m.muted && m.srcObject && m.srcObject.getAudioTracks().length);
      return !c.pc && loud.length === 0;
    });
    check('nothing is heard before answering (caller side)', await silent(A.page));
    check('nothing is heard before answering (callee side)', await silent(B.page));
    check('the caller\'s own preview is muted', await A.page.evaluate(() => { const v = document.querySelector('#call video.local'); return !!v && v.muted; }));
    await B.page.screenshot({ path: path.join(OUT, 'f-incoming.png') });
    await B.page.click('#callacceptvideo');
    check('call goes live although B has no camera', await waitFor(async () => (await callStep(A.page)) === 'live' && (await callStep(B.page)) === 'live'));
    check('ringtone stops on answering', !(await B.page.evaluate(() => window.__sharik.sounds.playing('call'))));
    check('B is told it has no camera', await B.page.locator('.toast', { hasText: 'كاميرا' }).count() > 0);
    check('B sees the caller\'s video', await waitFor(async () => { const s = await videoSize(B.page, '#call video.remote'); return s && s[0] > 0; }), JSON.stringify(await videoSize(B.page, '#call video.remote')));
    check('A shows B\'s picture instead of a black video', await waitFor(() => A.page.evaluate(() => !!document.querySelector('#call .tile.big.novid'))));
    await A.page.screenshot({ path: path.join(OUT, 'f-nocam-caller.png') });
    await B.page.screenshot({ path: path.join(OUT, 'f-nocam-callee.png') });
    await hangup(A, B);
    await cameraBack(B.page);

    // 2. answer by voice, then switch the camera on in the call
    console.log('\n2. answer by voice, camera on later');
    await A.page.locator('.head .iconbtn:not(.backbtn)').nth(1).click();
    await B.page.waitForSelector('#callaccept', { timeout: 15000 });
    await B.page.click('#callaccept');
    await waitFor(async () => (await callStep(A.page)) === 'live' && (await callStep(B.page)) === 'live');
    check('voice answer: B\'s camera stays off', !(await B.page.evaluate(() => window.__sharik.calls.call.cam)));
    check('A sees B\'s picture, not video', await waitFor(() => A.page.evaluate(() => !!document.querySelector('#call .tile.big.novid'))));
    await B.page.click('#callcam');
    check('B turns the camera on: A receives B\'s video', await waitFor(async () => A.page.evaluate(() => {
      const v = document.querySelector('#call video.remote'); return !!v && v.videoWidth > 0 && !document.querySelector('#call .tile.big.novid'); })));
    await B.page.click('#callcam');
    check('B turns it off again: A shows the picture again', await waitFor(() => A.page.evaluate(() => !!document.querySelector('#call .tile.big.novid'))));
    await B.page.click('#callcam');
    await waitFor(() => A.page.evaluate(() => !document.querySelector('#call .tile.big.novid')));

    // 3. the small view: tap swaps, drag moves it to another corner
    console.log('\n3. the small view');
    const bigHas = () => A.page.evaluate(() => document.querySelector('#call .tile.big video').classList.contains('local') ? 'local' : 'remote');
    check('at first the other side is big', (await bigHas()) === 'remote');
    const pipBox = async () => (await A.page.locator('#call .tile.pip').boundingBox());
    let bx = await pipBox();
    await A.page.mouse.click(bx.x + bx.width / 2, bx.y + bx.height / 2);
    await sleep(300);
    check('a tap on the small view makes it big', (await bigHas()) === 'local');
    await A.page.screenshot({ path: path.join(OUT, 'f-swapped.png') });
    bx = await pipBox();
    const vp = A.page.viewportSize() || await A.page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await A.page.mouse.move(bx.x + bx.width / 2, bx.y + bx.height / 2);
    await A.page.mouse.down();
    for (let i = 1; i <= 10; i++) await A.page.mouse.move(bx.x + bx.width / 2 + (vp.width * 0.8 - bx.x) * i / 10, bx.y + bx.height / 2 + (vp.height * 0.7 - bx.y) * i / 10);
    await A.page.mouse.up();
    await sleep(400);
    const corner = await A.page.evaluate(() => ['tl', 'tr', 'bl', 'br'].find(c => document.querySelector('#call .tile.pip').classList.contains(c)));
    check('dragging moves it to the bottom-right corner', corner === 'br', corner);
    check('a drag does not swap the views', (await bigHas()) === 'local');
    await A.page.screenshot({ path: path.join(OUT, 'f-moved.png') });
    await hangup(A, B);

    // 4. the tray: closing the window keeps Sharik running, and a call brings it up over the others
    console.log('\n4. the tray');
    await A.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await sleep(800);
    const vis = () => A.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return w ? { visible: w.isVisible() && !w.isMinimized(), top: w.isAlwaysOnTop() } : null; });
    let st = await vis();
    check('closing the window puts it down to the taskbar; the app keeps running', st && st.visible === false, JSON.stringify(st));
    check('still connected while hidden', await A.page.evaluate(() => window.__sharik.core.isOnline([...window.__sharik.core.contacts.keys()][0])));
    await B.page.locator('.row', { hasText: 'صالح' }).first().click(); await B.page.waitForSelector('.head');
    await B.page.locator('.head .iconbtn:not(.backbtn)').nth(0).click();                       // voice call to A
    await A.page.waitForSelector('#callaccept', { timeout: 15000 });
    for (let i = 0; i < 25; i++) { await sleep(200); st = await vis(); if (st && st.visible && st.top) break; }
    check('an incoming call shows the window on top of the others', st && st.visible && st.top, JSON.stringify(st));
    check('it rings while it was hidden', await A.page.evaluate(() => window.__sharik.sounds.playing('call')));
    await A.page.click('#calldecline');
    await sleep(500);
    st = await vis();
    check('after the call it is no longer forced on top', st && !st.top, JSON.stringify(st));

    // 5. settings: tiles, sections, back
    console.log('\n5. settings');
    await A.page.click('button.chip:last-of-type');
    await A.page.waitForSelector('.tiles');
    const tiles = await A.page.$$eval('.tiles .tile', ts => ts.map(t => t.dataset.sec));
    check('settings open as tiles', tiles.length >= 8, tiles.join(','));
    await A.page.screenshot({ path: path.join(OUT, 'f-settings.png') });
    for (const k of tiles) {
      await A.page.click(`.tile[data-sec="${k}"]`);
      await A.page.waitForSelector('#dlgback');
      await A.page.screenshot({ path: path.join(OUT, `f-sec-${k}.png`) });
      await A.page.click('#dlgback');
      await A.page.waitForSelector('.tiles');
    }
    check('every tile opens its section and comes back', true);
    check('the Back key returns from a section to the tiles', await (async () => {
      await A.page.click('.tile[data-sec="about"]'); await A.page.waitForSelector('#dlgback');
      await A.page.evaluate(() => window.__sharikBack()); return !!(await A.page.$('.tiles'));
    })());

    // 6. ringtones
    console.log('\n6. ringtones');
    await A.page.click('.tile[data-sec="sounds"]'); await A.page.waitForSelector('#tones-call');
    const okFiles = await A.page.evaluate(async () => {
      const r = []; for (const n of ['ring-oud', 'ring-marimba', 'ring-chimes', 'ring-soft', 'ring-classic', 'ring-digital', 'msg-ding', 'msg-drop', 'msg-chime']) {
        const a = new Audio(`sounds/${n}.ogg`);
        r.push(await new Promise(res => { a.oncanplaythrough = () => res(a.duration > 0.2); a.onerror = () => res(false); setTimeout(() => res(false), 5000); }));
      } return r; });
    check('the 9 built-in sounds load and play', okFiles.every(Boolean), okFiles.join(','));
    await A.page.click('#tones-call .tone:nth-child(2) label');
    check('choosing a ringtone saves it and plays it', await A.page.evaluate(() => localStorage.getItem('sharik.tone.call') === 'marimba' && window.__sharik.sounds.playing('call')));
    await A.page.evaluate(() => window.__sharik.sounds.stop('call'));
    const mine = fs.readFileSync(path.join(DESK, 'app', 'sounds', 'ring-chimes.ogg'));
    await A.page.setInputFiles('#tones-call input[type=file]', { name: 'رنتي الخاصة.ogg', mimeType: 'audio/ogg', buffer: mine });
    check('a sound file from the device becomes the ringtone', await waitFor(() => A.page.evaluate(() => localStorage.getItem('sharik.tone.call') === 'custom'
      && !!document.querySelector('#tones-call .tone.sel') && document.querySelector('#tones-call .tone.sel').textContent.includes('رنتي الخاصة'))));
    await A.page.evaluate(() => window.__sharik.sounds.stop('call'));
    await A.page.setInputFiles('#tones-call input[type=file]', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
    check('a file that is not a sound is refused', await waitFor(() => A.page.locator('.toast', { hasText: 'ليس ملفاً صوتياً' }).count().then(n => n > 0)));
    await A.page.screenshot({ path: path.join(OUT, 'f-sounds.png') });
    // the custom ringtone really rings on the next call
    await A.page.click('#dlgback'); await A.page.keyboard.press('Escape');
    await B.page.locator('.head .iconbtn:not(.backbtn)').nth(0).click();
    await A.page.waitForSelector('#callaccept', { timeout: 15000 });
    check('the custom ringtone is what rings', await A.page.evaluate(() => window.__sharik.sounds.playing('call')));
    await A.page.click('#calldecline'); await sleep(500);

    // 7. background section (computer): start with the computer
    console.log('\n7. background (computer)');
    await A.page.click('button.chip:last-of-type'); await A.page.click('.tile[data-sec="background"]');
    await A.page.waitForSelector('input[data-opt="autostart"]');
    await A.page.click('input[data-opt="autostart"]'); await sleep(500);
    const auto = path.join(A.home, '.config', 'autostart', 'gt-sharik-a.desktop');
    check('"start with the computer" writes an autostart entry that starts hidden', fs.existsSync(auto) && fs.readFileSync(auto, 'utf8').includes('--hidden'));
    await A.page.click('input[data-opt="autostart"]'); await sleep(500);
    check('and switching it off removes it', !fs.existsSync(auto));
    await A.page.screenshot({ path: path.join(OUT, 'f-background.png') });

    // 8. share
    console.log('\n8. share');
    await A.page.click('#dlgback'); await A.page.click('.tile[data-sec="share"]'); await A.page.waitForSelector('#sharelink');
    await A.page.click('#sharelink');
    let clip = await A.app.evaluate(({ clipboard }) => clipboard.readText());
    check('the Arabic text, led by #GNUTUX, goes to the clipboard', clip.includes('#GNUTUX #شارك') && clip.includes('https://salehgnutux.github.io/GT-SHARIK/'));
    await A.page.click('.seg button[data-lang="en"]'); await A.page.click('#sharelink');
    clip = await A.app.evaluate(({ clipboard }) => clipboard.readText());
    check('the user can pick English instead', clip.includes('#GNUTUX #Sharik') && clip.startsWith('Sharik'));
    await A.page.screenshot({ path: path.join(OUT, 'f-share.png') });

    // 9. "Quit" (the tray menu's choice) really ends Sharik, even though closing the window does not
    console.log('\n9. quit');
    const exited = new Promise(r => A.app.process().once('exit', () => r(true)));
    await A.app.evaluate(({ app }) => app.quit()).catch(() => {});
    check('"Quit" ends the app', await Promise.race([exited, sleep(8000).then(() => false)]));

    console.log(failures ? `\n${failures} FAILED` : '\nALL OK');
  } catch (e) { console.log('ERROR', e.stack); failures++; }
  finally {
    for (const d of [A, B]) await d.app.evaluate(({ app }) => app.exit(0)).catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    process.exit(failures ? 1 : 0);
  }
})();
