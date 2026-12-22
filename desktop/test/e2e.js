// End-to-end: three real Electron copies (A, B, C) on this machine, separate HOME each.
// Usage: npm i -D playwright && node test/e2e.js "$PWD" /tmp/shots   (run npm run sync-app first)
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');
const DESK = process.argv[2];
const ONLY_FILE = process.env.ONLY_FILE;
const OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(...a);
// closing the window only hides Sharik in the tray now: quit it the way the tray's "Quit" does
const quit = async d => { const done = new Promise(r => d.app.once('close', r)); await d.app.evaluate(({ app }) => app.quit()).catch(() => {}); await done; };

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', LANG: 'ar_DZ.UTF-8', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  page.on('console', m => { if (m.type() === 'error') log(`[${name} console]`, m.text()); });
  page.on('pageerror', e => log(`[${name} pageerror]`, e.message));
  await page.waitForLoadState('domcontentloaded');
  return { app, page, name, home };
}

async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]');
  if (d.name === 'a') await d.page.screenshot({ path: path.join(OUT, 'shot-onboard.png') });
  await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)');
  await d.page.click('.onboard .btn.primary');
  await d.page.waitForSelector('#list');
}

async function pair(a, b, bName) {
  await a.page.click('.me .iconbtn.primary');
  const btn = a.page.locator('.dev', { hasText: bName }).locator('button');
  await btn.waitFor({ timeout: 20000 });
  await btn.click();
  await Promise.all([a.page.waitForSelector('#paircode', { timeout: 20000 }), b.page.waitForSelector('#paircode', { timeout: 20000 })]);
  if (a.name === 'a' && b.name === 'b') await b.page.screenshot({ path: path.join(OUT, 'shot-pair.png') });
  const ca = await a.page.textContent('#paircode'), cb = await b.page.textContent('#paircode');
  log(`pair ${a.name}↔${b.name}: codes`, ca, '/', cb, 'equal:', ca === cb);
  if (ca !== cb) throw new Error('codes differ');
  await a.page.click('#pairok'); await b.page.click('#pairok');
  await a.page.waitForSelector('.head', { timeout: 15000 });
  await b.page.waitForSelector('.head', { timeout: 15000 });
}

