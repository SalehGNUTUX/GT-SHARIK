// Replying, selecting several messages, forwarding, sharing, the photo viewer and the app's own confirmation box.
// node test/msgs.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (!ok && extra ? ' — ' + extra : '')); if (!ok) fails++; };

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  // the browser's own boxes must never appear
  page.on('dialog', d => { check('no browser pop-up (' + d.message() + ')', false); d.dismiss(); });
  page.on('pageerror', e => console.log('pageerror', name, e.message));
  return { app, page, name, home };
}
async function onboard(d, nm) {
  await d.page.waitForSelector('.onboard input[type=text]');
  await d.page.fill('.onboard input[type=text]', nm);
  await d.page.click('.onboard .avgrid button:nth-child(3)');
  await d.page.click('.onboard .btn.primary');
  await d.page.waitForSelector('#list');
}
// a 320×240 picture, big enough to tap beside its time label
const PNG = (() => {
  const zlib = require('zlib'), W = 320, H = 240, raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * (W * 3 + 1) + 1 + x * 3; raw[o] = x % 256; raw[o + 1] = y; raw[o + 2] = 160; }
  const crc = b => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
})();

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-msgs-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  try {
    await onboard(A, 'TestA-msg'); await onboard(B, 'TestB-msg');
    await A.page.click('.me .iconbtn.primary');
    const btn = A.page.locator('.dev', { hasText: 'TestB-msg' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([A.page.waitForSelector('#paircode', { timeout: 20000 }), B.page.waitForSelector('#paircode', { timeout: 20000 })]);
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('.head'); await B.page.waitForSelector('.head');
    const send = async (d, text) => { await d.page.fill('.composer textarea', text); await d.page.keyboard.press('Enter'); };
    await send(B, 'first message from B');
    await send(B, 'second message from B');
    await B.page.setInputFiles('.composer input[type=file]', { name: 'pic.png', mimeType: 'image/png', buffer: PNG });
    await A.page.waitForSelector('.msg.in .photo[src]', { timeout: 20000 });
    await A.page.waitForSelector('.msg.in >> text=second message from B');

    // ---- reply from the menu
    await A.page.click('.msg.in >> text=first message from B', { button: 'right' });
    await A.page.click('#menu button:has-text("رد")');
    check('reply bar shown', await A.page.isVisible('#replybar'));
    await send(A, 'my answer');
    check('reply bar gone after sending', !(await A.page.isVisible('#replybar')));
    const q = await B.page.waitForSelector('.msg.in:has-text("my answer") .quote', { timeout: 15000 }).catch(() => null);
    check('the other side sees the quoted message', !!q && (await q.innerText()).includes('first message from B'));
    // a forged quote is cleaned by the receiver
    const forged = await B.page.evaluate(async () => {
      const core = window.__sharik.core; const id = [...core.contacts.keys()][0];
      const conn = core.conns.get(id);
      const mid = 'ab'.repeat(12);
      core._send(conn, { t: 'msg', id: mid, ts: Date.now(), kind: 'text', text: 'forged', re: { id: 'x', from: '<img>', text: 'y' }, fw: 'yes' });
      return mid;
    });
    await A.page.waitForSelector('.msg.in >> text=forged', { timeout: 10000 });
    const fm = await A.page.evaluate(async mid => { const S = await import('./js/store.js'); return S.messages.get(mid); }, forged);
    check('a bad quote is dropped, "forwarded" becomes true', fm && fm.re === undefined && fm.fw === true);

    // ---- select several (Ctrl + click), copy, forward
    await A.page.click('.msg.in >> text=first message from B', { modifiers: ['Control'] });
    await A.page.click('.msg.in >> text=second message from B');
    check('selection bar counts 2', (await A.page.textContent('#selcount')).includes('2'));
    check('two marked', (await A.page.$$('.msg.sel')).length === 2);
    await A.page.click('#selfwd');
    await A.page.click('#fwdlist .pick');
    await A.page.click('#fwdsend');
    const fw = await B.page.waitForSelector('.msg.in .fwd', { timeout: 15000 }).catch(() => null);
    check('forwarded messages arrive marked', !!fw);
    check('selection ends after forwarding', !(await A.page.$('.head.selbar')));
    await A.page.screenshot({ path: path.join(OUT, 'msgs-chat.png') });

    // ---- delete several with the app's confirmation box
    const before = (await A.page.$$('.msg')).length;
    await A.page.click('.msg.in >> text=first message from B', { modifiers: ['Control'] });
    await A.page.click('.msg.in >> text=second message from B');
    await A.page.click('#seldel');
    await A.page.waitForSelector('.askov #cfmok', { timeout: 3000 });
    await A.page.screenshot({ path: path.join(OUT, 'msgs-confirm.png') });
    await A.page.click('#cfmno');
    check('cancel keeps them', (await A.page.$$('.msg')).length === before);
    await A.page.click('#seldel'); await A.page.click('#cfmok');
    await A.page.waitForTimeout(500);
    check('confirm deletes both', (await A.page.$$('.msg')).length === before - 2);

    // ---- the photo viewer
    await A.page.click('.msg.in .photo', { position: { x: 40, y: 40 } });
    await A.page.waitForSelector('.viewer img', { timeout: 3000 });
    await A.page.dblclick('.viewer img', { position: { x: 40, y: 40 } });
    check('double click zooms', await A.page.$eval('.vstage', e => e.classList.contains('zoomed')));
    await A.page.click('#vmore');
    const items = await A.page.$$eval('#menu button', bs => bs.map(b => b.textContent));
    check('viewer menu: reply, forward, copy, folder, delete (' + items.join(' | ') + ')', items.length >= 5);
    await A.page.screenshot({ path: path.join(OUT, 'msgs-viewer.png') });
    await A.page.click('#menu button:has-text("رد")');
    check('reply from the viewer closes it and quotes the photo', !(await A.page.$('.viewer')) && await A.page.isVisible('#replybar .quote'));
    await A.page.click('#replyclose');
    await A.page.click('.msg.in .photo', { position: { x: 40, y: 40 } }); await A.page.waitForSelector('.viewer');
    await A.page.keyboard.press('Escape');
    check('Escape closes the viewer', !(await A.page.$('.viewer')));

    // ---- my own photo: saved to Downloads from the share sheet
    await A.page.setInputFiles('.composer input[type=file]', { name: 'mine.png', mimeType: 'image/png', buffer: PNG });
    await A.page.waitForSelector('.msg.out .photo[src]', { timeout: 10000 });
    await A.page.click('.msg.out .photo', { button: 'right', position: { x: 40, y: 40 } });
    await A.page.click('#menu button:has-text("مشاركة")');
    await A.page.waitForSelector('.sheet #shsave');
    await A.page.screenshot({ path: path.join(OUT, 'msgs-sheet.png') });
    await A.page.click('#shsave');
    await A.page.waitForTimeout(800);
    const dl = path.join(A.home, 'Downloads', 'GT-SHARIK');
    check('saved a copy in Downloads', fs.existsSync(dl) && fs.readdirSync(dl).some(f => f.startsWith('mine')));

    // ---- clearing the chat: the app's box, not the browser's
    await A.page.click('.head .hacts button:last-child');
    await A.page.click('.dialog .btn.danger:has-text("مسح")');
    check('clear chat asks in the app', !!(await A.page.waitForSelector('.askov', { timeout: 3000 }).catch(() => null)));
    await A.page.click('#cfmno');
    await A.page.keyboard.press('Escape');

    // ---- phone: swipe right replies, swipe left shares, long press selects
    const cdp = await B.page.context().newCDPSession(B.page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await B.page.waitForTimeout(400);
    const box = async sel => { const el = await B.page.$(sel); await el.evaluate(e => e.scrollIntoView({ block: 'center' })); await B.page.waitForTimeout(150); const b = await el.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const swipe = async (sel, dx) => {
      const p = await box(sel);
      await touch('touchStart', p.x, p.y);
      for (let i = 1; i <= 8; i++) { await touch('touchMove', p.x + dx * i / 8, p.y + i); await B.page.waitForTimeout(16); }
      await touch('touchEnd'); await B.page.waitForTimeout(300);
    };
    await swipe('.msg.in:has-text("my answer") .bubble', 110);
    check('swipe right: reply', await B.page.isVisible('#replybar'));
    await B.page.click('#replyclose');
    await swipe('.msg.in:has-text("my answer") .bubble', -110);
    check('swipe left: share sheet', await B.page.isVisible('.sheet #shin'));
    await B.page.screenshot({ path: path.join(OUT, 'msgs-phone-sheet.png') });
    await B.page.evaluate(() => window.__sharikBack());
    check('Back closes the sheet', !(await B.page.$('.sheet')));
    const p = await box('.msg.in:has-text("my answer") .bubble');
    await touch('touchStart', p.x, p.y); await B.page.waitForTimeout(800); await touch('touchEnd'); await B.page.waitForTimeout(300);
    check('long press selects', !!(await B.page.$('.head.selbar')) && (await B.page.$$('.msg.sel')).length === 1);
    check('its menu is there at once', !!(await B.page.$('#menu .rxrow')));
    const p2 = await box('.msg.out .bubble');
    await touch('touchStart', p2.x, p2.y); await touch('touchEnd'); await B.page.waitForTimeout(300);
    check('a tap adds to the selection', (await B.page.$$('.msg.sel')).length === 2);
    await B.page.screenshot({ path: path.join(OUT, 'msgs-phone-select.png') });
    await B.page.evaluate(() => window.__sharikBack());
    check('Back ends selecting', !(await B.page.$('.head.selbar')));

    // ---- links (2.4.4): a tap asks first, showing the real site; only http(s) become links
    await send(A, 'الموقع: https://salehgnutux.github.io/GT-SHARIK/#global، والمصدر www.github.com/SalehGNUTUX. لا: javascript:alert(1) https://u:p@evil.example/x');
    await B.page.waitForSelector('.msg.in a.mlink', { timeout: 20000 });
    const links = await B.page.evaluate(() => [...document.querySelectorAll('.msg.in a.mlink')].map(a => [a.textContent, a.getAttribute('href')]));
    check('web addresses in a message are links (the comma after one left out)', links.length === 2 && links[0][1] === 'https://salehgnutux.github.io/GT-SHARIK/#global' && links[1][1] === 'https://www.github.com/SalehGNUTUX', JSON.stringify(links));
    check('…never javascript:, nor an address with a name and password in it', !links.some(l => /javascript|evil/.test(l[1])), JSON.stringify(links));
    await B.page.click('.msg.in a.mlink >> nth=0');
    check('a tap on a link asks first, showing its site', await B.page.waitForSelector('.dialog.ask .linkhost', { timeout: 5000 }).then(async e => (await e.textContent()) === 'salehgnutux.github.io', () => false));
    await B.page.screenshot({ path: path.join(OUT, 'msgs-link-ask.png') });
    await B.page.click('#cfmno');
    check('…and "Cancel" opens nothing', !(await B.page.$('.dialog.ask')) && !(await B.page.$('.head.selbar')));

    // ---- an album (2.4.4): five photos chosen together are one message; each can be looked at, and answered
    await A.page.setInputFiles('.composer input[type=file]', [1, 2, 3, 4, 5].map(i => ({ name: `al${i}.png`, mimeType: 'image/png', buffer: PNG })));
    await B.page.waitForFunction(() => { const a = document.querySelector('.msg.in .album'); return a && a.querySelectorAll('.atile img[src]').length === 4 && document.querySelectorAll('.msg.albpart[hidden]').length === 4; }, null, { timeout: 45000 })   // all five arrived (a slow ARM machine: the fifth comes later).catch(() => {});
    const al = await B.page.evaluate(() => { const a = [...document.querySelectorAll('.msg.in .album')].pop(); return a && { tiles: a.querySelectorAll('.atile').length, more: (a.querySelector('.amore') || {}).textContent, parts: document.querySelectorAll('.msg.albpart[hidden]').length, imgs: a.querySelectorAll('.atile img[src]').length }; });
    check('five photos sent together: one bubble, four shown and "+1"', al && al.tiles === 4 && al.more === '+1' && al.parts === 4 && al.imgs === 4, JSON.stringify(al));
    const stored = await B.page.evaluate(async () => { const all = await window.__sharik.S.messages.all(); return all.filter(m => m.alb).map(m => [m.alb.i, m.alb.n]).sort((a, b) => a[0] - b[0]); });
    check('…each a message of its own, with its place in the album (older versions show them one by one)', JSON.stringify(stored) === '[[0,5],[1,5],[2,5],[3,5],[4,5]]', JSON.stringify(stored));
    await B.page.screenshot({ path: path.join(OUT, 'msgs-album.png') });
    await B.page.click('.msg.in .album .atile >> nth=1');
    const vtxt = () => B.page.textContent('.viewer .vwho small').catch(() => '');
    check('a tap opens that one, with where it is in the album', await B.page.waitForSelector('.viewer', { timeout: 5000 }).then(async () => (await vtxt()).endsWith('2/5'), () => false), await vtxt());
    await B.page.evaluate(() => document.getElementById('vnext').click());      // a touch screen here: no arrows shown (2.5.0), the button is still there
    await B.page.waitForFunction(() => /3\/5$/.test((document.querySelector('.viewer .vwho small') || {}).textContent || ''), null, { timeout: 4000 }).catch(() => {});   // it slides there (2.4.9)
    check('…"next" goes to the third', (await vtxt()).endsWith('3/5'), await vtxt());
    await B.page.click('#vreply');
    check('"reply to this one" answers that photo alone', await B.page.isVisible('#replybar') && !(await B.page.$('.viewer')) && !(await B.page.textContent('#replybar')).includes('5'));
    await B.page.fill('.composer textarea', 'جميلة هذه'); await B.page.keyboard.press('Enter');
    const q1 = await A.page.waitForFunction(() => { const q = [...document.querySelectorAll('.msg.in .quote')].pop(); return q && q.closest('.msg').textContent.includes('جميلة هذه') && !!q.querySelector('.qimg'); }, null, { timeout: 20000 }).then(() => true, () => false);
    check('…and the other one sees which photo was answered', q1);
    const ab = await box('.msg.in .album');
    await touch('touchStart', ab.x, ab.y); await B.page.waitForTimeout(800); await touch('touchEnd'); await B.page.waitForTimeout(300);
    const selN = (await B.page.$$('.msg.sel')).length;
    check('a long press on an album picks all of it, with its menu', selN === 5 && await B.page.isVisible('#menu'), String(selN));
    await B.page.click('#menu button:has-text("رد على الكل")');
    check('"reply to all of them"', await B.page.isVisible('#replybar') && (await B.page.textContent('#replybar')).includes('5'), await B.page.textContent('#replybar').catch(() => ''));
    await B.page.fill('.composer textarea', 'كلها جميلة'); await B.page.keyboard.press('Enter');
    const q2 = await A.page.waitForFunction(() => { const q = [...document.querySelectorAll('.msg.in .quote')].pop(); return q && q.closest('.msg').textContent.includes('كلها جميلة') && q.textContent.includes('5'); }, null, { timeout: 20000 }).then(() => true, () => false);
    check('…the other one sees the whole album answered', q2);
    await A.page.screenshot({ path: path.join(OUT, 'msgs-album-replies.png') });
  } catch (e) { console.log('ERROR', e); fails++; }
  finally { await A.app.close().catch(() => {}); await B.app.close().catch(() => {}); }
  console.log(fails ? `${fails} FAILED` : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
