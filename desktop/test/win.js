// 1.10: the game window moves and changes size beside the chat; pinned chats and their order.
// node test/win.js <desktop dir> <output dir>
const { _electron } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const DESK = process.argv[2], OUT = process.argv[3];
const ELECTRON = require(path.join(DESK, 'node_modules', 'electron'));
let fails = 0;
const check = (what, ok, extra = '') => { console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra && !ok ? ' — ' + extra : '')); if (!ok) fails++; };

async function launch(name, home) {
  fs.mkdirSync(home, { recursive: true });
  const app = await _electron.launch({ executablePath: ELECTRON, args: [DESK], cwd: DESK,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DOWNLOAD_DIR: path.join(home, 'Downloads'), SHARIK_PROFILE: name, SHARIK_DEBUG: '1', SHARIK_TEST_NET: '1' } });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  // the browser's own boxes must never appear
  page.on('dialog', d => { check('no browser pop-up (' + d.message() + ')', false); d.dismiss(); });
  page.on('pageerror', e => { console.log('pageerror', name, e.message); fails++; });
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

const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await sleep(150); } return false; };

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sharik-win-'));
  const A = await launch('a', path.join(base, 'a')), B = await launch('b', path.join(base, 'b'));
  const ev = (d, f, a) => d.page.evaluate(f, a), m = A.page.mouse;
  const rect = (q = '.gamewin') => ev(A, q => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom }; }, q);
  const near = (a, b, e = 2) => Math.abs(a - b) <= e;
  const pull = async (q, dx, dy, at) => { const r = await rect(q); const x = at ? r.x + at[0] : r.x + r.w / 2, y = at ? r.y + at[1] : r.y + r.h / 2; await m.move(x, y); await m.down(); await m.move(x + dx / 2, y + dy / 2, { steps: 3 }); await m.move(x + dx, y + dy, { steps: 3 }); await m.up(); await sleep(60); };
  const play = (d, g, o) => ev(d, ({ g, o }) => { const G = window.__sharik.games; if (G.s) G.leave(); G.startLocal(g, o, 'easy'); }, { g, o });
  // everything of the board inside the window, nothing cut
  const whole = d => ev(d, () => { const w = document.querySelector('.gamewin').getBoundingClientRect(), b = document.querySelector('#gameboard, .gboard'), r = b.getBoundingClientRect(), g = document.querySelector('.gbody'), h = document.querySelector('.gamewin > header');
    return { ok: r.left >= w.left - 1 && r.right <= w.right + 1 && r.bottom <= w.bottom + 1 && r.width > 100 && g.scrollHeight <= g.clientHeight + 2 && h.scrollWidth <= h.clientWidth + 1, board: [Math.round(r.width), Math.round(r.height)], win: [Math.round(w.width), Math.round(w.height)], over: g.scrollHeight - g.clientHeight, head: h.offsetHeight, hw: [h.scrollWidth, h.clientWidth] }; });
  try {
    await onboard(A, 'TestA-win'); await onboard(B, 'TestB-win');
    await A.page.click('.me .iconbtn.primary');
    const btn = A.page.locator('.dev', { hasText: 'TestB-win' }).locator('button'); await btn.waitFor({ timeout: 20000 }); await btn.click();
    await Promise.all([A, B].map(d => d.page.waitForSelector('#paircode', { timeout: 20000 })));
    await A.page.click('#pairok'); await B.page.click('#pairok');
    await A.page.waitForSelector('.head'); await B.page.waitForSelector('.head');
    const bId = await ev(B, () => window.__sharik.core.myId), aId = await ev(A, () => window.__sharik.core.myId);

    console.log('\n1. the game window on a computer');
    await play(A, 'chess'); await A.page.waitForSelector('.gamewin.free'); await sleep(400);
    const r0 = await rect(); await pull('.gamewin > header > b', -190, 4); const r1 = await rect();
    check('moved by its title bar', near(r1.x, r0.x - 190) && near(r1.y, r0.y + 4) && near(r1.w, r0.w), JSON.stringify([r0, r1]));
    await pull('.gz.se', -120, -150, [10, 10]); const r2 = await rect();
    check('made smaller from a corner, the opposite one still', near(r2.w, r1.w - 120) && near(r2.x, r1.x) && near(r2.y, r1.y) && r2.h < r1.h - 100);
    await pull('.gz.w', 60, 0); const r3 = await rect(); check('and from an edge', near(r3.r, r2.r) && near(r3.w, r2.w - 60));
    const w1 = await whole(A); check('the board follows the size', w1.ok, JSON.stringify(w1));
    await pull('.gamewin > header > b', -3000, 3000); const r4 = await rect(), sz = await ev(A, () => [innerWidth, innerHeight]);
    check('never off the screen', r4.x >= 0 && r4.b <= sz[1] + 1 && near(r4.x, 0));
    await pull('.gz.ne', -2000, 2000); const r5 = await rect(); check('never too small to play', r5.w >= 260 && r5.h >= 300, JSON.stringify(r5));
    const w2 = await whole(A); check('the smallest still shows the whole board', w2.ok, JSON.stringify(w2)); await A.page.screenshot({ path: path.join(OUT, 'win-small.png') });
    // writing in the chat beside it while playing
    await A.page.fill('.composer textarea', 'playing and chatting'); await A.page.keyboard.press('Enter');
    check('the chat works beside the game', await waitFor(async () => !!(await B.page.$('.msg.in >> text=playing and chatting'))) && !!(await A.page.$('.gamewin.free')));
    await A.page.focus('.composer textarea'); await A.page.keyboard.type('half'); await ev(A, () => { const g = window.__sharik.games; g.emit && g.emit('change'); });
    await A.page.click('.gboard .sq:nth-child(53)'); await A.page.click('.gboard .sq:nth-child(37)');
    check('a move is played in the small window', await waitFor(() => ev(A, () => window.__sharik.games.s.st.n >= 2)));
    check('what was being typed is still there', (await A.page.inputValue('.composer textarea')) === 'half'); await A.page.fill('.composer textarea', '');
    const keep = await rect(); await A.page.click('#gamesize'); const full = await rect();
    check('fills the whole window', near(full.w, sz[0]) && near(full.h, sz[1]) && near(full.x, 0)); const w3 = await whole(A); check('with a bigger board', w3.ok && w3.board[0] > w2.board[0] * 1.5, JSON.stringify(w3)); await A.page.screenshot({ path: path.join(OUT, 'win-full.png') });
    await A.page.dblclick('#gamesize').catch(() => {}); if (!(await A.page.$('.gamewin.free'))) await A.page.click('#gamesize'); const back = await rect();
    check('and goes back to its place', near(back.x, keep.x) && near(back.w, keep.w) && near(back.h, keep.h));
    await A.page.click('#gamemin'); await A.page.click('#gamepill'); await sleep(300); check('also after being put aside', near((await rect()).w, keep.w));
    await ev(A, () => window.__sharik.games.leave()); await A.page.reload(); await A.page.waitForSelector('#list .row'); await play(A, 'chess'); await A.page.waitForSelector('.gamewin.free');
    await sleep(300); check('and after a restart', near((await rect()).w, keep.w) && near((await rect()).x, keep.x));
    await ev(A, () => localStorage.setItem('sharik.gameWin.desk', '{"m":"<b>","x":"1","w":1e99,"h":null,"y":-5}')); await ev(A, () => window.__sharik.games.leave()); await A.page.reload(); await A.page.waitForSelector('#list .row');
    await play(A, 'ttt'); await A.page.waitForSelector('.gamewin'); await sleep(300); const odd = await rect(); check('a spoiled record does no harm', odd.x >= 0 && odd.r <= sz[0] + 1 && odd.b <= sz[1] + 1, JSON.stringify(odd));
    const GAMES = ['ttt', 'c4', 'gmk', 'dots', 'mem', 'rev', 'man', 'mor', 'dama', 'chess', 'pool'];
    for (const [w, h] of [[560, 720], [340, 440], [300, 380], [700, 400]]) {
      const bad = [];
      for (const g of GAMES) {
        await ev(A, ({ k, w, h }) => { localStorage.setItem(k, JSON.stringify({ m: 'free', x: 20, y: 20, w, h })); }, { k: 'sharik.gameWin.desk' + (g === 'pool' ? '.pool' : ''), w, h });
        await ev(A, () => { if (window.__sharik.games.s) window.__sharik.games.leave(); }); await ev(A, () => new Promise(r => setTimeout(r, 30)));
        await A.page.reload(); await A.page.waitForSelector('#list .row'); await play(A, g); await A.page.waitForSelector('.gamewin.free'); await sleep(300);
        const r = await whole(A); if (!r.ok) bad.push(g + ' ' + JSON.stringify(r));
        if (h === 440) await A.page.screenshot({ path: path.join(OUT, `win-${g}.png`) });
      }
      check(`every game whole at ${w}×${h}`, !bad.length, bad.join(' | '));
    }
    await ev(A, () => { window.__sharik.games.leave(); localStorage.removeItem('sharik.gameWin.desk'); });

    console.log('\n2. pinned chats');
    await ev(A, async () => { const c = window.__sharik.core; for (const n of ['G1', 'G2', 'G3', 'G4']) { await c.createGroup(n, [...c.contacts.keys()]); await new Promise(r => setTimeout(r, 30)); } });
    const names = (d = A) => ev(d, () => [...document.querySelectorAll('#list .row')].map(r => r.querySelector('.name').textContent + (r.classList.contains('pinned') ? '*' : '')));
    await waitFor(async () => (await names()).length === 5);
    const menu = async (n, label) => { await A.page.locator('#list .row', { hasText: n }).first().click({ button: 'right' }); await A.page.locator('#menu button', { hasText: label }).click(); await sleep(200); };
    const [PIN, OFF, UP] = await ev(A, () => document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl' ? ['تثبيت في الأعلى', 'إلغاء التثبيت', 'نقل للأعلى'] : ['Pin to the top', 'Unpin', 'Move up']);
    await menu('G1', PIN); await menu('G2', PIN); await menu('G3', PIN);
    check('pinned ones stand first, as they were pinned', (await names()).slice(0, 3).join() === 'G1*,G2*,G3*', (await names()).join());
    const gid = n => ev(A, n => [...window.__sharik.core.groups.values()].find(g => g.name === n).id, n);
    check('connected again after the restarts', await waitFor(() => ev(B, id => window.__sharik.core.isOnline(id), aId), 60000));
    await ev(A, id => window.__sharik.core.sendText(id, 'new in four'), await gid('G4')); await ev(B, id => window.__sharik.core.sendText(id, 'hello again'), aId);
    check('a new message rises, under the pinned', await waitFor(async () => (await names()).join() === 'G1*,G2*,G3*,TestB-win,G4'), (await names()).join());
    await ev(A, id => window.__sharik.core.sendText(id, 'x'), await gid('G3')); await sleep(400); check('and leaves the pinned in their order', (await names()).slice(0, 3).join() === 'G1*,G2*,G3*');
    const mid = async n => { const b = await A.page.locator('#list .row', { hasText: n }).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const carry = async (n, dy) => { const [x, y] = await mid(n); await m.move(x, y); await m.down(); await m.move(x, y + dy / 2, { steps: 4 }); await m.move(x, y + dy, { steps: 4 }); await A.page.screenshot({ path: path.join(OUT, 'pin-drag.png') }); await m.up(); await sleep(250); };
    const chatBefore = await ev(A, () => document.querySelector('.row.active')?.dataset.chat || ''); const hgt = (await mid('G2'))[1] - (await mid('G1'))[1];
    await carry('G3', -2 * hgt); check('carried to the first place', (await names()).slice(0, 3).join() === 'G3*,G1*,G2*', (await names()).join());
    check('without opening it', (await ev(A, () => document.querySelector('.row.active')?.dataset.chat || '')) === chatBefore);
    await carry('G3', 9 * hgt); check('never below the pinned ones', (await names()).join() === 'G1*,G2*,G3*,TestB-win,G4', (await names()).join());
    await carry('G4', -4 * hgt); check('one not pinned is not carried', (await names()).join() === 'G1*,G2*,G3*,TestB-win,G4');
    await sleep(1000);      // right after a drag the list ignores the menu for a moment
    await menu('G3', UP); check('moved by the menu too', (await names()).slice(0, 3).join() === 'G1*,G3*,G2*');
    await A.page.reload(); await A.page.waitForSelector('#list .row'); check('kept after a restart', await waitFor(async () => (await names()).slice(0, 3).join() === 'G1*,G3*,G2*'));
    await menu('G1', OFF); check('let go', (await names()).slice(0, 2).join() === 'G3*,G2*' && !(await names()).includes('G1*'));
    await A.page.locator('#list .row', { hasText: 'TestB-win' }).click(); await A.page.click('.head .mid'); await A.page.click('#pinbtn'); await ev(A, () => window.__sharikBack());
    check('pinned from the contact\'s page', await waitFor(async () => (await names()).slice(0, 3).join() === 'G3*,G2*,TestB-win*'), (await names()).join());
    await ev(A, id => window.__sharik.core.deleteGroup(id), await gid('G2')); check('a deleted one leaves the pins', await waitFor(() => ev(A, () => window.__sharik.core.topped.length === 2)));
    check('nothing of it reaches the others', !(await names(B)).some(x => x.endsWith('*')));
    await A.page.screenshot({ path: path.join(OUT, 'pins.png') });

    console.log('\n3. on a phone');
    const cdp = await A.page.context().newCDPSession(A.page);
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true }); await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await A.page.reload(); await A.page.waitForSelector('#list .row'); await sleep(400);
    const shot = async f => fs.writeFileSync(path.join(OUT, f), Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const slide = async (x, y, dx, dy, wait = 0) => { await touch('touchStart', x, y); await sleep(wait); for (let i = 1; i <= 6; i++) { await touch('touchMove', x + dx * i / 6, y + dy * i / 6); await sleep(20); } await touch('touchEnd'); await sleep(250); };
    const tapAt = async q => { const r = await rect(q); await touch('touchStart', r.x + r.w / 2, r.y + r.h / 2); await sleep(40); await touch('touchEnd'); await sleep(250); };
    let [x, y] = await mid('G3'); await slide(x, y, 0, hgt * 1.2, 600);
    check('a long press and a move change the order', (await names()).slice(0, 2).join() === 'TestB-win*,G3*', (await names()).join()); check('and opens nothing', !(await A.page.$('#app.chatting')));
    [x, y] = await mid('G3'); await touch('touchStart', x, y); await sleep(600); await touch('touchEnd'); await sleep(200);
    check('a long press alone opens the menu', !!(await A.page.$('#menu'))); await shot('pin-phone.png'); await ev(A, () => window.__sharikBack()); check('Back closes it', !(await A.page.$('#menu')));
    await sleep(500);       // the tap that follows a long press at once is ignored
    await tapAt('#list .row:first-child'); check('a tap still opens the chat', !!(await A.page.$('#app.chatting')));
    await play(A, 'chess'); await A.page.waitForSelector('.gamewin.full'); await sleep(400); const p0 = await whole(A); check('a game fills the phone first', p0.ok && p0.win[0] === 360, JSON.stringify(p0)); await shot('win-phone-full.png');
    await tapAt('#gamesize'); await A.page.waitForSelector('.gamewin.free'); await sleep(250); const p1 = await whole(A); check('made a small window over the chat', p1.ok && p1.win[0] < 340 && p1.win[1] < 500, JSON.stringify(p1)); await shot('win-phone.png');
    const a0 = await rect(), tb = await rect('.gamewin > header > b'); await slide(tb.x + tb.w / 2, tb.y + tb.h / 2, 20, 180); const a1 = await rect(); check('moved by a finger', near(a1.y, a0.y + 180, 6) && a1.r <= 361, JSON.stringify([a0, a1]));
    const c = await rect('.gz.sw'); await slide(c.x + 12, c.y + 12, 40, -60); const a2 = await rect(); check('and resized by one', a2.w < a1.w - 20 || a2.w <= 261, JSON.stringify(a2)); check('the board still whole', (await whole(A)).ok, JSON.stringify(await whole(A)));
    await A.page.fill('.composer textarea', 'from the phone'); check('the composer can be reached', (await A.page.inputValue('.composer textarea')) === 'from the phone');
    await ev(A, () => window.__sharikBack()); check('Back is for the chat behind', !(await A.page.$('#app.chatting')) && !!(await A.page.$('.gamewin.free')));
    await ev(A, () => window.__sharik.games.leave());
  } catch (e) { console.log('ERROR', e); fails++; await A.page.screenshot({ path: path.join(OUT, 'win-err.png') }).catch(() => {}); }
  finally { await A.app.close().catch(() => {}); await B.app.close().catch(() => {}); fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); }
  console.log(fails ? `${fails} FAILED` : 'ALL OK');
  process.exit(fails ? 1 : 0);
})();
