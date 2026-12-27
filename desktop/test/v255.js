// 2.5.5: the gallery's menu shows once for a long press; "show in chat" lands on the message even when it is old and
// photos above it are still taking their size; a sealed file opened from outside asks: see it, or its place; the app's
// white mark in the top bar and wherever a chat of Sharik is opened; the emoji of one's own status picked from a few.
// node test/v255.js <desktop dir> <output dir>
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
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-v255-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const P = A.page, Q = B.page;
  try {
    await onboard(A, 'صاحبالجهاز'); await onboard(B, 'صديقي');
    check('the top bar shows the white mark', await P.evaluate(() => /logo-white\.png$/.test(document.querySelector('.bar img.logo').src)));
    check('…and it loads (allowed by the page\'s rules)', await P.evaluate(() => { const i = document.querySelector('.bar img.logo'); return i.complete && i.naturalWidth > 100; }));
    await P.click('.me .iconbtn.primary');
    const btn = P.locator('.dev', { hasText: 'صديقي' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([P.waitForSelector('#paircode', { timeout: 20000 }), Q.waitForSelector('#paircode', { timeout: 20000 })]);
    await P.click('#pairok'); await Q.click('#pairok'); await P.waitForSelector('.composer');
    const bId = await P.evaluate(() => __sharik.core.myId).then(() => Q.evaluate(() => __sharik.core.myId));

    // ---------------------------------------------------------------- an old voice message, many photos after it
    const ids = await P.evaluate(async b => {
      const c = __sharik.core, S = __sharik.S, me = c.myId, out = {};
      const png = await (await fetch('logo-white.png')).blob();
      const t0 = Date.now() - 86400000 * 3;
      const put = async (k, i, extra) => { const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2, '0')).join(''); await c._put({ id, chat: b, from: i % 2 ? b : me, ts: t0 + i * 60000, state: 'read', kind: k, ...extra }); return id; };
      out.voice = await put('voice', 0, { file: { name: 'voice.webm', size: 3000, mime: 'audio/webm', inApp: true, dur: 2 } });
      await S.blobs.put(out.voice, new Blob([new Uint8Array(3000)], { type: 'audio/webm' }));
      for (let i = 1; i <= 420; i++) {
        if (i % 7 === 0) { const id = await put('image', i, { file: { name: 'p' + i + '.png', size: png.size, mime: 'image/png', inApp: true } }); await S.blobs.put(id, png); }
        else await put('text', i, { text: 'رسالة رقم ' + i });
      }
      return out;
    }, bId);
    await P.evaluate(() => { __sharik.ui.setPass = true; __sharik.galleryDialog(); });
    await P.waitForSelector('#filegal [data-kind=voice]'); await P.click('#filegal [data-kind=voice]');
    const cell = P.locator(`#galgrid .galcell[data-mid="${ids.voice}"]`); await cell.waitFor({ timeout: 8000 });
    // a long press as a phone reports it: the pointer held, then its own long press (contextmenu) as well
    await cell.dispatchEvent('pointerdown'); await sleep(380); await cell.dispatchEvent('contextmenu'); await sleep(700);
    check('a long press: the menu once, not twice', (await P.$$('.sheet')).length === 1, String((await P.$$('.sheet')).length));
    check('"show in chat" carries the app\'s mark', !!(await P.$('#galchat .logoic')));
    await P.click('#galchat');
    const landed = await waitFor(() => P.evaluate(id => { const el = document.getElementById('m-' + id), box = document.getElementById('msgs'); if (!el || !box) return false;
      const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom; }, ids.voice), 8000);
    check('"show in chat": an old message (not among the last 300) is shown, in sight', landed);
    await sleep(3000);
    check('…and still in sight once the photos took their size', await P.evaluate(id => { const el = document.getElementById('m-' + id), box = document.getElementById('msgs');
      const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom; }, ids.voice));
    await P.screenshot({ path: path.join(OUT, 'jump-old.png') });

    // ---------------------------------------------------------------- my status: the emoji is picked
    await P.click('#stchip'); await P.click('#stownemo');
    check('the emoji of my own status opens a choice', await P.isVisible('#stemogrid'));
    check('…without the ready statuses\' emoji again', await P.evaluate(() => { const ready = [...document.querySelectorAll('#stgrid .ste')].map(x => x.textContent); return ready.length === 12 && [...document.querySelectorAll('#stemogrid button')].every(b => !ready.includes(b.dataset.e)); }));
    await P.click('#stemogrid [data-e="☕"]'); await P.fill('#stown', 'استراحة'); await P.click('#stownsave');
    check('picked and said to the contact', await waitFor(() => Q.evaluate(() => [...__sharik.core.contacts.keys()].some(id => { const s = __sharik.core.statusOf(id).st; return s && s.e === '☕' && s.x === 'استراحة'; }))));

    // ---------------------------------------------------------------- a sealed file from outside, and the gallery's menu for it
    await P.evaluate(async pw => { await __sharik.lock.set(pw, 'pw'); await __sharik.vault.enable(pw); await __sharik.vault.run(); }, PW);
    const aId = await P.evaluate(() => __sharik.core.myId);
    await Q.evaluate(a => __sharik.core.sendFile(a, new File(['صورة-مختومة'], 'لقطة.txt', { type: 'text/plain' }), 'file', 'لقطة.txt'), aId);
    await waitFor(() => P.evaluate(() => __sharik.S.messages.all().then(l => l.some(m => m.file && m.file.enc && m.state !== 'receiving'))), 30000);
    const sid = await P.evaluate(() => __sharik.S.messages.all().then(l => l.find(m => m.file && m.file.enc).id));
    await P.evaluate(() => { __sharik.ui.setPass = true; __sharik.galleryDialog(); });
    const sc = P.locator(`#galgrid .galcell[data-mid="${sid}"]`); await sc.waitFor({ timeout: 8000 });
    await sc.dispatchEvent('contextmenu'); await P.waitForSelector('.sheet');
    check('a sealed file in the gallery: no "open in Sharik" (we are in it), a plain copy offered', !(await P.$('#galopen')) && !!(await P.$('#galsaveplain')));
    await P.keyboard.press('Escape'); await P.evaluate(() => document.querySelectorAll('.sheetov').forEach(x => x.remove()));
    await P.evaluate(() => __sharik.lockNow());
    await P.evaluate(id => window.__sharikAct('file:' + id), sid);
    check('opened from outside while locked: the lock first', await P.waitForSelector('#lock', { timeout: 5000 }).then(() => true, () => false) && !(await P.$('#sealedask')));
    await P.fill('#lockpw', PW); await P.press('#lockpw', 'Enter');
    check('then: see it, or its place in the chat', await P.waitForSelector('.dialog #sealedview', { timeout: 8000 }).then(() => true, () => false) && !!(await P.$('#sealedgo .logoic')));
    await P.screenshot({ path: path.join(OUT, 'sealed-ask.png') });
    await P.click('#sealedgo');
    check('its place: the chat, with the message in sight', await waitFor(() => P.evaluate(id => { const el = document.getElementById('m-' + id), box = document.getElementById('msgs'); if (!el) return false;
      const r = el.getBoundingClientRect(), b = box.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom; }, sid), 8000));
  } catch (e) { console.log('ERROR', e); fails++; }
  finally {
    for (const d of [A, B]) await d.app.close().catch(() => {});
    fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  console.log(fails ? `${fails} FAILED` : 'all passed');
  process.exit(fails ? 1 : 0);
})();