const send = async (d, text) => { await d.page.fill('.composer textarea', text); await d.page.press('.composer textarea', 'Enter'); };
const openChatNamed = async (d, nm) => { await d.page.evaluate(() => { const l = document.querySelector('#list'); if (l && !l.checkVisibility()) window.__sharikBack(); });   // phone width: the open chat hides the list
  await d.page.locator('.row', { hasText: nm }).first().click(); await d.page.waitForSelector('.head'); };

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-e2e-'));
  let A = await launch('a', path.join(base, 'a'));
  let B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'أمي'); await onboard(B, 'أحمد');
    await A.page.screenshot({ path: path.join(OUT, 'e2e-empty.png') });

    // 1. pairing with matching codes
    await pair(A, B, 'أحمد');
    log('1 paired OK; A chat header:', (await A.page.textContent('.head .mid b')));

    // 2. text + receipts
    await send(A, 'السلام عليكم 👋\nسطر ثانٍ');
    await B.page.waitForSelector('.msg.in .text', { timeout: 10000 });
    log('2 B got text:', JSON.stringify(await B.page.textContent('.msg.in .text')));
    await B.page.bringToFront();
    await B.page.evaluate(() => window.__sharik.core.markRead(window.__sharik.core.contacts.keys().next().value));
    await A.page.waitForSelector('.msg.out .meta .read', { timeout: 10000 });
    log('  A sees read receipt: yes');

    // typing indicator
    await B.page.fill('.composer textarea', 'ي');
    await B.page.dispatchEvent('.composer textarea', 'input');
    await A.page.waitForFunction(() => document.querySelector('#typing') && document.querySelector('#typing').textContent.length > 0, null, { timeout: 5000 });
    log('  A sees typing:', await A.page.textContent('#typing'));
    await send(B, 'وعليكم السلام');
    await A.page.waitForSelector('.msg.in .text');

    // 3. file (5 MB) and photo
    const big = crypto.randomBytes(5 * 1024 * 1024 + 123);
    const bigPath = path.join(base, 'تقرير العائلة.bin'); fs.writeFileSync(bigPath, big);
    await A.page.setInputFiles('.composer input[type=file]', { name: 'تقرير العائلة.bin', mimeType: 'application/octet-stream', buffer: big });
    const dl = path.join(B.home, 'Downloads', 'GT-SHARIK', 'تقرير العائلة.bin');
    for (let i = 0; i < 60 && !fs.existsSync(dl); i++) await sleep(500);
    if (!fs.existsSync(dl)) {
      log('  B file msg:', JSON.stringify(await B.page.evaluate(async () => { const { S, core } = window.__sharik; const l = await S.messages.chat(core.contacts.keys().next().value, 50); return l.filter(m => m.file).map(m => ({ s: m.state, e: m.error, p: m.file.path })); })));
      log('  A file msg:', JSON.stringify(await A.page.evaluate(async () => { const { S, core } = window.__sharik; const l = await S.messages.chat(core.contacts.keys().next().value, 50); return l.filter(m => m.file).map(m => ({ s: m.state, to: m.todo })); })));
      log('  files under B home:', require('child_process').execSync(`find "${B.home}" -type f -newer "${bigPath}" | grep -v -E "/(Cache|GPUCache|Code Cache|IndexedDB|Local Storage|Session Storage|blob_storage|Shared Dictionary|DawnWebGPUCache|DawnGraphiteCache)/" | head -20`).toString());
    }
    const same = fs.existsSync(dl) && crypto.createHash('sha256').update(fs.readFileSync(dl)).digest('hex') === crypto.createHash('sha256').update(big).digest('hex');
    log('3 file received in Downloads/GT-SHARIK, same bytes:', same, 'mode', fs.existsSync(dl) && (fs.statSync(dl).mode & 0o777).toString(8));
    if (ONLY_FILE) throw new Error('stop');
    const png = path.join(OUT, 'e2e-empty.png');
    await A.page.setInputFiles('.composer input[type=file]', png);
    await B.page.waitForSelector('.msg.in img.photo[src^="blob:"]', { timeout: 15000 });
    log('  photo shown inline on B: yes');

    // 4. voice message (fake microphone)
    // held: the menu with the clean-up switch, and no recording; with a finger too
    const must = (what, ok) => { if (!ok) throw new Error(what); log('  ' + what); };
    const kept = () => A.page.evaluate(() => localStorage.getItem('sharik.dev.msgClean')), mb = await (await A.page.$('.composer .sendbtn')).boundingBox(), mx = mb.x + mb.width / 2, my = mb.y + mb.height / 2;
    await A.page.mouse.move(mx, my); await A.page.mouse.down(); await sleep(700); await A.page.mouse.up(); await sleep(200);
    must('holding the microphone button opens the choices, nothing is recorded', !!(await A.page.$('#recsheet')) && !(await A.page.$('.recbar')));
    await A.page.screenshot({ path: path.join(OUT, 'voice-hold.png') });
    await A.page.click('#recclean'); await A.page.click('#recsheet header button'); must('chosen there: voice messages are not cleaned', (await kept()) === 'off' && !(await A.page.$('.recbar')));
    const cdp = await A.page.context().newCDPSession(A.page), tap = (type, on) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: on ? [{ x: mx, y: my }] : [] });
    await tap('touchStart', true); await sleep(800); await tap('touchEnd', false); await sleep(500);
    must('a finger held does the same', !!(await A.page.$('#recsheet')) && !(await A.page.$('.recbar')) && (await kept()) === 'off');
    await A.page.click('#recclean'); await A.page.click('#recsheet header button'); must('and it is on again', (await kept()) === 'on');
    await A.page.click('.composer .sendbtn');
    await A.page.waitForSelector('.recbar');
    must('a plain press records, and says the voice is cleaned', !!(await A.page.$('.recclean')));
    await A.page.screenshot({ path: path.join(OUT, 'voice-rec.png') });
    await sleep(2200);
    await A.page.click('.composer .sendbtn');
    await B.page.waitForSelector('.msg.in .voice', { timeout: 15000 });
    log('4 voice message arrived; duration label:', await B.page.textContent('.msg.in .voice .dur'));

    // 5. video call
    await A.page.click('.head .iconbtn[title="مكالمة مرئية"]');
    await B.page.waitForSelector('#callaccept', { timeout: 10000 });
    await B.page.click('#callaccept');
    await A.page.waitForFunction(() => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live', null, { timeout: 20000 });
    await B.page.waitForFunction(() => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live', null, { timeout: 20000 });
    await sleep(2500);
    const vid = await B.page.evaluate(() => { const v = document.querySelector('#call video.remote'); return v ? [v.videoWidth, v.videoHeight] : null; });
    const pair_ = await A.page.evaluate(async () => { const st = await window.__sharik.calls.call.pc.getStats(); let r = null; st.forEach(s => { if (s.type === 'candidate-pair' && s.state === 'succeeded' && s.nominated) r = s; }); const l = r && st.get(r.localCandidateId); return l ? `${l.candidateType} ${l.address || l.ip}` : null; });
    log('5 call live on both; B receives video', vid, '; A uses candidate', pair_);
    await A.page.screenshot({ path: path.join(OUT, 'e2e-call.png') });
    const endAt = P => P.evaluate(() => window.__sharik.sounds.endToneAt());
    const e0 = [await endAt(A.page), await endAt(B.page)];
    await A.page.click('#callend');
    await B.page.waitForFunction(() => !window.__sharik.calls.call, null, { timeout: 10000 });
    await A.page.waitForSelector('.callrow', { timeout: 5000 });
    await sleep(300);
    must('the end of the call is heard on both sides (2.4.5)', (await endAt(A.page)) > e0[0] && (await endAt(B.page)) > e0[1]);
    // a call cancelled before it was answered: no sound where it was cancelled; the switch off: none at all
    await A.page.click('.head .iconbtn[title="مكالمة صوتية"]');
    await B.page.waitForSelector('#callaccept', { timeout: 10000 });
    const e1 = [await endAt(A.page), await endAt(B.page)];
    await A.page.click('#callend');
    await B.page.waitForFunction(() => !window.__sharik.calls.call, null, { timeout: 10000 }); await sleep(400);
    must('a call cancelled before an answer: no end sound on either side', (await endAt(A.page)) === e1[0] && (await endAt(B.page)) === e1[1]);
    await A.page.evaluate(() => window.__sharik.sounds.setEndTone(false)); await B.page.evaluate(() => window.__sharik.sounds.setEndTone(false));
    await A.page.click('.head .iconbtn[title="مكالمة صوتية"]');
    await B.page.waitForSelector('#callaccept', { timeout: 10000 }); await B.page.click('#callaccept');
    await A.page.waitForFunction(() => window.__sharik.calls.call && window.__sharik.calls.call.step === 'live', null, { timeout: 20000 });
    const e2 = [await endAt(A.page), await endAt(B.page)];
    await B.page.click('#callend');
    await A.page.waitForFunction(() => !window.__sharik.calls.call, null, { timeout: 10000 }); await sleep(400);
    must('with the switch off: no end sound', (await endAt(A.page)) === e2[0] && (await endAt(B.page)) === e2[1]);
    await A.page.evaluate(() => window.__sharik.sounds.setEndTone(true)); await B.page.evaluate(() => window.__sharik.sounds.setEndTone(true));
    log('  call ended; log line on A:', (await A.page.textContent('.msg.out .callrow')).replace(/\s+/g, ' '));

    await A.page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
    await sleep(300);
    await A.page.screenshot({ path: path.join(OUT, 'shot-dark.png') });
    await B.page.setViewportSize({ width: 400, height: 760 }).catch(() => {});
    await B.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(400, 800));
    await sleep(600);
    await B.page.screenshot({ path: path.join(OUT, 'shot-phone.png') });
    // 6. offline queue + restart without code
    await quit(B);
    await sleep(1500);
    await send(A, 'رسالة وأنت مغلق');
    await sleep(500);
    log('6 while B closed, A message state:', await A.page.evaluate(async () => { const S = window.__sharik.S; const c = window.__sharik.core; const l = await S.messages.chat(c.contacts.keys().next().value, 1); return l[0].state; }));
    B = await launch('b', path.join(base, 'b'));
    await B.page.waitForSelector('#list .row', { timeout: 15000 });
    await openChatNamed(B, 'أمي');
    await B.page.waitForSelector('.msg.in .text >> text=رسالة وأنت مغلق', { timeout: 30000 });
    log('  after restart B got the queued message without any code; history kept:', await B.page.locator('.msg').count(), 'items');

    // 7. group with an introduced member
    const C = await launch('c', path.join(base, 'c'));
    await onboard(C, 'جدّي');
    // a desktop that tiles windows may have made A narrow, which hides the list while a chat is open
    await A.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(1100, 800); }); await sleep(500);
    await pair(A, C, 'جدّي');
    await A.page.click('.me .iconbtn[title="مجموعة جديدة"]'); await A.page.click('#menu button:first-child');
    await A.page.fill('.dialog input[type=text]', 'العائلة');
    for (const cb of await A.page.$$('.dialog .pick input')) await cb.check();
    await A.page.click('.dialog footer .btn.primary');
    await A.page.waitForSelector('.head .mid b >> text=العائلة');
    // invited: both accept from the banner, then they are in it (2.1)
    await B.page.waitForSelector('#invbanner', { timeout: 20000 }); await B.page.click('#invbanner'); await B.page.click('[data-accept]'); await C.page.waitForSelector('#invbanner', { timeout: 20000 }); await C.page.click('#invbanner'); await C.page.click('[data-accept]'); 
    await A.page.waitForFunction(() => { const c = window.__sharik.core; return [...c.groups.values()].some(g => g.members.length === 3); }, null, { timeout: 20000 });
    await send(A, 'أهلاً بالجميع');
    await C.page.waitForSelector('#list .row >> text=العائلة', { timeout: 20000 });
    await openChatNamed(C, 'العائلة');
    await send(C, 'مرحباً من الجد');
    await openChatNamed(B, 'العائلة');
    await B.page.waitForSelector('.msg.in .text >> text=مرحباً من الجد', { timeout: 30000 });
    log('7 group: B (never paired with C) got C\'s message; sender shown as', await B.page.locator('.msg.in .sender').last().textContent());
    await B.page.screenshot({ path: path.join(OUT, 'e2e-group.png') });
    await A.page.screenshot({ path: path.join(OUT, 'e2e-chat-a.png') });

    // 8. impostor: a 4th device pretending to be B, using B's id and its own key
    const imp = await A.page.evaluate(async () => {
      // A opens a fresh connection to itself? no — check trust rule directly
      const { core } = window.__sharik; const id = [...core.contacts.keys()][0];
      const fake = new Uint8Array(91); return await core.trust().knows(id, fake);
    });
    log('8 a different key for a known id is trusted?', imp);
    await quit(C);
    log('ALL OK');
  } catch (e) {
    log('FAIL', e.stack);
    for (const d of [A, B]) try { await d.page.screenshot({ path: path.join(OUT, `fail-${d.name}.png`) }); } catch (x) {}
    process.exitCode = 1;
  } finally {
    for (const d of [A, B]) try { await d.app.evaluate(({ app }) => app.exit(0)); } catch (e) {}
    process.exit();
  }
})();
