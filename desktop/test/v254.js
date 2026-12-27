// 2.5.4: notes to myself; my status and "invisible"; the voice messages' tab in the gallery; the request to be added
// shown wherever one is; numbered steps; and, with the app's data encrypted, the chats' files sealed on the disk
// (".sharik"), opened in the app, and a plain copy only after the lock.
// node test/v254.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, more = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (ok || !more ? '' : ' — ' + more)); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PW = 'كلمة-سر-قوية-9';
async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_FAKE_MEDIA: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow(); await page.waitForLoadState('domcontentloaded');
  await page.setViewportSize({ width: 1280, height: 860 }).catch(() => {});
  page.on('pageerror', e => { console.log('pageerror', name, e.message); fails++; });
  page.on('console', m => { if (m.type() === 'error') console.log(`[${name} ${m.type()}]`, m.text().slice(0, 400)); });
  return { app, page, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]'); await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)'); await d.page.click('.onboard .btn.primary'); await d.page.waitForSelector('#list');
}
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };
const closeDlg = P => P.click('.dialog header .iconbtn:last-of-type').catch(() => {});
const files = home => { const out = []; const walk = d => { for (const f of fs.existsSync(d) ? fs.readdirSync(d) : []) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else out.push(p); } }; walk(home); return out; };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v254-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'صاحبالجهاز'); await onboard(B, 'صديقي');
    await P.click('.me .iconbtn.primary');
    check('adding nearby: three numbered steps, the explanations folded', (await P.$$('.dialog .step')).length === 3 && !(await P.$('.dialog details.more[open]')));
    const btn = P.locator('.dev', { hasText: 'صديقي' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    const aId = await P.evaluate(() => __sharik.core.myId), bId = await Q.evaluate(() => __sharik.core.myId);
    // the messages kept on a device, filtered here (the page's rules allow no code made from text)
    const msgs = async (page, f) => { const l = await page.evaluate(() => __sharik.S.messages.all().then(l => l.map(m => ({ ...m, file: m.file ? { ...m.file } : m.file })))); return l.filter(m => new Function('m', 'return ' + f)(m)); };

    // ---------------------------------------------------------------- notes to myself
    await P.click('.head .backbtn').catch(() => {});
    check('"My notes" on top of the list', await P.evaluate(() => { const r = document.querySelector('#list > button'); return !!r && r.id === 'notesrow' && !r.classList.contains('row'); }));
    await P.click('#notesrow'); await P.waitForSelector('.composer textarea');
    check('its head says it is for me only (no call buttons)', (await P.textContent('#head')).length > 3 && !(await P.$('#head .hacts')));
    await P.fill('.composer textarea', 'ملاحظة-لنفسي-١'); await P.press('.composer textarea', 'Enter');
    check('a note is kept, sent to nobody', await waitFor(async () => (await msgs(P, `m.chat === '${aId}' && m.text === 'ملاحظة-لنفسي-١' && m.state === 'sent'`)).length === 1));
    await sleep(1500);
    check('the contact never gets it', !(await msgs(Q, `m.text === 'ملاحظة-لنفسي-١'`)).length);
    check('the chat shows it', await waitFor(() => P.evaluate(() => document.querySelector('.msgs').textContent.includes('ملاحظة-لنفسي-١'))));
    await P.screenshot({ path: path.join(OUT, 'notes.png') });
    // locked with the app lock
    await P.evaluate(pw => __sharik.lock.set(pw, 'pw'), PW);
    await P.evaluate(() => { localStorage.setItem('sharik.notesLock', '1'); __sharik.ui.notesOk = false; });
    await P.evaluate(b => __sharik.openChat(b), bId); await sleep(300);       // another chat open first
    await P.click('#notesrow');
    check('locked notes: the lock is asked before they open', await P.waitForSelector('#lock', { timeout: 5000 }).then(() => true, () => false) && !(await P.evaluate(n => __sharik.ui.chat === n, aId)));
    await P.fill('#lockpw', PW); await P.press('#lockpw', 'Enter');
    check('the lock given: they open', await waitFor(() => P.evaluate(n => __sharik.ui.chat === n, aId)));
    await P.evaluate(() => localStorage.setItem('sharik.notesLock', '0'));

    // ---------------------------------------------------------------- my status, beside the logo
    check('the account menu (arrow) is there with one account', await P.isVisible('#acctbtn'));
    await P.click('#stchip'); await P.waitForSelector('#stgrid');
    await P.screenshot({ path: path.join(OUT, 'status.png') });
    await P.click('#stgrid [data-st=meeting]');
    check('the chip says it', await waitFor(async () => /اجتماع/.test(await P.textContent('#stchip'))));
    check('the contact sees "in a meeting"', await waitFor(() => Q.evaluate(a => (__sharik.core.statusOf(a).st || {}).k === 'meeting', aId)));
    await Q.evaluate(a => __sharik.openChat(a), aId);
    check('in the chat\'s head', await waitFor(async () => /اجتماع/.test(await Q.textContent('#head'))));
    await P.click('#stchip'); await P.waitForSelector('#stown');
    await P.click('#stownemo'); check('the emoji is picked from a few, not typed', await P.isVisible('#stemogrid') && (await P.$$('#stemogrid button')).length > 20); await P.click('#stemogrid [data-e="🎨"]'); await P.fill('#stown', 'أرسم <b>لوحة</b>'); await P.click('#stownsave');
    check('a status of my own, as words only', await waitFor(() => Q.evaluate(a => { const s = __sharik.core.statusOf(a).st; return !!s && s.k === 'x' && s.e === '🎨' && s.x === 'أرسم <b>لوحة</b>'; }, aId)));
    check('shown as text, never as markup', await waitFor(async () => (await Q.textContent('#head')).includes('أرسم <b>لوحة</b>')) && !(await Q.$('#head b b')));
    // what a contact may say of itself: only a known status or a short text; anything else is dropped
    await P.evaluate(b => { const c = __sharik.core; for (const st of [{ k: 'evil' }, 'str', [1], { k: 'x', x: 'y'.repeat(500), e: '<img src=x>'.repeat(4) }]) c.sendTo(b, { t: 'st', s: st }); }, bId);
    check('a status that is not one is dropped, a long one cut', await waitFor(() => Q.evaluate(a => { const s = __sharik.core.statusOf(a).st; return !!s && s.k === 'x' && s.x.length <= 40 && !/[<>]/.test(s.e || ''); }, aId)));

    // ---------------------------------------------------------------- invisible
    await P.click('#stchip'); await P.click('#presaway');
    check('invisible: the contact sees me offline', await waitFor(() => Q.evaluate(a => __sharik.core.statusOf(a).off && !__sharik.core.seenOnline(a), aId)));
    let rang = 0; await P.exposeFunction('__rang', () => { rang++; });
    await P.evaluate(() => __sharik.core.on('signal', (id, m) => { if (m.t === 'call') window.__rang(); }));
    await Q.evaluate(a => __sharik.core.sendTo(a, { t: 'call', cid: 'v254test', video: false }), aId);
    await sleep(1500);
    check('invisible: a call does not reach me', rang === 0);
    await Q.evaluate(a => __sharik.core.sendText(a, 'رسالة-وأنا-متخفٍّ'), aId);
    check('invisible: messages still arrive', await waitFor(async () => (await msgs(P, `m.text === 'رسالة-وأنا-متخفٍّ'`)).length === 1));
    await P.evaluate(b => __sharik.openChat(b), bId);
    check('read here, but the sender is not told', await waitFor(async () => (await msgs(P, `m.text === 'رسالة-وأنا-متخفٍّ' && m.state === 'read-unsent'`)).length === 1)
      && (await sleep(1500), (await msgs(Q, `m.text === 'رسالة-وأنا-متخفٍّ' && m.state === 'read'`)).length === 0));
    await P.click('#stchip'); await P.click('#preson');
    check('back online: the receipt goes now', await waitFor(async () => (await msgs(Q, `m.text === 'رسالة-وأنا-متخفٍّ' && m.state === 'read'`)).length === 1));
    check('and the contact sees me online again', await waitFor(() => Q.evaluate(a => __sharik.core.seenOnline(a), aId)));
    await P.click('#stchip'); await P.click('#stclear');
    check('no status again', await waitFor(() => Q.evaluate(a => !__sharik.core.statusOf(a).st, aId)));

    // ---------------------------------------------------------------- voice messages in the gallery
    await Q.evaluate(a => __sharik.core.sendFile(a, new Blob([new Uint8Array(5000).map((_, i) => i % 251)], { type: 'audio/webm' }), 'voice', 'v.webm', { dur: 3 }), aId);
    await waitFor(async () => (await msgs(P, `m.kind === 'voice' && m.state !== 'receiving'`)).length === 1);
    await P.evaluate(() => { __sharik.ui.setPass = true; __sharik.galleryDialog(); });
    await P.waitForSelector('#filegal [data-kind=voice]');
    check('the gallery has a "voice messages" tab with it', await waitFor(async () => /1/.test(await P.textContent('#filegal [data-kind=voice]'))));
    await P.click('#filegal [data-kind=voice]');
    check('it lists the voice message', await waitFor(async () => (await P.$$('#galgrid .galcell.gvoice')).length === 1));
    await P.screenshot({ path: path.join(OUT, 'gallery-voice.png') });
    await closeDlg(P);
    check('no voice message written in the Downloads folder', !files(A.home).some(f => /GT-SHARIK/.test(f) && /\.webm$/.test(f)));

    // ---------------------------------------------------------------- "allow adding me": said on the main page
    await P.evaluate(() => __sharik.core.openByAddress(true));
    check('the main page says I can be added now, with a way to close it', await P.waitForSelector('#openbanner', { timeout: 4000 }).then(() => true, () => false) && await P.isVisible('#openclose'));
    await P.click('#openclose');
    check('closed from there', await waitFor(async () => !(await P.$('#openbanner'))) && await P.evaluate(() => __sharik.core.addrOpenUntil === 0));

    // ---------------------------------------------------------------- sealed files with the app's data encrypted
    await P.evaluate(async pw => { await __sharik.vault.enable(pw); await __sharik.vault.run(); }, PW);
    check('the data is encrypted', await P.evaluate(() => __sharik.vault.enabled));
    const SECRET = 'محتوى-مرفق-سري-جداً '.repeat(400);
    await Q.evaluate(([a, s]) => __sharik.core.sendFile(a, new File([s], 'تقرير.txt', { type: 'text/plain' }), 'file', 'تقرير.txt'), [aId, SECRET]);
    check('a file received', await waitFor(async () => (await msgs(P, `m.file && m.file.name === 'تقرير.txt' && m.state !== 'receiving'`)).length === 1, 30000));
    const got = (await msgs(P, `m.file && m.file.name === 'تقرير.txt'`))[0];
    check('kept sealed: a .sharik file, its key in the (encrypted) message', !!got.file.enc && /\.sharik$/.test(got.file.path || '') && got.file.enc.k.length === 44, JSON.stringify(got.file));
    const onDisk = files(A.home).filter(f => /تقرير\.txt\.sharik$/.test(f));
    const bytes = onDisk.length ? fs.readFileSync(onDisk[0]) : Buffer.alloc(0);
    check('on the disk: the format\'s name, nothing of the content', onDisk.length === 1 && bytes.toString('latin1', 0, 8) === 'GTSHRK01' && !bytes.toString('utf8').includes('محتوى-مرفق-سري'), onDisk.join(','));
    check('no plain copy anywhere', !files(A.home).some(f => /تقرير\.txt$/.test(f)));
    check('the app opens it as it was', await P.evaluate(async id => { const m = await __sharik.S.messages.get(id); const b = await __sharik.sealedBlob(m); return b && (await b.text()); }, got.id) === SECRET);
    // opened "from the file manager": Sharik shows it
    await P.evaluate(id => window.__sharikAct('file:' + id), got.id);
    check('opened from outside: it asks, see it or its place (2.5.5)', await P.waitForSelector('.dialog #sealedview', { timeout: 8000 }).then(() => true, () => false) && await P.isVisible('#sealedgo'));
    await P.click('#sealedview');
    check('opened from outside: shown in the app', await P.waitForSelector('.dialog #sealedplain', { timeout: 8000 }).then(() => true, () => false));
    await P.screenshot({ path: path.join(OUT, 'sealed-open.png') });
    await P.click('#sealedplain');
    check('a plain copy asks the lock first', await P.waitForSelector('#lock', { timeout: 5000 }).then(() => true, () => false) && !files(A.home).some(f => /تقرير\.txt$/.test(f)));
    await P.fill('#lockpw', PW); await P.press('#lockpw', 'Enter');
    check('the lock given: the plain copy is saved', await waitFor(async () => files(A.home).some(f => /تقرير.*\.txt$/.test(f) && !/\.sharik$/.test(f) && fs.readFileSync(f, 'utf8') === SECRET)));
    // a changed file is refused
    if (onDisk.length) { const b2 = Buffer.from(bytes); b2[200] ^= 1; fs.writeFileSync(onDisk[0], b2); }
    check('a file changed on the disk is refused', await P.evaluate(async id => { const m = await __sharik.S.messages.get(id); try { await __sharik.sealedBlob(m); return false; } catch (e) { return true; } }, got.id));
    // what I send from the disk is kept sealed too
    await P.evaluate(b => __sharik.core.sendFile(b, new File(['ملف-أرسلته-أنا'], 'مني.txt', { type: 'text/plain' }), 'file', 'مني.txt'), bId);
    check('a file I send: my copy on the disk is sealed', await waitFor(async () => files(A.home).some(f => /مني\.txt\.sharik$/.test(f))) && !files(A.home).some(f => /مني\.txt$/.test(f)));
    check('the contact (data not encrypted) gets it as it is', await waitFor(async () => files(B.home).some(f => /مني\.txt$/.test(f) && fs.readFileSync(f, 'utf8') === 'ملف-أرسلته-أنا'), 20000));
    check('the key never left the device', !(await msgs(Q, `m.file && m.file.enc`)).length);
    // the message deleted: the key is gone, the file can never be read again
    await P.evaluate(async id => { const m = await __sharik.S.messages.get(id); window.__gone = m; await __sharik.core.deleteForMe(id); }, got.id);
    await P.evaluate(id => window.__sharikAct('file:' + id), got.id);
    check('its message deleted: opened from outside, the app says it cannot', await waitFor(async () => /لا يعرف|does not know/.test(await P.textContent('body'))));
  } catch (e) { console.log('ERROR', e); fails++; }
  finally {
    for (const d of [A, B]) await d.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
