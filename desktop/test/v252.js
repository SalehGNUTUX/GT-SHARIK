// 2.5.2: menus close when their button is pressed again; the recording drawn live; text size and emoji sets (with
// favourites); a contact met at home asked to talk over the internet; a reply from a notification; the voice cleaning
// leaves the browser's own noise suppression off when RNNoise runs.
// node test/v252.js <desktop dir> <output dir>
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
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(250); } return false; };


(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v252-'));
  let A = await launch('a', path.join(base, 'a')); const B = await launch('b', path.join(base, 'b'));
  let P = A.page; const Q = B.page;
  try {
    await onboard(A, 'نصA'); await onboard(B, 'نصB');
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'نصB' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    await Q.waitForSelector('#list .row'); await Q.click('#list .row'); await Q.waitForSelector('.composer');
    const aId = await P.evaluate(() => __sharik.core.myId), bId = await Q.evaluate(() => __sharik.core.myId);

    // ---------------------------------------------------------------- a menu's button closes it again
    const menuOpen = () => P.evaluate(() => !!document.querySelector('#menu'));
    await P.evaluate(() => {
      const b = document.createElement('button'); b.id = 'tmenu'; b.textContent = 'menu'; b.style.cssText = 'position:fixed;top:200px;left:200px;z-index:99999';
      b.onclick = e => { e.stopPropagation(); __sharik.popMenu(200, 230, [['user', 'one', () => {}]]); };
      document.body.append(b);
    });
    await P.click('#tmenu'); check('a press opens the menu', await menuOpen());
    await P.click('#tmenu'); check('the same button pressed again closes it', !(await menuOpen()));
    await P.click('#tmenu'); await P.mouse.click(5, 500); check('a press elsewhere closes it too', !(await menuOpen()));
    await P.evaluate(() => document.querySelector('#tmenu').remove());

    // ---------------------------------------------------------------- the writing field's direction before anything is typed
    const tdir = () => P.evaluate(() => { const ta = document.querySelector('.composer textarea'); return ta.dir + '|' + getComputedStyle(ta).direction; });
    await P.evaluate(() => { localStorage.removeItem('sharik.lastdir'); }); await P.click('.composer textarea');
    check('empty, Arabic interface: the cursor on the right', (await tdir()) === 'rtl|rtl', await tdir());
    await P.fill('.composer textarea', 'h');
    check('one Latin letter: left to right at once', (await tdir()) === 'ltr|ltr', await tdir());
    await P.fill('.composer textarea', '');
    check('emptied: it keeps the language last written (the keyboard is likely still on it)', (await tdir()) === 'ltr|ltr', await tdir());
    await P.fill('.composer textarea', 'س');
    check('one Arabic letter: right to left at once', (await tdir()) === 'rtl|rtl', await tdir());
    await P.fill('.composer textarea', '12 ');
    check('digits only: the direction last written', (await tdir()) === 'rtl|rtl', await tdir());
    await P.fill('.composer textarea', '');

    // ---------------------------------------------------------------- the recording, drawn as it goes
    await P.click('.composer .sendbtn'); await P.waitForSelector('#recwave', { timeout: 10000 });
    await sleep(1800);
    const wave = await P.evaluate(() => {
      const cv = document.querySelector('#recwave'), g = cv.getContext('2d'), d = g.getImageData(0, 0, cv.width, cv.height).data;
      let lit = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) lit++;
      return { lit, w: cv.width, levels: __sharik.ui.rec && __sharik.ui.rec.r.levels.length, time: document.querySelector('#rectime').textContent, dot: !!document.querySelector('.recbar .dot') };
    });
    check('the live wave is drawn, with the dot and the time', wave.w > 0 && wave.lit > 50 && wave.levels > 10 && wave.dot && /0:0[1-3]/.test(wave.time), JSON.stringify(wave));
    await P.screenshot({ path: path.join(OUT, 'v252-recording.png') });
    await P.click('#recend');
    check('the voice message still goes', await waitFor(() => Q.evaluate(() => !!document.querySelector('#msgs .msg.in .voice'))));

    // ---------------------------------------------------------------- the size of the text
    const sizes = () => P.evaluate(() => ({ ts: getComputedStyle(document.documentElement).getPropertyValue('--ts').trim(), body: parseFloat(getComputedStyle(document.body).fontSize), ta: parseFloat(getComputedStyle(document.querySelector('.composer textarea')).fontSize) }));
    const s0 = await sizes();
    await P.click('#me > button:first-child'); await P.click('.tile[data-sec="appearance"]'); await P.waitForSelector('#textsize');
    check('five sizes to choose from', (await P.$$('#textsize [data-ts]')).length === 5);
    await P.click('#textsize [data-ts="xl"]');
    const s1 = await sizes();
    check('larger: the interface and the writing field grow', s1.ts === '1.25' && s1.body > s0.body * 1.2 && s1.ta > s0.ta * 1.2, JSON.stringify([s0, s1]));

    // ---------------------------------------------------------------- the emoji sets, and favourites
    await P.waitForSelector('#emostyles');
    check('five emoji sets (2.5.4)', (await P.$$('#emostyles [data-emo]')).length === 5);
    await P.screenshot({ path: path.join(OUT, 'v252-appearance.png') });
    await P.click('#emostyles [data-emo="tw"]');
    const fontOk = await P.evaluate(async () => {
      const r = {};
      for (const f of ['SharikEmojiTw', 'SharikEmojiFluent', 'SharikEmojiOpen', 'SharikEmojiLine']) r[f] = (await document.fonts.load(`24px '${f}'`, '😀')).length;
      r.digit = (await document.fonts.load(`24px 'SharikEmojiTw'`, '7')).length;      // the letters and digits are left alone
      r.set = document.documentElement.dataset.emoji; return r;
    });
    check('each set\'s font loads (allowed by the page\'s rules)', fontOk.SharikEmojiTw >= 1 && fontOk.SharikEmojiFluent >= 1 && fontOk.SharikEmojiOpen >= 1 && fontOk.SharikEmojiLine >= 1, JSON.stringify(fontOk));
    check('only for emoji: no font taken for a digit', fontOk.digit === 0 && fontOk.set === 'tw', JSON.stringify(fontOk));
    await P.keyboard.press('Escape'); await P.evaluate(() => document.querySelector('#modals').replaceChildren());
    // reload: both kept before anything is drawn
    await P.reload(); await P.waitForSelector('#list');
    check('kept after a restart', await P.evaluate(() => document.documentElement.dataset.emoji === 'tw' && getComputedStyle(document.documentElement).getPropertyValue('--ts').trim() === '1.25'));
    await P.click('#list .row'); await P.waitForSelector('.composer');
    // a long press on the emoji button: the sets; a tap: the panel
    const emo = await P.$('#emobtn'), eb = await emo.boundingBox();
    await P.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2); await P.mouse.down(); await sleep(700); await P.mouse.up();
    check('a long press on the emoji button shows the sets', await P.waitForSelector('.dialog #emostyles', { timeout: 3000 }).then(() => true, () => false));
    await P.click('.dialog #emostyles [data-emo="line"]');
    check('chosen there, the window closes', await waitFor(async () => !(await P.$('.dialog #emostyles')), 3000) && await P.evaluate(() => document.documentElement.dataset.emoji === 'line'));
    await P.click('#emobtn'); await P.waitForSelector('#emopanel');
    check('a tap opens the panel as before', !!(await P.$('#emopanel .emogrid')));
    await P.click('#emopanel [data-cat="faces"]');
    const e1 = await P.$('#emopanel .emogrid .emo'), b1 = await e1.boundingBox(), first = await e1.getAttribute('data-e');
    await P.mouse.move(b1.x + 10, b1.y + 10); await P.mouse.down(); await sleep(700); await P.mouse.up();
    const fav = await P.evaluate(() => JSON.parse(localStorage.getItem('sharik.emoji.fav') || '[]'));
    check('a long press on an emoji makes it a favourite, in the set used now', fav.length === 1 && fav[0].e === first && fav[0].s === 'line', JSON.stringify(fav));
    check('…and nothing was sent by that press', await P.evaluate(() => !document.querySelector('.composer textarea').value) && !(await Q.evaluate(f => [...document.querySelectorAll('#msgs .msg.in')].some(m => m.textContent.includes(f)), first)));
    await P.click('#emopanel [data-cat="fav"]');
    const favView = await P.evaluate(() => { const b = document.querySelector('#emopanel .emogrid .emo'); return b && { e: b.dataset.e, font: b.style.fontFamily }; });
    check('the favourites tab shows it in its own set', favView && favView.e === first && /SharikEmojiLine/.test(favView.font), JSON.stringify(favView));
    await P.click('#emobtn');

    // ---------------------------------------------------------------- asked to talk over the internet (B: the local edition)
    await P.evaluate(() => { const c = __sharik.core; c.info.edition = 'global'; c.iroh = 'a'.repeat(64); });
    const r = await P.evaluate(id => __sharik.core.askInternet(id), bId);
    check('the request goes (now, or as soon as the link is back after the restart)', r === 'sent' || r === 'later', String(r));
    check('B (the local edition) is told how to move to the global one', await Q.waitForSelector('.dialog.ask', { timeout: 10000 }).then(async () => /الشاملة/.test(await Q.textContent('.dialog.ask')), () => false));
    await Q.screenshot({ path: path.join(OUT, 'v252-ask.png') });
    await Q.click('#cfmok');
    check('…and taken to the updates, where that move is', await Q.waitForSelector('#upgbox', { timeout: 5000 }).then(() => true, () => false));
    check('A hears that B has the local edition', await waitFor(() => P.evaluate(() => [...document.querySelectorAll('.toast')].some(x => /المحلية/.test(x.textContent)))));
    check('the waiting request is cleared by the answer', await P.evaluate(id => !__sharik.core.contacts.get(id).irAsk, bId));
    await Q.evaluate(() => document.querySelector('#modals').replaceChildren());
    // asked again at once: B is not asked twice in ten minutes
    await P.evaluate(id => __sharik.core.askInternet(id), bId); await sleep(1500);
    check('asked again at once: not shown again', !(await Q.$('.dialog.ask')));
    // B with the internet already on answers by itself, with its key
    await Q.evaluate(() => { const c = __sharik.core; c.info.edition = 'global'; c.iroh = 'b'.repeat(64); c._irAsked = new Map(); });
    await P.evaluate(id => __sharik.core.askInternet(id), bId);
    check('already on there: it answers yes and A learns its key', await waitFor(() => P.evaluate(id => __sharik.core.reachesFar(id) && [...document.querySelectorAll('.toast')].some(x => /فعّل/.test(x.textContent)), bId)));
    check('nobody else may ask: a stranger\'s request is ignored', await Q.evaluate(async () => { const c = __sharik.core; let n = 0; const f = () => n++; c.on('ir-ask', f); await c._onMessage({ peerId: 'f'.repeat(32) }, { t: 'ir-ask' }); return n === 0; }));
    await Q.evaluate(() => { const c = __sharik.core; c.info.edition = 'local'; c.iroh = null; }); await P.evaluate(() => { const c = __sharik.core; c.info.edition = 'local'; c.iroh = null; });

    // ---------------------------------------------------------------- a reply from a notification (Android calls this)
    const said = await Q.evaluate(id => window.__sharikReply(id, 'ردّ من الإشعار'), aId);
    check('the reply is sent, and the notification says so', /أُرسل/.test(said), said);
    check('it arrives', await waitFor(() => P.evaluate(() => [...document.querySelectorAll('#msgs .msg.in')].some(m => m.textContent.includes('ردّ من الإشعار')))));
    check('to a chat that does not exist: nothing', (await Q.evaluate(() => window.__sharikReply('e'.repeat(32), 'x'))) === '');
    check('empty: nothing', (await Q.evaluate(id => window.__sharikReply(id, '   '), aId)) === '');
    await Q.evaluate(async () => { await __sharik.lock.set('سرّي-2468'); });
    check('with the app\'s lock on: not sent from a notification', (await Q.evaluate(id => window.__sharikReply(id, 'مقفل'), aId)) === '');
    await Q.evaluate(async () => { await __sharik.lock.off(); }).catch(() => {});
    check('a tap on a notification opens its chat', await Q.evaluate(id => { window.__sharikAct('open:' + id); return __sharik.ui.chat === id; }, aId) || await Q.evaluate(() => !!__sharik.lock.locked));

    // ---------------------------------------------------------------- the voice cleaning: one cleaning, not two
    const cons = await P.evaluate(async () => { const v = await import('./js/voice.js'); return [await v.micConstraints('strong', true, true), await v.micConstraints('strong', true, false), await v.micConstraints('off', true, true)]; });
    check('RNNoise cleaning: the browser\'s noise suppression off, the echo canceller and level kept', cons[0].noiseSuppression === false && cons[0].echoCancellation === true && cons[0].autoGainControl === true, JSON.stringify(cons[0]));
    check('without RNNoise: the browser cleans as before', cons[1].noiseSuppression === true);
    check('cleaning off: off', cons[2].noiseSuppression === false && cons[2].autoGainControl === false);
    const iso = await P.evaluate(async () => {
      const v = await import('./js/voice.js'), n = 48000, x = new Float32Array(n);
      for (let i = 0; i < n; i++) x[i] = 0.25 * Math.sin(2 * Math.PI * 180 * i / 48000) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3 * i / 48000)) + 0.02 * (Math.random() * 2 - 1);
      const a = await v.isolateBuffer(x, 0.05, 0.05), b = await v.isolateBuffer(x, 0.05, 0.28);
      if (!a || !b) return null;
      const e = y => { let s = 0; for (const z of y) s += z * z; return s; };
      return { same: e(a), fuller: e(b) };
    });
    check('the fuller voice never gives less than the floor alone', !iso || iso.fuller >= iso.same * 0.999, JSON.stringify(iso));
  } catch (e) { console.log('ERROR', e); fails++; }
  finally { for (const d of [A, B]) await d.app.close().catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
